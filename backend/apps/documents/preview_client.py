import json
from http.client import HTTPConnection, HTTPException

from django.conf import settings

from preview.parser import MAX_UPLOAD, render


def attachment_preview(attachment):
    suffix = attachment.name.rsplit(".", 1)[-1].lower()
    if suffix not in ("docx", "xlsx"):
        return {"detail": "Предпросмотр поддерживает Word .docx и Excel .xlsx."}, 415
    try:
        if attachment.size > MAX_UPLOAD:
            return {"detail": "Вложение превышает 32 МиБ."}, 413
        with attachment.open("rb") as stream:
            if not settings.PREVIEW_HOST:
                return render(stream, suffix)
            conn = HTTPConnection(settings.PREVIEW_HOST, timeout=15)
            try:
                conn.request("POST", f"/preview/{suffix}", body=stream,
                             headers={"Content-Length": str(attachment.size),
                                      "Content-Type": "application/octet-stream"})
                response = conn.getresponse()
                if response.status in (200, 400, 413, 415):
                    return json.load(response), response.status
            finally:
                conn.close()
    except (OSError, HTTPException, ValueError):
        pass
    return {"detail": "Сервис предпросмотра временно недоступен."}, 503
