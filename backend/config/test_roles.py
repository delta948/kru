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
        cls.folder = DocumentNode.objects.create(kind="folder", title="Раздел")

    def test_operator_read_only(self):
        self.client.force_login(self.operator)
        detail = f"/api/nodes/{self.folder.pk}/"
        for path in ("/api/nodes/tree/", "/api/nodes/archive-tree/", detail):
            self.assertEqual(self.client.get(path).status_code, 200)
        for method, path in (("post", "/api/nodes/"), ("patch", detail),
                             ("put", detail), ("delete", detail), ("post", detail + "restore/")):
            with self.subTest(method=method, path=path):
                self.assertEqual(getattr(self.client, method)(path).status_code, 403)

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
