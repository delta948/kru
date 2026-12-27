# Книга руководящих документов

Веб-приложение с backend на Django REST Framework и frontend на React + TypeScript.

## Запуск на одном сервере

Используются Docker Engine и Docker Compose v2. Из корня проекта выполните команды в Bash или Zsh. При первом запуске создаётся отдельная пустая база. Если нужно перенести текущие данные, сначала прочитайте раздел о переносе ниже.

```sh
if [ ! -e .env ]; then
  (umask 077; sed "s/^DJANGO_SECRET_KEY=$/DJANGO_SECRET_KEY=$(openssl rand -hex 48)/" .env.example > .env)
fi
docker compose config --quiet
docker compose up -d --build
docker compose ps -a
docker compose exec api python manage.py createsuperuser
curl -fsS http://127.0.0.1:8080/api/session/
```

Откройте http://127.0.0.1:8080 на сервере. Для доступа с рабочего компьютера через SSH используйте `ssh -L 8080:127.0.0.1:8080 user@server`, затем откройте тот же адрес на компьютере.

| Сервис | Назначение |
| --- | --- |
| frontend | Nginx отдаёт сборку React и проксирует /api/, /admin/ и /media/ в Django. По умолчанию доступен только на 127.0.0.1:8080. |
| api | Django REST Framework и Gunicorn. Проверяет сессии и права, управляет пользователями, каталогом и вложениями. |
| preview | Внутренний сервис извлечения содержимого DOCX и XLSX. Получает байты файла по POST /preview/docx или /preview/xlsx. Не подключён к базе и томам приложения. |
| init | Одноразовый запуск миграций и сбор статики Django. Завершение с кодом 0 означает успех. |

Для HTTPS разместите перед 127.0.0.1:8080 обратный прокси с TLS и передачей исходного Host. В .env укажите DJANGO_ALLOWED_HOSTS=kru.example.org, DJANGO_CSRF_TRUSTED_ORIGINS=https://kru.example.org и KRU_HTTPS=1, подставив свой домен. Затем выполните `docker compose up -d`. Не публикуйте тестовые учётные записи с общим паролем.

В конфигурации сохранена SQLite для одного сервера. Том data содержит базу и вложения. Не используйте `docker compose down -v`, если хотите сохранить данные. Для резервной копии остановите запись в базу, скопируйте весь каталог /data и сохраните .env отдельно. Диагностика доступна через `docker compose logs --tail=100 init api preview frontend`.

### Перенос локальных данных при первом запуске

Только для нового пустого тома. Остановите локальный Django, сделайте резервную копию и перенесите каталог backend/media и файл backend/db.sqlite3 на сервер вне Git. После создания .env, до первого запуска Compose, выполните из корня проекта следующие команды.

```sh
docker compose build init
docker compose run --rm --no-deps -v "$PWD/backend:/source:ro" init sh -ec '
  test -s /source/db.sqlite3 && test ! -e /data/db.sqlite3 && test ! -e /data/media || exit 1
  cp /source/db.sqlite3 /data/db.sqlite3
  if test -d /source/media; then cp -R /source/media /data/media; fi'
docker compose up -d --build
```

При переносе существующего главного администратора повторно создавать его не требуется. Измените тестовые пароли командой `docker compose exec api python manage.py changepassword ИМЯ` для каждой учётной записи.

### Независимое обновление

- Интерфейс можно пересобрать командой `docker compose up -d --no-deps --build frontend`.
- Предпросмотр можно пересобрать командой `docker compose up -d --no-deps --build preview`.
- При изменении моделей или API выполните `docker compose up -d --build`, чтобы применить миграции.
- Лимит тела запроса Nginx составляет 64 МиБ. Для предпросмотра действуют ограничения в 32 МиБ на исходный файл и 64 МиБ на распакованные данные. Если preview недоступен, запрос предпросмотра возвращает 503. Каталог и скачивание продолжают работать.
- При локальном запуске без PREVIEW_HOST тот же обработчик работает внутри Django. Для отдельного процесса укажите PREVIEW_HOST в формате host:port.

## Запуск backend

```powershell
cd backend
py -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
python manage.py migrate
python manage.py createsuperuser
python manage.py runserver
```

API доступно по адресу `http://127.0.0.1:8000/api/`. Дерево: `GET /api/nodes/tree/`. CRUD: `/api/nodes/`.

## Запуск frontend

В другом терминале:

```powershell
cd frontend
npm install
npm run dev
```

Frontend откроется по адресу `http://localhost:5173`. Vite направляет запросы `/api` и `/media` в Django на `http://127.0.0.1:8000`. Если Django запущен на другом порту, задайте `DJANGO_PROXY_TARGET` перед запуском Vite. Если прокси меняет заголовок Host, добавьте адрес фронтенда в `DJANGO_CSRF_TRUSTED_ORIGINS`. При развёртывании страницы, API и вложения должны быть доступны с одного origin.

## Пользователи

- Оператор просматривает каталог, архив и вложения.
- Администратор также создаёт, редактирует, удаляет и восстанавливает документы и разделы.
- Главный администратор управляет документами и через раздел «Пользователи» создаёт операторов и администраторов, меняет их роли, сбрасывает пароли и отключает доступ.

Пароль главного администратора можно изменить командой `python manage.py changepassword <логин>` или в Django Admin.

## Возможности

- Дерево папок и документов с раскрытием и поиском.
- Создание папок и документов, редактирование названия, описания, номера и даты.
- Перемещение элемента через выбор родительской папки.
- Удаление элементов; удаление папки удаляет её содержимое.
- Django Admin для администрирования каталога.

