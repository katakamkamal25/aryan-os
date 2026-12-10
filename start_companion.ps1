<#
.SYNOPSIS
  Production-hardened one-click launcher for ARYAN.OS Desktop Companion.
  Runs the unified FastAPI backend + serves the built React frontend on http://127.0.0.1:8000.
  Press Ctrl+C in this window to stop all services started by this script.
#>

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$Backend = Join-Path $Root "backend"
$FrontDir = Join-Path $Root "frontend"
$BuildIndex = Join-Path $FrontDir "build\index.html"
$LogDir = Join-Path $Backend "logs"
$Port = if ($env:COMPANION_PORT) { [int]$env:COMPANION_PORT } else { 8000 }
$AppUrl = "http://127.0.0.1:$Port"
$Procs = @()

New-Item -ItemType Directory -Force -Path $LogDir | Out-Null

function Test-PortOpen([int]$CheckPort) {
    try {
        $client = New-Object System.Net.Sockets.TcpClient
        $iar = $client.BeginConnect("127.0.0.1", $CheckPort, $null, $null)
        $ok = $iar.AsyncWaitHandle.WaitOne(250, $false)
        if ($ok -and $client.Connected) { $client.EndConnect($iar); $client.Close(); return $true }
        $client.Close()
        return $false
    } catch { return $false }
}

function Test-HealthOk([string]$Url) {
    try {
        $resp = Invoke-WebRequest -Uri "$Url/api/health" -UseBasicParsing -TimeoutSec 2
        return ($resp.StatusCode -eq 200)
    } catch {
        return $false
    }
}

function Start-LoggedProc($Name, $FilePath, $Arguments, $WorkDir, $LogPrefix, $EnvVars = @{}) {
    Write-Host "[BOOT] Starting $Name..." -ForegroundColor Cyan
    $outLog = Join-Path $LogDir "$LogPrefix.stdout.log"
    $errLog = Join-Path $LogDir "$LogPrefix.stderr.log"

    $oldEnv = @{}
    foreach ($k in $EnvVars.Keys) {
        $oldEnv[$k] = [System.Environment]::GetEnvironmentVariable($k, "Process")
        [System.Environment]::SetEnvironmentVariable($k, $EnvVars[$k], "Process")
    }
    try {
        $p = Start-Process -FilePath $FilePath -ArgumentList $Arguments -WorkingDirectory $WorkDir `
            -WindowStyle Hidden -RedirectStandardOutput $outLog -RedirectStandardError $errLog -PassThru
        $script:Procs += [PSCustomObject]@{ Name = $Name; Proc = $p; OutLog = $outLog; ErrLog = $errLog }
    } finally {
        foreach ($k in $EnvVars.Keys) {
            [System.Environment]::SetEnvironmentVariable($k, $oldEnv[$k], "Process")
        }
    }
}

if (-not (Test-Path $BuildIndex)) {
    Write-Host "[BUILD] Production frontend bundle not found — building now..." -ForegroundColor Yellow
    Push-Location $FrontDir
    try {
        npm run build
        if ($LASTEXITCODE -ne 0) { throw "Frontend build failed (exit $LASTEXITCODE)." }
    } finally {
        Pop-Location
    }
}

if (-not (Test-PortOpen 11434)) {
    $ollama = Get-Command ollama -ErrorAction SilentlyContinue
    if ($ollama) {
        Start-LoggedProc "Ollama (Local AI)" $ollama.Source "serve" $Root "ollama" @{
            "OLLAMA_ORIGINS"           = "http://127.0.0.1:$Port,http://localhost:$Port"
            "OLLAMA_MAX_LOADED_MODELS" = "1"
        }
    }
}

if (-not (Test-HealthOk $AppUrl)) {
    Start-LoggedProc "ARYAN.OS Companion Server" "python" "`"$Backend\app.py`"" $Backend "companion" @{
        "COMPANION_HOST" = "127.0.0.1"
        "COMPANION_PORT" = "$Port"
    }
}

$ready = $false
for ($i = 0; $i -lt 30; $i++) {
    if (Test-HealthOk $AppUrl) { $ready = $true; break }
    Start-Sleep -Milliseconds 500
}

if ($ready) {
    Write-Host "ONLINE at $AppUrl (logs: $LogDir)" -ForegroundColor Green
    $edge = @(
        "$env:ProgramFiles(x86)\Microsoft\Edge\Application\msedge.exe",
        "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe"
    ) | Where-Object { Test-Path $_ } | Select-Object -First 1
    if ($edge) { Start-Process $edge "--app=$AppUrl" } else { Start-Process $AppUrl }
} else {
    Write-Host "[ERROR] Server did not become healthy. Check $LogDir" -ForegroundColor Red
}

if ($Procs.Count -eq 0) { exit 0 }

Write-Host "Press Ctrl+C to shut down cleanly." -ForegroundColor Yellow
try {
    while ($true) { Start-Sleep -Seconds 2 }
} finally {
    foreach ($item in $Procs) {
        try {
            if (-not $item.Proc.HasExited) { taskkill /PID $item.Proc.Id /T /F | Out-Null }
        } catch {}
    }
}
