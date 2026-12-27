from tempfile import TemporaryDirectory
from django.contrib.auth import get_user_model
from django.test import TestCase

from apps.documents.models import DocumentNode


class RoleTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        users = get_user_model().objects
        cls.operator = users.create_user("reader")
        cls.admin = users.create_user("editor", is_staff=True)
        cls.owner = users.create_superuser("owner", password="test-only")
        cls.folder = DocumentNode.objects.create(kind="folder", title="Раздел", is_public=True)

    def test_operator_read_only(self):
        self.client.force_login(self.operator)
        detail = f"/api/nodes/{self.folder.pk}/"
        self.assertEqual(self.client.get("/api/public-documents/").status_code, 200)
        for path in ("/api/nodes/", "/api/nodes/tree/", "/api/nodes/archive-tree/", detail,
                     detail + "attachment-preview/"):
            self.assertEqual(self.client.get(path).status_code, 403)
        for method, path in (("post", "/api/nodes/"), ("patch", detail),
                             ("put", detail), ("delete", detail), ("post", detail + "restore/")):
            with self.subTest(method=method, path=path):
                self.assertEqual(getattr(self.client, method)(path).status_code, 403)

    def test_import_uses_admin_only_create_for_folders_and_files(self):
        from django.core.files.uploadedfile import SimpleUploadedFile
        for user in (None, self.operator, self.admin, self.owner):
            self.client.logout()
            if user:
                self.client.force_login(user)
            allowed = user in (self.admin, self.owner)
            count = DocumentNode.objects.count()
            folder = self.client.post("/api/nodes/", {"kind": "folder", "title": "Импорт"})
            self.assertEqual(folder.status_code, 201 if allowed else 403)
            parent = folder.json()["id"] if allowed else self.folder.pk
            with self.settings(MEDIA_ROOT=self.enterContext(TemporaryDirectory())):
                result = self.client.post("/api/nodes/", {
                    "kind": "document", "title": "Файл", "parent": parent,
                    "attachment": SimpleUploadedFile("sample.pdf", b"%PDF-1.4"),
                })
            self.assertEqual(result.status_code, 201 if allowed else 403)
            self.assertEqual(DocumentNode.objects.count(), count + (2 if allowed else 0))

    def test_revoked_admin_cannot_keep_using_document_api(self):
        self.client.force_login(self.admin)
        response = self.client.get("/api/nodes/tree/")
        self.assertEqual(response.status_code, 200)
        self.assertIn("no-store", response["Cache-Control"])
        self.admin.is_staff = False
        self.admin.save(update_fields=["is_staff"])
        self.assertEqual(self.client.get("/api/nodes/tree/").status_code, 403)
        self.assertEqual(self.client.delete(f"/api/nodes/{self.folder.pk}/").status_code, 403)
        self.assertTrue(DocumentNode.objects.filter(pk=self.folder.pk).exists())

    def test_editors_manage_content(self):
        for user in (self.admin, self.owner):
            self.client.force_login(user)
            result = self.client.post("/api/nodes/", {"kind": "folder", "title": "Папка"})
            self.assertEqual(result.status_code, 201, result.content)
            detail = f"/api/nodes/{result.json()['id']}/"
            response = self.client.patch(detail, {"title": "Раздел 2"}, content_type="application/json")
            self.assertEqual(response.status_code, 200)
            DocumentNode.objects.filter(pk=result.json()["id"]).update(is_archived=True)
            self.assertEqual(self.client.post(detail + "restore/").status_code, 200)
            self.assertEqual(self.client.delete(detail).status_code, 204)

    def test_only_owner_manages_users(self):
        path = "/api/accounts/"
        detail = f"{path}{self.operator.pk}/"
        for user in (self.operator, self.admin):
            self.client.force_login(user)
            self.assertEqual(self.client.get(path).status_code, 403)
            self.assertEqual(self.client.post(path).status_code, 403)
            self.assertEqual(self.client.patch(detail).status_code, 403)
        self.client.force_login(self.owner)
        self.assertEqual(self.client.get(path).status_code, 200)
        for role, expected in (("admin", 200), ("superadmin", 400)):
            response = self.client.patch(detail, {"role": role}, content_type="application/json")
            self.assertEqual(response.status_code, expected)

    def test_guest_catalog_is_opt_in_and_excludes_private_fields(self):
        path = "/api/public-documents/?tree=1"
        doc = DocumentNode.objects.create(
            kind="document", parent=self.folder, title="Текст", content="Содержание",
            attachment="private.pdf",
        )
        self.assertEqual(self.client.get(path).json()[0]["children"], [])
        detail = f"/api/nodes/{doc.pk}/"
        for url in (detail, detail + "attachment-preview/", "/api/nodes/tree/",
                    "/api/nodes/archive-tree/", "/api/accounts/", "/media/private.pdf"):
            self.assertEqual(self.client.get(url).status_code, 403)
        self.assertEqual(self.client.post("/api/nodes/").status_code, 403)
        self.assertEqual(self.client.patch(detail).status_code, 403)
        self.assertEqual(self.client.delete(detail).status_code, 403)
        self.assertEqual(self.client.post(path).status_code, 405)
        self.client.force_login(self.admin)
        result = self.client.patch(detail, {"is_public": True}, content_type="application/json")
        self.assertEqual(result.status_code, 200, result.content)
        self.client.logout()
        self.assertEqual(self.client.get(path).json(), [{
            "id": self.folder.pk, "title": self.folder.title, "kind": "folder", "type": "folder", "parent_id": None,
            "children": [{
                "id": doc.pk, "title": doc.title, "kind": "document", "content": doc.content,
                "type": "document", "parent_id": self.folder.pk, "children": [],
                "document_number": "", "document_date": None, "has_expiry": False, "expiry_date": None,
            }],
        }])
        DocumentNode.objects.filter(pk=doc.pk).update(is_archived=True)
        self.assertEqual(self.client.get(path).json()[0]["children"], [])

    def test_public_folder_refresh(self):
        path = "/api/public-documents/?tree=1"
        self.client.force_login(self.operator)
        self.assertEqual(self.client.get(path).json()[0]["children"], [])
        folder = DocumentNode.objects.create(kind="folder", title="Раздел", parent=self.folder, is_public=True)
        DocumentNode.objects.create(kind="document", title="Закрытый", parent=folder)
        self.assertEqual(self.client.get(path).json()[0]["children"], [
            {"kind": "folder", "type": "folder", "parent_id": self.folder.pk, "title": folder.title, "id": folder.pk, "children": []}
        ])
        doc = DocumentNode.objects.create(kind="document", title="Открытый", parent=folder, is_public=True)
        self.assertEqual(self.client.get(path).json()[0]["children"][0]["children"][0]["id"], doc.pk)
        DocumentNode.objects.filter(pk=folder.pk).update(is_archived=True)
        self.assertEqual(self.client.get(path).json()[0]["children"], [])

    def test_default_public_tree_blocks_closed_and_archived_paths(self):
        url = "/api/public-documents/"
        create = DocumentNode.objects.create
        sub = create(kind="folder", parent=self.folder, title="Подраздел", is_public=True)
        leaf = create(kind="folder", parent=sub, title="Вложенная", is_public=True)
        doc = create(kind="document", parent=leaf, title="Инструкция", is_public=True)
        create(kind="document", parent=leaf, title="Закрытый")
        create(kind="document", parent=leaf, title="Архивный", is_public=True, is_archived=True)
        for archived in (False, True):
            hidden = create(kind="folder", parent=sub, title="Скрытый", is_public=archived, is_archived=archived)
            create(kind="document", parent=hidden, title="Не выдавать", is_public=True)

        response = self.client.get(url)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), self.client.get(url + "?tree=1").json())
        nodes = response.json()
        for expected in (self.folder, sub, leaf, doc):
            item, = nodes
            self.assertEqual((item["id"], item["parent_id"], item["type"]),
                             (expected.pk, expected.parent_id, expected.kind))
            nodes = item["children"]
        self.assertEqual(nodes, [])
        DocumentNode.objects.filter(pk=sub.pk).update(is_public=False)
        self.assertEqual(self.client.get(url).json()[0]["children"], [])
        self.assertEqual(self.client.get(url + "?tree=0").json(), [])

    def test_default_tree_follows_admin_moves_without_restart(self):
        url = "/api/public-documents/"
        self.client.force_login(self.admin)

        def add(kind, title, parent):
            response = self.client.post("/api/nodes/", {
                "kind": kind, "title": title, "parent": parent, "is_public": True,
            }, content_type="application/json")
            self.assertEqual(response.status_code, 201, response.content)
            return response.json()["id"]

        branch = add("folder", "Подраздел", self.folder.pk)
        leaf = add("folder", "Вложенная папка", branch)
        doc = add("document", "Документ", leaf)
        guest = self.client_class()
        nested, = guest.get(url).json()[0]["children"][0]["children"]
        self.assertEqual(nested["children"][0]["id"], doc)
        response = self.client.patch(f"/api/nodes/{leaf}/", {"parent": self.folder.pk},
                                     content_type="application/json")
        self.assertEqual(response.status_code, 200, response.content)
        admin_children = self.client.get("/api/nodes/tree/").json()[0]["children"]
        children = guest.get(url).json()[0]["children"]
        self.assertEqual([c["id"] for c in children], [c["id"] for c in admin_children])
        by_id = {c["id"]: c for c in children}
        self.assertEqual(by_id[branch]["children"], [])
        self.assertEqual(by_id[leaf]["parent_id"], self.folder.pk)
        self.assertEqual(by_id[leaf]["children"][0]["id"], doc)

    def test_nested_publication_and_archived_ancestor(self):
        folder = DocumentNode.objects.create(kind="folder", title="Вложенная", parent=self.folder, is_public=True)
        self.client.force_login(self.admin)
        for public in (False, True):
            response = self.client.post("/api/nodes/", {
                "kind": "document", "title": str(public), "parent": folder.pk,
                "is_public": str(public).lower(),
            })
            self.assertEqual(response.status_code, 201, response.content)
        docs = self.client.get("/api/nodes/tree/").json()[0]["children"][0]["children"]
        self.assertEqual(len(docs), 2)
        self.client.logout()
        path = "/api/public-documents/?tree=1"
        hidden = DocumentNode.objects.create(kind="folder", title="Скрытая", parent=self.folder)
        DocumentNode.objects.create(kind="document", title="Закрытый", parent=hidden)
        root, = self.client.get(path).json()
        self.assertEqual(root["id"], self.folder.pk)
        nested, = root["children"]
        self.assertEqual(nested["id"], folder.pk)
        self.assertEqual([d["title"] for d in nested["children"]], ["True"])
        DocumentNode.objects.filter(pk=self.folder.pk).update(is_archived=True)
        self.assertEqual(self.client.get(path).json(), [])

    def test_guest_order_matches_admin_at_root_and_inside_folders(self):
        create = DocumentNode.objects.create
        for parent in (None, self.folder):
            for title in ("Я", "А"):
                branch = create(kind="folder", parent=parent, title=title, description="Служебное", is_public=True)
                create(kind="document", parent=branch, title="Текст", is_public=True)
            for title in ("А", "М", "М"):
                create(kind="document", parent=parent, title=title, is_public=True)

        def structure(nodes):
            return [(n["id"], structure(n.get("children", []))) for n in nodes]

        self.client.force_login(self.admin)
        expected = structure(self.client.get("/api/nodes/tree/").json())
        self.client.logout()
        response = self.client.get("/api/public-documents/?tree=1")
        self.assertEqual(structure(response.json()), expected)
        self.assertNotIn("description", response.json()[0])

    def test_legacy_guest_list_keeps_original_fields_and_order(self):
        create = DocumentNode.objects.create
        create(kind="document", title="Закрытый", parent=self.folder)
        nested = create(kind="document", title="Я", parent=self.folder, is_public=True,
                        attachment="hidden.pdf")
        root = create(kind="document", title="А", is_public=True)
        self.assertEqual(self.client.get("/api/public-documents/?tree=0").json(), [
            {"id": doc.pk, "title": doc.title, "content": "", "document_number": "",
             "document_date": None, "has_expiry": False, "expiry_date": None}
            for doc in (root, nested)
        ])


class LegacyCatalogTests(TestCase):
    def test_admin_on_schema_without_attachment_flag(self):
        from unittest.mock import patch
        from django.db import connection
        from django.test.utils import CaptureQueriesContext

        admin = get_user_model().objects.create_user("legacy_editor", is_staff=True)
        self.client.force_login(admin)
        folder = DocumentNode.objects.create(title="Раздел")
        doc = DocumentNode.objects.create(title="Документ", kind="document", parent=folder)
        with patch("apps.documents.views.supports_public_attachments", return_value=False), CaptureQueriesContext(connection) as queries:
            root, = self.client.get("/api/nodes/tree/").json()
            self.assertFalse(root["children"][0]["is_attachment_public"])
            self.assertEqual(self.client.get("/api/nodes/archive-tree/").status_code, 200)
            detail = f"/api/nodes/{doc.pk}/"
            for data, code in [({"title": "Правка"}, 200), ({"is_attachment_public": True}, 400)]:
                response = self.client.patch(detail, data, content_type="application/json")
                self.assertEqual(response.status_code, code)
        for query in queries:
            self.assertNotIn("is_attachment_public", query["sql"])
