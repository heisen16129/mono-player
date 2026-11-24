$ErrorActionPreference = "Stop"
$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot "../..")).Path
$output = Join-Path $PSScriptRoot "dist/host-js"
Push-Location $repoRoot
try {
    npx --no-install esbuild plugins/aq-lyrics/host-entry.mjs --bundle --platform=neutral --format=esm --target=es2020 --outfile=plugins/aq-lyrics/dist/host-js/entry.mjs
    if ($LASTEXITCODE -ne 0) { throw "Host JS build failed" }
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot "manifest.json") -Destination (Join-Path $output "manifest.json") -Force
    $manifest = Get-Content (Join-Path $output "manifest.json") -Raw | ConvertFrom-Json
    $pending = Join-Path $PSScriptRoot ("build-" + [guid]::NewGuid() + ".mono-plugin")
    node scripts/pack-plugin.mjs $output $pending
    if ($LASTEXITCODE -ne 0) { throw "Host JS packaging failed" }
    Move-Item -LiteralPath $pending -Destination (Join-Path $PSScriptRoot "$($manifest.id)-$($manifest.version)-host-js.mono-plugin") -Force
} finally { Pop-Location }
