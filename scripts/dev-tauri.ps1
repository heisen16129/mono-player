$ErrorActionPreference = 'Stop'

& npm.cmd run tauri -- dev --config src-tauri/tauri.dev.conf.json
exit $LASTEXITCODE
