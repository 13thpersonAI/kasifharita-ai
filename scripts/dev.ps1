<#
.SYNOPSIS
    KaşifHarita AI — Tek Komutlu Windows Geliştirme Başlatıcısı
.DESCRIPTION
    FastAPI Operasyonel YZ sunucusunu (port 8000) ve Vite React 19 ön yüzünü (port 5173)
    aynı anda başlatır. Ctrl+C ile her iki servisi güvenli biçimde durdurur.
.EXAMPLE
    .\scripts\dev.ps1
#>

$ErrorActionPreference = "Stop"

$RepoRoot = Split-Path -Parent $PSScriptRoot
$BackendDir = Join-Path $RepoRoot "backend"
$FrontendDir = Join-Path $RepoRoot "frontend"

Write-Host "==================================================================" -ForegroundColor Cyan
Write-Host "  KasifHarita AI — Yerel Gelistirme Ortami Baslatiliyor" -ForegroundColor Cyan
Write-Host "==================================================================" -ForegroundColor Cyan

# 1. Resolve Python interpreter (prefer project virtual environment)
$BackendVenvPython = Join-Path $BackendDir ".venv\Scripts\python.exe"
$RootVenvPython = Join-Path $RepoRoot ".venv\Scripts\python.exe"

if (Test-Path $BackendVenvPython) {
    $PythonExe = $BackendVenvPython
} elseif (Test-Path $RootVenvPython) {
    $PythonExe = $RootVenvPython
} else {
    $PythonCmd = Get-Command python -ErrorAction SilentlyContinue
    if (-not $PythonCmd) {
        Write-Error "Python bulunamadi. Lutfen Python 3.12+ kurun veya backend\.venv olusturun."
        exit 1
    }
    $PythonExe = $PythonCmd.Source
}

Write-Host "[Backend] Python  : $PythonExe" -ForegroundColor Gray

# 2. Check Node/npm and install frontend dependencies if needed
$NpmCmd = Get-Command npm.cmd -ErrorAction SilentlyContinue
if (-not $NpmCmd) {
    $NpmCmd = Get-Command npm -ErrorAction SilentlyContinue
}
if (-not $NpmCmd) {
    Write-Error "npm bulunamadi. Lutfen Node.js 20+ kurun."
    exit 1
}

if (-not (Test-Path (Join-Path $FrontendDir "node_modules"))) {
    Write-Host "[Frontend] node_modules bulunamadi, npm install calistiriliyor..." -ForegroundColor Yellow
    Push-Location $FrontendDir
    try {
        & $NpmCmd.Source install
    } finally {
        Pop-Location
    }
}

# 3. Inform about .env status
$EnvFile = Join-Path $RepoRoot ".env"
if (Test-Path $EnvFile) {
    Write-Host "[Config]  .env dosyasi bulundu ve backend tarafindan yuklenecek." -ForegroundColor Green
} else {
    Write-Host "[Config]  .env bulunamadi — deterministik cevrimdisi YZ motoru (API anahtarsiz) kullanilacak." -ForegroundColor Yellow
}

$BackendProc = $null
$FrontendProc = $null

try {
    Write-Host "`n[1/2] FastAPI backend baslatiliyor (http://localhost:8000)..." -ForegroundColor Green
    $BackendProc = Start-Process -FilePath $PythonExe `
        -ArgumentList "-m", "uvicorn", "app.main:app", "--reload", "--host", "0.0.0.0", "--port", "8000" `
        -WorkingDirectory $BackendDir `
        -PassThru `
        -NoNewWindow

    Start-Sleep -Seconds 2

    Write-Host "[2/2] Vite frontend baslatiliyor (http://localhost:5173)..." -ForegroundColor Green
    $FrontendProc = Start-Process -FilePath $NpmCmd.Source `
        -ArgumentList "run", "dev", "--", "--port", "5173" `
        -WorkingDirectory $FrontendDir `
        -PassThru `
        -NoNewWindow

    Write-Host "`n==================================================================" -ForegroundColor Cyan
    Write-Host "  KasifHarita AI Hazir!" -ForegroundColor Green
    Write-Host "  Uygulama Arayuzu : http://localhost:5173" -ForegroundColor White
    Write-Host "  Swagger API Docs : http://localhost:8000/docs" -ForegroundColor White
    Write-Host "  Saglik Kontrolu  : http://localhost:8000/api/v1/health" -ForegroundColor White
    Write-Host "  AIOps Telemetri  : http://localhost:8000/api/v1/ai-ops/telemetry" -ForegroundColor White
    Write-Host "  Durdurmak icin   : Ctrl + C" -ForegroundColor Yellow
    Write-Host "==================================================================" -ForegroundColor Cyan

    while ($true) {
        if ($BackendProc.HasExited) {
            Write-Warning "Backend sureci beklenmedik sekilde sonlandi (ExitCode=$($BackendProc.ExitCode))."
            break
        }
        if ($FrontendProc.HasExited) {
            Write-Warning "Frontend sureci beklenmedik sekilde sonlandi (ExitCode=$($FrontendProc.ExitCode))."
            break
        }
        Start-Sleep -Milliseconds 500
    }
} finally {
    Write-Host "`nServisler kapatiliyor..." -ForegroundColor Yellow
    if ($FrontendProc -and -not $FrontendProc.HasExited) {
        Stop-Process -Id $FrontendProc.Id -Force -ErrorAction SilentlyContinue
    }
    if ($BackendProc -and -not $BackendProc.HasExited) {
        Stop-Process -Id $BackendProc.Id -Force -ErrorAction SilentlyContinue
    }
    Write-Host "Tum servisler temiz sekilde durduruldu." -ForegroundColor Green
}
