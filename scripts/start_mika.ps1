# PROJECT MIKA - One-Click Windows Setup and Launcher
# Pure ASCII for Windows PowerShell 5.1+ compatibility.

$ErrorActionPreference = 'Stop'
$RootDir = Split-Path -Parent $PSScriptRoot
Set-Location $RootDir

Write-Host ""
Write-Host "========================================" -ForegroundColor Magenta
Write-Host "      PROJECT MIKA - 1-CLICK START      " -ForegroundColor Magenta
Write-Host "========================================" -ForegroundColor Magenta
Write-Host ""

# 1. Verify Node.js is installed
if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    Write-Host "[ERROR] Node.js is not installed. Download LTS from https://nodejs.org and re-run START_MIKA.bat." -ForegroundColor Red
    Read-Host "Press Enter to exit"
    exit 1
}

# 2. Auto-detect PC LAN IPv4 for Android phone access over Wi-Fi
$LanIp = $null
try {
    $LanIp = (Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
        Where-Object {
            $_.IPAddress -notlike '127.*' -and
            $_.IPAddress -notlike '169.254.*' -and
            $_.InterfaceAlias -notmatch 'vEthernet|WSL|Loopback|Virtual'
        } |
        Select-Object -First 1 -ExpandProperty IPAddress)
} catch {}

if (-not $LanIp) {
    $LanIp = '127.0.0.1'
}
Write-Host "[INFO] Detected PC address: $LanIp" -ForegroundColor Cyan

# 3. Install dependencies if not installed yet
if (-not (Test-Path (Join-Path $RootDir "backend\node_modules")) -or -not (Test-Path (Join-Path $RootDir "frontend\node_modules"))) {
    Write-Host "[INFO] Installing project packages (first run only)..." -ForegroundColor Yellow
    npm run install:all
}

# 4. Create backend/.env if missing (prompts privately for Gemini API key once)
$BackendEnv = Join-Path $RootDir "backend\.env"
$NeedsKey = $true
if (Test-Path $BackendEnv) {
    $Existing = Get-Content $BackendEnv -Raw
    if ($Existing -match 'GEMINI_API_KEY=\S+' -and $Existing -notmatch 'YOUR_GEMINI_API_KEY') {
        $NeedsKey = $false
    }
}

$Utf8NoBom = New-Object System.Text.UTF8Encoding($false)

if ($NeedsKey) {
    Write-Host ""
    Write-Host "Paste your Gemini API key (stays 100% private on this PC):" -ForegroundColor Green
    $ApiKey = (Read-Host "GEMINI_API_KEY").Trim()
    if (-not $ApiKey) {
        Write-Host "[ERROR] No API key entered. Re-run START_MIKA.bat when ready." -ForegroundColor Red
        Read-Host "Press Enter to exit"
        exit 1
    }

    $Secret = (node -e "console.log(require('crypto').randomBytes(32).toString('hex'))").Trim()
    $Origins = "http://localhost:5173,http://127.0.0.1:5173,http://${LanIp}:5173,capacitor://localhost,http://localhost,https://localhost"

    $EnvLines = @(
        "PORT=8787"
        "HOST=0.0.0.0"
        "AI_PROVIDER=gemini"
        "GEMINI_API_KEY=$ApiKey"
        "GEMINI_MODEL=gemini-3.5-flash-lite"
        "TTS_PROVIDER=gemini"
        "GEMINI_TTS_MODEL=gemini-3.8-flash-tts"
        "GEMINI_TTS_VOICE=Leda"
        "SESSION_SECRET=$Secret"
        "ALLOWED_ORIGINS=$Origins"
    )
    [System.IO.File]::WriteAllText($BackendEnv, ($EnvLines -join "`r`n") + "`r`n", $Utf8NoBom)
    Write-Host "[OK] Saved backend/.env with auto-generated SESSION_SECRET." -ForegroundColor Green
} else {
    Write-Host "[OK] Using existing backend/.env" -ForegroundColor Green
}

# 5. Keep frontend/.env.local synced with current PC LAN IP
$FrontendEnv = Join-Path $RootDir "frontend\.env.local"
[System.IO.File]::WriteAllText($FrontendEnv, "VITE_API_BASE_URL=http://${LanIp}:8787`r`n", $Utf8NoBom)
Write-Host "[OK] Synced frontend/.env.local -> http://${LanIp}:8787" -ForegroundColor Green

# 6. Launch Backend and Frontend in separate PowerShell windows
Write-Host ""
Write-Host "[INFO] Starting MIKA Backend and Frontend..." -ForegroundColor Cyan
Start-Process powershell -ArgumentList "-NoExit", "-Command", "Set-Location '$RootDir'; `$Host.UI.RawUI.WindowTitle = 'MIKA Backend (8787)'; npm run dev:backend"
Start-Sleep -Seconds 2
Start-Process powershell -ArgumentList "-NoExit", "-Command", "Set-Location '$RootDir'; `$Host.UI.RawUI.WindowTitle = 'MIKA Frontend (5173)'; npm run dev:frontend"

Write-Host ""
Write-Host "========================================" -ForegroundColor Green
Write-Host "  MIKA IS STARTING!" -ForegroundColor Green
Write-Host "  PC Browser:     http://localhost:5173/" -ForegroundColor White
Write-Host "  Android Phone:  http://${LanIp}:5173/" -ForegroundColor Yellow
Write-Host "========================================" -ForegroundColor Green
Write-Host ""
Write-Host "Tip: On your Android phone (same Wi-Fi), open the yellow link above and tap the Speaker icon to hear her anime voice!" -ForegroundColor Cyan
Read-Host "Press Enter to close this launcher window (keep the Backend and Frontend windows open)"
