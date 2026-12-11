# ResourceFlow AI (прототип)

Веб-приложение для распределения задач по команде аналитиков и прогноза срока выполнения бэклога. Все демо-данные синтетические.

Статус: прототип. Есть вход, роли, приглашения, данные в PostgreSQL, расчёт через ядро. Не готово к продуктивной эксплуатации: нет писем и обратного прокси с HTTPS. Подробности — [docs/IMPLEMENTATION_STATUS.md](docs/IMPLEMENTATION_STATUS.md) и [docs/SECURITY.md](docs/SECURITY.md).

## Состав

| Часть | Где | Технологии | Порт |
|---|---|---|---|
| Интерфейс | `apps/web` | React 18, TypeScript, Vite | 5173 (разработка) |
| API | `apps/api` | NestJS 12, Prisma 7 | 3000 |
| База данных | `infra/local-postgres` | PostgreSQL 17 | 55432 |
| Расчётное ядро | `services/optimization` | Python, FastAPI, OR-Tools CP-SAT | 8001 |

Интерфейс обращается только к API. API обращается к базе и к ядру. Ядро расчётов не имеет входа: доступно только из API.

## Запуск

Подробно — [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md). Кратко, в четырёх окнах PowerShell из корня репозитория:

```powershell
# 1. База данных (один раз — инициализация и создание БД, см. DEPLOYMENT.md)
cd infra\local-postgres; node start.mjs

# 2. Расчётное ядро
services\optimization\.venv\Scripts\python.exe -m uvicorn app.main:app --app-dir services/optimization --port 8001

# 3. API
cd apps\api; npx nest build; node dist\main.js

# 4. Интерфейс
npm run dev --prefix apps/web
```

Открыть `http://localhost:5173`. Вход — по учётной записи администратора, созданной при загрузке демо-данных (`npm run seed:demo` в `apps/api`, пароль задаётся переменной `SEED_ADMIN_PASSWORD`, см. DEPLOYMENT.md), либо по приглашению.

## Тесты

```powershell
services\optimization\.venv\Scripts\python.exe -m pytest services/optimization/tests -q   # расчётное ядро: 41 тест
cd apps\api; npm test; npm run test:e2e                                                   # API: unit 7, e2e 3
npx tsc --noEmit -p apps/web                                                              # типы интерфейса
```

Результаты и ограничения — [docs/TEST_REPORT.md](docs/TEST_REPORT.md).

## Документы

- [ARCHITECTURE.md](docs/ARCHITECTURE.md) — архитектура
- [API.md](docs/API.md) — маршруты и роли
- [DATABASE_SCHEMA.md](docs/DATABASE_SCHEMA.md) — схема PostgreSQL
- [OPTIMIZATION_MODEL.md](docs/OPTIMIZATION_MODEL.md), [FORECASTING_MODEL.md](docs/FORECASTING_MODEL.md), [BUSINESS_RULES.md](docs/BUSINESS_RULES.md) — расчёт и допущения
- [SECURITY.md](docs/SECURITY.md), [DEPLOYMENT.md](docs/DEPLOYMENT.md), [USER_GUIDE.md](docs/USER_GUIDE.md), [TEST_REPORT.md](docs/TEST_REPORT.md), [IMPLEMENTATION_STATUS.md](docs/IMPLEMENTATION_STATUS.md)
# trip_track
