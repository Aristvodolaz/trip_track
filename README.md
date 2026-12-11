# ResourceFlow AI (прототип)

Веб-приложение для распределения задач по команде аналитиков и прогноза срока выполнения бэклога. Все демо-данные синтетические.

Статус: прототип. Есть вход, роли, приглашения, данные в SQL Server, расчёт через ядро. Не готово к продуктивной эксплуатации: нет писем и обратного прокси с HTTPS. Подробности — [docs/IMPLEMENTATION_STATUS.md](docs/IMPLEMENTATION_STATUS.md) и [docs/SECURITY.md](docs/SECURITY.md).

## Состав

| Часть | Где | Технологии | Порт |
|---|---|---|---|
| Интерфейс | `apps/web` | React 18, TypeScript, Vite | 3056 |
| API | `apps/api` | NestJS 12, Prisma 7 | 3055 |
| База данных | PRM-SRV-MSSQL-01, база `ResourceFlow` | SQL Server 2019 | 59587 |
| Расчётное ядро | `services/optimization` | Python, FastAPI, OR-Tools | 8001 |
| Расчётное ядро | `services/optimization` | Python, FastAPI, OR-Tools CP-SAT | 8001 |

Интерфейс обращается только к API. API обращается к базе и к ядру. Ядро расчётов не имеет входа: доступно только из API.

## Запуск

Подробно — [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md). Один скрипт из корня репозитория в PowerShell:

```powershell
.\start-resourceflow.ps1          # запуск: ядро 8001, API 3055, интерфейс 3056
.\start-resourceflow.ps1 -Stop    # остановка только своих процессов
```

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
- [DATABASE_SCHEMA.md](docs/DATABASE_SCHEMA.md) — схема SQL Server
- [OPTIMIZATION_MODEL.md](docs/OPTIMIZATION_MODEL.md), [FORECASTING_MODEL.md](docs/FORECASTING_MODEL.md), [BUSINESS_RULES.md](docs/BUSINESS_RULES.md) — расчёт и допущения
- [SECURITY.md](docs/SECURITY.md), [DEPLOYMENT.md](docs/DEPLOYMENT.md), [USER_GUIDE.md](docs/USER_GUIDE.md), [TEST_REPORT.md](docs/TEST_REPORT.md), [IMPLEMENTATION_STATUS.md](docs/IMPLEMENTATION_STATUS.md)
# trip_track
