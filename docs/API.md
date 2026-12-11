# API

Два сервиса:

- **NestJS API** — `apps/api`, порт 3055, префикс `/api`. Единственная точка входа для интерфейса. Аутентификация, данные организации, планы. Документация Swagger: `http://127.0.0.1:3000/api/docs`.
- **Расчётное ядро** — `services/optimization`, порт 8001, FastAPI. Вызывается только из NestJS. Схемы — `services/optimization/app/models.py` (snake_case).

Ошибки NestJS содержат поле `message` (текст на русском). Тела запросов проверяются строго: неизвестное поле даёт `400`.

## Аутентификация

Заголовок: `Authorization: Bearer <токен>`. Токен JWT, живёт 12 часов.

| Метод | Путь | Роли | Описание |
|---|---|---|---|
| POST | `/api/auth/signup` | всем (5 запросов в минуту) | создать организацию и первого администратора |
| POST | `/api/auth/login` | всем (10 в минуту) | вход по email и паролю |
| POST | `/api/auth/accept-invitation` | всем (10 в минуту) | принять приглашение: код, имя, пароль |
| GET | `/api/auth/me` | любая | текущий пользователь |
| GET | `/api/auth/users` | ADMIN | пользователи организации |
| POST | `/api/auth/invitations` | ADMIN | создать приглашение; код возвращается один раз |

Приглашение действует 7 дней и одноразовое. Письма система не отправляет: код передаётся вручную.

## Сотрудники

| Метод | Путь | Роли |
|---|---|---|
| GET | `/api/employees` | ADMIN, PLANNER, VIEWER |
| GET | `/api/employees/:id` | ADMIN, PLANNER, VIEWER |
| POST | `/api/employees` | ADMIN, PLANNER |
| PATCH | `/api/employees/:id` | ADMIN, PLANNER |
| DELETE | `/api/employees/:id` | ADMIN, PLANNER |
| POST | `/api/employees/:id/absences` | ADMIN, PLANNER |
| DELETE | `/api/employees/:id/absences/:absenceId` | ADMIN, PLANNER |
| POST | `/api/employees/:id/meetings` | ADMIN, PLANNER |
| DELETE | `/api/employees/:id/meetings/:meetingId` | ADMIN, PLANNER |

Поля при создании: `code` (уникален в организации), `name`, `department`, `role`, `skills` (навык → уровень 1–5), `focusFactor` (0.1–1), `workStartMinute` / `workEndMinute` (кратны 30), `workingWeekdays` (0 = понедельник), `utcOffsetMinutes`, `maxWip`, `availableForTasks`.

Отсутствие: `{ start, end }` в формате `YYYY-MM-DD`, `end` включительно. Встреча: `{ weekdays, startMinute, durationMinutes }`, минуты кратны 30.

## Задачи

| Метод | Путь | Роли |
|---|---|---|
| GET | `/api/tasks` | ADMIN, PLANNER, VIEWER |
| GET | `/api/tasks/:id` | ADMIN, PLANNER, VIEWER |
| POST | `/api/tasks` | ADMIN, PLANNER |
| PATCH | `/api/tasks/:id` | ADMIN, PLANNER |
| DELETE | `/api/tasks/:id` | ADMIN, PLANNER |

Поле `code` уникально в организации. `dependsOn` — список кодов задач той же организации; неизвестный код даёт `400`, зависимость от себя запрещена. Цикл между задачами проверяет расчётное ядро при запуске плана.

Статусы: `BACKLOG, READY, PLANNED, IN_PROGRESS, BLOCKED, REVIEW, DONE, CANCELLED`. Приоритеты: `CRITICAL, HIGH, MEDIUM, LOW`. Типы дедлайна: `HARD, SOFT, NONE, INTERNAL_SLA`.

## Планы и расчёты

| Метод | Путь | Роли | Описание |
|---|---|---|---|
| GET | `/api/plans/input` | ADMIN, PLANNER, VIEWER | вход расчёта из данных организации с настройками по умолчанию |
| POST | `/api/plans/capacity` | ADMIN, PLANNER, VIEWER | оценка мощности (синхронно) |
| POST | `/api/plans` | ADMIN, PLANNER | запустить расчёт, ответ `202` с `id` |
| GET | `/api/plans` | ADMIN, PLANNER, VIEWER | последние 50 планов |
| GET | `/api/plans/:id` | ADMIN, PLANNER, VIEWER | статус и результат (`resultJson`) |

Тело `POST /api/plans`:

```json
{ "settings": { "strategy": "BALANCED", "mode": "POOLED", "horizonStart": "2026-12-14",
  "horizonDays": 42, "orgUtcOffsetMinutes": 180, "holidays": ["2027-01-01"],
  "timeLimitSeconds": 30, "workers": 8, "hardDeadlines": true,
  "simulationRuns": 1000, "seed": 42 } }
```

Статусы плана: `QUEUED → RUNNING → DONE | FAILED`. Расчёт идёт в фоне: клиент опрашивает `GET /api/plans/:id`. Если в бэклоге нет задач, запуск отклоняется с `503` и текстом причины.

Результат (`resultJson`) — ответ расчётного ядра: `status`, `solver`, `assignments`, `unscheduled`, `conflicts`, `warnings`, `forecast`, `validation`, `comparison`, `priorities`, `capacity`. Описание полей — в [OPTIMIZATION_MODEL.md](OPTIMIZATION_MODEL.md) и [FORECASTING_MODEL.md](FORECASTING_MODEL.md).

## Журнал аудита

| Метод | Путь | Роли | Описание |
|---|---|---|---|
| GET | `/api/audit?limit=&offset=` | ADMIN | события организации, новые сверху; `limit` от 1 до 200 (по умолчанию 50) |

Записи создаются сервисами и не изменяются через API. Записываются: регистрация, вход, приглашения, сотрудники, отсутствия, встречи, задачи, запуск и завершение расчётов.

## Служебные

| Метод | Путь | Описание |
|---|---|---|
| GET | `/api/health` | проверка API и подключения к базе |

## Расчётное ядро (внутренний API, порт 8001)

| Метод | Путь | Описание |
|---|---|---|
| GET | `/api/health` | проверка |
| GET | `/api/demo/{mode}` | демо-вход из `database/seed` (автономный режим, для интерфейса не используется) |
| POST | `/api/plan` | задание расчёта, `202` с `job_id` |
| GET | `/api/plan/{job_id}` | состояние задания: `QUEUED / RUNNING / DONE / FAILED` и результат |
| POST | `/api/capacity/estimate` | оценка мощности |

Ядро не имеет аутентификации: оно должно быть доступно только из NestJS (localhost или внутренняя сеть).

## Не реализовано

Сохранение и версии планов, публикация и откат, сценарии «что если», центр рисков, импорт Excel/CSV, адаптеры Jira и YouTrack, WebSocket, отправка писем приглашений, редактирование рабочих настроек через API (сейчас задаются при запуске расчёта).
