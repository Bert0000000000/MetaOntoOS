[CmdletBinding()]
param(
    [string] $ComposeFile = "docker-compose.sprint-1.1.yml"
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

& docker compose -f $ComposeFile up -d
Write-Host "Sprint 1.1 service started. Health check: http://127.0.0.1:8080/healthz"
