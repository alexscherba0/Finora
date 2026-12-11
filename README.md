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
   .\mvnw.cmd spring-boot:run
   ```

   Linux и macOS — `sh ./mvnw spring-boot:run`. Spring Boot слушает порт `8080`. Liquibase готовит пустую БД при старте. Финансовые HTTP-эндпоинты появятся на втором этапе.

3. В другом терминале запустите frontend из корня проекта.

   ```powershell
   cd frontend
   npm ci
   npm run dev
   ```

   Откройте [Finora](http://localhost:5173). Для остановки БД выполните `docker compose stop postgres`.

Профиль `local` активируется по умолчанию и использует PostgreSQL на `127.0.0.1:55432`. Значения для локального запуска приведены в [`.env.example`](.env.example). При переопределении параметров БД задайте `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD` и `POSTGRES_PORT` в окружении backend и передайте те же значения Docker Compose через `.env` или окружение.

Для профиля `prod` задайте `SPRING_PROFILES_ACTIVE=prod`, `FINORA_DB_URL` (JDBC URL с `sslmode=require` для Neon), `FINORA_DB_USERNAME` и `FINORA_DB_PASSWORD`. Переменная `PORT` задаёт HTTP-порт backend.

## Проверки

- В `backend/` выполните `./mvnw.cmd -B verify` на Windows или `sh ./mvnw -B verify` на Linux и macOS. Тест подключается к PostgreSQL и проверяет таблицу блокировок Liquibase. Сначала запустите Compose.
- В `frontend/` выполните `npm ci`, `npm test` и `npm run build`.
- GitHub Actions выполняет обе проверки при изменениях в `main` и в pull request.

## Хостинг

| Площадка | Условия для Finora |
| --- | --- |
| GitHub Pages | В GitHub Free Pages публикуются из публичного репозитория. GitHub описывает ограничения по получателям услуг и платежам для затронутых торговыми ограничениями аккаунтов, в том числе из Беларуси. [GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site) · [Торговые ограничения](https://docs.github.com/en/site-policy/other-site-policies/github-and-trade-controls) |
| Render | Бесплатный Web Service засыпает после 15 минут без запросов. Доступность регистрации для конкретного аккаунта из Беларуси предстоит подтвердить. [Бесплатные сервисы](https://render.com/docs/free) · [Условия](https://render.com/terms) |
| Neon | Есть бесплатный тариф PostgreSQL. Доступность регистрации для конкретного аккаунта из Беларуси предстоит подтвердить. [Тарифы Neon](https://neon.com/pricing) |
