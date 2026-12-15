#!/usr/bin/env bash
# ResourceFlow AI: запуск и остановка на Linux-сервере.
#   ./start-resourceflow.sh          запустить: ядро (8001), API (3055), интерфейс (3056)
#   ./start-resourceflow.sh stop     остановить только процессы, которые запустил этот скрипт
# Логи и PID-файл лежат в logs/. Порт интерфейса можно сменить: WEB_PORT=3157 ./start-resourceflow.sh
set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
LOGS="$ROOT/logs"
PID_FILE="$LOGS/pids.txt"
PY="$ROOT/services/optimization/.venv/bin/python"
API="$ROOT/apps/api"
WEB="$ROOT/apps/web"
CORE_PORT=8001
API_PORT=3055
WEB_PORT="${WEB_PORT:-3056}"
WEB_HOST="${WEB_HOST:-127.0.0.1}" # 0.0.0.0 — открыть интерфейс для локальной сети сервера

stop_owned() {
  if [ ! -f "$PID_FILE" ]; then echo "Нет запущенных процессов от этого скрипта."; return; fi
  while IFS= read -r line; do
    pid="${line##* }"   # PID — последнее слово строки, имя может содержать пробелы
    name="${line% *}"
    if kill -0 "$pid" 2>/dev/null; then
      kill "$pid" && echo "Остановлен: $name (PID $pid)"
    else
      echo "Уже остановлен: $name (PID $pid)"
    fi
  done < "$PID_FILE"
  rm -f "$PID_FILE"
}

port_busy() { ss -ltn 2>/dev/null | awk '{print $4}' | grep -q ":$1\$"; }

wait_ok() { # имя, адрес
  for _ in $(seq 1 60); do
    if curl -fsS -o /dev/null "$2" 2>/dev/null; then echo "Готово: $1 — $2"; return 0; fi
    sleep 1
  done
  echo "НЕ ОТВЕЧАЕТ: $1 — см. логи в $LOGS"; return 1
}

if [ "${1:-}" = "stop" ]; then stop_owned; exit 0; fi

# Проверки до запуска
[ -x "$PY" ] || { echo "Не найден Python: $PY. Создайте окружение: python3 -m venv services/optimization/.venv && services/optimization/.venv/bin/pip install -r services/optimization/requirements.txt"; exit 1; }
[ -f "$API/.env" ] || { echo "Не найден $API/.env (нужен DATABASE_URL)"; exit 1; }
[ -f "$API/dist/main.js" ] || { echo "Не собран API: сначала выполните npx nest build в apps/api (или deploy-resourceflow.sh)"; exit 1; }
for port in "$CORE_PORT" "$API_PORT" "$WEB_PORT"; do
  if port_busy "$port"; then echo "Порт $port уже занят. Выполните ./start-resourceflow.sh stop или освободите порт."; exit 1; fi
done

mkdir -p "$LOGS"
: > "$PID_FILE"

# 1. Расчётное ядро
(
  cd "$ROOT/services/optimization"
  nohup "$PY" -m uvicorn app.main:app --host 127.0.0.1 --port "$CORE_PORT" > "$LOGS/core.log" 2> "$LOGS/core.err.log" &
  echo "ядро Python $!" >> "$PID_FILE"
)

# 2. API (PORT задаёт порт; .env читается самим приложением)
(
  cd "$API"
  PORT="$API_PORT" nohup node dist/main.js > "$LOGS/api.log" 2> "$LOGS/api.err.log" &
  echo "API $!" >> "$PID_FILE"
)

# 3. Интерфейс (режим разработки Vite, как в start-resourceflow.ps1)
(
  cd "$WEB"
  API_PORT="$API_PORT" nohup node node_modules/vite/bin/vite.js --host "$WEB_HOST" --port "$WEB_PORT" --strictPort > "$LOGS/web.log" 2> "$LOGS/web.err.log" &
  echo "интерфейс $!" >> "$PID_FILE"
)

# 4. Ожидание готовности
wait_ok "ядро" "http://127.0.0.1:$CORE_PORT/api/health" || true
wait_ok "API" "http://127.0.0.1:$API_PORT/api/health" || true
wait_ok "интерфейс" "http://127.0.0.1:$WEB_PORT/" || true

echo ""
echo "Интерфейс: http://<адрес сервера>:$WEB_PORT (слушает $WEB_HOST)"
echo "API:       http://127.0.0.1:$API_PORT/api/docs"
echo "Остановка: ./start-resourceflow.sh stop"
