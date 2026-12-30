from pathlib import Path
from tempfile import TemporaryDirectory
from unicodedata import normalize

from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase, override_settings

from .models import DocumentNode


class FolderImportTests(TestCase):
    def test_long_names_and_repeated_import(self):
        with TemporaryDirectory() as media, override_settings(MEDIA_ROOT=media):
            self.client.force_login(get_user_model().objects.create_user("editor", is_staff=True))

            def upload(title, parent=None, document=False):
                data = {"title": title, "kind": "document" if document else "folder"}
                if parent:
                    data["parent"] = parent
                if document:
                    data["attachment"] = SimpleUploadedFile(title, b"%PDF-1.4")
                response = self.client.post("/api/nodes/?folder_import=1", data)
                self.assertEqual(response.status_code, 201, response.content)
                return response.json()

            title = "Длинный отчёт " * 15 + "№ 12.pdf"
            root = upload("Отчёты")["id"]
            child = upload("Январь", root)["id"]
            doc = upload(title, child, True)
            self.assertEqual(doc["attachment_name"], title)
            self.assertEqual(doc["title"], title)
            self.assertEqual(doc["parent"], child)
            self.assertRegex(doc["attachment"], r"/[0-9a-f]{32}\.pdf$")
            self.assertFalse(doc["is_public"])
            self.assertEqual(upload(normalize("NFD", "Отчёты"))["id"], root)
            self.assertEqual(upload("Январь", root)["id"], child)
            self.assertEqual(upload(title, child, True)["id"], doc["id"])
            self.assertEqual(DocumentNode.objects.count(), 3)
            second = upload(title, root, True)
            self.assertNotEqual(second["attachment"], doc["attachment"])
            self.assertEqual(len(list(Path(media).rglob("*.pdf"))), 2)
            self.assertEqual(self.client.get("/api/public-documents/").json(), [])

    def test_attachment_path_boundary(self):
        from django.core.exceptions import ValidationError

        node = DocumentNode(kind="document", title="Отчёт")
        for length in (2048, 2049):
            path = "а" * (length - 4) + ".pdf"
            node.attachment = path
            node.attachment_name = path
            if length == 2048:
                node.full_clean()
            else:
                with self.assertRaises(ValidationError) as error:
                    node.full_clean()
                self.assertEqual(set(error.exception.message_dict), {"attachment", "attachment_name"})
