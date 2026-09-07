[CmdletBinding()]
param(
    [ValidateSet("check", "run-all")][string] $Mode = "run-all",
    [string] $ProjectRoot = (Join-Path $PSScriptRoot "..")
)
$ErrorActionPreference = "Stop"
Import-Module (Join-Path $PSScriptRoot "lib/HostContract.Validation.psm1") -Force
$root = (Resolve-Path -LiteralPath $ProjectRoot).Path
exit (Invoke-HostContractJob -ProjectRoot $root -HostId "deepseek-harness" -Mode $Mode)
