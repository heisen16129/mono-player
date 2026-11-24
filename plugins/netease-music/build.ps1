$ErrorActionPreference = "Stop"
$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot "../..")).Path
$output = Join-Path $PSScriptRoot "dist/host-js"
Push-Location $repoRoot
try {
    node plugins/netease-music/build-host-js.mjs
    if ($LASTEXITCODE -ne 0) { throw "Host JS build failed" }
    $manifest = [System.IO.File]::ReadAllText((Join-Path $output "manifest.json"), [System.Text.Encoding]::UTF8) | ConvertFrom-Json
    $pending = Join-Path $PSScriptRoot ("build-" + [guid]::NewGuid() + ".mono-plugin")
    node scripts/pack-plugin.mjs $output $pending
    if ($LASTEXITCODE -ne 0) { throw "Host JS packaging failed" }
    Move-Item -LiteralPath $pending -Destination (Join-Path $PSScriptRoot "$($manifest.id)-$($manifest.version)-host-js.mono-plugin") -Force
} finally { Pop-Location }
