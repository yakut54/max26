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

## Визуальная проверка MAX

1. Запустите `docker compose --profile browser up -d --build browser`.
2. Откройте http://127.0.0.1:6080/vnc.html?autoconnect=true в браузере Windows.
3. Выполните ручную авторизацию выделенным аккаунтом с необходимыми разрешениями. Экран доступен локальным пользователям Windows, пока сервис запущен.
4. Перезапуск Chromium с сохранением профиля — `docker compose exec -T browser bash -c 'kill -HUP "$(cat /tmp/max26-browser.pid)"'`.
5. Перезапуск контейнера — `docker compose restart browser`. Повторно откройте экран noVNC.

Остановка браузерного сервиса — `docker compose stop browser`. Профиль сохраняется в томе max26_browser_profile. Не передавайте содержимое тома и не публикуйте экран во внешней сети.

## Модуль подписки MAX

В файле channels.json задаётся JSON-массив непустых строк с точными названиями каналов и групп. Обновление списка не требует изменения кода.

- Dry-run списка: `docker compose exec -T browser node scripts/subscribe.ts --dry-run`
- Dry-run одного канала: `docker compose exec -T browser node scripts/subscribe.ts --channel "РАБОТА ТЫВА" --dry-run`
- Реальный запуск списка: `docker compose exec -T browser node scripts/subscribe.ts`
- Реальный запуск одного канала: `docker compose exec -T browser node scripts/subscribe.ts --channel "РАБОТА ТЫВА"`
- Автоматические тесты: `npm test`, проверка типов: `npm run typecheck`.

CLI по умолчанию проверяет аккаунт Y. Параметр `--file` принимает путь к JSON внутри контейнера. Результаты выводятся отдельными JSON-строками.

| Статус | Значение |
|---|---|
| already_subscribed | Подписка подтверждена до действия |
| subscribed | Подписка подтверждена после действия |
| not_found | Точное совпадение отсутствует |
| ambiguous | Неоднозначное название или неподтверждённый тип |
| pending_approval | Заявка ожидает одобрения |
| error | Ошибка или остановка по ограничению платформы |
| would_subscribe | Подписка доступна в режиме dry-run |

Текущая проверка остановлена из-за активного Safe mode в MAX. Его настройки не изменялись. Полный поиск списка, проверка локаторов карточки и действий подписки, реальный запуск и проверка повторного запуска в MAX ещё не завершены. До этого результаты тестов подтверждают только логику модуля на тестовом адаптере. При работе CLI не взаимодействуйте с браузером вручную одновременно.

## Версии

Node.js 24.13.0, PostgreSQL 17.7, pg 8.16.3, TypeScript 5.9.3, Playwright 1.57.0. Chromium устанавливается CLI закреплённой версии Playwright непосредственно в образ Node.js. Зависимости фиксируются в package-lock.json.
