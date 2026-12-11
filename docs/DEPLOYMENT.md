# Развёртывание и запуск

Статус: **локальный запуск на Windows-машине — реализован и проверен**. Продуктивного развёртывания (HTTPS, обратный прокси, службы) пока нет.

## Состав

| Часть | Порт | Где |
|---|---|---|
| База данных SQL Server 2019 | 59587 | `PRM-SRV-MSSQL-01.komus.net`, база `ResourceFlow` |
| Расчётное ядро Python (FastAPI) | 8001 | `services/optimization` |
| NestJS API | 3055 | `apps/api` |
| Веб-интерфейс (Vite) | 3056 | `apps/web` |

Интерфейс обращается только к API, API вызывает ядро. Все порты слушают `127.0.0.1`.

## 1. Требования

- Windows, PowerShell 7 (`pwsh`), Node.js 22+, Python 3.11+.
- Python-окружение один раз: `python -m venv services\optimization\.venv` и `services\optimization\.venv\Scripts\python.exe -m pip install -r services\optimization\requirements.txt`.
- Зависимости Node один раз: в `apps/api` и `apps/web` выполнить `npm install --legacy-peer-deps`.
- Сетевой доступ к `PRM-SRV-MSSQL-01.komus.net:59587` (проверяется подключением).

## 2. Файл `apps/api/.env`

Файл не коммитится (есть в `.gitignore`). Минимум:

```
DATABASE_URL="sqlserver://PRM-SRV-MSSQL-01.komus.net:59587;database=ResourceFlow;user=USER;password=PASSWORD;encrypt=false;trustServerCertificate=true"
JWT_SECRET=<не короче 32 символов>
OPTIMIZER_URL=http://127.0.0.1:8001
PORT=3055
```

Пароль с символами `;`, `=`, `{`, `}` в строке подключения нужно экранировать по правилам драйвера. Проще выбрать пароль без этих символов.

## 3. Миграция базы

Миграции Prisma применяются к базе `ResourceFlow` (таблицы этой базы не должны совпадать с таблицами других баз на сервере):

```
cd apps\api
npx prisma migrate deploy
```

База `SPOe_rc` и другие базы сервера этим не затрагиваются.

## 4. Запуск

Один скрипт на всё:

```powershell
.\start-resourceflow.ps1
```

Он собирает API (`npx nest build`), поднимает ядро на 8001, API на 3055 и интерфейс на 3056, ждёт их готовности и пишет логи в `logs\`. Если какой-то порт занят, скрипт остановится и ничего не запустит.

Остановка — только процессов, которые запустил этот скрипт:

```powershell
.\start-resourceflow.ps1 -Stop
```

Другой порт интерфейса: `.\start-resourceflow.ps1 -WebPort 3157`.

Адреса после запуска:

- Интерфейс: `http://localhost:3056`
- Swagger: `http://localhost:3055/api/docs`
- Проверка API: `http://127.0.0.1:3055/api/health` возвращает `{"status":"ok","database":"ok"}`

## 5. Демо-данные

Синтетический набор (13 сотрудников, 50 задач) загружается командой из `apps/api` (нужны `SEED_ADMIN_EMAIL` и `SEED_ADMIN_PASSWORD` в окружении):

```
npm run seed:demo
```

## 6. Тесты

```
cd apps\api
npm test
npm run test:e2e
```

E2E-тесты работают с базой из `DATABASE_URL` (или `TEST_DATABASE_URL`) и создают новые организации с уникальными именами. Пока тестовой базы нет, эти данные попадают в базу `ResourceFlow`.

## Ограничения

- Интерфейс запускается в режиме разработки Vite, не в сборке для продуктива.
- Нет HTTPS, обратного прокси, службы Windows и резервного копирования.
- Нет CI и Docker (Docker на машине недоступен).
