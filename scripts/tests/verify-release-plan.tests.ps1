[CmdletBinding()]
param()

$ErrorActionPreference = "Stop"
$modulePath = Join-Path $PSScriptRoot "..\lib\ReleasePlan.Validation.psm1"
Import-Module $modulePath -Force
$deliveryModulePath = Join-Path $PSScriptRoot "..\lib\DeliveryGoals.Validation.psm1"
Import-Module $deliveryModulePath -Force
$projectRoot = (Resolve-Path (Join-Path $PSScriptRoot "../..")).Path

$script:assertions = 0

function Write-JsonFile {
    param(
        [Parameter(Mandatory)] [string] $Path,
        [Parameter(Mandatory)] [object] $Value
    )

    $directory = Split-Path -Parent $Path
    New-Item -ItemType Directory -Path $directory -Force | Out-Null
    $Value | ConvertTo-Json -Depth 20 | Set-Content -LiteralPath $Path -Encoding utf8
}

function New-ValidFixture {
    param([switch] $FreezeReady)

    $root = Join-Path ([System.IO.Path]::GetTempPath()) ("metaplatform-release-plan-" + [guid]::NewGuid().ToString("N"))
    $releaseRoot = Join-Path $root "acceptance/release/v1"
    $iterationRoot = Join-Path $root "docs/superpowers/iterations"
    $sprintRoot = Join-Path $iterationRoot "sprints"
    $designRoot = Join-Path $root "docs/superpowers/frontend-design"
    $specRoot = Join-Path $root "docs/superpowers/specs"
    $planRoot = Join-Path $root "docs/superpowers/plans"
    New-Item -ItemType Directory -Path $releaseRoot, $sprintRoot, $designRoot, $specRoot, $planRoot -Force | Out-Null

    $productSpecLines = [System.Collections.Generic.List[string]]::new()
    for ($module = 1; $module -le 15; $module++) {
        $productSpecLines.Add("### 6.$module Module $module")
        $productSpecLines.Add("| CoreObject | create | read | update | retire | governed lifecycle |")
    }
    Set-Content -LiteralPath (Join-Path $specRoot "product.md") -Value $productSpecLines -Encoding utf8

    $requirements = [System.Collections.Generic.List[object]]::new()
    $designRecords = [System.Collections.Generic.List[object]]::new()
    for ($module = 1; $module -le 15; $module++) {
        $sprintNumber = (($module - 1) % 6) + 1
        foreach ($operation in @("CREATE", "READ", "UPDATE", "RETIRE")) {
            $requirementId = "REQ-M{0:D2}-CORE-$operation" -f $module
            $requirements.Add([ordered]@{
                id = $requirementId
                module = "M{0:D2}" -f $module
                object = "CoreObject"
                operation = $operation
                surfaces = @("REST", "UI")
                pi = "PI-$sprintNumber"
                sprint = "SPRINT-$sprintNumber.1"
                story = "STORY-$sprintNumber.1-01"
                interface_ids = @("IF-REST-PLATFORM-CORE", "IF-UI-PLATFORM-CORE")
                test_evidence = @("contract", "e2e")
                gate = "GATE-$sprintNumber"
                recovery = "restore-from-checkpoint"
                rollback = "revert-compatible-release"
                approver_role = "product"
                frontend_required = $true
                surface_reason = "user-visible lifecycle"
            })
            $designRecords.Add([ordered]@{
                requirement_id = $requirementId
                sprint_id = "SPRINT-$sprintNumber.1"
                role = "operator"
                journey_id = "JOURNEY-M{0:D2}" -f $module
                screen_or_surface_id = "SCREEN-M{0:D2}" -f $module
                object_states = @("ACTIVE")
                interface_ids = @("IF-REST-PLATFORM-CORE", "IF-UI-PLATFORM-CORE")
                authorization_states = @("AUTHORIZED", "DENIED")
                experience_states = @("EMPTY", "LOADING", "ERROR", "DEGRADED")
                responsive_and_accessibility_checks = @("mobile", "desktop", "wcag-2.2-aa")
                prototype_path = "docs/superpowers/frontend-design/frontend-experience-program.md"
                prototype_digest = "fixture-digest"
                design_approver = "design"
                implementation_tests = @("e2e/design/m{0:D2}" -f $module)
            })
        }
    }

    foreach ($capability in @("MCP_APPS", "EXECUTABLE_PLUGINS", "COMMERCIAL_MARKETPLACE", "DISCONNECTED_CELL")) {
        $requirements.Add([ordered]@{
            id = "REQ-X-$capability"
            module = "CROSS"
            object = $capability
            operation = "GOVERN"
            surfaces = @("REST")
            pi = "PI-6"
            sprint = "SPRINT-6.1"
            story = "STORY-6.1-01"
            interface_ids = @("IF-REST-PLATFORM-CORE")
            test_evidence = @("contract", "e2e", "recovery")
            gate = "GATE-6"
            recovery = "recover-capability"
            rollback = "revoke-capability"
            approver_role = "architecture"
            frontend_required = $false
            surface_reason = "service control record"
        })
    }

    for ($mvp = 1; $mvp -le 4; $mvp++) {
        $requirements.Add([ordered]@{
            id = "REQ-MVP-$mvp-OUTCOME"
            module = "MVP$mvp"
            object = "BusinessOutcome"
            operation = "EXECUTE"
            surfaces = @("REST")
            pi = "PI-$mvp"
            sprint = "SPRINT-$mvp.3"
            story = "STORY-$mvp.3-01"
            interface_ids = @("IF-REST-PLATFORM-CORE")
            test_evidence = @("business-e2e")
            gate = "GATE-$mvp"
            recovery = "restore-business-state"
            rollback = "compensate-action"
            approver_role = "product"
            frontend_required = $false
            surface_reason = "covered by module journey records"
        })
    }

    $hosts = @("Codex", "Claude Code", "DeepSeek Harness", "Hermes")
    $topologies = @("Cloud", "Connected Private", "Disconnected Cell")
    $evidenceSlots = foreach ($hostName in $hosts) {
        foreach ($topologyName in $topologies) {
            [ordered]@{ host = $hostName; topology = $topologyName; gate = "HOST-TOPOLOGY-GATE" }
        }
    }

    Write-JsonFile (Join-Path $releaseRoot "requirements.yaml") ([ordered]@{
        schema_version = "1.0"
        source_spec = "docs/superpowers/specs/product.md"
        modules = 1..15 | ForEach-Object { "M{0:D2}" -f $_ }
        mvps = 1..4 | ForEach-Object { "MVP$_" }
        hosts = $hosts
        topologies = $topologies
        required_extensions = @("MCP_APPS", "EXECUTABLE_PLUGINS", "COMMERCIAL_MARKETPLACE", "DISCONNECTED_CELL")
        host_topology_evidence = @($evidenceSlots)
        requirements = @($requirements)
    })

    Write-JsonFile (Join-Path $releaseRoot "interface-registry.yaml") ([ordered]@{
        schema_version = "1.0"
        interfaces = @(
            [ordered]@{ id = "IF-REST-PLATFORM-CORE"; surface = "REST"; provider = "platform"; consumers = @("frontend", "hosts"); version = "v1"; authorization = "tenant and dual subject"; compatibility = "additive"; contract_test = "contract/core"; e2e = "e2e/core"; rollback = "serve previous compatible version" },
            [ordered]@{ id = "IF-UI-PLATFORM-CORE"; surface = "UI"; provider = "frontend"; consumers = @("users"); version = "v1"; authorization = "authorized projection"; compatibility = "state compatible"; contract_test = "contract/ui"; e2e = "e2e/ui"; rollback = "restore previous assets" }
        )
    })

    Write-JsonFile (Join-Path $releaseRoot "ownership-matrix.yaml") ([ordered]@{
        schema_version = "1.0"
        ownership = @(
            [ordered]@{ kind = "path"; name = "services/core/main.py"; operation = "Create"; owner_story = "STORY-1.1-01"; predecessor_story = $null },
            [ordered]@{ kind = "path"; name = "services/core/main.py"; operation = "Modify"; owner_story = "STORY-2.1-01"; predecessor_story = "STORY-1.1-01" },
            [ordered]@{ kind = "table"; name = "platform_tenants"; operation = "Create"; owner_story = "STORY-0.2-01"; predecessor_story = $null; source_plan = "docs/superpowers/specs/2026-09-02-sprint-0-2-foundation-scope-alignment-design.md" },
            [ordered]@{ kind = "table"; name = "platform_subjects"; operation = "Create"; owner_story = "STORY-0.2-01"; predecessor_story = $null; source_plan = "docs/superpowers/specs/2026-09-02-sprint-0-2-foundation-scope-alignment-design.md" },
            [ordered]@{ kind = "table"; name = "policy_watermarks"; operation = "Create"; owner_story = "STORY-0.2-01"; predecessor_story = $null; source_plan = "docs/superpowers/specs/2026-09-02-sprint-0-2-foundation-scope-alignment-design.md" },
            [ordered]@{ kind = "table"; name = "audit_events"; operation = "Create"; owner_story = "STORY-0.2-01"; predecessor_story = $null; source_plan = "docs/superpowers/specs/2026-09-02-sprint-0-2-foundation-scope-alignment-design.md" },
            [ordered]@{ kind = "table"; name = "outbox_events"; operation = "Create"; owner_story = "STORY-0.2-01"; predecessor_story = $null; source_plan = "docs/superpowers/specs/2026-09-02-sprint-0-2-foundation-scope-alignment-design.md" },
            [ordered]@{ kind = "table"; name = "migration_receipts"; operation = "Create"; owner_story = "STORY-0.2-01"; predecessor_story = $null; source_plan = "docs/superpowers/specs/2026-09-02-sprint-0-2-foundation-scope-alignment-design.md" },
            [ordered]@{ kind = "column"; name = "tenant_id"; operation = "Create"; owner_story = "STORY-0.2-01"; predecessor_story = $null; source_plan = "docs/superpowers/specs/2026-09-02-sprint-0-2-foundation-scope-alignment-design.md" }
        )
    })

    # The additive seam/approval revisions precede 0004 in the single chain.
    $migrationRevisions = @(
        "0001_platform_foundation", "0002_fixture", "0003_fixture",
        "0003a_control_seam_canonical_v1", "0003b_control_approval_owner_v1"
    ) + @(4..13 | ForEach-Object { "{0:D4}_fixture" -f $_ }) + @("0014_deployment_operations_v1")
    $migrationRecords = for ($index = 1; $index -le $migrationRevisions.Count; $index++) {
        $revision = $migrationRevisions[$index - 1]
        $downRevision = if ($index -eq 1) { "base" } else { $migrationRevisions[$index - 2] }
        [ordered]@{
            revision = $revision
            down_revision = $downRevision
            owner_story = if ($index -eq 1) { "STORY-0.2-01" } else { "STORY-1.1-01" }
            pi = if ($index -eq 1) { "PI-0" } else { "PI-1" }
            introduced_pi = if ($index -eq 1) { "PI-0" } else { "PI-1" }
            feature_activation_pi = if ($index -eq 1) { "PI-0" } else { "PI-1" }
            owned_objects = if ($index -eq 1) { @("table:platform_tenants", "table:platform_subjects", "table:policy_watermarks", "table:audit_events", "table:outbox_events", "table:migration_receipts", "column:tenant_id") } else { @() }
            rollback = "downgrade"
            replay = "idempotent"
            compatibility = "expand-contract"
            evidence_slots = @("Cloud", "Connected Private", "Disconnected Cell")
        }
    }
    Write-JsonFile (Join-Path $releaseRoot "migration-chain.yaml") ([ordered]@{ schema_version = "1.0"; migrations = @($migrationRecords) })

    $pis = 0..6 | ForEach-Object { [ordered]@{ id = "PI-$_"; document = "docs/superpowers/iterations/pi-$_.md"; sprint_ids = @("SPRINT-$_.1", "SPRINT-$_.2", "SPRINT-$_.3") } }
    $sprints = foreach ($pi in 0..6) {
        foreach ($ordinal in 1..3) {
            [ordered]@{ id = "SPRINT-$pi.$ordinal"; pi = "PI-$pi"; document = "docs/superpowers/iterations/sprints/sprint-$pi.$ordinal.md"; stories = @("STORY-$pi.$ordinal-01"); requirement_ids = @(); interface_ids = @("IF-REST-PLATFORM-CORE"); design_inputs = @(); gate = "GATE-$pi"; demo = "real target demo"; recovery = "tested recovery"; rollback = "tested rollback"; dri_role = "engineering"; approver_role = "product" }
        }
    }
    foreach ($requirement in $requirements) {
        $sprint = $sprints | Where-Object id -eq $requirement.sprint
        $sprint.requirement_ids += $requirement.id
    }
    Write-JsonFile (Join-Path $releaseRoot "sprint-board.yaml") ([ordered]@{ schema_version = "1.0"; pis = @($pis); sprints = @($sprints) })
    Write-JsonFile (Join-Path $releaseRoot "design-traceability.yaml") ([ordered]@{ schema_version = "1.0"; designs = @($designRecords) })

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
    foreach ($pi in 0..6) {
        $deliverySemantics = "DELIVERABLE is pre-deployment readiness only; it is not Feature Done, PI Exit, deployment, Docker execution, or GA."
        $piContent = @("# PI-$pi") + @($piSections | ForEach-Object { "## $_`nfixture" }) + @(
            "## Delivery goal",
            "- Goal ID: GOAL-PI-$pi",
            "- Child Sprint goals: GOAL-SPRINT-$pi.1, GOAL-SPRINT-$pi.2, GOAL-SPRINT-$pi.3",
            "- PI aggregation: all three child Sprint goals are DELIVERABLE before this PI may become DELIVERABLE.",
            "- $deliverySemantics",
            "- Docker execution: deferred to GOAL-UNIFIED-DEPLOY."
        )
        Set-Content -LiteralPath (Join-Path $iterationRoot "pi-$pi.md") -Value $piContent -Encoding utf8
        foreach ($ordinal in 1..3) {
            $sprintContent = @("# SPRINT-$pi.$ordinal") + @($sprintSections | ForEach-Object { "## $_`nfixture" }) + @(
                "## Delivery goal",
                "- Goal ID: GOAL-SPRINT-$pi.$ordinal",
                "- Source authority: Requirement Traceability Matrix (acceptance/release/v1/requirements.yaml) and Interface Registry (acceptance/release/v1/interface-registry.yaml); sprint assignment is in acceptance/release/v1/sprint-board.yaml.",
                "- Evidence required: current implementation, contract/integration/E2E, security, audit, observability, recovery, rollback, and Gate evidence bound by immutable Digest references.",
                "- Invalidation triggers: source Requirement or Interface changes, evidence expiry or revocation, candidate/Digest drift, failed recovery or rollback, or a Gate failure.",
                "- $deliverySemantics"
            )
            Set-Content -LiteralPath (Join-Path $sprintRoot "sprint-$pi.$ordinal.md") -Value $sprintContent -Encoding utf8
        }
    }
    $governanceLines = @(
        "- Goal Board authority: acceptance/release/v1/delivery-goals.yaml",
        "- $deliverySemantics",
        "- Docker execution is deferred to GOAL-UNIFIED-DEPLOY after all PI goals are DELIVERABLE."
    )
    Set-Content -LiteralPath (Join-Path $specRoot "2026-09-01-metaplatform-agile-delivery-operating-model.md") -Value $governanceLines -Encoding utf8
    Set-Content -LiteralPath (Join-Path $planRoot "2026-09-01-metaplatform-agile-program-delivery.md") -Value $governanceLines -Encoding utf8

    $sourceReleaseRoot = Join-Path $projectRoot "acceptance/release/v1"
    foreach ($schemaName in @("delivery-goals", "delivery-receipts", "goal-mode-change", "sprint-evidence-manifest", "unified-deploy-candidate", "unified-deploy-receipts")) {
        Copy-Item -LiteralPath (Join-Path $sourceReleaseRoot "$schemaName.schema.json") -Destination (Join-Path $releaseRoot "$schemaName.schema.json")
    }
    Copy-Item -LiteralPath (Join-Path $sourceReleaseRoot "sprint-evidence-manifests.yaml") -Destination (Join-Path $releaseRoot "sprint-evidence-manifests.yaml")
    Write-JsonFile (Join-Path $releaseRoot "delivery-receipts.yaml") ([ordered]@{ schema_version = "1.0"; state_transition_receipts = @(); deliverable_receipts = @(); invalidation_receipts = @(); unified_deploy_candidates = @(); unified_deploy_receipts = @() })
    Write-JsonFile (Join-Path $releaseRoot "unified-deploy-candidate.yaml") ([ordered]@{ schema_version = "1.0"; candidates = @() })
    Write-JsonFile (Join-Path $releaseRoot "unified-deploy-receipts.yaml") ([ordered]@{ schema_version = "1.0"; receipts = @() })
    Write-JsonFile (Join-Path $releaseRoot "goal-mode-change.yaml") ([ordered]@{
        schema_version = "1.0"
        change_id = "CHANGE-2026-09-01-GOAL-MODE"
        scope = "DELIVERY_GOVERNANCE"
        source_spec = "docs/superpowers/specs/2026-09-01-metaplatform-goal-mode-incremental-delivery-design.md"
        first_release_scope_changed = $false
        affected_authority_paths = @("acceptance/release/v1/delivery-goals.yaml")
        candidate_status = "APPROVED"
        required_approval_roles = @("product", "architecture", "security", "data", "operations", "release")
    })
    New-DeliveryGoalBoard -ProjectRoot $root -OutputPath (Join-Path $releaseRoot "delivery-goals.yaml") | Out-Null

    $workflowRecords = foreach ($sprint in $sprints) {
        $sprintNumber = ([string]$sprint.id).Replace("SPRINT-", "")
        [ordered]@{
            sprint_id = $sprint.id
            goal_id = "GOAL-$($sprint.id)"
            prd_ref = "docs/superpowers/workflows/sprint-$sprintNumber/prd.md"
            design_ref = "docs/superpowers/workflows/sprint-$sprintNumber/technical-design.md"
            story_dri = $sprint.dri_role
            stages = [ordered]@{
                PRD = "PLANNED"
                TECHNICAL_DESIGN = "PLANNED"
                IMPLEMENTATION = "PLANNED"
                TEST = "PLANNED"
                LOCAL_DEPLOYMENT = "PLANNED"
                VALIDATION = "PLANNED"
                EVIDENCE_PACKAGE = "PLANNED"
            }
            evidence_manifest_ref = "acceptance/release/v1/sprint-evidence-manifests.yaml"
            gate_id = $sprint.gate
        }
    }
    Write-JsonFile (Join-Path $releaseRoot "sprint-workflows.yaml") ([ordered]@{
        schema_version = "1.0"
        workflows = @($workflowRecords)
    })
    Copy-Item -LiteralPath (Join-Path $projectRoot "acceptance/release/v1/sprint-workflows.schema.json") -Destination (Join-Path $releaseRoot "sprint-workflows.schema.json")

    foreach ($workflow in $workflowRecords) {
        $sprintNumber = ([string]$workflow.sprint_id).Replace("SPRINT-", "")
        $workflowDocumentRoot = Join-Path $root "docs/superpowers/workflows/sprint-$sprintNumber"
        New-Item -ItemType Directory -Path $workflowDocumentRoot -Force | Out-Null
        $authorityLinks = @(
            "- [Sprint Board](../../../../acceptance/release/v1/sprint-board.yaml)",
            "- [Requirement Traceability Matrix](../../../../acceptance/release/v1/requirements.yaml)",
            "- [Interface Registry](../../../../acceptance/release/v1/interface-registry.yaml)",
            "- [Ownership Matrix](../../../../acceptance/release/v1/ownership-matrix.yaml)"
        )
        $prdContent = @(
            "# Sprint PRD: $($workflow.sprint_id)",
            "",
            "- Sprint ID: $($workflow.sprint_id)",
            "- Goal ID: $($workflow.goal_id)",
            "- DRI: $($workflow.story_dri)",
            "",
            "## Users",
            "fixture users",
            "",
            "## Business scenario",
            "fixture scenario",
            "",
            "## Outcome",
            "fixture outcome",
            "",
            "## In scope",
            "governed scope only",
            "",
            "## Non-goals",
            "no future scope",
            "",
            "## Requirements and authority references"
        ) + $authorityLinks + @(
            "",
            "## Success metrics",
            "fixture metric",
            "",
            "## Acceptance criteria",
            "fixture acceptance criterion",
            "",
            "## Risks",
            "fixture risk",
            "",
            "## Dependencies",
            "fixture dependency"
        )
        Set-Content -LiteralPath (Join-Path $workflowDocumentRoot "prd.md") -Value $prdContent -Encoding utf8

        $designContent = @(
            "# Sprint Technical Design: $($workflow.sprint_id)",
            "",
            "- Sprint ID: $($workflow.sprint_id)",
            "- Goal ID: $($workflow.goal_id)",
            "- DRI: $($workflow.story_dri)",
            "",
            "## Authority references"
        ) + $authorityLinks + @(
            "- [Migration Chain](../../../../acceptance/release/v1/migration-chain.yaml)",
            "",
            "## Authoritative objects and lifecycle",
            "refer to registered authorities",
            "",
            "## Tenant and dual-subject authorization",
            "tenant and dual-subject authorization fail closed",
            "",
            "## Contracts and compatibility",
            "refer to the Interface Registry",
            "",
            "## Schema and migration ownership",
            "refer to registered ownership and migration authorities",
            "",
            "## Failure behavior",
            "fail closed",
            "",
            "## Observability",
            "record governed evidence",
            "",
            "## Recovery",
            "execute the registered recovery drill",
            "",
            "## Rollback",
            "restore the last compatible immutable package"
        )
        Set-Content -LiteralPath (Join-Path $workflowDocumentRoot "technical-design.md") -Value $designContent -Encoding utf8
    }

    $composeRoot = Join-Path $root "infra/compose"
    New-Item -ItemType Directory -Path $composeRoot -Force | Out-Null
    Copy-Item -LiteralPath (Join-Path $projectRoot "infra/compose/unified-deploy.contract.yaml") -Destination (Join-Path $composeRoot "unified-deploy.contract.yaml")

    $freezeInputs = @(
        "requirements.yaml", "interface-registry.yaml", "ownership-matrix.yaml", "migration-chain.yaml", "sprint-board.yaml", "design-traceability.yaml",
        "delivery-goals.schema.json", "delivery-goals.yaml", "delivery-receipts.schema.json", "delivery-receipts.yaml",
        "goal-mode-change.schema.json", "goal-mode-change.yaml", "unified-deploy-candidate.schema.json", "unified-deploy-candidate.yaml",
        "unified-deploy-receipts.schema.json", "unified-deploy-receipts.yaml", "infra/compose/unified-deploy.contract.yaml"
    )
    $inputDigests = [ordered]@{}
    foreach ($input in $freezeInputs) {
        $candidatePath = Join-Path $root $input
        if (-not (Test-Path -LiteralPath $candidatePath -PathType Leaf)) { $candidatePath = Join-Path $releaseRoot $input }
        $inputDigests[$input] = Get-ContentDigest -Path $candidatePath
    }
    $aggregateDigest = Get-FreezeAggregateDigest -InputDigests $inputDigests
    $approvals = @("product", "architecture", "security", "data", "operations", "release") | ForEach-Object {
        [ordered]@{ role = $_; approver = "fixture-$_"; decision = "APPROVED"; reviewed_git_commit = "1111111111111111111111111111111111111111"; reviewed_aggregate_digest = $aggregateDigest; approved_at = "2026-09-02"; basis = "fixture approval" }
    }
    Write-JsonFile (Join-Path $releaseRoot "coverage-freeze.yaml") ([ordered]@{
        schema_version = "1.0"
        status = "FROZEN"
        git_commit = "1111111111111111111111111111111111111111"
        supersedes_freeze_commit = "2222222222222222222222222222222222222222"
        change_control_id = "CHANGE-2026-09-01-GOAL-MODE"
        freeze_inputs = $freezeInputs
        input_digests = $inputDigests
        aggregate_digest = $aggregateDigest
        approvals = @($approvals)
        reason = "fixture goal-mode freeze"
    })
    Set-Content -LiteralPath (Join-Path $designRoot "frontend-experience-program.md") -Value "# Frontend experience" -Encoding utf8
    $prototypeDigest = Get-ContentDigest -Path (Join-Path $designRoot "frontend-experience-program.md")
    $designPath = Join-Path $releaseRoot "design-traceability.yaml"
    $designValue = Get-Content -LiteralPath $designPath -Raw | ConvertFrom-Json
    foreach ($design in $designValue.designs) {
        $design.prototype_digest = $prototypeDigest
    }
    Write-JsonFile $designPath $designValue
    $freezePath = Join-Path $releaseRoot "coverage-freeze.yaml"
    $freezeValue = Get-Content -LiteralPath $freezePath -Raw | ConvertFrom-Json
    $freezeValue.input_digests.'design-traceability.yaml' = Get-ContentDigest -Path $designPath
    $updatedDigests = [ordered]@{}
    foreach ($input in $freezeInputs) {
        $updatedDigests[$input] = $freezeValue.input_digests.PSObject.Properties[$input].Value
    }
    $freezeValue.aggregate_digest = Get-FreezeAggregateDigest -InputDigests $updatedDigests
    foreach ($approval in $freezeValue.approvals) {
        $approval.reviewed_aggregate_digest = $freezeValue.aggregate_digest
    }
    Write-JsonFile $freezePath $freezeValue

    if ($FreezeReady) {
        & git -C $root init --quiet
        & git -C $root config user.email "fixture@example.invalid"
        & git -C $root config user.name "Fixture"
        & git -C $root add -- .
        & git -C $root commit --quiet -m "historical candidate"
        $historicalCandidate = (& git -C $root rev-parse HEAD).Trim()

        $historicalDigests = [ordered]@{}
        foreach ($input in $freezeInputs) {
            $repositoryPath = if ($input -match "/") { $input } else { "acceptance/release/v1/$input" }
            $historicalDigests[$input] = Get-GitContentDigest -RepositoryRoot $root -Commit $historicalCandidate -Path $repositoryPath
        }
        $historicalAggregate = Get-FreezeAggregateDigest -InputDigests $historicalDigests
        $historicalApprovals = @("product", "architecture", "security", "data", "operations", "release") | ForEach-Object {
            [ordered]@{ role = $_; approver = "historical-$_"; decision = "APPROVED"; reviewed_git_commit = $historicalCandidate; reviewed_aggregate_digest = $historicalAggregate; approved_at = "2026-09-01"; basis = "historical fixture approval" }
        }
        Write-JsonFile $freezePath ([ordered]@{
            schema_version = "1.0"
            status = "FROZEN"
            git_commit = $historicalCandidate
            supersedes_freeze_commit = $null
            change_control_id = $null
            freeze_inputs = $freezeInputs
            input_digests = $historicalDigests
            aggregate_digest = $historicalAggregate
            approvals = @($historicalApprovals)
            reason = "historical fixture freeze"
        })
        & git -C $root add -- acceptance/release/v1/coverage-freeze.yaml
        & git -C $root commit --quiet -m "historical freeze"
        $historicalFreezeCommit = (& git -C $root rev-parse HEAD).Trim()

        & git -C $root commit --quiet --allow-empty -m "goal mode candidate"
        $candidateCommit = (& git -C $root rev-parse HEAD).Trim()
        $candidateDigests = [ordered]@{}
        foreach ($input in $freezeInputs) {
            $repositoryPath = if ($input -match "/") { $input } else { "acceptance/release/v1/$input" }
            $candidateDigests[$input] = Get-GitContentDigest -RepositoryRoot $root -Commit $candidateCommit -Path $repositoryPath
        }
        $candidateAggregate = Get-FreezeAggregateDigest -InputDigests $candidateDigests
        $candidateApprovals = @("product", "architecture", "security", "data", "operations", "release") | ForEach-Object {
            [ordered]@{ role = $_; approver = "fixture-$_"; decision = "APPROVED"; reviewed_git_commit = $candidateCommit; reviewed_aggregate_digest = $candidateAggregate; approved_at = "2026-09-02"; basis = "fixture approval" }
        }
        Write-JsonFile $freezePath ([ordered]@{
            schema_version = "1.0"
            status = "FROZEN"
            git_commit = $candidateCommit
            supersedes_freeze_commit = $historicalFreezeCommit
            change_control_id = "CHANGE-2026-09-01-GOAL-MODE"
            freeze_inputs = $freezeInputs
            input_digests = $candidateDigests
            aggregate_digest = $candidateAggregate
            approvals = @($candidateApprovals)
            reason = "fixture goal-mode freeze"
        })
    }
    return $root
}

