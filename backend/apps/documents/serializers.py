from rest_framework import serializers
from django.utils import timezone
from .models import DocumentNode


class DocumentNodeSerializer(serializers.ModelSerializer):
    children = serializers.SerializerMethodField()

    class Meta:
        model = DocumentNode
        fields = ["id", "title", "kind", "parent", "description", "content", "attachment", "document_number",
                  "document_date", "has_expiry", "expiry_date", "is_archived", "archived_at",
                  "created_at", "updated_at", "children"]
        read_only_fields = ["is_archived", "archived_at", "created_at", "updated_at", "children"]

    def to_representation(self, instance):
        data = super().to_representation(instance)
        if instance.attachment:
            data["attachment"] = instance.attachment.url
        return data

    def get_children(self, obj):
        if self.context.get("tree", False):
            archive_state = self.context.get("archive_state", False)
            children = obj.children.filter(is_archived=archive_state)
            return DocumentNodeSerializer(children, many=True, context=self.context).data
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
        return attrs

