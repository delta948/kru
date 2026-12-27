from django.contrib.auth import get_user_model
from django.test import TestCase

from .models import DocumentNode


class PublicCatalogPathTests(TestCase):
    urls = ("/api/public-documents/", "/api/public-documents/?tree=1")

    @classmethod
    def setUpTestData(cls):
        cls.operator = get_user_model().objects.create_user("catalog-reader")
        create = DocumentNode.objects.create
        cls.root = create(title="Раздел", description="Служебное описание")
        cls.sub = create(title="Подраздел", parent=cls.root)
        cls.doc = create(title="Разрешённый", kind="document", parent=cls.sub, is_public=True)
        create(title="Закрытый", kind="document", parent=cls.sub, content="Скрытый текст")
        sibling = create(title="Соседний раздел", parent=cls.root)
        create(title="Внутренний", kind="document", parent=sibling)
        archived = create(title="Архив", parent=cls.root, is_archived=True)
        create(title="Из архива", kind="document", parent=archived, is_public=True)

    def setUp(self):
        self.client.force_login(self.operator)

    def test_anonymous_access_still_requires_public_ancestors(self):
        self.client.logout()
        for url in (*self.urls, "/api/public-documents/?tree=0"):
            self.assertEqual(self.client.get(url).json(), [])

    def test_unpublished_document_never_creates_a_path(self):
        DocumentNode.objects.filter(pk=self.doc.pk).update(is_public=False)
        for url in (*self.urls, "/api/public-documents/?tree=0"):
            self.assertEqual(self.client.get(url).json(), [])

    def test_internal_path_does_not_grant_public_attachment_access(self):
        DocumentNode.objects.filter(pk=self.doc.pk).update(
            attachment="private.pdf", is_attachment_public=True,
        )
        self.assertEqual(self.client.get(self.urls[0]).json(), [])
        for suffix in ("attachment/private.pdf", "attachment-preview/"):
            url = f"/api/public-documents/{self.doc.pk}/{suffix}"
            self.assertEqual(self.client.get(url).status_code, 404)

    def test_archived_root_stops_all_descendants(self):
        DocumentNode.objects.filter(pk__in=[self.root.pk, self.sub.pk]).update(is_public=True)
        DocumentNode.objects.filter(pk=self.root.pk).update(is_archived=True)
        for url in (*self.urls, "/api/public-documents/?tree=0"):
            self.assertEqual(self.client.get(url).json(), [])

    def test_operator_cannot_see_a_document_through_a_closed_parent(self):
        for folder in (self.root, self.sub):
            DocumentNode.objects.filter(pk__in=[self.root.pk, self.sub.pk]).update(is_public=True)
            DocumentNode.objects.filter(pk=folder.pk).update(is_public=False)
            for url in (*self.urls, "/api/public-documents/?tree=0"):
                response = self.client.get(url)
                self.assertEqual(response.status_code, 200)
                nodes = response.json()
                if folder == self.sub and "tree=0" not in url:
                    root, = nodes
                    self.assertEqual(root["id"], self.root.pk)
                    nodes = root["children"]
                self.assertEqual(nodes, [])

    def test_only_the_path_to_the_approved_document_is_returned(self):
        DocumentNode.objects.filter(pk__in=[self.root.pk, self.sub.pk]).update(is_public=True)
        for url in self.urls:
            response = self.client.get(url)
            self.assertEqual(response.status_code, 200)
            nodes = response.json()
            for expected in (self.root, self.sub, self.doc):
                node, = nodes
                self.assertEqual(node["id"], expected.pk)
                self.assertEqual(node["parent_id"], expected.parent_id)
                self.assertEqual(node["type"], expected.kind)
                if expected.kind == "folder":
                    self.assertEqual(set(node), {"id", "parent_id", "type", "kind", "title", "children"})
                nodes = node["children"]
            self.assertEqual(nodes, [])
        DocumentNode.objects.filter(pk=self.doc.pk).update(is_public=False)
        self.assertEqual(self.client.get(self.urls[0]).json()[0]["children"][0]["children"], [])