function Assert-HasFailure {
    param(
        [Parameter(Mandatory)] [string] $Name,
        [Parameter(Mandatory)] [string] $Expected,
        [Parameter(Mandatory)] [scriptblock] $Mutate,
        [switch] $FreezeRequested
    )

    $root = New-ValidFixture -FreezeReady:$FreezeRequested
    try {
        & $Mutate $root
        $result = Test-ReleasePlan -ProjectRoot $root -FreezeRequested:$FreezeRequested
        $codes = @($result.Failures | ForEach-Object Code)
        if ($codes -notcontains $Expected) {
            throw "ASSERTION_FAILED: $Name expected=$Expected actual=$($codes -join ',')"
        }
        $script:assertions++
    }
    finally {
        Remove-Item -LiteralPath $root -Recurse -Force
    }
}

function Assert-HasNoFailure {
    param(
        [Parameter(Mandatory)] [string] $Name,
        [Parameter(Mandatory)] [scriptblock] $Mutate
    )

    $root = New-ValidFixture
    try {
        & $Mutate $root
        $result = Test-ReleasePlan -ProjectRoot $root
        if ($result.Status -ne "PASSED" -or @($result.Failures).Count -ne 0) {
            throw "ASSERTION_FAILED: $Name expected=PASSED actual=$($result.Failures | ConvertTo-Json -Compress)"
        }
        $script:assertions++
    }
    finally {
        Remove-Item -LiteralPath $root -Recurse -Force
    }
}

