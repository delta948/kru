FROM python:3.13-slim
WORKDIR /app
RUN pip install --no-cache-dir "gunicorn>=23,<26"
COPY *.py preview/
USER 10001:10001
CMD ["gunicorn", "--bind=0.0.0.0:8001", "--workers=2", "--timeout=20", "preview.wsgi:application"]
