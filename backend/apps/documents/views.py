import posixpath
import re
import zipfile
from xml.etree import ElementTree as ET
from rest_framework import viewsets
from rest_framework.decorators import action
from rest_framework.response import Response
from rest_framework import status
from django.db.models import Q
from config.accounts import DocumentAccess
from .models import DocumentNode
from .serializers import DocumentNodeSerializer


class DocumentNodeViewSet(viewsets.ModelViewSet):
    queryset = DocumentNode.objects.select_related("parent").all()
    serializer_class = DocumentNodeSerializer
    permission_classes = [DocumentAccess]

    def get_queryset(self):
        DocumentNode.archive_expired()
        queryset = DocumentNode.objects.select_related("parent").all()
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
                parent = DocumentNode.objects.get(pk=parent_id, kind=DocumentNode.Kind.FOLDER, is_archived=False)
            except (DocumentNode.DoesNotExist, ValueError, TypeError):
                return Response({"parent": "Выбранная действующая папка не найдена."}, status=status.HTTP_400_BAD_REQUEST)
        restored = DocumentNode.restore_from_archive(node, parent)
        serializer = self.get_serializer(restored, context={"request": request})
        return Response(serializer.data)

    @action(detail=True, methods=["get"], url_path="attachment-preview")
    def attachment_preview(self, request, pk=None):
        node = self.get_object()
        if not node.attachment:
            return Response({"detail": "У документа нет вложения."}, status=404)
        suffix = node.attachment.name.rsplit(".", 1)[-1].lower()
        try:
            if suffix == "docx":
                ns = {"w": "http://schemas.openxmlformats.org/wordprocessingml/2006/main"}
                with zipfile.ZipFile(node.attachment.path) as archive:
                    body = ET.fromstring(archive.read("word/document.xml")).find("w:body", ns)
                    paragraphs, tables = [], []
                    for item in body:
                        if item.tag.endswith("}p"):
                            text = "".join(part.text or "" for part in item.findall(".//w:t", ns))
                            if text.strip(): paragraphs.append(text)
                        elif item.tag.endswith("}tbl"):
                            rows = []
                            for row in item.findall("w:tr", ns):
                                rows.append(["".join(part.text or "" for part in cell.findall(".//w:t", ns)) for cell in row.findall("w:tc", ns)])
                            tables.append(rows)
                return Response({"format": "word", "paragraphs": paragraphs, "tables": tables})
            if suffix == "xlsx":
                main_ns = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
                rel_ns = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
                package_rel_ns = "http://schemas.openxmlformats.org/package/2006/relationships"
                with zipfile.ZipFile(node.attachment.path) as archive:
                    names = set(archive.namelist())
                    shared = []
                    if "xl/sharedStrings.xml" in names:
                        root = ET.fromstring(archive.read("xl/sharedStrings.xml"))
                        shared = ["".join(part.text or "" for part in entry.iter(f"{{{main_ns}}}t")) for entry in root]
                    workbook = ET.fromstring(archive.read("xl/workbook.xml"))
                    rels = ET.fromstring(archive.read("xl/_rels/workbook.xml.rels"))
                    targets = {rel.attrib["Id"]: rel.attrib["Target"] for rel in rels.findall(f"{{{package_rel_ns}}}Relationship")}
                    sheets = []
                    for sheet in workbook.findall(f".//{{{main_ns}}}sheet"):
                        target = targets.get(sheet.attrib.get(f"{{{rel_ns}}}id"), "")
                        path = target.lstrip("/") if target.startswith("/") else posixpath.normpath(posixpath.join("xl", target))
                        root = ET.fromstring(archive.read(path))
                        rows = []
                        for row in root.findall(f".//{{{main_ns}}}sheetData/{{{main_ns}}}row"):
                            values = []
                            for cell in row.findall(f"{{{main_ns}}}c"):
                                letters = re.match(r"[A-Z]+", cell.attrib.get("r", "A"))
                                col = 0
                                for char in letters.group(0) if letters else "A": col = col * 26 + ord(char) - 64
                                while len(values) < col: values.append("")
                                value = cell.find(f"{{{main_ns}}}v")
                                text = "" if value is None else value.text or ""
                                if cell.attrib.get("t") == "s" and text: text = shared[int(text)]
                                elif cell.attrib.get("t") == "inlineStr": text = "".join(part.text or "" for part in cell.iter(f"{{{main_ns}}}t"))
                                values[col - 1] = text
                            rows.append(values)
                        sheets.append({"name": sheet.attrib.get("name", "Лист"), "rows": rows})
                return Response({"format": "excel", "sheets": sheets})
        except Exception as exc:
            return Response({"detail": f"Не удалось прочитать вложение: {exc}"}, status=400)
        return Response({"detail": "Предпросмотр поддерживает Word .docx и Excel .xlsx."}, status=415)

