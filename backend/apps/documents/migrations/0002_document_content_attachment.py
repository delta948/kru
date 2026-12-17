from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("documents", "0001_initial")]
    operations = [
        migrations.AddField(
            model_name="documentnode",
            name="content",
            field=models.TextField(blank=True, verbose_name="Содержание документа"),
        ),
        migrations.AddField(
            model_name="documentnode",
            name="attachment",
            field=models.FileField(blank=True, null=True, upload_to="documents/attachments/%Y/%m/", verbose_name="Прикреплённый файл"),
        ),
    ]
