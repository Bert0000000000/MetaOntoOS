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

function New-DeliveryGoalsValidationResult {
    param([Parameter(Mandatory)] [System.Collections.Generic.List[object]] $Failures)

    return [pscustomobject]@{
        Status = if ($Failures.Count -eq 0) { "PASSED" } else { "FAILED" }
        Failures = @($Failures)
        Metrics = [pscustomobject]@{
            PIGoals = 0
            SprintGoals = 0
            UnifiedDeployGoals = 0
            DeliverableGoals = 0
        }
        GoalDigests = [ordered]@{}
        UnifiedDeployReady = $false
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

function Test-DeliveryGoalSprintBoard {
    param(
        [Parameter(Mandatory)] $Board,
        [Parameter(Mandatory)] [AllowEmptyCollection()] [System.Collections.Generic.List[object]] $Failures
    )

    if ($Board.PSObject.Properties.Name -notcontains "pis" -or $Board.PSObject.Properties.Name -notcontains "sprints") {
        Add-DeliveryGoalFailure -Failures $Failures -Code "DELIVERY_GOAL_SOURCE_SCHEMA_INVALID" -Detail "sprint-board must contain pis and sprints"
        return $false
    }
    $sprintsById = @{}
    foreach ($sprint in @($Board.sprints)) {
        foreach ($property in @("id", "pi", "document", "requirement_ids", "interface_ids")) {
            if ($sprint.PSObject.Properties.Name -notcontains $property) {
                Add-DeliveryGoalFailure -Failures $Failures -Code "DELIVERY_GOAL_SOURCE_SCHEMA_INVALID" -Detail "sprint:$property"
                return $false
            }
        }
        if ($sprintsById.ContainsKey($sprint.id)) {
            Add-DeliveryGoalFailure -Failures $Failures -Code "DELIVERY_GOAL_SOURCE_DUPLICATE" -Detail "sprint=$($sprint.id)"
            return $false
        }
        $sprintsById[$sprint.id] = $sprint
    }

    $memberships = @{}
    foreach ($pi in @($Board.pis)) {
        foreach ($property in @("id", "document", "sprint_ids")) {
            if ($pi.PSObject.Properties.Name -notcontains $property) {
                Add-DeliveryGoalFailure -Failures $Failures -Code "DELIVERY_GOAL_SOURCE_SCHEMA_INVALID" -Detail "pi:$property"
                return $false
            }
        }
        foreach ($sprintId in @($pi.sprint_ids)) {
            if (-not $sprintsById.ContainsKey($sprintId)) {
                Add-DeliveryGoalFailure -Failures $Failures -Code "DELIVERY_SPRINT_PI_MEMBERSHIP_MISMATCH" -Detail "$($pi.id):missing=$sprintId"
                continue
            }
            if (-not $memberships.ContainsKey($sprintId)) { $memberships[$sprintId] = @() }
            $memberships[$sprintId] = @($memberships[$sprintId]) + @($pi.id)
            if ($sprintsById[$sprintId].pi -ne $pi.id) {
                Add-DeliveryGoalFailure -Failures $Failures -Code "DELIVERY_SPRINT_PI_MEMBERSHIP_MISMATCH" -Detail "$sprintId:pi=$($sprintsById[$sprintId].pi):member=$($pi.id)"
            }
        }
    }

    foreach ($sprint in @($Board.sprints)) {
        $expectedPiId = if ([string]$sprint.id -match '^SPRINT-([0-6])\.[1-3]$') { "PI-$($Matches[1])" } else { $null }
        if ($null -eq $expectedPiId -or $sprint.pi -ne $expectedPiId) {
            Add-DeliveryGoalFailure -Failures $Failures -Code "DELIVERY_SPRINT_PI_IDENTIFIER_MISMATCH" -Detail "$($sprint.id):$($sprint.pi)"
        }
        $membership = [System.Collections.Generic.List[string]]::new()
        if ($memberships.ContainsKey($sprint.id)) {
            foreach ($memberPiId in @($memberships[$sprint.id])) { $membership.Add($memberPiId) }
        }
        if ($membership.Count -ne 1 -or ($membership.Count -eq 1 -and $membership[0] -ne $sprint.pi)) {
            Add-DeliveryGoalFailure -Failures $Failures -Code "DELIVERY_SPRINT_PI_MEMBERSHIP_MISMATCH" -Detail "$($sprint.id):members=$($membership -join ','):pi=$($sprint.pi)"
        }
    }
    return $failures.Count -eq 0
}

function Get-CanonicalDeliveryGoalBoard {
    param([Parameter(Mandatory)] [string] $ProjectRoot)

    $releaseRoot = Join-Path $ProjectRoot "acceptance/release/v1"
    $board = Read-DeliveryGoalsDocument -Path (Join-Path $releaseRoot "sprint-board.yaml")
    $goals = [System.Collections.Generic.List[object]]::new()

    $sourceFailures = [System.Collections.Generic.List[object]]::new()
    if (-not (Test-DeliveryGoalSprintBoard -Board $board -Failures $sourceFailures)) {
        throw $sourceFailures[0].Code
    }
    $sprintsById = @{}
    foreach ($sprint in @($board.sprints)) { $sprintsById[$sprint.id] = $sprint }

    foreach ($pi in @($board.pis | Sort-Object id)) {
        $piNumber = ([string]$pi.id).Replace("PI-", "")
        $sprints = @($pi.sprint_ids | ForEach-Object { $sprintsById[$_] })
        $sprintGoalIds = @($sprints | ForEach-Object { "GOAL-$($_.id)" })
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
        return New-DeliveryGoalsValidationResult -Failures $failures
    }

    $documents = @{}
    foreach ($documentName in @("goals", "receipts", "requirements", "interfaces", "sprints")) {
        try {
            $documents[$documentName] = Read-DeliveryGoalsDocument -Path $paths[$documentName]
        }
        catch {
            $code = switch ($documentName) {
                "goals" { "DELIVERY_GOAL_SCHEMA_INVALID" }
                "receipts" { "DELIVERY_RECEIPT_SCHEMA_INVALID" }
                default { "DELIVERY_GOAL_SOURCE_SCHEMA_INVALID" }
            }
            Add-DeliveryGoalFailure -Failures $failures -Code $code -Detail "${documentName}:$($_.Exception.Message)"
        }
    }
    if ($failures.Count -gt 0) {
        return New-DeliveryGoalsValidationResult -Failures $failures
    }

    foreach ($schemaCheck in @(
        [pscustomobject]@{ Document = "goals"; Schema = $paths.goalSchema; Code = "DELIVERY_GOAL_SCHEMA_INVALID" },
        [pscustomobject]@{ Document = "receipts"; Schema = $paths.receiptSchema; Code = "DELIVERY_RECEIPT_SCHEMA_INVALID" }
    )) {
        try {
            if (-not ((Get-Content -LiteralPath $paths[$schemaCheck.Document] -Raw) | Test-Json -SchemaFile $schemaCheck.Schema -ErrorAction Stop)) {
                Add-DeliveryGoalFailure -Failures $failures -Code $schemaCheck.Code -Detail $paths[$schemaCheck.Document]
            }
        }
        catch {
            Add-DeliveryGoalFailure -Failures $failures -Code $schemaCheck.Code -Detail $_.Exception.Message
        }
    }
    if ($failures.Count -gt 0) {
        return New-DeliveryGoalsValidationResult -Failures $failures
    }

    $goalDocument = $documents.goals
    $receiptDocument = $documents.receipts
    $requirementsDocument = $documents.requirements
    $interfaceDocument = $documents.interfaces
    $boardDocument = $documents.sprints
    foreach ($sourceCheck in @(
        [pscustomobject]@{ Document = $requirementsDocument; Collection = "requirements"; Detail = "requirements" },
        [pscustomobject]@{ Document = $interfaceDocument; Collection = "interfaces"; Detail = "interface-registry" }
    )) {
        if ($sourceCheck.Document.PSObject.Properties.Name -notcontains $sourceCheck.Collection) {
            Add-DeliveryGoalFailure -Failures $failures -Code "DELIVERY_GOAL_SOURCE_SCHEMA_INVALID" -Detail "$($sourceCheck.Detail):$($sourceCheck.Collection)"
        }
    }
    if (-not (Test-DeliveryGoalSprintBoard -Board $boardDocument -Failures $failures)) {
        return New-DeliveryGoalsValidationResult -Failures $failures
    }
    foreach ($sourceRecordCheck in @(
        [pscustomobject]@{ Records = @($requirementsDocument.requirements); Detail = "requirements" },
        [pscustomobject]@{ Records = @($interfaceDocument.interfaces); Detail = "interfaces" }
    )) {
        foreach ($sourceRecord in $sourceRecordCheck.Records) {
            if ($sourceRecord.PSObject.Properties.Name -notcontains "id" -or [string]::IsNullOrWhiteSpace([string]$sourceRecord.id)) {
                Add-DeliveryGoalFailure -Failures $failures -Code "DELIVERY_GOAL_SOURCE_SCHEMA_INVALID" -Detail "$($sourceRecordCheck.Detail):record id missing"
                break
            }
        }
    }
    if ($failures.Count -gt 0) {
        return New-DeliveryGoalsValidationResult -Failures $failures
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
    $deliverableReceiptsById = @{}
    foreach ($receipt in @($receiptDocument.deliverable_receipts)) {
        if ($deliverableReceiptsById.ContainsKey($receipt.receipt_id)) {
            Add-DeliveryGoalFailure -Failures $failures -Code "DELIVERABLE_RECEIPT_DUPLICATE" -Detail $receipt.receipt_id
            continue
        }
        $deliverableReceiptsById[$receipt.receipt_id] = $receipt
    }
    foreach ($goal in @($goals | Where-Object status -eq "INVALIDATED")) {
        $matchingInvalidations = @($receiptDocument.invalidation_receipts | Where-Object goal_id -eq $goal.goal_id)
        if ($matchingInvalidations.Count -ne 1) {
            Add-DeliveryGoalFailure -Failures $failures -Code "INVALIDATION_RECEIPT_MISSING" -Detail $goal.goal_id
        }
    }
    foreach ($invalidationReceipt in @($receiptDocument.invalidation_receipts)) {
        if (-not $deliverableReceiptsById.ContainsKey($invalidationReceipt.prior_receipt_id)) {
            Add-DeliveryGoalFailure -Failures $failures -Code "INVALIDATION_RECEIPT_PRIOR_MISSING" -Detail $invalidationReceipt.receipt_id
            continue
        }
        $priorReceipt = $deliverableReceiptsById[$invalidationReceipt.prior_receipt_id]
        if ($priorReceipt.goal_id -ne $invalidationReceipt.goal_id -or $priorReceipt.input_digest -ne $invalidationReceipt.prior_input_digest) {
            Add-DeliveryGoalFailure -Failures $failures -Code "INVALIDATION_RECEIPT_PRIOR_MISMATCH" -Detail $invalidationReceipt.receipt_id
        }
    }
    $candidatesById = @{}
    foreach ($candidate in @($receiptDocument.unified_deploy_candidates)) {
        if ($candidatesById.ContainsKey($candidate.candidate_id)) {
            Add-DeliveryGoalFailure -Failures $failures -Code "UNIFIED_DEPLOY_CANDIDATE_DUPLICATE" -Detail $candidate.candidate_id
            continue
        }
        $candidatesById[$candidate.candidate_id] = $candidate
    }
    foreach ($receipt in @($receiptDocument.unified_deploy_receipts)) {
        if (-not $candidatesById.ContainsKey($receipt.candidate_id)) {
            Add-DeliveryGoalFailure -Failures $failures -Code "UNIFIED_DEPLOY_RECEIPT_CANDIDATE_INVALID" -Detail $receipt.candidate_id
        }
    }
    foreach ($goal in @($unifiedGoals | Where-Object { $_.status -in @("PASSED", "FAILED") })) {
        $terminalReceipts = @($receiptDocument.unified_deploy_receipts | Where-Object { $candidatesById.ContainsKey($_.candidate_id) })
        if ($terminalReceipts.Count -eq 0) {
            Add-DeliveryGoalFailure -Failures $failures -Code "UNIFIED_DEPLOY_RECEIPT_MISSING" -Detail $goal.goal_id
            continue
        }
        if ($terminalReceipts.Count -ne 1) {
            Add-DeliveryGoalFailure -Failures $failures -Code "UNIFIED_DEPLOY_RECEIPT_UNRELATED" -Detail "expected one terminal receipt actual=$($terminalReceipts.Count)"
        }
        foreach ($receipt in $terminalReceipts) {
            if ($receipt.decision -ne $goal.status) {
                Add-DeliveryGoalFailure -Failures $failures -Code "UNIFIED_DEPLOY_RECEIPT_DECISION_MISMATCH" -Detail "status=$($goal.status):receipt=$($receipt.decision)"
            }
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

function New-DeliveryGoalStateResult {
    param(
        [Parameter(Mandatory)] [bool] $Succeeded,
        [Parameter(Mandatory)] [string] $Code,
        [Parameter(Mandatory)] [string] $Detail,
        $Receipt = $null,
        [bool] $Idempotent = $false
    )

    return [pscustomobject]@{
        Succeeded = $Succeeded
        Code = $Code
        Detail = $Detail
        Receipt = $Receipt
        Idempotent = $Idempotent
    }
}

function Get-DeliveryGoalTransitionPayloadDigest {
    param(
        [Parameter(Mandatory)] [string] $GoalId,
        [Parameter(Mandatory)] [string] $ExpectedStatus,
        [Parameter(Mandatory)] [string] $NewStatus,
        [Parameter(Mandatory)] [string] $Actor,
        [Parameter(Mandatory)] [AllowEmptyCollection()] [string[]] $EvidenceRefs,
        $ChangeReason
    )

    return Get-DeliveryGoalDigest -CanonicalInput ([ordered]@{
        goal_id = $GoalId
        expected_status = $ExpectedStatus
        new_status = $NewStatus
        actor = $Actor
        evidence_refs = @($EvidenceRefs | Sort-Object -Unique)
        change_reason = if ($null -eq $ChangeReason) { $null } else { [string]$ChangeReason }
    })
}

function Test-DeliveryGoalEvidenceReference {
    param(
        [Parameter(Mandatory)] [string] $ProjectRoot,
        [Parameter(Mandatory)] [string] $EvidenceRef
    )

    if ($EvidenceRef -match '^sha256:[0-9a-f]{64}$') { return $true }
    if ([System.IO.Path]::IsPathRooted($EvidenceRef) -or $EvidenceRef -match '(^|[\\/])\.\.([\\/]|$)') { return $false }
    try {
        $ignoredOutput = & git -C $ProjectRoot ls-files --error-unmatch -- $EvidenceRef 2>$null
        $evidenceExitCode = $LASTEXITCODE
        return $evidenceExitCode -eq 0
    }
    catch {
        return $false
    }
}

function Write-DeliveryGoalDocumentAtomically {
    param(
        [Parameter(Mandatory)] [string] $Path,
        [Parameter(Mandatory)] $Document
    )

    $temporaryPath = "$Path.$([guid]::NewGuid().ToString('N')).tmp"
    try {
        $Document | ConvertTo-Json -Depth 30 | Set-Content -LiteralPath $temporaryPath -Encoding utf8 -NoNewline
        Move-Item -LiteralPath $temporaryPath -Destination $Path -Force
    }
    finally {
        if (Test-Path -LiteralPath $temporaryPath -PathType Leaf) {
            Remove-Item -LiteralPath $temporaryPath -Force
        }
    }
}

function Set-DeliveryGoalState {
    param(
        [Parameter(Mandatory)] [string] $ProjectRoot,
        [Parameter(Mandatory)] [string] $GoalId,
        [Parameter(Mandatory)] [string] $ExpectedStatus,
        [Parameter(Mandatory)] [string] $NewStatus,
        [Parameter(Mandatory)] [string] $Actor,
        [Parameter(Mandatory)] [string] $IdempotencyKey,
        [AllowEmptyCollection()] [string[]] $EvidenceRefs = @(),
        [string] $ChangeReason
    )

    if (-not (Test-Path -LiteralPath $ProjectRoot -PathType Container)) {
        return New-DeliveryGoalStateResult -Succeeded $false -Code "DELIVERY_GOAL_PROJECT_ROOT_INVALID" -Detail $ProjectRoot
    }
    $root = (Resolve-Path -LiteralPath $ProjectRoot).Path
    if ($Actor -notmatch '^program-governance:.+') {
        return New-DeliveryGoalStateResult -Succeeded $false -Code "DELIVERY_GOAL_ACTOR_INVALID" -Detail "actor must be a program-governance subject"
    }
    $parsedIdempotencyKey = [guid]::Empty
    if (-not [guid]::TryParse($IdempotencyKey, [ref]$parsedIdempotencyKey)) {
        return New-DeliveryGoalStateResult -Succeeded $false -Code "DELIVERY_GOAL_IDEMPOTENCY_KEY_INVALID" -Detail "idempotency key must be a GUID"
    }
    $normalizedEvidenceRefs = @($EvidenceRefs | ForEach-Object { [string]$_ } | Sort-Object -Unique)
    foreach ($evidenceRef in $normalizedEvidenceRefs) {
        if ([string]::IsNullOrWhiteSpace($evidenceRef) -or -not (Test-DeliveryGoalEvidenceReference -ProjectRoot $root -EvidenceRef $evidenceRef)) {
            return New-DeliveryGoalStateResult -Succeeded $false -Code "DELIVERY_GOAL_EVIDENCE_INVALID" -Detail "evidence reference is not a committed path or immutable digest: $evidenceRef"
        }
    }
    if ($NewStatus -in @("DELIVERABLE", "INVALIDATED") -and $normalizedEvidenceRefs.Count -eq 0) {
        return New-DeliveryGoalStateResult -Succeeded $false -Code "DELIVERY_GOAL_EVIDENCE_MISSING" -Detail "$NewStatus requires immutable evidence references"
    }
    if ($NewStatus -eq "INVALIDATED" -and [string]::IsNullOrWhiteSpace($ChangeReason)) {
        return New-DeliveryGoalStateResult -Succeeded $false -Code "DELIVERY_GOAL_INVALIDATION_REASON_MISSING" -Detail "INVALIDATED requires a change reason"
    }

    $releaseRoot = Join-Path $root "acceptance/release/v1"
    $goalPath = Join-Path $releaseRoot "delivery-goals.yaml"
    $receiptPath = Join-Path $releaseRoot "delivery-receipts.yaml"
    $validation = Test-DeliveryGoals -ProjectRoot $root -RequireDeliverable:$false
    if ($validation.Status -ne "PASSED") {
        return New-DeliveryGoalStateResult -Succeeded $false -Code "DELIVERY_GOAL_VALIDATION_FAILED" -Detail ((@($validation.Failures | ForEach-Object Code) -join ","))
    }
    try {
        $goalDocument = Read-DeliveryGoalsDocument -Path $goalPath
        $receiptDocument = Read-DeliveryGoalsDocument -Path $receiptPath
    }
    catch {
        return New-DeliveryGoalStateResult -Succeeded $false -Code "DELIVERY_GOAL_DOCUMENT_INVALID" -Detail $_.Exception.Message
    }
    $goal = @($goalDocument.goals | Where-Object goal_id -eq $GoalId)
    if ($goal.Count -ne 1) {
        return New-DeliveryGoalStateResult -Succeeded $false -Code "DELIVERY_GOAL_NOT_FOUND" -Detail $GoalId
    }
    $goal = $goal[0]
    if ($goal.goal_id -eq "GOAL-UNIFIED-DEPLOY") {
        return New-DeliveryGoalStateResult -Succeeded $false -Code "DELIVERY_GOAL_UNIFIED_DEPLOY_FORBIDDEN" -Detail "GOAL-UNIFIED-DEPLOY has a dedicated deployment command"
    }

    $payloadDigest = Get-DeliveryGoalTransitionPayloadDigest -GoalId $GoalId -ExpectedStatus $ExpectedStatus -NewStatus $NewStatus -Actor $Actor -EvidenceRefs $normalizedEvidenceRefs -ChangeReason $ChangeReason
    $existingReceipts = @($receiptDocument.deliverable_receipts) + @($receiptDocument.invalidation_receipts)
    $matchingIdempotency = @($existingReceipts | Where-Object idempotency_key -eq $parsedIdempotencyKey.ToString())
    if ($matchingIdempotency.Count -gt 0) {
        if ($matchingIdempotency.Count -eq 1 -and $matchingIdempotency[0].transition_payload_digest -eq $payloadDigest) {
            return New-DeliveryGoalStateResult -Succeeded $true -Code "DELIVERY_GOAL_STATE_IDEMPOTENT" -Detail $GoalId -Receipt $matchingIdempotency[0] -Idempotent $true
        }
        return New-DeliveryGoalStateResult -Succeeded $false -Code "DELIVERY_GOAL_IDEMPOTENCY_CONFLICT" -Detail $parsedIdempotencyKey.ToString()
    }
    if ($goal.status -ne $ExpectedStatus) {
        return New-DeliveryGoalStateResult -Succeeded $false -Code "DELIVERY_GOAL_EXPECTED_STATUS_MISMATCH" -Detail "expected=$ExpectedStatus actual=$($goal.status)"
    }
    $allowedTransitions = @{
        PLANNED = @("READY")
        READY = @("ACTIVE")
        ACTIVE = @("BLOCKED", "DELIVERABLE")
        BLOCKED = @("READY", "ACTIVE")
        DELIVERABLE = @("INVALIDATED")
        INVALIDATED = @("READY", "ACTIVE", "DELIVERABLE")
    }
    if (-not $allowedTransitions.ContainsKey($ExpectedStatus) -or $NewStatus -notin $allowedTransitions[$ExpectedStatus]) {
        return New-DeliveryGoalStateResult -Succeeded $false -Code "DELIVERY_GOAL_TRANSITION_INVALID" -Detail "$ExpectedStatus->$NewStatus"
    }
    if ($goal.kind -eq "PI" -and $NewStatus -eq "DELIVERABLE") {
        $children = @($goalDocument.goals | Where-Object parent_goal_id -eq $goal.goal_id)
        if ($children.Count -ne 3 -or @($children | Where-Object status -ne "DELIVERABLE").Count -ne 0) {
            return New-DeliveryGoalStateResult -Succeeded $false -Code "DELIVERY_PI_CHILDREN_NOT_DELIVERABLE" -Detail $goal.goal_id
        }
    }
    $canonicalGoal = @((Get-CanonicalDeliveryGoalBoard -ProjectRoot $root).goals | Where-Object goal_id -eq $goal.goal_id)
    if ($canonicalGoal.Count -ne 1 -or $canonicalGoal[0].input_digest -ne $goal.input_digest) {
        return New-DeliveryGoalStateResult -Succeeded $false -Code "DELIVERY_GOAL_INPUT_DIGEST_MISMATCH" -Detail $goal.goal_id
    }
    $candidateCommitLines = & git -C $root rev-parse HEAD 2>$null
    $candidateCommitExitCode = $LASTEXITCODE
    $candidateCommit = @($candidateCommitLines | Select-Object -First 1)[0]
    if ($candidateCommitExitCode -ne 0 -or $candidateCommit -notmatch '^[0-9a-f]{40}$') {
        return New-DeliveryGoalStateResult -Succeeded $false -Code "DELIVERY_GOAL_CANDIDATE_COMMIT_INVALID" -Detail $root
    }

    $receipt = $null
    if ($NewStatus -eq "DELIVERABLE") {
        $receipt = [ordered]@{
            receipt_id = "DELIVERABLE-RECEIPT-$($parsedIdempotencyKey.ToString('N').ToUpperInvariant())"
            goal_id = $goal.goal_id
            candidate_commit = [string]$candidateCommit
            input_digest = $goal.input_digest
            actor = $Actor
            idempotency_key = $parsedIdempotencyKey.ToString()
            transition_payload_digest = $payloadDigest
            evidence_refs = $normalizedEvidenceRefs
            test_evidence = $normalizedEvidenceRefs
            recovery_evidence = $normalizedEvidenceRefs
            rollback_evidence = $normalizedEvidenceRefs
            decision = "DELIVERABLE"
            issued_at = [DateTime]::UtcNow.ToString("o")
        }
        $receiptDocument.deliverable_receipts = @($receiptDocument.deliverable_receipts) + @($receipt)
    }
    elseif ($NewStatus -eq "INVALIDATED") {
        $priorReceipts = @($receiptDocument.deliverable_receipts | Where-Object goal_id -eq $goal.goal_id)
        if ($priorReceipts.Count -ne 1) {
            return New-DeliveryGoalStateResult -Succeeded $false -Code "DELIVERY_GOAL_PRIOR_RECEIPT_MISSING" -Detail $goal.goal_id
        }
        $receipt = [ordered]@{
            receipt_id = "INVALIDATION-RECEIPT-$($parsedIdempotencyKey.ToString('N').ToUpperInvariant())"
            goal_id = $goal.goal_id
            prior_receipt_id = $priorReceipts[0].receipt_id
            prior_input_digest = $priorReceipts[0].input_digest
            actor = $Actor
            idempotency_key = $parsedIdempotencyKey.ToString()
            transition_payload_digest = $payloadDigest
            evidence_refs = $normalizedEvidenceRefs
            change_reason = $ChangeReason
            decision = "INVALIDATED"
            issued_at = [DateTime]::UtcNow.ToString("o")
        }
        $receiptDocument.invalidation_receipts = @($receiptDocument.invalidation_receipts) + @($receipt)
    }

    $goal.status = $NewStatus
    $goal.evidence_refs = $normalizedEvidenceRefs
    $goal.updated_at = [DateTime]::UtcNow.ToString("o")
    try {
        if ($null -ne $receipt) {
            Write-DeliveryGoalDocumentAtomically -Path $receiptPath -Document $receiptDocument
        }
        Write-DeliveryGoalDocumentAtomically -Path $goalPath -Document $goalDocument
    }
    catch {
        return New-DeliveryGoalStateResult -Succeeded $false -Code "DELIVERY_GOAL_STATE_WRITE_FAILED" -Detail $_.Exception.Message
    }
    return New-DeliveryGoalStateResult -Succeeded $true -Code "DELIVERY_GOAL_STATE_UPDATED" -Detail "$GoalId=$NewStatus" -Receipt $receipt
}

Export-ModuleMember -Function New-DeliveryGoalBoard, Test-DeliveryGoals, Set-DeliveryGoalState
