from datetime import timedelta
from tempfile import TemporaryDirectory

from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase, override_settings
from django.urls import reverse
from django.utils import timezone

from .models import DocumentNode
from .test_preview import archive


class PublicAttachmentTests(TestCase):
    def setUp(self):
        self.media = TemporaryDirectory()
        self.addCleanup(self.media.cleanup)
        settings = override_settings(MEDIA_ROOT=self.media.name, PREVIEW_HOST="")
        settings.enable()
        self.addCleanup(settings.disable)
        self.admin = get_user_model().objects.create_user("editor", is_staff=True)
        self.operator = get_user_model().objects.create_user("operator")
        self.folder = DocumentNode.objects.create(kind="folder", title="Раздел", is_public=True)
        self.sample = b"\x89PNG\r\n\x1a\n"  # synthetic test bytes, not a real passport
        self.doc = self.create_document()
        self.detail = f"/api/nodes/{self.doc.pk}/"
        self.public_url = self.url(self.doc)
        self.preview_url = f"/api/public-documents/{self.doc.pk}/attachment-preview/"

    def create_document(self, filename="sample.png", data=None, **kwargs):
        return DocumentNode.objects.create(
            kind="document", parent=self.folder, title="Образец",
            is_public=kwargs.pop("is_public", True),
            attachment=SimpleUploadedFile(filename, self.sample if data is None else data),
            **kwargs,
        )

    @staticmethod
    def url(doc):
        return reverse("public-document-attachment", kwargs={
            "pk": doc.pk, "filename": doc.attachment.name.rsplit("/", 1)[-1],
        })

    def catalog(self):
        return self.client.get("/api/public-documents/?tree=1").json()

    def publish(self, value=True):
        self.client.force_login(self.admin)
        response = self.client.patch(self.detail, {"is_attachment_public": value}, content_type="application/json")
        self.assertEqual(response.status_code, 200, response.content)
        self.client.logout()

    def test_guest_can_get_only_approved_attachment(self):
        self.assertNotIn("attachment", self.catalog()[0]["children"][0])
        self.assertEqual(self.client.get(self.public_url).status_code, 404)
        self.publish()
        self.assertEqual(self.catalog()[0]["children"][0]["attachment"], self.public_url)
        response = self.client.get(self.public_url)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response["Content-Type"], "image/png")
        self.assertIn("no-store", response["Cache-Control"])
        self.assertEqual(b"".join(response.streaming_content), self.sample)
        self.assertEqual(self.client.get(self.doc.attachment.url).status_code, 403)
        self.assertEqual(self.client.get(self.public_url.replace("sample.png", "other.png")).status_code, 404)
        self.assertEqual(self.client.get(self.detail).status_code, 403)
        self.assertEqual(self.client.post(self.public_url).status_code, 405)
        other = self.create_document()
        self.assertEqual(self.client.get(self.url(other)).status_code, 404)
        self.publish(False)
        self.assertNotIn("attachment", self.catalog()[0]["children"][0])
        self.assertEqual(self.client.get(self.public_url).status_code, 404)

    def test_pdf_inline_same_origin(self):
        doc = self.create_document("sample.pdf", b"%PDF-1.4\n", is_attachment_public=True)
        response = self.client.get(self.url(doc))
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response["Content-Type"], "application/pdf")
        self.assertEqual(response["X-Frame-Options"], "SAMEORIGIN")
        self.assertTrue(response["Content-Disposition"].startswith("inline"))
        response.close()

    def test_office_preview_uses_same_publication_check(self):
        data = archive({"word/document.xml": """
          <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
          <w:body><w:p><w:t>Образец</w:t></w:p></w:body></w:document>"""})
        doc = self.create_document("sample.docx", data)
        url = f"/api/public-documents/{doc.pk}/attachment-preview/"
        self.assertEqual(self.client.get(url).status_code, 404)
        DocumentNode.objects.filter(pk=doc.pk).update(is_attachment_public=True)
        response = self.client.get(url)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["paragraphs"], ["Образец"])
        DocumentNode.objects.filter(pk=self.folder.pk).update(is_archived=True)
        self.assertEqual(self.client.get(url).status_code, 404)
        self.assertEqual(self.client.get(self.url(doc)).status_code, 404)
        self.assertEqual(self.catalog(), [])

    def test_expired_document_cannot_leak(self):
        self.publish()
        DocumentNode.objects.filter(pk=self.doc.pk).update(
            has_expiry=True, expiry_date=timezone.localdate() - timedelta(days=1),
        )
        self.assertEqual(self.client.get(self.public_url).status_code, 404)
        self.assertEqual(self.catalog()[0]["children"], [])

    def test_viewing_expired_documents_does_not_modify_them(self):
        self.client.force_login(self.operator)
        DocumentNode.objects.filter(pk=self.folder.pk).update(
            has_expiry=True, expiry_date=timezone.localdate() - timedelta(days=1),
        )
        self.assertEqual(self.catalog(), [])
        self.assertFalse(DocumentNode.objects.filter(is_archived=True).exists())

    def test_operator_can_only_use_approved_public_attachment(self):
        self.client.force_login(self.operator)
        self.assertEqual(self.client.patch(self.detail, {"is_attachment_public": True}, content_type="application/json").status_code, 403)
        self.assertEqual(self.client.get(self.doc.attachment.url).status_code, 403)
        self.assertEqual(self.client.get(self.public_url).status_code, 404)
        self.assertEqual(self.client.get(self.detail + "attachment-preview/").status_code, 403)
        self.publish()
        self.client.force_login(self.operator)
        self.assertEqual(b"".join(self.client.get(self.public_url).streaming_content), self.sample)
        self.assertEqual(self.client.get(self.doc.attachment.url).status_code, 403)
        for field in ({"is_public": False}, {"is_archived": True}, {"is_attachment_public": False}):
            DocumentNode.objects.filter(pk=self.doc.pk).update(**field)
            self.assertEqual(self.client.get(self.public_url).status_code, 404)
            self.assertEqual(self.client.get(self.preview_url).status_code, 404)
            DocumentNode.objects.filter(pk=self.doc.pk).update(is_public=True, is_archived=False, is_attachment_public=True)
        self.client.force_login(self.admin)
        response = self.client.get(self.doc.attachment.url)
        self.assertEqual(response.status_code, 200)
        response.close()

    def test_unpublishing_and_replacing_reset_attachment_approval(self):
        self.publish()
        self.client.force_login(self.admin)
        result = self.client.patch(self.detail, {"is_public": False}, content_type="application/json")
        self.assertEqual(result.status_code, 200)
        self.assertFalse(result.json()["is_attachment_public"])
        self.client.patch(self.detail, {"is_public": True, "is_attachment_public": True}, content_type="application/json")
        result = self.client.post("/api/nodes/", {
            "title": "Новый", "kind": "document", "is_public": "true",
            "is_attachment_public": "true",
            "attachment": SimpleUploadedFile("new.png", self.sample),
        })
        self.assertEqual(result.status_code, 201, result.content)
        self.assertTrue(result.json()["is_attachment_public"])
        # Multipart PATCH as used by the React editor.
        from django.test.client import BOUNDARY, MULTIPART_CONTENT, encode_multipart
        response = self.client.patch(self.detail, encode_multipart(BOUNDARY, {
            "attachment": SimpleUploadedFile("replacement.png", self.sample),
        }), content_type=MULTIPART_CONTENT)
        self.assertEqual(response.status_code, 200, response.content)
        self.assertFalse(response.json()["is_attachment_public"])
        self.client.logout()
        self.doc.refresh_from_db()
        self.assertEqual(self.client.get(self.url(self.doc)).status_code, 404)

    def test_import_preserves_private_files_of_any_format(self):
        for name in ("notice.txt", "brief.doc", "data.xls", "deck.pptx", "raw.bin",
                     "archive.zip", "item.gz", "page.html", "image.svg", "README"):
            with self.subTest(name=name):
                self.client.force_login(self.admin)
                data = b"original\x00\xff" + name.encode()
                result = self.client.post("/api/nodes/", {
                    "title": name, "kind": "document", "parent": self.folder.pk,
                    "attachment": SimpleUploadedFile(name, data),
                })
                self.assertEqual(result.status_code, 201, result.content)
                node = DocumentNode.objects.get(pk=result.json()["id"])
                response = self.client.get(node.attachment.url)
                self.assertEqual(response["Content-Type"], "application/octet-stream")
                self.assertTrue(response["Content-Disposition"].startswith("attachment"))
                self.assertNotIn("Content-Encoding", response)
                self.assertEqual(b"".join(response.streaming_content), data)
                self.client.force_login(self.operator)
                self.assertEqual(self.client.get(node.attachment.url).status_code, 403)
                self.assertEqual(self.client.get(self.url(node)).status_code, 404)

    def test_unsupported_file_cannot_be_published(self):
        doc = self.create_document("unsafe.svg", b"<svg/>")
        self.client.force_login(self.admin)
        result = self.client.patch(f"/api/nodes/{doc.pk}/", {"is_attachment_public": True}, content_type="application/json")
        self.assertEqual(result.status_code, 400)
        self.client.logout()
        # The delivery endpoint enforces the rule even if a row was imported incorrectly.
        DocumentNode.objects.filter(pk=doc.pk).update(is_attachment_public=True)
        self.assertEqual(self.client.get(self.url(doc)).status_code, 404)

    def test_missing_media_file_returns_not_found(self):
        self.publish()
        self.doc.attachment.storage.delete(self.doc.attachment.name)
        self.assertEqual(self.client.get(self.public_url).status_code, 404)

    def test_both_formats_and_direct_routes_require_public_document_and_active_path(self):
        self.publish()
        legacy = "/api/public-documents/?tree=0"
        self.assertEqual(self.client.get(legacy).json()[0]["attachment"], self.public_url)

        def assert_hidden():
            self.assertFalse(any(item["children"] for item in self.catalog()))
            self.assertEqual(self.client.get(legacy).json(), [])
            for url in (self.public_url, self.preview_url):
                self.assertEqual(self.client.get(url).status_code, 404)
            self.assertEqual(self.client.get(self.doc.attachment.url).status_code, 403)

        DocumentNode.objects.filter(pk=self.folder.pk).update(is_public=False)
        self.assertEqual(self.catalog(), [])
        assert_hidden()
        DocumentNode.objects.filter(pk=self.folder.pk).update(is_public=True)
        # Simulate an imported row with a stale attachment permission.
        DocumentNode.objects.filter(pk=self.doc.pk).update(is_public=False)
        assert_hidden()
        DocumentNode.objects.filter(pk=self.doc.pk).update(is_public=True, is_archived=True)
        assert_hidden()
        DocumentNode.objects.filter(pk=self.doc.pk).update(is_archived=False)
        ancestor = DocumentNode.objects.create(kind="folder", title="Архив", is_archived=True, is_public=True)
        DocumentNode.objects.filter(pk=self.folder.pk).update(parent=ancestor)
        assert_hidden()
        DocumentNode.objects.filter(pk=ancestor.pk).update(
            is_archived=False, has_expiry=True, expiry_date=timezone.localdate() - timedelta(days=1),
        )
        assert_hidden()
