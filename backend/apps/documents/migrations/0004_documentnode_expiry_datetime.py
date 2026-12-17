from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("documents", "0003_documentnode_has_expiry")]

    operations = [
        migrations.AddField(
            model_name="documentnode",
            name="expiry_date",
            field=models.DateField(blank=True, null=True, verbose_name="????????? ??"),
        ),
        migrations.AddField(
            model_name="documentnode",
            name="expiry_time",
            field=models.TimeField(blank=True, null=True, verbose_name="????? ????????? ????????"),
        ),
    ]
