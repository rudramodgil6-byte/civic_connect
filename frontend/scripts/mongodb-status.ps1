$ErrorActionPreference = 'Stop'

$port = 27017
$projectRoot = Resolve-Path (Join-Path $PSScriptRoot '..\..')
$mongoDir = Join-Path $projectRoot 'database\.mongodb'
$pidPath = Join-Path $mongoDir 'mongod.pid'
$logPath = Join-Path $mongoDir 'mongod.log'
$dbPath = Join-Path $mongoDir 'data'

Write-Host "Data   : $dbPath"
Write-Host "Log    : $logPath"
Write-Host "PidFile: $pidPath"

$listener = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
if ($listener) {
  $proc = Get-Process -Id $listener.OwningProcess -ErrorAction SilentlyContinue
  if ($proc) {
    Write-Host "Port   : 127.0.0.1:$port (PID $($listener.OwningProcess), Name $($proc.ProcessName))" -ForegroundColor Green
  } else {
    Write-Host "Port   : 127.0.0.1:$port (PID $($listener.OwningProcess))" -ForegroundColor Green
  }
} else {
  Write-Host "Port   : no listener on $port" -ForegroundColor Yellow
}

if (Test-Path $pidPath) {
  $pidValue = Get-Content $pidPath -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($pidValue -match '^\d+$') {
    $pidProc = Get-Process -Id ([int]$pidValue) -ErrorAction SilentlyContinue
    if ($pidProc) {
      Write-Host "PID    : $pidValue ($($pidProc.ProcessName))" -ForegroundColor Green
    } else {
      Write-Host "PID    : $pidValue (stale pid file)" -ForegroundColor Yellow
    }
  } else {
    Write-Host "PID    : invalid pid file value '$pidValue'" -ForegroundColor Yellow
  }
} else {
  Write-Host 'PID    : no pid file'
}
