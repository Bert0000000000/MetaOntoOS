[CmdletBinding()]
param()

$ErrorActionPreference = "Stop"
$projectRoot = (Resolve-Path (Join-Path $PSScriptRoot "../..")).Path
$runner = Get-Content -LiteralPath (Join-Path $projectRoot "scripts/run-sprint12-runtime-e2e.ps1") -Raw
$workflow = Get-Content -LiteralPath (Join-Path $projectRoot ".github/workflows/sprint-workflow-validation.yml") -Raw
$compose = Get-Content -LiteralPath (Join-Path $projectRoot "docker-compose.sprint-1.2-runtime.yml") -Raw

if ($runner -notmatch '\[ValidateRange\(1024, 65535\)\]\s*\[int\]\$RuntimeApiPort\s*=\s*18082') {
    throw "ASSERTION_FAILED: runner must expose a compatible default RuntimeApiPort"
}
if ($runner -notmatch '\[ValidateRange\(1024, 65535\)\]\s*\[int\]\$RuntimeDbPort\s*=\s*55433') {
    throw "ASSERTION_FAILED: runner must expose a compatible default RuntimeDbPort"
}
if ($runner -notmatch 'SPRINT12_RUNTIME_API_PORT.*\$RuntimeApiPort') {
    throw "ASSERTION_FAILED: runner must bind compose API port override"
}
if ($runner -notmatch 'SPRINT12_RUNTIME_DB_PORT.*\$RuntimeDbPort') {
    throw "ASSERTION_FAILED: runner must bind compose DB port override"
}
if ($runner -notmatch 'SPRINT12_RUNTIME_BASE_URL.*RuntimeApiPort') {
    throw "ASSERTION_FAILED: e2e base URL must follow selected API port"
}
if ($runner -notmatch 'SPRINT12_RUNTIME_BASE_URL') {
    throw "ASSERTION_FAILED: e2e base URL must be explicitly set"
}
if ($runner -notmatch 'down.*--volumes.*--remove-orphans') {
    throw "ASSERTION_FAILED: cleanup must remove only the disposable Compose project"
}
if ($runner -notmatch '(?s)"compose",\s*"-p",\s*\$project.*?"down"') {
    throw "ASSERTION_FAILED: cleanup must target the generated project name"
}
if ($workflow -notmatch '(?m)^\s*\.\/scripts\/tests\/run-sprint12-runtime-e2e\.tests\.ps1\s*$') {
    throw "ASSERTION_FAILED: Validate workflow contracts must execute Runtime E2E runner contract tests"
}
if ($runner -notmatch '\[string\]\$RuntimeDatabaseName\s*=\s*"metaplatform_runtime"') {
    throw "ASSERTION_FAILED: runner must expose a compatible default RuntimeDatabaseName"
}
if ($runner -notmatch '\$RuntimeDatabaseName\s+-notmatch\s+.*\^\[a-z\]') {
    throw "ASSERTION_FAILED: runner must reject unsafe database names before Docker"
}
if ($runner -notmatch 'SPRINT12_RUNTIME_DB_NAME\s*=\s*\$RuntimeDatabaseName') {
    throw "ASSERTION_FAILED: runner must inject the selected database name"
}
if ($compose -notmatch 'POSTGRES_DB:\s*\$\{SPRINT12_RUNTIME_DB_NAME:-metaplatform_runtime\}') {
    throw "ASSERTION_FAILED: Compose must preserve the default database name"
}
$dbNameReferences = ([regex]::Matches($compose, 'SPRINT12_RUNTIME_DB_NAME')).Count
if ($dbNameReferences -lt 5) {
    throw "ASSERTION_FAILED: Compose must use one database name across db health and all Runtime URLs"
}

Write-Host "RUNTIME_E2E_RUNNER_TESTS_PASS assertions=14"
