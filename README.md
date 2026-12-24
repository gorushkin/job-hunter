<p align="center">
  <a href="http://nestjs.com/" target="blank"><img src="https://nestjs.com/img/logo-small.svg" width="120" alt="Nest Logo" /></a>
</p>

[circleci-image]: https://img.shields.io/circleci/build/github/nestjs/nest/master?token=abc123def456
[circleci-url]: https://circleci.com/gh/nestjs/nest

  <p align="center">A progressive <a href="http://nodejs.org" target="_blank">Node.js</a> framework for building efficient and scalable server-side applications.</p>
    <p align="center">
<a href="https://www.npmjs.com/~nestjscore" target="_blank"><img src="https://img.shields.io/npm/v/@nestjs/core.svg" alt="NPM Version" /></a>
<a href="https://www.npmjs.com/~nestjscore" target="_blank"><img src="https://img.shields.io/npm/l/@nestjs/core.svg" alt="Package License" /></a>
<a href="https://www.npmjs.com/~nestjscore" target="_blank"><img src="https://img.shields.io/npm/dm/@nestjs/common.svg" alt="NPM Downloads" /></a>
<a href="https://circleci.com/gh/nestjs/nest" target="_blank"><img src="https://img.shields.io/circleci/build/github/nestjs/nest/master" alt="CircleCI" /></a>
<a href="https://discord.gg/G7Qnnhy" target="_blank"><img src="https://img.shields.io/badge/discord-online-brightgreen.svg" alt="Discord"/></a>
<a href="https://opencollective.com/nest#backer" target="_blank"><img src="https://opencollective.com/nest/backers/badge.svg" alt="Backers on Open Collective" /></a>
<a href="https://opencollective.com/nest#sponsor" target="_blank"><img src="https://opencollective.com/nest/sponsors/badge.svg" alt="Sponsors on Open Collective" /></a>
  <a href="https://paypal.me/kamilmysliwiec" target="_blank"><img src="https://img.shields.io/badge/Donate-PayPal-ff3f59.svg" alt="Donate us"/></a>
    <a href="https://opencollective.com/nest#sponsor"  target="_blank"><img src="https://img.shields.io/badge/Support%20us-Open%20Collective-41B883.svg" alt="Support us"></a>
  <a href="https://twitter.com/nestframework" target="_blank"><img src="https://img.shields.io/twitter/follow/nestframework.svg?style=social&label=Follow" alt="Follow us on Twitter"></a>
