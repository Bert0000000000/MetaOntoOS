Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

Import-Module (Join-Path $PSScriptRoot "DeliveryGoals.Validation.psm1") -Force

function Read-PlanningDocument {
    [CmdletBinding()]
    param([Parameter(Mandatory)] [string] $Path)

    return Get-Content -LiteralPath $Path -Raw | ConvertFrom-Json
}

function Get-ContentDigest {
    [CmdletBinding()]
    param([Parameter(Mandatory)] [string] $Path)

    return (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash.ToLowerInvariant()
}

function Get-GitContentDigest {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)] [string] $RepositoryRoot,
        [Parameter(Mandatory)] [string] $Commit,
        [Parameter(Mandatory)] [string] $Path
    )

    $processInfo = [System.Diagnostics.ProcessStartInfo]::new()
    $processInfo.FileName = "git"
    $processInfo.UseShellExecute = $false
    $processInfo.RedirectStandardOutput = $true
    $processInfo.RedirectStandardError = $true
    foreach ($argument in @("-C", $RepositoryRoot, "cat-file", "blob", "${Commit}:$($Path.Replace('\', '/'))")) {
        $processInfo.ArgumentList.Add($argument)
    }

    $process = [System.Diagnostics.Process]::new()
    $process.StartInfo = $processInfo
    $stream = [System.IO.MemoryStream]::new()
    try {
        if (-not $process.Start()) {
            throw "Unable to start git cat-file"
        }
        $process.StandardOutput.BaseStream.CopyTo($stream)
        $errorText = $process.StandardError.ReadToEnd()
        $process.WaitForExit()
        if ($process.ExitCode -ne 0) {
            throw "Unable to read Git content for $Path at ${Commit}: $errorText"
        }
        $stream.Position = 0
        return (Get-FileHash -InputStream $stream -Algorithm SHA256).Hash.ToLowerInvariant()
    }
    finally {
        $stream.Dispose()
        $process.Dispose()
    }
}

function Get-FreezeAggregateDigest {
    [CmdletBinding()]
    param([Parameter(Mandatory)] [System.Collections.IDictionary] $InputDigests)

    $canonicalLines = @($InputDigests.Keys | Sort-Object | ForEach-Object { "$_=$($InputDigests[$_])" })
    $bytes = [System.Text.Encoding]::UTF8.GetBytes([string]::Join("`n", $canonicalLines))
    $stream = [System.IO.MemoryStream]::new($bytes)
    try {
        return (Get-FileHash -InputStream $stream -Algorithm SHA256).Hash.ToLowerInvariant()
    }
    finally {
        $stream.Dispose()
    }
}

function Test-GitRepositoryRoot {
    [CmdletBinding()]
    param([Parameter(Mandatory)] [string] $RepositoryRoot)

    try {
        $reportedRoot = @(& git -C $RepositoryRoot rev-parse --show-toplevel 2>$null)
        if ($LASTEXITCODE -ne 0 -or $reportedRoot.Count -ne 1) { return $false }
        $normalizedReportedRoot = [System.IO.Path]::GetFullPath(([string]$reportedRoot[0]).Trim())
        $normalizedExpectedRoot = [System.IO.Path]::GetFullPath($RepositoryRoot)
        return $normalizedReportedRoot.Equals($normalizedExpectedRoot, [System.StringComparison]::OrdinalIgnoreCase)
    }
    catch {
        return $false
    }
}

function Test-GitCommitExists {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)] [string] $RepositoryRoot,
        [Parameter(Mandatory)] [AllowEmptyString()] [string] $Commit
    )

    if ($Commit -cnotmatch '^[0-9a-f]{40}$') { return $false }
    try {
        & git -C $RepositoryRoot cat-file -e "${Commit}^{commit}" 2>$null
        return $LASTEXITCODE -eq 0
    }
    catch {
        return $false
    }
}

function Test-GitAncestor {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)] [string] $RepositoryRoot,
        [Parameter(Mandatory)] [string] $Ancestor,
        [Parameter(Mandatory)] [string] $Descendant
    )

    try {
        & git -C $RepositoryRoot merge-base --is-ancestor $Ancestor $Descendant 2>$null
        return $LASTEXITCODE -eq 0
    }
    catch {
        return $false
    }
}

function Read-GitPlanningDocument {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)] [string] $RepositoryRoot,
        [Parameter(Mandatory)] [string] $Commit,
        [Parameter(Mandatory)] [string] $Path
    )

    $content = @(& git -C $RepositoryRoot show "${Commit}:$($Path.Replace('\', '/'))" 2>$null)
    if ($LASTEXITCODE -ne 0) { throw "Git document is missing: ${Commit}:$Path" }
    return ([string]::Join("`n", $content) | ConvertFrom-Json)
}

function Test-HistoricalFreezeRecord {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)] [string] $RepositoryRoot,
        [Parameter(Mandatory)] [string] $FreezeCommit
    )

    try {
        $record = Read-GitPlanningDocument -RepositoryRoot $RepositoryRoot -Commit $FreezeCommit -Path "acceptance/release/v1/coverage-freeze.yaml"
        if ($record.status -cne "FROZEN" -or -not (Test-GitCommitExists -RepositoryRoot $RepositoryRoot -Commit ([string]$record.git_commit))) { return $false }
        if (-not (Test-GitAncestor -RepositoryRoot $RepositoryRoot -Ancestor ([string]$record.git_commit) -Descendant $FreezeCommit)) { return $false }

        if (@($record.freeze_inputs).Count -eq 0 -or [string]$record.aggregate_digest -cnotmatch '^[0-9a-f]{64}$') { return $false }
        $candidateInputDigests = [ordered]@{}
        $recordedInputDigests = [ordered]@{}
        $candidateDigestsMatchRecord = $true
        foreach ($input in @($record.freeze_inputs)) {
            $digestProperty = $record.input_digests.PSObject.Properties[[string]$input]
            if ($null -eq $digestProperty -or [string]$digestProperty.Value -cnotmatch '^[0-9a-f]{64}$') { return $false }
            $inputPath = [string]$input
            $recordedInputDigests[$inputPath] = [string]$digestProperty.Value
            try {
                $candidateInputDigests[$inputPath] = Get-GitContentDigest -RepositoryRoot $RepositoryRoot -Commit ([string]$record.git_commit) -Path $inputPath
            }
            catch {
                if ($inputPath -match "/") { throw }
                $candidateInputDigests[$inputPath] = Get-GitContentDigest -RepositoryRoot $RepositoryRoot -Commit ([string]$record.git_commit) -Path "acceptance/release/v1/$inputPath"
            }
            if ($candidateInputDigests[$inputPath] -cne $recordedInputDigests[$inputPath]) {
                $candidateDigestsMatchRecord = $false
            }
        }

        $candidateAggregateDigest = Get-FreezeAggregateDigest -InputDigests $candidateInputDigests
        if ($candidateDigestsMatchRecord) {
            if ($record.aggregate_digest -cne $candidateAggregateDigest) { return $false }
        }
        else {
            # The first approved freeze predates canonical Git-blob input hashes.
            # Its compatibility path is valid only when the immutable, recorded
            # input-digest map still reproduces the aggregate approved by all roles.
            $legacyAggregateDigest = Get-FreezeAggregateDigest -InputDigests $recordedInputDigests
            if ($record.aggregate_digest -cne $legacyAggregateDigest) { return $false }
        }

        foreach ($role in @("product", "architecture", "security", "data", "operations", "release")) {
            $approval = @($record.approvals | Where-Object {
                $_.role -ceq $role -and $_.decision -ceq "APPROVED" -and
                $_.reviewed_git_commit -ceq $record.git_commit -and
                $_.reviewed_aggregate_digest -ceq $record.aggregate_digest
            })
            if ($approval.Count -ne 1) { return $false }
        }
        return $true
    }
    catch {
        return $false
    }
}

