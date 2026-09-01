[CmdletBinding()]
param([string] $ProjectRoot)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$root = if ([string]::IsNullOrWhiteSpace($ProjectRoot)) {
    (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
}
else {
    (Resolve-Path -LiteralPath $ProjectRoot).Path
}
Import-Module (Join-Path $PSScriptRoot "lib/DeliveryGoals.Validation.psm1") -Force
$result = Test-UnifiedDeployReadiness -ProjectRoot $root

if ($result.Status -ne "PASSED") {
    Write-Host "UNIFIED_DEPLOY_VERIFICATION_FAILED code=$($result.Code)"
    Write-Host " - DeliveryGoalsReady: $($result.DeliveryGoalsReady)"
    Write-Host " - CandidateValid: $($result.CandidateValid)"
    Write-Host " - ComposeContractValid: $($result.ComposeContractValid)"
    Write-Host " - Detail: $($result.Detail)"
    exit 1
}

Write-Host "UNIFIED_DEPLOY_VERIFICATION_PASS code=$($result.Code)"
Write-Host " - DeliveryGoalsReady: $($result.DeliveryGoalsReady)"
Write-Host " - CandidateValid: $($result.CandidateValid)"
Write-Host " - ComposeContractValid: $($result.ComposeContractValid)"
Write-Host " - ExecutionReady: $($result.ExecutionReady)"
