[CmdletBinding()]
param()

$ErrorActionPreference = "Stop"
$projectRoot = (Resolve-Path (Join-Path $PSScriptRoot "../..")).Path
$releaseRoot = Join-Path $projectRoot "acceptance/release/v1"
$pairs = @(
    "requirements",
    "interface-registry",
    "ownership-matrix",
    "migration-chain",
    "sprint-board",
    "design-traceability",
    "coverage-freeze"
)

foreach ($name in $pairs) {
    $dataPath = Join-Path $releaseRoot "$name.yaml"
    $schemaPath = Join-Path $releaseRoot "$name.schema.json"
    $valid = (Get-Content -LiteralPath $dataPath -Raw) | Test-Json -SchemaFile $schemaPath -ErrorAction Stop
    if (-not $valid) {
        throw "ASSERTION_FAILED: $name must validate against $name.schema.json"
    }
}

$recordCollections = [ordered]@{
    "requirements" = "requirements"
    "interface-registry" = "interfaces"
    "ownership-matrix" = "ownership"
    "migration-chain" = "migrations"
    "sprint-board" = "sprints"
    "design-traceability" = "designs"
}
foreach ($name in $recordCollections.Keys) {
    $dataPath = Join-Path $releaseRoot "$name.yaml"
    $schemaPath = Join-Path $releaseRoot "$name.schema.json"
    $document = Get-Content -LiteralPath $dataPath -Raw | ConvertFrom-Json
    $collectionName = $recordCollections[$name]
    $document.$collectionName[0] | Add-Member -NotePropertyName unexpected_contract_drift -NotePropertyValue $true
    $mutated = $document | ConvertTo-Json -Depth 30
    $valid = $mutated | Test-Json -SchemaFile $schemaPath -ErrorAction SilentlyContinue
    if ($valid) {
        throw "ASSERTION_FAILED: $name must reject unknown record fields"
    }
}

Write-Host "RELEASE_SCHEMA_TESTS_PASS assertions=$($pairs.Count + $recordCollections.Count)"
