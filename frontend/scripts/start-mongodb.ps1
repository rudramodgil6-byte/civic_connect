$ErrorActionPreference = 'Stop'

$port = 27017
$timeoutSeconds = 20
$projectRoot = Resolve-Path (Join-Path $PSScriptRoot '..\..')
$mongoDir = Join-Path $projectRoot 'database\.mongodb'
$dbPath = Join-Path $mongoDir 'data'
$logPath = Join-Path $mongoDir 'mongod.log'
$pidPath = Join-Path $mongoDir 'mongod.pid'

function Get-MongodExe {
  $cmd = Get-Command mongod -ErrorAction SilentlyContinue
  if ($cmd) {
    return $cmd.Source
  }

  $candidates = @(
    'C:\Program Files\MongoDB\Server\8.2\bin\mongod.exe',
    'C:\Program Files\MongoDB\Server\8.0\bin\mongod.exe',
    'C:\Program Files\MongoDB\Server\7.0\bin\mongod.exe',
    'C:\Program Files\MongoDB\Server\6.0\bin\mongod.exe'
  )

  foreach ($candidate in $candidates) {
    if (Test-Path $candidate) {
      return $candidate
    }
  }

  return $null
}

function Get-Listener {
  return Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
}

if (-not (Test-Path $dbPath)) {
  New-Item -Path $dbPath -ItemType Directory -Force | Out-Null
}

$mongodExe = Get-MongodExe
if (-not $mongodExe) {
  Write-Host 'Could not find mongod.exe. Install MongoDB Community Server or add mongod to PATH.' -ForegroundColor Red
  exit 1
}

$existingListener = Get-Listener
if ($existingListener) {
  $existingProc = Get-Process -Id $existingListener.OwningProcess -ErrorAction SilentlyContinue
  if ($existingProc -and $existingProc.ProcessName -eq 'mongod') {
    Set-Content -Path $pidPath -Value "$($existingListener.OwningProcess)" -NoNewline
  }
  Write-Host "MongoDB is already listening on 127.0.0.1:$port (PID $($existingListener.OwningProcess))." -ForegroundColor Green
  exit 0
}

if (Test-Path $pidPath) {
  $existingPid = Get-Content $pidPath -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($existingPid -match '^\d+$') {
    $existingProcess = Get-Process -Id ([int]$existingPid) -ErrorAction SilentlyContinue
    if ($existingProcess -and $existingProcess.ProcessName -eq 'mongod') {
      Write-Host "Found existing mongod process (PID $existingPid). Waiting for port $port..." -ForegroundColor Yellow
    } else {
      Remove-Item $pidPath -Force -ErrorAction SilentlyContinue
    }
  } else {
    Remove-Item $pidPath -Force -ErrorAction SilentlyContinue
  }
}

# Start in a separate hidden window to avoid CTRL_CLOSE_EVENT when npm/powershell exits.
$process = Start-Process -FilePath $mongodExe `
  -ArgumentList @('--dbpath', $dbPath, '--bind_ip', '127.0.0.1', '--port', "$port", '--logpath', $logPath, '--logappend') `
  -WorkingDirectory $mongoDir `
  -WindowStyle Hidden `
  -PassThru

$started = $false
for ($i = 0; $i -lt $timeoutSeconds; $i++) {
  Start-Sleep -Seconds 1
  $listener = Get-Listener
  $alive = Get-Process -Id $process.Id -ErrorAction SilentlyContinue
  if ($listener -and $alive) {
    $started = $true
    break
  }
}

if (-not $started) {
  Write-Host 'MongoDB failed to start. Check log for details:' -ForegroundColor Red
  Write-Host $logPath -ForegroundColor Yellow
  exit 1
}

Set-Content -Path $pidPath -Value "$($process.Id)" -NoNewline
Write-Host "MongoDB started without admin privileges on 127.0.0.1:$port (PID $($process.Id))." -ForegroundColor Green
