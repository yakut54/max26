# max26

## Запуск инфраструктуры

Требуются Docker Desktop с Linux-контейнерами и Docker Compose. Для локальной работы используется Node.js 24.13.0.

1. Скопируйте `.env.example` в `.env` и задайте собственный пароль из букв и цифр.
2. Выполните `docker compose build app`.
3. Выполните `docker compose run --rm app` для проверки PostgreSQL и Chromium.
4. Выполните `docker compose run --rm app npm run typecheck` для проверки TypeScript.

База данных доступна внутри сети Compose под именем db. Данные сохраняются в томе max26_postgres_data. Остановка окружения — `docker compose down`.

Для корректной работы TypeScript в редакторе Windows выполните в корне проекта `npm ci`. Локальная проверка типов — `npm run typecheck`.

## PostgreSQL

Подключение выполняется через драйвер pg. SQL-миграции будут добавляться вместе с моделями данных.

## Версии

Node.js 24.13.0, PostgreSQL 17.7, pg 8.16.3, TypeScript 5.9.3, Playwright 1.57.0. Chromium устанавливается CLI закреплённой версии Playwright непосредственно в образ Node.js. Зависимости фиксируются в package-lock.json.
