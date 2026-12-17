from django.contrib import admin
from .models import DocumentNode


@admin.register(DocumentNode)
class DocumentNodeAdmin(admin.ModelAdmin):
    list_display = ("title", "kind", "parent", "updated_at")
    list_filter = ("kind",)
    search_fields = ("title", "document_number", "description")

