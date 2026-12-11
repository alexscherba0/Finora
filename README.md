# Finora

Русскоязычное веб-приложение для учёта личных финансов. Требования и этапы реализации описаны в [info.md](info.md).

## Локальный запуск

Понадобятся JDK 21, Node.js 22.12+ или 24+, npm и Docker с Compose. Выполняйте команды из корня проекта, если не указано иное.

1. Запустите PostgreSQL.

   ```powershell
   docker compose up -d --wait postgres
   ```

2. В отдельном терминале запустите backend.

   ```powershell
   cd backend
   $env:FINORA_JWT_SECRET = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
   $env:FINORA_BOOTSTRAP_USERNAME = 'owner'
   $env:FINORA_BOOTSTRAP_PASSWORD = Read-Host 'Пароль для первой учётной записи' -MaskInput
   .\mvnw.cmd spring-boot:run
   ```

   На Linux и macOS задайте те же переменные через `export`, ключ можно сгенерировать командой `openssl rand -hex 32`. Запустите `sh ./mvnw spring-boot:run`.

   Spring Boot слушает порт `8080`. Liquibase применяет миграции при запуске. Пара `FINORA_BOOTSTRAP_USERNAME` и `FINORA_BOOTSTRAP_PASSWORD` нужна при первом запуске, чтобы создать пользователя. При повторном запуске она не меняет пароль существующей записи. Пароль должен содержать от 12 символов и занимать до 72 байт в UTF-8. Храните ключ JWT в окружении backend и используйте один и тот же ключ при перезапусках, чтобы действующие токены сохранялись.

3. В другом терминале запустите frontend из корня проекта.

   ```powershell
   cd frontend
   npm ci
   npm run dev
   ```

   Откройте [Finora](http://localhost:5173), войдите как `owner` и создайте счёт. Для остановки БД выполните `docker compose stop postgres`.

Профиль `local` активируется по умолчанию и использует PostgreSQL на `127.0.0.1:55432`. Значения для локального запуска приведены в [`.env.example`](.env.example). При переопределении параметров БД задайте `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD` и `POSTGRES_PORT` в окружении backend и передайте те же значения Docker Compose через `.env` или окружение.

Для профиля `prod` задайте `SPRING_PROFILES_ACTIVE=prod`, `FINORA_DB_URL` (JDBC URL с `sslmode=require` для Neon), `FINORA_DB_USERNAME`, `FINORA_DB_PASSWORD` и `FINORA_JWT_SECRET`. При раздельном размещении задайте `FINORA_FRONTEND_ORIGIN` на backend (например, `https://example.github.io`, без пути) и `VITE_API_URL` при сборке frontend (адрес HTTPS backend). Переменная `PORT` задаёт HTTP-порт backend.

## Счета, переводы и курсы

- В разделе «Счета» можно изменить название или начальный остаток и архивировать счёт. Архивные балансы учитываются в капитале, старые операции остаются в истории.
- При валютном переводе укажите сумму списания и сумму зачисления. Finora сохранит обе суммы и рассчитает фактический курс по ним. Комиссия списывается со счёта отправителя отдельным расходом.
- В разделе «Валюты и курсы» можно выбрать основную валюту, загрузить курсы НБРБ на нужную дату и задать свой курс в BYN за одну единицу валюты. Ручной курс имеет приоритет перед курсом НБРБ за ту же дату. Для оценки капитала используются последние известные курсы. Если часть остатков нельзя пересчитать, интерфейс показывает валюты без курса.
- Backend периодически загружает курсы НБРБ за текущий день. `FINORA_NBRB_AUTO_SYNC_ENABLED=false` отключает фоновое обновление. `FINORA_NBRB_RATES_URL` позволяет переопределить адрес источника без изменения сборки.

## Проверки

- В `backend/` выполните `./mvnw.cmd -B verify` на Windows или `sh ./mvnw -B verify` на Linux и macOS. Сначала запустите Compose. Тесты проверяют авторизацию и изоляцию данных, пересчёт балансов при редактировании и удалении, повторную отправку операции, переводы с комиссией и импорт курсов через тестовый HTTP-сервер.
- В `frontend/` выполните `npm ci`, `npm test` и `npm run build`.
- GitHub Actions выполняет обе проверки при изменениях в `main` и в pull request.

## Бюджеты и регулярные платежи

- В разделе «Бюджет» выберите месяц. Общий бюджет учитывает расходы за этот месяц. Для поездки или покупки задайте отдельный период и при необходимости выберите категории. Лимит родительской категории включает её подкатегории.
- Предупреждения появляются при использовании 80% и 100% бюджета или лимита. Дневной лимит делит остаток на оставшиеся календарные дни, включая текущий. Расходы в другой валюте пересчитываются по последнему доступному курсу на дату операции.
- В «Календаре» добавьте подписку или обязательный платёж. Finora формирует записи по расписанию и добавляет пропущенные даты после запуска backend. Подтверждение оплаты записывает расход на указанную дату и связывает его с календарём. Повторное подтверждение использует существующую запись.

## Хостинг

| Площадка | Условия для Finora |
| --- | --- |
| GitHub Pages | В GitHub Free Pages публикуются из публичного репозитория. GitHub описывает ограничения по получателям услуг и платежам для затронутых торговыми ограничениями аккаунтов, в том числе из Беларуси. [GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site) · [Торговые ограничения](https://docs.github.com/en/site-policy/other-site-policies/github-and-trade-controls) |
| Render | Бесплатный Web Service засыпает после 15 минут без запросов. Доступность регистрации для конкретного аккаунта из Беларуси предстоит подтвердить. [Бесплатные сервисы](https://render.com/docs/free) · [Условия](https://render.com/terms) |
| Neon | Есть бесплатный тариф PostgreSQL. Доступность регистрации для конкретного аккаунта из Беларуси предстоит подтвердить. [Тарифы Neon](https://neon.com/pricing) |

### Резервная копия и восстановление

Запустите PostgreSQL Compose и создайте копию БД:

```powershell
docker compose up -d --wait postgres
powershell -ExecutionPolicy Bypass -File .\scripts\backup.ps1
```

Восстановление проверяет копию отдельной БД и сравнивает контрольные суммы балансов и истории:

```powershell
$backup = powershell -ExecutionPolicy Bypass -File .\scripts\backup.ps1
powershell -ExecutionPolicy Bypass -File .\scripts\verify-backup.ps1 -BackupFile $backup
```

Для удалённой БД передайте параметры подключения и пароль как аргументы, не сохраняйте пароль в репозитории.

### Публикация

- Backend публикуется через [`render.yaml`](render.yaml). Подключите репозиторий в Render и задайте значения `FINORA_DB_URL`, `FINORA_DB_USERNAME`, `FINORA_DB_PASSWORD`, `FINORA_FRONTEND_ORIGIN`, `FINORA_BOOTSTRAP_USERNAME` и `FINORA_BOOTSTRAP_PASSWORD`.
- Neon используется как внешняя PostgreSQL-база. JDBC URL должен оканчиваться или содержать параметры вида `jdbc:postgresql://HOST/DATABASE?sslmode=require`.
- Frontend публикуется workflow [`.github/workflows/pages.yml`](.github/workflows/pages.yml). До первого деплоя включите GitHub Pages: Settings → Pages → Source: GitHub Actions. Задайте переменную репозитория `VITE_API_URL` с HTTPS-адресом backend.
- Для публичного репозитория допустим бесплатный GitHub Pages. Для приватного репозитория Pages может требовать платный GitHub plan; способ публикации выбирается после проверки видимости репозитория и доступности аккаунта.
