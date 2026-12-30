from pathlib import PurePosixPath, PureWindowsPath
from uuid import uuid4

from django.core.exceptions import ValidationError
from django.db import models, transaction
from django.utils import timezone


def attachment_path(instance, filename):
    # Keep the physical path short even on filesystems with byte-based limits.
    prefix = f"documents/attachments/{timezone.now():%Y/%m}/"
    if (len(filename.encode("utf-8")) <= 80 and filename.isascii()
            and not PureWindowsPath(filename).is_reserved()
            and all(c.isalnum() or c in "._-" for c in filename)
            and not filename.endswith(".")):
        return prefix + filename
    suffix = PurePosixPath(filename).suffix
    if len(suffix) > 16 or not suffix[1:].isascii() or not suffix[1:].isalnum():
        suffix = ""
    return prefix + uuid4().hex + suffix


class DocumentNodeBehavior:
    class Kind(models.TextChoices):
        FOLDER = "folder", "Папка"
        DOCUMENT = "document", "Документ"

    def __str__(self):
        return self.title

    def clean(self):
        limit = self._meta.get_field("attachment").max_length
        if self.attachment and len(self.attachment.name) > limit:
            raise ValidationError({"attachment": f"Максимальная длина пути — {limit} символов."})
        if self.kind == self.Kind.DOCUMENT and self.pk and self.children.exists():
            raise ValidationError("Документ не может содержать вложенные элементы.")
        if self.parent_id:
            if self.parent.kind != self.Kind.FOLDER:
                raise ValidationError("Родительским элементом может быть только папка.")
            if self.pk and self.parent_id == self.pk:
                raise ValidationError("Нельзя переместить элемент внутрь себя.")
            if self.pk and self.parent_id and self._is_descendant(self.parent_id):
                raise ValidationError("Нельзя переместить папку внутрь своего потомка.")

    def _is_descendant(self, candidate_id):
        current = type(self).objects.filter(pk=candidate_id).values_list("parent_id", flat=True).first()
        while current:
            if current == self.pk:
                return True
            current = type(self).objects.filter(pk=current).values_list("parent_id", flat=True).first()
        return False

    def save(self, *args, **kwargs):
        if self.attachment and not self.attachment._committed:
            self.attachment_name = PurePosixPath(self.attachment.name).name
        elif not self.attachment:
            self.attachment_name = ""
        if kwargs.get("update_fields") and "attachment" in kwargs["update_fields"]:
            kwargs["update_fields"] = {*kwargs["update_fields"], "attachment_name"}
        self.full_clean()
        return super().save(*args, **kwargs)

    @classmethod
    @transaction.atomic
    def move(cls, node, parent):
        node.parent = parent
        node.save(update_fields=["parent", "updated_at"])
        return node

    @classmethod
    def archive_expired(cls):
        """Archive expired nodes and every descendant of an expired folder."""
        expired_ids = list(cls.objects.filter(
            is_archived=False, has_expiry=True, expiry_date__lt=timezone.localdate(),
        ).values_list("id", flat=True))
        if not expired_ids:
            return 0
        archive_ids = set(expired_ids)
        frontier = expired_ids
        while frontier:
            children = list(cls.objects.filter(parent_id__in=frontier, is_archived=False).values_list("id", flat=True))
            frontier = [node_id for node_id in children if node_id not in archive_ids]
            archive_ids.update(frontier)
        return cls.objects.filter(id__in=archive_ids, is_archived=False).update(
            is_archived=True, archived_at=timezone.now(),
        )

    @classmethod
    @transaction.atomic
    def restore_from_archive(cls, node, parent=None):
        """Restore an archived node and its archived subtree into an active folder."""
        restore_ids = {node.pk}
        frontier = [node.pk]
        while frontier:
            children = list(cls.objects.filter(parent_id__in=frontier, is_archived=True).values_list("id", flat=True))
            frontier = [node_id for node_id in children if node_id not in restore_ids]
            restore_ids.update(frontier)
        today = timezone.localdate()
        cls.objects.filter(id__in=restore_ids, expiry_date__lt=today).update(has_expiry=False, expiry_date=None)
        cls.objects.filter(id__in=restore_ids).update(is_archived=False, archived_at=None)
        cls.objects.filter(pk=node.pk).update(parent=parent, updated_at=timezone.now())
        return cls.objects.get(pk=node.pk)


class DocumentNode(DocumentNodeBehavior, models.Model):
    title = models.CharField("Название", max_length=255)
    kind = models.CharField("Тип", max_length=16, choices=DocumentNodeBehavior.Kind.choices, default=DocumentNodeBehavior.Kind.FOLDER)
    parent = models.ForeignKey(
        "self", verbose_name="Родительская папка", related_name="children",
        null=True, blank=True, on_delete=models.CASCADE,
    )
    description = models.TextField("Описание", blank=True)
    content = models.TextField("Содержание документа", blank=True)
    attachment = models.FileField("Прикреплённый файл", upload_to=attachment_path, max_length=2048, blank=True, null=True)
    attachment_name = models.CharField("Исходное имя файла", max_length=2048, blank=True, editable=False)
    document_number = models.CharField("Номер документа", max_length=100, blank=True)
    document_date = models.DateField("Дата документа", null=True, blank=True)
    has_expiry = models.BooleanField("Требует указывать срок действия", default=False)
    expiry_date = models.DateField("Действует до", null=True, blank=True)
    is_public = models.BooleanField("Показывать без входа", default=False)
    is_attachment_public = models.BooleanField("Показывать вложение без входа", default=False)
    is_archived = models.BooleanField("В архиве", default=False, db_index=True)
    archived_at = models.DateTimeField("Архивирован", null=True, blank=True)
    created_at = models.DateTimeField("Создан", auto_now_add=True)
    updated_at = models.DateTimeField("Изменён", auto_now=True)

    class Meta:
        ordering = ["title", "id"]
        verbose_name = "Элемент"
        verbose_name_plural = "Элементы"


def legacy_document_model():
    # Render the same model without the 0009 field in an isolated registry.
    # Self-references and cascading deletes must also use the old schema.
    from django.db.migrations.state import ModelState, StateApps

    state = ModelState.from_model(DocumentNode)
    del state.fields["is_attachment_public"]
    del state.fields["attachment_name"]
    state.options["managed"] = False
    key = (state.app_label, state.name_lower)
    return StateApps(set(), {key: state}).get_model(*key)
