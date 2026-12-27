"""Internal HTTP boundary. Only the API shares this container's network."""
import io
import json
from http import HTTPStatus

from .parser import MAX_UPLOAD, render


def application(environ, start_response):
    path = environ["PATH_INFO"]
    if path == "/health":
        data, code = {"status": "ok"}, 200
    elif environ["REQUEST_METHOD"] != "POST" or path not in ("/preview/docx", "/preview/xlsx"):
        data, code = {"detail": "Маршрут не найден."}, 404
    else:
        try:
            size = int(environ.get("CONTENT_LENGTH") or 0)
        except ValueError:
            size = 0
        if size <= 0:
            data, code = {"detail": "Пустое вложение."}, 400
        elif size > MAX_UPLOAD:
            data, code = {"detail": "Вложение превышает 32 МиБ."}, 413
        else:
            data, code = render(io.BytesIO(environ["wsgi.input"].read(size)), path.split("/")[-1])
    body = json.dumps(data, ensure_ascii=False).encode()
    start_response(f"{code} {HTTPStatus(code).phrase}", [
        ("Content-Type", "application/json"), ("Content-Length", str(len(body))),
    ])
    return [body]
