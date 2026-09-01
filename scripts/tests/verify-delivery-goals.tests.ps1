[CmdletBinding()]
param()

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$projectRoot = (Resolve-Path (Join-Path $PSScriptRoot "../..")).Path
$releaseRoot = Join-Path $projectRoot "acceptance/release/v1"
$script:assertions = 0

function New-Goal {
    param(
        [Parameter(Mandatory)] [string] $GoalId,
        [Parameter(Mandatory)] [ValidateSet("PI", "SPRINT", "UNIFIED_DEPLOY")] [string] $Kind,
        $ParentGoalId = $null,
        $PiId = $null,
        $SprintId = $null
    )

    return [ordered]@{
        goal_id = $GoalId
        kind = $Kind
        parent_goal_id = $ParentGoalId
        pi_id = $PiId
        sprint_id = $SprintId
        status = "PLANNED"
        dependency_goal_ids = @()
        requirement_ids = @()
        interface_ids = @()
        evidence_refs = @()
        input_digest = ("0" * 64)
        blockers = @()
        updated_at = "2026-09-01T00:00:00Z"
    }
}

function New-GoalFixture {
    $goals = [System.Collections.Generic.List[object]]::new()
    foreach ($pi in 0..6) {
        $goals.Add((New-Goal -GoalId "GOAL-PI-$pi" -Kind "PI" -PiId "PI-$pi"))
        foreach ($sprint in 1..3) {
            $goals.Add((New-Goal -GoalId "GOAL-SPRINT-$pi.$sprint" -Kind "SPRINT" -ParentGoalId "GOAL-PI-$pi" -PiId "PI-$pi" -SprintId "SPRINT-$pi.$sprint"))
        }
    }
    $goals.Add((New-Goal -GoalId "GOAL-UNIFIED-DEPLOY" -Kind "UNIFIED_DEPLOY"))

    return [ordered]@{
        schema_version = "1.0"
        goals = $goals.ToArray()
    }
}

function New-ReceiptsFixture {
    return [ordered]@{
        schema_version = "1.0"
        deliverable_receipts = @()
        unified_deploy_candidates = @()
        unified_deploy_receipts = @()
    }
}

function New-UnifiedDeployCandidate {
    param([Parameter(Mandatory)] [string[]] $Roles)

    $approvals = foreach ($role in $Roles) {
        [ordered]@{ role = $role; approval_ref = "APPROVAL-$role" }
    }
    return [ordered]@{
        candidate_id = "UNIFIED-DEPLOY-CANDIDATE-TEST"
        goal_id = "GOAL-UNIFIED-DEPLOY"
        candidate_commit = ("0" * 40)
        image_digests = [ordered]@{ platform = "sha256:$('0' * 64)" }
        schema_head = "0014_deployment_operations_v1"
        interface_digests = [ordered]@{ "IF-REST-CORE" = ("0" * 64) }
        config_digests = [ordered]@{ platform = ("0" * 64) }
        compose_digest = ("0" * 64)
        approvals = @($approvals)
    }
}

function Remove-Goal {
    param([Parameter(Mandatory)] $Root, [Parameter(Mandatory)] [string] $GoalId)
    $Root.goals = @($Root.goals | Where-Object goal_id -ne $GoalId)
}

function Set-GoalStatus {
    param([Parameter(Mandatory)] $Root, [Parameter(Mandatory)] [string] $GoalId, [Parameter(Mandatory)] [string] $Status)
    ($Root.goals | Where-Object goal_id -eq $GoalId).status = $Status
}

