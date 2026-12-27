from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("documents", "0008_documentnode_is_public")]

    operations = [
        migrations.AddField(
            model_name="documentnode",
            name="is_attachment_public",
            field=models.BooleanField(default=False, verbose_name="Показывать вложение без входа"),
        ),
    ]
