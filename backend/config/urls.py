from django.contrib import admin
from django.urls import include, path
from django.conf import settings
from django.http import HttpResponseForbidden
from django.views.decorators.cache import never_cache
from django.views.decorators.clickjacking import xframe_options_sameorigin
from django.views.static import serve
from . import accounts


@never_cache
@xframe_options_sameorigin
def document_media(request, path):
    if not accounts.can_manage_documents(request.user):
        return HttpResponseForbidden()
    response = serve(request, path, document_root=settings.MEDIA_ROOT)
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

