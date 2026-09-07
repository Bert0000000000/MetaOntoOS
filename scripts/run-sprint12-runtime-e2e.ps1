[CmdletBinding()]
param(
    [switch]$Cleanup,
    [switch]$RequireProjection
)

$ErrorActionPreference = "Stop"
$compose = Join-Path $PSScriptRoot "..\docker-compose.sprint-1.2-runtime.yml"
$project = "metaplatform-ontology-sprint12-runtime"

foreach ($name in @(
    "SPRINT12_DB_ADMIN_PASSWORD",
    "SPRINT12_RUNTIME_DB_PASSWORD",
    "SPRINT12_RUNTIME_ASSERTION_KEY"
)) {
    if (-not (Get-Item "Env:$name" -ErrorAction SilentlyContinue)) {
        throw "$name must be injected for the disposable profile; no repository default is provided."
    }
}

docker compose -p $project -f $compose --profile sprint12-runtime up -d --build
if ($LASTEXITCODE -ne 0) { throw "disposable Runtime compose failed to start" }

try {
    $env:SPRINT12_RUNTIME_BASE_URL = "http://127.0.0.1:18082"
    $python = Join-Path $PSScriptRoot "..\mate-platform-backend\.venv\Scripts\python.exe"
    & $python (Join-Path $PSScriptRoot "..\mate-platform-backend\services\runtime\e2e_http.py")
    if ($LASTEXITCODE -ne 0) { throw "Runtime HTTP E2E failed" }
    if ($RequireProjection) {
        throw "projection producer is not wired; PROJECTION_NOT_FOUND is an explicit Sprint 1.2 blocker"
    }
}
finally {
    if ($Cleanup) {
        docker compose -p $project -f $compose --profile sprint12-runtime down
    }
}
