Set-StrictMode -Version Latest

function Read-DeliveryGoalsDocument {
    param([Parameter(Mandatory)] [string] $Path)

    return Get-Content -LiteralPath $Path -Raw | ConvertFrom-Json
}

function Add-DeliveryGoalFailure {
    param(
        [Parameter(Mandatory)] [AllowEmptyCollection()] [System.Collections.Generic.List[object]] $Failures,
        [Parameter(Mandatory)] [string] $Code,
        [Parameter(Mandatory)] [string] $Detail
    )

    if (@($Failures | Where-Object Code -eq $Code).Count -eq 0) {
        $Failures.Add([pscustomobject]@{ Code = $Code; Detail = $Detail })
    }
}

function Test-DeliveryStringArrayEqual {
    param($Actual, $Expected)

    $actualValues = @($Actual | ForEach-Object { [string]$_ })
    $expectedValues = @($Expected | ForEach-Object { [string]$_ })
    if ($actualValues.Count -ne $expectedValues.Count) { return $false }
    for ($index = 0; $index -lt $actualValues.Count; $index++) {
        if ($actualValues[$index] -ne $expectedValues[$index]) { return $false }
    }
    return $true
}

function Get-DeliveryGoalDigest {
    param([Parameter(Mandatory)] $CanonicalInput)

    $content = $CanonicalInput | ConvertTo-Json -Depth 30 -Compress
    $bytes = [System.Text.Encoding]::UTF8.GetBytes($content)
    $hash = [System.Security.Cryptography.SHA256]::HashData($bytes)
    return ([System.BitConverter]::ToString($hash)).Replace("-", "").ToLowerInvariant()
}

function New-CanonicalGoal {
    param(
        [Parameter(Mandatory)] [string] $GoalId,
        [Parameter(Mandatory)] [ValidateSet("PI", "SPRINT", "UNIFIED_DEPLOY")] [string] $Kind,
        $ParentGoalId,
        $PiId,
        $SprintId,
        [Parameter(Mandatory)] [AllowEmptyCollection()] [string[]] $DependencyGoalIds,
        [Parameter(Mandatory)] [AllowEmptyCollection()] [string[]] $RequirementIds,
        [Parameter(Mandatory)] [AllowEmptyCollection()] [string[]] $InterfaceIds,
        [Parameter(Mandatory)] $Source
    )

    $canonicalInput = [ordered]@{
        goal_id = $GoalId
        kind = $Kind
        parent_goal_id = $ParentGoalId
        pi_id = $PiId
        sprint_id = $SprintId
        dependency_goal_ids = @($DependencyGoalIds)
        requirement_ids = @($RequirementIds)
        interface_ids = @($InterfaceIds)
        source = $Source
    }
    return [ordered]@{
        goal_id = $GoalId
        kind = $Kind
        parent_goal_id = $ParentGoalId
        pi_id = $PiId
        sprint_id = $SprintId
        status = "PLANNED"
        dependency_goal_ids = @($DependencyGoalIds)
        requirement_ids = @($RequirementIds)
        interface_ids = @($InterfaceIds)
        evidence_refs = @()
        input_digest = Get-DeliveryGoalDigest -CanonicalInput $canonicalInput
        blockers = @()
        updated_at = "2026-09-01T00:00:00Z"
    }
}

