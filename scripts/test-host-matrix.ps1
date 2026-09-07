[CmdletBinding()]
param(
    [string] $ProjectRoot = (Join-Path $PSScriptRoot ".."),
    [string] $Contracts = "acceptance/hosts/v1",
    [ValidateSet("check", "run-all")][string] $Mode = "run-all"
)
$ErrorActionPreference = "Stop"
$root = (Resolve-Path -LiteralPath $ProjectRoot).Path
$contractRoot = if ([System.IO.Path]::IsPathRooted($Contracts)) {
    (Resolve-Path -LiteralPath $Contracts).Path
}
else {
    (Resolve-Path -LiteralPath (Join-Path $root $Contracts)).Path
}
$hostIds = @("codex", "claude-code", "deepseek-harness", "hermes")
$records = @()
foreach ($hostId in $hostIds) {
    $path = Join-Path $contractRoot ("{0}.yaml" -f $hostId)
    if (-not (Test-Path -LiteralPath $path -PathType Leaf)) {
        Write-Host "HOST_MATRIX_FAILED code=HOST_CONTRACT_MISSING host=$hostId"
        exit 1
    }
    $records += Get-Content -LiteralPath $path -Raw | ConvertFrom-Json
}
if (@($records.host).Count -ne @($hostIds).Count -or @($records.host | Sort-Object -Unique).Count -ne 4) {
    Write-Host "HOST_MATRIX_FAILED code=HOST_ID_DUPLICATE_OR_MISSING"
    exit 1
}
if (@($records.gate_id | Sort-Object -Unique).Count -ne 4) {
    Write-Host "HOST_MATRIX_FAILED code=HOST_GATE_ID_NOT_INDEPENDENT"
    exit 1
}
if ($records.host -contains "dsh") {
    Write-Host "HOST_MATRIX_FAILED code=NON_CANONICAL_DSH_ID"
    exit 1
}
$notExercised = @($records | Where-Object { $_.status -ne "PASSED" })
foreach ($record in $records) {
    Write-Host "HOST_MATRIX_RESULT host=$($record.host) gate=$($record.gate_id) status=$($record.status)"
}
if ($Mode -eq "check") {
    Write-Host "HOST_MATRIX_DECLARATION_PASS hosts=4"
    exit 0
}
if ($notExercised.Count -gt 0) {
    Write-Host "HOST_MATRIX_NOT_EXERCISED count=$($notExercised.Count)"
    exit 2
}
Write-Host "HOST_MATRIX_PASS hosts=4"
exit 0
