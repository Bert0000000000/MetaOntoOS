Set-StrictMode -Version Latest

function Read-DeliveryGoalsDocument {
    param([Parameter(Mandatory)] [string] $Path)

    return Get-Content -LiteralPath $Path -Raw | ConvertFrom-Json -DateKind String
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

function Test-DeliveryGoalEvidenceBindingsEqual {
    param(
        [Parameter(Mandatory)] [AllowEmptyCollection()] $Actual,
        [Parameter(Mandatory)] [AllowEmptyCollection()] $Expected
    )

    try {
        $actualValues = @($Actual | ForEach-Object {
            $isDictionary = $_ -is [System.Collections.IDictionary]
            if ($null -eq $_ -or ($isDictionary -and (-not $_.Contains("reference") -or -not $_.Contains("binding_type") -or -not $_.Contains("digest"))) -or ((-not $isDictionary) -and ($_.PSObject.Properties.Name -notcontains "reference" -or $_.PSObject.Properties.Name -notcontains "binding_type" -or $_.PSObject.Properties.Name -notcontains "digest"))) { throw "binding shape" }
            $reference = if ($isDictionary) { $_["reference"] } else { $_.reference }
            $bindingType = if ($isDictionary) { $_["binding_type"] } else { $_.binding_type }
            $digest = if ($isDictionary) { $_["digest"] } else { $_.digest }
            "{0}`u{001f}{1}`u{001f}{2}" -f [string]$reference, [string]$bindingType, [string]$digest
        } | Sort-Object)
        $expectedValues = @($Expected | ForEach-Object {
            $isDictionary = $_ -is [System.Collections.IDictionary]
            if ($null -eq $_ -or ($isDictionary -and (-not $_.Contains("reference") -or -not $_.Contains("binding_type") -or -not $_.Contains("digest"))) -or ((-not $isDictionary) -and ($_.PSObject.Properties.Name -notcontains "reference" -or $_.PSObject.Properties.Name -notcontains "binding_type" -or $_.PSObject.Properties.Name -notcontains "digest"))) { throw "binding shape" }
            $reference = if ($isDictionary) { $_["reference"] } else { $_.reference }
            $bindingType = if ($isDictionary) { $_["binding_type"] } else { $_.binding_type }
            $digest = if ($isDictionary) { $_["digest"] } else { $_.digest }
            "{0}`u{001f}{1}`u{001f}{2}" -f [string]$reference, [string]$bindingType, [string]$digest
        } | Sort-Object)
        if ($actualValues.Count -ne $expectedValues.Count) { return $false }
        for ($index = 0; $index -lt $actualValues.Count; $index++) {
            if ($actualValues[$index] -cne $expectedValues[$index]) { return $false }
        }
        return $true
    }
    catch {
        return $false
    }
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

function Test-DeliveryGoalDocumentContracts {
    param(
        [Parameter(Mandatory)] [string] $ProjectRoot,
        [Parameter(Mandatory)] $Board,
        [Parameter(Mandatory)] [AllowEmptyCollection()] [System.Collections.Generic.List[object]] $Failures
    )

    $deliverySemantics = "DELIVERABLE is pre-deployment readiness only; it is not Feature Done, PI Exit, deployment, Docker execution, or GA."
    foreach ($pi in @($Board.pis)) {
        $expectedGoalId = "GOAL-$($pi.id)"
        $childGoalIds = @($pi.sprint_ids | ForEach-Object { "GOAL-$($_)" }) -join ", "
        $expectedLines = @(
            "- Goal ID: $expectedGoalId",
            "- Child Sprint goals: $childGoalIds",
            "- Docker execution: deferred to GOAL-UNIFIED-DEPLOY."
        )
        Test-DeliveryGoalDocumentContract -ProjectRoot $ProjectRoot -DocumentPath $pi.document -ExpectedGoalId $expectedGoalId -ExpectedLines $expectedLines -DeliverySemantics $deliverySemantics -RequirePiAggregation -Failures $Failures
    }
    foreach ($sprint in @($Board.sprints)) {
        $expectedGoalId = "GOAL-$($sprint.id)"
        $expectedLines = @(
            "- Goal ID: $expectedGoalId",
            "- Source authority: Requirement Traceability Matrix (acceptance/release/v1/requirements.yaml) and Interface Registry (acceptance/release/v1/interface-registry.yaml); sprint assignment is in acceptance/release/v1/sprint-board.yaml.",
            "- Evidence required: current implementation, contract/integration/E2E, security, audit, observability, recovery, rollback, and Gate evidence bound by immutable Digest references.",
            "- Invalidation triggers: source Requirement or Interface changes, evidence expiry or revocation, candidate/Digest drift, failed recovery or rollback, or a Gate failure."
        )
        Test-DeliveryGoalDocumentContract -ProjectRoot $ProjectRoot -DocumentPath $sprint.document -ExpectedGoalId $expectedGoalId -ExpectedLines $expectedLines -DeliverySemantics $deliverySemantics -Failures $Failures
    }

    foreach ($relativePath in @(
        "docs/superpowers/specs/2026-09-01-metaplatform-agile-delivery-operating-model.md",
        "docs/superpowers/plans/2026-09-01-metaplatform-agile-program-delivery.md"
    )) {
        $path = Join-Path $ProjectRoot $relativePath
        try {
            $content = Get-Content -LiteralPath $path -Raw -ErrorAction Stop
            foreach ($line in @(
                "- Goal Board authority: acceptance/release/v1/delivery-goals.yaml",
                "- $deliverySemantics",
                "- Docker execution is deferred to GOAL-UNIFIED-DEPLOY after all PI goals are DELIVERABLE."
            )) {
                if ($content -notmatch [regex]::Escape($line)) {
                    Add-DeliveryGoalFailure -Failures $Failures -Code "DELIVERY_GOAL_GOVERNANCE_REFERENCE_MISSING" -Detail "${relativePath}:$line"
                    break
                }
            }
        }
        catch {
            Add-DeliveryGoalFailure -Failures $Failures -Code "DELIVERY_GOAL_GOVERNANCE_REFERENCE_MISSING" -Detail "${relativePath}:$($_.Exception.Message)"
        }
    }
}

function Test-DeliveryGoalDocumentContract {
    param(
        [Parameter(Mandatory)] [string] $ProjectRoot,
        [Parameter(Mandatory)] [string] $DocumentPath,
        [Parameter(Mandatory)] [string] $ExpectedGoalId,
        [Parameter(Mandatory)] [AllowEmptyCollection()] [string[]] $ExpectedLines,
        [Parameter(Mandatory)] [string] $DeliverySemantics,
        [switch] $RequirePiAggregation,
        [Parameter(Mandatory)] [AllowEmptyCollection()] [System.Collections.Generic.List[object]] $Failures
    )

    $path = Join-Path $ProjectRoot $DocumentPath
    try {
        $content = Get-Content -LiteralPath $path -Raw -ErrorAction Stop
    }
    catch {
        Add-DeliveryGoalFailure -Failures $Failures -Code "DELIVERY_GOAL_DOCUMENT_REFERENCE_MISSING" -Detail "${DocumentPath}:$($_.Exception.Message)"
        return
    }

    $sections = [regex]::Matches($content, '(?ms)^## Delivery goal\s*$(.*?)(?=^## |\z)')
    if ($sections.Count -ne 1) {
        Add-DeliveryGoalFailure -Failures $Failures -Code "DELIVERY_GOAL_DOCUMENT_REFERENCE_MISSING" -Detail "${DocumentPath}:delivery goal section"
        return
    }
    $section = $sections[0].Value
    $goalReferenceMatches = [regex]::Matches($section, '(?m)^- Goal ID: (GOAL-[A-Za-z0-9.-]+)\s*$')
    $goalReferenceIds = @($goalReferenceMatches | ForEach-Object { $_.Groups[1].Value })
    if ($goalReferenceIds.Count -eq 0) {
        Add-DeliveryGoalFailure -Failures $Failures -Code "DELIVERY_GOAL_DOCUMENT_REFERENCE_MISSING" -Detail "${DocumentPath}:$ExpectedGoalId"
    } elseif ($goalReferenceIds.Count -ne 1 -or $goalReferenceIds[0] -cne $ExpectedGoalId) {
        Add-DeliveryGoalFailure -Failures $Failures -Code "DELIVERY_GOAL_DOCUMENT_REFERENCE_MISMATCH" -Detail "${DocumentPath}:expected=$ExpectedGoalId:actual=$($goalReferenceIds -join ',')"
    }
    foreach ($line in $ExpectedLines) {
        if ($section -notmatch [regex]::Escape($line)) {
            Add-DeliveryGoalFailure -Failures $Failures -Code "DELIVERY_GOAL_DOCUMENT_REFERENCE_MISSING" -Detail "${DocumentPath}:$line"
            break
        }
    }
    if ($section -notmatch [regex]::Escape($DeliverySemantics)) {
        Add-DeliveryGoalFailure -Failures $Failures -Code "DELIVERY_GOAL_DOCUMENT_SEMANTICS_INVALID" -Detail "${DocumentPath}:DELIVERABLE"
    }
    if ($RequirePiAggregation -and $section -notmatch [regex]::Escape("all three child Sprint goals are DELIVERABLE")) {
        Add-DeliveryGoalFailure -Failures $Failures -Code "DELIVERY_GOAL_DOCUMENT_SEMANTICS_INVALID" -Detail "${DocumentPath}:PI aggregation"
    }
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
        evidenceManifests = Join-Path $releaseRoot "sprint-evidence-manifests.yaml"
        evidenceManifestSchema = Join-Path $releaseRoot "sprint-evidence-manifest.schema.json"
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
    foreach ($documentName in @("goals", "receipts", "evidenceManifests", "requirements", "interfaces", "sprints")) {
        try {
            $documents[$documentName] = Read-DeliveryGoalsDocument -Path $paths[$documentName]
        }
        catch {
            $code = switch ($documentName) {
                "goals" { "DELIVERY_GOAL_SCHEMA_INVALID" }
                "receipts" { "DELIVERY_RECEIPT_SCHEMA_INVALID" }
                "evidenceManifests" { "SPRINT_EVIDENCE_MANIFEST_SCHEMA_INVALID" }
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
        [pscustomobject]@{ Document = "receipts"; Schema = $paths.receiptSchema; Code = "DELIVERY_RECEIPT_SCHEMA_INVALID" },
        [pscustomobject]@{ Document = "evidenceManifests"; Schema = $paths.evidenceManifestSchema; Code = "SPRINT_EVIDENCE_MANIFEST_SCHEMA_INVALID" }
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
    $evidenceManifestDocument = $documents.evidenceManifests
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
    Test-DeliveryGoalDocumentContracts -ProjectRoot $root -Board $boardDocument -Failures $failures
    if ($failures.Count -gt 0) {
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

    $candidateBindingValidationCache = @{}
    $transitionReceiptsById = @{}
    $transitionReceiptsByGoal = @{}
    $idempotencyKeys = @{}
    foreach ($transitionReceipt in @($receiptDocument.state_transition_receipts)) {
        if ($transitionReceiptsById.ContainsKey($transitionReceipt.receipt_id)) {
            Add-DeliveryGoalFailure -Failures $failures -Code "DELIVERY_GOAL_TRANSITION_RECEIPT_DUPLICATE" -Detail $transitionReceipt.receipt_id
            continue
        }
        $transitionReceiptsById[$transitionReceipt.receipt_id] = $transitionReceipt
        if ($idempotencyKeys.ContainsKey($transitionReceipt.idempotency_key)) {
            Add-DeliveryGoalFailure -Failures $failures -Code "DELIVERY_GOAL_IDEMPOTENCY_DUPLICATE" -Detail $transitionReceipt.idempotency_key
        }
        else { $idempotencyKeys[$transitionReceipt.idempotency_key] = $transitionReceipt.receipt_id }
        if (-not $transitionReceiptsByGoal.ContainsKey($transitionReceipt.goal_id)) { $transitionReceiptsByGoal[$transitionReceipt.goal_id] = @() }
        $transitionReceiptsByGoal[$transitionReceipt.goal_id] = @($transitionReceiptsByGoal[$transitionReceipt.goal_id]) + @($transitionReceipt)

        $expectedPayloadDigest = Get-DeliveryGoalTransitionPayloadDigest -GoalId $transitionReceipt.goal_id -ExpectedStatus $transitionReceipt.expected_status -NewStatus $transitionReceipt.new_status -Actor $transitionReceipt.actor -EvidenceRefs @($transitionReceipt.evidence_refs) -ChangeReason $transitionReceipt.change_reason
        if ($transitionReceipt.transition_payload_digest -cne $expectedPayloadDigest) {
            Add-DeliveryGoalFailure -Failures $failures -Code "DELIVERY_GOAL_TRANSITION_PAYLOAD_MISMATCH" -Detail $transitionReceipt.receipt_id
        }
        if ($transitionReceipt.receipt_digest -cne (Get-DeliveryGoalReceiptDigest -Receipt $transitionReceipt)) {
            Add-DeliveryGoalFailure -Failures $failures -Code "DELIVERY_GOAL_TRANSITION_RECEIPT_DIGEST_MISMATCH" -Detail $transitionReceipt.receipt_id
        }
        if (-not (Test-DeliveryGoalCandidateBindingsCached -ProjectRoot $root -Receipt $transitionReceipt -Cache $candidateBindingValidationCache)) {
            Add-DeliveryGoalFailure -Failures $failures -Code "DELIVERY_GOAL_TRANSITION_CANDIDATE_INVALID" -Detail $transitionReceipt.receipt_id
        }
        $bindingReferences = [System.Collections.Generic.List[string]]::new()
        foreach ($binding in @($transitionReceipt.evidence_bindings)) { $bindingReferences.Add([string]$binding.reference) }
        if (-not (Test-DeliveryStringArrayEqual -Actual @($transitionReceipt.evidence_refs | Sort-Object -Unique) -Expected @($bindingReferences | Sort-Object -Unique))) {
            Add-DeliveryGoalFailure -Failures $failures -Code "DELIVERY_GOAL_TRANSITION_EVIDENCE_MISMATCH" -Detail $transitionReceipt.receipt_id
        }
    }
    foreach ($goal in @($goals | Where-Object kind -ne "UNIFIED_DEPLOY")) {
        [object[]]$history = @()
        if ($transitionReceiptsByGoal.ContainsKey($goal.goal_id)) { $history = @($transitionReceiptsByGoal[$goal.goal_id]) }
        $previousDigest = $null
        $expectedHistoryStatus = "PLANNED"
        foreach ($transitionReceipt in $history) {
            if ($transitionReceipt.expected_status -cne $expectedHistoryStatus -or $transitionReceipt.previous_transition_receipt_digest -cne $previousDigest) {
                Add-DeliveryGoalFailure -Failures $failures -Code "DELIVERY_GOAL_TRANSITION_CHAIN_INVALID" -Detail $transitionReceipt.receipt_id
            }
            $expectedHistoryStatus = $transitionReceipt.new_status
            $previousDigest = $transitionReceipt.receipt_digest
        }
        if ($history.Count -gt 0 -and $history[-1].input_digest -cne $goal.input_digest) {
            Add-DeliveryGoalFailure -Failures $failures -Code "DELIVERY_GOAL_TRANSITION_INPUT_MISMATCH" -Detail $goal.goal_id
        }
        if ($goal.status -cne $expectedHistoryStatus) {
            Add-DeliveryGoalFailure -Failures $failures -Code "DELIVERY_GOAL_TRANSITION_STATE_MISMATCH" -Detail "$($goal.goal_id):history=$expectedHistoryStatus:board=$($goal.status)"
        }
    }
    $evidenceManifestsById = @{}
    foreach ($manifest in @($evidenceManifestDocument.manifests)) {
        if ($evidenceManifestsById.ContainsKey($manifest.manifest_id)) {
            Add-DeliveryGoalFailure -Failures $failures -Code "SPRINT_EVIDENCE_MANIFEST_DUPLICATE" -Detail $manifest.manifest_id
            continue
        }
        $evidenceManifestsById[$manifest.manifest_id] = $manifest
    }

    $deliverableReceiptsById = @{}
    foreach ($receipt in @($receiptDocument.deliverable_receipts)) {
        if ($deliverableReceiptsById.ContainsKey($receipt.receipt_id)) {
            Add-DeliveryGoalFailure -Failures $failures -Code "DELIVERABLE_RECEIPT_DUPLICATE" -Detail $receipt.receipt_id
            continue
        }
        $deliverableReceiptsById[$receipt.receipt_id] = $receipt
        if (-not $transitionReceiptsById.ContainsKey($receipt.transition_receipt_id)) {
            Add-DeliveryGoalFailure -Failures $failures -Code "DELIVERABLE_RECEIPT_TRANSITION_MISSING" -Detail $receipt.receipt_id
        }
        else {
            $transitionReceipt = $transitionReceiptsById[$receipt.transition_receipt_id]
            if ($transitionReceipt.goal_id -cne $receipt.goal_id -or $transitionReceipt.new_status -cne "DELIVERABLE" -or $transitionReceipt.receipt_digest -cne $receipt.transition_receipt_digest) {
                Add-DeliveryGoalFailure -Failures $failures -Code "DELIVERABLE_RECEIPT_TRANSITION_MISMATCH" -Detail $receipt.receipt_id
            }
        }
        $candidateDigest = Get-DeliveryGoalCandidateDigest -CandidateCommit $receipt.candidate_commit -CandidateTree $receipt.candidate_tree -InputDigest $receipt.input_digest -SourceBindings @($receipt.source_bindings) -EvidenceBindings @($receipt.evidence_bindings)
        if ($receipt.candidate_digest -cne $candidateDigest) {
            Add-DeliveryGoalFailure -Failures $failures -Code "DELIVERABLE_RECEIPT_CANDIDATE_DIGEST_MISMATCH" -Detail "$($receipt.receipt_id):expected=${candidateDigest}:actual=$($receipt.candidate_digest)"
        }
        if ($receipt.receipt_digest -cne (Get-DeliveryGoalReceiptDigest -Receipt $receipt)) {
            Add-DeliveryGoalFailure -Failures $failures -Code "DELIVERABLE_RECEIPT_DIGEST_MISMATCH" -Detail $receipt.receipt_id
        }
        if (-not (Test-DeliveryGoalCandidateBindingsCached -ProjectRoot $root -Receipt $receipt -Cache $candidateBindingValidationCache)) {
            Add-DeliveryGoalFailure -Failures $failures -Code "DELIVERABLE_RECEIPT_CANDIDATE_INVALID" -Detail $receipt.receipt_id
        }
        if ($receipt.goal_id -cmatch '^GOAL-SPRINT-([0-6]\.[1-3])$') {
            if (-not $evidenceManifestsById.ContainsKey($receipt.evidence_manifest_id)) {
                Add-DeliveryGoalFailure -Failures $failures -Code "SPRINT_EVIDENCE_MANIFEST_MISSING" -Detail "$($receipt.receipt_id):$($receipt.evidence_manifest_id)"
            }
            else {
                $manifest = $evidenceManifestsById[$receipt.evidence_manifest_id]
                $manifestValidation = Test-SprintEvidenceManifestRecord -ProjectRoot $root -Manifest $manifest -ExpectedGoalId $receipt.goal_id -ExpectedSprintId "SPRINT-$($Matches[1])" -ExpectedCandidateCommit $receipt.candidate_commit -ExpectedCandidateTree $receipt.candidate_tree -ExpectedEvidenceRefs @($receipt.evidence_refs) -KnownEvidenceBindings @($receipt.evidence_bindings) -CheckExpiry
                if (-not $manifestValidation.Succeeded) {
                    Add-DeliveryGoalFailure -Failures $failures -Code $manifestValidation.Code -Detail $manifestValidation.Detail
                }
                $actualManifestDigest = Get-SprintEvidenceManifestDigest -Manifest $manifest
                if ($receipt.evidence_manifest_digest -cne $manifest.manifest_digest -or $receipt.evidence_manifest_digest -cne $actualManifestDigest) {
                    Add-DeliveryGoalFailure -Failures $failures -Code "SPRINT_EVIDENCE_RECEIPT_MANIFEST_MISMATCH" -Detail $receipt.receipt_id
                }
                $testEvidence = @("unit", "contract", "integration", "e2e", "security", "audit", "observability" | ForEach-Object { [string](Get-SprintEvidenceMemberValue -Value $manifest.evidence -Name $_).reference })
                $recoveryEvidence = @([string](Get-SprintEvidenceMemberValue -Value $manifest.evidence -Name "recovery").reference)
                $rollbackEvidence = @([string](Get-SprintEvidenceMemberValue -Value $manifest.evidence -Name "rollback").reference)
                if (-not (Test-DeliveryStringArrayEqual -Actual @($receipt.test_evidence) -Expected $testEvidence) -or
                    -not (Test-DeliveryStringArrayEqual -Actual @($receipt.recovery_evidence) -Expected $recoveryEvidence) -or
                    -not (Test-DeliveryStringArrayEqual -Actual @($receipt.rollback_evidence) -Expected $rollbackEvidence)) {
                    Add-DeliveryGoalFailure -Failures $failures -Code "SPRINT_EVIDENCE_RECEIPT_CLASSIFICATION_MISMATCH" -Detail $receipt.receipt_id
                }
            }
        }
    }
    $invalidatedDeliverableReceiptIds = @{}
    foreach ($invalidationReceipt in @($receiptDocument.invalidation_receipts)) {
        if (-not $deliverableReceiptsById.ContainsKey($invalidationReceipt.prior_receipt_id)) {
            Add-DeliveryGoalFailure -Failures $failures -Code "INVALIDATION_RECEIPT_PRIOR_MISSING" -Detail $invalidationReceipt.receipt_id
            continue
        }
        $priorReceipt = $deliverableReceiptsById[$invalidationReceipt.prior_receipt_id]
        if ($invalidatedDeliverableReceiptIds.ContainsKey($invalidationReceipt.prior_receipt_id)) {
            Add-DeliveryGoalFailure -Failures $failures -Code "INVALIDATION_RECEIPT_PRIOR_DUPLICATE" -Detail $invalidationReceipt.prior_receipt_id
        }
        else { $invalidatedDeliverableReceiptIds[$invalidationReceipt.prior_receipt_id] = $invalidationReceipt.receipt_id }
        if ($priorReceipt.goal_id -cne $invalidationReceipt.goal_id -or $priorReceipt.input_digest -cne $invalidationReceipt.prior_input_digest) {
            Add-DeliveryGoalFailure -Failures $failures -Code "INVALIDATION_RECEIPT_PRIOR_MISMATCH" -Detail $invalidationReceipt.receipt_id
        }
        if (-not $transitionReceiptsById.ContainsKey($invalidationReceipt.transition_receipt_id)) {
            Add-DeliveryGoalFailure -Failures $failures -Code "INVALIDATION_RECEIPT_TRANSITION_MISSING" -Detail $invalidationReceipt.receipt_id
        }
        else {
            $transitionReceipt = $transitionReceiptsById[$invalidationReceipt.transition_receipt_id]
            if ($transitionReceipt.goal_id -cne $invalidationReceipt.goal_id -or $transitionReceipt.new_status -cne "INVALIDATED" -or $transitionReceipt.receipt_digest -cne $invalidationReceipt.transition_receipt_digest) {
                Add-DeliveryGoalFailure -Failures $failures -Code "INVALIDATION_RECEIPT_TRANSITION_MISMATCH" -Detail $invalidationReceipt.receipt_id
            }
        }
        if ($invalidationReceipt.receipt_digest -cne (Get-DeliveryGoalReceiptDigest -Receipt $invalidationReceipt)) {
            Add-DeliveryGoalFailure -Failures $failures -Code "INVALIDATION_RECEIPT_DIGEST_MISMATCH" -Detail $invalidationReceipt.receipt_id
        }
    }
    foreach ($goal in @($goals | Where-Object kind -ne "UNIFIED_DEPLOY")) {
        $goalDeliverableReceipts = @($receiptDocument.deliverable_receipts | Where-Object goal_id -ceq $goal.goal_id)
        $activeDeliverableReceipts = @($goalDeliverableReceipts | Where-Object { -not $invalidatedDeliverableReceiptIds.ContainsKey($_.receipt_id) })
        if ($goal.status -ceq "DELIVERABLE") {
            if ($activeDeliverableReceipts.Count -ne 1) {
                Add-DeliveryGoalFailure -Failures $failures -Code "DELIVERABLE_RECEIPT_MISSING" -Detail $goal.goal_id
            }
            else {
                $activeReceipt = $activeDeliverableReceipts[0]
                if ($activeReceipt.input_digest -cne $goal.input_digest) {
                    Add-DeliveryGoalFailure -Failures $failures -Code "DELIVERABLE_RECEIPT_INPUT_MISMATCH" -Detail $goal.goal_id
                }
                $boardEvidenceRefs = @($goal.evidence_refs | Sort-Object -Unique)
                $receiptEvidenceRefs = @($activeReceipt.evidence_refs | Sort-Object -Unique)
                $boardEvidenceBindings = @(Get-DeliveryGoalEvidenceBindings -ProjectRoot $root -CandidateCommit $activeReceipt.candidate_commit -EvidenceRefs $boardEvidenceRefs)
                if (-not (Test-DeliveryStringArrayEqual -Actual $boardEvidenceRefs -Expected $receiptEvidenceRefs) -or $boardEvidenceBindings.Count -ne $boardEvidenceRefs.Count -or -not (Test-DeliveryGoalEvidenceBindingsEqual -Actual @($activeReceipt.evidence_bindings) -Expected $boardEvidenceBindings)) {
                    Add-DeliveryGoalFailure -Failures $failures -Code "DELIVERY_GOAL_EVIDENCE_DRIFT" -Detail $goal.goal_id
                }
            }
        }
        elseif ($activeDeliverableReceipts.Count -ne 0) {
            Add-DeliveryGoalFailure -Failures $failures -Code "DELIVERABLE_RECEIPT_ACTIVE_STATE_MISMATCH" -Detail $goal.goal_id
        }
        if ($goal.status -ceq "INVALIDATED") {
            $matchingInvalidations = @($receiptDocument.invalidation_receipts | Where-Object goal_id -ceq $goal.goal_id)
            if ($matchingInvalidations.Count -eq 0) {
                Add-DeliveryGoalFailure -Failures $failures -Code "INVALIDATION_RECEIPT_MISSING" -Detail $goal.goal_id
            }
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

    foreach ($piGoal in @($piGoals | Where-Object status -ceq "DELIVERABLE")) {
        $children = @($sprintGoals | Where-Object parent_goal_id -ceq $piGoal.goal_id)
        if ($children.Count -ne 3 -or @($children | Where-Object status -cne "DELIVERABLE").Count -ne 0) {
            Add-DeliveryGoalFailure -Failures $failures -Code "DELIVERY_PI_CHILDREN_NOT_DELIVERABLE" -Detail $piGoal.goal_id
        }
    }
    $deliverableGoals = @($goals | Where-Object status -ceq "DELIVERABLE")
    $allPiDeliverable = $piGoals.Count -eq 7 -and @($piGoals | Where-Object status -ceq "DELIVERABLE").Count -eq 7
    if (@($unifiedGoals | Where-Object status -cne "PLANNED").Count -gt 0 -and -not $allPiDeliverable) {
        Add-DeliveryGoalFailure -Failures $failures -Code "UNIFIED_DEPLOY_NOT_READY" -Detail "unified deployment state requires continuously valid PI delivery"
    }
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

function Get-DeliveryGoalReceiptDigest {
    param([Parameter(Mandatory)] $Receipt)

    $canonical = [ordered]@{}
    $names = if ($Receipt -is [System.Collections.IDictionary]) { @($Receipt.Keys) } else { @($Receipt.PSObject.Properties.Name) }
    foreach ($name in @($names | Where-Object { $_ -cne "receipt_digest" } | Sort-Object)) {
        $canonical[$name] = if ($Receipt -is [System.Collections.IDictionary]) { $Receipt[$name] } else { $Receipt.$name }
    }
    return Get-DeliveryGoalDigest -CanonicalInput $canonical
}

function Get-DeliveryGoalCandidateDigest {
    param(
        [Parameter(Mandatory)] [string] $CandidateCommit,
        [Parameter(Mandatory)] [string] $CandidateTree,
        [Parameter(Mandatory)] [string] $InputDigest,
        [Parameter(Mandatory)] [AllowEmptyCollection()] $SourceBindings,
        [Parameter(Mandatory)] [AllowEmptyCollection()] $EvidenceBindings
    )

    $canonicalSourceList = [System.Collections.Generic.List[object]]::new()
    foreach ($binding in @($SourceBindings)) {
        $canonicalSourceList.Add([ordered]@{ path = [string]$binding.path; blob_oid = [string]$binding.blob_oid })
    }
    $canonicalEvidenceList = [System.Collections.Generic.List[object]]::new()
    foreach ($binding in @($EvidenceBindings)) {
        if ($null -eq $binding) { continue }
        $hasReference = (($binding -is [System.Collections.IDictionary] -and $binding.Contains("reference")) -or ($binding -isnot [System.Collections.IDictionary] -and $binding.PSObject.Properties.Name -contains "reference"))
        if (-not $hasReference) {
            throw "DELIVERY_GOAL_EVIDENCE_BINDING_INVALID:$($binding | ConvertTo-Json -Depth 10 -Compress)"
        }
        $reference = if ($binding -is [System.Collections.IDictionary]) { $binding["reference"] } else { $binding.reference }
        $bindingType = if ($binding -is [System.Collections.IDictionary]) { $binding["binding_type"] } else { $binding.binding_type }
        $bindingDigest = if ($binding -is [System.Collections.IDictionary]) { $binding["digest"] } else { $binding.digest }
        $canonicalEvidenceList.Add([ordered]@{ reference = [string]$reference; binding_type = [string]$bindingType; digest = [string]$bindingDigest })
    }
    $canonicalSources = @($canonicalSourceList | Sort-Object path)
    $canonicalEvidence = @($canonicalEvidenceList | Sort-Object reference)
    $canonical = [ordered]@{
        candidate_commit = $CandidateCommit
        candidate_tree = $CandidateTree
        input_digest = $InputDigest
        source_bindings = $canonicalSources
        evidence_bindings = $canonicalEvidence
    }
    $normalized = $canonical | ConvertTo-Json -Depth 30 | ConvertFrom-Json -DateKind String
    return Get-DeliveryGoalDigest -CanonicalInput $normalized
}

function Get-DeliveryGoalGitCandidate {
    param([Parameter(Mandatory)] [string] $ProjectRoot)

    $global:LASTEXITCODE = 0
    $candidateCommit = @(& git -C $ProjectRoot rev-parse HEAD 2>$null | Select-Object -First 1)[0]
    if ($global:LASTEXITCODE -ne 0 -or $candidateCommit -cnotmatch '^[0-9a-f]{40}$') { return $null }
    $candidateTree = @(& git -C $ProjectRoot rev-parse "$candidateCommit^{tree}" 2>$null | Select-Object -First 1)[0]
    if ($global:LASTEXITCODE -ne 0 -or $candidateTree -cnotmatch '^[0-9a-f]{40}$') { return $null }
    return [pscustomobject]@{ Commit = [string]$candidateCommit; Tree = [string]$candidateTree }
}

function Get-DeliveryGoalCanonicalGitPath {
    param([Parameter(Mandatory)] [string] $Path)

    if ([string]::IsNullOrWhiteSpace($Path) -or
        $Path -cne $Path.Trim() -or
        [System.IO.Path]::IsPathRooted($Path) -or
        $Path.Contains('\') -or
        $Path.StartsWith('/') -or
        $Path.EndsWith('/') -or
        $Path.Contains('//') -or
        $Path -cmatch '(^|/)\.{1,2}(/|$)') {
        return $null
    }
    return $Path
}

function Get-DeliveryGoalGitBlobBinding {
    param(
        [Parameter(Mandatory)] [string] $ProjectRoot,
        [Parameter(Mandatory)] [string] $CandidateCommit,
        [Parameter(Mandatory)] [string] $Path,
        [switch] $RequireWorkingTreeMatch
    )

    $global:LASTEXITCODE = 0
    $normalizedPath = Get-DeliveryGoalCanonicalGitPath -Path $Path
    if ($null -eq $normalizedPath) { return $null }
    try {
        & git -C $ProjectRoot cat-file -e "$CandidateCommit`:$normalizedPath" 2>$null
        if ($global:LASTEXITCODE -ne 0) { return $null }
        $blobOid = @(& git -C $ProjectRoot rev-parse "$CandidateCommit`:$normalizedPath" 2>$null | Select-Object -First 1)[0]
        if ($global:LASTEXITCODE -ne 0 -or $blobOid -cnotmatch '^[0-9a-f]{40}$') { return $null }
        if ($RequireWorkingTreeMatch) {
            $absolutePath = Join-Path $ProjectRoot ($normalizedPath.Replace('/', [System.IO.Path]::DirectorySeparatorChar))
            if (-not (Test-Path -LiteralPath $absolutePath -PathType Leaf)) { return $null }
            $workingBlobOid = @(& git -C $ProjectRoot hash-object -- $normalizedPath 2>$null | Select-Object -First 1)[0]
            if ($global:LASTEXITCODE -ne 0 -or $workingBlobOid -cne $blobOid) { return $null }
        }
        return [ordered]@{ path = $normalizedPath; blob_oid = [string]$blobOid }
    }
    catch {
        return $null
    }
}

function Get-DeliveryGoalSourceBindings {
    param(
        [Parameter(Mandatory)] [string] $ProjectRoot,
        [Parameter(Mandatory)] [string] $CandidateCommit
    )

    $bindings = [System.Collections.Generic.List[object]]::new()
    foreach ($path in @(
        "acceptance/release/v1/requirements.yaml",
        "acceptance/release/v1/interface-registry.yaml",
        "acceptance/release/v1/sprint-board.yaml"
    )) {
        $binding = Get-DeliveryGoalGitBlobBinding -ProjectRoot $ProjectRoot -CandidateCommit $CandidateCommit -Path $path -RequireWorkingTreeMatch
        if ($null -eq $binding) { return $null }
        $bindings.Add($binding)
    }
    return @($bindings | Sort-Object path)
}

function Get-DeliveryGoalEvidenceBindings {
    param(
        [Parameter(Mandatory)] [string] $ProjectRoot,
        [Parameter(Mandatory)] [string] $CandidateCommit,
        [Parameter(Mandatory)] [AllowEmptyCollection()] [string[]] $EvidenceRefs
    )

    $bindings = [System.Collections.Generic.List[object]]::new()
    foreach ($evidenceRef in @($EvidenceRefs | Sort-Object -Unique)) {
        if ($evidenceRef -cmatch '^sha256:[0-9a-f]{64}$') {
            $bindings.Add([ordered]@{ reference = $evidenceRef; binding_type = "EXTERNAL_SHA256"; digest = $evidenceRef })
            continue
        }
        $binding = Get-DeliveryGoalGitBlobBinding -ProjectRoot $ProjectRoot -CandidateCommit $CandidateCommit -Path $evidenceRef -RequireWorkingTreeMatch
        if ($null -eq $binding) { return $null }
        $bindings.Add([ordered]@{ reference = $binding.path; binding_type = "GIT_BLOB"; digest = $binding.blob_oid })
    }
    return @($bindings | Sort-Object reference)
}

function Get-SprintEvidenceClassNames {
    return @("unit", "contract", "integration", "e2e", "security", "audit", "observability", "recovery", "rollback", "gate", "deployment")
}

function Get-SprintEvidenceMemberNames {
    param([Parameter(Mandatory)] $Value)

    if ($Value -is [System.Collections.IDictionary]) { return @($Value.Keys) }
    return @($Value.PSObject.Properties.Name)
}

function Get-SprintEvidenceMemberValue {
    param(
        [Parameter(Mandatory)] $Value,
        [Parameter(Mandatory)] [string] $Name
    )

    if ($Value -is [System.Collections.IDictionary]) { return $Value[$Name] }
    return $Value.$Name
}

function Get-SprintEvidenceManifestDigest {
    param([Parameter(Mandatory)] $Manifest)

    $canonical = [ordered]@{}
    foreach ($name in @(Get-SprintEvidenceMemberNames -Value $Manifest | Where-Object { $_ -cne "manifest_digest" } | Sort-Object)) {
        $canonical[$name] = Get-SprintEvidenceMemberValue -Value $Manifest -Name $name
    }
    return Get-DeliveryGoalDigest -CanonicalInput $canonical
}

function New-SprintEvidenceValidationResult {
    param(
        [Parameter(Mandatory)] [bool] $Succeeded,
        [Parameter(Mandatory)] [string] $Code,
        [Parameter(Mandatory)] [string] $Detail
    )

    return [pscustomobject]@{ Succeeded = $Succeeded; Code = $Code; Detail = $Detail }
}

function Test-SprintEvidenceManifestRecord {
    param(
        [Parameter(Mandatory)] [string] $ProjectRoot,
        [Parameter(Mandatory)] $Manifest,
        [Parameter(Mandatory)] [string] $ExpectedGoalId,
        [Parameter(Mandatory)] [string] $ExpectedSprintId,
        [Parameter(Mandatory)] [string] $ExpectedCandidateCommit,
        [Parameter(Mandatory)] [string] $ExpectedCandidateTree,
        [AllowEmptyCollection()] [string[]] $ExpectedEvidenceRefs = @(),
        $KnownEvidenceBindings = $null,
        [switch] $CheckExpiry
    )

    $manifestNames = @(Get-SprintEvidenceMemberNames -Value $Manifest)
    if ($manifestNames -notcontains "evidence" -or $null -eq $Manifest.evidence) {
        return New-SprintEvidenceValidationResult -Succeeded $false -Code "SPRINT_EVIDENCE_MANIFEST_CLASS_MISSING" -Detail "${ExpectedGoalId}:evidence"
    }
    $evidenceNames = @(Get-SprintEvidenceMemberNames -Value $Manifest.evidence)
    $requiredClasses = @(Get-SprintEvidenceClassNames)
    foreach ($evidenceClass in $requiredClasses) {
        if ($evidenceNames -cnotcontains $evidenceClass) {
            return New-SprintEvidenceValidationResult -Succeeded $false -Code "SPRINT_EVIDENCE_MANIFEST_CLASS_MISSING" -Detail "${ExpectedGoalId}:$evidenceClass"
        }
    }

    if ($Manifest.goal_id -cne $ExpectedGoalId -or $Manifest.sprint_id -cne $ExpectedSprintId) {
        return New-SprintEvidenceValidationResult -Succeeded $false -Code "SPRINT_EVIDENCE_GOAL_MISMATCH" -Detail "$($Manifest.manifest_id):$($Manifest.goal_id):$($Manifest.sprint_id)"
    }
    if ($Manifest.candidate_commit -cne $ExpectedCandidateCommit -or $Manifest.candidate_tree -cne $ExpectedCandidateTree) {
        return New-SprintEvidenceValidationResult -Succeeded $false -Code "SPRINT_EVIDENCE_CANDIDATE_MISMATCH" -Detail $Manifest.manifest_id
    }

    $issuedAt = [DateTimeOffset]::MinValue
    $expiresAt = [DateTimeOffset]::MinValue
    if (-not [DateTimeOffset]::TryParse([string]$Manifest.issued_at, [ref]$issuedAt) -or -not [DateTimeOffset]::TryParse([string]$Manifest.expires_at, [ref]$expiresAt) -or $expiresAt -le $issuedAt) {
        return New-SprintEvidenceValidationResult -Succeeded $false -Code "SPRINT_EVIDENCE_VALIDITY_INVALID" -Detail $Manifest.manifest_id
    }
    if ($CheckExpiry -and $expiresAt -le [DateTimeOffset]::UtcNow) {
        return New-SprintEvidenceValidationResult -Succeeded $false -Code "SPRINT_EVIDENCE_EXPIRED" -Detail $Manifest.manifest_id
    }

    $seenDigests = @{}
    $knownBindingsByReference = @{}
    if ($null -ne $KnownEvidenceBindings) {
        foreach ($knownBinding in @($KnownEvidenceBindings)) { $knownBindingsByReference[[string]$knownBinding.reference] = $knownBinding }
    }
    $manifestRefs = [System.Collections.Generic.List[string]]::new()
    foreach ($evidenceClass in $requiredClasses) {
        $binding = Get-SprintEvidenceMemberValue -Value $Manifest.evidence -Name $evidenceClass
        $bindingNames = @(Get-SprintEvidenceMemberNames -Value $binding)
        foreach ($requiredField in @("reference", "binding_type", "digest", "decision")) {
            if ($bindingNames -cnotcontains $requiredField -or [string]::IsNullOrWhiteSpace([string](Get-SprintEvidenceMemberValue -Value $binding -Name $requiredField))) {
                return New-SprintEvidenceValidationResult -Succeeded $false -Code "SPRINT_EVIDENCE_MANIFEST_SCHEMA_INVALID" -Detail "$($Manifest.manifest_id):${evidenceClass}:$requiredField"
            }
        }
        if ($binding.decision -cne "PASSED") {
            return New-SprintEvidenceValidationResult -Succeeded $false -Code "SPRINT_EVIDENCE_DECISION_NOT_PASSED" -Detail "$($Manifest.manifest_id):$evidenceClass"
        }
        if ($seenDigests.ContainsKey([string]$binding.digest)) {
            return New-SprintEvidenceValidationResult -Succeeded $false -Code "SPRINT_EVIDENCE_MANIFEST_CLASS_REUSED" -Detail "$($seenDigests[[string]$binding.digest]):$evidenceClass"
        }
        $seenDigests[[string]$binding.digest] = $evidenceClass
        $manifestRefs.Add([string]$binding.reference)

        if ($null -ne $KnownEvidenceBindings) {
            if (-not $knownBindingsByReference.ContainsKey([string]$binding.reference)) {
                return New-SprintEvidenceValidationResult -Succeeded $false -Code "SPRINT_EVIDENCE_BINDING_INVALID" -Detail "$($Manifest.manifest_id):$evidenceClass"
            }
            $knownBinding = $knownBindingsByReference[[string]$binding.reference]
            if ($knownBinding.binding_type -cne $binding.binding_type -or $knownBinding.digest -cne $binding.digest) {
                return New-SprintEvidenceValidationResult -Succeeded $false -Code "SPRINT_EVIDENCE_BINDING_INVALID" -Detail "$($Manifest.manifest_id):$evidenceClass"
            }
        }

        if ($binding.binding_type -ceq "GIT_BLOB") {
            $actualBinding = if ($null -eq $KnownEvidenceBindings) { Get-DeliveryGoalGitBlobBinding -ProjectRoot $ProjectRoot -CandidateCommit $ExpectedCandidateCommit -Path $binding.reference } else { $knownBinding }
            if ($null -eq $actualBinding) {
                return New-SprintEvidenceValidationResult -Succeeded $false -Code "SPRINT_EVIDENCE_BINDING_INVALID" -Detail "$($Manifest.manifest_id):$evidenceClass"
            }
            $actualDigest = if ($null -eq $KnownEvidenceBindings) { $actualBinding.blob_oid } else { $actualBinding.digest }
            if ($binding.digest -cnotmatch '^[0-9a-f]{40}$' -or $actualDigest -cne $binding.digest) {
                return New-SprintEvidenceValidationResult -Succeeded $false -Code "SPRINT_EVIDENCE_BINDING_INVALID" -Detail "$($Manifest.manifest_id):$evidenceClass"
            }
        }
        elseif ($binding.binding_type -ceq "EXTERNAL_SHA256") {
            if ($binding.reference -cnotmatch '^sha256:[0-9a-f]{64}$' -or $binding.reference -cne $binding.digest -or $bindingNames -cnotcontains "resolution_ref" -or $bindingNames -cnotcontains "resolution_blob_oid") {
                return New-SprintEvidenceValidationResult -Succeeded $false -Code "SPRINT_EVIDENCE_EXTERNAL_SHA_UNRESOLVED" -Detail "$($Manifest.manifest_id):$evidenceClass"
            }
            $resolutionBinding = Get-DeliveryGoalGitBlobBinding -ProjectRoot $ProjectRoot -CandidateCommit $ExpectedCandidateCommit -Path $binding.resolution_ref
            if ($null -eq $resolutionBinding -or $resolutionBinding.blob_oid -cne $binding.resolution_blob_oid) {
                return New-SprintEvidenceValidationResult -Succeeded $false -Code "SPRINT_EVIDENCE_EXTERNAL_SHA_UNRESOLVED" -Detail "$($Manifest.manifest_id):$evidenceClass"
            }
        }
        else {
            return New-SprintEvidenceValidationResult -Succeeded $false -Code "SPRINT_EVIDENCE_BINDING_INVALID" -Detail "$($Manifest.manifest_id):$evidenceClass"
        }
    }

    if ($ExpectedEvidenceRefs.Count -gt 0 -and -not (Test-DeliveryStringArrayEqual -Actual @($manifestRefs | Sort-Object -Unique) -Expected @($ExpectedEvidenceRefs | Sort-Object -Unique))) {
        return New-SprintEvidenceValidationResult -Succeeded $false -Code "SPRINT_EVIDENCE_REFERENCE_MISMATCH" -Detail $Manifest.manifest_id
    }
    $actualManifestDigest = Get-SprintEvidenceManifestDigest -Manifest $Manifest
    if ($Manifest.manifest_digest -cne $actualManifestDigest) {
        return New-SprintEvidenceValidationResult -Succeeded $false -Code "SPRINT_EVIDENCE_MANIFEST_DIGEST_MISMATCH" -Detail "$($Manifest.manifest_id):expected=$($actualManifestDigest):actual=$($Manifest.manifest_digest)"
    }
    return New-SprintEvidenceValidationResult -Succeeded $true -Code "SPRINT_EVIDENCE_VALID" -Detail $Manifest.manifest_id
}

function Test-DeliveryGoalCandidateBindings {
    param(
        [Parameter(Mandatory)] [string] $ProjectRoot,
        [Parameter(Mandatory)] $Receipt
    )

    $global:LASTEXITCODE = 0
    $candidateCommitRaw = & git -C $ProjectRoot rev-parse "$($Receipt.candidate_commit)^{commit}" 2>$null
    if ($global:LASTEXITCODE -ne 0) { return $false }
    $candidateCommit = @($candidateCommitRaw | Select-Object -First 1)[0]
    if ([string]::IsNullOrWhiteSpace($candidateCommit)) { return $false }
    if ($candidateCommit -cne $Receipt.candidate_commit) { return $false }
    $global:LASTEXITCODE = 0
    $persistentRefs = @(& git -C $ProjectRoot for-each-ref "--contains=$candidateCommit" "--format=%(refname)" refs/heads refs/remotes refs/tags 2>$null)
    if ($global:LASTEXITCODE -ne 0 -or @($persistentRefs | Where-Object { $_ -cmatch '^refs/(heads|remotes|tags)/' }).Count -eq 0) { return $false }
    $candidateTreeRaw = & git -C $ProjectRoot rev-parse "$candidateCommit^{tree}" 2>$null
    if ($global:LASTEXITCODE -ne 0) { return $false }
    $candidateTree = @($candidateTreeRaw | Select-Object -First 1)[0]
    if ([string]::IsNullOrWhiteSpace($candidateTree)) { return $false }
    if ($global:LASTEXITCODE -ne 0 -or $candidateTree -cne $Receipt.candidate_tree) { return $false }
    $treeEntries = @(& git -C $ProjectRoot ls-tree -r --full-tree $candidateCommit 2>$null)
    if ($global:LASTEXITCODE -ne 0) { return $false }
    $blobsByPath = @{}
    foreach ($entry in $treeEntries) {
        if ([string]$entry -cmatch '^[0-9]+\s+blob\s+([0-9a-f]{40})\t(.+)$') {
            $blobsByPath[$Matches[2]] = $Matches[1]
        }
    }
    foreach ($binding in @($Receipt.source_bindings)) {
        $path = Get-DeliveryGoalCanonicalGitPath -Path ([string]$binding.path)
        if ($null -eq $path) { return $false }
        if (-not $blobsByPath.ContainsKey($path) -or $blobsByPath[$path] -cne $binding.blob_oid) { return $false }
    }
    foreach ($binding in @($Receipt.evidence_bindings)) {
        if ($binding.binding_type -ceq "EXTERNAL_SHA256") {
            if ($binding.reference -cne $binding.digest -or $binding.reference -cnotmatch '^sha256:[0-9a-f]{64}$') { return $false }
            continue
        }
        if ($binding.binding_type -cne "GIT_BLOB") { return $false }
        $path = Get-DeliveryGoalCanonicalGitPath -Path ([string]$binding.reference)
        if ($null -eq $path) { return $false }
        if (-not $blobsByPath.ContainsKey($path) -or $blobsByPath[$path] -cne $binding.digest) { return $false }
    }
    return $true
}

function Test-DeliveryGoalCandidateBindingsCached {
    param(
        [Parameter(Mandatory)] [string] $ProjectRoot,
        [Parameter(Mandatory)] $Receipt,
        [Parameter(Mandatory)] [hashtable] $Cache
    )

    $cacheKey = Get-DeliveryGoalCandidateDigest -CandidateCommit $Receipt.candidate_commit -CandidateTree $Receipt.candidate_tree -InputDigest $Receipt.input_digest -SourceBindings @($Receipt.source_bindings) -EvidenceBindings @($Receipt.evidence_bindings)
    if (-not $Cache.ContainsKey($cacheKey)) {
        $Cache[$cacheKey] = Test-DeliveryGoalCandidateBindings -ProjectRoot $ProjectRoot -Receipt $Receipt
    }
    return [bool]$Cache[$cacheKey]
}

function Enter-DeliveryGoalStateLock {
    param([Parameter(Mandatory)] [string] $ReleaseRoot)

    $lockPath = Join-Path $ReleaseRoot "delivery-goal-state.lock"
    try {
        return [System.IO.File]::Open($lockPath, [System.IO.FileMode]::OpenOrCreate, [System.IO.FileAccess]::ReadWrite, [System.IO.FileShare]::None)
    }
    catch {
        return $null
    }
}

function Repair-DeliveryGoalStateTransaction {
    param([Parameter(Mandatory)] [string] $ReleaseRoot)

    $journalPath = Join-Path $ReleaseRoot "delivery-goal-state.transaction.json"
    if (-not (Test-Path -LiteralPath $journalPath -PathType Leaf)) { return }
    $journal = Read-DeliveryGoalsDocument -Path $journalPath
    foreach ($entry in @($journal.entries)) {
        if (-not (Test-Path -LiteralPath $entry.backup_path -PathType Leaf)) {
            throw "DELIVERY_GOAL_TRANSACTION_RECOVERY_FAILED:$($entry.path)"
        }
        Move-Item -LiteralPath $entry.backup_path -Destination $entry.path -Force
    }
    Remove-Item -LiteralPath $journalPath -Force
}

function Write-DeliveryGoalDocumentsTransactionally {
    param(
        [Parameter(Mandatory)] [string] $ReleaseRoot,
        [Parameter(Mandatory)] [string] $GoalPath,
        [Parameter(Mandatory)] $GoalDocument,
        [Parameter(Mandatory)] [string] $ReceiptPath,
        [Parameter(Mandatory)] $ReceiptDocument
    )

    $transactionId = [guid]::NewGuid().ToString('N')
    $journalPath = Join-Path $ReleaseRoot "delivery-goal-state.transaction.json"
    $entries = @(
        [ordered]@{ path = $ReceiptPath; temporary_path = "$ReceiptPath.$transactionId.tmp"; backup_path = "$ReceiptPath.$transactionId.bak"; document = $ReceiptDocument },
        [ordered]@{ path = $GoalPath; temporary_path = "$GoalPath.$transactionId.tmp"; backup_path = "$GoalPath.$transactionId.bak"; document = $GoalDocument }
    )
    try {
        foreach ($entry in $entries) {
            $entry.document | ConvertTo-Json -Depth 30 | Set-Content -LiteralPath $entry.temporary_path -Encoding utf8 -NoNewline
            Copy-Item -LiteralPath $entry.path -Destination $entry.backup_path
        }
        [ordered]@{
            transaction_id = $transactionId
            entries = @($entries | ForEach-Object { [ordered]@{ path = $_.path; backup_path = $_.backup_path } })
        } | ConvertTo-Json -Depth 10 | Set-Content -LiteralPath $journalPath -Encoding utf8 -NoNewline
        foreach ($entry in $entries) {
            Move-Item -LiteralPath $entry.temporary_path -Destination $entry.path -Force
        }
        Remove-Item -LiteralPath $journalPath -Force
        foreach ($entry in $entries) { Remove-Item -LiteralPath $entry.backup_path -Force }
    }
    catch {
        foreach ($entry in $entries) {
            if (Test-Path -LiteralPath $entry.backup_path -PathType Leaf) {
                Move-Item -LiteralPath $entry.backup_path -Destination $entry.path -Force
            }
        }
        if (Test-Path -LiteralPath $journalPath -PathType Leaf) { Remove-Item -LiteralPath $journalPath -Force }
        throw
    }
    finally {
        foreach ($entry in $entries) {
            if (Test-Path -LiteralPath $entry.temporary_path -PathType Leaf) { Remove-Item -LiteralPath $entry.temporary_path -Force }
            if (Test-Path -LiteralPath $entry.backup_path -PathType Leaf) { Remove-Item -LiteralPath $entry.backup_path -Force }
        }
    }
}

function Get-DeliveryGoalDerivedIdempotencyKey {
    param(
        [Parameter(Mandatory)] [string] $IdempotencyKey,
        [Parameter(Mandatory)] [string] $GoalId
    )

    $bytes = [System.Security.Cryptography.SHA256]::HashData([System.Text.Encoding]::UTF8.GetBytes("$IdempotencyKey|$GoalId"))
    $guidBytes = [byte[]]::new(16)
    [Array]::Copy($bytes, $guidBytes, 16)
    return ([guid]::new($guidBytes)).ToString()
}

function New-DeliveryGoalTransitionReceipt {
    param(
        [Parameter(Mandatory)] $Goal,
        [Parameter(Mandatory)] [string] $ExpectedStatus,
        [Parameter(Mandatory)] [string] $NewStatus,
        [Parameter(Mandatory)] [string] $Actor,
        [Parameter(Mandatory)] [string] $IdempotencyKey,
        [Parameter(Mandatory)] [string] $PayloadDigest,
        $PreviousReceiptDigest,
        [Parameter(Mandatory)] $Candidate,
        [Parameter(Mandatory)] [AllowEmptyCollection()] $SourceBindings,
        [Parameter(Mandatory)] [AllowEmptyCollection()] [string[]] $EvidenceRefs,
        [Parameter(Mandatory)] [AllowEmptyCollection()] $EvidenceBindings,
        $ChangeReason
    )

    $receipt = [ordered]@{
        receipt_id = "STATE-TRANSITION-RECEIPT-$(([guid]$IdempotencyKey).ToString('N').ToUpperInvariant())"
        goal_id = $Goal.goal_id
        expected_status = $ExpectedStatus
        new_status = $NewStatus
        actor = $Actor
        idempotency_key = $IdempotencyKey
        transition_payload_digest = $PayloadDigest
        previous_transition_receipt_digest = $PreviousReceiptDigest
        input_digest = $Goal.input_digest
        candidate_commit = $Candidate.Commit
        candidate_tree = $Candidate.Tree
        source_bindings = @($SourceBindings)
        evidence_refs = @($EvidenceRefs)
        evidence_bindings = @($EvidenceBindings)
        change_reason = if ($null -eq $ChangeReason) { $null } else { [string]$ChangeReason }
        issued_at = [DateTime]::UtcNow.ToString("o")
    }
    $receipt.receipt_digest = Get-DeliveryGoalReceiptDigest -Receipt $receipt
    return $receipt
}

function New-DeliveryGoalDeliverableReceipt {
    param(
        [Parameter(Mandatory)] $Goal,
        [Parameter(Mandatory)] $TransitionReceipt,
        [Parameter(Mandatory)] $Candidate,
        [Parameter(Mandatory)] [AllowEmptyCollection()] $SourceBindings,
        [Parameter(Mandatory)] [AllowEmptyCollection()] $EvidenceBindings,
        [Parameter(Mandatory)] [AllowEmptyCollection()] [string[]] $EvidenceRefs,
        $EvidenceManifest = $null
    )

    $testEvidence = @($EvidenceRefs)
    $recoveryEvidence = @($EvidenceRefs)
    $rollbackEvidence = @($EvidenceRefs)
    if ($null -ne $EvidenceManifest) {
        $testEvidence = @("unit", "contract", "integration", "e2e", "security", "audit", "observability" | ForEach-Object { [string](Get-SprintEvidenceMemberValue -Value $EvidenceManifest.evidence -Name $_).reference })
        $recoveryEvidence = @([string](Get-SprintEvidenceMemberValue -Value $EvidenceManifest.evidence -Name "recovery").reference)
        $rollbackEvidence = @([string](Get-SprintEvidenceMemberValue -Value $EvidenceManifest.evidence -Name "rollback").reference)
    }
    $receipt = [ordered]@{
        receipt_id = "DELIVERABLE-RECEIPT-$(([guid]$TransitionReceipt.idempotency_key).ToString('N').ToUpperInvariant())"
        goal_id = $Goal.goal_id
        transition_receipt_id = $TransitionReceipt.receipt_id
        transition_receipt_digest = $TransitionReceipt.receipt_digest
        candidate_commit = $Candidate.Commit
        candidate_tree = $Candidate.Tree
        input_digest = $Goal.input_digest
        source_bindings = @($SourceBindings)
        evidence_bindings = @($EvidenceBindings)
        candidate_digest = Get-DeliveryGoalCandidateDigest -CandidateCommit $Candidate.Commit -CandidateTree $Candidate.Tree -InputDigest $Goal.input_digest -SourceBindings $SourceBindings -EvidenceBindings $EvidenceBindings
        actor = $TransitionReceipt.actor
        idempotency_key = $TransitionReceipt.idempotency_key
        transition_payload_digest = $TransitionReceipt.transition_payload_digest
        evidence_refs = @($EvidenceRefs)
        test_evidence = $testEvidence
        recovery_evidence = $recoveryEvidence
        rollback_evidence = $rollbackEvidence
        decision = "DELIVERABLE"
        issued_at = $TransitionReceipt.issued_at
    }
    if ($null -ne $EvidenceManifest) {
        $receipt.evidence_manifest_id = $EvidenceManifest.manifest_id
        $receipt.evidence_manifest_digest = $EvidenceManifest.manifest_digest
    }
    $receipt.receipt_digest = Get-DeliveryGoalReceiptDigest -Receipt $receipt
    return $receipt
}

function New-DeliveryGoalInvalidationReceipt {
    param(
        [Parameter(Mandatory)] $Goal,
        [Parameter(Mandatory)] $TransitionReceipt,
        [Parameter(Mandatory)] $PriorReceipt,
        [Parameter(Mandatory)] [AllowEmptyCollection()] [string[]] $EvidenceRefs,
        [Parameter(Mandatory)] [string] $ChangeReason
    )

    $receipt = [ordered]@{
        receipt_id = "INVALIDATION-RECEIPT-$(([guid]$TransitionReceipt.idempotency_key).ToString('N').ToUpperInvariant())"
        goal_id = $Goal.goal_id
        transition_receipt_id = $TransitionReceipt.receipt_id
        transition_receipt_digest = $TransitionReceipt.receipt_digest
        prior_receipt_id = $PriorReceipt.receipt_id
        prior_input_digest = $PriorReceipt.input_digest
        actor = $TransitionReceipt.actor
        idempotency_key = $TransitionReceipt.idempotency_key
        transition_payload_digest = $TransitionReceipt.transition_payload_digest
        evidence_refs = @($EvidenceRefs)
        change_reason = $ChangeReason
        decision = "INVALIDATED"
        issued_at = $TransitionReceipt.issued_at
    }
    $receipt.receipt_digest = Get-DeliveryGoalReceiptDigest -Receipt $receipt
    return $receipt
}

function Get-DeliveryGoalActiveDeliverableReceipts {
    param(
        [Parameter(Mandatory)] $ReceiptDocument,
        [Parameter(Mandatory)] [string] $GoalId
    )

    $invalidated = @{}
    foreach ($receipt in @($ReceiptDocument.invalidation_receipts | Where-Object goal_id -ceq $GoalId)) { $invalidated[$receipt.prior_receipt_id] = $true }
    return @($ReceiptDocument.deliverable_receipts | Where-Object { $_.goal_id -ceq $GoalId -and -not $invalidated.ContainsKey($_.receipt_id) })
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
    if ($Actor -cnotmatch '^program-governance:.+') {
        return New-DeliveryGoalStateResult -Succeeded $false -Code "DELIVERY_GOAL_ACTOR_INVALID" -Detail "actor must be a program-governance subject"
    }
    $normalStatuses = @("PLANNED", "READY", "ACTIVE", "BLOCKED", "DELIVERABLE", "INVALIDATED")
    if (-not ($normalStatuses -ccontains $ExpectedStatus) -or -not ($normalStatuses -ccontains $NewStatus)) {
        return New-DeliveryGoalStateResult -Succeeded $false -Code "DELIVERY_GOAL_STATUS_INVALID" -Detail "$ExpectedStatus->$NewStatus"
    }
    $parsedIdempotencyKey = [guid]::Empty
    if (-not [guid]::TryParse($IdempotencyKey, [ref]$parsedIdempotencyKey)) {
        return New-DeliveryGoalStateResult -Succeeded $false -Code "DELIVERY_GOAL_IDEMPOTENCY_KEY_INVALID" -Detail "idempotency key must be a GUID"
    }
    $normalizedEvidenceRefs = @($EvidenceRefs | ForEach-Object { ([string]$_).Replace('\', '/') } | Sort-Object -Unique)
    foreach ($evidenceRef in $normalizedEvidenceRefs) {
        if ([string]::IsNullOrWhiteSpace($evidenceRef) -or [System.IO.Path]::IsPathRooted($evidenceRef) -or $evidenceRef -match '(^|/)\.\.(/|$)') {
            return New-DeliveryGoalStateResult -Succeeded $false -Code "DELIVERY_GOAL_EVIDENCE_INVALID" -Detail "evidence reference must be a candidate path or immutable digest: $evidenceRef"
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
    $stateLock = Enter-DeliveryGoalStateLock -ReleaseRoot $releaseRoot
    if ($null -eq $stateLock) {
        return New-DeliveryGoalStateResult -Succeeded $false -Code "DELIVERY_GOAL_STATE_BUSY" -Detail "another goal-state writer holds the transaction lock"
    }
    try {
        try {
            Repair-DeliveryGoalStateTransaction -ReleaseRoot $releaseRoot
            $goalDocument = Read-DeliveryGoalsDocument -Path $goalPath
            $receiptDocument = Read-DeliveryGoalsDocument -Path $receiptPath
        }
        catch {
            return New-DeliveryGoalStateResult -Succeeded $false -Code "DELIVERY_GOAL_DOCUMENT_INVALID" -Detail $_.Exception.Message
        }
        $goal = @($goalDocument.goals | Where-Object goal_id -ceq $GoalId)
        if ($goal.Count -ne 1) {
            return New-DeliveryGoalStateResult -Succeeded $false -Code "DELIVERY_GOAL_NOT_FOUND" -Detail $GoalId
        }
        $goal = $goal[0]
        if ($goal.goal_id -ceq "GOAL-UNIFIED-DEPLOY") {
            return New-DeliveryGoalStateResult -Succeeded $false -Code "DELIVERY_GOAL_UNIFIED_DEPLOY_FORBIDDEN" -Detail "GOAL-UNIFIED-DEPLOY has a dedicated deployment command"
        }

        $normalizedIdempotencyKey = $parsedIdempotencyKey.ToString()
        $payloadDigest = Get-DeliveryGoalTransitionPayloadDigest -GoalId $GoalId -ExpectedStatus $ExpectedStatus -NewStatus $NewStatus -Actor $Actor -EvidenceRefs $normalizedEvidenceRefs -ChangeReason $ChangeReason
        $matchingIdempotency = @($receiptDocument.state_transition_receipts | Where-Object idempotency_key -ceq $normalizedIdempotencyKey)
        if ($matchingIdempotency.Count -gt 0) {
            if ($matchingIdempotency.Count -ne 1 -or $matchingIdempotency[0].transition_payload_digest -cne $payloadDigest) {
                return New-DeliveryGoalStateResult -Succeeded $false -Code "DELIVERY_GOAL_IDEMPOTENCY_CONFLICT" -Detail $normalizedIdempotencyKey
            }
            $replayValidation = Test-DeliveryGoals -ProjectRoot $root -RequireDeliverable:$false
            if ($replayValidation.Status -cne "PASSED" -or $matchingIdempotency[0].receipt_digest -cne (Get-DeliveryGoalReceiptDigest -Receipt $matchingIdempotency[0])) {
                return New-DeliveryGoalStateResult -Succeeded $false -Code "DELIVERY_GOAL_IDEMPOTENCY_REPLAY_INVALID" -Detail $normalizedIdempotencyKey
            }
            return New-DeliveryGoalStateResult -Succeeded $true -Code "DELIVERY_GOAL_STATE_IDEMPOTENT" -Detail $GoalId -Receipt $matchingIdempotency[0] -Idempotent $true
        }

        if ($goal.status -cne $ExpectedStatus) {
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
        if (-not ($allowedTransitions[$ExpectedStatus] -ccontains $NewStatus)) {
            return New-DeliveryGoalStateResult -Succeeded $false -Code "DELIVERY_GOAL_TRANSITION_INVALID" -Detail "$ExpectedStatus->$NewStatus"
        }

        $candidate = $null
        $sprintEvidenceManifest = $null
        if ($goal.kind -ceq "SPRINT" -and $NewStatus -ceq "DELIVERABLE") {
            $candidate = Get-DeliveryGoalGitCandidate -ProjectRoot $root
            if ($null -eq $candidate) {
                return New-DeliveryGoalStateResult -Succeeded $false -Code "DELIVERY_GOAL_CANDIDATE_COMMIT_INVALID" -Detail $root
            }
            if ($normalizedEvidenceRefs.Count -gt 0) {
                $preflightEvidenceBindings = @(Get-DeliveryGoalEvidenceBindings -ProjectRoot $root -CandidateCommit $candidate.Commit -EvidenceRefs $normalizedEvidenceRefs)
                if ($preflightEvidenceBindings.Count -ne $normalizedEvidenceRefs.Count -or @($preflightEvidenceBindings | Where-Object { $null -eq $_ }).Count -gt 0) {
                    return New-DeliveryGoalStateResult -Succeeded $false -Code "DELIVERY_GOAL_EVIDENCE_CANDIDATE_MISMATCH" -Detail ($normalizedEvidenceRefs -join ",")
                }
            }
            $manifestPath = Join-Path $releaseRoot "sprint-evidence-manifests.yaml"
            $manifestSchemaPath = Join-Path $releaseRoot "sprint-evidence-manifest.schema.json"
            if (-not (Test-Path -LiteralPath $manifestPath -PathType Leaf) -or -not (Test-Path -LiteralPath $manifestSchemaPath -PathType Leaf)) {
                return New-DeliveryGoalStateResult -Succeeded $false -Code "SPRINT_EVIDENCE_MANIFEST_MISSING" -Detail $goal.goal_id
            }
            try {
                $manifestDocument = Read-DeliveryGoalsDocument -Path $manifestPath
            }
            catch {
                return New-DeliveryGoalStateResult -Succeeded $false -Code "SPRINT_EVIDENCE_MANIFEST_SCHEMA_INVALID" -Detail $_.Exception.Message
            }
            $matchingManifests = @($manifestDocument.manifests | Where-Object goal_id -ceq $goal.goal_id)
            if ($matchingManifests.Count -eq 0) {
                return New-DeliveryGoalStateResult -Succeeded $false -Code "SPRINT_EVIDENCE_MANIFEST_MISSING" -Detail $goal.goal_id
            }
            if ($matchingManifests.Count -ne 1) {
                return New-DeliveryGoalStateResult -Succeeded $false -Code "SPRINT_EVIDENCE_MANIFEST_DUPLICATE" -Detail $goal.goal_id
            }
            $sprintEvidenceManifest = $matchingManifests[0]
            $manifestValidation = Test-SprintEvidenceManifestRecord -ProjectRoot $root -Manifest $sprintEvidenceManifest -ExpectedGoalId $goal.goal_id -ExpectedSprintId $goal.sprint_id -ExpectedCandidateCommit $candidate.Commit -ExpectedCandidateTree $candidate.Tree -ExpectedEvidenceRefs $normalizedEvidenceRefs -KnownEvidenceBindings $preflightEvidenceBindings -CheckExpiry
            if (-not $manifestValidation.Succeeded) {
                return New-DeliveryGoalStateResult -Succeeded $false -Code $manifestValidation.Code -Detail $manifestValidation.Detail
            }
            try {
                if (-not ((Get-Content -LiteralPath $manifestPath -Raw) | Test-Json -SchemaFile $manifestSchemaPath -ErrorAction Stop)) {
                    return New-DeliveryGoalStateResult -Succeeded $false -Code "SPRINT_EVIDENCE_MANIFEST_SCHEMA_INVALID" -Detail $manifestPath
                }
            }
            catch {
                return New-DeliveryGoalStateResult -Succeeded $false -Code "SPRINT_EVIDENCE_MANIFEST_SCHEMA_INVALID" -Detail $_.Exception.Message
            }
        }

        $validation = Test-DeliveryGoals -ProjectRoot $root -RequireDeliverable:$false
        if ($validation.Status -cne "PASSED") {
            return New-DeliveryGoalStateResult -Succeeded $false -Code "DELIVERY_GOAL_VALIDATION_FAILED" -Detail ((@($validation.Failures | ForEach-Object { "$($_.Code):$($_.Detail)" }) -join ","))
        }
        if ($goal.kind -ceq "PI" -and $NewStatus -ceq "DELIVERABLE") {
            $children = @($goalDocument.goals | Where-Object parent_goal_id -ceq $goal.goal_id)
            if ($children.Count -ne 3 -or @($children | Where-Object status -cne "DELIVERABLE").Count -ne 0) {
                return New-DeliveryGoalStateResult -Succeeded $false -Code "DELIVERY_PI_CHILDREN_NOT_DELIVERABLE" -Detail $goal.goal_id
            }
        }
        $canonicalGoal = @((Get-CanonicalDeliveryGoalBoard -ProjectRoot $root).goals | Where-Object goal_id -ceq $goal.goal_id)
        if ($canonicalGoal.Count -ne 1 -or $canonicalGoal[0].input_digest -cne $goal.input_digest) {
            return New-DeliveryGoalStateResult -Succeeded $false -Code "DELIVERY_GOAL_INPUT_DIGEST_MISMATCH" -Detail $goal.goal_id
        }
        if ($null -eq $candidate) { $candidate = Get-DeliveryGoalGitCandidate -ProjectRoot $root }
        if ($null -eq $candidate) {
            return New-DeliveryGoalStateResult -Succeeded $false -Code "DELIVERY_GOAL_CANDIDATE_COMMIT_INVALID" -Detail $root
        }
        $sourceBindings = Get-DeliveryGoalSourceBindings -ProjectRoot $root -CandidateCommit $candidate.Commit
        if ($null -eq $sourceBindings) {
            return New-DeliveryGoalStateResult -Succeeded $false -Code "DELIVERY_GOAL_SOURCE_CANDIDATE_MISMATCH" -Detail $candidate.Commit
        }
        [object[]]$evidenceBindings = @()
        if ($normalizedEvidenceRefs.Count -gt 0) {
            $evidenceBindings = @(Get-DeliveryGoalEvidenceBindings -ProjectRoot $root -CandidateCommit $candidate.Commit -EvidenceRefs $normalizedEvidenceRefs)
        }
        if ($normalizedEvidenceRefs.Count -gt 0 -and ($evidenceBindings.Count -ne $normalizedEvidenceRefs.Count -or @($evidenceBindings | Where-Object { $null -eq $_ }).Count -gt 0)) {
            return New-DeliveryGoalStateResult -Succeeded $false -Code "DELIVERY_GOAL_EVIDENCE_CANDIDATE_MISMATCH" -Detail ($normalizedEvidenceRefs -join ",")
        }

        $history = @($receiptDocument.state_transition_receipts | Where-Object goal_id -ceq $goal.goal_id)
        $previousReceiptDigest = if ($history.Count -eq 0) { $null } else { $history[-1].receipt_digest }
        $transitionReceipt = New-DeliveryGoalTransitionReceipt -Goal $goal -ExpectedStatus $ExpectedStatus -NewStatus $NewStatus -Actor $Actor -IdempotencyKey $normalizedIdempotencyKey -PayloadDigest $payloadDigest -PreviousReceiptDigest $previousReceiptDigest -Candidate $candidate -SourceBindings $sourceBindings -EvidenceRefs $normalizedEvidenceRefs -EvidenceBindings $evidenceBindings -ChangeReason $ChangeReason
        $receiptDocument.state_transition_receipts = @($receiptDocument.state_transition_receipts) + @($transitionReceipt)
        $resultReceipt = $transitionReceipt

        if ($NewStatus -ceq "DELIVERABLE") {
            if (@(Get-DeliveryGoalActiveDeliverableReceipts -ReceiptDocument $receiptDocument -GoalId $goal.goal_id).Count -ne 0) {
                return New-DeliveryGoalStateResult -Succeeded $false -Code "DELIVERY_GOAL_ACTIVE_RECEIPT_CONFLICT" -Detail $goal.goal_id
            }
            $resultReceipt = New-DeliveryGoalDeliverableReceipt -Goal $goal -TransitionReceipt $transitionReceipt -Candidate $candidate -SourceBindings $sourceBindings -EvidenceBindings $evidenceBindings -EvidenceRefs $normalizedEvidenceRefs -EvidenceManifest $sprintEvidenceManifest
            $receiptDocument.deliverable_receipts = @($receiptDocument.deliverable_receipts) + @($resultReceipt)
        }
        elseif ($NewStatus -ceq "INVALIDATED") {
            $activePriorReceipts = @(Get-DeliveryGoalActiveDeliverableReceipts -ReceiptDocument $receiptDocument -GoalId $goal.goal_id)
            if ($activePriorReceipts.Count -ne 1) {
                return New-DeliveryGoalStateResult -Succeeded $false -Code "DELIVERY_GOAL_PRIOR_RECEIPT_MISSING" -Detail $goal.goal_id
            }
            $resultReceipt = New-DeliveryGoalInvalidationReceipt -Goal $goal -TransitionReceipt $transitionReceipt -PriorReceipt $activePriorReceipts[0] -EvidenceRefs $normalizedEvidenceRefs -ChangeReason $ChangeReason
            $receiptDocument.invalidation_receipts = @($receiptDocument.invalidation_receipts) + @($resultReceipt)
        }

        $goal.status = $NewStatus
        $goal.evidence_refs = $normalizedEvidenceRefs
        $goal.updated_at = [DateTime]::UtcNow.ToString("o")

        if ($goal.kind -ceq "SPRINT" -and $NewStatus -ceq "INVALIDATED") {
            $parentGoal = @($goalDocument.goals | Where-Object goal_id -ceq $goal.parent_goal_id)
            if ($parentGoal.Count -eq 1 -and $parentGoal[0].status -ceq "DELIVERABLE") {
                $parentGoal = $parentGoal[0]
                $parentKey = Get-DeliveryGoalDerivedIdempotencyKey -IdempotencyKey $normalizedIdempotencyKey -GoalId $parentGoal.goal_id
                $parentReason = "Cascade from $($goal.goal_id): $ChangeReason"
                $parentPayloadDigest = Get-DeliveryGoalTransitionPayloadDigest -GoalId $parentGoal.goal_id -ExpectedStatus "DELIVERABLE" -NewStatus "INVALIDATED" -Actor $Actor -EvidenceRefs $normalizedEvidenceRefs -ChangeReason $parentReason
                $parentHistory = @($receiptDocument.state_transition_receipts | Where-Object goal_id -ceq $parentGoal.goal_id)
                $parentPreviousDigest = if ($parentHistory.Count -eq 0) { $null } else { $parentHistory[-1].receipt_digest }
                $parentTransition = New-DeliveryGoalTransitionReceipt -Goal $parentGoal -ExpectedStatus "DELIVERABLE" -NewStatus "INVALIDATED" -Actor $Actor -IdempotencyKey $parentKey -PayloadDigest $parentPayloadDigest -PreviousReceiptDigest $parentPreviousDigest -Candidate $candidate -SourceBindings $sourceBindings -EvidenceRefs $normalizedEvidenceRefs -EvidenceBindings $evidenceBindings -ChangeReason $parentReason
                $parentPriorReceipts = @(Get-DeliveryGoalActiveDeliverableReceipts -ReceiptDocument $receiptDocument -GoalId $parentGoal.goal_id)
                if ($parentPriorReceipts.Count -ne 1) {
                    return New-DeliveryGoalStateResult -Succeeded $false -Code "DELIVERY_GOAL_PARENT_PRIOR_RECEIPT_MISSING" -Detail $parentGoal.goal_id
                }
                $parentInvalidation = New-DeliveryGoalInvalidationReceipt -Goal $parentGoal -TransitionReceipt $parentTransition -PriorReceipt $parentPriorReceipts[0] -EvidenceRefs $normalizedEvidenceRefs -ChangeReason $parentReason
                $receiptDocument.state_transition_receipts = @($receiptDocument.state_transition_receipts) + @($parentTransition)
                $receiptDocument.invalidation_receipts = @($receiptDocument.invalidation_receipts) + @($parentInvalidation)
                $parentGoal.status = "INVALIDATED"
                $parentGoal.evidence_refs = $normalizedEvidenceRefs
                $parentGoal.updated_at = [DateTime]::UtcNow.ToString("o")
            }
        }

        try {
            Write-DeliveryGoalDocumentsTransactionally -ReleaseRoot $releaseRoot -GoalPath $goalPath -GoalDocument $goalDocument -ReceiptPath $receiptPath -ReceiptDocument $receiptDocument
        }
        catch {
            return New-DeliveryGoalStateResult -Succeeded $false -Code "DELIVERY_GOAL_STATE_WRITE_FAILED" -Detail $_.Exception.Message
        }
        return New-DeliveryGoalStateResult -Succeeded $true -Code "DELIVERY_GOAL_STATE_UPDATED" -Detail "$GoalId=$NewStatus" -Receipt $resultReceipt
    }
    finally {
        $stateLock.Dispose()
    }
}

function New-UnifiedDeployValidationResult {
    param(
        [Parameter(Mandatory)] [string] $Status,
        [Parameter(Mandatory)] [string] $Code,
        [Parameter(Mandatory)] [string] $Detail,
        [bool] $DeliveryGoalsReady = $false,
        [bool] $CandidateValid = $false,
        [bool] $ComposeContractValid = $false,
        [bool] $ExecutionReady = $false
    )

    return [pscustomobject]@{
        Status = $Status
        Code = $Code
        Detail = $Detail
        DeliveryGoalsReady = $DeliveryGoalsReady
        CandidateValid = $CandidateValid
        ComposeContractValid = $ComposeContractValid
        ExecutionReady = $ExecutionReady
    }
}

function Get-UnifiedDeployCandidateDigest {
    param([Parameter(Mandatory)] $Candidate)

    $canonical = [ordered]@{}
    foreach ($field in @("candidate_id", "goal_id", "status", "candidate_commit", "schema_head", "schema_digest", "compose_digest", "issued_at")) {
        $canonical[$field] = $Candidate.$field
    }
    foreach ($mapName in @("image_digests", "interface_digests", "config_digests")) {
        $map = [ordered]@{}
        foreach ($property in @($Candidate.$mapName.PSObject.Properties | Sort-Object Name)) {
            $map[$property.Name] = $property.Value
        }
        $canonical[$mapName] = $map
    }
    $canonical.pi_deliverable_bindings = @($Candidate.pi_deliverable_bindings | Sort-Object goal_id | ForEach-Object {
        [ordered]@{ goal_id = $_.goal_id; receipt_id = $_.receipt_id; receipt_digest = $_.receipt_digest; input_digest = $_.input_digest }
    })
    $canonical.artifact_bindings = @($Candidate.artifact_bindings | Sort-Object kind, path | ForEach-Object {
        [ordered]@{ kind = $_.kind; path = $_.path; blob_oid = $_.blob_oid; content_digest = $_.content_digest }
    })
    $bytes = [System.Text.Encoding]::UTF8.GetBytes(($canonical | ConvertTo-Json -Depth 30 -Compress))
    return [Convert]::ToHexString([System.Security.Cryptography.SHA256]::HashData($bytes)).ToLowerInvariant()
}

function Test-UnifiedDeployObject {
    param($Value)

    return $null -ne $Value -and $Value -is [pscustomobject]
}

function Get-UnifiedDeployGitBlobContent {
    param(
        [Parameter(Mandatory)] [string] $ProjectRoot,
        [Parameter(Mandatory)] [string] $Commit,
        [Parameter(Mandatory)] [string] $Path,
        [switch] $RequireWorkingTreeMatch
    )

    $binding = Get-DeliveryGoalGitBlobBinding -ProjectRoot $ProjectRoot -CandidateCommit $Commit -Path $Path -RequireWorkingTreeMatch:$RequireWorkingTreeMatch
    if ($null -eq $binding) { return $null }
    $processInfo = [System.Diagnostics.ProcessStartInfo]::new()
    $processInfo.FileName = "git"
    $processInfo.UseShellExecute = $false
    $processInfo.RedirectStandardOutput = $true
    $processInfo.RedirectStandardError = $true
    foreach ($argument in @("-C", $ProjectRoot, "cat-file", "blob", "${Commit}:$($binding.path)")) { $processInfo.ArgumentList.Add($argument) }
    $process = [System.Diagnostics.Process]::new()
    $process.StartInfo = $processInfo
    $stream = [System.IO.MemoryStream]::new()
    try {
        if (-not $process.Start()) { return $null }
        $process.StandardOutput.BaseStream.CopyTo($stream)
        $errorText = $process.StandardError.ReadToEnd()
        $process.WaitForExit()
        if ($process.ExitCode -ne 0) { return $null }
        $bytes = $stream.ToArray()
        return [pscustomobject]@{
            Path = $binding.path
            BlobOid = $binding.blob_oid
            ContentDigest = [Convert]::ToHexString([System.Security.Cryptography.SHA256]::HashData($bytes)).ToLowerInvariant()
            Text = [System.Text.Encoding]::UTF8.GetString($bytes)
        }
    }
    finally {
        $stream.Dispose()
        $process.Dispose()
    }
}

function Get-UnifiedDeployApprovalPayloadBytes {
    param([Parameter(Mandatory)] $Record)

    $canonical = [ordered]@{}
    foreach ($field in @("approval_id", "role", "approver", "decision", "candidate_id", "candidate_commit", "candidate_digest", "issued_at")) {
        $canonical[$field] = $Record.$field
    }
    return [System.Text.Encoding]::UTF8.GetBytes(($canonical | ConvertTo-Json -Depth 10 -Compress))
}

function Test-UnifiedDeployCommitOnCurrentLineage {
    param(
        [Parameter(Mandatory)] [string] $ProjectRoot,
        [Parameter(Mandatory)] [string] $Commit
    )

    $global:LASTEXITCODE = 0
    & git -C $ProjectRoot cat-file -e "$Commit^{commit}" 2>$null
    if ($global:LASTEXITCODE -ne 0) { return $false }
    & git -C $ProjectRoot merge-base --is-ancestor $Commit HEAD 2>$null
    return $global:LASTEXITCODE -eq 0
}

function Test-UnifiedDeployEvidenceReference {
    param(
        [Parameter(Mandatory)] [string] $ProjectRoot,
        [Parameter(Mandatory)] [string] $CandidateCommit,
        [Parameter(Mandatory)] $Reference
    )

    if ($Reference -is [string]) { return $Reference -cmatch '^sha256:[0-9a-f]{64}$' }
    if (-not (Test-UnifiedDeployObject -Value $Reference)) { return $false }
    if ($Reference.PSObject.Properties.Name -notcontains "path" -or $Reference.PSObject.Properties.Name -notcontains "blob_oid") { return $false }
    $actual = Get-DeliveryGoalGitBlobBinding -ProjectRoot $ProjectRoot -CandidateCommit $CandidateCommit -Path ([string]$Reference.path)
    return $null -ne $actual -and $actual.blob_oid -ceq $Reference.blob_oid
}

function Test-UnifiedDeployCandidate {
    param([Parameter(Mandatory)] [string] $ProjectRoot)

    try { $root = (Resolve-Path -LiteralPath $ProjectRoot).Path }
    catch { return New-UnifiedDeployValidationResult -Status "FAILED" -Code "UNIFIED_DEPLOY_CANDIDATE_INVALID" -Detail $_.Exception.Message }

    $releaseRoot = Join-Path $root "acceptance/release/v1"
    $candidatePath = Join-Path $releaseRoot "unified-deploy-candidate.yaml"
    $candidateSchemaPath = Join-Path $releaseRoot "unified-deploy-candidate.schema.json"
    $receiptPath = Join-Path $releaseRoot "unified-deploy-receipts.yaml"
    $receiptSchemaPath = Join-Path $releaseRoot "unified-deploy-receipts.schema.json"
    $contractPath = Join-Path $root "infra/compose/unified-deploy.contract.yaml"
    foreach ($path in @($candidatePath, $candidateSchemaPath, $receiptPath, $receiptSchemaPath, $contractPath)) {
        if (-not (Test-Path -LiteralPath $path -PathType Leaf)) {
            return New-UnifiedDeployValidationResult -Status "FAILED" -Code "UNIFIED_DEPLOY_CANDIDATE_INVALID" -Detail "missing=$path"
        }
    }

    try {
        $candidateRaw = Get-Content -LiteralPath $candidatePath -Raw
        $receiptRaw = Get-Content -LiteralPath $receiptPath -Raw
        if (-not ($candidateRaw | Test-Json -SchemaFile $candidateSchemaPath -ErrorAction Stop)) { throw "candidate schema validation failed" }
        if (-not ($receiptRaw | Test-Json -SchemaFile $receiptSchemaPath -ErrorAction Stop)) { throw "receipt schema validation failed" }
        $candidateDocument = $candidateRaw | ConvertFrom-Json -DateKind String -ErrorAction Stop
        $receiptDocument = $receiptRaw | ConvertFrom-Json -DateKind String -ErrorAction Stop
        $contractRaw = Get-Content -LiteralPath $contractPath -Raw
        $contract = $contractRaw | ConvertFrom-Json -DateKind String -ErrorAction Stop
    }
    catch {
        return New-UnifiedDeployValidationResult -Status "FAILED" -Code "UNIFIED_DEPLOY_CANDIDATE_INVALID" -Detail $_.Exception.Message
    }

    if (-not (Test-UnifiedDeployObject -Value $candidateDocument) -or -not (Test-UnifiedDeployObject -Value $receiptDocument) -or -not (Test-UnifiedDeployObject -Value $contract)) {
        return New-UnifiedDeployValidationResult -Status "FAILED" -Code "UNIFIED_DEPLOY_CANDIDATE_INVALID" -Detail "candidate, receipt, and Compose contract documents must be objects"
    }
    $contractShapeValid = $false

    if (@($candidateDocument.candidates).Count -ne 1) {
        return New-UnifiedDeployValidationResult -Status "FAILED" -Code "UNIFIED_DEPLOY_CANDIDATE_INVALID" -Detail "exactly one FINAL candidate is required" -ComposeContractValid:$contractShapeValid
    }
    $candidate = @($candidateDocument.candidates)[0]
    $expectedCandidateDigest = Get-UnifiedDeployCandidateDigest -Candidate $candidate
    if ($candidate.candidate_digest -cne $expectedCandidateDigest) {
        return New-UnifiedDeployValidationResult -Status "FAILED" -Code "UNIFIED_DEPLOY_CANDIDATE_INVALID" -Detail "candidate digest mismatch" -ComposeContractValid:$contractShapeValid
    }
    if (-not (Test-UnifiedDeployCommitOnCurrentLineage -ProjectRoot $root -Commit $candidate.candidate_commit)) {
        return New-UnifiedDeployValidationResult -Status "FAILED" -Code "UNIFIED_DEPLOY_CANDIDATE_INVALID" -Detail "candidate commit is unavailable from the current release lineage" -ComposeContractValid:$contractShapeValid
    }
    $artifactKeys = @{}
    $artifactsByKind = @{}
    foreach ($binding in @($candidate.artifact_bindings)) {
        $key = "$($binding.kind)`u{001f}$($binding.path)"
        if ($artifactKeys.ContainsKey($key)) {
            return New-UnifiedDeployValidationResult -Status "FAILED" -Code "UNIFIED_DEPLOY_CANDIDATE_INVALID" -Detail "duplicate artifact binding=$key"
        }
        $artifactKeys[$key] = $true
        if (-not $artifactsByKind.ContainsKey($binding.kind)) { $artifactsByKind[$binding.kind] = @() }
        $actual = Get-UnifiedDeployGitBlobContent -ProjectRoot $root -Commit $candidate.candidate_commit -Path $binding.path -RequireWorkingTreeMatch
        if ($null -eq $actual -or $actual.BlobOid -cne $binding.blob_oid -or $actual.ContentDigest -cne $binding.content_digest) {
            return New-UnifiedDeployValidationResult -Status "FAILED" -Code "UNIFIED_DEPLOY_CANDIDATE_INVALID" -Detail "artifact binding mismatch=$($binding.kind):$($binding.path)"
        }
        $artifactsByKind[$binding.kind] = @($artifactsByKind[$binding.kind]) + @([pscustomobject]@{ Declared = $binding; Actual = $actual })
    }
    $requiredSingletonArtifacts = [ordered]@{
        GOAL_BOARD = "acceptance/release/v1/delivery-goals.yaml"
        DELIVERY_RECEIPTS = "acceptance/release/v1/delivery-receipts.yaml"
        SCHEMA_REGISTRY = "acceptance/release/v1/migration-chain.yaml"
        INTERFACE_REGISTRY = "acceptance/release/v1/interface-registry.yaml"
        COMPOSE_CONTRACT = "infra/compose/unified-deploy.contract.yaml"
        APPROVAL_TRUST = "acceptance/release/v1/unified-deploy-approval-trust.json"
    }
    foreach ($kind in $requiredSingletonArtifacts.Keys) {
        $values = if ($artifactsByKind.ContainsKey($kind)) { @($artifactsByKind[$kind]) } else { @() }
        if ($values.Count -ne 1 -or $values[0].Declared.path -cne $requiredSingletonArtifacts[$kind]) {
            return New-UnifiedDeployValidationResult -Status "FAILED" -Code "UNIFIED_DEPLOY_CANDIDATE_INVALID" -Detail "authoritative artifact binding invalid=$kind"
        }
    }
    if (-not $artifactsByKind.ContainsKey("CONFIG") -or @($artifactsByKind.CONFIG).Count -eq 0) {
        return New-UnifiedDeployValidationResult -Status "FAILED" -Code "UNIFIED_DEPLOY_CANDIDATE_INVALID" -Detail "at least one candidate configuration Git blob is required"
    }

    $interfaceBinding = @($artifactsByKind.INTERFACE_REGISTRY)[0].Declared
    $interfaceProperties = @($candidate.interface_digests.PSObject.Properties)
    if ($interfaceProperties.Count -ne 1 -or $interfaceProperties[0].Name -cne $interfaceBinding.path -or $interfaceProperties[0].Value -cne $interfaceBinding.content_digest) {
        return New-UnifiedDeployValidationResult -Status "FAILED" -Code "UNIFIED_DEPLOY_CANDIDATE_INVALID" -Detail "interface registry Digest is not derived from its candidate Git blob"
    }
    $configBindings = @($artifactsByKind.CONFIG | ForEach-Object { $_.Declared } | Sort-Object path)
    $configProperties = @($candidate.config_digests.PSObject.Properties | Sort-Object Name)
    if ($configBindings.Count -ne $configProperties.Count) {
        return New-UnifiedDeployValidationResult -Status "FAILED" -Code "UNIFIED_DEPLOY_CANDIDATE_INVALID" -Detail "configuration Digest set does not match candidate Git blobs"
    }
    for ($index = 0; $index -lt $configBindings.Count; $index++) {
        if ($configProperties[$index].Name -cne $configBindings[$index].path -or $configProperties[$index].Value -cne $configBindings[$index].content_digest) {
            return New-UnifiedDeployValidationResult -Status "FAILED" -Code "UNIFIED_DEPLOY_CANDIDATE_INVALID" -Detail "configuration Digest is not derived from candidate Git blob=$($configBindings[$index].path)"
        }
    }

    try {
        $candidateGoalDocument = @($artifactsByKind.GOAL_BOARD)[0].Actual.Text | ConvertFrom-Json -DateKind String -ErrorAction Stop
        $candidateReceiptDocument = @($artifactsByKind.DELIVERY_RECEIPTS)[0].Actual.Text | ConvertFrom-Json -DateKind String -ErrorAction Stop
        $schemaRegistry = @($artifactsByKind.SCHEMA_REGISTRY)[0].Actual.Text | ConvertFrom-Json -DateKind String -ErrorAction Stop
        $contract = @($artifactsByKind.COMPOSE_CONTRACT)[0].Actual.Text | ConvertFrom-Json -DateKind String -ErrorAction Stop
        $approvalTrust = @($artifactsByKind.APPROVAL_TRUST)[0].Actual.Text | ConvertFrom-Json -DateKind String -ErrorAction Stop
    }
    catch {
        return New-UnifiedDeployValidationResult -Status "FAILED" -Code "UNIFIED_DEPLOY_CANDIDATE_INVALID" -Detail "candidate authority blob is not a machine-readable object: $($_.Exception.Message)"
    }
    foreach ($document in @($candidateGoalDocument, $candidateReceiptDocument, $schemaRegistry, $contract, $approvalTrust)) {
        if (-not (Test-UnifiedDeployObject -Value $document)) {
            return New-UnifiedDeployValidationResult -Status "FAILED" -Code "UNIFIED_DEPLOY_CANDIDATE_INVALID" -Detail "candidate authority, approval trust, and Compose contract blobs must be objects"
        }
    }
    $schemaBinding = @($artifactsByKind.SCHEMA_REGISTRY)[0].Declared
    if ($candidate.schema_digest -cne $schemaBinding.content_digest -or $schemaRegistry.PSObject.Properties.Name -notcontains "single_head" -or $candidate.schema_head -cne $schemaRegistry.single_head) {
        return New-UnifiedDeployValidationResult -Status "FAILED" -Code "UNIFIED_DEPLOY_CANDIDATE_INVALID" -Detail "schema head or Digest is not derived from the migration registry candidate blob"
    }

    $invalidatedReceiptIds = @{}
    foreach ($invalidation in @($candidateReceiptDocument.invalidation_receipts)) { $invalidatedReceiptIds[$invalidation.prior_receipt_id] = $true }
    foreach ($pi in 0..6) {
        $goalId = "GOAL-PI-$pi"
        $binding = @($candidate.pi_deliverable_bindings | Where-Object goal_id -ceq $goalId)
        $goal = @($candidateGoalDocument.goals | Where-Object goal_id -ceq $goalId)
        $activeReceipts = @($candidateReceiptDocument.deliverable_receipts | Where-Object { $_.goal_id -ceq $goalId -and -not $invalidatedReceiptIds.ContainsKey($_.receipt_id) })
        if ($binding.Count -ne 1 -or $goal.Count -ne 1 -or $goal[0].status -cne "DELIVERABLE" -or $activeReceipts.Count -ne 1) {
            return New-UnifiedDeployValidationResult -Status "FAILED" -Code "UNIFIED_DEPLOY_CANDIDATE_INVALID" -Detail "PI deliverable binding is not active=$goalId"
        }
        $receipt = $activeReceipts[0]
        $receiptDigestValid = $receipt.receipt_digest -ceq (Get-DeliveryGoalReceiptDigest -Receipt $receipt)
        $calculatedReceiptDigest = Get-DeliveryGoalReceiptDigest -Receipt $receipt
        $receiptCandidateValid = Test-DeliveryGoalCandidateBindings -ProjectRoot $root -Receipt $receipt
        if ($binding[0].receipt_id -cne $receipt.receipt_id -or $binding[0].receipt_digest -cne $receipt.receipt_digest -or $binding[0].input_digest -cne $receipt.input_digest -or $goal[0].input_digest -cne $receipt.input_digest -or -not $receiptDigestValid -or -not $receiptCandidateValid) {
            return New-UnifiedDeployValidationResult -Status "FAILED" -Code "UNIFIED_DEPLOY_CANDIDATE_INVALID" -Detail "PI deliverable binding does not resolve to a valid receipt=${goalId}:receipt_digest_valid=${receiptDigestValid}:candidate_bindings_valid=${receiptCandidateValid}:expected=${calculatedReceiptDigest}:actual=$($receipt.receipt_digest)"
        }
    }

    $requiredContractSections = @("services", "networks", "volumes", "bootstrap", "migrations", "seed", "health", "mvp_e2e", "fault_injection", "recovery", "rollback")
    foreach ($propertyName in @("schema_version", "contract_id", "implementation_status", "compose_file") + $requiredContractSections) {
        if ($contract.PSObject.Properties.Name -notcontains $propertyName) {
            return New-UnifiedDeployValidationResult -Status "FAILED" -Code "UNIFIED_DEPLOY_CANDIDATE_INVALID" -Detail "contract section missing=$propertyName"
        }
    }
    foreach ($sectionName in $requiredContractSections) {
        $section = $contract.$sectionName
        if (-not (Test-UnifiedDeployObject -Value $section) -or $section.PSObject.Properties.Name -notcontains "status") {
            return New-UnifiedDeployValidationResult -Status "FAILED" -Code "UNIFIED_DEPLOY_CANDIDATE_INVALID" -Detail "contract section invalid=$sectionName"
        }
    }
    foreach ($sectionName in @("services", "networks", "volumes")) {
        if ($contract.$sectionName.PSObject.Properties.Name -notcontains "required") {
            return New-UnifiedDeployValidationResult -Status "FAILED" -Code "UNIFIED_DEPLOY_CANDIDATE_INVALID" -Detail "contract required set missing=$sectionName"
        }
    }
    $contractShapeValid = $true
    if ($contract.implementation_status -cne "IMPLEMENTED" -or [string]::IsNullOrWhiteSpace([string]$contract.compose_file)) {
        return New-UnifiedDeployValidationResult -Status "FAILED" -Code "UNIFIED_DEPLOY_CANDIDATE_INVALID" -Detail "cumulative Compose implementation is not supplied" -CandidateValid:$true -ComposeContractValid:$contractShapeValid
    }
    foreach ($sectionName in $requiredContractSections) {
        if ($contract.$sectionName.status -cne "IMPLEMENTED") {
            return New-UnifiedDeployValidationResult -Status "FAILED" -Code "UNIFIED_DEPLOY_CANDIDATE_INVALID" -Detail "contract section is not implemented=$sectionName" -CandidateValid:$true -ComposeContractValid:$contractShapeValid
        }
    }
    foreach ($sectionName in @("services", "networks", "volumes")) {
        if (@($contract.$sectionName.required).Count -eq 0) {
            return New-UnifiedDeployValidationResult -Status "FAILED" -Code "UNIFIED_DEPLOY_CANDIDATE_INVALID" -Detail "contract required set is empty=$sectionName" -CandidateValid:$true -ComposeContractValid:$contractShapeValid
        }
    }
    foreach ($sectionName in @("bootstrap", "migrations", "seed", "health", "mvp_e2e", "fault_injection", "recovery", "rollback")) {
        if ($contract.$sectionName.PSObject.Properties.Name -notcontains "command" -or [string]::IsNullOrWhiteSpace([string]$contract.$sectionName.command)) {
            return New-UnifiedDeployValidationResult -Status "FAILED" -Code "UNIFIED_DEPLOY_CANDIDATE_INVALID" -Detail "contract command missing=$sectionName" -CandidateValid:$true -ComposeContractValid:$contractShapeValid
        }
    }

    $composeArtifacts = if ($artifactsByKind.ContainsKey("COMPOSE_FILE")) { @($artifactsByKind.COMPOSE_FILE) } else { @() }
    if ($composeArtifacts.Count -ne 1 -or $composeArtifacts[0].Declared.path -cne ([string]$contract.compose_file)) {
        return New-UnifiedDeployValidationResult -Status "FAILED" -Code "UNIFIED_DEPLOY_CANDIDATE_INVALID" -Detail "canonical Compose path is not bound inside the candidate repository" -CandidateValid:$true -ComposeContractValid:$contractShapeValid
    }
    try { $compose = $composeArtifacts[0].Actual.Text | ConvertFrom-Json -DateKind String -ErrorAction Stop }
    catch { return New-UnifiedDeployValidationResult -Status "FAILED" -Code "UNIFIED_DEPLOY_CANDIDATE_INVALID" -Detail "Compose contract must be machine-readable: $($_.Exception.Message)" -CandidateValid:$true -ComposeContractValid:$contractShapeValid }
    if (-not (Test-UnifiedDeployObject -Value $compose)) {
        return New-UnifiedDeployValidationResult -Status "FAILED" -Code "UNIFIED_DEPLOY_CANDIDATE_INVALID" -Detail "Compose input must be an object" -CandidateValid:$true -ComposeContractValid:$contractShapeValid
    }
    foreach ($sectionName in @("services", "networks", "volumes")) {
        if ($compose.PSObject.Properties.Name -notcontains $sectionName -or $null -eq $compose.$sectionName -or $compose.$sectionName -isnot [pscustomobject]) {
            return New-UnifiedDeployValidationResult -Status "FAILED" -Code "UNIFIED_DEPLOY_CANDIDATE_INVALID" -Detail "Compose section missing=$sectionName" -CandidateValid:$true -ComposeContractValid:$contractShapeValid
        }
    }

    $actualServiceNames = @($compose.services.PSObject.Properties.Name | Sort-Object)
    if ($actualServiceNames.Count -eq 0 -or -not (Test-DeliveryStringArrayEqual -Actual $actualServiceNames -Expected @($candidate.image_digests.PSObject.Properties.Name))) {
        return New-UnifiedDeployValidationResult -Status "FAILED" -Code "UNIFIED_DEPLOY_CANDIDATE_INVALID" -Detail "candidate image set does not match Compose services" -CandidateValid:$true -ComposeContractValid:$contractShapeValid
    }
    foreach ($requiredService in @($contract.services.required)) {
        if ($actualServiceNames -cnotcontains $requiredService) {
            return New-UnifiedDeployValidationResult -Status "FAILED" -Code "UNIFIED_DEPLOY_CANDIDATE_INVALID" -Detail "required Compose service missing=$requiredService" -CandidateValid:$true -ComposeContractValid:$contractShapeValid
        }
    }
    foreach ($serviceName in $actualServiceNames) {
        $service = $compose.services.PSObject.Properties[$serviceName].Value
        if ($null -eq $service -or $service -isnot [pscustomobject] -or $service.PSObject.Properties.Name -notcontains "image" -or [string]$service.image -cnotmatch '@(?<digest>sha256:[0-9a-f]{64})$') {
            return New-UnifiedDeployValidationResult -Status "FAILED" -Code "UNIFIED_DEPLOY_CANDIDATE_INVALID" -Detail "Compose image is not immutable=$serviceName" -CandidateValid:$true -ComposeContractValid:$contractShapeValid
        }
        if ([string]$candidate.image_digests.PSObject.Properties[$serviceName].Value -cne $Matches.digest) {
            return New-UnifiedDeployValidationResult -Status "FAILED" -Code "UNIFIED_DEPLOY_CANDIDATE_INVALID" -Detail "Compose image digest mismatch=$serviceName" -CandidateValid:$true -ComposeContractValid:$contractShapeValid
        }
    }
    foreach ($sectionName in @("networks", "volumes")) {
        $actualNames = @($compose.$sectionName.PSObject.Properties.Name)
        foreach ($requiredName in @($contract.$sectionName.required)) {
            if ($actualNames -cnotcontains $requiredName) {
                return New-UnifiedDeployValidationResult -Status "FAILED" -Code "UNIFIED_DEPLOY_CANDIDATE_INVALID" -Detail "required Compose $sectionName missing=$requiredName" -CandidateValid:$true -ComposeContractValid:$contractShapeValid
            }
        }
    }
    if ($candidate.compose_digest -cne $composeArtifacts[0].Declared.content_digest) {
        return New-UnifiedDeployValidationResult -Status "FAILED" -Code "UNIFIED_DEPLOY_CANDIDATE_INVALID" -Detail "Compose digest mismatch" -CandidateValid:$true -ComposeContractValid:$contractShapeValid
    }

    $requiredRoles = @("product", "architecture", "security", "data", "operations", "release")
    if ($approvalTrust.PSObject.Properties.Name -notcontains "schema_version" -or $approvalTrust.schema_version -cne "1.0" -or $approvalTrust.PSObject.Properties.Name -notcontains "authorities" -or @($approvalTrust.authorities).Count -ne 6 -or @($approvalTrust.PSObject.Properties.Name).Count -ne 2) {
        return New-UnifiedDeployValidationResult -Status "FAILED" -Code "UNIFIED_DEPLOY_CANDIDATE_INVALID" -Detail "trusted approval authority set is invalid" -ComposeContractValid:$contractShapeValid
    }
    $trustedAuthorities = @{}
    $trustedKeyIds = @{}
    $trustedApprovers = @{}
    $trustedPublicKeyInfos = @{}
    $trustedPublicKeyFingerprints = @{}
    foreach ($role in $requiredRoles) {
        $roleAuthorities = @($approvalTrust.authorities | Where-Object role -ceq $role)
        if ($roleAuthorities.Count -ne 1) {
            return New-UnifiedDeployValidationResult -Status "FAILED" -Code "UNIFIED_DEPLOY_CANDIDATE_INVALID" -Detail "trusted approval authority is not unique=$role" -ComposeContractValid:$contractShapeValid
        }
        $authority = $roleAuthorities[0]
        $authorityFields = @("role", "approver", "key_id", "signature_algorithm", "public_key_pem")
        if (-not (Test-UnifiedDeployObject -Value $authority) -or @($authorityFields | Where-Object { $authority.PSObject.Properties.Name -notcontains $_ }).Count -ne 0 -or @($authority.PSObject.Properties.Name).Count -ne $authorityFields.Count -or [string]::IsNullOrWhiteSpace([string]$authority.approver) -or [string]::IsNullOrWhiteSpace([string]$authority.key_id) -or $authority.signature_algorithm -cne "RSA_PSS_SHA256" -or [string]::IsNullOrWhiteSpace([string]$authority.public_key_pem)) {
            return New-UnifiedDeployValidationResult -Status "FAILED" -Code "UNIFIED_DEPLOY_CANDIDATE_INVALID" -Detail "trusted approval authority is malformed=$role" -ComposeContractValid:$contractShapeValid
        }
        if ($trustedKeyIds.ContainsKey($authority.key_id) -or $trustedApprovers.ContainsKey($authority.approver)) {
            return New-UnifiedDeployValidationResult -Status "FAILED" -Code "UNIFIED_DEPLOY_CANDIDATE_INVALID" -Detail "trusted approval authority is reused=$role" -ComposeContractValid:$contractShapeValid
        }
        $publicKeyInfo = $null
        $rsa = $null
        try {
            $publicKeyPem = [string]$authority.public_key_pem
            $publicKeyMatch = [regex]::Match($publicKeyPem, '\A-----BEGIN PUBLIC KEY-----\r?\n(?<base64>[A-Za-z0-9+/=\r\n]+)-----END PUBLIC KEY-----\r?\n?\z')
            if (-not $publicKeyMatch.Success) { throw "must contain exactly one PUBLIC KEY PEM block" }
            $publicKeyInfo = [Convert]::FromBase64String(($publicKeyMatch.Groups["base64"].Value -replace '\s', ''))
            if ($publicKeyInfo.Length -eq 0) { throw "SubjectPublicKeyInfo is empty" }
            $rsa = [System.Security.Cryptography.RSA]::Create()
            $bytesRead = 0
            $rsa.ImportSubjectPublicKeyInfo($publicKeyInfo, [ref]$bytesRead)
            if ($bytesRead -ne $publicKeyInfo.Length) { throw "SubjectPublicKeyInfo has trailing bytes" }
        }
        catch {
            return New-UnifiedDeployValidationResult -Status "FAILED" -Code "UNIFIED_DEPLOY_CANDIDATE_INVALID" -Detail "trusted approval authority public-key PEM is invalid=$role" -ComposeContractValid:$contractShapeValid
        }
        finally {
            if ($null -ne $rsa) { $rsa.Dispose() }
        }
        $publicKeyFingerprint = [Convert]::ToHexString([System.Security.Cryptography.SHA256]::HashData($publicKeyInfo)).ToLowerInvariant()
        if ($trustedPublicKeyFingerprints.ContainsKey($publicKeyFingerprint)) {
            return New-UnifiedDeployValidationResult -Status "FAILED" -Code "UNIFIED_DEPLOY_CANDIDATE_INVALID" -Detail "trusted approval authority public key is reused=$role" -ComposeContractValid:$contractShapeValid
        }
        $trustedAuthorities[$role] = $authority
        $trustedKeyIds[$authority.key_id] = $true
        $trustedApprovers[$authority.approver] = $true
        $trustedPublicKeyInfos[$role] = $publicKeyInfo
        $trustedPublicKeyFingerprints[$publicKeyFingerprint] = $true
    }
    $approvalIds = @{}
    $approvalLocations = @{}
    $approvalSignatures = @{}
    foreach ($role in $requiredRoles) {
        $roleApprovals = @($candidate.approvals | Where-Object role -ceq $role)
        if ($roleApprovals.Count -ne 1) {
            return New-UnifiedDeployValidationResult -Status "FAILED" -Code "UNIFIED_DEPLOY_CANDIDATE_INVALID" -Detail "candidate approval invalid=$role" -ComposeContractValid:$contractShapeValid
        }
        $approval = $roleApprovals[0]
        if (-not (Test-UnifiedDeployCommitOnCurrentLineage -ProjectRoot $root -Commit $approval.approval_commit)) {
            return New-UnifiedDeployValidationResult -Status "FAILED" -Code "UNIFIED_DEPLOY_CANDIDATE_INVALID" -Detail "approval commit is unavailable from the current release lineage=$role" -ComposeContractValid:$contractShapeValid
        }
        & git -C $root merge-base --is-ancestor $candidate.candidate_commit $approval.approval_commit 2>$null
        if ($LASTEXITCODE -ne 0) {
            return New-UnifiedDeployValidationResult -Status "FAILED" -Code "UNIFIED_DEPLOY_CANDIDATE_INVALID" -Detail "approval commit is not descended from candidate=$role" -ComposeContractValid:$contractShapeValid
        }
        $approvalBlob = Get-UnifiedDeployGitBlobContent -ProjectRoot $root -Commit $approval.approval_commit -Path $approval.approval_path
        if ($null -eq $approvalBlob -or $approvalBlob.BlobOid -cne $approval.approval_blob) {
            return New-UnifiedDeployValidationResult -Status "FAILED" -Code "UNIFIED_DEPLOY_CANDIDATE_INVALID" -Detail "approval record binding invalid=$role" -ComposeContractValid:$contractShapeValid
        }
        try { $record = $approvalBlob.Text | ConvertFrom-Json -DateKind String -ErrorAction Stop }
        catch { return New-UnifiedDeployValidationResult -Status "FAILED" -Code "UNIFIED_DEPLOY_CANDIDATE_INVALID" -Detail "approval record is not machine-readable=$role" -ComposeContractValid:$contractShapeValid }
        $recordFields = @("approval_id", "role", "approver", "decision", "candidate_id", "candidate_commit", "candidate_digest", "issued_at", "key_id", "signature_algorithm", "signature")
        if (-not (Test-UnifiedDeployObject -Value $record) -or @($recordFields | Where-Object { $record.PSObject.Properties.Name -notcontains $_ }).Count -ne 0 -or @($record.PSObject.Properties.Name).Count -ne $recordFields.Count -or $record.approval_id -cne $approval.approval_id -or $record.role -cne $role -or $record.decision -cne "APPROVED" -or $record.candidate_id -cne $candidate.candidate_id -or $record.candidate_commit -cne $candidate.candidate_commit -or $record.candidate_digest -cne $candidate.candidate_digest -or [string]::IsNullOrWhiteSpace([string]$record.approver)) {
            return New-UnifiedDeployValidationResult -Status "FAILED" -Code "UNIFIED_DEPLOY_CANDIDATE_INVALID" -Detail "signed approval record invalid=$role" -ComposeContractValid:$contractShapeValid
        }
        $authority = $trustedAuthorities[$role]
        if ($record.approver -cne $authority.approver -or $record.key_id -cne $authority.key_id -or $record.signature_algorithm -cne $authority.signature_algorithm) {
            return New-UnifiedDeployValidationResult -Status "FAILED" -Code "UNIFIED_DEPLOY_CANDIDATE_INVALID" -Detail "trusted approval authority mismatch=$role" -ComposeContractValid:$contractShapeValid
        }
        $signatureValid = $false
        $rsa = $null
        try {
            $signatureBytes = [Convert]::FromBase64String([string]$record.signature)
            $rsa = [System.Security.Cryptography.RSA]::Create()
            $bytesRead = 0
            $rsa.ImportSubjectPublicKeyInfo($trustedPublicKeyInfos[$role], [ref]$bytesRead)
            if ($bytesRead -ne $trustedPublicKeyInfos[$role].Length) { throw "SubjectPublicKeyInfo has trailing bytes" }
            $signatureValid = $rsa.VerifyData(
                (Get-UnifiedDeployApprovalPayloadBytes -Record $record),
                $signatureBytes,
                [System.Security.Cryptography.HashAlgorithmName]::SHA256,
                [System.Security.Cryptography.RSASignaturePadding]::Pss
            )
        }
        catch {
            $signatureValid = $false
        }
        finally {
            if ($null -ne $rsa) { $rsa.Dispose() }
        }
        if (-not $signatureValid) {
            return New-UnifiedDeployValidationResult -Status "FAILED" -Code "UNIFIED_DEPLOY_CANDIDATE_INVALID" -Detail "approval cryptographic signature is invalid=$role" -ComposeContractValid:$contractShapeValid
        }
        $location = "$($approval.approval_commit):$($approval.approval_path):$($approval.approval_blob)"
        if ($approvalIds.ContainsKey($record.approval_id) -or $approvalLocations.ContainsKey($location) -or $approvalSignatures.ContainsKey($record.signature)) {
            return New-UnifiedDeployValidationResult -Status "FAILED" -Code "UNIFIED_DEPLOY_CANDIDATE_INVALID" -Detail "approval record reused=$role" -ComposeContractValid:$contractShapeValid
        }
        $approvalIds[$record.approval_id] = $true
        $approvalLocations[$location] = $true
        $approvalSignatures[$record.signature] = $true
    }

    $unifiedReceiptIds = @{}
    foreach ($receipt in @($receiptDocument.receipts)) {
        if ($unifiedReceiptIds.ContainsKey($receipt.receipt_id)) {
            return New-UnifiedDeployValidationResult -Status "FAILED" -Code "UNIFIED_DEPLOY_CANDIDATE_INVALID" -Detail "duplicate unified deployment receipt=$($receipt.receipt_id)" -CandidateValid:$true -ComposeContractValid:$contractShapeValid
        }
        $unifiedReceiptIds[$receipt.receipt_id] = $true
        if ($receipt.candidate_id -cne $candidate.candidate_id -or $receipt.candidate_digest -cne $candidate.candidate_digest) {
            return New-UnifiedDeployValidationResult -Status "FAILED" -Code "UNIFIED_DEPLOY_CANDIDATE_INVALID" -Detail "unified deployment receipt is unrelated to the final candidate" -CandidateValid:$true -ComposeContractValid:$contractShapeValid
        }
        if ($receipt.receipt_digest -cne (Get-DeliveryGoalReceiptDigest -Receipt $receipt)) {
            return New-UnifiedDeployValidationResult -Status "FAILED" -Code "UNIFIED_DEPLOY_CANDIDATE_INVALID" -Detail "unified deployment receipt Digest mismatch=$($receipt.receipt_id)" -CandidateValid:$true -ComposeContractValid:$contractShapeValid
        }
        foreach ($field in @("local_compose_evidence", "topology_evidence_refs", "recovery_evidence", "rollback_evidence")) {
            foreach ($reference in @($receipt.$field)) {
                if (-not (Test-UnifiedDeployEvidenceReference -ProjectRoot $root -CandidateCommit $candidate.candidate_commit -Reference $reference)) {
                    return New-UnifiedDeployValidationResult -Status "FAILED" -Code "UNIFIED_DEPLOY_CANDIDATE_INVALID" -Detail "unified deployment receipt evidence is mutable or unresolved=$($receipt.receipt_id):$field" -CandidateValid:$true -ComposeContractValid:$contractShapeValid
                }
            }
        }
    }

    return New-UnifiedDeployValidationResult -Status "PASSED" -Code "UNIFIED_DEPLOY_CANDIDATE_VALID" -Detail "final candidate and cumulative Compose contract are ready" -CandidateValid:$true -ComposeContractValid:$true -ExecutionReady:$true
}

function Test-UnifiedDeployReadiness {
    param([Parameter(Mandatory)] [string] $ProjectRoot)

    $deliveryResult = Test-DeliveryGoals -ProjectRoot $ProjectRoot -RequireDeliverable:$true
    if (-not $deliveryResult.UnifiedDeployReady) {
        return New-UnifiedDeployValidationResult -Status "FAILED" -Code "UNIFIED_DEPLOY_NOT_READY" -Detail "all seven PI goals must remain DELIVERABLE with valid receipts"
    }
    $candidateResult = Test-UnifiedDeployCandidate -ProjectRoot $ProjectRoot
    if ($candidateResult.Status -ne "PASSED") {
        return New-UnifiedDeployValidationResult -Status "FAILED" -Code "UNIFIED_DEPLOY_CANDIDATE_INVALID" -Detail $candidateResult.Detail -DeliveryGoalsReady:$true -CandidateValid:$candidateResult.CandidateValid -ComposeContractValid:$candidateResult.ComposeContractValid
    }
    return New-UnifiedDeployValidationResult -Status "PASSED" -Code "UNIFIED_DEPLOY_READY" -Detail "delivery goals and final candidate are ready" -DeliveryGoalsReady:$true -CandidateValid:$true -ComposeContractValid:$true -ExecutionReady:$true
}

Export-ModuleMember -Function New-DeliveryGoalBoard, Test-DeliveryGoals, Set-DeliveryGoalState, Test-UnifiedDeployCandidate, Test-UnifiedDeployReadiness
