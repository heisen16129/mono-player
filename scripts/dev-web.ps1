$ErrorActionPreference = 'Stop'
$previousEnabled = $env:MONO_WEB_ENABLED
$previousOpen = $env:MONO_WEB_OPEN
$viteProcess = $null
try {
    $env:MONO_WEB_ENABLED = '1'
    $env:MONO_WEB_OPEN = '1'
    $repoRoot = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
    $viteProcess = Start-Process -FilePath 'npm.cmd' -ArgumentList @('run', 'dev') -WorkingDirectory $repoRoot -WindowStyle Hidden -PassThru
    & cargo run --offline --manifest-path "$repoRoot/src-tauri/Cargo.toml" --example web_host -- --web
    $webExitCode = $LASTEXITCODE
} finally {
    if ($viteProcess -and -not $viteProcess.HasExited) { & taskkill.exe /PID $viteProcess.Id /T /F | Out-Null }
    $env:MONO_WEB_ENABLED = $previousEnabled
    $env:MONO_WEB_OPEN = $previousOpen
}
exit $webExitCode
