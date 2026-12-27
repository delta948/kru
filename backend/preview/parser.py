import posixpath
import re
import zipfile
from xml.etree import ElementTree as ET


MAX_UPLOAD = 32 * 1024 * 1024


def parse(stream, suffix):
    with zipfile.ZipFile(stream) as source:
        if sum(entry.file_size for entry in source.infolist()) > 64 * 1024 * 1024:
            raise ValueError("Archive too large")
    budget = 500_000
    if suffix == "docx":
        ns = {"w": "http://schemas.openxmlformats.org/wordprocessingml/2006/main"}
        with zipfile.ZipFile(stream) as archive:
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
        return {"format": "word", "paragraphs": paragraphs, "tables": tables}
    if suffix == "xlsx":
        main_ns = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
        rel_ns = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
        package_rel_ns = "http://schemas.openxmlformats.org/package/2006/relationships"
        with zipfile.ZipFile(stream) as archive:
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
                        if col > 16384 or col > budget:
                            raise ValueError("Sheet too large")
                        budget -= max(0, col - len(values))
                        while len(values) < col: values.append("")
                        value = cell.find(f"{{{main_ns}}}v")
                        text = "" if value is None else value.text or ""
                        if cell.attrib.get("t") == "s" and text: text = shared[int(text)]
                        elif cell.attrib.get("t") == "inlineStr": text = "".join(part.text or "" for part in cell.iter(f"{{{main_ns}}}t"))
                        values[col - 1] = text
                    rows.append(values)
                sheets.append({"name": sheet.attrib.get("name", "Лист"), "rows": rows})
        return {"format": "excel", "sheets": sheets}
    raise ValueError("Unknown format")


def render(stream, suffix):
    if suffix not in ("docx", "xlsx"):
        return {"detail": "Предпросмотр поддерживает Word .docx и Excel .xlsx."}, 415
    try:
        return parse(stream, suffix), 200
    except (ValueError, KeyError, TypeError, IndexError, ET.ParseError, zipfile.BadZipFile,
            RuntimeError, OSError, LookupError, OverflowError):
        return {"detail": "Не удалось прочитать вложение."}, 400
