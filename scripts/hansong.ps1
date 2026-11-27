# HanSong launcher: start, stop, restart or check the local server.
#
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts\hansong.ps1 start
#
# The start action uses the port the Spotify app is registered for (5500),
# launches node hidden in the background, then opens the browser.

param(
  [ValidateSet('start', 'stop', 'status', 'restart')]
  [string]$Action = 'start',

  # Used by the tests; normal shortcuts open the browser.
  [switch]$NoBrowser
)

$ErrorActionPreference = 'Stop'

$Port   = 5500
$Url    = "http://127.0.0.1:$Port/"
$Root   = Split-Path -Parent $PSScriptRoot
$Server = Join-Path $Root 'server.js'

function Get-Listener {
  try {
    return Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction Stop |
      Select-Object -First 1
  } catch {
    return $null
  }
}

function Get-HanSongProcess {
  $listener = Get-Listener
  if (-not $listener) { return $null }

  $proc = Get-Process -Id $listener.OwningProcess -ErrorAction SilentlyContinue
  if ($proc -and $proc.ProcessName -eq 'node') { return $proc }
  return $null
}

function Start-HanSong {
  $listener = Get-Listener
  $proc = Get-HanSongProcess

  if ($proc) {
    Write-Host "HanSong is already running (node PID $($proc.Id))."
  } elseif ($listener) {
    $other = Get-Process -Id $listener.OwningProcess -ErrorAction SilentlyContinue
    throw "Port $Port is in use by $($other.ProcessName) (PID $($listener.OwningProcess)), not HanSong."
  } else {
    if (-not (Test-Path -LiteralPath $Server)) {
      throw "server.js was not found at $Server"
    }

    $node = Get-Command node -ErrorAction SilentlyContinue
    if (-not $node) { throw 'Node.js was not found on PATH.' }

    Start-Process -FilePath $node.Source -ArgumentList 'server.js' `
      -WorkingDirectory $Root -WindowStyle Hidden

    $ready = $false
    for ($i = 0; $i -lt 40; $i++) {
      Start-Sleep -Milliseconds 250
      if (Get-HanSongProcess) { $ready = $true; break }
    }

    if (-not $ready) { throw "The server did not come up on port $Port." }
    Write-Host "HanSong started: $Url"
  }

  if (-not $NoBrowser) { Start-Process $Url }
}

function Stop-HanSong {
  $proc = Get-HanSongProcess

  if (-not $proc) {
    $listener = Get-Listener
    if ($listener) {
      $other = Get-Process -Id $listener.OwningProcess -ErrorAction SilentlyContinue
      Write-Host "Port $Port is held by $($other.ProcessName), not HanSong. Leaving it alone."
    } else {
      Write-Host 'HanSong is not running.'
    }
    return
  }

  Stop-Process -Id $proc.Id -Force

  for ($i = 0; $i -lt 25; $i++) {
    Start-Sleep -Milliseconds 200
    if (-not (Get-Listener)) { break }
  }

  if (Get-Listener) {
    Write-Host "Sent stop to PID $($proc.Id), but port $Port is still open."
  } else {
    Write-Host 'HanSong stopped.'
  }
}

function Show-Status {
  $proc = Get-HanSongProcess
  if ($proc) {
    Write-Host "HanSong is running: $Url (node PID $($proc.Id))"
  } else {
    Write-Host 'HanSong is not running.'
  }
}

switch ($Action) {
  'start'   { Start-HanSong }
  'stop'    { Stop-HanSong }
  'status'  { Show-Status }
  'restart' { Stop-HanSong; Start-HanSong }
}
