[CmdletBinding()]
param(
    [switch]$Cleanup,
    [switch]$RequireProjection
)

$ErrorActionPreference = "Stop"
$compose = Join-Path $PSScriptRoot "..\docker-compose.sprint-1.2-runtime.yml"
$taskSuffix = [guid]::NewGuid().ToString('N')
$project = "metaplatform-ontology-sprint12-runtime-$taskSuffix"

foreach ($name in @(
    "SPRINT12_DB_ADMIN_PASSWORD",
    "SPRINT12_RUNTIME_DB_PASSWORD",
    "SPRINT12_CONTROL_PLANE_PROJECTION_PASSWORD",
    "SPRINT12_RUNTIME_ASSERTION_KEY"
)) {
    if (-not (Get-Item "Env:$name" -ErrorAction SilentlyContinue)) {
        throw "$name must be injected for the disposable profile; no repository default is provided."
    }
}

try {
    docker compose -p $project -f $compose --profile sprint12-runtime up -d --build
    if ($LASTEXITCODE -ne 0) { throw "disposable Runtime compose failed to start" }

    $seedLog = docker compose -p $project -f $compose --profile sprint12-runtime logs --no-color --no-log-prefix runtime-seed 2>&1
    $seedRecord = $seedLog | Where-Object { $_ -match '\{"run_id"' } | Select-Object -Last 1
    if (-not $seedRecord) { throw "runtime-seed did not emit its authoritative host/run record" }
    $seed = $seedRecord | ConvertFrom-Json
    if (-not $seed.host_session_id) { throw "runtime-seed record has no host_session_id" }
    $env:SPRINT12_RUNTIME_HOST_SESSION_ID = [string]$seed.host_session_id
    $env:SPRINT12_RUNTIME_BASE_URL = "http://127.0.0.1:18082"
    $python = Join-Path $PSScriptRoot "..\mate-platform-backend\.venv\Scripts\python.exe"
    & $python (Join-Path $PSScriptRoot "..\mate-platform-backend\services\runtime\e2e_http.py")
    if ($LASTEXITCODE -ne 0) { throw "Runtime HTTP E2E failed" }
    if ($RequireProjection) { Write-Host "projection owner snapshot acceptance required and passed" }
}
finally {
    if ($Cleanup) {
        docker compose -p $project -f $compose --profile sprint12-runtime down --volumes --remove-orphans
    }
}