function Initialize-TrackedSprint01WorkflowDocuments {
    param([Parameter(Mandatory)] [string] $Root)

    & git -C $Root init --quiet
    & git -C $Root config user.email "fixture@example.invalid"
    & git -C $Root config user.name "Fixture"
    & git -C $Root add -- docs/superpowers/workflows/sprint-0.1
    & git -C $Root commit --quiet -m "track current Sprint workflow documents"
}

function Assert-HasTrackedWorkflowDocumentFailure {
    param(
        [Parameter(Mandatory)] [string] $Name,
        [Parameter(Mandatory)] [string] $Expected,
        [Parameter(Mandatory)] [scriptblock] $Mutate
    )

    $root = New-ValidFixture
    try {
        Initialize-TrackedSprint01WorkflowDocuments -Root $root
        & $Mutate $root
        $result = Test-ReleasePlan -ProjectRoot $root
        $codes = @($result.Failures | ForEach-Object Code)
        if ($codes -notcontains $Expected) {
            throw "ASSERTION_FAILED: $Name expected=$Expected actual=$($codes -join ',')"
        }
        $script:assertions++
    }
    finally {
        Remove-Item -LiteralPath $root -Recurse -Force
    }
}

function Assert-ReleaseSchemaFailure {
    param(
        [Parameter(Mandatory)] [string] $Name,
        [Parameter(Mandatory)] [scriptblock] $Mutate
    )

    $root = Join-Path ([System.IO.Path]::GetTempPath()) ("metaplatform-release-schema-" + [guid]::NewGuid().ToString("N"))
    try {
        New-Item -ItemType Directory -Path $root -Force | Out-Null
        foreach ($sourceName in @("acceptance", "docs", "infra", "scripts")) {
            Copy-Item -LiteralPath (Join-Path $projectRoot $sourceName) -Destination (Join-Path $root $sourceName) -Recurse -Force
        }
        & $Mutate $root
        $output = @(& pwsh -NoProfile -File (Join-Path $root "scripts/verify-release-plan.ps1") 2>&1)
        if ($LASTEXITCODE -eq 0 -or ([string]::Join("`n", $output) -notmatch "RELEASE_SCHEMA_INVALID: sprint-workflows")) {
            throw "ASSERTION_FAILED: $Name expected=RELEASE_SCHEMA_INVALID actual=$($output -join ' | ')"
        }
        $script:assertions++
    }
    finally {
        Remove-Item -LiteralPath $root -Recurse -Force
    }
}

