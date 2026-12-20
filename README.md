# FloppaSite в Docker

Все команды выполняются из корня репозитория. Для режима разработки нужен Docker Compose 2.32+.

## Разработка

```sh
docker compose -f docker-compose.dev.yml up --watch
```

- Сайт: <http://localhost:3001>; Swagger: <http://localhost:8002/docs>. Порт `3000` остаётся доступен для локального `npm run dev` вне Docker.
- Compose синхронизирует исходники: Next.js обновляет страницу через Fast Refresh, Uvicorn перезапускает API после правки Python. Изменения зависимостей пересобирают соответствующий контейнер.
- SQLite и загруженные скины хранятся в отдельном томе `floppasite-dev_data`. Обычный `down` сохраняет данные; `docker compose -f docker-compose.dev.yml down -v` удаляет тестовую БД и скины. При следующем запуске API создаст пустую БД.
- После изменения схемы API можно обновить клиент с хоста: из `frontend/` запустите `npm run openapi` с переменной `OPENAPI_URL=http://localhost:8002/openapi.json` (в PowerShell: `$env:OPENAPI_URL = 'http://localhost:8002/openapi.json'`).

## Продакшен

Создайте `.env` в корне на основе `.env.example` и задайте `JWT_SECRET_KEY`. Затем:

```sh
docker compose up -d --build
```

Сайт доступен на порту `8000`, API — на `8001`. Браузер обращается к `/api/*` через сайт, а Next.js проксирует запросы к API внутри сети Compose. Для авторизации в продакшене публикуйте сайт через HTTPS: cookie сессии имеет атрибут `Secure`.

Prod запускается без синхронизации исходников. БД и скины сохраняются в `floppasite-prod_data`; для внешней БД задайте `PROD_DATABASE_URL`. Данные старой установки из `backend/test.db` и `backend/uploads/` автоматически не переносятся.

Порты обоих режимов можно изменить в корневом `.env`. Окружения используют разные проекты Compose и могут работать одновременно.
