from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("documents", "0002_document_content_attachment")]

    operations = [
        migrations.AddField(
            model_name="documentnode",
            name="has_expiry",
            field=models.BooleanField(default=False, verbose_name="Требуется срок действия"),
        ),
    ]
