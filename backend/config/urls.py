from pathlib import PurePosixPath

from django.contrib import admin
from django.urls import include, path
from django.conf import settings
from django.http import HttpResponseForbidden
from django.views.decorators.cache import never_cache
from django.views.decorators.clickjacking import xframe_options_sameorigin
from django.views.static import serve
from django.utils.http import content_disposition_header
from . import accounts


@never_cache
@xframe_options_sameorigin
def document_media(request, path):
    if not accounts.can_manage_documents(request.user):
        return HttpResponseForbidden()
    response = serve(request, path, document_root=settings.MEDIA_ROOT)
    # Only preview known image formats and PDFs inline. Other uploads are
    # downloaded byte-for-byte, including archives with encoded suffixes.
    response["X-Content-Type-Options"] = "nosniff"
    inline = {"application/pdf", "image/png", "image/jpeg", "image/gif", "image/webp", "image/bmp"}
    if response.get("Content-Type") not in inline or response.has_header("Content-Encoding"):
        del response["Content-Encoding"]
        response["Content-Type"] = "application/octet-stream"
        response["Content-Disposition"] = content_disposition_header(True, PurePosixPath(path).name)
    if response.get("Content-Type") != "application/pdf":
        response["Content-Security-Policy"] = "sandbox"
    return response

urlpatterns = [
    path("admin/", admin.site.urls),
    path("api/session/", accounts.session),
    path("api/accounts/", accounts.accounts),
    path("api/accounts/<int:pk>/", accounts.account),
    path("api/", include("apps.documents.urls")),
    path("media/<path:path>", document_media),
]

