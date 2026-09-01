[CmdletBinding()]
param(
    [Parameter(Mandatory)] [string] $ProjectRoot,
    [Parameter(Mandatory)] [string] $OutputPath
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$root = (Resolve-Path -LiteralPath $ProjectRoot).Path
Import-Module (Join-Path $PSScriptRoot "lib/DeliveryGoals.Validation.psm1") -Force
$result = New-DeliveryGoalBoard -ProjectRoot $root -OutputPath $OutputPath
Write-Host "DELIVERY_GOAL_BOARD_GENERATED goals=$($result.GoalCount) path=$($result.OutputPath)"
