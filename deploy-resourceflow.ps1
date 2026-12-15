# ResourceFlow AI: обновление и перезапуск на сервере (Windows, PowerShell 7).
#   .\deploy-resourceflow.ps1                обновить из git, собрать, применить миграции, перезапустить
#   .\deploy-resourceflow.ps1 -Branch main   указать ветку (по умолчанию main)
#
# Перед первым запуском на сервере: git, Node.js 22+, Python 3.11+, файлы apps\api\.env (DATABASE_URL, JWT_SECRET).
# Скрипт секреты не создаёт и не выводит.
param([string]$Branch = 'main')

$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$api = Join-Path $root 'apps\api'
$web = Join-Path $root 'apps\web'
$py = Join-Path $root 'services\optimization\.venv\Scripts\python.exe'
$req = Join-Path $root 'services\optimization\requirements.txt'

function Step($text) { Write-Host "==> $text" -ForegroundColor Cyan }
function Run($file, $arguments) {
    & $file @arguments
    if ($LASTEXITCODE -ne 0) { throw "Команда завершилась с кодом ${LASTEXITCODE}: $file $($arguments -join ' ')" }
}

if (-not (Test-Path (Join-Path $api '.env'))) { throw "Нет $api\.env. Создайте его на сервере (DATABASE_URL, JWT_SECRET) и повторите." }

Push-Location $root
try {
    Step "Обновление кода из git (ветка $Branch)"
    Run git @('fetch', 'origin', $Branch)
    if ((git status --porcelain)) { throw 'В рабочей копии есть незакоммиченные изменения. Разберитесь с ними перед деплоем.' }
    Run git @('checkout', $Branch)
    Run git @('pull', '--ff-only', 'origin', $Branch)

    Step 'Остановка текущих сервисов'
    & (Join-Path $root 'start-resourceflow.ps1') -Stop

    Step 'Python: окружение и зависимости ядра'
    if (-not (Test-Path $py)) { Run python @('-m', 'venv', (Join-Path $root 'services\optimization\.venv')) }
    Run $py @('-m', 'pip', 'install', '--quiet', '-r', $req)

    Step 'API: зависимости, Prisma, миграции, сборка'
    Push-Location $api
    try {
        Run npm @('ci', '--legacy-peer-deps')
        Run npx @('prisma', 'generate')
        Run npx @('prisma', 'migrate', 'deploy')
        Run npx @('nest', 'build')
    } finally { Pop-Location }

    Step 'Интерфейс: зависимости и сборка'
    Push-Location $web
    try {
        Run npm @('ci', '--legacy-peer-deps')
        Run npx @('vite', 'build')
    } finally { Pop-Location }

    Step 'Запуск сервисов'
    & (Join-Path $root 'start-resourceflow.ps1')
    if ($LASTEXITCODE -ne 0) { throw 'Запуск сервисов не удался. Смотрите logs\' }

    Write-Host ''
    Write-Host "Деплой завершён: $(git rev-parse --short HEAD) на ветке $Branch" -ForegroundColor Green
}
finally { Pop-Location }
