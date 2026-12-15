#!/usr/bin/env bash
# ResourceFlow AI: обновление и перезапуск на Linux-сервере.
#   ./deploy-resourceflow.sh             обновить из git, собрать, применить миграции, перезапустить
#   BRANCH=release ./deploy-resourceflow.sh   другая ветка (по умолчанию main)
# Нужны: git, Node.js 22+, npm, Python 3.11+ (python3 -m venv), curl, ss. Файл apps/api/.env должен быть на сервере заранее.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
BRANCH="${BRANCH:-main}"
API="$ROOT/apps/api"
WEB="$ROOT/apps/web"
PY="$ROOT/services/optimization/.venv/bin/python"

step() { echo; echo "==> $*"; }

[ -f "$API/.env" ] || { echo "Нет $API/.env. Создайте его на сервере (DATABASE_URL, JWT_SECRET) и повторите."; exit 1; }

cd "$ROOT"

step "Обновление кода из git (ветка $BRANCH)"
if [ -n "$(git status --porcelain)" ]; then
  echo "В рабочей копии есть незакоммиченные изменения. Разберитесь с ними перед деплоем."; exit 1
fi
git fetch origin "$BRANCH"
git checkout "$BRANCH"
git pull --ff-only origin "$BRANCH"

step "Остановка текущих сервисов"
./start-resourceflow.sh stop || true

step "Python: окружение и зависимости ядра"
if [ ! -x "$PY" ]; then python3 -m venv "$ROOT/services/optimization/.venv"; fi
"$PY" -m pip install --quiet -r "$ROOT/services/optimization/requirements.txt"

step "API: зависимости, Prisma, миграции, сборка"
(
  cd "$API"
  npm ci --legacy-peer-deps
  npx prisma generate
  npx prisma migrate deploy
  npx nest build
)

step "Интерфейс: зависимости и сборка"
(
  cd "$WEB"
  npm ci --legacy-peer-deps
  npx vite build
)

step "Запуск сервисов"
./start-resourceflow.sh

echo
echo "Деплой завершён: $(git rev-parse --short HEAD) на ветке $BRANCH"