function Get-CanonicalDeliveryGoalBoard {
    param([Parameter(Mandatory)] [string] $ProjectRoot)

    $releaseRoot = Join-Path $ProjectRoot "acceptance/release/v1"
    $board = Read-DeliveryGoalsDocument -Path (Join-Path $releaseRoot "sprint-board.yaml")
    $goals = [System.Collections.Generic.List[object]]::new()

    foreach ($pi in @($board.pis | Sort-Object id)) {
        $piNumber = ([string]$pi.id).Replace("PI-", "")
        $sprints = @($board.sprints | Where-Object pi -eq $pi.id | Sort-Object id)
        $sprintGoalIds = @($sprints | ForEach-Object { "GOAL-" + ([string]$_.id).Replace("SPRINT-", "SPRINT-") })
        $requirements = @($sprints | ForEach-Object requirement_ids | Sort-Object -Unique)
        $interfaces = @($sprints | ForEach-Object interface_ids | Sort-Object -Unique)
        $source = [ordered]@{
            pi_id = $pi.id
            pi_document = $pi.document
            sprint_ids = @($sprints | ForEach-Object id)
        }
        $goals.Add((New-CanonicalGoal -GoalId "GOAL-PI-$piNumber" -Kind "PI" -ParentGoalId $null -PiId $pi.id -SprintId $null -DependencyGoalIds $sprintGoalIds -RequirementIds $requirements -InterfaceIds $interfaces -Source $source))
    }

    foreach ($sprint in @($board.sprints | Sort-Object id)) {
        $sprintNumber = ([string]$sprint.id).Replace("SPRINT-", "")
        $source = [ordered]@{
            sprint_id = $sprint.id
            pi_id = $sprint.pi
            sprint_document = $sprint.document
            requirement_ids = @($sprint.requirement_ids)
            interface_ids = @($sprint.interface_ids)
        }
        $goals.Add((New-CanonicalGoal -GoalId "GOAL-SPRINT-$sprintNumber" -Kind "SPRINT" -ParentGoalId ("GOAL-" + $sprint.pi) -PiId $sprint.pi -SprintId $sprint.id -DependencyGoalIds @() -RequirementIds @($sprint.requirement_ids) -InterfaceIds @($sprint.interface_ids) -Source $source))
    }

    $piGoalIds = @(0..6 | ForEach-Object { "GOAL-PI-$_" })
    $goals.Add((New-CanonicalGoal -GoalId "GOAL-UNIFIED-DEPLOY" -Kind "UNIFIED_DEPLOY" -ParentGoalId $null -PiId $null -SprintId $null -DependencyGoalIds $piGoalIds -RequirementIds @() -InterfaceIds @() -Source ([ordered]@{ depends_on_pi_goal_ids = $piGoalIds })))

    return [ordered]@{
        schema_version = "1.0"
        goals = @($goals)
    }
}

function New-DeliveryGoalBoard {
    param(
        [Parameter(Mandatory)] [string] $ProjectRoot,
        [Parameter(Mandatory)] [string] $OutputPath
    )

    $root = (Resolve-Path -LiteralPath $ProjectRoot).Path
    $board = Get-CanonicalDeliveryGoalBoard -ProjectRoot $root
    $outputDirectory = Split-Path -Parent $OutputPath
    if (-not [string]::IsNullOrWhiteSpace($outputDirectory) -and -not (Test-Path -LiteralPath $outputDirectory)) {
        New-Item -ItemType Directory -Path $outputDirectory -Force | Out-Null
    }
    $board | ConvertTo-Json -Depth 30 | Set-Content -LiteralPath $OutputPath -Encoding utf8
    return [pscustomobject]@{
        OutputPath = $OutputPath
        GoalCount = @($board.goals).Count
    }
}