</p>
  <!--[![Backers on Open Collective](https://opencollective.com/nest/backers/badge.svg)](https://opencollective.com/nest#backer)
  [![Sponsors on Open Collective](https://opencollective.com/nest/sponsors/badge.svg)](https://opencollective.com/nest#sponsor)-->

## Description

[Nest](https://github.com/nestjs/nest) framework TypeScript starter repository.

## Потребитель событий вакансий

`job-hunter` читает новые события `vacancy.discovered` и `vacancy.updated` из NATS JetStream stream `VACANCIES`. При первом запуске создаётся durable consumer `job-hunter-vacancies` с политикой `New`: ранее опубликованные события он пропускает. При перезапуске то же имя продолжает чтение с сохранённой позиции.

Для запуска нужны `NATS_URL` (например, `nats://127.0.0.1:4222` при локальном NATS из `job-collector`), `TELEGRAM_BOT_TOKEN` и `ADMIN_USER_ID`. Запустите Collector с NATS и задайте эти переменные перед `pnpm start:dev`. Если stream ещё не создан, потребитель будет повторять подключение. После появления записи `Reading VACANCIES through job-hunter-vacancies` создайте новую вакансию в Collector. В логе `job-hunter` появятся `eventId`, `type`, `vacancyId`, `occurredAt` и `subject`.

Проверить подтверждения можно командой `nats consumer info VACANCIES job-hunter-vacancies` с подключением к тому же серверу NATS: после обработки `num_ack_pending` должен вернуться к нулю. Перезапустите `job-hunter`, создайте ещё одну вакансию и убедитесь, что новое событие появляется в логе, а уже подтверждённое не повторяется. NATS CLI при необходимости запускается отдельно; приложение от него не зависит.

Сервис не сохраняет каталог вакансий. Для активной Telegram-рассылки сообщение подтверждается в JetStream после успешной отправки; сбой между отправкой и подтверждением может привести к повторному уведомлению с тем же `eventId`.

## Личный Telegram-бот

Создайте бота через BotFather и задайте `TELEGRAM_BOT_TOKEN` и `ADMIN_USER_ID` (числовой ID владельца Telegram). Доступ к командам и кнопкам есть только у этого пользователя в личном чате. Бот использует long polling, публичный webhook не нужен. При локальном запуске задайте также `DATA_DIR` для файла активации, например `./data`.

`job-hunter` читает оба типа событий независимо от бота. Первый `/start` в личном чате включает рассылку событий, опубликованных в JetStream после нажатия. Даже если consumer доставит старое событие позже, бот его не отправит. Активация сохраняется в `DATA_DIR/activation.json` и восстанавливается после перезапуска; при смене `ADMIN_USER_ID` новый владелец должен выполнить `/start`. Повторный `/start` не меняет время первой активации.

`/settings` показывает две кнопки: «Новые вакансии» (`vacancy.discovered`) и «Обновления» (`vacancy.updated`). Их можно переключать независимо. Оба типа включены по умолчанию после каждого перезапуска, поскольку настройки хранятся только в памяти. Отключённые события подтверждаются и позже не пересылаются. Вакансии пока не фильтруются по содержанию.

Сообщение содержит тип события, название, доступные даты создания и изменения **на hh** (показываются в МСК), форматы работы и ссылку на hh. Если часть полей отсутствует, бот не подставляет вместо них даты Collector.

`/stats` показывает число полученных событий каждого типа за скользящие 1, 6 и 24 часа, в том числе до `/start` и при выключенных уведомлениях. Это счётчик событий, а не уникальных вакансий: два изменения одной вакансии считаются дважды. Повтор того же `eventId` в рамках одного процесса не удваивает счётчик. История хранится в памяти только за 24 часа и сбрасывается при перезапуске; ответ показывает время начала учёта.

Команда `/clean` доступна в главном меню команд Telegram после первого `/start` и сразу, без подтверждения, удаляет известные боту сообщения личного чата: уведомления, ответы бота и сообщения владельца, включая саму команду. При перезапуске бот обновляет меню команд для уже активированного владельца. Telegram разрешает боту удалять сообщения только в течение 48 часов после отправки. Бот сохраняет ID сообщений в `DATA_DIR/messages.json`, поэтому очистка доступна после перезапуска; сообщения, отправленные до появления этого учёта, удалить командой нельзя. Очистка не сбрасывает активацию рассылки, настройки или счётчики `/stats`.

## Контейнер и развёртывание

Production-образ собирается из исходников и lockfile в [Dockerfile](Dockerfile). Отдельный [Compose-проект](compose.prod.yaml) запускает один сервис `job-hunter` в существующей сети `timeweeb` и подключается к NATS Collector по `nats://nats:4222`. База данных, миграции и отдельный NATS этому сервису не нужны. Именованный том `activation` сохраняет активацию бота между пересозданиями контейнера. HTTP-порт не публикуется на VPS; `job-hunter.gorushkinlab.ru` остаётся заглушкой proxy. Внутренний `/health` проверяет только работу NestJS, а не соединение с NATS или Telegram.

Push в `master` запускает [workflow](.github/workflows/deploy.yml): сборку, unit- и HTTP-тесты, публикацию `ghcr.io/gorushkin/job-hunter:<sha>` в GHCR и SSH-деплой на VPS. Для отдельного репозитория `job-hunter` задайте в GitHub Actions:

| Тип | Имя | Значение |
| --- | --- | --- |
| Variable | `SSH_HOST` | Адрес того же VPS, где запущен Collector |
| Variable | `SSH_USER` | Пользователь с доступом к Docker без `sudo` |
| Variable | `SSH_KNOWN_HOSTS` | Проверенная строка ключа SSH-хоста |
| Variable | `WORK_DIR` | Абсолютный каталог приложений на VPS, например `/opt/apps` |
| Variable | `APP_NETWORK` | `timeweeb` |
| Variable | `NATS_URL` | `nats://nats:4222` |
| Variable | `ADMIN_USER_ID` | Числовой Telegram ID владельца |
| Secret | `SSH_PRIVATE_KEY` | Приватный ключ для указанного пользователя |
| Secret | `TELEGRAM_BOT_TOKEN` | Токен бота от BotFather |

Встроенный `GITHUB_TOKEN` публикует образ и передаётся по SSH для `docker login` на VPS. Деплой хранит файлы в `$WORK_DIR/job-hunter`: `.env` с правами `0600`, `compose.prod.yaml`, `deploy.sh` и `.image` с текущим тегом. [Скрипт](scripts/deploy.sh) скачивает новый образ, пересоздаёт только `job-hunter` и ждёт healthy-состояния. При неуспехе он восстанавливает прежние образ и окружение; на первом выпуске откат невозможен. После успешного выпуска предыдущий образ остаётся в локальном Docker cache VPS, но новая версия становится текущей.

Перед первым выпуском убедитесь, что Docker Compose доступен, сеть `timeweeb` существует, NATS Collector работает и SSH-пользователь может скачать пакет GHCR. Тот же стек можно проверить вручную из опубликованного образа: скопируйте [.env.prod.example](.env.prod.example) в `.env.prod`, замените тег образа и запустите `docker compose --env-file .env.prod -f compose.prod.yaml up -d --wait`. Для остановки используйте `docker compose --env-file .env.prod -f compose.prod.yaml down` — это не затрагивает стек Collector.

После первого запуска проверьте `docker compose -f compose.prod.yaml ps` в каталоге `$WORK_DIR/job-hunter` и запись `Reading VACANCIES through job-hunter-vacancies` в логах сервиса. Затем создайте **новую** вакансию в Collector и проверьте её `eventId` в логах `job-hunter` и подтверждение у durable consumer `job-hunter-vacancies` через NATS CLI, подключённый к сети `timeweeb`. Первый запуск consumer использует `DeliverPolicy.New`, поэтому вакансии, опубликованные до его создания, не появятся в логе. При следующих запусках тот же consumer продолжит чтение с сохранённой позиции.

Интеграционный тест удаляет тестовый stream, поэтому запускайте его **только с отдельным одноразовым NATS**, например:

```bash
docker run --rm -d --name job-hunter-test-nats -p 127.0.0.1:4333:4222 nats:2.10-alpine -js
NATS_TEST_ISOLATED=1 NATS_URL=nats://127.0.0.1:4333 pnpm test:stream
docker stop job-hunter-test-nats
```

## Project setup

```bash
$ pnpm install
```

## Compile and run the project

```bash
# development
$ pnpm run start

# watch mode
$ pnpm run start:dev

# production mode
$ pnpm run start:prod
```

## Run tests

```bash
# unit tests
$ pnpm run test

# e2e tests
$ pnpm run test:e2e

# test coverage
$ pnpm run test:cov
```

## Deployment

When you're ready to deploy your NestJS application to production, there are some key steps you can take to ensure it runs as efficiently as possible. Check out the [deployment documentation](https://docs.nestjs.com/deployment) for more information.

If you are looking for a cloud-based platform to deploy your NestJS application, check out [Mau](https://mau.nestjs.com), our official platform for deploying NestJS applications on AWS. Mau makes deployment straightforward and fast, requiring just a few simple steps:

```bash
$ pnpm install -g @nestjs/mau
$ mau deploy
```

With Mau, you can deploy your application in just a few clicks, allowing you to focus on building features rather than managing infrastructure.

## Observability

In production applications, observability is essential for understanding how your system behaves, detecting issues early, and maintaining reliable performance.

[NestJS Observe](https://observe.nestjs.com) automatically instruments your NestJS application, giving you deep visibility into your system with minimal setup:

- **Distributed tracing:** Follow requests across services and understand how they flow through your system.
- **Waterfall analysis:** Visualize request execution and identify slow operations, bottlenecks, and unexpected delays.
- **Performance analysis:** Analyze application performance in real time and quickly pinpoint areas that need optimization.
- **Metrics:** Track key application and infrastructure metrics to understand system health and performance trends.
- **Logging:** Centralize and correlate logs with traces and other telemetry to make debugging easier.
- **Error tracking:** Detect errors quickly and investigate their root causes with the surrounding context.
- **SLA monitoring:** Track service-level objectives and identify when your application is approaching or exceeding defined thresholds.
- **Alarms and alerts:** Set up alerts for critical errors, performance degradation, SLA violations, and other anomalies so your team can react quickly.

To add it to this project, run this and approve the code it prints at [observe.nestjs.com/link](https://observe.nestjs.com/link) - signing up for free if you have no account:

```bash
$ npx @nestjs/observe link
```

It installs `@nestjs/observe`, wires it into `AppModule` and `main.ts`, and writes the app key and secret into `.env`, which every `nest start` script (`start`, `start:dev`, `start:debug`) then loads. In production, set `OBSERVE_APP_KEY` and `OBSERVE_APP_SECRET` in the environment instead.

Or do it by hand:

```bash
$ pnpm install @nestjs/observe
```

Then follow the [setup guide](https://docs.nestjs.com/observability/sdk) - it takes a single import and an app key.

The free plan needs no payment details and covers 300,000 events a month. You can also browse the [live demo](https://www.observe-demo.nestjs.com/dashboard) first - the whole dashboard over a busy service's data, with nothing to install.

## Resources

Check out a few resources that may come in handy when working with NestJS:

- Visit the [NestJS Documentation](https://docs.nestjs.com) to learn more about the framework.
- For questions and support, please visit our [Discord channel](https://discord.gg/G7Qnnhy).
- To dive deeper and get more hands-on experience, check out our official video [courses](https://courses.nestjs.com/).
- Deploy your application to AWS with the help of [NestJS Mau](https://mau.nestjs.com) in just a few clicks.
- Auto-instrument your application with [NestJS Observe](https://observe.nestjs.com). Distributed tracing, metrics, and logging made easy. Error tracking and performance monitoring for your NestJS applications.
- Visualize your application graph and interact with the NestJS application in real-time using [NestJS Devtools](https://devtools.nestjs.com).
- Need help with your project (part-time to full-time)? Check out our official [enterprise support](https://enterprise.nestjs.com).
- To stay in the loop and get updates, follow us on [X](https://x.com/nestframework) and [LinkedIn](https://linkedin.com/company/nestjs).
- Looking for a job, or have a job to offer? Check out our official [Jobs board](https://jobs.nestjs.com).

## Support

Nest is an MIT-licensed open source project. It can grow thanks to the sponsors and support by the amazing backers. If you'd like to join them, please [read more here](https://docs.nestjs.com/support).

## Stay in touch

- Author - [Kamil Myśliwiec](https://twitter.com/kammysliwiec)
- Website - [https://nestjs.com](https://nestjs.com/)
- Twitter - [@nestframework](https://twitter.com/nestframework)

## License

Nest is [MIT licensed](https://github.com/nestjs/nest/blob/master/LICENSE).