$positiveRoot = New-ValidFixture
try {
    $positive = Test-ReleasePlan -ProjectRoot $positiveRoot
    if ($positive.Status -ne "PASSED" -or @($positive.Failures).Count -ne 0) {
        throw "ASSERTION_FAILED: valid fixture should pass: $($positive.Failures | ConvertTo-Json -Compress)"
    }
    $script:assertions++
}
finally {
    Remove-Item -LiteralPath $positiveRoot -Recurse -Force
}

$positiveFreezeRoot = New-ValidFixture -FreezeReady
try {
    $positiveFreeze = Test-ReleasePlan -ProjectRoot $positiveFreezeRoot -FreezeRequested:$true
    if ($positiveFreeze.Status -ne "PASSED" -or @($positiveFreeze.Failures).Count -ne 0) {
        throw "ASSERTION_FAILED: valid freeze fixture should pass: $($positiveFreeze.Failures | ConvertTo-Json -Compress)"
    }
    $script:assertions++
}
finally {
    Remove-Item -LiteralPath $positiveFreezeRoot -Recurse -Force
}

Assert-HasFailure -Name "missing sprint" -Expected "SPRINT_FILE_MISSING" -Mutate {
    param($root)
    Remove-Item -LiteralPath (Join-Path $root "docs/superpowers/iterations/sprints/sprint-6.3.md")
}
Assert-HasFailure -Name "orphan requirement" -Expected "REQUIREMENT_WITHOUT_SPRINT" -Mutate {
    param($root)
    $path = Join-Path $root "acceptance/release/v1/requirements.yaml"
    $value = Get-Content -LiteralPath $path -Raw | ConvertFrom-Json
    $value.requirements[0].sprint = "SPRINT-9.9"
    Write-JsonFile $path $value
}
Assert-HasFailure -Name "unknown interface" -Expected "UNKNOWN_INTERFACE_REFERENCE" -Mutate {
    param($root)
    $path = Join-Path $root "acceptance/release/v1/requirements.yaml"
    $value = Get-Content -LiteralPath $path -Raw | ConvertFrom-Json
    $value.requirements[0].interface_ids = @("IF-REST-UNKNOWN-MISSING")
    Write-JsonFile $path $value
}
Assert-HasFailure -Name "duplicate owner" -Expected "DUPLICATE_FIRST_OWNER" -Mutate {
    param($root)
    $path = Join-Path $root "acceptance/release/v1/ownership-matrix.yaml"
    $value = Get-Content -LiteralPath $path -Raw | ConvertFrom-Json
    $value.ownership += [pscustomobject]@{ kind = "path"; name = "services/core/main.py"; operation = "Create"; owner_story = "STORY-2.1-01"; predecessor_story = $null }
    Write-JsonFile $path $value
}
Assert-HasFailure -Name "modify before create" -Expected "MODIFY_WITHOUT_PREDECESSOR" -Mutate {
    param($root)
    $path = Join-Path $root "acceptance/release/v1/ownership-matrix.yaml"
    $value = Get-Content -LiteralPath $path -Raw | ConvertFrom-Json
    $value.ownership[1].predecessor_story = $null
    Write-JsonFile $path $value
}
Assert-HasFailure -Name "modify owner must reference a create or modify predecessor for the same resource" -Expected "MODIFY_PREDECESSOR_MISSING" -Mutate {
    param($root)
    $path = Join-Path $root "acceptance/release/v1/ownership-matrix.yaml"
    $value = Get-Content -LiteralPath $path -Raw | ConvertFrom-Json
    $value.ownership[1].predecessor_story = "STORY-3.1-01"
    Write-JsonFile $path $value
}
Assert-HasFailure -Name "modify predecessor must appear before the successor modification" -Expected "MODIFY_PREDECESSOR_NOT_EARLIER" -Mutate {
    param($root)
    $path = Join-Path $root "acceptance/release/v1/ownership-matrix.yaml"
    $value = Get-Content -LiteralPath $path -Raw | ConvertFrom-Json
    $value.ownership = @($value.ownership[1], $value.ownership[0]) + @($value.ownership | Select-Object -Skip 2)
    Write-JsonFile $path $value
}
Assert-HasFailure -Name "foundation objects must have one ownership record each" -Expected "FOUNDATION_OWNERSHIP_COUNT_INVALID" -Mutate {
    param($root)
    $path = Join-Path $root "acceptance/release/v1/ownership-matrix.yaml"
    $value = Get-Content -LiteralPath $path -Raw | ConvertFrom-Json
    $value.ownership += [pscustomobject]@{ kind = "table"; name = "platform_tenants"; operation = "Modify"; owner_story = "STORY-1.1-01"; predecessor_story = "STORY-0.2-01" }
    Write-JsonFile $path $value
}
Assert-HasFailure -Name "foundation object owner cannot drift from Sprint 0.2" -Expected "FOUNDATION_OWNERSHIP_AUTHORITY_INVALID" -Mutate {
    param($root)
    $path = Join-Path $root "acceptance/release/v1/ownership-matrix.yaml"
    $value = Get-Content -LiteralPath $path -Raw | ConvertFrom-Json
    ($value.ownership | Where-Object { $_.kind -eq "table" -and $_.name -eq "platform_tenants" }).owner_story = "STORY-0.3-01"
    Write-JsonFile $path $value
}
Assert-HasFailure -Name "foundation object must be a Create authority" -Expected "FOUNDATION_OWNERSHIP_AUTHORITY_INVALID" -Mutate {
    param($root)
    $path = Join-Path $root "acceptance/release/v1/ownership-matrix.yaml"
    $value = Get-Content -LiteralPath $path -Raw | ConvertFrom-Json
    ($value.ownership | Where-Object { $_.kind -eq "table" -and $_.name -eq "platform_tenants" }).operation = "Modify"
    Write-JsonFile $path $value
}
Assert-HasFailure -Name "foundation object source plan cannot drift from approved scope alignment" -Expected "FOUNDATION_OWNERSHIP_AUTHORITY_INVALID" -Mutate {
    param($root)
    $path = Join-Path $root "acceptance/release/v1/ownership-matrix.yaml"
    $value = Get-Content -LiteralPath $path -Raw | ConvertFrom-Json
    ($value.ownership | Where-Object { $_.kind -eq "table" -and $_.name -eq "platform_tenants" }).source_plan = "docs/superpowers/plans/unapproved.md"
    Write-JsonFile $path $value
}
Assert-HasFailure -Name "foundation revision must descend from base" -Expected "MIGRATION_CHAIN_INVALID" -Mutate {
    param($root)
    $path = Join-Path $root "acceptance/release/v1/migration-chain.yaml"
    $value = Get-Content -LiteralPath $path -Raw | ConvertFrom-Json
    $value.migrations[0].down_revision = "0000_unregistered"
    Write-JsonFile $path $value
}
Assert-HasFailure -Name "foundation migration owner cannot drift from Sprint 0.2" -Expected "FOUNDATION_MIGRATION_AUTHORITY_INVALID" -Mutate {
    param($root)
    $path = Join-Path $root "acceptance/release/v1/migration-chain.yaml"
    $value = Get-Content -LiteralPath $path -Raw | ConvertFrom-Json
    $value.migrations[0].owner_story = "STORY-0.3-01"
    Write-JsonFile $path $value
}
Assert-HasFailure -Name "foundation migration PI cannot drift from PI-0" -Expected "FOUNDATION_MIGRATION_AUTHORITY_INVALID" -Mutate {
    param($root)
    $path = Join-Path $root "acceptance/release/v1/migration-chain.yaml"
    $value = Get-Content -LiteralPath $path -Raw | ConvertFrom-Json
    $value.migrations[0].pi = "PI-1"
    Write-JsonFile $path $value
}
Assert-HasFailure -Name "foundation migration introduced PI cannot drift from PI-0" -Expected "FOUNDATION_MIGRATION_AUTHORITY_INVALID" -Mutate {
    param($root)
    $path = Join-Path $root "acceptance/release/v1/migration-chain.yaml"
    $value = Get-Content -LiteralPath $path -Raw | ConvertFrom-Json
    $value.migrations[0].introduced_pi = "PI-1"
    Write-JsonFile $path $value
}
Assert-HasFailure -Name "foundation migration feature activation PI cannot drift from PI-0" -Expected "FOUNDATION_MIGRATION_AUTHORITY_INVALID" -Mutate {
    param($root)
    $path = Join-Path $root "acceptance/release/v1/migration-chain.yaml"
    $value = Get-Content -LiteralPath $path -Raw | ConvertFrom-Json
    $value.migrations[0].feature_activation_pi = "PI-1"
    Write-JsonFile $path $value
}
Assert-HasFailure -Name "migration introduced PI cannot follow feature activation PI" -Expected "MIGRATION_PI_ORDER_INVALID" -Mutate {
    param($root)
    $path = Join-Path $root "acceptance/release/v1/migration-chain.yaml"
    $value = Get-Content -LiteralPath $path -Raw | ConvertFrom-Json
    $value.migrations[0].introduced_pi = "PI-1"
    $value.migrations[0].feature_activation_pi = "PI-0"
    Write-JsonFile $path $value
}
Assert-HasFailure -Name "scope exit" -Expected "FORBIDDEN_SCOPE_EXIT" -Mutate {
    param($root)
    $path = Join-Path $root "acceptance/release/v1/requirements.yaml"
    $value = Get-Content -LiteralPath $path -Raw | ConvertFrom-Json
    $target = $value.requirements | Where-Object id -eq "REQ-X-DISCONNECTED_CELL"
    $target | Add-Member -NotePropertyName release_status -NotePropertyValue "OUT_OF_SCOPE"
    Write-JsonFile $path $value
}
Assert-HasFailure -Name "stale working tree differs from candidate" -Expected "FREEZE_INPUT_DIFFERS_FROM_CANDIDATE" -FreezeRequested -Mutate {
    param($root)
    Add-Content -LiteralPath (Join-Path $root "acceptance/release/v1/requirements.yaml") -Value " "
}
Assert-HasFailure -Name "missing approval" -Expected "FREEZE_APPROVAL_MISSING" -FreezeRequested -Mutate {
    param($root)
    $path = Join-Path $root "acceptance/release/v1/coverage-freeze.yaml"
    $value = Get-Content -LiteralPath $path -Raw | ConvertFrom-Json
    $value.approvals = @($value.approvals | Where-Object role -ne "security")
    Write-JsonFile $path $value
}
Assert-HasFailure -Name "missing Goal Board contract" -Expected "DELIVERY_GOAL_CONTRACT_MISSING" -Mutate {
    param($root)
    Remove-Item -LiteralPath (Join-Path $root "acceptance/release/v1/delivery-goals.schema.json")
}
Assert-HasFailure -Name "release validation composes Goal Board validation" -Expected "DELIVERY_GOAL_TRANSITION_STATE_MISMATCH" -Mutate {
    param($root)
    $path = Join-Path $root "acceptance/release/v1/delivery-goals.yaml"
    $value = Get-Content -LiteralPath $path -Raw | ConvertFrom-Json
    ($value.goals | Where-Object goal_id -eq "GOAL-PI-0").status = "READY"
    Write-JsonFile $path $value
}
Assert-HasFailure -Name "planned PI cannot become deliverable without evidence" -Expected "DELIVERABLE_RECEIPT_MISSING" -Mutate {
    param($root)
    $path = Join-Path $root "acceptance/release/v1/delivery-goals.yaml"
    $value = Get-Content -LiteralPath $path -Raw | ConvertFrom-Json
    ($value.goals | Where-Object goal_id -eq "GOAL-PI-0").status = "DELIVERABLE"
    Write-JsonFile $path $value
}
Assert-HasFailure -Name "workflow unknown Sprint and Goal pair" -Expected "SPRINT_WORKFLOW_UNKNOWN_SPRINT" -Mutate {
    param($root)
    $path = Join-Path $root "acceptance/release/v1/sprint-workflows.yaml"
    $value = Get-Content -LiteralPath $path -Raw | ConvertFrom-Json
    $value.workflows[0].sprint_id = "SPRINT-9.9"
    $value.workflows[0].goal_id = "GOAL-SPRINT-9.9"
    Write-JsonFile $path $value
}
Assert-HasFailure -Name "workflow duplicate is a second authority reference" -Expected "SPRINT_WORKFLOW_DUPLICATE" -Mutate {
    param($root)
    $path = Join-Path $root "acceptance/release/v1/sprint-workflows.yaml"
    $value = Get-Content -LiteralPath $path -Raw | ConvertFrom-Json
    $value.workflows += $value.workflows[0]
    Write-JsonFile $path $value
}
Assert-HasFailure -Name "workflow missing PRD" -Expected "SPRINT_WORKFLOW_PRD_REFERENCE_MISSING" -Mutate {
    param($root)
    $path = Join-Path $root "acceptance/release/v1/sprint-workflows.yaml"
    $value = Get-Content -LiteralPath $path -Raw | ConvertFrom-Json
    $value.workflows[0].prd_ref = ""
    Write-JsonFile $path $value
}
Assert-HasFailure -Name "workflow missing technical design" -Expected "SPRINT_WORKFLOW_DESIGN_REFERENCE_MISSING" -Mutate {
    param($root)
    $path = Join-Path $root "acceptance/release/v1/sprint-workflows.yaml"
    $value = Get-Content -LiteralPath $path -Raw | ConvertFrom-Json
    $value.workflows[0].design_ref = ""
    Write-JsonFile $path $value
}
Assert-HasFailure -Name "workflow Story DRI differs from registered commitment" -Expected "SPRINT_WORKFLOW_DRI_MISMATCH" -Mutate {
    param($root)
    $path = Join-Path $root "acceptance/release/v1/sprint-workflows.yaml"
    $value = Get-Content -LiteralPath $path -Raw | ConvertFrom-Json
    $value.workflows[0].story_dri = "unregistered-story-owner"
    Write-JsonFile $path $value
}
Assert-HasFailure -Name "workflow missing evidence manifest reference" -Expected "SPRINT_WORKFLOW_EVIDENCE_MANIFEST_REFERENCE_MISSING" -Mutate {
    param($root)
    $path = Join-Path $root "acceptance/release/v1/sprint-workflows.yaml"
    $value = Get-Content -LiteralPath $path -Raw | ConvertFrom-Json
    $value.workflows[0].evidence_manifest_ref = ""
    Write-JsonFile $path $value
}
Assert-HasFailure -Name "workflow evidence manifest reference is not canonical" -Expected "SPRINT_WORKFLOW_EVIDENCE_MANIFEST_REFERENCE_INVALID" -Mutate {
    param($root)
    $path = Join-Path $root "acceptance/release/v1/sprint-workflows.yaml"
    $value = Get-Content -LiteralPath $path -Raw | ConvertFrom-Json
    $value.workflows[0].evidence_manifest_ref = "acceptance/release/v1/unregistered-evidence-manifests.yaml"
    Write-JsonFile $path $value
}
Assert-HasFailure -Name "PRD document must carry its workflow identifiers" -Expected "SPRINT_WORKFLOW_PRD_DOCUMENT_IDENTIFIER_INVALID" -Mutate {
    param($root)
    $path = Join-Path $root "docs/superpowers/workflows/sprint-0.1/prd.md"
    (Get-Content -LiteralPath $path -Raw).Replace("- Goal ID: GOAL-SPRINT-0.1", "- Goal ID: GOAL-SPRINT-9.9") | Set-Content -LiteralPath $path -Encoding utf8
}
Assert-HasTrackedWorkflowDocumentFailure -Name "tracked current PRD document cannot disappear while planned" -Expected "SPRINT_WORKFLOW_PRD_DOCUMENT_MISSING" -Mutate {
    param($root)
    Remove-Item -LiteralPath (Join-Path $root "docs/superpowers/workflows/sprint-0.1/prd.md")
}
Assert-HasNoFailure -Name "untracked future planned PRD document may remain absent" -Mutate {
    param($root)
    Remove-Item -LiteralPath (Join-Path $root "docs/superpowers/workflows/sprint-0.3/prd.md")
}
Assert-HasFailure -Name "Sprint 0.2 PRD is required for the current foundation workflow" -Expected "SPRINT_WORKFLOW_PRD_DOCUMENT_MISSING" -Mutate {
    param($root)
    Remove-Item -LiteralPath (Join-Path $root "docs/superpowers/workflows/sprint-0.2/prd.md")
}
Assert-HasFailure -Name "Sprint 0.2 technical design is required for the current foundation workflow" -Expected "SPRINT_WORKFLOW_DESIGN_DOCUMENT_MISSING" -Mutate {
    param($root)
    Remove-Item -LiteralPath (Join-Path $root "docs/superpowers/workflows/sprint-0.2/technical-design.md")
}
Assert-HasFailure -Name "PRD document must link the registered authorities" -Expected "SPRINT_WORKFLOW_PRD_AUTHORITY_REFERENCE_MISSING" -Mutate {
    param($root)
    $path = Join-Path $root "docs/superpowers/workflows/sprint-0.1/prd.md"
    (Get-Content -LiteralPath $path -Raw).Replace("../../../../acceptance/release/v1/interface-registry.yaml", "../../../../acceptance/release/v1/unregistered-interface-registry.yaml") | Set-Content -LiteralPath $path -Encoding utf8
}
Assert-HasFailure -Name "PRD document must define acceptance criteria" -Expected "SPRINT_WORKFLOW_PRD_ACCEPTANCE_CRITERIA_MISSING" -Mutate {
    param($root)
    $path = Join-Path $root "docs/superpowers/workflows/sprint-0.1/prd.md"
    (Get-Content -LiteralPath $path -Raw).Replace("## Acceptance criteria", "## Verification notes") | Set-Content -LiteralPath $path -Encoding utf8
}
Assert-HasFailure -Name "PRD acceptance criteria cannot be empty" -Expected "SPRINT_WORKFLOW_PRD_ACCEPTANCE_CRITERIA_MISSING" -Mutate {
    param($root)
    $path = Join-Path $root "docs/superpowers/workflows/sprint-0.1/prd.md"
    (Get-Content -LiteralPath $path -Raw).Replace("fixture acceptance criterion", "") | Set-Content -LiteralPath $path -Encoding utf8
}
Assert-HasFailure -Name "technical design must carry its workflow identifiers" -Expected "SPRINT_WORKFLOW_DESIGN_DOCUMENT_IDENTIFIER_INVALID" -Mutate {
    param($root)
    $path = Join-Path $root "docs/superpowers/workflows/sprint-0.1/technical-design.md"
    (Get-Content -LiteralPath $path -Raw).Replace("# Sprint Technical Design: SPRINT-0.1", "# Sprint Technical Design: SPRINT-9.9") | Set-Content -LiteralPath $path -Encoding utf8
}
Assert-HasFailure -Name "technical design must link the registered authorities" -Expected "SPRINT_WORKFLOW_DESIGN_AUTHORITY_REFERENCE_MISSING" -Mutate {
    param($root)
    $path = Join-Path $root "docs/superpowers/workflows/sprint-0.1/technical-design.md"
    (Get-Content -LiteralPath $path -Raw).Replace("../../../../acceptance/release/v1/ownership-matrix.yaml", "../../../../acceptance/release/v1/unregistered-ownership-matrix.yaml") | Set-Content -LiteralPath $path -Encoding utf8
}
Assert-HasFailure -Name "technical design must define failure behavior" -Expected "SPRINT_WORKFLOW_DESIGN_FAILURE_BEHAVIOR_MISSING" -Mutate {
    param($root)
    $path = Join-Path $root "docs/superpowers/workflows/sprint-0.1/technical-design.md"
    (Get-Content -LiteralPath $path -Raw).Replace("## Failure behavior", "## Failure notes") | Set-Content -LiteralPath $path -Encoding utf8
}
Assert-HasFailure -Name "technical design failure behavior cannot be empty" -Expected "SPRINT_WORKFLOW_DESIGN_FAILURE_BEHAVIOR_MISSING" -Mutate {
    param($root)
    $path = Join-Path $root "docs/superpowers/workflows/sprint-0.1/technical-design.md"
    (Get-Content -LiteralPath $path -Raw).Replace("fail closed", "") | Set-Content -LiteralPath $path -Encoding utf8
}
Assert-HasFailure -Name "technical design must define recovery and rollback" -Expected "SPRINT_WORKFLOW_DESIGN_RECOVERY_ROLLBACK_MISSING" -Mutate {
    param($root)
    $path = Join-Path $root "docs/superpowers/workflows/sprint-0.1/technical-design.md"
    (Get-Content -LiteralPath $path -Raw).Replace("## Rollback", "## Rollback notes") | Set-Content -LiteralPath $path -Encoding utf8
}
Assert-HasFailure -Name "technical design recovery cannot be empty" -Expected "SPRINT_WORKFLOW_DESIGN_RECOVERY_ROLLBACK_MISSING" -Mutate {
    param($root)
    $path = Join-Path $root "docs/superpowers/workflows/sprint-0.1/technical-design.md"
    (Get-Content -LiteralPath $path -Raw).Replace("execute the registered recovery drill", "") | Set-Content -LiteralPath $path -Encoding utf8
}
Assert-ReleaseSchemaFailure -Name "workflow unknown field is rejected by the release CLI" -Mutate {
    param($root)
    $path = Join-Path $root "acceptance/release/v1/sprint-workflows.yaml"
    $value = Get-Content -LiteralPath $path -Raw | ConvertFrom-Json
    $value.workflows[0] | Add-Member -NotePropertyName unexpected_workflow_field -NotePropertyValue "not-authoritative"
    Write-JsonFile $path $value
}
Assert-ReleaseSchemaFailure -Name "workflow rogue authority reference is rejected by the release CLI" -Mutate {
    param($root)
    $path = Join-Path $root "acceptance/release/v1/sprint-workflows.yaml"
    $value = Get-Content -LiteralPath $path -Raw | ConvertFrom-Json
    $value.workflows[0] | Add-Member -NotePropertyName requirement_ids -NotePropertyValue @("REQ-ROGUE")
    Write-JsonFile $path $value
}
Assert-HasFailure -Name "goal mode omitted from freeze" -Expected "FREEZE_INPUT_MISSING" -FreezeRequested -Mutate {
    param($root)
    $path = Join-Path $root "acceptance/release/v1/coverage-freeze.yaml"
    $value = Get-Content -LiteralPath $path -Raw | ConvertFrom-Json
    $value.freeze_inputs = @($value.freeze_inputs | Where-Object { $_ -ne "delivery-goals.yaml" })
    Write-JsonFile $path $value
}
Assert-HasFailure -Name "goal board digest omitted from aggregate inputs" -Expected "FREEZE_DIGEST_MISMATCH" -FreezeRequested -Mutate {
    param($root)
    $path = Join-Path $root "acceptance/release/v1/coverage-freeze.yaml"
    $value = Get-Content -LiteralPath $path -Raw | ConvertFrom-Json
    $value.input_digests.PSObject.Properties.Remove("delivery-goals.yaml")
    Write-JsonFile $path $value
}
Assert-HasFailure -Name "approved goal-mode change requires every role" -Expected "FREEZE_APPROVAL_MISSING" -FreezeRequested -Mutate {
    param($root)
    $path = Join-Path $root "acceptance/release/v1/goal-mode-change.yaml"
    $value = Get-Content -LiteralPath $path -Raw | ConvertFrom-Json
    $value.required_approval_roles = @($value.required_approval_roles | Where-Object { $_ -ne "security" })
    Write-JsonFile $path $value
}
Assert-HasFailure -Name "draft freeze" -Expected "FREEZE_STATUS_INVALID" -FreezeRequested -Mutate {
    param($root)
    $path = Join-Path $root "acceptance/release/v1/coverage-freeze.yaml"
    $value = Get-Content -LiteralPath $path -Raw | ConvertFrom-Json
    $value.status = "DRAFT"
    Write-JsonFile $path $value
}
Assert-HasFailure -Name "validated change cannot be frozen without approvals" -Expected "CHANGE_CONTROL_APPROVAL_REQUIRED" -FreezeRequested -Mutate {
    param($root)
    $freezePath = Join-Path $root "acceptance/release/v1/coverage-freeze.yaml"
    $freezeValue = Get-Content -LiteralPath $freezePath -Raw | ConvertFrom-Json
    $freezeValue.status = "DRAFT"
    $freezeValue.git_commit = $null
    $freezeValue.aggregate_digest = $null
    $freezeValue.approvals = @()
    Write-JsonFile $freezePath $freezeValue
    $changePath = Join-Path $root "acceptance/release/v1/goal-mode-change.yaml"
    $changeValue = Get-Content -LiteralPath $changePath -Raw | ConvertFrom-Json
    $changeValue.candidate_status = "VALIDATED"
    Write-JsonFile $changePath $changeValue
}
Assert-HasFailure -Name "forged historical freeze commit" -Expected "FREEZE_SUPERSESSION_INVALID" -FreezeRequested -Mutate {
    param($root)
    $path = Join-Path $root "acceptance/release/v1/coverage-freeze.yaml"
    $value = Get-Content -LiteralPath $path -Raw | ConvertFrom-Json
    $value.supersedes_freeze_commit = "2222222222222222222222222222222222222222"
    Write-JsonFile $path $value
}
$noGitFreezeRoot = New-ValidFixture
try {
    $result = Test-ReleasePlan -ProjectRoot $noGitFreezeRoot -FreezeRequested:$true
    $codes = @($result.Failures | ForEach-Object Code)
    if ($codes -notcontains "FREEZE_GIT_REPOSITORY_INVALID") {
        throw "ASSERTION_FAILED: no-Git freeze expected=FREEZE_GIT_REPOSITORY_INVALID actual=$($codes -join ',')"
    }
    $script:assertions++
}
finally {
    Remove-Item -LiteralPath $noGitFreezeRoot -Recurse -Force
}
$draftFreezeRoot = New-ValidFixture -FreezeReady
try {
    $path = Join-Path $draftFreezeRoot "acceptance/release/v1/coverage-freeze.yaml"
    $value = Get-Content -LiteralPath $path -Raw | ConvertFrom-Json
    $value.status = "DRAFT"
    $value.git_commit = $null
    $value.aggregate_digest = $null
    $value.approvals = @()
    Write-JsonFile $path $value
    $result = Test-ReleasePlan -ProjectRoot $draftFreezeRoot -FreezeRequested:$true
    $codes = @($result.Failures | ForEach-Object Code)
    if ($codes -contains "FREEZE_SUPERSESSION_INVALID") {
        throw "ASSERTION_FAILED: valid historical freeze remains registered while new candidate is DRAFT"
    }
    $script:assertions++
}
finally {
    Remove-Item -LiteralPath $draftFreezeRoot -Recurse -Force
}
$tamperedHistoricalFreezeRoot = New-ValidFixture -FreezeReady
try {
    $freezePath = Join-Path $tamperedHistoricalFreezeRoot "acceptance/release/v1/coverage-freeze.yaml"
    $candidateRecord = Get-Content -LiteralPath $freezePath -Raw | ConvertFrom-Json
    $historicalCommit = [string]$candidateRecord.supersedes_freeze_commit
    $historicalRecord = ((& git -C $tamperedHistoricalFreezeRoot show "${historicalCommit}:acceptance/release/v1/coverage-freeze.yaml") -join "`n") | ConvertFrom-Json
    $tamperedInput = [string]$historicalRecord.freeze_inputs[0]
    $historicalRecord.input_digests.PSObject.Properties[$tamperedInput].Value = ("0" * 64)
    Write-JsonFile $freezePath $historicalRecord
    & git -C $tamperedHistoricalFreezeRoot add -- acceptance/release/v1/coverage-freeze.yaml
    & git -C $tamperedHistoricalFreezeRoot commit --quiet -m "tampered historical freeze"
    $tamperedHistoricalCommit = (& git -C $tamperedHistoricalFreezeRoot rev-parse HEAD).Trim()
    & git -C $tamperedHistoricalFreezeRoot commit --quiet --allow-empty -m "tampered goal mode candidate"
    $tamperedCandidateCommit = (& git -C $tamperedHistoricalFreezeRoot rev-parse HEAD).Trim()

    $candidateDigests = [ordered]@{}
    foreach ($input in @($candidateRecord.freeze_inputs)) {
        $repositoryPath = if ($input -match "/") { $input } else { "acceptance/release/v1/$input" }
        $candidateDigests[$input] = Get-GitContentDigest -RepositoryRoot $tamperedHistoricalFreezeRoot -Commit $tamperedCandidateCommit -Path $repositoryPath
    }
    $candidateRecord.git_commit = $tamperedCandidateCommit
    $candidateRecord.supersedes_freeze_commit = $tamperedHistoricalCommit
    $candidateRecord.input_digests = $candidateDigests
    $candidateRecord.aggregate_digest = Get-FreezeAggregateDigest -InputDigests $candidateDigests
    foreach ($approval in @($candidateRecord.approvals)) {
        $approval.reviewed_git_commit = $tamperedCandidateCommit
        $approval.reviewed_aggregate_digest = $candidateRecord.aggregate_digest
    }
    Write-JsonFile $freezePath $candidateRecord

    $result = Test-ReleasePlan -ProjectRoot $tamperedHistoricalFreezeRoot -FreezeRequested:$true
    $codes = @($result.Failures | ForEach-Object Code)
    if ($codes -notcontains "FREEZE_SUPERSESSION_INVALID") {
        throw "ASSERTION_FAILED: tampered historical input digest expected=FREEZE_SUPERSESSION_INVALID actual=$($codes -join ',')"
    }
    $script:assertions++
}
finally {
    Remove-Item -LiteralPath $tamperedHistoricalFreezeRoot -Recurse -Force
}
Assert-HasFailure -Name "aggregate mismatch" -Expected "FREEZE_AGGREGATE_MISMATCH" -FreezeRequested -Mutate {
    param($root)
    $path = Join-Path $root "acceptance/release/v1/coverage-freeze.yaml"
    $value = Get-Content -LiteralPath $path -Raw | ConvertFrom-Json
    $value.aggregate_digest = ("0" * 64)
    Write-JsonFile $path $value
}
Assert-HasFailure -Name "incomplete PI contract" -Expected "PI_SECTION_MISSING" -Mutate {
    param($root)
    $path = Join-Path $root "docs/superpowers/iterations/pi-1.md"
    (Get-Content -LiteralPath $path -Raw).Replace("## Gates", "## Removed gates") | Set-Content -LiteralPath $path -Encoding utf8
}
Assert-HasFailure -Name "incomplete Sprint contract" -Expected "SPRINT_SECTION_MISSING" -Mutate {
    param($root)
    $path = Join-Path $root "docs/superpowers/iterations/sprints/sprint-1.1.md"
    (Get-Content -LiteralPath $path -Raw).Replace("## Recovery", "## Removed recovery") | Set-Content -LiteralPath $path -Encoding utf8
}
Assert-HasFailure -Name "user-visible requirement without design" -Expected "USER_VISIBLE_REQUIREMENT_WITHOUT_DESIGN" -Mutate {
    param($root)
    $path = Join-Path $root "acceptance/release/v1/design-traceability.yaml"
    $value = Get-Content -LiteralPath $path -Raw | ConvertFrom-Json
    $value.designs = @($value.designs | Select-Object -Skip 1)
    Write-JsonFile $path $value
}
Assert-HasFailure -Name "missing design artifact" -Expected "DESIGN_ARTIFACT_MISSING" -Mutate {
    param($root)
    Remove-Item -LiteralPath (Join-Path $root "docs/superpowers/frontend-design/frontend-experience-program.md")
}
Assert-HasFailure -Name "stale design digest" -Expected "DESIGN_DIGEST_MISMATCH" -Mutate {
    param($root)
    Add-Content -LiteralPath (Join-Path $root "docs/superpowers/frontend-design/frontend-experience-program.md") -Value "changed"
}
Assert-HasFailure -Name "orphan interface" -Expected "INTERFACE_WITHOUT_REQUIREMENT" -Mutate {
    param($root)
    $path = Join-Path $root "acceptance/release/v1/interface-registry.yaml"
    $value = Get-Content -LiteralPath $path -Raw | ConvertFrom-Json
    $value.interfaces += [pscustomobject]@{ id = "IF-EVENT-ORPHAN"; surface = "EVENT"; provider = "nobody"; consumers = @("nobody"); version = "v1"; authorization = "tenant"; compatibility = "none"; contract_test = "contract/orphan"; e2e = "e2e/orphan"; rollback = "remove" }
    Write-JsonFile $path $value
}
Assert-HasFailure -Name "Sprint missing requirement back-reference" -Expected "SPRINT_MISSING_REQUIREMENT" -Mutate {
    param($root)
    $path = Join-Path $root "acceptance/release/v1/sprint-board.yaml"
    $value = Get-Content -LiteralPath $path -Raw | ConvertFrom-Json
    $target = $value.sprints | Where-Object id -eq "SPRINT-1.1"
    $target.requirement_ids = @($target.requirement_ids | Select-Object -Skip 1)
    Write-JsonFile $path $value
}
foreach ($parentIndex in 0..15) {
    Assert-HasFailure -Name "broken migration parent at index $parentIndex" -Expected "MIGRATION_CHAIN_INVALID" -Mutate {
        param($root)
        $path = Join-Path $root "acceptance/release/v1/migration-chain.yaml"
        $value = Get-Content -LiteralPath $path -Raw | ConvertFrom-Json
        $value.migrations[$parentIndex].down_revision = "0001_wrong_parent"
        Write-JsonFile $path $value
    }
}
foreach ($additiveIndex in @(3, 4)) {
    Assert-HasFailure -Name "missing additive migration at index $additiveIndex" -Expected "MIGRATION_CHAIN_INVALID" -Mutate {
        param($root)
        $path = Join-Path $root "acceptance/release/v1/migration-chain.yaml"
        $value = Get-Content -LiteralPath $path -Raw | ConvertFrom-Json
        # Relink the successor so the count check, not a broken edge, rejects it.
        $value.migrations[$additiveIndex + 1].down_revision = $value.migrations[$additiveIndex].down_revision
        $removedRevision = $value.migrations[$additiveIndex].revision
        $value.migrations = @($value.migrations | Where-Object revision -ne $removedRevision)
        Write-JsonFile $path $value
    }
    Assert-HasFailure -Name "wrong additive migration identity at index $additiveIndex" -Expected "MIGRATION_CHAIN_INVALID" -Mutate {
        param($root)
        $path = Join-Path $root "acceptance/release/v1/migration-chain.yaml"
        $value = Get-Content -LiteralPath $path -Raw | ConvertFrom-Json
        # Preserve count and parent continuity to exercise required revision identity.
        $value.migrations[$additiveIndex].revision = "0003_wrong_additive"
        $value.migrations[$additiveIndex + 1].down_revision = "0003_wrong_additive"
        Write-JsonFile $path $value
    }
}
Assert-HasFailure -Name "product operation uncovered" -Expected "PRODUCT_OPERATION_UNCOVERED" -Mutate {
    param($root)
    $path = Join-Path $root "acceptance/release/v1/requirements.yaml"
    $value = Get-Content -LiteralPath $path -Raw | ConvertFrom-Json
    $value.requirements = @($value.requirements | Where-Object id -ne "REQ-M01-CORE-RETIRE")
    Write-JsonFile $path $value
}