function Test-GoalFixture {
    param(
        [Parameter(Mandatory)] $Goals,
        [Parameter(Mandatory)] $Receipts,
        [Parameter(Mandatory)] [string] $GoalSchemaPath,
        [Parameter(Mandatory)] [string] $ReceiptsSchemaPath
    )

    $failures = [System.Collections.Generic.List[string]]::new()
    if (-not (($Goals | ConvertTo-Json -Depth 20) | Test-Json -SchemaFile $GoalSchemaPath -ErrorAction SilentlyContinue)) {
        $failures.Add("DELIVERY_GOAL_SCHEMA_INVALID")
    }
    if (-not (($Receipts | ConvertTo-Json -Depth 20) | Test-Json -SchemaFile $ReceiptsSchemaPath -ErrorAction SilentlyContinue)) {
        $failures.Add("DELIVERY_RECEIPT_SCHEMA_INVALID")
    }

    $piGoals = @($Goals.goals | Where-Object kind -eq "PI")
    $sprintGoals = @($Goals.goals | Where-Object kind -eq "SPRINT")
    $unifiedGoals = @($Goals.goals | Where-Object kind -eq "UNIFIED_DEPLOY")
    if ($piGoals.Count -ne 7) { $failures.Add("DELIVERY_PI_GOAL_COUNT_INVALID") }
    if ($sprintGoals.Count -ne 21) { $failures.Add("DELIVERY_SPRINT_GOAL_COUNT_INVALID") }
    if ($unifiedGoals.Count -ne 1) { $failures.Add("DELIVERY_UNIFIED_DEPLOY_GOAL_COUNT_INVALID") }

    $duplicateGoalId = @($Goals.goals | Group-Object { $_.goal_id } | Where-Object Count -gt 1)
    if ($duplicateGoalId.Count -gt 0) { $failures.Add("DELIVERY_GOAL_ID_DUPLICATE") }
    $duplicateSprint = @($sprintGoals | Group-Object { $_.sprint_id } | Where-Object Count -gt 1)
    if ($duplicateSprint.Count -gt 0) { $failures.Add("DELIVERY_GOAL_SOURCE_DUPLICATE") }
    foreach ($goal in $sprintGoals) {
        if ($goal.parent_goal_id -notin @($piGoals | ForEach-Object goal_id)) {
            $failures.Add("DELIVERY_GOAL_PARENT_MISMATCH")
            break
        }
    }
    foreach ($goal in $Goals.goals | Where-Object status -eq "DELIVERABLE") {
        if (@($Receipts.deliverable_receipts | Where-Object goal_id -eq $goal.goal_id).Count -ne 1) {
            $failures.Add("DELIVERABLE_RECEIPT_MISSING")
            break
        }
    }
    foreach ($goal in $unifiedGoals) {
        if ($null -ne $goal.pi_id -or $null -ne $goal.sprint_id) {
            $failures.Add("DELIVERY_UNIFIED_DEPLOY_SOURCE_INVALID")
            break
        }
    }

    return @($failures | Sort-Object -Unique)
}

function Assert-GoalFailure {
    param(
        [Parameter(Mandatory)] [string] $Name,
        [Parameter(Mandatory)] [string] $Expected,
        [Parameter(Mandatory)] [scriptblock] $Mutate,
        [Parameter(Mandatory)] [string] $GoalSchemaPath,
        [Parameter(Mandatory)] [string] $ReceiptsSchemaPath
    )

    $goals = New-GoalFixture
    $receipts = New-ReceiptsFixture
    & $Mutate $goals $receipts
    $codes = Test-GoalFixture -Goals $goals -Receipts $receipts -GoalSchemaPath $GoalSchemaPath -ReceiptsSchemaPath $ReceiptsSchemaPath
    if ($codes -notcontains $Expected) {
        throw "ASSERTION_FAILED: $Name expected=$Expected actual=$($codes -join ',')"
    }
    $script:assertions++
}

$goalSchemaPath = Join-Path $releaseRoot "delivery-goals.schema.json"
$receiptSchemaPath = Join-Path $releaseRoot "delivery-receipts.schema.json"
$requiredFiles = @(
    "goal-mode-change.yaml", "goal-mode-change.schema.json", "delivery-goals.yaml", "delivery-goals.schema.json", "delivery-receipts.yaml", "delivery-receipts.schema.json"
)
foreach ($file in $requiredFiles) {
    if (-not (Test-Path -LiteralPath (Join-Path $releaseRoot $file) -PathType Leaf)) {
        throw "DELIVERY_GOAL_CONTRACT_MISSING: $file"
    }
}

foreach ($name in @("goal-mode-change", "delivery-goals", "delivery-receipts")) {
    $valid = (Get-Content -LiteralPath (Join-Path $releaseRoot "$name.yaml") -Raw) | Test-Json -SchemaFile (Join-Path $releaseRoot "$name.schema.json") -ErrorAction Stop
    if (-not $valid) { throw "ASSERTION_FAILED: $name must validate against $name.schema.json" }
    $script:assertions++
}

$validCodes = @(Test-GoalFixture -Goals (New-GoalFixture) -Receipts (New-ReceiptsFixture) -GoalSchemaPath $goalSchemaPath -ReceiptsSchemaPath $receiptSchemaPath)
if ($validCodes.Count -ne 0) { throw "ASSERTION_FAILED: valid goal fixture should pass actual=$($validCodes -join ',')" }
$script:assertions++

