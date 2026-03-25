$ErrorActionPreference = 'Stop'

$port = 27017
$timeoutSeconds = 20
$projectRoot = Resolve-Path (Join-Path $PSScriptRoot '..\..')
$pidPath = Join-Path (Join-Path $projectRoot 'database\.mongodb') 'mongod.pid'

function Get-Listener {
  return Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
}

$targetPid = $null
if (Test-Path $pidPath) {
  $pidValue = Get-Content $pidPath -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($pidValue -match '^\d+$') {
    $targetPid = [int]$pidValue
  }
}

if (-not $targetPid) {
  $listener = Get-Listener
  if ($listener) {
    $targetPid = $listener.OwningProcess
  }
}

if (-not $targetPid) {
  Write-Host "MongoDB is already stopped (no listener on port $port)." -ForegroundColor Green
  Remove-Item $pidPath -Force -ErrorAction SilentlyContinue
  exit 0
}

$process = Get-Process -Id $targetPid -ErrorAction SilentlyContinue
if (-not $process) {
  Write-Host 'MongoDB process not found; cleaning stale pid file.' -ForegroundColor Yellow
  Remove-Item $pidPath -Force -ErrorAction SilentlyContinue
  exit 0
}

if ($process.ProcessName -ne 'mongod') {
  Write-Host "Process $targetPid is '$($process.ProcessName)', not mongod. Refusing to stop it automatically." -ForegroundColor Red
  exit 1
}

Stop-Process -Id $targetPid -ErrorAction Stop

$stopped = $false
for ($i = 0; $i -lt $timeoutSeconds; $i++) {
  Start-Sleep -Seconds 1
  $alive = Get-Process -Id $targetPid -ErrorAction SilentlyContinue
  $listener = Get-Listener
  if (-not $alive -and -not $listener) {
    $stopped = $true
    break
  }
}

if (-not $stopped) {
  Write-Host "MongoDB stop timed out for PID $targetPid." -ForegroundColor Red
  exit 1
}

Remove-Item $pidPath -Force -ErrorAction SilentlyContinue
Write-Host "MongoDB stopped successfully (PID $targetPid)." -ForegroundColor Green