$lineEndingRoot = Join-Path ([System.IO.Path]::GetTempPath()) ("metaplatform-git-digest-" + [guid]::NewGuid().ToString("N"))
try {
    New-Item -ItemType Directory -Path $lineEndingRoot -Force | Out-Null
    & git -C $lineEndingRoot init --quiet
    & git -C $lineEndingRoot config user.email "fixture@example.invalid"
    & git -C $lineEndingRoot config user.name "Fixture"
    [System.IO.File]::WriteAllText((Join-Path $lineEndingRoot ".gitattributes"), "* text=auto eol=lf`n", [System.Text.UTF8Encoding]::new($false))
    [System.IO.File]::WriteAllText((Join-Path $lineEndingRoot "contract.txt"), "alpha`nbeta`n", [System.Text.UTF8Encoding]::new($false))
    & git -C $lineEndingRoot add -- .gitattributes contract.txt
    & git -C $lineEndingRoot commit --quiet -m "fixture"
    $candidateCommit = (& git -C $lineEndingRoot rev-parse HEAD).Trim()
    [System.IO.File]::WriteAllText((Join-Path $lineEndingRoot "contract.txt"), "alpha`r`nbeta`r`n", [System.Text.UTF8Encoding]::new($false))
    $digest = Get-GitContentDigest -RepositoryRoot $lineEndingRoot -Commit $candidateCommit -Path "contract.txt"
    if ($digest -ne "e49c81e2d2f84e259d40e2fb8192f3bcd198b355184845d76d8f58807d0d78ee") {
        throw "ASSERTION_FAILED: candidate digest must use canonical Git blob bytes across working-tree line endings actual=$digest"
    }
    $script:assertions++
}
finally {
    if (Test-Path -LiteralPath $lineEndingRoot) {
        Remove-Item -LiteralPath $lineEndingRoot -Recurse -Force
    }
}

