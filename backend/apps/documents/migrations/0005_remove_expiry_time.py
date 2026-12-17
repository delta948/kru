from django.db import migrations


class Migration(migrations.Migration):
    dependencies = [("documents", "0004_documentnode_expiry_datetime")]

    operations = [
        migrations.RemoveField(model_name="documentnode", name="expiry_time"),
    ]
