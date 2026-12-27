from rest_framework.routers import DefaultRouter
from django.urls import path
from .views import DocumentNodeViewSet, public_documents, public_document_attachment, public_document_attachment_preview

router = DefaultRouter()
router.register("nodes", DocumentNodeViewSet, basename="node")
urlpatterns = [
    path("public-documents/", public_documents),
    path("public-documents/<int:pk>/attachment/<str:filename>", public_document_attachment, name="public-document-attachment"),
    path("public-documents/<int:pk>/attachment-preview/", public_document_attachment_preview),
    *router.urls,
]