function Test-DeliveryGoalsDependencyDag {
    param(
        [Parameter(Mandatory)] $Goals,
        [Parameter(Mandatory)] [AllowEmptyCollection()] [System.Collections.Generic.List[object]] $Failures
    )

    $goalIds = @($Goals | ForEach-Object goal_id)
    foreach ($goal in @($Goals)) {
        foreach ($dependencyGoalId in @($goal.dependency_goal_ids)) {
            if ($goalIds -notcontains $dependencyGoalId) {
                Add-DeliveryGoalFailure -Failures $Failures -Code "DELIVERY_GOAL_DEPENDENCY_UNKNOWN" -Detail "$($goal.goal_id):$dependencyGoalId"
            }
        }
    }

    $state = @{}
    $script:deliveryGoalDependencyHasCycle = $false
    function Visit-DeliveryGoal {
        param([string] $GoalId)
        if ($state[$GoalId] -eq "visiting") { $script:deliveryGoalDependencyHasCycle = $true; return }
        if ($state[$GoalId] -eq "visited") { return }
        $state[$GoalId] = "visiting"
        $goal = @($Goals | Where-Object goal_id -eq $GoalId | Select-Object -First 1)
        if ($goal.Count -eq 1) {
            foreach ($dependencyGoalId in @($goal[0].dependency_goal_ids | Where-Object { $goalIds -contains $_ })) {
                Visit-DeliveryGoal -GoalId $dependencyGoalId
            }
        }
        $state[$GoalId] = "visited"
    }
    foreach ($goalId in $goalIds) { Visit-DeliveryGoal -GoalId $goalId }
    if ($script:deliveryGoalDependencyHasCycle) {
        Add-DeliveryGoalFailure -Failures $Failures -Code "DELIVERY_GOAL_DEPENDENCY_CYCLE" -Detail "goal dependency graph contains a cycle"
    }
}

