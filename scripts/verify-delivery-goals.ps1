[CmdletBinding()]
param(
    [switch] $RequireDeliverable,
    [string] $ProjectRoot
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$projectRoot = if ([string]::IsNullOrWhiteSpace($ProjectRoot)) {
    (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
}
else {
    (Resolve-Path -LiteralPath $ProjectRoot).Path
}
Import-Module (Join-Path $PSScriptRoot "lib/DeliveryGoals.Validation.psm1") -Force
$result = Test-DeliveryGoals -ProjectRoot $projectRoot -RequireDeliverable:$RequireDeliverable

if ($result.Status -ne "PASSED") {
    Write-Host "DELIVERY_GOAL_VALIDATION_FAILED failures=$(@($result.Failures).Count)"
    foreach ($failure in @($result.Failures)) {
        Write-Host " - $($failure.Code): $($failure.Detail)"
    }
    exit 1
}

Write-Host "DELIVERY_GOAL_VALIDATION_PASS"
Write-Host " - PI/Sprint/Unified: $($result.Metrics.PIGoals)/$($result.Metrics.SprintGoals)/$($result.Metrics.UnifiedDeployGoals)"
Write-Host " - Deliverable goals: $($result.Metrics.DeliverableGoals)"
Write-Host " - UnifiedDeployReady: $($result.UnifiedDeployReady)"
