from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):
    initial = True
    dependencies = []
    operations = [
        migrations.CreateModel(
            name="DocumentNode",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("title", models.CharField(max_length=255, verbose_name="Название")),
                ("kind", models.CharField(choices=[("folder", "Папка"), ("document", "Документ")], default="folder", max_length=16, verbose_name="Тип")),
                ("description", models.TextField(blank=True, verbose_name="Описание")),
                ("document_number", models.CharField(blank=True, max_length=100, verbose_name="Номер документа")),
                ("document_date", models.DateField(blank=True, null=True, verbose_name="Дата документа")),
                ("created_at", models.DateTimeField(auto_now_add=True, verbose_name="Создан")),
                ("updated_at", models.DateTimeField(auto_now=True, verbose_name="Изменён")),
                ("parent", models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.CASCADE, related_name="children", to="documents.documentnode", verbose_name="Родительская папка")),
            ],
            options={"verbose_name": "Элемент", "verbose_name_plural": "Элементы", "ordering": ["title", "id"]},
        ),
    ]

