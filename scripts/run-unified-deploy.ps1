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
$deliveryVerifier = Join-Path $PSScriptRoot "verify-delivery-goals.ps1"
$deliveryOutput = & pwsh -NoProfile -File $deliveryVerifier -ProjectRoot $root -RequireDeliverable 2>&1
if ($LASTEXITCODE -ne 0) {
    Write-Host "UNIFIED_DEPLOY_NOT_READY: all seven PI goals must remain DELIVERABLE"
    foreach ($line in @($deliveryOutput)) { Write-Host " - $line" }
    exit 1
}

Import-Module (Join-Path $PSScriptRoot "lib/DeliveryGoals.Validation.psm1") -Force
$candidateResult = Test-UnifiedDeployCandidate -ProjectRoot $root
if ($candidateResult.Status -ne "PASSED" -or -not $candidateResult.ExecutionReady) {
    Write-Host "UNIFIED_DEPLOY_CANDIDATE_INVALID: $($candidateResult.Detail)"
    exit 1
}

# This guardrail deliberately has no generic shell/Docker execution path. The later
# platform implementation must supply a reviewed executor that implements every
# named contract phase and immutable receipt transaction as one governed change.
$executorPath = Join-Path $root "infra/compose/run-metaplatform-unified-deploy.ps1"
if (-not (Test-Path -LiteralPath $executorPath -PathType Leaf)) {
    Write-Host "UNIFIED_DEPLOY_CANDIDATE_INVALID: reviewed full-platform Compose executor is not supplied"
    exit 1
}

Write-Host "UNIFIED_DEPLOY_CANDIDATE_INVALID: executor admission is not implemented by this planning guardrail"
exit 1
