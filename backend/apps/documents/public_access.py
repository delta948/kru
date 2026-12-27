from pathlib import PurePosixPath

from django.db.models import Q
from django.utils import timezone

from .models import DocumentNode


# No SVG, HTML or other potentially executable file types for anonymous users.
PUBLIC_ATTACHMENT_TYPES = {
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".gif": "image/gif",
    ".webp": "image/webp",
    ".bmp": "image/bmp",
    ".pdf": "application/pdf",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
}


def public_attachment_type(attachment):
    name = getattr(attachment, "name", "")
    return PUBLIC_ATTACHMENT_TYPES.get(PurePosixPath(name or "").suffix.lower())


def published_nodes():
    # Public reads must not write to the catalog, even for expired records.
    return DocumentNode.objects.filter(is_public=True, is_archived=False).exclude(
        has_expiry=True, expiry_date__lt=timezone.localdate(),
    )


def reachable_folders():
    # Traverse from roots so an archived or missing ancestor always blocks the path.
    children = {}
    for folder in published_nodes().filter(
        kind=DocumentNode.Kind.FOLDER,
    ).only("id", "parent", "title", "kind"):
        children.setdefault(folder.parent_id, []).append(folder)
    folders = {}
    frontier = list(children.get(None, ()))
    while frontier:
        folder = frontier.pop()
        if folder.pk not in folders:
            folders[folder.pk] = folder
            frontier.extend(children.get(folder.pk, ()))
    return folders


def public_document_queryset(folders=None):
    if folders is None:
        folders = reachable_folders()
    return published_nodes().filter(
        Q(parent__isnull=True) | Q(parent_id__in=folders.keys()),
        kind=DocumentNode.Kind.DOCUMENT,
    )
