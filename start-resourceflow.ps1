# ResourceFlow AI: единый запуск на этой машине.
#   .\start-resourceflow.ps1          запустить: ядро (8001), API (3055), интерфейс (3056)
#   .\start-resourceflow.ps1 -Stop    остановить только процессы, которые запустил этот скрипт
#   .\start-resourceflow.ps1 -WebPort N   другой порт интерфейса (по умолчанию 3056)
#
# Требования: Node.js 22+, npm, Python-окружение services\optimization\.venv, файл apps\api\.env
# с DATABASE_URL (SQL Server ResourceFlow). Логи пишутся в папку logs.
param([switch]$Stop, [int]$WebPort = 3056)

$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$logs = Join-Path $root 'logs'
$pidFile = Join-Path $logs 'pids.json'
$py = Join-Path $root 'services\optimization\.venv\Scripts\python.exe'
$api = Join-Path $root 'apps\api'
$web = Join-Path $root 'apps\web'
$corePort = 8001
$apiPort = 3055
$webPort = $WebPort

function Stop-Owned {
    if (-not (Test-Path $pidFile)) { Write-Host 'Нет запущенных процессов от этого скрипта.'; return }
    $saved = Get-Content $pidFile -Raw | ConvertFrom-Json
    foreach ($p in $saved) {
        # /T останавливает и дочерние процессы (npx запускает node)
        $out = & taskkill.exe /PID $p.pid /T /F 2>&1
        if ($LASTEXITCODE -eq 0) { Write-Host "Остановлен: $($p.name) (PID $($p.pid))" }
        else { Write-Host "Уже остановлен: $($p.name) (PID $($p.pid))" }
    }
    Remove-Item $pidFile
}

if ($Stop) { Stop-Owned; exit 0 }

# Проверки до запуска
if (-not (Test-Path $py)) { throw "Не найден Python: $py. Создайте окружение: python -m venv services\optimization\.venv и установите requirements.txt" }
if (-not (Test-Path (Join-Path $api '.env'))) { throw "Не найден $api\.env (нужен DATABASE_URL)" }
foreach ($port in @($corePort, $apiPort, $webPort)) {
    if (Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue) {
        throw "Порт $port уже занят. Сначала выполните .\start-resourceflow.ps1 -Stop или освободите порт."
    }
}

New-Item -ItemType Directory -Force $logs | Out-Null
$started = @()

# 1. Сборка API (запуск через tsx ломает внедрение зависимостей, см. CLAUDE.md)
Write-Host 'Сборка API...'
Push-Location $api
try { & npx.cmd nest build; if ($LASTEXITCODE -ne 0) { throw 'Сборка API не прошла' } }
finally { Pop-Location }

# 2. Расчётное ядро
$core = Start-Process -FilePath $py -ArgumentList @('-m', 'uvicorn', 'app.main:app', '--host', '127.0.0.1', '--port', "$corePort") `
    -WorkingDirectory (Join-Path $root 'services\optimization') `
    -RedirectStandardOutput (Join-Path $logs 'core.log') -RedirectStandardError (Join-Path $logs 'core.err.log') `
    -WindowStyle Hidden -PassThru
$started += [pscustomobject]@{ name = 'ядро Python'; pid = $core.Id }

# 3. API
$env:PORT = "$apiPort"
$apiProc = Start-Process -FilePath 'node.exe' -ArgumentList @('dist/main.js') -WorkingDirectory $api `
    -RedirectStandardOutput (Join-Path $logs 'api.log') -RedirectStandardError (Join-Path $logs 'api.err.log') `
    -WindowStyle Hidden -PassThru
$started += [pscustomobject]@{ name = 'API'; pid = $apiProc.Id }

# 4. Интерфейс
$env:API_PORT = "$apiPort"
$webProc = Start-Process -FilePath 'cmd.exe' -ArgumentList @('/c', 'npx.cmd', 'vite', '--host', '127.0.0.1', '--port', "$webPort", '--strictPort') `
    -WorkingDirectory $web -RedirectStandardOutput (Join-Path $logs 'web.log') -RedirectStandardError (Join-Path $logs 'web.err.log') `
    -WindowStyle Hidden -PassThru
$started += [pscustomobject]@{ name = 'интерфейс'; pid = $webProc.Id }

$started | ConvertTo-Json | Set-Content -Path $pidFile -Encoding UTF8

# 5. Ожидание готовности
$checks = @(
    @{ name = 'ядро';     url = "http://127.0.0.1:$corePort/api/health" },
    @{ name = 'API';      url = "http://127.0.0.1:$apiPort/api/health" },
    @{ name = 'интерфейс'; url = "http://127.0.0.1:$webPort/" }
)
foreach ($c in $checks) {
    $ok = $false
    for ($i = 0; $i -lt 60 -and -not $ok; $i++) {
        try { Invoke-WebRequest -Uri $c.url -UseBasicParsing -TimeoutSec 2 | Out-Null; $ok = $true }
        catch { Start-Sleep -Seconds 1 }
    }
    if ($ok) { Write-Host "Готово: $($c.name) — $($c.url)" }
    else { Write-Host "НЕ ОТВЕЧАЕТ: $($c.name) — см. логи в $logs" }
}

Write-Host ''
Write-Host "Интерфейс: http://localhost:$webPort"
Write-Host "API:       http://localhost:$apiPort/api/docs"
Write-Host "Остановка: .\start-resourceflow.ps1 -Stop"