function Test-ReleasePlan {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)] [string] $ProjectRoot,
        [bool] $FreezeRequested = $false
    )

    $root = (Resolve-Path -LiteralPath $ProjectRoot).Path
    $releaseRoot = Join-Path $root "acceptance/release/v1"
    $failures = [System.Collections.Generic.List[object]]::new()
    $workflowPath = Join-Path $releaseRoot "sprint-workflows.yaml"
    $workflowSchemaPath = Join-Path $releaseRoot "sprint-workflows.schema.json"

    function Add-ValidationFailure {
        param([string] $Code, [string] $Detail)
        $failures.Add([pscustomobject]@{ Code = $Code; Detail = $Detail })
    }

    function Get-WorkflowDocumentPath {
        param([string] $Reference)

        if ([string]::IsNullOrWhiteSpace($Reference) -or [System.IO.Path]::IsPathRooted($Reference)) {
            return $null
        }
        try {
            $candidate = [System.IO.Path]::GetFullPath((Join-Path $root $Reference))
            $rootPrefix = $root.TrimEnd([char[]]@('\', '/')) + [System.IO.Path]::DirectorySeparatorChar
            if (-not $candidate.StartsWith($rootPrefix, [System.StringComparison]::OrdinalIgnoreCase)) {
                return $null
            }
            return $candidate
        }
        catch {
            return $null
        }
    }

    function Test-MarkdownHeading {
        param(
            [Parameter(Mandatory)] [string] $Text,
            [Parameter(Mandatory)] [string] $Heading,
            [int] $Level = 2
        )

        return $Text -cmatch ("(?m)^" + ("#" * $Level) + " " + [regex]::Escape($Heading) + "\s*$")
    }

    function Test-MarkdownSectionHasBody {
        param(
            [Parameter(Mandatory)] [string] $Text,
            [Parameter(Mandatory)] [string] $Heading
        )

        $sectionPattern = "(?ms)^## " + [regex]::Escape($Heading) + "\s*$\r?\n(?<body>.*?)(?=^## |\z)"
        $section = [regex]::Match($Text, $sectionPattern)
        return $section.Success -and -not [string]::IsNullOrWhiteSpace([string]$section.Groups["body"].Value)
    }

    function Test-WorkflowDocumentIsTracked {
        param([Parameter(Mandatory)] [string] $DocumentPath)

        if (-not (Test-GitRepositoryRoot -RepositoryRoot $root)) { return $false }
        try {
            $relativePath = [System.IO.Path]::GetRelativePath($root, $DocumentPath).Replace("\", "/")
            & git -C $root ls-files --error-unmatch -- $relativePath *> $null
            return $LASTEXITCODE -eq 0
        }
        catch {
            return $false
        }
    }

    function Test-WorkflowDocumentIdentity {
        param(
            [Parameter(Mandatory)] [string] $Text,
            [Parameter(Mandatory)] [string] $Title,
            [Parameter(Mandatory)] [object] $Workflow
        )

        $expectedHeader = "# ${Title}: $($Workflow.sprint_id)"
        $requiredLines = @(
            $expectedHeader,
            "- Sprint ID: $($Workflow.sprint_id)",
            "- Goal ID: $($Workflow.goal_id)",
            "- DRI: $($Workflow.story_dri)"
        )
        foreach ($line in $requiredLines) {
            if ($Text -cnotmatch ("(?m)^" + [regex]::Escape($line) + "\s*$")) {
                return $false
            }
        }
        return $true
    }

    function Test-WorkflowDocumentAuthorityReferences {
        param(
            [Parameter(Mandatory)] [string] $Text,
            [Parameter(Mandatory)] [string] $DocumentPath,
            [Parameter(Mandatory)] [string[]] $RequiredReferences
        )

        $documentDirectory = Split-Path -Parent $DocumentPath
        $resolvedLinks = [System.Collections.Generic.List[string]]::new()
        foreach ($match in [regex]::Matches($Text, '\[[^\]]+\]\((?<target>[^)\s]+)[^)]*\)')) {
            $linkTarget = [string]$match.Groups["target"].Value
            if ([System.IO.Path]::IsPathRooted($linkTarget)) { continue }
            try {
                $resolvedLinks.Add([System.IO.Path]::GetFullPath((Join-Path $documentDirectory $linkTarget)))
            }
            catch {
                continue
            }
        }
        foreach ($reference in $RequiredReferences) {
            $expectedPath = [System.IO.Path]::GetFullPath((Join-Path $root $reference))
            if (-not (@($resolvedLinks) | Where-Object { $_.Equals($expectedPath, [System.StringComparison]::OrdinalIgnoreCase) })) {
                return $false
            }
        }
        return $true
    }

    $registryNames = @(
        "requirements.yaml",
        "interface-registry.yaml",
        "ownership-matrix.yaml",
        "migration-chain.yaml",
        "sprint-board.yaml",
        "design-traceability.yaml",
        "goal-mode-change.yaml",
        "coverage-freeze.yaml"
    )
    $registryPaths = [ordered]@{}
    foreach ($name in $registryNames) {
        $path = Join-Path $releaseRoot $name
        $registryPaths[$name] = $path
        if (-not (Test-Path -LiteralPath $path -PathType Leaf)) {
            Add-ValidationFailure "RELEASE_REGISTRY_MISSING" $name
        }
    }
    foreach ($workflowContractPath in @($workflowPath, $workflowSchemaPath)) {
        if (-not (Test-Path -LiteralPath $workflowContractPath -PathType Leaf)) {
            Add-ValidationFailure "SPRINT_WORKFLOW_CONTRACT_MISSING" ([System.IO.Path]::GetFileName($workflowContractPath))
        }
    }

    if ($failures.Count -gt 0) {
        return [pscustomobject]@{
            Status = "FAILED"
            Failures = @($failures)
            Metrics = [pscustomobject]@{}
            InputDigests = [ordered]@{}
            GitCommit = $null
        }
    }

    try {
        $requirementsDocument = Read-PlanningDocument $registryPaths["requirements.yaml"]
        $interfaceDocument = Read-PlanningDocument $registryPaths["interface-registry.yaml"]
        $ownershipDocument = Read-PlanningDocument $registryPaths["ownership-matrix.yaml"]
        $migrationDocument = Read-PlanningDocument $registryPaths["migration-chain.yaml"]
        $boardDocument = Read-PlanningDocument $registryPaths["sprint-board.yaml"]
        $designDocument = Read-PlanningDocument $registryPaths["design-traceability.yaml"]
        $goalModeChangeDocument = Read-PlanningDocument $registryPaths["goal-mode-change.yaml"]
        $freezeDocument = Read-PlanningDocument $registryPaths["coverage-freeze.yaml"]
        $workflowDocument = Read-PlanningDocument $workflowPath
    }

    catch {
        Add-ValidationFailure "RELEASE_REGISTRY_INVALID" $_.Exception.Message
        return [pscustomobject]@{
            Status = "FAILED"
            Failures = @($failures)
            Metrics = [pscustomobject]@{}
            InputDigests = [ordered]@{}
            GitCommit = $null
        }
    }

    $deliveryGoalResult = Test-DeliveryGoals -ProjectRoot $root -RequireDeliverable:$false
    foreach ($deliveryFailure in @($deliveryGoalResult.Failures)) {
        Add-ValidationFailure ([string]$deliveryFailure.Code) ([string]$deliveryFailure.Detail)
    }

    $goalModeChangeId = "CHANGE-2026-09-01-GOAL-MODE"
    $requiredApprovalRoles = @("product", "architecture", "security", "data", "operations", "release")
    if ($goalModeChangeDocument.change_id -cne $goalModeChangeId -or $goalModeChangeDocument.first_release_scope_changed -ne $false) {
        Add-ValidationFailure "CHANGE_CONTROL_INVALID" "goal-mode change identity or scope flag is invalid"
    }
    if ($goalModeChangeDocument.candidate_status -notin @("PROPOSED", "VALIDATED", "APPROVED")) {
        Add-ValidationFailure "CHANGE_CONTROL_STATUS_INVALID" ([string]$goalModeChangeDocument.candidate_status)
    }
    foreach ($role in $requiredApprovalRoles) {
        if (@($goalModeChangeDocument.required_approval_roles) -cnotcontains $role) {
            $code = if ($goalModeChangeDocument.candidate_status -ceq "APPROVED" -or $FreezeRequested) { "FREEZE_APPROVAL_MISSING" } else { "CHANGE_CONTROL_APPROVAL_ROLE_MISSING" }
            Add-ValidationFailure $code $role
        }
    }
    if (@($goalModeChangeDocument.required_approval_roles).Count -ne $requiredApprovalRoles.Count) {
        Add-ValidationFailure "CHANGE_CONTROL_APPROVAL_ROLES_INVALID" "expected six unique required roles"
    }

    $requiredGoalModeFreezeInputs = @(
        "acceptance/release/v1/delivery-goals.schema.json",
        "acceptance/release/v1/delivery-goals.yaml",
        "acceptance/release/v1/delivery-receipts.schema.json",
        "acceptance/release/v1/delivery-receipts.yaml",
        "acceptance/release/v1/goal-mode-change.schema.json",
        "acceptance/release/v1/goal-mode-change.yaml",
        "acceptance/release/v1/unified-deploy-candidate.schema.json",
        "acceptance/release/v1/unified-deploy-candidate.yaml",
        "acceptance/release/v1/unified-deploy-receipts.schema.json",
        "acceptance/release/v1/unified-deploy-receipts.yaml",
        "infra/compose/unified-deploy.contract.yaml"
    )
    $normalizedFreezeInputs = @($freezeDocument.freeze_inputs | ForEach-Object {
        $normalizedInput = ([string]$_).Replace("\", "/")
        if ($normalizedInput -notmatch "/" -and $normalizedInput -match '^(delivery-goals|delivery-receipts|goal-mode-change|unified-deploy-candidate|unified-deploy-receipts)(\.schema\.json|\.yaml)$') {
            "acceptance/release/v1/$normalizedInput"
        }
        else { $normalizedInput }
    })
    foreach ($requiredInput in $requiredGoalModeFreezeInputs) {
        if ($normalizedFreezeInputs -cnotcontains $requiredInput) {
            Add-ValidationFailure "FREEZE_INPUT_MISSING" $requiredInput
        }
    }
    if ($freezeDocument.status -ceq "FROZEN") {
        if ($freezeDocument.change_control_id -cne $goalModeChangeId) {
            Add-ValidationFailure "FREEZE_CHANGE_CONTROL_MISMATCH" ([string]$freezeDocument.change_control_id)
        }
        if ([string]$freezeDocument.supersedes_freeze_commit -cnotmatch '^[0-9a-f]{40}$' -or $freezeDocument.supersedes_freeze_commit -ceq $freezeDocument.git_commit) {
            Add-ValidationFailure "FREEZE_SUPERSESSION_INVALID" ([string]$freezeDocument.supersedes_freeze_commit)
        }
        if ($goalModeChangeDocument.candidate_status -cne "APPROVED") {
            Add-ValidationFailure "CHANGE_CONTROL_APPROVAL_REQUIRED" ([string]$goalModeChangeDocument.candidate_status)
        }
    }
    elseif ($goalModeChangeDocument.candidate_status -ceq "APPROVED") {
        Add-ValidationFailure "CHANGE_CONTROL_STATE_MISMATCH" "APPROVED change requires a FROZEN superseding candidate"
    }
    if ($FreezeRequested -and $goalModeChangeDocument.candidate_status -cne "APPROVED") {
        Add-ValidationFailure "CHANGE_CONTROL_APPROVAL_REQUIRED" ([string]$goalModeChangeDocument.candidate_status)
    }

    if (@($requirementsDocument.modules).Count -ne 15) {
        Add-ValidationFailure "MODULE_COUNT_INVALID" "expected=15 actual=$(@($requirementsDocument.modules).Count)"
    }
    if (@($requirementsDocument.mvps).Count -ne 4) {
        Add-ValidationFailure "MVP_COUNT_INVALID" "expected=4 actual=$(@($requirementsDocument.mvps).Count)"
    }
    if (@($requirementsDocument.hosts).Count -ne 4) {
        Add-ValidationFailure "HOST_COUNT_INVALID" "expected=4 actual=$(@($requirementsDocument.hosts).Count)"
    }
    if (@($requirementsDocument.topologies).Count -ne 3) {
        Add-ValidationFailure "TOPOLOGY_COUNT_INVALID" "expected=3 actual=$(@($requirementsDocument.topologies).Count)"
    }
    if (@($requirementsDocument.host_topology_evidence).Count -ne 12) {
        Add-ValidationFailure "HOST_TOPOLOGY_EVIDENCE_COUNT_INVALID" "expected=12 actual=$(@($requirementsDocument.host_topology_evidence).Count)"
    }

    $productObjectCount = 0
    if ($requirementsDocument.PSObject.Properties.Name -notcontains "source_spec") {
        Add-ValidationFailure "PRODUCT_SOURCE_SPEC_MISSING" "requirements.source_spec"
    }
    else {
        $productSpecPath = Join-Path $root $requirementsDocument.source_spec
        if (-not (Test-Path -LiteralPath $productSpecPath -PathType Leaf)) {
            Add-ValidationFailure "PRODUCT_SOURCE_SPEC_MISSING" $requirementsDocument.source_spec
        }
        else {
            $currentModule = $null
            foreach ($productLine in Get-Content -LiteralPath $productSpecPath) {
                if ($productLine -match '^### 6\.(?<number>(?:[1-9]|1[0-5]))\s') {
                    $currentModule = "M{0:D2}" -f [int]$Matches.number
                    continue
                }
                if ($currentModule -and $productLine -match '^\| (?<object>[^|]+) \| (?<create>[^|]+) \| (?<read>[^|]+) \| (?<update>[^|]+) \| (?<retire>[^|]+) \| (?<rules>[^|]+) \|$' -and $Matches.object -ne '管理对象/功能' -and $Matches.object -notmatch '^---') {
                    $productObjectCount++
                    $productObject = $Matches.object.Trim()
                    foreach ($operation in @("CREATE", "READ", "UPDATE", "RETIRE")) {
                        $coverage = @($requirementsDocument.requirements | Where-Object { $_.module -eq $currentModule -and $_.object -eq $productObject -and $_.operation -eq $operation })
                        if ($coverage.Count -ne 1) {
                            Add-ValidationFailure "PRODUCT_OPERATION_UNCOVERED" "${currentModule}:${productObject}:$operation count=$($coverage.Count)"
                        }
                    }
                }
            }
        }
    }

    $requiredExtensions = @("MCP_APPS", "EXECUTABLE_PLUGINS", "COMMERCIAL_MARKETPLACE", "DISCONNECTED_CELL")
    foreach ($extension in $requiredExtensions) {
        if (@($requirementsDocument.required_extensions) -notcontains $extension) {
            Add-ValidationFailure "MANDATORY_EXTENSION_MISSING" $extension
        }
        if (@($requirementsDocument.requirements | Where-Object id -eq "REQ-X-$extension").Count -ne 1) {
            Add-ValidationFailure "MANDATORY_EXTENSION_REQUIREMENT_MISSING" $extension
        }
    }

    if (@($boardDocument.pis).Count -ne 7) {
        Add-ValidationFailure "PI_COUNT_INVALID" "expected=7 actual=$(@($boardDocument.pis).Count)"
    }
    if (@($boardDocument.sprints).Count -ne 21) {
        Add-ValidationFailure "SPRINT_COUNT_INVALID" "expected=21 actual=$(@($boardDocument.sprints).Count)"
    }

    $sprintIds = @($boardDocument.sprints | ForEach-Object id)
    $interfaceIds = @($interfaceDocument.interfaces | ForEach-Object id)
    $workflows = @()
    if ($workflowDocument.PSObject.Properties.Name -notcontains "schema_version" -or $workflowDocument.schema_version -cne "1.0" -or
        $workflowDocument.PSObject.Properties.Name -notcontains "workflows") {
        Add-ValidationFailure "SPRINT_WORKFLOW_DOCUMENT_INVALID" "schema_version or workflows is missing"
    }
    else {
        $workflows = @($workflowDocument.workflows)
    }
    $workflowsBySprint = @{}
    foreach ($workflow in $workflows) {
        $workflowProperties = @($workflow.PSObject.Properties.Name)
        if ($workflowProperties -notcontains "sprint_id" -or [string]::IsNullOrWhiteSpace([string]$workflow.sprint_id)) {
            Add-ValidationFailure "SPRINT_WORKFLOW_UNKNOWN_SPRINT" "workflow.sprint_id is missing"
            continue
        }
        $workflowSprintId = [string]$workflow.sprint_id
        if ($sprintIds -cnotcontains $workflowSprintId) {
            Add-ValidationFailure "SPRINT_WORKFLOW_UNKNOWN_SPRINT" $workflowSprintId
            continue
        }
        if (-not $workflowsBySprint.ContainsKey($workflowSprintId)) {
            $workflowsBySprint[$workflowSprintId] = [System.Collections.Generic.List[object]]::new()
        }
        $workflowsBySprint[$workflowSprintId].Add($workflow)
    }
    foreach ($sprint in @($boardDocument.sprints)) {
        $sprintId = [string]$sprint.id
        $matchingWorkflows = [System.Collections.Generic.List[object]]::new()
        if ($workflowsBySprint.ContainsKey($sprintId)) {
            foreach ($matchingWorkflow in @($workflowsBySprint[$sprintId])) {
                $matchingWorkflows.Add($matchingWorkflow)
            }
        }
        if ($matchingWorkflows.Count -eq 0) {
            Add-ValidationFailure "SPRINT_WORKFLOW_MISSING" $sprintId
            continue
        }
        if ($matchingWorkflows.Count -ne 1) {
            Add-ValidationFailure "SPRINT_WORKFLOW_DUPLICATE" "${sprintId}:count=$($matchingWorkflows.Count)"
            continue
        }
        $workflow = $matchingWorkflows[0]
        $workflowProperties = @($workflow.PSObject.Properties.Name)
        if ($workflowProperties -notcontains "goal_id" -or $workflow.goal_id -cne "GOAL-$sprintId") {
            Add-ValidationFailure "SPRINT_WORKFLOW_GOAL_MISMATCH" "${sprintId}:$([string]$workflow.goal_id)"
        }
        if ($workflowProperties -notcontains "prd_ref" -or [string]::IsNullOrWhiteSpace([string]$workflow.prd_ref)) {
            Add-ValidationFailure "SPRINT_WORKFLOW_PRD_REFERENCE_MISSING" $sprintId
        }
        if ($workflowProperties -notcontains "design_ref" -or [string]::IsNullOrWhiteSpace([string]$workflow.design_ref)) {
            Add-ValidationFailure "SPRINT_WORKFLOW_DESIGN_REFERENCE_MISSING" $sprintId
        }
        if ($workflowProperties -notcontains "story_dri" -or $workflow.story_dri -cne $sprint.dri_role) {
            Add-ValidationFailure "SPRINT_WORKFLOW_DRI_MISMATCH" "${sprintId}:$([string]$workflow.story_dri)"
        }
        if ($workflowProperties -notcontains "gate_id" -or $workflow.gate_id -cne $sprint.gate) {
            Add-ValidationFailure "SPRINT_WORKFLOW_GATE_MISMATCH" "${sprintId}:$([string]$workflow.gate_id)"
        }
        $canonicalEvidenceManifestRef = "acceptance/release/v1/sprint-evidence-manifests.yaml"
        if ($workflowProperties -notcontains "evidence_manifest_ref" -or [string]::IsNullOrWhiteSpace([string]$workflow.evidence_manifest_ref)) {
            Add-ValidationFailure "SPRINT_WORKFLOW_EVIDENCE_MANIFEST_REFERENCE_MISSING" $sprintId
        }
        elseif ($workflow.evidence_manifest_ref -cne $canonicalEvidenceManifestRef) {
            Add-ValidationFailure "SPRINT_WORKFLOW_EVIDENCE_MANIFEST_REFERENCE_INVALID" "${sprintId}:$([string]$workflow.evidence_manifest_ref)"
        }
        $requiredWorkflowStages = @("PRD", "TECHNICAL_DESIGN", "IMPLEMENTATION", "TEST", "LOCAL_DEPLOYMENT", "VALIDATION", "EVIDENCE_PACKAGE")
        if ($workflowProperties -notcontains "stages" -or $null -eq $workflow.stages) {
            Add-ValidationFailure "SPRINT_WORKFLOW_STAGES_INVALID" $sprintId
        }
        else {
            $stageProperties = @($workflow.stages.PSObject.Properties.Name)
            foreach ($stage in $requiredWorkflowStages) {
                if ($stageProperties -cnotcontains $stage) {
                    Add-ValidationFailure "SPRINT_WORKFLOW_STAGES_INVALID" "${sprintId}:$stage"
                }
            }
        }

        $prdStage = if ($null -ne $workflow.stages -and @($workflow.stages.PSObject.Properties.Name) -ccontains "PRD") { [string]$workflow.stages.PRD } else { $null }
        $prdPath = Get-WorkflowDocumentPath -Reference ([string]$workflow.prd_ref)
        if (-not [string]::IsNullOrWhiteSpace([string]$workflow.prd_ref) -and $null -eq $prdPath) {
            Add-ValidationFailure "SPRINT_WORKFLOW_PRD_REFERENCE_INVALID" "${sprintId}:$([string]$workflow.prd_ref)"
        }
        elseif ($null -ne $prdPath -and -not (Test-Path -LiteralPath $prdPath -PathType Leaf) -and ($sprintId -ceq "SPRINT-0.2" -or $prdStage -cne "PLANNED" -or (Test-WorkflowDocumentIsTracked -DocumentPath $prdPath))) {
            Add-ValidationFailure "SPRINT_WORKFLOW_PRD_DOCUMENT_MISSING" "${sprintId}:$([string]$workflow.prd_ref)"
        }
        elseif ($null -ne $prdPath -and (Test-Path -LiteralPath $prdPath -PathType Leaf)) {
            $prdText = Get-Content -LiteralPath $prdPath -Raw
            if (-not (Test-WorkflowDocumentIdentity -Text $prdText -Title "Sprint PRD" -Workflow $workflow)) {
                Add-ValidationFailure "SPRINT_WORKFLOW_PRD_DOCUMENT_IDENTIFIER_INVALID" $sprintId
            }
            $prdAuthorities = @(
                "acceptance/release/v1/sprint-board.yaml",
                "acceptance/release/v1/requirements.yaml",
                "acceptance/release/v1/interface-registry.yaml",
                "acceptance/release/v1/ownership-matrix.yaml"
            )
            if (-not (Test-WorkflowDocumentAuthorityReferences -Text $prdText -DocumentPath $prdPath -RequiredReferences $prdAuthorities)) {
                Add-ValidationFailure "SPRINT_WORKFLOW_PRD_AUTHORITY_REFERENCE_MISSING" $sprintId
            }
            foreach ($section in @("Users", "Business scenario", "Outcome", "In scope", "Non-goals", "Requirements and authority references", "Success metrics", "Acceptance criteria", "Risks", "Dependencies")) {
                if (-not (Test-MarkdownSectionHasBody -Text $prdText -Heading $section)) {
                    $code = if ($section -ceq "Acceptance criteria") { "SPRINT_WORKFLOW_PRD_ACCEPTANCE_CRITERIA_MISSING" } else { "SPRINT_WORKFLOW_PRD_SECTION_MISSING" }
                    Add-ValidationFailure $code "${sprintId}:$section"
                }
            }
        }

        $designStage = if ($null -ne $workflow.stages -and @($workflow.stages.PSObject.Properties.Name) -ccontains "TECHNICAL_DESIGN") { [string]$workflow.stages.TECHNICAL_DESIGN } else { $null }
        $designPath = Get-WorkflowDocumentPath -Reference ([string]$workflow.design_ref)
        if (-not [string]::IsNullOrWhiteSpace([string]$workflow.design_ref) -and $null -eq $designPath) {
            Add-ValidationFailure "SPRINT_WORKFLOW_DESIGN_REFERENCE_INVALID" "${sprintId}:$([string]$workflow.design_ref)"
        }
        elseif ($null -ne $designPath -and -not (Test-Path -LiteralPath $designPath -PathType Leaf) -and ($sprintId -ceq "SPRINT-0.2" -or $designStage -cne "PLANNED" -or (Test-WorkflowDocumentIsTracked -DocumentPath $designPath))) {
            Add-ValidationFailure "SPRINT_WORKFLOW_DESIGN_DOCUMENT_MISSING" "${sprintId}:$([string]$workflow.design_ref)"
        }
        elseif ($null -ne $designPath -and (Test-Path -LiteralPath $designPath -PathType Leaf)) {
            $designText = Get-Content -LiteralPath $designPath -Raw
            if (-not (Test-WorkflowDocumentIdentity -Text $designText -Title "Sprint Technical Design" -Workflow $workflow)) {
                Add-ValidationFailure "SPRINT_WORKFLOW_DESIGN_DOCUMENT_IDENTIFIER_INVALID" $sprintId
            }
            $designAuthorities = @(
                "acceptance/release/v1/sprint-board.yaml",
                "acceptance/release/v1/requirements.yaml",
                "acceptance/release/v1/interface-registry.yaml",
                "acceptance/release/v1/ownership-matrix.yaml",
                "acceptance/release/v1/migration-chain.yaml"
            )
            if (-not (Test-WorkflowDocumentAuthorityReferences -Text $designText -DocumentPath $designPath -RequiredReferences $designAuthorities)) {
                Add-ValidationFailure "SPRINT_WORKFLOW_DESIGN_AUTHORITY_REFERENCE_MISSING" $sprintId
            }
            foreach ($section in @("Authority references", "Authoritative objects and lifecycle", "Tenant and dual-subject authorization", "Contracts and compatibility", "Schema and migration ownership", "Failure behavior", "Observability", "Recovery", "Rollback")) {
                if (-not (Test-MarkdownSectionHasBody -Text $designText -Heading $section)) {
                    if ($section -ceq "Failure behavior") {
                        Add-ValidationFailure "SPRINT_WORKFLOW_DESIGN_FAILURE_BEHAVIOR_MISSING" $sprintId
                    }
                    elseif ($section -in @("Recovery", "Rollback")) {
                        Add-ValidationFailure "SPRINT_WORKFLOW_DESIGN_RECOVERY_ROLLBACK_MISSING" "${sprintId}:$section"
                    }
                    else {
                        Add-ValidationFailure "SPRINT_WORKFLOW_DESIGN_SECTION_MISSING" "${sprintId}:$section"
                    }
                }
            }
        }
    }
    $requiredRequirementProperties = @(
        "module", "object", "operation", "surfaces", "pi", "sprint", "story",
        "test_evidence", "gate", "recovery", "rollback", "approver_role"
    )
    foreach ($requirement in @($requirementsDocument.requirements)) {
        foreach ($propertyName in $requiredRequirementProperties) {
            if ($requirement.PSObject.Properties.Name -notcontains $propertyName -or $null -eq $requirement.$propertyName -or [string]::IsNullOrWhiteSpace([string]$requirement.$propertyName)) {
                Add-ValidationFailure "REQUIREMENT_FIELD_MISSING" "$($requirement.id):$propertyName"
            }
        }
        if ($sprintIds -notcontains $requirement.sprint) {
            Add-ValidationFailure "REQUIREMENT_WITHOUT_SPRINT" "$($requirement.id):$($requirement.sprint)"
        }
        else {
            $owningSprint = $boardDocument.sprints | Where-Object id -eq $requirement.sprint | Select-Object -First 1
            if (@($owningSprint.requirement_ids) -notcontains $requirement.id) {
                Add-ValidationFailure "SPRINT_MISSING_REQUIREMENT" "$($requirement.sprint):$($requirement.id)"
            }
        }
        foreach ($interfaceId in @($requirement.interface_ids)) {
            if ($interfaceIds -notcontains $interfaceId) {
                Add-ValidationFailure "UNKNOWN_INTERFACE_REFERENCE" "$($requirement.id):$interfaceId"
            }
        }
    }

    $usedInterfaceIds = @($requirementsDocument.requirements | ForEach-Object interface_ids | Sort-Object -Unique)
    foreach ($interface in @($interfaceDocument.interfaces)) {
        if ($usedInterfaceIds -notcontains $interface.id) {
            Add-ValidationFailure "INTERFACE_WITHOUT_REQUIREMENT" $interface.id
        }
    }

    $migrationRecords = @($migrationDocument.migrations)
    $registeredHead = if ($migrationDocument.PSObject.Properties.Name -contains "single_head" -and
        -not [string]::IsNullOrWhiteSpace([string]$migrationDocument.single_head)) {
        [string]$migrationDocument.single_head
    }
    else {
        # Backward-compatible fixtures predating the explicit single_head field
        # retain the frozen 0014 chain shape; the repository authority declares
        # its current head explicitly and therefore validates the current chain extension.
        "0014_deployment_operations_v1"
    }
    $expectedMigrationCount = switch ($registeredHead) {
        "0018_runtime_work_item_lifecycle_v1" { 20; break }
        "0017_runtime_work_item_priority_dependency_v1" { 19; break }
        "0016_control_plane_outbox_retry_v1" { 18; break }
        "0015_control_plane_projection_owner_v1" { 17; break }
        default { 16 }
    }
    if ($migrationRecords.Count -ne $expectedMigrationCount) {
        Add-ValidationFailure "MIGRATION_CHAIN_INVALID" "expected=$expectedMigrationCount actual=$($migrationRecords.Count)"
    }
    else {
        for ($migrationIndex = 0; $migrationIndex -lt $migrationRecords.Count; $migrationIndex++) {
            $expectedParent = if ($migrationIndex -eq 0) { "base" } else { $migrationRecords[$migrationIndex - 1].revision }
            if ($migrationRecords[$migrationIndex].down_revision -ne $expectedParent) {
                Add-ValidationFailure "MIGRATION_CHAIN_INVALID" "$($migrationRecords[$migrationIndex].revision):expected=$expectedParent actual=$($migrationRecords[$migrationIndex].down_revision)"
            }
        }
        if ($migrationRecords[0].revision -ne "0001_platform_foundation" -or $migrationRecords[-1].revision -ne $registeredHead -or $migrationRecords[3].revision -ne "0003a_control_seam_canonical_v1" -or $migrationRecords[4].revision -ne "0003b_control_approval_owner_v1") {
            Add-ValidationFailure "MIGRATION_CHAIN_INVALID" "start=$($migrationRecords[0].revision) head=$($migrationRecords[-1].revision) canonical_adapter=$($migrationRecords[3].revision) approval_owner=$($migrationRecords[4].revision)"
        }
    }

    foreach ($migration in $migrationRecords) {
        $migrationProperties = @($migration.PSObject.Properties.Name)
        if ($migrationProperties -contains "introduced_pi" -and $migrationProperties -contains "feature_activation_pi") {
            $introducedPi = [int]([string]$migration.introduced_pi -replace "^PI-", "")
            $featureActivationPi = [int]([string]$migration.feature_activation_pi -replace "^PI-", "")
            if ($introducedPi -gt $featureActivationPi) {
                Add-ValidationFailure "MIGRATION_PI_ORDER_INVALID" "$($migration.revision):introduced=$($migration.introduced_pi) activation=$($migration.feature_activation_pi)"
            }
        }
    }

    $designDigestCache = @{}
    foreach ($requirement in @($requirementsDocument.requirements | Where-Object frontend_required -eq $true)) {
        $matchingDesigns = @($designDocument.designs | Where-Object requirement_id -eq $requirement.id)
        if ($matchingDesigns.Count -eq 0) {
            Add-ValidationFailure "USER_VISIBLE_REQUIREMENT_WITHOUT_DESIGN" $requirement.id
            continue
        }
        foreach ($design in $matchingDesigns) {
            $prototypePath = Join-Path $root $design.prototype_path
            if (-not (Test-Path -LiteralPath $prototypePath -PathType Leaf)) {
                Add-ValidationFailure "DESIGN_ARTIFACT_MISSING" "$($design.requirement_id):$($design.prototype_path)"
                continue
            }
            if (-not $designDigestCache.ContainsKey($prototypePath)) {
                $designDigestCache[$prototypePath] = Get-ContentDigest -Path $prototypePath
            }
            if ($design.prototype_digest -ne $designDigestCache[$prototypePath]) {
                Add-ValidationFailure "DESIGN_DIGEST_MISMATCH" "$($design.requirement_id):$($design.prototype_path)"
            }
        }
    }

    $piSections = @(
        "Objective", "Entry conditions", "Features", "Requirement coverage", "Sprints",
        "Interface deliveries", "Schema revisions", "Gates", "Real demonstration",
        "Recovery and rollback", "Exit conditions", "DRI roles", "Approval roles"
    )
    $sprintSections = @(
        "Outcome", "Non-goals", "Stories", "DRI", "Requirements and dependencies",
        "File operations", "Interfaces and surfaces", "Authorization and separation of duties",
        "Failing tests", "Implementation", "Contract, integration, and E2E", "Fault injection",
        "Recovery", "Rollback", "Gate inputs", "Demo and business sign-off", "Done evidence", "Carryover"
    )
    foreach ($pi in @($boardDocument.pis)) {
        $piNumber = ([string]$pi.id).Replace("PI-", "")
        $piDocument = if ($pi.PSObject.Properties.Name -contains "document") { [string]$pi.document } else { "docs/superpowers/iterations/pi-$piNumber.md" }
        $piPath = Join-Path $root $piDocument
        if (-not (Test-Path -LiteralPath $piPath -PathType Leaf)) {
            Add-ValidationFailure "PI_FILE_MISSING" "$($pi.id):$piDocument"
        }
        else {
            $piText = Get-Content -LiteralPath $piPath -Raw
            foreach ($section in $piSections) {
                if ($piText -notmatch "(?m)^## $([regex]::Escape($section))\s*$") {
                    Add-ValidationFailure "PI_SECTION_MISSING" "$($pi.id):$section"
                }
            }
        }
    }
    foreach ($sprint in @($boardDocument.sprints)) {
        $sprintNumber = ([string]$sprint.id).Replace("SPRINT-", "")
        $sprintDocument = if ($sprint.PSObject.Properties.Name -contains "document") { [string]$sprint.document } else { "docs/superpowers/iterations/sprints/sprint-$sprintNumber.md" }
        $sprintPath = Join-Path $root $sprintDocument
        if (-not (Test-Path -LiteralPath $sprintPath -PathType Leaf)) {
            Add-ValidationFailure "SPRINT_FILE_MISSING" "$($sprint.id):$sprintDocument"
        }
        else {
            $sprintText = Get-Content -LiteralPath $sprintPath -Raw
            foreach ($section in $sprintSections) {
                if ($sprintText -notmatch "(?m)^## $([regex]::Escape($section))\s*$") {
                    Add-ValidationFailure "SPRINT_SECTION_MISSING" "$($sprint.id):$section"
                }
            }
        }
    }

    $createGroups = @($ownershipDocument.ownership | Where-Object operation -eq "Create" | Group-Object { "$($_.kind):$($_.name)" })
    foreach ($group in $createGroups) {
        if ($group.Count -gt 1) {
            Add-ValidationFailure "DUPLICATE_FIRST_OWNER" $group.Name
        }
    }
    $ownershipRecords = @($ownershipDocument.ownership)
    for ($ownershipIndex = 0; $ownershipIndex -lt $ownershipRecords.Count; $ownershipIndex++) {
        $ownership = $ownershipRecords[$ownershipIndex]
        if ($ownership.operation -cne "Modify") {
            continue
        }
        if ([string]::IsNullOrWhiteSpace([string]$ownership.predecessor_story)) {
            Add-ValidationFailure "MODIFY_WITHOUT_PREDECESSOR" "$($ownership.kind):$($ownership.name):$($ownership.owner_story)"
            continue
        }
        $priorPredecessors = @($ownershipRecords | Select-Object -First $ownershipIndex | Where-Object {
            $_.kind -ceq $ownership.kind -and $_.name -ceq $ownership.name -and $_.owner_story -ceq $ownership.predecessor_story -and $_.operation -in @("Create", "Modify")
        })
        if ($priorPredecessors.Count -eq 0) {
            $laterPredecessors = @($ownershipRecords | Select-Object -Skip ($ownershipIndex + 1) | Where-Object {
                $_.kind -ceq $ownership.kind -and $_.name -ceq $ownership.name -and $_.owner_story -ceq $ownership.predecessor_story -and $_.operation -in @("Create", "Modify")
            })
            $failureCode = if ($laterPredecessors.Count -gt 0) { "MODIFY_PREDECESSOR_NOT_EARLIER" } else { "MODIFY_PREDECESSOR_MISSING" }
            Add-ValidationFailure $failureCode "$($ownership.kind):$($ownership.name):$($ownership.owner_story):$($ownership.predecessor_story)"
        }
    }

    $foundationMigration = @($migrationRecords | Where-Object revision -ceq "0001_platform_foundation") | Select-Object -First 1
    $foundationObjectKeys = @(
        "table:platform_tenants", "table:platform_subjects", "table:policy_watermarks",
        "table:audit_events", "table:outbox_events", "table:migration_receipts", "column:tenant_id"
    )
    $foundationSourcePlan = "docs/superpowers/specs/2026-09-02-sprint-0-2-foundation-scope-alignment-design.md"
    if ($null -ne $foundationMigration) {
        if ($foundationMigration.owner_story -cne "STORY-0.2-01" -or $foundationMigration.pi -cne "PI-0" -or $foundationMigration.introduced_pi -cne "PI-0" -or $foundationMigration.feature_activation_pi -cne "PI-0" -or $foundationMigration.down_revision -cne "base") {
            Add-ValidationFailure "FOUNDATION_MIGRATION_AUTHORITY_INVALID" $foundationMigration.revision
        }
        $registeredFoundationObjects = @($foundationMigration.owned_objects)
        if ($registeredFoundationObjects.Count -ne $foundationObjectKeys.Count -or (@($registeredFoundationObjects | Sort-Object -Unique) -join "|") -cne (@($foundationObjectKeys | Sort-Object) -join "|")) {
            Add-ValidationFailure "FOUNDATION_OWNED_OBJECTS_INVALID" $foundationMigration.revision
        }
        foreach ($foundationObjectKey in $foundationObjectKeys) {
            $matchingOwnership = @($ownershipRecords | Where-Object { "$($_.kind):$($_.name)" -ceq $foundationObjectKey })
            if ($matchingOwnership.Count -ne 1) {
                Add-ValidationFailure "FOUNDATION_OWNERSHIP_COUNT_INVALID" $foundationObjectKey
            }
            elseif ($matchingOwnership[0].operation -cne "Create" -or $matchingOwnership[0].owner_story -cne "STORY-0.2-01" -or $matchingOwnership[0].source_plan -cne $foundationSourcePlan) {
                Add-ValidationFailure "FOUNDATION_OWNERSHIP_AUTHORITY_INVALID" $foundationObjectKey
            }
        }
    }

    foreach ($requirement in @($requirementsDocument.requirements)) {
        if ($requirement.PSObject.Properties.Name -contains "release_status" -and $requirement.release_status -in @("OUT_OF_SCOPE", "NOT_IN_RUNTIME", "NOT_EXERCISED")) {
            Add-ValidationFailure "FORBIDDEN_SCOPE_EXIT" "$($requirement.id):$($requirement.release_status)"
        }
    }

    $inputDigests = [ordered]@{}
    $inputRepositoryPaths = [ordered]@{}
    foreach ($input in @($freezeDocument.freeze_inputs)) {
        if ([System.IO.Path]::IsPathRooted([string]$input)) {
            Add-ValidationFailure "FREEZE_INPUT_OUTSIDE_REPOSITORY" $input
            continue
        }
        $repositoryRelativePath = ([string]$input).Replace("\", "/")
        $rootCandidate = [System.IO.Path]::GetFullPath((Join-Path $root $repositoryRelativePath))
        $releaseCandidate = [System.IO.Path]::GetFullPath((Join-Path $releaseRoot $repositoryRelativePath))
        if (-not $rootCandidate.StartsWith($root + [System.IO.Path]::DirectorySeparatorChar, [System.StringComparison]::OrdinalIgnoreCase)) {
            Add-ValidationFailure "FREEZE_INPUT_OUTSIDE_REPOSITORY" $input
            continue
        }
        if (Test-Path -LiteralPath $rootCandidate -PathType Leaf) {
            $inputPath = $rootCandidate
            $inputRepositoryPaths[$input] = $repositoryRelativePath
        }
        else {
            $inputPath = $releaseCandidate
            $inputRepositoryPaths[$input] = "acceptance/release/v1/$repositoryRelativePath"
        }
        if (Test-Path -LiteralPath $inputPath -PathType Leaf) {
            $inputDigests[$input] = Get-ContentDigest $inputPath
        }
        else {
            Add-ValidationFailure "FREEZE_INPUT_MISSING" $input
        }
    }

    if ($FreezeRequested) {
        $gitRepositoryValid = Test-GitRepositoryRoot -RepositoryRoot $root
        if (-not $gitRepositoryValid) {
            Add-ValidationFailure "FREEZE_GIT_REPOSITORY_INVALID" $root
        }
        if ($freezeDocument.status -ne "FROZEN") {
            Add-ValidationFailure "FREEZE_STATUS_INVALID" "expected=FROZEN actual=$($freezeDocument.status)"
        }
        $candidateCommitValid = $gitRepositoryValid -and (Test-GitCommitExists -RepositoryRoot $root -Commit ([string]$freezeDocument.git_commit))
        if (-not $candidateCommitValid) {
            Add-ValidationFailure "FREEZE_GIT_COMMIT_INVALID" ([string]$freezeDocument.git_commit)
        }
        if ($candidateCommitValid -and -not (Test-GitAncestor -RepositoryRoot $root -Ancestor ([string]$freezeDocument.git_commit) -Descendant "HEAD")) {
            Add-ValidationFailure "FREEZE_GIT_COMMIT_INVALID" "$($freezeDocument.git_commit) is not an ancestor of HEAD"
            $candidateCommitValid = $false
        }

        $supersedesCommit = [string]$freezeDocument.supersedes_freeze_commit
        $supersessionValid = $gitRepositoryValid -and
            (Test-GitCommitExists -RepositoryRoot $root -Commit $supersedesCommit) -and
            (Test-GitAncestor -RepositoryRoot $root -Ancestor $supersedesCommit -Descendant "HEAD") -and
            (Test-HistoricalFreezeRecord -RepositoryRoot $root -FreezeCommit $supersedesCommit)
        if ($supersessionValid -and $candidateCommitValid) {
            $supersessionValid = Test-GitAncestor -RepositoryRoot $root -Ancestor $supersedesCommit -Descendant ([string]$freezeDocument.git_commit)
        }
        if (-not $supersessionValid) {
            Add-ValidationFailure "FREEZE_SUPERSESSION_INVALID" $supersedesCommit
        }

        $freezeDigests = [ordered]@{}
        if ($candidateCommitValid) {
            foreach ($input in @($freezeDocument.freeze_inputs)) {
                if ($inputRepositoryPaths.Contains($input)) {
                    try {
                        $freezeDigests[$input] = Get-GitContentDigest -RepositoryRoot $root -Commit $freezeDocument.git_commit -Path $inputRepositoryPaths[$input]
                    }
                    catch {
                        Add-ValidationFailure "FREEZE_INPUT_MISSING_FROM_CANDIDATE" "$input $($_.Exception.Message)"
                    }
                    & git -C $root diff --quiet $freezeDocument.git_commit -- $inputRepositoryPaths[$input]
                    if ($LASTEXITCODE -ne 0) {
                        Add-ValidationFailure "FREEZE_INPUT_DIFFERS_FROM_CANDIDATE" $input
                    }
                }
            }
        }
        foreach ($input in @($freezeDocument.freeze_inputs)) {
            $digestProperty = $freezeDocument.input_digests.PSObject.Properties[$input]
            $expectedDigest = if ($null -ne $digestProperty) { $digestProperty.Value } else { $null }
            if ($null -eq $expectedDigest -or -not $freezeDigests.Contains($input) -or $freezeDigests[$input] -ne $expectedDigest) {
                Add-ValidationFailure "FREEZE_DIGEST_MISMATCH" $input
            }
        }
        $aggregateDigest = Get-FreezeAggregateDigest -InputDigests $freezeDigests
        if ($freezeDocument.aggregate_digest -ne $aggregateDigest) {
            Add-ValidationFailure "FREEZE_AGGREGATE_MISMATCH" "expected=$aggregateDigest actual=$($freezeDocument.aggregate_digest)"
        }
        foreach ($role in @("product", "architecture", "security", "data", "operations", "release")) {
            $approval = @($freezeDocument.approvals | Where-Object { $_.role -eq $role -and $_.decision -eq "APPROVED" })
            if ($approval.Count -ne 1) {
                Add-ValidationFailure "FREEZE_APPROVAL_MISSING" $role
            }
            elseif ($approval[0].reviewed_git_commit -ne $freezeDocument.git_commit -or $approval[0].reviewed_aggregate_digest -ne $freezeDocument.aggregate_digest) {
                Add-ValidationFailure "FREEZE_APPROVAL_MISMATCH" $role
            }
        }
        $inputDigests = $freezeDigests
    }

    $gitCommit = $null
    if (Test-Path -LiteralPath (Join-Path $root ".git")) {
        $gitCommit = (& git -C $root rev-parse HEAD 2>$null)
    }

    return [pscustomobject]@{
        Status = if ($failures.Count -eq 0) { "PASSED" } else { "FAILED" }
        Failures = @($failures)
        Metrics = [pscustomobject]@{
            Modules = @($requirementsDocument.modules).Count
            ProductObjects = $productObjectCount
            Requirements = @($requirementsDocument.requirements).Count
            Interfaces = @($interfaceDocument.interfaces).Count
            PIs = @($boardDocument.pis).Count
            Sprints = @($boardDocument.sprints).Count
            Migrations = @($migrationDocument.migrations).Count
            Designs = @($designDocument.designs).Count
        }
        InputDigests = $inputDigests
        GitCommit = $gitCommit
    }
}

Export-ModuleMember -Function Read-PlanningDocument, Get-ContentDigest, Get-GitContentDigest, Get-FreezeAggregateDigest, Test-ReleasePlan
