[CmdletBinding()]
param()

$ErrorActionPreference = "Stop"
$projectRoot = (Resolve-Path (Join-Path $PSScriptRoot "../..")).Path
$runner = Get-Content -LiteralPath (Join-Path $projectRoot "scripts/run-sprint12-runtime-e2e.ps1") -Raw
$workflow = Get-Content -LiteralPath (Join-Path $projectRoot ".github/workflows/sprint-workflow-validation.yml") -Raw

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

Write-Host "RUNTIME_E2E_RUNNER_TESTS_PASS assertions=9"
