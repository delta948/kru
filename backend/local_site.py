"""Serve the existing frontend build and Django API together on localhost."""
from pathlib import Path
import mimetypes
import os

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings")
import django
django.setup()

from django.conf import settings
from django.core.management import call_command
from django.urls import include, path
from django.views.static import serve

dist = Path(__file__).resolve().parents[1] / "frontend" / "dist"
mimetypes.add_type("text/javascript", ".js")
mimetypes.add_type("text/css", ".css")
urlpatterns = [path("", include(settings.ROOT_URLCONF))]
settings.ROOT_URLCONF = __name__
urlpatterns += [
    path("", serve, {"document_root": dist, "path": "index.html"}),
    path("<path:path>", serve, {"document_root": dist}),
]

if __name__ == "__main__":
    if not (dist / "index.html").is_file():
        raise SystemExit("Run npm run build in frontend first.")
    call_command("runserver", "127.0.0.1:5173", use_reloader=False)
