# Книга руководящих документов

Веб-приложение с backend на Django REST Framework и frontend на React + TypeScript.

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

