import io
import json
import zipfile
from unittest.mock import patch

from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import SimpleTestCase, override_settings

from preview.wsgi import application
from .preview_client import attachment_preview


def archive(files):
    stream = io.BytesIO()
    with zipfile.ZipFile(stream, "w") as doc:
        for path, content in files.items():
            doc.writestr(path, content)
    return stream.getvalue()


class PreviewTests(SimpleTestCase):
    def setUp(self):
        self.docx = archive({"word/document.xml": """
            <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
            <w:body><w:p><w:t>Пример</w:t></w:p></w:body></w:document>"""})

    def request(self, path, data):
        status = []
        result = application({
            "PATH_INFO": path, "REQUEST_METHOD": "POST",
            "CONTENT_LENGTH": str(len(data)), "wsgi.input": io.BytesIO(data),
        }, lambda code, headers: status.append(code))
        return json.loads(result[0]), int(status[0][:3])

    @override_settings(PREVIEW_HOST="")
    def test_word_local_and_service_match(self):
        result = self.request("/preview/docx", self.docx)
        self.assertEqual(result, ({"format": "word", "paragraphs": ["Пример"], "tables": []}, 200))
        self.assertEqual(attachment_preview(SimpleUploadedFile("test.docx", self.docx)), result)

    def test_excel(self):
        ns = "http://schemas.openxmlformats.org/"
        main = ns + "spreadsheetml/2006/main"
        data = archive({
            "xl/workbook.xml": f'<workbook xmlns="{main}" xmlns:r="{ns}officeDocument/2006/relationships"><sheets><sheet name="Лист" r:id="1"/></sheets></workbook>',
            "xl/_rels/workbook.xml.rels": f'<Relationships xmlns="{ns}package/2006/relationships"><Relationship Id="1" Target="worksheets/1.xml"/></Relationships>',
            "xl/worksheets/1.xml": f'<worksheet xmlns="{main}"><sheetData><row><c r="B1"><v>42</v></c></row></sheetData></worksheet>',
        })
        self.assertEqual(self.request("/preview/xlsx", data),
                         ({"format": "excel", "sheets": [{"name": "Лист", "rows": [["", "42"]]}]}, 200))

    def test_invalid_file(self):
        self.assertEqual(self.request("/preview/docx", b"invalid")[1], 400)

    @override_settings(PREVIEW_HOST="preview:8001")
    @patch("apps.documents.preview_client.HTTPConnection")
    def test_remote(self, connection):
        conn = connection.return_value
        body, code = self.request("/preview/docx", self.docx)
        response = io.BytesIO(json.dumps(body).encode())
        response.status = code
        conn.getresponse.return_value = response
        self.assertEqual(attachment_preview(SimpleUploadedFile("file.docx", self.docx)), (body, code))
        self.assertEqual(conn.request.call_args.args[:2], ("POST", "/preview/docx"))
        conn.request.side_effect = TimeoutError
        self.assertEqual(attachment_preview(SimpleUploadedFile("file.docx", self.docx))[1], 503)
