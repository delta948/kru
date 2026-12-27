FROM python:3.13-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt "gunicorn>=23,<26" \
    && mkdir /data /app/staticfiles && chown 10001:10001 /data /app/staticfiles
COPY apps apps
COPY config config
COPY preview/*.py preview/
COPY manage.py .
USER 10001:10001
CMD ["gunicorn", "--bind=0.0.0.0:8000", "--workers=2", "--timeout=45", "config.wsgi:application"]
