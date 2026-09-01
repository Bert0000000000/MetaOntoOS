[CmdletBinding()]
param(
    [Parameter(Mandatory)] [string] $ProjectRoot,
    [Parameter(Mandatory)] [string] $GoalId,
    [Parameter(Mandatory)] [string] $ExpectedStatus,
    [Parameter(Mandatory)] [string] $NewStatus,
    [Parameter(Mandatory)] [string] $Actor,
    [Parameter(Mandatory)] [string] $IdempotencyKey,
    [string[]] $EvidenceRefs = @(),
    [string] $ChangeReason
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

Import-Module (Join-Path $PSScriptRoot "lib/DeliveryGoals.Validation.psm1") -Force
$result = Set-DeliveryGoalState @PSBoundParameters
if (-not $result.Succeeded) {
    Write-Host "$($result.Code): $($result.Detail)"
    exit 1
}

Write-Host "$($result.Code): $($result.Detail)"
if ($result.Idempotent) {
    Write-Host " - idempotent replay"
}
