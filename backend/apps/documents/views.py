from .preview_client import attachment_preview
from rest_framework import viewsets
from rest_framework.decorators import action
from rest_framework.response import Response
from rest_framework import status
from django.db import connection
from django.db.models import Q
from django.http import FileResponse, Http404, JsonResponse
from django.shortcuts import get_object_or_404
from django.urls import reverse
from django.views.decorators.clickjacking import xframe_options_sameorigin
from pathlib import PurePosixPath
from django.views.decorators.cache import never_cache
from django.views.decorators.http import require_GET
from config.accounts import DocumentAccess
from .models import DocumentNode
from .serializers import DocumentNodeSerializer, LegacyDocumentNodeSerializer
from django.utils.functional import cached_property
from django.utils.decorators import method_decorator
from .public_access import public_document_queryset, public_attachment_type, reachable_folders


def supports_public_attachments():
    # Installations on migration 0008 have no attachment publication flag.
    with connection.cursor() as cursor:
        columns = connection.introspection.get_table_description(cursor, DocumentNode._meta.db_table)
    return any(column.name == "is_attachment_public" for column in columns)


@never_cache
@require_GET
def public_documents(request):
    tree = request.GET.get("tree") != "0"
    fields = ("id", "title", "content", "document_number", "document_date", "has_expiry", "expiry_date")
    folders = reachable_folders()
    roots = []
    branches = {}

    def children_of(parent_id):
        return roots if parent_id is None else branches[parent_id]["children"]

    def tree_fields(node):
        return {"parent_id": node.parent_id, "type": node.kind, "kind": node.kind, "children": []}

    if tree:
        for folder in folders.values():
            branches[folder.pk] = {"id": folder.pk, "title": folder.title, **tree_fields(folder)}

    attachments_enabled = supports_public_attachments()
    selected = (*fields, "parent", "kind")
    if attachments_enabled:
        selected += ("attachment", "is_attachment_public", "attachment_name")
    for node in public_document_queryset(folders).only(*selected):
        data = {field: getattr(node, field) for field in fields}
        if (attachments_enabled and node.is_attachment_public
                and node.attachment and public_attachment_type(node.attachment)):
            if node.attachment_name:
                data["attachment_name"] = node.attachment_name
            data["attachment"] = reverse("public-document-attachment", kwargs={
                "pk": node.pk, "filename": PurePosixPath(node.attachment.name).name,
            })
        if not tree:
            roots.append(data)
            continue

        data.update(tree_fields(node))
        children_of(node.parent_id).append(data)

    if tree:
        for pk, branch in branches.items():
            children_of(folders[pk].parent_id).append(branch)

        # Match DocumentNode.Meta.ordering for mixed folder/document siblings.
        def sort_key(item):
            return item["title"], item["id"]

        roots.sort(key=sort_key)
        for branch in branches.values():
            branch["children"].sort(key=sort_key)
    return JsonResponse(roots, safe=False)


def get_public_attachment(pk):
    if not supports_public_attachments():
        raise Http404
    node = get_object_or_404(public_document_queryset(), pk=pk, is_attachment_public=True)
    if not node.attachment or not public_attachment_type(node.attachment):
        raise Http404
    return node


@never_cache
@xframe_options_sameorigin
@require_GET
def public_document_attachment(request, pk, filename):
    node = get_public_attachment(pk)
    if filename != PurePosixPath(node.attachment.name).name:
        raise Http404
    try:
        stream = node.attachment.open("rb")
    except (OSError, ValueError):
        raise Http404
    content_type = public_attachment_type(node.attachment)
    response = FileResponse(
        stream, content_type=content_type, filename=node.attachment_name or filename,
        as_attachment=filename.lower().endswith((".docx", ".xlsx")),
    )
    response["X-Content-Type-Options"] = "nosniff"
    if content_type != "application/pdf":
        response["Content-Security-Policy"] = "sandbox"
    return response


@never_cache
@require_GET
def public_document_attachment_preview(request, pk):
    node = get_public_attachment(pk)
    data, code = attachment_preview(node.attachment)
    return JsonResponse(data, status=code)


@method_decorator(never_cache, name="dispatch")
class DocumentNodeViewSet(viewsets.ModelViewSet):
    queryset = DocumentNode.objects.select_related("parent").all()
    serializer_class = DocumentNodeSerializer
    permission_classes = [DocumentAccess]

    @cached_property
    def document_serializer(self):
        return DocumentNodeSerializer if supports_public_attachments() else LegacyDocumentNodeSerializer

    def get_serializer_class(self):
        return self.document_serializer

    def get_queryset(self):
        model = self.document_serializer.Meta.model
        model.archive_expired()
        queryset = model.objects.select_related("parent").all()
        if self.action in {"tree", "list"}:
            return queryset.filter(is_archived=False)
        if self.action == "archive_tree":
            return queryset.filter(is_archived=True)
        return queryset

    @action(detail=False, methods=["get"], url_path="tree")
    def tree(self, request):
        roots = self.get_queryset().filter(parent__isnull=True)
        serializer = self.get_serializer(roots, many=True, context={"request": request, "tree": True, "archive_state": False})
        return Response(serializer.data)

    @action(detail=False, methods=["get"], url_path="archive-tree")
    def archive_tree(self, request):
        roots = self.get_queryset().filter(Q(parent__isnull=True) | Q(parent__is_archived=False))
        serializer = self.get_serializer(roots, many=True, context={"request": request, "tree": True, "archive_state": True})
        return Response(serializer.data)

    @action(detail=True, methods=["post"], url_path="restore")
    def restore(self, request, pk=None):
        node = self.get_object()
        if not node.is_archived:
            return Response({"detail": "Элемент не находится в архиве."}, status=status.HTTP_400_BAD_REQUEST)
        parent_id = request.data.get("parent")
        parent = None
        if parent_id not in (None, ""):
            try:
                parent = type(node).objects.get(pk=parent_id, kind=DocumentNode.Kind.FOLDER, is_archived=False)
            except (DocumentNode.DoesNotExist, ValueError, TypeError):
                return Response({"parent": "Выбранная действующая папка не найдена."}, status=status.HTTP_400_BAD_REQUEST)
        restored = type(node).restore_from_archive(node, parent)
        serializer = self.get_serializer(restored, context={"request": request})
        return Response(serializer.data)

    @action(detail=True, methods=["get"], url_path="attachment-preview")
    def attachment_preview(self, request, pk=None):
        node = self.get_object()
        if not node.attachment:
            return Response({"detail": "У документа нет вложения."}, status=404)
        data, code = attachment_preview(node.attachment)
        return Response(data, status=code)
