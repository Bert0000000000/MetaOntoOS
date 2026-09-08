[CmdletBinding()]
param(
    [switch] $FreezeRequested,
    [switch] $WriteReceipt,
    [string] $ProjectRoot
)

$ErrorActionPreference = "Stop"
if ([string]::IsNullOrWhiteSpace($ProjectRoot)) {
    $projectRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
}
else {
    $projectRoot = (Resolve-Path -LiteralPath $ProjectRoot).Path
}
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

$closureFailures = [System.Collections.Generic.List[object]]::new()
function Add-ClosureFailure { param([string] $Code, [string] $Detail) $closureFailures.Add([pscustomobject]@{ Code = $Code; Detail = $Detail }) }
$ciPath = Join-Path $projectRoot ".github/workflows/sprint-workflow-validation.yml"
if (-not (Test-Path -LiteralPath $ciPath -PathType Leaf)) {
    Add-ClosureFailure "SPRINT_WORKFLOW_CI_MISSING" $ciPath
}
else {
    $ciText = Get-Content -LiteralPath $ciPath -Raw
    foreach ($requiredCommand in @(
        "scripts/tests/verify-release-plan.tests.ps1",
        "scripts/tests/verify-delivery-goals.tests.ps1",
        "scripts/tests/verify-sprint-gates.tests.ps1",
        "scripts/tests/verify-release-schemas.tests.ps1",
        "scripts/tests/verify-repository-baseline.tests.ps1",
        "scripts/tests/bounded-process.tests.ps1",
        "scripts/verify-release-plan.ps1",
        "scripts/verify-delivery-goals.ps1",
        "scripts/verify-sprint-gates.ps1",
        "scripts/verify-repository-baseline.ps1",
        "python -m pytest mate-platform-backend/tests/migrations/test_canonical_migration_chain.py -q",
        "python -m pytest mate-platform-backend/tests/migrations/test_0001_platform_foundation.py -q",
        "npm --prefix metaplatform-frontend run test",
        "npm --prefix metaplatform-frontend run typecheck",
        "npm --prefix metaplatform-frontend run build"
    )) {
        if ($ciText -notmatch [regex]::Escape($requiredCommand)) { Add-ClosureFailure "SPRINT_WORKFLOW_CI_INVALID" $requiredCommand }
    }
}
$workflowCatalogPath = Join-Path $projectRoot "acceptance/release/v1/sprint-workflows.yaml"
if (-not (Test-Path -LiteralPath $workflowCatalogPath -PathType Leaf)) {
    Add-ClosureFailure "SPRINT_WORKFLOW_CATALOG_MISSING" $workflowCatalogPath
}
else {
    try {
        $workflowCatalog = Get-Content -LiteralPath $workflowCatalogPath -Raw | ConvertFrom-Json
        foreach ($workflow in @($workflowCatalog.workflows)) {
            $sprintId = [string]$workflow.sprint_id
            if ([string]::IsNullOrWhiteSpace($sprintId)) { continue }
            $prdStage = "PLANNED"
            $designStage = "PLANNED"
            if ($workflow.stages -ne $null -and @($workflow.stages.PSObject.Properties.Name) -ccontains "PRD") { $prdStage = [string]$workflow.stages.PRD }
            if ($workflow.stages -ne $null -and @($workflow.stages.PSObject.Properties.Name) -ccontains "TECHNICAL_DESIGN") { $designStage = [string]$workflow.stages.TECHNICAL_DESIGN }
            $requireDocuments = ($prdStage -cne "PLANNED" -or $designStage -cne "PLANNED")
            foreach ($documentName in @("prd_ref", "design_ref")) {
                $documentRef = [string]$workflow.$documentName
                if ([string]::IsNullOrWhiteSpace($documentRef)) {
                    if ($requireDocuments) { Add-ClosureFailure "SPRINT_WORKFLOW_REFERENCE_MISSING" "${sprintId}:${documentName}" }
                    continue
                }
                if ([System.IO.Path]::IsPathRooted($documentRef)) {
                    if ($requireDocuments) { Add-ClosureFailure "SPRINT_WORKFLOW_REFERENCE_INVALID" "${sprintId}:${documentName}" }
                    continue
                }
                $documentPath = Join-Path $projectRoot $documentRef
                if (-not (Test-Path -LiteralPath $documentPath -PathType Leaf) -and $requireDocuments) {
                    Add-ClosureFailure "SPRINT_WORKFLOW_DOCUMENT_MISSING" "${sprintId}:${documentRef}"
                }
            }
        }
    }
    catch {
        Add-ClosureFailure "SPRINT_WORKFLOW_CATALOG_INVALID" $workflowCatalogPath
    }
}

$sprintDocumentRoot = Join-Path $projectRoot "docs/superpowers/iterations/sprints"
if (Test-Path -LiteralPath $workflowCatalogPath -PathType Leaf) {
    $sprintBoardPath = Join-Path $projectRoot "acceptance/release/v1/sprint-board.yaml"
    if (Test-Path -LiteralPath $sprintBoardPath -PathType Leaf) {
        try {
            $sprintBoard = Get-Content -LiteralPath $sprintBoardPath -Raw | ConvertFrom-Json
            foreach ($sprint in @($sprintBoard.sprints)) {
                $sprintId = [string]$sprint.id
                $sprintDocumentRef = [string]$sprint.document
                if ([string]::IsNullOrWhiteSpace($sprintId) -or [string]::IsNullOrWhiteSpace($sprintDocumentRef)) { continue }
                $sprintDocumentPath = Join-Path $projectRoot $sprintDocumentRef
                if (-not (Test-Path -LiteralPath $sprintDocumentPath -PathType Leaf)) {
                    Add-ClosureFailure "SPRINT_DOCUMENT_MISSING" $sprintId
                }
                else {
                    $sprintText = Get-Content -LiteralPath $sprintDocumentPath -Raw
                    if ($sprintText -notmatch "(?m)^## Workflow current state\s*$") {
                        Add-ClosureFailure "SPRINT_WORKFLOW_HANDOFF_MISSING" $sprintId
                    }
                }
            }
        }
        catch {
            Add-ClosureFailure "SPRINT_BOARD_INVALID" $sprintBoardPath
        }
    }
    else {
        Add-ClosureFailure "SPRINT_BOARD_MISSING" $sprintBoardPath
    }
}

$result = Test-ReleasePlan -ProjectRoot $projectRoot -FreezeRequested:$FreezeRequested
if ($WriteReceipt) {
    $receiptPath = Join-Path $projectRoot "acceptance/release/v1/coverage-validation.json"
    $result | ConvertTo-Json -Depth 20 | Set-Content -LiteralPath $receiptPath -Encoding utf8
}

if ($result.Status -ne "PASSED" -or $closureFailures.Count -gt 0) {
    $allFailures = @($result.Failures) + @($closureFailures)
    Write-Host "RELEASE_PLAN_VALIDATION_FAILED failures=$($allFailures.Count)"
    foreach ($failure in $allFailures) {
        Write-Host " - $($failure.Code): $($failure.Detail)"
    }
    exit 1
}

Write-Host "RELEASE_PLAN_VALIDATION_PASS"
Write-Host " - requirements: $($result.Metrics.Requirements)"
Write-Host " - interfaces: $($result.Metrics.Interfaces)"
Write-Host " - PIs/Sprints: $($result.Metrics.PIs)/$($result.Metrics.Sprints)"
