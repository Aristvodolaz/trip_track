# Инструкции для работы с кодом

- Состав: `apps/api` (NestJS, Prisma), `apps/web` (React, Vite), `services/optimization` (Python: CP-SAT, прогноз), SQL Server (база ResourceFlow на PRM-SRV-MSSQL-01); `infra/local-postgres` больше не используется.
- Интерфейс обращается только к API (порт 3055); интерфейс запускается на порту 3056; ядро 8001. Ядро Python вызывается только из API.
- Проверки перед коммитом:
  - `services\optimization\.venv\Scripts\python.exe -m pytest services/optimization/tests -q`
  - `cd apps\api; npm test; npm run test:e2e; npx tsc --noEmit -p tsconfig.json`
  - `npx tsc --noEmit -p apps/web`
- Сборка API — через `npx nest build` и `node dist/main.js`. Запуск через `tsx` или `nest start` ломает внедрение зависимостей (нет метаданных декораторов).
- Не менять бизнес-правила без подтверждения: допущения помечены в `docs/BUSINESS_RULES.md` как [подтвердить].
- Демо-данные синтетические. Не добавлять реальные персональные данные.
- Не коммитить `.env`, `.venv`, `node_modules`, `dist`, `src/generated`, `infra/local-postgres/data`.
- Пароли: локальные пароли разработки не являются секретами продукта; продуктивные — только через хранилище секретов.
- Цифры в документах (тесты, бенчмарк) — только по последнему прогону.
- Актуальный статус работ — `docs/IMPLEMENTATION_STATUS.md`.
