$ErrorActionPreference = 'Stop'
& node (Join-Path $PSScriptRoot 'dev-web.mjs')
exit $LASTEXITCODE
