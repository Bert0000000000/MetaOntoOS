[CmdletBinding()]
param(
    [switch] $FreezeRequested,
    [switch] $WriteReceipt
)

$ErrorActionPreference = "Stop"
$projectRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
Import-Module (Join-Path $PSScriptRoot "lib/ReleasePlan.Validation.psm1") -Force

$releaseRoot = Join-Path $projectRoot "acceptance/release/v1"
foreach ($registryName in @(
    "requirements", "interface-registry", "ownership-matrix", "migration-chain",
    "sprint-board", "design-traceability", "delivery-goals", "delivery-receipts",
    "sprint-workflows",
    "goal-mode-change", "unified-deploy-candidate", "unified-deploy-receipts",
    "coverage-freeze"
)) {
    $dataPath = Join-Path $releaseRoot "$registryName.yaml"
    $schemaPath = Join-Path $releaseRoot "$registryName.schema.json"
    if (-not (Test-Path -LiteralPath $dataPath -PathType Leaf) -or -not (Test-Path -LiteralPath $schemaPath -PathType Leaf)) {
        Write-Host "RELEASE_PLAN_VALIDATION_FAILED failures=1"
        Write-Host " - RELEASE_SCHEMA_MISSING: $registryName"
        exit 1
    }
    try {
        $schemaValid = (Get-Content -LiteralPath $dataPath -Raw) | Test-Json -SchemaFile $schemaPath -ErrorAction Stop
    }
    catch {
        Write-Host "RELEASE_PLAN_VALIDATION_FAILED failures=1"
        Write-Host " - RELEASE_SCHEMA_INVALID: $registryName $($_.Exception.Message)"
        exit 1
    }
    if (-not $schemaValid) {
        Write-Host "RELEASE_PLAN_VALIDATION_FAILED failures=1"
        Write-Host " - RELEASE_SCHEMA_INVALID: $registryName"
        exit 1
    }
}

$result = Test-ReleasePlan -ProjectRoot $projectRoot -FreezeRequested:$FreezeRequested
if ($WriteReceipt) {
    $receiptPath = Join-Path $projectRoot "acceptance/release/v1/coverage-validation.json"
    $result | ConvertTo-Json -Depth 20 | Set-Content -LiteralPath $receiptPath -Encoding utf8
}

if ($result.Status -ne "PASSED") {
    Write-Host "RELEASE_PLAN_VALIDATION_FAILED failures=$(@($result.Failures).Count)"
    foreach ($failure in @($result.Failures)) {
        Write-Host " - $($failure.Code): $($failure.Detail)"
    }
    exit 1
}

Write-Host "RELEASE_PLAN_VALIDATION_PASS"
Write-Host " - requirements: $($result.Metrics.Requirements)"
Write-Host " - interfaces: $($result.Metrics.Interfaces)"
Write-Host " - PIs/Sprints: $($result.Metrics.PIs)/$($result.Metrics.Sprints)"