$coverageReceipt = Get-Content -LiteralPath (Join-Path $projectRoot "acceptance/release/v1/coverage-validation.json") -Raw | ConvertFrom-Json
& git -C $projectRoot cat-file -e "$($coverageReceipt.GitCommit)^{commit}" 2>$null
if ($LASTEXITCODE -ne 0) {
    throw "ASSERTION_FAILED: coverage validation Git commit must exist actual=$($coverageReceipt.GitCommit)"
}
& git -C $projectRoot merge-base --is-ancestor $coverageReceipt.GitCommit HEAD
if ($LASTEXITCODE -ne 0) {
    throw "ASSERTION_FAILED: coverage validation Git commit must be an ancestor of HEAD actual=$($coverageReceipt.GitCommit)"
}
$script:assertions++

$currentDraftFreeze = Test-ReleasePlan -ProjectRoot $projectRoot -FreezeRequested:$true
$currentDraftCodes = @($currentDraftFreeze.Failures | ForEach-Object Code)
if ($currentDraftCodes -contains "FREEZE_SUPERSESSION_INVALID") {
    throw "ASSERTION_FAILED: repository's registered historical FROZEN record must remain valid while the superseding candidate is DRAFT"
}
$currentMigrationChain = Get-Content -LiteralPath (Join-Path $projectRoot "acceptance/release/v1/migration-chain.yaml") -Raw | ConvertFrom-Json
if ($currentMigrationChain.single_head -eq "0018_runtime_work_item_lifecycle_v1" -and
    $currentDraftCodes -contains "MIGRATION_CHAIN_INVALID") {
    throw "ASSERTION_FAILED: current 0018 migration head must be accepted by the release-plan validator"
}
$script:assertions++

