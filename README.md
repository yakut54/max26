# max26

## Запуск инфраструктуры

Требуются Docker Desktop с Linux-контейнерами и Docker Compose. Для локальной работы используется Node.js 24.13.0.

1. Скопируйте `.env.example` в `.env` и задайте собственный пароль из букв и цифр.
2. Выполните `docker compose build app`.
3. Выполните `docker compose run --rm app npm run db:validate`.
4. Выполните `docker compose run --rm app` для проверки Prisma, PostgreSQL и Chromium.
5. Выполните `docker compose run --rm app npm run typecheck` для проверки TypeScript.

База данных доступна внутри сети Compose под именем db. Данные сохраняются в томе max26_postgres_data. Остановка окружения — `docker compose down`.

## Prisma

Схема находится в prisma/schema.prisma. Миграции будут добавляться вместе с моделями данных. Для применения подготовленных миграций используется `docker compose run --rm app npm run db:migrate`.

## Версии

Node.js 24.13.0, PostgreSQL 17.7, Prisma 7.0.0, TypeScript 5.9.3, Playwright 1.57.0. Chromium устанавливается CLI закреплённой версии Playwright непосредственно в образ Node.js. Зависимости фиксируются в package-lock.json.
