$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$desktop = Join-Path $root 'src/mono-desktop'
$desktopExe = Join-Path $desktop 'target/debug/mono-player.exe'
$config = Join-Path $desktop 'tauri.dev.conf.json'

# One developer session per checkout. Keep the mutex for the full Tauri
# lifetime, including compilation and Vite startup before a window exists.
$sha = [System.Security.Cryptography.SHA256]::Create()
try {
  $rootHash = [BitConverter]::ToString($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($root.ToLowerInvariant()))).Replace('-', '')
} finally { $sha.Dispose() }
$mutex = [System.Threading.Mutex]::new($false, "Local\MonoDev_$rootHash")
$ownsMutex = $false

function Get-ExistingDesktop {
  Get-Process -Name 'mono-player' -ErrorAction SilentlyContinue |
    Where-Object {
      try { $_.Path -and [string]::Equals([IO.Path]::GetFullPath($_.Path), [IO.Path]::GetFullPath($desktopExe), [StringComparison]::OrdinalIgnoreCase) }
      catch { $false }
    } | Select-Object -First 1
}

function Test-DevPort([uri]$url) {
  $client = [Net.Sockets.TcpClient]::new()
  try {
    $connection = $client.BeginConnect($url.Host, $url.Port, $null, $null)
    if (-not $connection.AsyncWaitHandle.WaitOne(400)) { return $false }
    $client.EndConnect($connection)
    return $true
  } catch { return $false }
  finally { $client.Close() }
}

try {
  try { $ownsMutex = $mutex.WaitOne(0) }
  catch [Threading.AbandonedMutexException] { $ownsMutex = $true }
  if (-not $ownsMutex) {
    Write-Host 'Mono development is already running or starting. Use the existing session.'
    exit 0
  }

  # Also recognize a live instance started by a previous version of this script
  # or directly from the debug executable, before compiling or spawning Vite.
  $existing = Get-ExistingDesktop
  if ($existing) {
    Write-Host "Mono development desktop is already running (PID $($existing.Id)). Use the existing window, or close it before restarting."
    exit 0
  }

  $devConfig = Get-Content -Raw -LiteralPath $config | ConvertFrom-Json
  $devUrl = [uri]$devConfig.build.devUrl
  if (Test-DevPort $devUrl) {
    $owner = Get-NetTCPConnection -LocalPort $devUrl.Port -State Listen -ErrorAction SilentlyContinue |
      Select-Object -First 1 -ExpandProperty OwningProcess
    $detail = if ($owner) { " (PID $owner)" } else { "" }
    throw "Development address $devUrl is already in use$detail. Stop the previous Vite/Tauri session before restarting. No second Mono instance was launched."
  }

  & node (Join-Path $root 'scripts/check-plugin-packages.mjs')
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
  & node (Join-Path $root 'scripts/build-mono-host.mjs') --debug
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

  Push-Location $desktop
  try {
    # Pass a JSON file path. Windows PowerShell strips inline JSON quotes.
    & node (Join-Path $root 'node_modules/@tauri-apps/cli/tauri.js') dev --config $config
    exit $LASTEXITCODE
  } finally { Pop-Location }
} finally {
  if ($ownsMutex) { $mutex.ReleaseMutex() }
  $mutex.Dispose()
}