function Assert-SprintWorkflowClosureFailure {
    param(
        [Parameter(Mandatory)] [string] $Name,
        [Parameter(Mandatory)] [string] $Expected,
        [Parameter(Mandatory)] [scriptblock] $Mutate
    )

    $root = Join-Path ([System.IO.Path]::GetTempPath()) ("metaplatform-sprint-closure-" + [guid]::NewGuid().ToString("N"))
    try {
        New-Item -ItemType Directory -Path $root -Force | Out-Null
        foreach ($sourceName in @("acceptance", "docs", "infra", "scripts", ".github")) {
            $sourcePath = Join-Path $projectRoot $sourceName
            if (Test-Path -LiteralPath $sourcePath) {
                Copy-Item -LiteralPath $sourcePath -Destination (Join-Path $root $sourceName) -Recurse -Force
            }
        }
        Copy-Item -LiteralPath (Join-Path $projectRoot "AGENTS.md") -Destination (Join-Path $root "AGENTS.md")
        & $Mutate $root
        $output = @(& pwsh -NoProfile -File (Join-Path $root "scripts/verify-release-plan.ps1") -ProjectRoot $root 2>&1)
        if ($LASTEXITCODE -eq 0 -or ([string]::Join("`n", $output) -notmatch [regex]::Escape($Expected))) {
            throw "ASSERTION_FAILED: $Name expected=$Expected actual=$($output -join ' | ')"
        }
        $script:assertions++
    }
    finally {
        Remove-Item -LiteralPath $root -Recurse -Force -ErrorAction SilentlyContinue
    }
}