$approvedCandidateReceipts = New-ReceiptsFixture
$approvedCandidateReceipts.unified_deploy_candidates = @((New-UnifiedDeployCandidate -Roles @("product", "architecture", "security", "data", "operations", "release")))
$approvedCandidateCodes = @(Test-GoalFixture -Goals (New-GoalFixture) -Receipts $approvedCandidateReceipts -GoalSchemaPath $goalSchemaPath -ReceiptsSchemaPath $receiptSchemaPath)
if ($approvedCandidateCodes.Count -ne 0) { throw "ASSERTION_FAILED: one approval from every required role must validate actual=$($approvedCandidateCodes -join ',')" }
$script:assertions++

Assert-GoalFailure -Name "unknown goal field" -Expected "DELIVERY_GOAL_SCHEMA_INVALID" -GoalSchemaPath $goalSchemaPath -ReceiptsSchemaPath $receiptSchemaPath -Mutate {
    param($root, $receipts)
    $root.goals[0].unexpected_contract_drift = $true
}
Assert-GoalFailure -Name "missing Sprint goal" -Expected "DELIVERY_SPRINT_GOAL_COUNT_INVALID" -GoalSchemaPath $goalSchemaPath -ReceiptsSchemaPath $receiptSchemaPath -Mutate {
    param($root, $receipts)
    Remove-Goal -Root $root -GoalId "GOAL-SPRINT-6.3"
}
Assert-GoalFailure -Name "duplicate source Sprint" -Expected "DELIVERY_GOAL_SOURCE_DUPLICATE" -GoalSchemaPath $goalSchemaPath -ReceiptsSchemaPath $receiptSchemaPath -Mutate {
    param($root, $receipts)
    ($root.goals | Where-Object goal_id -eq "GOAL-SPRINT-6.3").sprint_id = "SPRINT-6.2"
}
Assert-GoalFailure -Name "duplicate goal ID" -Expected "DELIVERY_GOAL_ID_DUPLICATE" -GoalSchemaPath $goalSchemaPath -ReceiptsSchemaPath $receiptSchemaPath -Mutate {
    param($root, $receipts)
    $duplicate = New-Goal -GoalId "GOAL-SPRINT-6.3" -Kind "SPRINT" -ParentGoalId "GOAL-PI-6" -PiId "PI-6" -SprintId "SPRINT-6.2"
    $root.goals = @($root.goals) + @($duplicate)
}
Assert-GoalFailure -Name "non-PI parent" -Expected "DELIVERY_GOAL_PARENT_MISMATCH" -GoalSchemaPath $goalSchemaPath -ReceiptsSchemaPath $receiptSchemaPath -Mutate {
    param($root, $receipts)
    ($root.goals | Where-Object goal_id -eq "GOAL-SPRINT-2.1").parent_goal_id = "GOAL-SPRINT-2.2"
}
Assert-GoalFailure -Name "deliverable without receipt" -Expected "DELIVERABLE_RECEIPT_MISSING" -GoalSchemaPath $goalSchemaPath -ReceiptsSchemaPath $receiptSchemaPath -Mutate {
    param($root, $receipts)
    Set-GoalStatus -Root $root -GoalId "GOAL-SPRINT-1.1" -Status "DELIVERABLE"
}
Assert-GoalFailure -Name "unified-deploy source reference" -Expected "DELIVERY_UNIFIED_DEPLOY_SOURCE_INVALID" -GoalSchemaPath $goalSchemaPath -ReceiptsSchemaPath $receiptSchemaPath -Mutate {
    param($root, $receipts)
    ($root.goals | Where-Object goal_id -eq "GOAL-UNIFIED-DEPLOY").pi_id = "PI-6"
}
Assert-GoalFailure -Name "duplicate unified-deploy approval role" -Expected "DELIVERY_RECEIPT_SCHEMA_INVALID" -GoalSchemaPath $goalSchemaPath -ReceiptsSchemaPath $receiptSchemaPath -Mutate {
    param($root, $receipts)
    $receipts.unified_deploy_candidates = @((New-UnifiedDeployCandidate -Roles @("product", "product", "product", "product", "product", "product")))
}

Write-Host "DELIVERY_GOAL_SCHEMA_TESTS_PASS assertions=$script:assertions"
