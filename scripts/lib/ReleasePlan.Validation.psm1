Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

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

function Test-ReleasePlan {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)] [string] $ProjectRoot,
        [bool] $FreezeRequested = $false
    )

    $root = (Resolve-Path -LiteralPath $ProjectRoot).Path
    $releaseRoot = Join-Path $root "acceptance/release/v1"
    $failures = [System.Collections.Generic.List[object]]::new()

    function Add-ValidationFailure {
        param([string] $Code, [string] $Detail)
        $failures.Add([pscustomobject]@{ Code = $Code; Detail = $Detail })
    }

    $registryNames = @(
        "requirements.yaml",
        "interface-registry.yaml",
        "ownership-matrix.yaml",
        "migration-chain.yaml",
        "sprint-board.yaml",
        "design-traceability.yaml",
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
        $freezeDocument = Read-PlanningDocument $registryPaths["coverage-freeze.yaml"]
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
        foreach ($interfaceId in @($requirement.interface_ids)) {
            if ($interfaceIds -notcontains $interfaceId) {
                Add-ValidationFailure "UNKNOWN_INTERFACE_REFERENCE" "$($requirement.id):$interfaceId"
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
    foreach ($ownership in @($ownershipDocument.ownership | Where-Object operation -eq "Modify")) {
        if ([string]::IsNullOrWhiteSpace([string]$ownership.predecessor_story)) {
            Add-ValidationFailure "MODIFY_WITHOUT_PREDECESSOR" "$($ownership.kind):$($ownership.name):$($ownership.owner_story)"
        }
    }

    $markdownRoot = Join-Path $root "docs"
    if (Test-Path -LiteralPath $markdownRoot -PathType Container) {
        foreach ($markdownPath in @(Get-ChildItem -LiteralPath $markdownRoot -Filter "*.md" -File -Recurse | ForEach-Object FullName)) {
            $markdown = Get-Content -LiteralPath $markdownPath -Raw
            if ($markdown -match '(?i)\b(?:OUT_OF_SCOPE|NOT_IN_RUNTIME)\b') {
                Add-ValidationFailure "FORBIDDEN_SCOPE_EXIT" ($markdownPath.Substring($root.Length).TrimStart('\', '/'))
            }
        }
    }

    $inputDigests = [ordered]@{}
    foreach ($input in @($freezeDocument.freeze_inputs)) {
        $inputPath = Join-Path $releaseRoot $input
        if (Test-Path -LiteralPath $inputPath -PathType Leaf) {
            $inputDigests[$input] = Get-ContentDigest $inputPath
        }
        else {
            Add-ValidationFailure "FREEZE_INPUT_MISSING" $input
        }
    }

    if ($FreezeRequested) {
        foreach ($input in @($freezeDocument.freeze_inputs)) {
            $expectedDigest = if ($freezeDocument.input_digests.PSObject.Properties.Name -contains $input) { $freezeDocument.input_digests.$input } else { $null }
            if ($null -eq $expectedDigest -or $inputDigests[$input] -ne $expectedDigest) {
                Add-ValidationFailure "FREEZE_DIGEST_MISMATCH" $input
            }
        }
        foreach ($role in @("product", "architecture", "security", "data", "operations", "release")) {
            $approval = @($freezeDocument.approvals | Where-Object { $_.role -eq $role -and $_.decision -eq "APPROVED" })
            if ($approval.Count -ne 1) {
                Add-ValidationFailure "FREEZE_APPROVAL_MISSING" $role
            }
        }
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

Export-ModuleMember -Function Read-PlanningDocument, Get-ContentDigest, Test-ReleasePlan