Assert-SprintWorkflowClosureFailure -Name "missing Sprint workflow CI" -Expected "SPRINT_WORKFLOW_CI_MISSING" -Mutate {
    param($root)
    Remove-Item -LiteralPath (Join-Path $root ".github/workflows/sprint-workflow-validation.yml") -ErrorAction SilentlyContinue
}

Assert-SprintWorkflowClosureFailure -Name "CI missing release schema test" -Expected "SPRINT_WORKFLOW_CI_INVALID" -Mutate {
    param($root)
    $path = Join-Path $root ".github/workflows/sprint-workflow-validation.yml"
    $text = Get-Content -LiteralPath $path -Raw
    $text = $text.Replace("          ./scripts/tests/verify-release-schemas.tests.ps1`n", "")
    Set-Content -LiteralPath $path -Value $text -Encoding utf8
}

Assert-SprintWorkflowClosureFailure -Name "CI missing repository baseline test" -Expected "SPRINT_WORKFLOW_CI_INVALID" -Mutate {
    param($root)
    $path = Join-Path $root ".github/workflows/sprint-workflow-validation.yml"
    $text = Get-Content -LiteralPath $path -Raw
    $text = $text.Replace("          ./scripts/tests/verify-repository-baseline.tests.ps1`n", "")
    Set-Content -LiteralPath $path -Value $text -Encoding utf8
}

Assert-SprintWorkflowClosureFailure -Name "missing declared Sprint PRD" -Expected "SPRINT_WORKFLOW_DOCUMENT_MISSING" -Mutate {
    param($root)
    Remove-Item -LiteralPath (Join-Path $root "docs/superpowers/workflows/sprint-0.2/prd.md")
}

Assert-SprintWorkflowClosureFailure -Name "missing DRI and approval handoff" -Expected "SPRINT_WORKFLOW_HANDOFF_MISSING" -Mutate {
    param($root)
    $path = Join-Path $root "docs/superpowers/iterations/sprints/sprint-0.2.md"
    $text = Get-Content -LiteralPath $path -Raw
    $text = $text -replace '(?ms)^## Workflow current state.*?(?=^## |\z)', ''
    Set-Content -LiteralPath $path -Value $text -Encoding utf8
}

Write-Host "RELEASE_PLAN_VALIDATION_TESTS_PASS assertions=$script:assertions"
