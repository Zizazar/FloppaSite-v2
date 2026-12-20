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

## «Угадай место» при установке скина

В корневом `.env` для Compose или `frontend/.env.local` при запуске через npm:

```dotenv
NEXT_PUBLIC_GEO_CAPTCHA_PROVIDER=off
NEXT_PUBLIC_MAPILLARY_CLIENT_TOKEN=
NEXT_PUBLIC_GOOGLE_MAPS_EMBED_KEY=
```

- `off`, неизвестное значение или пустой ключ выбранного провайдера — в рулетке только DOOM. Иначе шансы DOOM и «Угадай место» равны. После изменения настроек перезапустите dev-сервер (для Compose пересоздайте `web`) или пересоберите production.
- `mapillary` — укажите **Client Token** из [Mapillary Developers](https://www.mapillary.com/dashboard/developers). Не нужен биллинг, в браузере нужен WebGL.
- `google` — укажите публичный ключ с ограничением по доменам сайта и двум API: **Maps Embed API** для просмотра и **Street View Static API** для [бесплатного запроса метаданных](https://developers.google.com/maps/documentation/streetview/metadata). Нужен биллинг. Перед включением проверьте применимые [условия использования с картами других поставщиков](https://cloud.google.com/maps-platform/terms). Мини-карта отображается поверх панорамы.

Задавайте только публичный ключ выбранного сервиса, не секрет приложения. Поиск начинается после выпадения карточки. Вместо списка панорам игра случайно выбирает районы крупных городов и запрашивает актуальные кадры. Для Mapillary проверяются разрешение, оценка качества при её наличии и соседние 360°-кадры серии. Для Google запрашивается уличная панорама; навигацией управляет Google. Если просмотр недоступен, можно сменить место или перейти в DOOM.

Ответ сравнивается с координатами **старта**, даже после прогулки. Порог — `CONFIG.geoCaptcha.radiusKm` в `frontend/lib/config.ts`. На карте работают мышь, касания, стрелки, `+`/`−` и `Enter` для отметки центра. Обе игры — клиентская проверка перед загрузкой скина, координаты доступны браузеру; прямые вызовы API она не защищает.

Наведите курсор на мини-карту или коснитесь её, чтобы развернуть. Кнопками над картой можно изменить размер и закрепить её. После ответа карта показывает обе точки и расстояние. При попадании «Продолжить» подтверждает загрузку, при промахе «Ещё раз» открывает новое место.

Локальные данные [Natural Earth](https://www.naturalearthdata.com/) 1:50m (public domain): центры поиска `cities.json` из Populated Places (`pop_max > 1 000 000`), подписи `labels.json` из Populated Places и Admin 0 Countries, подложка `world.webp` из Natural Earth II, Land, Lakes и Admin 0 Countries. Карта не использует внешние тайлы.