function Test-DeliveryGoals {
    param(
        [Parameter(Mandatory)] [string] $ProjectRoot,
        [Parameter(Mandatory)] [bool] $RequireDeliverable
    )

    $root = (Resolve-Path -LiteralPath $ProjectRoot).Path
    $releaseRoot = Join-Path $root "acceptance/release/v1"
    $failures = [System.Collections.Generic.List[object]]::new()
    $paths = [ordered]@{
        goals = Join-Path $releaseRoot "delivery-goals.yaml"
        goalSchema = Join-Path $releaseRoot "delivery-goals.schema.json"
        receipts = Join-Path $releaseRoot "delivery-receipts.yaml"
        receiptSchema = Join-Path $releaseRoot "delivery-receipts.schema.json"
        requirements = Join-Path $releaseRoot "requirements.yaml"
        interfaces = Join-Path $releaseRoot "interface-registry.yaml"
        sprints = Join-Path $releaseRoot "sprint-board.yaml"
    }
    foreach ($pathEntry in $paths.GetEnumerator()) {
        if (-not (Test-Path -LiteralPath $pathEntry.Value -PathType Leaf)) {
            Add-DeliveryGoalFailure -Failures $failures -Code "DELIVERY_GOAL_CONTRACT_MISSING" -Detail "$($pathEntry.Key):$($pathEntry.Value)"
        }
    }
    if ($failures.Count -gt 0) {
        return [pscustomobject]@{ Status = "FAILED"; Failures = @($failures); Metrics = [pscustomobject]@{ PIGoals = 0; SprintGoals = 0; UnifiedDeployGoals = 0; DeliverableGoals = 0 }; GoalDigests = [ordered]@{}; UnifiedDeployReady = $false }
    }

    $goalDocument = Read-DeliveryGoalsDocument -Path $paths.goals
    $receiptDocument = Read-DeliveryGoalsDocument -Path $paths.receipts
    $requirementsDocument = Read-DeliveryGoalsDocument -Path $paths.requirements
    $interfaceDocument = Read-DeliveryGoalsDocument -Path $paths.interfaces
    try {
        if (-not ((Get-Content -LiteralPath $paths.goals -Raw) | Test-Json -SchemaFile $paths.goalSchema -ErrorAction Stop)) {
            Add-DeliveryGoalFailure -Failures $failures -Code "DELIVERY_GOAL_SCHEMA_INVALID" -Detail $paths.goals
        }
    }
    catch {
        Add-DeliveryGoalFailure -Failures $failures -Code "DELIVERY_GOAL_SCHEMA_INVALID" -Detail $_.Exception.Message
    }
    try {
        if (-not ((Get-Content -LiteralPath $paths.receipts -Raw) | Test-Json -SchemaFile $paths.receiptSchema -ErrorAction Stop)) {
            Add-DeliveryGoalFailure -Failures $failures -Code "DELIVERY_RECEIPT_SCHEMA_INVALID" -Detail $paths.receipts
        }
    }
    catch {
        Add-DeliveryGoalFailure -Failures $failures -Code "DELIVERY_RECEIPT_SCHEMA_INVALID" -Detail $_.Exception.Message
    }

    $goals = @($goalDocument.goals)
    $piGoals = @($goals | Where-Object kind -eq "PI")
    $sprintGoals = @($goals | Where-Object kind -eq "SPRINT")
    $unifiedGoals = @($goals | Where-Object kind -eq "UNIFIED_DEPLOY")
    if ($piGoals.Count -ne 7) { Add-DeliveryGoalFailure -Failures $failures -Code "DELIVERY_PI_GOAL_COUNT_INVALID" -Detail "expected=7 actual=$($piGoals.Count)" }
    if ($sprintGoals.Count -ne 21) { Add-DeliveryGoalFailure -Failures $failures -Code "DELIVERY_SPRINT_GOAL_COUNT_INVALID" -Detail "expected=21 actual=$($sprintGoals.Count)" }
    if ($unifiedGoals.Count -ne 1) { Add-DeliveryGoalFailure -Failures $failures -Code "DELIVERY_UNIFIED_DEPLOY_GOAL_COUNT_INVALID" -Detail "expected=1 actual=$($unifiedGoals.Count)" }

    if (@($goals | Group-Object goal_id | Where-Object Count -gt 1).Count -gt 0) {
        Add-DeliveryGoalFailure -Failures $failures -Code "DELIVERY_GOAL_ID_DUPLICATE" -Detail "duplicate goal_id"
    }
    if (@($sprintGoals | Group-Object sprint_id | Where-Object Count -gt 1).Count -gt 0) {
        Add-DeliveryGoalFailure -Failures $failures -Code "DELIVERY_GOAL_SOURCE_DUPLICATE" -Detail "duplicate sprint_id"
    }

    $requirementIds = @($requirementsDocument.requirements | ForEach-Object id)
    $interfaceIds = @($interfaceDocument.interfaces | ForEach-Object id)
    foreach ($goal in $goals) {
        foreach ($requirementId in @($goal.requirement_ids)) {
            if ($requirementIds -notcontains $requirementId) {
                Add-DeliveryGoalFailure -Failures $failures -Code "DELIVERY_GOAL_UNKNOWN_REQUIREMENT" -Detail "$($goal.goal_id):$requirementId"
            }
        }
        foreach ($interfaceId in @($goal.interface_ids)) {
            if ($interfaceIds -notcontains $interfaceId) {
                Add-DeliveryGoalFailure -Failures $failures -Code "DELIVERY_GOAL_UNKNOWN_INTERFACE" -Detail "$($goal.goal_id):$interfaceId"
            }
        }
    }

    $expectedDocument = Get-CanonicalDeliveryGoalBoard -ProjectRoot $root
    $expectedById = @{}
    foreach ($expectedGoal in @($expectedDocument.goals)) { $expectedById[$expectedGoal.goal_id] = $expectedGoal }
    foreach ($goal in $goals) {
        if (-not $expectedById.ContainsKey($goal.goal_id)) {
            Add-DeliveryGoalFailure -Failures $failures -Code "DELIVERY_GOAL_SOURCE_MISMATCH" -Detail "unexpected=$($goal.goal_id)"
            continue
        }
        $expectedGoal = $expectedById[$goal.goal_id]
        if ($goal.kind -ne $expectedGoal.kind -or $goal.parent_goal_id -ne $expectedGoal.parent_goal_id -or $goal.pi_id -ne $expectedGoal.pi_id -or $goal.sprint_id -ne $expectedGoal.sprint_id) {
            $code = if ($goal.kind -eq "SPRINT" -and $goal.parent_goal_id -ne $expectedGoal.parent_goal_id) { "DELIVERY_GOAL_PARENT_MISMATCH" } else { "DELIVERY_GOAL_SOURCE_MISMATCH" }
            Add-DeliveryGoalFailure -Failures $failures -Code $code -Detail $goal.goal_id
        }
        foreach ($field in @("dependency_goal_ids", "requirement_ids", "interface_ids")) {
            if (-not (Test-DeliveryStringArrayEqual -Actual $goal.$field -Expected $expectedGoal.$field)) {
                Add-DeliveryGoalFailure -Failures $failures -Code "DELIVERY_GOAL_SOURCE_MISMATCH" -Detail "$($goal.goal_id):$field"
            }
        }
        if ($goal.input_digest -ne $expectedGoal.input_digest) {
            Add-DeliveryGoalFailure -Failures $failures -Code "DELIVERY_GOAL_INPUT_DIGEST_MISMATCH" -Detail $goal.goal_id
        }
    }
    foreach ($expectedGoalId in $expectedById.Keys) {
        if (@($goals | Where-Object goal_id -eq $expectedGoalId).Count -ne 1) {
            Add-DeliveryGoalFailure -Failures $failures -Code "DELIVERY_GOAL_SOURCE_MISMATCH" -Detail "missing=$expectedGoalId"
        }
    }

    Test-DeliveryGoalsDependencyDag -Goals $goals -Failures $failures

    foreach ($goal in @($goals | Where-Object status -eq "DELIVERABLE")) {
        $matchingReceipts = @($receiptDocument.deliverable_receipts | Where-Object goal_id -eq $goal.goal_id)
        if ($matchingReceipts.Count -ne 1) {
            Add-DeliveryGoalFailure -Failures $failures -Code "DELIVERABLE_RECEIPT_MISSING" -Detail $goal.goal_id
        }
        elseif ($matchingReceipts[0].input_digest -ne $goal.input_digest) {
            Add-DeliveryGoalFailure -Failures $failures -Code "DELIVERABLE_RECEIPT_INPUT_MISMATCH" -Detail $goal.goal_id
        }
    }
    foreach ($goal in @($unifiedGoals | Where-Object { $_.status -in @("PASSED", "FAILED") })) {
        if (@($receiptDocument.unified_deploy_receipts).Count -eq 0) {
            Add-DeliveryGoalFailure -Failures $failures -Code "UNIFIED_DEPLOY_RECEIPT_MISSING" -Detail $goal.goal_id
        }
    }

    $deliverableGoals = @($goals | Where-Object status -eq "DELIVERABLE")
    $allPiDeliverable = $piGoals.Count -eq 7 -and @($piGoals | Where-Object status -eq "DELIVERABLE").Count -eq 7
    if ($RequireDeliverable -and -not $allPiDeliverable) {
        Add-DeliveryGoalFailure -Failures $failures -Code "UNIFIED_DEPLOY_NOT_READY" -Detail "all PI goals must be DELIVERABLE"
    }
    $goalDigests = [ordered]@{}
    foreach ($goal in @($goals | Sort-Object goal_id)) { $goalDigests[$goal.goal_id] = $goal.input_digest }

    return [pscustomobject]@{
        Status = if ($failures.Count -eq 0) { "PASSED" } else { "FAILED" }
        Failures = @($failures)
        Metrics = [pscustomobject]@{
            PIGoals = $piGoals.Count
            SprintGoals = $sprintGoals.Count
            UnifiedDeployGoals = $unifiedGoals.Count
            DeliverableGoals = $deliverableGoals.Count
        }
        GoalDigests = $goalDigests
        UnifiedDeployReady = ($failures.Count -eq 0 -and $allPiDeliverable)
    }
}

Export-ModuleMember -Function New-DeliveryGoalBoard, Test-DeliveryGoals
