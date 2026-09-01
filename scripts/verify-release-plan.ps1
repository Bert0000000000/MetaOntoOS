[CmdletBinding()]
param(
    [switch] $FreezeRequested,
    [switch] $WriteReceipt
)

$ErrorActionPreference = "Stop"
$projectRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
Import-Module (Join-Path $PSScriptRoot "lib/ReleasePlan.Validation.psm1") -Force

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
