## Why

`job-hunter` уже читает события вакансий из NATS JetStream, но запускается только вручную. Для следующего этапа с ботом нужен воспроизводимый выпуск сервиса на тот же VPS, где работает `job-collector`.

## What Changes

- Добавить production Docker-образ `job-hunter`, собираемый из исходников и запускающий текущий NestJS-процесс.
- Добавить отдельный production Compose-стек, который подключает `job-hunter` к существующей сети `timeweeb` и NATS сервиса `job-collector`.
- Настроить выпуск через GitHub Actions: проверки, публикация образа в GHCR с тегом SHA, развёртывание на VPS и проверка нового процесса с откатом к предыдущему образу при неудаче.
- Документировать настройку окружения, первый запуск и проверку чтения событий.
- Пока не добавлять базу данных, миграции, Telegram-бота или публичный маршрут `job-hunter.gorushkinlab.ru`. Порт приложения не публикуется на хосте.

## Capabilities

### New Capabilities

- `hunter-deployment`: сборка, выпуск и запуск `job-hunter` на общем VPS с доступом к существующему NATS без публичного HTTP-доступа.

### Modified Capabilities

Нет. Контракт чтения событий и durable consumer остаётся прежним.

## Impact

- Репозиторий `job-hunter`: Dockerfile, Compose, workflow GitHub Actions, скрипт развёртывания, примеры окружения и документация; при необходимости — внутренний endpoint для проверки готовности.
- VPS: отдельный каталог и Compose-проект `job-hunter`, подключение к Docker-сети `timeweeb`, доступ к GHCR.
- GitHub Actions: настройки SSH и параметров развёртывания для репозитория `job-hunter`.
- `job-collector`, его NATS JetStream и конфигурация proxy не меняются.
