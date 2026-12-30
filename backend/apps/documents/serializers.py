from unicodedata import normalize

from django.db import transaction
from rest_framework import serializers
from django.utils import timezone
from .models import DocumentNode, legacy_document_model
from .public_access import public_attachment_type


class DocumentNodeSerializer(serializers.ModelSerializer):
    children = serializers.SerializerMethodField()

    class Meta:
        model = DocumentNode
        fields = ["id", "title", "kind", "parent", "description", "is_public", "is_attachment_public", "content", "attachment", "document_number",
                  "document_date", "has_expiry", "expiry_date", "is_archived", "archived_at",
                  "created_at", "updated_at", "children"]
        read_only_fields = ["is_archived", "archived_at", "created_at", "updated_at", "children"]

    def to_representation(self, instance):
        data = super().to_representation(instance)
        if instance.attachment:
            data["attachment"] = instance.attachment.url
            if getattr(instance, "attachment_name", ""):
                data["attachment_name"] = instance.attachment_name
        return data

    @transaction.atomic
    def create(self, validated_data):
        request = self.context.get("request")
        if request and request.query_params.get("folder_import") == "1":
            title = normalize("NFC", validated_data["title"])
            validated_data["title"] = title
            siblings = self.Meta.model.objects.filter(
                parent=validated_data.get("parent"), kind=validated_data.get("kind", DocumentNode.Kind.FOLDER),
                is_archived=False, title=title,
            )
            existing = siblings.first()
            if existing:
                return existing
        return super().create(validated_data)

    def get_children(self, obj):
        if self.context.get("tree", False):
            archive_state = self.context.get("archive_state", False)
            children = obj.children.filter(is_archived=archive_state)
            return type(self)(children, many=True, context=self.context).data
        return []

    def validate(self, attrs):
        kind = attrs.get("kind", getattr(self.instance, "kind", DocumentNode.Kind.FOLDER))
        parent = attrs.get("parent", getattr(self.instance, "parent", None))
        has_expiry = attrs.get("has_expiry", getattr(self.instance, "has_expiry", False))
        expiry_date = attrs.get("expiry_date", getattr(self.instance, "expiry_date", None))
        if has_expiry and not expiry_date:
            raise serializers.ValidationError({"expiry_date": "Укажите срок действия."})
        if has_expiry and expiry_date <= timezone.localdate():
            raise serializers.ValidationError({"expiry_date": "Срок действия должен быть позже сегодняшней даты."})
        if parent and parent.is_archived:
            raise serializers.ValidationError({"parent": "Нельзя добавить элемент в архивную папку."})
        if kind == DocumentNode.Kind.DOCUMENT and parent and parent.kind != DocumentNode.Kind.FOLDER:
            raise serializers.ValidationError({"parent": "Документ можно поместить только в папку."})
        if kind == DocumentNode.Kind.DOCUMENT and self.instance and self.instance.children.exists():
            raise serializers.ValidationError({"kind": "Папка с элементами не может стать документом."})
        if self.instance and parent and parent.pk == self.instance.pk:
            raise serializers.ValidationError({"parent": "Нельзя переместить элемент внутрь себя."})
        if self.instance and parent and self.instance._is_descendant(parent.pk):
            raise serializers.ValidationError({"parent": "Нельзя переместить папку внутрь своего потомка."})
        is_public = attrs.get("is_public", getattr(self.instance, "is_public", False))
        attachment = attrs.get("attachment", getattr(self.instance, "attachment", None))
        # Replacement must be explicitly approved again; unpublishing also clears approval.
        default_attachment_public = False if "attachment" in attrs else getattr(self.instance, "is_attachment_public", False)
        is_attachment_public = attrs.get("is_attachment_public", default_attachment_public)
        if kind != DocumentNode.Kind.DOCUMENT or not is_public or not attachment:
            if attrs.get("is_attachment_public"):
                raise serializers.ValidationError({"is_attachment_public": "Сначала откройте документ для гостей и прикрепите файл."})
            attrs["is_attachment_public"] = False
        elif is_attachment_public:
            if not public_attachment_type(attachment):
                raise serializers.ValidationError({"is_attachment_public": "Для открытых вложений разрешены фото, PDF, DOCX и XLSX."})
            attrs["is_attachment_public"] = True
        elif "attachment" in attrs:
            attrs["is_attachment_public"] = False
        return attrs


class LegacyDocumentNodeSerializer(DocumentNodeSerializer):
    is_attachment_public = serializers.BooleanField(default=False)

    class Meta(DocumentNodeSerializer.Meta):
        model = legacy_document_model()

    def validate(self, attrs):
        if attrs.pop("is_attachment_public", False):
            raise serializers.ValidationError({
                "is_attachment_public": "Публикация вложений недоступна в этой версии базы данных."
            })
        attrs = super().validate(attrs)
        attrs.pop("is_attachment_public", None)
        return attrs
