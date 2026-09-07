[CmdletBinding()]
param(
    [switch] $Task3Only
)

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
        state_transition_receipts = @()
        deliverable_receipts = @()
        invalidation_receipts = @()
        unified_deploy_candidates = @()
        unified_deploy_receipts = @()
    }
}

function New-UnifiedDeployCandidate {
    param([Parameter(Mandatory)] [string[]] $Roles)

    $approvals = foreach ($role in $Roles) {
        [ordered]@{ role = $role; approval_ref = "APPROVAL-$role" }
    }
    $migrationRegistry = Get-Content -LiteralPath (Join-Path $releaseRoot "migration-chain.yaml") -Raw | ConvertFrom-Json
    return [ordered]@{
        candidate_id = "UNIFIED-DEPLOY-CANDIDATE-TEST"
        goal_id = "GOAL-UNIFIED-DEPLOY"
        candidate_commit = ("0" * 40)
        image_digests = [ordered]@{ platform = "sha256:$('0' * 64)" }
        schema_head = $migrationRegistry.single_head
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

function Set-GoalParent {
    param([Parameter(Mandatory)] $Root, [Parameter(Mandatory)] [string] $GoalId, [Parameter(Mandatory)] [string] $ParentGoalId)
    ($Root.goals | Where-Object goal_id -eq $GoalId).parent_goal_id = $ParentGoalId
}

function Add-GoalInterface {
    param([Parameter(Mandatory)] $Root, [Parameter(Mandatory)] [string] $GoalId, [Parameter(Mandatory)] [string] $InterfaceId)
    $goal = $Root.goals | Where-Object goal_id -eq $GoalId
    $goal.interface_ids = @($goal.interface_ids) + @($InterfaceId)
}

function Add-GoalRequirement {
    param([Parameter(Mandatory)] $Root, [Parameter(Mandatory)] [string] $GoalId, [Parameter(Mandatory)] [string] $RequirementId)
    $goal = $Root.goals | Where-Object goal_id -eq $GoalId
    $goal.requirement_ids = @($goal.requirement_ids) + @($RequirementId)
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
    "goal-mode-change.yaml", "goal-mode-change.schema.json", "delivery-goals.yaml", "delivery-goals.schema.json", "delivery-receipts.yaml", "delivery-receipts.schema.json",
    "sprint-evidence-manifests.yaml", "sprint-evidence-manifest.schema.json",
    "unified-deploy-candidate.yaml", "unified-deploy-candidate.schema.json", "unified-deploy-receipts.yaml", "unified-deploy-receipts.schema.json"
)
foreach ($file in $requiredFiles) {
    if (-not (Test-Path -LiteralPath (Join-Path $releaseRoot $file) -PathType Leaf)) {
        throw "DELIVERY_GOAL_CONTRACT_MISSING: $file"
    }
}

foreach ($name in @("goal-mode-change", "delivery-goals", "delivery-receipts", "sprint-evidence-manifest", "unified-deploy-candidate", "unified-deploy-receipts")) {
    $dataName = if ($name -ceq "sprint-evidence-manifest") { "sprint-evidence-manifests" } else { $name }
    $valid = (Get-Content -LiteralPath (Join-Path $releaseRoot "$dataName.yaml") -Raw) | Test-Json -SchemaFile (Join-Path $releaseRoot "$name.schema.json") -ErrorAction Stop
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

$validationModulePath = Join-Path $projectRoot "scripts/lib/DeliveryGoals.Validation.psm1"
Import-Module $validationModulePath -Force

function New-DeliveryGoalsProjectFixture {
    $root = Join-Path ([System.IO.Path]::GetTempPath()) ("metaplatform-delivery-goals-" + [guid]::NewGuid().ToString("N"))
    & git -C $projectRoot clone --no-checkout . $root >$null
    if ($LASTEXITCODE -ne 0) {
        throw "ASSERTION_FAILED: fixture clone must be created"
    }
    & git -C $root config core.autocrlf false
    & git -C $root config user.email "delivery-goals-test@example.invalid"
    & git -C $root config user.name "Delivery Goals Test"
    & git -C $root checkout --quiet
    & git -C $root checkout --quiet -- . 
    $fixtureReleaseRoot = Join-Path $root "acceptance/release/v1"
    New-DeliveryGoalBoard -ProjectRoot $root -OutputPath (Join-Path $fixtureReleaseRoot "delivery-goals.yaml") | Out-Null
    $fixtureReceiptPath = Join-Path $fixtureReleaseRoot "delivery-receipts.yaml"
    New-ReceiptsFixture | ConvertTo-Json -Depth 30 | Set-Content -LiteralPath $fixtureReceiptPath -Encoding utf8
    $fixtureEvidenceRoot = Join-Path $root "evidence"
    New-Item -ItemType Directory -Path $fixtureEvidenceRoot -Force | Out-Null
    '{"result":"passed"}' | Set-Content -LiteralPath (Join-Path $fixtureEvidenceRoot "committed.json") -Encoding utf8 -NoNewline
    foreach ($evidenceClass in @("unit", "contract", "integration", "e2e", "security", "audit", "observability", "recovery", "rollback", "gate", "deployment")) {
        "{`"class`":`"$evidenceClass`",`"result`":`"PASSED`"}" | Set-Content -LiteralPath (Join-Path $fixtureEvidenceRoot "$evidenceClass.json") -Encoding utf8 -NoNewline
    }
    & git -C $root add -- acceptance evidence infra
    & git -C $root commit --quiet -m "test: create delivery goal fixture"
    if ($LASTEXITCODE -ne 0) { throw "ASSERTION_FAILED: fixture Git candidate commit must be created" }
    return $root
}

function Get-TestUnifiedCandidateDigest {
    param([Parameter(Mandatory)] $Candidate)

    $canonical = [ordered]@{}
    foreach ($field in @("candidate_id", "goal_id", "status", "candidate_commit", "schema_head", "schema_digest", "compose_digest", "issued_at")) {
        $canonical[$field] = $Candidate.$field
    }
    foreach ($mapName in @("image_digests", "interface_digests", "config_digests")) {
        $map = [ordered]@{}
        foreach ($property in @($Candidate.$mapName.PSObject.Properties | Sort-Object Name)) { $map[$property.Name] = $property.Value }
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

function Get-TestGitArtifactBinding {
    param(
        [Parameter(Mandatory)] [string] $Root,
        [Parameter(Mandatory)] [string] $Commit,
        [Parameter(Mandatory)] [string] $Kind,
        [Parameter(Mandatory)] [string] $Path
    )

    $blob = (& git -C $Root rev-parse "${Commit}:$Path").Trim()
    if ($LASTEXITCODE -ne 0 -or $blob -notmatch '^[0-9a-f]{40}$') { throw "ASSERTION_FAILED: fixture artifact must be committed path=$Path" }
    $processInfo = [System.Diagnostics.ProcessStartInfo]::new()
    $processInfo.FileName = "git"
    $processInfo.UseShellExecute = $false
    $processInfo.RedirectStandardOutput = $true
    $processInfo.RedirectStandardError = $true
    foreach ($argument in @("-C", $Root, "cat-file", "blob", "${Commit}:$Path")) {
        $processInfo.ArgumentList.Add($argument)
    }
    $process = [System.Diagnostics.Process]::new()
    $process.StartInfo = $processInfo
    $stream = [System.IO.MemoryStream]::new()
    try {
        if (-not $process.Start()) { throw "ASSERTION_FAILED: fixture artifact content must be read path=$Path" }
        $process.StandardOutput.BaseStream.CopyTo($stream)
        $errorText = $process.StandardError.ReadToEnd()
        $process.WaitForExit()
        if ($process.ExitCode -ne 0 -or [string]::IsNullOrWhiteSpace($errorText) -and $stream.Length -eq 0) {
            throw "ASSERTION_FAILED: fixture artifact content must be read path=$Path reason=$errorText"
        }
        $contentDigest = [Convert]::ToHexString([System.Security.Cryptography.SHA256]::HashData($stream.ToArray())).ToLowerInvariant()
    }
    finally {
        $stream.Dispose()
        $process.Dispose()
    }
    return [ordered]@{
        kind = $Kind
        path = $Path
        blob_oid = $blob
        content_digest = $contentDigest
    }
}

function Get-TestApprovalPayloadBytes {
    param([Parameter(Mandatory)] $Record)

    $canonical = [ordered]@{}
    foreach ($field in @("approval_id", "role", "approver", "decision", "candidate_id", "candidate_commit", "candidate_digest", "issued_at")) {
        $canonical[$field] = $Record.$field
    }
    return [System.Text.Encoding]::UTF8.GetBytes(($canonical | ConvertTo-Json -Depth 10 -Compress))
}

function Get-FixtureReceiptDigest {
    param([Parameter(Mandatory)] $Receipt)

    $module = Get-Module DeliveryGoals.Validation
    return & $module { param($Value) Get-DeliveryGoalReceiptDigest -Receipt $Value } $Receipt
}

function Get-TestDeliveryCandidateDigest {
    param(
        [Parameter(Mandatory)] [string] $CandidateCommit,
        [Parameter(Mandatory)] [string] $CandidateTree,
        [Parameter(Mandatory)] [string] $InputDigest,
        [Parameter(Mandatory)] $SourceBindings,
        [Parameter(Mandatory)] $EvidenceBindings
    )

    $canonical = [ordered]@{
        candidate_commit = $CandidateCommit
        candidate_tree = $CandidateTree
        input_digest = $InputDigest
        source_bindings = @($SourceBindings | Sort-Object path)
        evidence_bindings = @($EvidenceBindings | Sort-Object reference)
    }
    $bytes = [System.Text.Encoding]::UTF8.GetBytes((($canonical | ConvertTo-Json -Depth 30 | ConvertFrom-Json) | ConvertTo-Json -Depth 30 -Compress))
    return [Convert]::ToHexString([System.Security.Cryptography.SHA256]::HashData($bytes)).ToLowerInvariant()
}

function New-UnifiedDeployCandidateProjectFixture {
    param(
        [ValidateSet("NONE", "PRIVATE_PRODUCT_PEM", "DUPLICATE_PRODUCT_PUBLIC_KEY")]
        [string] $TrustMutation = "NONE"
    )

    $root = New-DeliveryGoalsProjectFixture
    $baseCommit = (& git -C $root rev-parse HEAD).Trim()
    $baseTree = (& git -C $root rev-parse "$baseCommit^{tree}").Trim()
    $sourceBindings = @("acceptance/release/v1/requirements.yaml", "acceptance/release/v1/interface-registry.yaml", "acceptance/release/v1/sprint-board.yaml" | ForEach-Object {
        [ordered]@{ path = $_; blob_oid = (& git -C $root rev-parse "${baseCommit}:$_").Trim() }
    })
    $evidenceRef = "sha256:$('a' * 64)"
    $evidenceBindings = @([ordered]@{ reference = $evidenceRef; binding_type = "EXTERNAL_SHA256"; digest = $evidenceRef })
    $goalPath = Join-Path $root "acceptance/release/v1/delivery-goals.yaml"
    $goalDocument = Get-Content -LiteralPath $goalPath -Raw | ConvertFrom-Json
    $receiptPath = Join-Path $root "acceptance/release/v1/delivery-receipts.yaml"
    $receiptDocument = Get-Content -LiteralPath $receiptPath -Raw | ConvertFrom-Json
    foreach ($pi in 0..6) {
        $goal = @($goalDocument.goals | Where-Object goal_id -ceq "GOAL-PI-$pi")[0]
        $goal.status = "DELIVERABLE"
        $goal.evidence_refs = @($evidenceRef)
        $key = [guid]::NewGuid().ToString()
        $receipt = [ordered]@{
            receipt_id = "DELIVERABLE-RECEIPT-$(([guid]$key).ToString('N').ToUpperInvariant())"
            goal_id = $goal.goal_id
            transition_receipt_id = "STATE-TRANSITION-RECEIPT-$(([guid]$key).ToString('N').ToUpperInvariant())"
            transition_receipt_digest = ("1" * 64)
            candidate_commit = $baseCommit
            candidate_tree = $baseTree
            input_digest = $goal.input_digest
            source_bindings = $sourceBindings
            evidence_bindings = $evidenceBindings
            candidate_digest = Get-TestDeliveryCandidateDigest -CandidateCommit $baseCommit -CandidateTree $baseTree -InputDigest $goal.input_digest -SourceBindings $sourceBindings -EvidenceBindings $evidenceBindings
            actor = "program-governance:unified-deploy-test"
            idempotency_key = $key
            transition_payload_digest = ("2" * 64)
            evidence_refs = @($evidenceRef)
            test_evidence = @($evidenceRef)
            recovery_evidence = @($evidenceRef)
            rollback_evidence = @($evidenceRef)
            decision = "DELIVERABLE"
            issued_at = "2026-09-02T00:00:00Z"
            receipt_digest = ("0" * 64)
        }
        $receipt = $receipt | ConvertTo-Json -Depth 30 | ConvertFrom-Json -DateKind String
        $receipt.receipt_digest = Get-FixtureReceiptDigest -Receipt $receipt
        $receiptDocument.deliverable_receipts = @($receiptDocument.deliverable_receipts) + @($receipt)
    }
    $goalDocument | ConvertTo-Json -Depth 30 | Set-Content -LiteralPath $goalPath -Encoding utf8 -NoNewline
    $receiptDocument | ConvertTo-Json -Depth 30 | Set-Content -LiteralPath $receiptPath -Encoding utf8 -NoNewline

    $composeRoot = Join-Path $root "infra/compose"
    $composePath = Join-Path $composeRoot "metaplatform.compose.yaml"
    [ordered]@{
        services = [ordered]@{
            platform = [ordered]@{ image = "registry.example.invalid/metaplatform/platform@sha256:$('b' * 64)" }
        }
        networks = [ordered]@{ platform = [ordered]@{} }
        volumes = [ordered]@{ platform_data = [ordered]@{} }
    } | ConvertTo-Json -Depth 20 | Set-Content -LiteralPath $composePath -Encoding utf8 -NoNewline

    $contractPath = Join-Path $composeRoot "unified-deploy.contract.yaml"
    $contract = Get-Content -LiteralPath $contractPath -Raw | ConvertFrom-Json
    $contract.implementation_status = "IMPLEMENTED"
    $contract.compose_file = "infra/compose/metaplatform.compose.yaml"
    foreach ($sectionName in @("services", "networks", "volumes", "bootstrap", "migrations", "seed", "health", "mvp_e2e", "fault_injection", "recovery", "rollback")) {
        $contract.$sectionName.status = "IMPLEMENTED"
    }
    $contract.services.required = @("platform")
    $contract.networks.required = @("platform")
    $contract.volumes.required = @("platform_data")
    foreach ($sectionName in @("bootstrap", "migrations", "seed", "health", "mvp_e2e", "fault_injection", "recovery", "rollback")) {
        $contract.$sectionName.command = "acceptance-command-$sectionName"
    }
    $contract | ConvertTo-Json -Depth 30 | Set-Content -LiteralPath $contractPath -Encoding utf8 -NoNewline
    $configRoot = Join-Path $root "config"
    New-Item -ItemType Directory -Path $configRoot -Force | Out-Null
    '{"environment":"local-unified-test"}' | Set-Content -LiteralPath (Join-Path $configRoot "platform.json") -Encoding utf8 -NoNewline
    $approvalRoles = @("product", "architecture", "security", "data", "operations", "release")
    $approvalKeys = [ordered]@{}
    $approvalAuthorities = [System.Collections.Generic.List[object]]::new()
    foreach ($role in $approvalRoles) {
        $key = [System.Security.Cryptography.RSA]::Create(2048)
        $keyId = "unified-deploy-$role-test-key"
        $approvalKeys[$role] = $key
        $publicKeyPem = $key.ExportSubjectPublicKeyInfoPem()
        if ($TrustMutation -ceq "PRIVATE_PRODUCT_PEM" -and $role -ceq "product") {
            $publicKeyPem = $key.ExportPkcs8PrivateKeyPem()
        }
        elseif ($TrustMutation -ceq "DUPLICATE_PRODUCT_PUBLIC_KEY" -and $role -ceq "architecture") {
            $publicKeyPem = $approvalKeys["product"].ExportSubjectPublicKeyInfoPem()
        }
        $approvalAuthorities.Add([ordered]@{
            role = $role
            approver = "test-$role-approver"
            key_id = $keyId
            signature_algorithm = "RSA_PSS_SHA256"
            public_key_pem = $publicKeyPem
        })
    }
    [ordered]@{
        schema_version = "1.0"
        authorities = @($approvalAuthorities)
    } | ConvertTo-Json -Depth 10 | Set-Content -LiteralPath (Join-Path $root "acceptance/release/v1/unified-deploy-approval-trust.json") -Encoding utf8 -NoNewline
    & git -C $root add -- acceptance infra config
    & git -C $root commit --quiet -m "test: add deliverable candidate artifacts"
    if ($LASTEXITCODE -ne 0) { throw "ASSERTION_FAILED: unified deploy fixture commit must be created" }
    $candidateCommit = (& git -C $root rev-parse HEAD).Trim()
    $artifactBindings = @(
        Get-TestGitArtifactBinding -Root $root -Commit $candidateCommit -Kind "GOAL_BOARD" -Path "acceptance/release/v1/delivery-goals.yaml"
        Get-TestGitArtifactBinding -Root $root -Commit $candidateCommit -Kind "DELIVERY_RECEIPTS" -Path "acceptance/release/v1/delivery-receipts.yaml"
        Get-TestGitArtifactBinding -Root $root -Commit $candidateCommit -Kind "SCHEMA_REGISTRY" -Path "acceptance/release/v1/migration-chain.yaml"
        Get-TestGitArtifactBinding -Root $root -Commit $candidateCommit -Kind "INTERFACE_REGISTRY" -Path "acceptance/release/v1/interface-registry.yaml"
        Get-TestGitArtifactBinding -Root $root -Commit $candidateCommit -Kind "CONFIG" -Path "config/platform.json"
        Get-TestGitArtifactBinding -Root $root -Commit $candidateCommit -Kind "COMPOSE_CONTRACT" -Path "infra/compose/unified-deploy.contract.yaml"
        Get-TestGitArtifactBinding -Root $root -Commit $candidateCommit -Kind "COMPOSE_FILE" -Path "infra/compose/metaplatform.compose.yaml"
        Get-TestGitArtifactBinding -Root $root -Commit $candidateCommit -Kind "APPROVAL_TRUST" -Path "acceptance/release/v1/unified-deploy-approval-trust.json"
    )
    $receipts = Get-Content -LiteralPath (Join-Path $root "acceptance/release/v1/delivery-receipts.yaml") -Raw | ConvertFrom-Json
    $piBindings = @(0..6 | ForEach-Object {
        $goalId = "GOAL-PI-$_"
        $receipt = @($receipts.deliverable_receipts | Where-Object goal_id -ceq $goalId)[0]
        [ordered]@{ goal_id = $goalId; receipt_id = $receipt.receipt_id; receipt_digest = $receipt.receipt_digest; input_digest = $receipt.input_digest }
    })
    $schemaBinding = @($artifactBindings | Where-Object kind -ceq "SCHEMA_REGISTRY")[0]
    $interfaceBinding = @($artifactBindings | Where-Object kind -ceq "INTERFACE_REGISTRY")[0]
    $configBinding = @($artifactBindings | Where-Object kind -ceq "CONFIG")[0]
    $composeBinding = @($artifactBindings | Where-Object kind -ceq "COMPOSE_FILE")[0]
    $candidate = [ordered]@{
        candidate_id = "UNIFIED-DEPLOY-CANDIDATE-TEST"
        goal_id = "GOAL-UNIFIED-DEPLOY"
        status = "FINAL"
        candidate_commit = $candidateCommit
        image_digests = [ordered]@{ platform = "sha256:$('b' * 64)" }
        schema_head = (Get-Content -LiteralPath (Join-Path $root "acceptance/release/v1/migration-chain.yaml") -Raw | ConvertFrom-Json).single_head
        schema_digest = $schemaBinding.content_digest
        interface_digests = [ordered]@{ "acceptance/release/v1/interface-registry.yaml" = $interfaceBinding.content_digest }
        config_digests = [ordered]@{ "config/platform.json" = $configBinding.content_digest }
        compose_digest = $composeBinding.content_digest
        pi_deliverable_bindings = $piBindings
        artifact_bindings = $artifactBindings
        candidate_digest = ("0" * 64)
        approvals = @()
        issued_at = "2026-09-02T00:00:00Z"
    }
    $candidate = $candidate | ConvertTo-Json -Depth 30 | ConvertFrom-Json -DateKind String
    $candidate.candidate_digest = Get-TestUnifiedCandidateDigest -Candidate $candidate
    $approvalRoot = Join-Path $root "evidence/unified-deploy/approvals"
    New-Item -ItemType Directory -Path $approvalRoot -Force | Out-Null
    $approvalRecords = [System.Collections.Generic.List[object]]::new()
    for ($index = 0; $index -lt $approvalRoles.Count; $index++) {
        $role = $approvalRoles[$index]
        $record = [ordered]@{
            approval_id = "UNIFIED-DEPLOY-APPROVAL-$($role.ToUpperInvariant())"
            role = $role
            approver = "test-$role-approver"
            decision = "APPROVED"
            candidate_id = $candidate.candidate_id
            candidate_commit = $candidate.candidate_commit
            candidate_digest = $candidate.candidate_digest
            issued_at = "2026-09-02T00:00:00Z"
            key_id = "unified-deploy-$role-test-key"
            signature_algorithm = "RSA_PSS_SHA256"
            signature = "unsigned"
        }
        $record = $record | ConvertTo-Json -Depth 10 | ConvertFrom-Json -DateKind String
        $signingKey = $approvalKeys[$role]
        if ($TrustMutation -ceq "DUPLICATE_PRODUCT_PUBLIC_KEY" -and $role -ceq "architecture") {
            $signingKey = $approvalKeys["product"]
        }
        $record.signature = [Convert]::ToBase64String($signingKey.SignData(
            (Get-TestApprovalPayloadBytes -Record $record),
            [System.Security.Cryptography.HashAlgorithmName]::SHA256,
            [System.Security.Cryptography.RSASignaturePadding]::Pss
        ))
        $approvalPath = "evidence/unified-deploy/approvals/$role.json"
        $record | ConvertTo-Json -Depth 10 | Set-Content -LiteralPath (Join-Path $root $approvalPath) -Encoding utf8 -NoNewline
        $approvalRecords.Add([pscustomobject]@{ role = $role; approval_id = $record.approval_id; path = $approvalPath })
    }
    & git -C $root add -- evidence
    & git -C $root commit --quiet -m "test: add signed candidate approvals"
    if ($LASTEXITCODE -ne 0) { throw "ASSERTION_FAILED: signed approval fixture commit must be created" }
    $approvalCommit = (& git -C $root rev-parse HEAD).Trim()
    $candidate.approvals = @($approvalRecords | ForEach-Object {
        $blob = (& git -C $root rev-parse "${approvalCommit}:$($_.path)").Trim()
        [ordered]@{ role = $_.role; approval_id = $_.approval_id; approval_commit = $approvalCommit; approval_path = $_.path; approval_blob = $blob }
    })
    [ordered]@{ schema_version = "1.0"; candidates = @($candidate) } | ConvertTo-Json -Depth 30 | Set-Content -LiteralPath (Join-Path $root "acceptance/release/v1/unified-deploy-candidate.yaml") -Encoding utf8 -NoNewline
    foreach ($key in $approvalKeys.Values) { $key.Dispose() }
    return $root
}

$unifiedVerifyCommandPath = Join-Path $projectRoot "scripts/verify-unified-deploy.ps1"
$unifiedRunCommandPath = Join-Path $projectRoot "scripts/run-unified-deploy.ps1"
foreach ($commandPath in @($unifiedVerifyCommandPath, $unifiedRunCommandPath)) {
    if (-not (Test-Path -LiteralPath $commandPath -PathType Leaf)) {
        throw "ASSERTION_FAILED: unified deployment command must exist path=$commandPath"
    }
}

$nonDeliverableRoot = New-DeliveryGoalsProjectFixture
try {
    foreach ($status in @("PLANNED", "READY", "ACTIVE", "BLOCKED", "INVALIDATED")) {
        $goalPath = Join-Path $nonDeliverableRoot "acceptance/release/v1/delivery-goals.yaml"
        $goals = Get-Content -LiteralPath $goalPath -Raw | ConvertFrom-Json
        ($goals.goals | Where-Object goal_id -eq "GOAL-PI-6").status = $status
        $goals | ConvertTo-Json -Depth 30 | Set-Content -LiteralPath $goalPath -Encoding utf8 -NoNewline
        $readiness = Test-UnifiedDeployReadiness -ProjectRoot $nonDeliverableRoot
        if ($readiness.Code -ne "UNIFIED_DEPLOY_NOT_READY" -or $readiness.ExecutionReady) {
            throw "ASSERTION_FAILED: a PI at $status must refuse unified deployment actual=$($readiness.Code)"
        }
        $script:assertions++
    }
}
finally {
    Remove-Item -LiteralPath $nonDeliverableRoot -Recurse -Force
}

$candidateFixtureRoot = New-UnifiedDeployCandidateProjectFixture
try {
    $candidatePath = Join-Path $candidateFixtureRoot "acceptance/release/v1/unified-deploy-candidate.yaml"
    $validCandidateRaw = Get-Content -LiteralPath $candidatePath -Raw
    $candidateReadiness = Test-UnifiedDeployCandidate -ProjectRoot $candidateFixtureRoot
    if ($candidateReadiness.Status -ne "PASSED" -or -not $candidateReadiness.ExecutionReady) {
        throw "ASSERTION_FAILED: complete cumulative Compose candidate must reach the readiness branch actual=$($candidateReadiness.Code):$($candidateReadiness.Detail)"
    }
    $script:assertions++

    $candidateDocument = $validCandidateRaw | ConvertFrom-Json
    $candidateTree = (& git -C $candidateFixtureRoot rev-parse "$($candidateDocument.candidates[0].candidate_commit)^{tree}").Trim()
    $detachedCandidateCommit = (& git -C $candidateFixtureRoot commit-tree $candidateTree -m "test: detached candidate").Trim()
    if ($LASTEXITCODE -ne 0 -or $detachedCandidateCommit -notmatch '^[0-9a-f]{40}$') {
        throw "ASSERTION_FAILED: detached candidate fixture commit must be created"
    }
    $candidateDocument.candidates[0].candidate_commit = $detachedCandidateCommit
    $candidateDocument.candidates[0].candidate_digest = Get-TestUnifiedCandidateDigest -Candidate $candidateDocument.candidates[0]
    $candidateDocument | ConvertTo-Json -Depth 30 | Set-Content -LiteralPath $candidatePath -Encoding utf8 -NoNewline
    $detachedCandidate = Test-UnifiedDeployCandidate -ProjectRoot $candidateFixtureRoot
    if ($detachedCandidate.Code -ne "UNIFIED_DEPLOY_CANDIDATE_INVALID" -or $detachedCandidate.Detail -notmatch "current release lineage") {
        throw "ASSERTION_FAILED: a detached candidate commit must stable-fail release lineage validation detail=$($detachedCandidate.Detail)"
    }
    $script:assertions++
    Set-Content -LiteralPath $candidatePath -Value $validCandidateRaw -Encoding utf8 -NoNewline

    foreach ($field in @("candidate_commit", "image_digests", "schema_head", "schema_digest", "interface_digests", "config_digests", "compose_digest", "pi_deliverable_bindings", "artifact_bindings")) {
        $candidateDocument = $validCandidateRaw | ConvertFrom-Json
        $candidateDocument.candidates[0].PSObject.Properties.Remove($field)
        $candidateDocument | ConvertTo-Json -Depth 30 | Set-Content -LiteralPath $candidatePath -Encoding utf8 -NoNewline
        $invalidCandidate = Test-UnifiedDeployCandidate -ProjectRoot $candidateFixtureRoot
        if ($invalidCandidate.Code -ne "UNIFIED_DEPLOY_CANDIDATE_INVALID" -or $invalidCandidate.ExecutionReady) {
            throw "ASSERTION_FAILED: missing $field must invalidate the candidate actual=$($invalidCandidate.Code)"
        }
        $script:assertions++
    }
    Set-Content -LiteralPath $candidatePath -Value $validCandidateRaw -Encoding utf8 -NoNewline

    $candidateDocument = $validCandidateRaw | ConvertFrom-Json
    $candidateDocument.candidates[0].image_digests.platform = "sha256:$('f' * 64)"
    $candidateDocument.candidates[0].candidate_digest = Get-TestUnifiedCandidateDigest -Candidate $candidateDocument.candidates[0]
    $candidateDocument | ConvertTo-Json -Depth 30 | Set-Content -LiteralPath $candidatePath -Encoding utf8 -NoNewline
    $imageMismatch = Test-UnifiedDeployCandidate -ProjectRoot $candidateFixtureRoot
    if ($imageMismatch.Code -ne "UNIFIED_DEPLOY_CANDIDATE_INVALID" -or $imageMismatch.ExecutionReady) {
        throw "ASSERTION_FAILED: candidate and Compose image Digests must match"
    }
    $script:assertions++
    Set-Content -LiteralPath $candidatePath -Value $validCandidateRaw -Encoding utf8 -NoNewline

    $candidateDocument = $validCandidateRaw | ConvertFrom-Json
    $candidateDocument.candidates[0].pi_deliverable_bindings[0].receipt_id = "DELIVERABLE-RECEIPT-NOT-ACTIVE"
    $candidateDocument.candidates[0].candidate_digest = Get-TestUnifiedCandidateDigest -Candidate $candidateDocument.candidates[0]
    $candidateDocument | ConvertTo-Json -Depth 30 | Set-Content -LiteralPath $candidatePath -Encoding utf8 -NoNewline
    $fakePiReceipt = Test-UnifiedDeployCandidate -ProjectRoot $candidateFixtureRoot
    if ($fakePiReceipt.Code -ne "UNIFIED_DEPLOY_CANDIDATE_INVALID" -or $fakePiReceipt.Detail -notmatch "PI deliverable binding") {
        throw "ASSERTION_FAILED: candidate must resolve all seven active PI receipts from its committed Goal Board and receipt blobs detail=$($fakePiReceipt.Detail)"
    }
    $script:assertions++
    Set-Content -LiteralPath $candidatePath -Value $validCandidateRaw -Encoding utf8 -NoNewline

    $candidateDocument = $validCandidateRaw | ConvertFrom-Json
    (@($candidateDocument.candidates[0].artifact_bindings | Where-Object kind -ceq "INTERFACE_REGISTRY")[0]).content_digest = ("f" * 64)
    $candidateDocument.candidates[0].candidate_digest = Get-TestUnifiedCandidateDigest -Candidate $candidateDocument.candidates[0]
    $candidateDocument | ConvertTo-Json -Depth 30 | Set-Content -LiteralPath $candidatePath -Encoding utf8 -NoNewline
    $fakeRegistryDigest = Test-UnifiedDeployCandidate -ProjectRoot $candidateFixtureRoot
    if ($fakeRegistryDigest.Code -ne "UNIFIED_DEPLOY_CANDIDATE_INVALID" -or $fakeRegistryDigest.Detail -notmatch "artifact binding") {
        throw "ASSERTION_FAILED: candidate must derive interface Digest from the candidate Git blob detail=$($fakeRegistryDigest.Detail)"
    }
    $script:assertions++
    Set-Content -LiteralPath $candidatePath -Value $validCandidateRaw -Encoding utf8 -NoNewline

    $candidateDocument = $validCandidateRaw | ConvertFrom-Json
    $candidateDocument.candidates[0].approvals[1].approval_id = $candidateDocument.candidates[0].approvals[0].approval_id
    $candidateDocument.candidates[0].approvals[1].approval_commit = $candidateDocument.candidates[0].approvals[0].approval_commit
    $candidateDocument.candidates[0].approvals[1].approval_path = $candidateDocument.candidates[0].approvals[0].approval_path
    $candidateDocument.candidates[0].approvals[1].approval_blob = $candidateDocument.candidates[0].approvals[0].approval_blob
    $candidateDocument | ConvertTo-Json -Depth 30 | Set-Content -LiteralPath $candidatePath -Encoding utf8 -NoNewline
    $reusedApproval = Test-UnifiedDeployCandidate -ProjectRoot $candidateFixtureRoot
    if ($reusedApproval.Code -ne "UNIFIED_DEPLOY_CANDIDATE_INVALID" -or $reusedApproval.Detail -notmatch "approval") {
        throw "ASSERTION_FAILED: candidate must reject a reused or unresolved approval record detail=$($reusedApproval.Detail)"
    }
    $script:assertions++
    Set-Content -LiteralPath $candidatePath -Value $validCandidateRaw -Encoding utf8 -NoNewline

    $productApprovalPath = Join-Path $candidateFixtureRoot "evidence/unified-deploy/approvals/product.json"
    $validProductApprovalRaw = Get-Content -LiteralPath $productApprovalPath -Raw
    $candidateDocument = $validCandidateRaw | ConvertFrom-Json
    $productApproval = $validProductApprovalRaw | ConvertFrom-Json
    $productApproval.issued_at = "2026-09-02T00:00:01Z"
    $productApproval | ConvertTo-Json -Depth 10 | Set-Content -LiteralPath $productApprovalPath -Encoding utf8 -NoNewline
    & git -C $candidateFixtureRoot add -- evidence/unified-deploy/approvals/product.json
    & git -C $candidateFixtureRoot commit --quiet -m "test: alter signed approval payload"
    if ($LASTEXITCODE -ne 0) { throw "ASSERTION_FAILED: altered approval fixture commit must be created" }
    $alteredApprovalCommit = (& git -C $candidateFixtureRoot rev-parse HEAD).Trim()
    $candidateDocument.candidates[0].approvals[0].approval_commit = $alteredApprovalCommit
    $candidateDocument.candidates[0].approvals[0].approval_blob = (& git -C $candidateFixtureRoot rev-parse "${alteredApprovalCommit}:evidence/unified-deploy/approvals/product.json").Trim()
    $candidateDocument | ConvertTo-Json -Depth 30 | Set-Content -LiteralPath $candidatePath -Encoding utf8 -NoNewline
    $alteredApproval = Test-UnifiedDeployCandidate -ProjectRoot $candidateFixtureRoot
    if ($alteredApproval.Code -ne "UNIFIED_DEPLOY_CANDIDATE_INVALID" -or $alteredApproval.Detail -notmatch "cryptographic signature") {
        throw "ASSERTION_FAILED: an altered signed approval must stable-fail cryptographic verification detail=$($alteredApproval.Detail)"
    }
    $script:assertions++
    Set-Content -LiteralPath $productApprovalPath -Value $validProductApprovalRaw -Encoding utf8 -NoNewline
    & git -C $candidateFixtureRoot add -- evidence/unified-deploy/approvals/product.json
    & git -C $candidateFixtureRoot commit --quiet -m "test: restore product approval"
    if ($LASTEXITCODE -ne 0) { throw "ASSERTION_FAILED: restored approval fixture commit must be created" }
    Set-Content -LiteralPath $candidatePath -Value $validCandidateRaw -Encoding utf8 -NoNewline

    $candidateDocument = $validCandidateRaw | ConvertFrom-Json
    $productApproval = $validProductApprovalRaw | ConvertFrom-Json
    $productApproval.signature = ""
    $productApproval | ConvertTo-Json -Depth 10 | Set-Content -LiteralPath $productApprovalPath -Encoding utf8 -NoNewline
    & git -C $candidateFixtureRoot add -- evidence/unified-deploy/approvals/product.json
    & git -C $candidateFixtureRoot commit --quiet -m "test: remove approval signature"
    if ($LASTEXITCODE -ne 0) { throw "ASSERTION_FAILED: unsigned approval fixture commit must be created" }
    $unsignedApprovalCommit = (& git -C $candidateFixtureRoot rev-parse HEAD).Trim()
    $candidateDocument.candidates[0].approvals[0].approval_commit = $unsignedApprovalCommit
    $candidateDocument.candidates[0].approvals[0].approval_blob = (& git -C $candidateFixtureRoot rev-parse "${unsignedApprovalCommit}:evidence/unified-deploy/approvals/product.json").Trim()
    $candidateDocument | ConvertTo-Json -Depth 30 | Set-Content -LiteralPath $candidatePath -Encoding utf8 -NoNewline
    $unsignedApproval = Test-UnifiedDeployCandidate -ProjectRoot $candidateFixtureRoot
    if ($unsignedApproval.Code -ne "UNIFIED_DEPLOY_CANDIDATE_INVALID" -or $unsignedApproval.Detail -notmatch "cryptographic signature") {
        throw "ASSERTION_FAILED: an unsigned approval must stable-fail cryptographic verification detail=$($unsignedApproval.Detail)"
    }
    $script:assertions++
    Set-Content -LiteralPath $productApprovalPath -Value $validProductApprovalRaw -Encoding utf8 -NoNewline
    & git -C $candidateFixtureRoot add -- evidence/unified-deploy/approvals/product.json
    & git -C $candidateFixtureRoot commit --quiet -m "test: restore signed product approval"
    if ($LASTEXITCODE -ne 0) { throw "ASSERTION_FAILED: signed approval restore commit must be created" }
    Set-Content -LiteralPath $candidatePath -Value $validCandidateRaw -Encoding utf8 -NoNewline

    $candidateDocument = $validCandidateRaw | ConvertFrom-Json
    $productApproval = $validProductApprovalRaw | ConvertFrom-Json
    $untrustedKey = [System.Security.Cryptography.RSA]::Create(2048)
    try {
        $productApproval.key_id = "untrusted-product-key"
        $productApproval.signature = [Convert]::ToBase64String($untrustedKey.SignData(
            (Get-TestApprovalPayloadBytes -Record $productApproval),
            [System.Security.Cryptography.HashAlgorithmName]::SHA256,
            [System.Security.Cryptography.RSASignaturePadding]::Pss
        ))
    }
    finally {
        $untrustedKey.Dispose()
    }
    $productApproval | ConvertTo-Json -Depth 10 | Set-Content -LiteralPath $productApprovalPath -Encoding utf8 -NoNewline
    & git -C $candidateFixtureRoot add -- evidence/unified-deploy/approvals/product.json
    & git -C $candidateFixtureRoot commit --quiet -m "test: use untrusted approval key"
    if ($LASTEXITCODE -ne 0) { throw "ASSERTION_FAILED: untrusted approval fixture commit must be created" }
    $untrustedApprovalCommit = (& git -C $candidateFixtureRoot rev-parse HEAD).Trim()
    $candidateDocument.candidates[0].approvals[0].approval_commit = $untrustedApprovalCommit
    $candidateDocument.candidates[0].approvals[0].approval_blob = (& git -C $candidateFixtureRoot rev-parse "${untrustedApprovalCommit}:evidence/unified-deploy/approvals/product.json").Trim()
    $candidateDocument | ConvertTo-Json -Depth 30 | Set-Content -LiteralPath $candidatePath -Encoding utf8 -NoNewline
    $untrustedApproval = Test-UnifiedDeployCandidate -ProjectRoot $candidateFixtureRoot
    if ($untrustedApproval.Code -ne "UNIFIED_DEPLOY_CANDIDATE_INVALID" -or $untrustedApproval.Detail -notmatch "trusted approval authority") {
        throw "ASSERTION_FAILED: an untrusted approval key must stable-fail authorization detail=$($untrustedApproval.Detail)"
    }
    $script:assertions++
    Set-Content -LiteralPath $candidatePath -Value $validCandidateRaw -Encoding utf8 -NoNewline

    $composePath = Join-Path $candidateFixtureRoot "infra/compose/metaplatform.compose.yaml"
    $validComposeRaw = Get-Content -LiteralPath $composePath -Raw
    $composeDocument = $validComposeRaw | ConvertFrom-Json
    $composeDocument.services.platform = $null
    $composeDocument | ConvertTo-Json -Depth 30 | Set-Content -LiteralPath $composePath -Encoding utf8 -NoNewline
    $candidateDocument = $validCandidateRaw | ConvertFrom-Json
    $candidateDocument.candidates[0].compose_digest = (Get-FileHash -LiteralPath $composePath -Algorithm SHA256).Hash.ToLowerInvariant()
    $candidateDocument.candidates[0].candidate_digest = Get-TestUnifiedCandidateDigest -Candidate $candidateDocument.candidates[0]
    $candidateDocument | ConvertTo-Json -Depth 30 | Set-Content -LiteralPath $candidatePath -Encoding utf8 -NoNewline
    $malformedService = Test-UnifiedDeployCandidate -ProjectRoot $candidateFixtureRoot
    if ($malformedService.Code -ne "UNIFIED_DEPLOY_CANDIDATE_INVALID" -or $malformedService.ExecutionReady) {
        throw "ASSERTION_FAILED: malformed Compose service must fail closed"
    }
    $script:assertions++
    Set-Content -LiteralPath $composePath -Value $validComposeRaw -Encoding utf8 -NoNewline
    Set-Content -LiteralPath $candidatePath -Value $validCandidateRaw -Encoding utf8 -NoNewline

    $contractPath = Join-Path $candidateFixtureRoot "infra/compose/unified-deploy.contract.yaml"
    $validContractRaw = Get-Content -LiteralPath $contractPath -Raw
    $contract = $validContractRaw | ConvertFrom-Json
    $contract.PSObject.Properties.Remove("fault_injection")
    $contract | ConvertTo-Json -Depth 30 | Set-Content -LiteralPath $contractPath -Encoding utf8 -NoNewline
    $contractInvalid = Test-UnifiedDeployCandidate -ProjectRoot $candidateFixtureRoot
    if ($contractInvalid.Code -ne "UNIFIED_DEPLOY_CANDIDATE_INVALID" -or $contractInvalid.ExecutionReady) {
        throw "ASSERTION_FAILED: cumulative Compose contract must include fault injection"
    }
    $script:assertions++
    Set-Content -LiteralPath $contractPath -Value $validContractRaw -Encoding utf8 -NoNewline

    $contract = $validContractRaw | ConvertFrom-Json
    $contract.services.PSObject.Properties.Remove("required")
    $contract | ConvertTo-Json -Depth 30 | Set-Content -LiteralPath $contractPath -Encoding utf8 -NoNewline
    $malformedContract = Test-UnifiedDeployCandidate -ProjectRoot $candidateFixtureRoot
    if ($malformedContract.Code -ne "UNIFIED_DEPLOY_CANDIDATE_INVALID" -or $malformedContract.ExecutionReady) {
        throw "ASSERTION_FAILED: malformed Compose contract must fail with a stable candidate error"
    }
    $script:assertions++
    Set-Content -LiteralPath $contractPath -Value $validContractRaw -Encoding utf8 -NoNewline

    foreach ($topLevelValue in @("null", '"scalar"', "[]")) {
        Set-Content -LiteralPath $contractPath -Value $topLevelValue -Encoding utf8 -NoNewline
        $topLevelContract = Test-UnifiedDeployCandidate -ProjectRoot $candidateFixtureRoot
        if ($topLevelContract.Code -ne "UNIFIED_DEPLOY_CANDIDATE_INVALID" -or $topLevelContract.ExecutionReady) {
            throw "ASSERTION_FAILED: null/scalar/array Compose contract must stable-fail candidate validation value=$topLevelValue"
        }
        $script:assertions++
    }
    Set-Content -LiteralPath $contractPath -Value $validContractRaw -Encoding utf8 -NoNewline

    foreach ($topLevelValue in @("null", '"scalar"', "[]")) {
        Set-Content -LiteralPath $composePath -Value $topLevelValue -Encoding utf8 -NoNewline
        $topLevelCompose = Test-UnifiedDeployCandidate -ProjectRoot $candidateFixtureRoot
        if ($topLevelCompose.Code -ne "UNIFIED_DEPLOY_CANDIDATE_INVALID" -or $topLevelCompose.ExecutionReady) {
            throw "ASSERTION_FAILED: null/scalar/array Compose input must stable-fail candidate validation value=$topLevelValue"
        }
        $script:assertions++
    }
    Set-Content -LiteralPath $composePath -Value $validComposeRaw -Encoding utf8 -NoNewline

    $candidateDocument = $validCandidateRaw | ConvertFrom-Json
    $evidenceBlob = (& git -C $candidateFixtureRoot rev-parse "$($candidateDocument.candidates[0].candidate_commit):evidence/committed.json").Trim()
    $gitEvidence = [ordered]@{ path = "evidence/committed.json"; blob_oid = $evidenceBlob }
    $validReceipt = [ordered]@{
        receipt_id = "UNIFIED-DEPLOY-RECEIPT-EVIDENCE-BINDINGS"
        candidate_id = $candidateDocument.candidates[0].candidate_id
        candidate_digest = $candidateDocument.candidates[0].candidate_digest
        local_compose_evidence = @($gitEvidence)
        topology_evidence_refs = @("sha256:$('2' * 64)")
        recovery_evidence = @("sha256:$('3' * 64)")
        rollback_evidence = @("sha256:$('4' * 64)")
        decision = "PASSED"
        issued_at = "2026-09-02T00:00:00Z"
        receipt_digest = ("0" * 64)
    }
    $validReceipt = $validReceipt | ConvertTo-Json -Depth 30 | ConvertFrom-Json -DateKind String
    $validReceipt.receipt_digest = Get-FixtureReceiptDigest -Receipt $validReceipt
    [ordered]@{ schema_version = "1.0"; receipts = @($validReceipt) } | ConvertTo-Json -Depth 30 | Set-Content -LiteralPath (Join-Path $candidateFixtureRoot "acceptance/release/v1/unified-deploy-receipts.yaml") -Encoding utf8 -NoNewline
    $boundReceipt = Test-UnifiedDeployCandidate -ProjectRoot $candidateFixtureRoot
    if ($boundReceipt.Status -ne "PASSED") {
        throw "ASSERTION_FAILED: immutable sha256 and candidate Git blob receipt evidence must validate detail=$($boundReceipt.Detail)"
    }
    $script:assertions++

    $validReceipt.local_compose_evidence = @("evidence/committed.json")
    $validReceipt.receipt_digest = Get-FixtureReceiptDigest -Receipt $validReceipt
    [ordered]@{ schema_version = "1.0"; receipts = @($validReceipt) } | ConvertTo-Json -Depth 30 | Set-Content -LiteralPath (Join-Path $candidateFixtureRoot "acceptance/release/v1/unified-deploy-receipts.yaml") -Encoding utf8 -NoNewline
    $mutableReceiptEvidence = Test-UnifiedDeployCandidate -ProjectRoot $candidateFixtureRoot
    if ($mutableReceiptEvidence.Code -ne "UNIFIED_DEPLOY_CANDIDATE_INVALID" -or $mutableReceiptEvidence.ExecutionReady) {
        throw "ASSERTION_FAILED: arbitrary mutable path evidence must invalidate a unified PASSED receipt"
    }
    $script:assertions++

    $candidateDocument = $validCandidateRaw | ConvertFrom-Json
    [ordered]@{
        schema_version = "1.0"
        receipts = @([ordered]@{
            receipt_id = "UNIFIED-DEPLOY-RECEIPT-TAMPERED"
            candidate_id = $candidateDocument.candidates[0].candidate_id
            candidate_digest = $candidateDocument.candidates[0].candidate_digest
            local_compose_evidence = @("sha256:$('1' * 64)")
            topology_evidence_refs = @("sha256:$('2' * 64)")
            recovery_evidence = @("sha256:$('3' * 64)")
            rollback_evidence = @("sha256:$('4' * 64)")
            decision = "FAILED"
            issued_at = "2026-09-02T00:00:00Z"
            receipt_digest = ("0" * 64)
        })
    } | ConvertTo-Json -Depth 30 | Set-Content -LiteralPath (Join-Path $candidateFixtureRoot "acceptance/release/v1/unified-deploy-receipts.yaml") -Encoding utf8 -NoNewline
    $tamperedReceipt = Test-UnifiedDeployCandidate -ProjectRoot $candidateFixtureRoot
    if ($tamperedReceipt.Code -ne "UNIFIED_DEPLOY_CANDIDATE_INVALID" -or $tamperedReceipt.ExecutionReady) {
        throw "ASSERTION_FAILED: unified deployment receipt content must bind its immutable Digest"
    }
    $script:assertions++
}
finally {
    Remove-Item -LiteralPath $candidateFixtureRoot -Recurse -Force
}

foreach ($trustCase in @(
    [pscustomobject]@{ Name = "private key PEM trust authority"; Mutation = "PRIVATE_PRODUCT_PEM"; Detail = "public-key PEM" },
    [pscustomobject]@{ Name = "duplicate public key trust authority"; Mutation = "DUPLICATE_PRODUCT_PUBLIC_KEY"; Detail = "public key is reused" }
)) {
    $trustFixtureRoot = New-UnifiedDeployCandidateProjectFixture -TrustMutation $trustCase.Mutation
    try {
        $trustResult = Test-UnifiedDeployCandidate -ProjectRoot $trustFixtureRoot
        if ($trustResult.Code -ne "UNIFIED_DEPLOY_CANDIDATE_INVALID" -or $trustResult.ExecutionReady -or $trustResult.Detail -notmatch $trustCase.Detail) {
            throw "ASSERTION_FAILED: $($trustCase.Name) must fail closed actual=$($trustResult.Code):$($trustResult.Detail)"
        }
        $script:assertions++
    }
    finally {
        Remove-Item -LiteralPath $trustFixtureRoot -Recurse -Force
    }
}

$receiptWithGaClaim = [ordered]@{
    schema_version = "1.0"
    receipts = @([ordered]@{
        receipt_id = "UNIFIED-DEPLOY-RECEIPT-TEST"
        candidate_id = "UNIFIED-DEPLOY-CANDIDATE-TEST"
        candidate_digest = ("0" * 64)
        local_compose_evidence = @("sha256:$('1' * 64)")
        topology_evidence_refs = @("sha256:$('2' * 64)")
        recovery_evidence = @("sha256:$('3' * 64)")
        rollback_evidence = @("sha256:$('4' * 64)")
        decision = "PASSED"
        issued_at = "2026-09-02T00:00:00Z"
        receipt_digest = ("5" * 64)
        platform_ga = "PASSED"
    })
}
if (($receiptWithGaClaim | ConvertTo-Json -Depth 30) | Test-Json -SchemaFile (Join-Path $releaseRoot "unified-deploy-receipts.schema.json") -ErrorAction SilentlyContinue) {
    throw "ASSERTION_FAILED: local unified deployment receipt must not own platform-ga"
}
$script:assertions++

$receiptsBeforeRunner = Get-Content -LiteralPath (Join-Path $releaseRoot "unified-deploy-receipts.yaml") -Raw
$runnerOutput = & pwsh -NoProfile -File $unifiedRunCommandPath -ProjectRoot $projectRoot 2>&1
$runnerExitCode = $LASTEXITCODE
$receiptsAfterRunner = Get-Content -LiteralPath (Join-Path $releaseRoot "unified-deploy-receipts.yaml") -Raw
if ($runnerExitCode -eq 0 -or (@($runnerOutput) -join "`n") -notmatch "UNIFIED_DEPLOY_NOT_READY" -or $receiptsAfterRunner -cne $receiptsBeforeRunner) {
    throw "ASSERTION_FAILED: planned repository runner must fail closed without creating a receipt output=$(@($runnerOutput) -join ' ')"
}
$script:assertions++

function Invoke-DeliveryGoalMutation {
    param([Parameter(Mandatory)] [scriptblock] $Mutate)

    $fixtureRoot = New-DeliveryGoalsProjectFixture
    try {
        & $Mutate $fixtureRoot
        return Test-DeliveryGoals -ProjectRoot $fixtureRoot -RequireDeliverable:$false
    }
    finally {
        Remove-Item -LiteralPath $fixtureRoot -Recurse -Force
    }
}

function Assert-DeliveryGoalDocumentFailure {
    param(
        [Parameter(Mandatory)] [string] $Name,
        [Parameter(Mandatory)] [string] $Expected,
        [Parameter(Mandatory)] [scriptblock] $Mutate
    )

    $fixtureRoot = New-DeliveryGoalsProjectFixture
    try {
        & $Mutate $fixtureRoot
        $result = Test-DeliveryGoals -ProjectRoot $fixtureRoot -RequireDeliverable:$false
        if (@($result.Failures | ForEach-Object Code) -notcontains $Expected) {
            throw "ASSERTION_FAILED: $Name expected=$Expected actual=$((@($result.Failures | ForEach-Object Code)) -join ',')"
        }
        $script:assertions++
    }
    finally {
        Remove-Item -LiteralPath $fixtureRoot -Recurse -Force
    }
}

$documentReferenceRoot = New-DeliveryGoalsProjectFixture
try {
    $documentReferenceResult = Test-DeliveryGoals -ProjectRoot $documentReferenceRoot -RequireDeliverable:$false
    if ($documentReferenceResult.Status -ne "PASSED") {
        throw "ASSERTION_FAILED: complete PI and Sprint Goal ID references must validate actual=$((@($documentReferenceResult.Failures | ForEach-Object Code)) -join ',')"
    }
    $script:assertions++
}
finally {
    Remove-Item -LiteralPath $documentReferenceRoot -Recurse -Force
}

Assert-DeliveryGoalDocumentFailure -Name "missing PI reference" -Expected "DELIVERY_GOAL_DOCUMENT_REFERENCE_MISSING" -Mutate {
    param($root)
    $path = Join-Path $root "docs/superpowers/iterations/pi-4-ontology-factory-dynamic-employee.md"
    $content = Get-Content -LiteralPath $path -Raw
    $content = $content -replace '(?m)^- Goal ID: GOAL-PI-4\r?\n', ''
    Set-Content -LiteralPath $path -Value $content -Encoding utf8 -NoNewline
}

Assert-DeliveryGoalDocumentFailure -Name "Sprint document has a different Goal ID" -Expected "DELIVERY_GOAL_DOCUMENT_REFERENCE_MISMATCH" -Mutate {
    param($root)
    $path = Join-Path $root "docs/superpowers/iterations/sprints/sprint-4.2.md"
    $content = Get-Content -LiteralPath $path -Raw
    $content = $content -replace '(?m)^- Goal ID: GOAL-SPRINT-4\.2\r?$', "- Goal ID: GOAL-SPRINT-4.2`r`n- Goal ID: GOAL-SPRINT-4.1"
    Set-Content -LiteralPath $path -Value $content -Encoding utf8 -NoNewline
}

Assert-DeliveryGoalDocumentFailure -Name "Sprint delivery semantics weakened" -Expected "DELIVERY_GOAL_DOCUMENT_SEMANTICS_INVALID" -Mutate {
    param($root)
    $path = Join-Path $root "docs/superpowers/iterations/sprints/sprint-4.2.md"
    $content = Get-Content -LiteralPath $path -Raw
    $content = $content -replace 'DELIVERABLE is pre-deployment readiness only; it is not Feature Done, PI Exit, deployment, Docker execution, or GA\.', 'DELIVERABLE is deployment ready.'
    Set-Content -LiteralPath $path -Value $content -Encoding utf8 -NoNewline
}

Assert-DeliveryGoalDocumentFailure -Name "Sprint source authority replaced by Board" -Expected "DELIVERY_GOAL_DOCUMENT_REFERENCE_MISSING" -Mutate {
    param($root)
    $path = Join-Path $root "docs/superpowers/iterations/sprints/sprint-4.2.md"
    $content = Get-Content -LiteralPath $path -Raw
    $content = $content -replace 'Requirement Traceability Matrix \(acceptance/release/v1/requirements\.yaml\) and Interface Registry \(acceptance/release/v1/interface-registry\.yaml\); sprint assignment is in acceptance/release/v1/sprint-board\.yaml\.', 'requirement_ids and interface_ids in acceptance/release/v1/sprint-board.yaml.'
    Set-Content -LiteralPath $path -Value $content -Encoding utf8 -NoNewline
}

Assert-DeliveryGoalDocumentFailure -Name "master governance reference missing" -Expected "DELIVERY_GOAL_GOVERNANCE_REFERENCE_MISSING" -Mutate {
    param($root)
    $path = Join-Path $root "docs/superpowers/plans/2026-09-01-metaplatform-agile-program-delivery.md"
    $content = Get-Content -LiteralPath $path -Raw
    $content = $content -replace '(?m)^- Goal Board authority: acceptance/release/v1/delivery-goals\.yaml\r?\n', ''
    Set-Content -LiteralPath $path -Value $content -Encoding utf8 -NoNewline
}

$stateCommandPath = Join-Path $projectRoot "scripts/set-delivery-goal-state.ps1"

function New-ImmutableEvidenceRef {
    return "sha256:$('a' * 64)"
}

function Get-TestSprintEvidenceManifestDigest {
    param([Parameter(Mandatory)] $Manifest)

    $canonical = [ordered]@{}
    foreach ($property in @($Manifest.PSObject.Properties | Where-Object Name -cne "manifest_digest" | Sort-Object Name)) {
        $canonical[$property.Name] = $property.Value
    }
    $bytes = [System.Text.Encoding]::UTF8.GetBytes(($canonical | ConvertTo-Json -Depth 30 -Compress))
    return [Convert]::ToHexString([System.Security.Cryptography.SHA256]::HashData($bytes)).ToLowerInvariant()
}

function New-TestSprintEvidenceManifest {
    param(
        [Parameter(Mandatory)] [string] $Root,
        [string] $GoalId = "GOAL-SPRINT-1.1",
        [string] $SprintId = "SPRINT-1.1"
    )

    $candidateCommit = (& git -C $Root rev-parse HEAD).Trim()
    $candidateTree = (& git -C $Root rev-parse "$candidateCommit^{tree}").Trim()
    $evidence = [ordered]@{}
    foreach ($evidenceClass in @("unit", "contract", "integration", "e2e", "security", "audit", "observability", "recovery", "rollback", "gate", "deployment")) {
        $reference = "evidence/$evidenceClass.json"
        $evidence[$evidenceClass] = [ordered]@{
            reference = $reference
            binding_type = "GIT_BLOB"
            digest = (& git -C $Root rev-parse "${candidateCommit}:$reference").Trim()
            decision = "PASSED"
        }
    }
    $manifest = [ordered]@{
        manifest_id = "SPRINT-EVIDENCE-MANIFEST-$($SprintId.Replace('SPRINT-', '').Replace('.', '-'))-TEST"
        sprint_id = $SprintId
        goal_id = $GoalId
        candidate_commit = $candidateCommit
        candidate_tree = $candidateTree
        target_environment = "test"
        configuration_digest = "sha256:$('1' * 64)"
        policy_digest = "sha256:$('2' * 64)"
        schema_digest = "sha256:$('3' * 64)"
        artifact_digest = "sha256:$('4' * 64)"
        operator = "program-governance:test"
        issued_at = "2026-09-02T00:00:00Z"
        expires_at = "2030-09-02T00:00:00Z"
        invalidation_triggers = @("candidate drift", "evidence expiry", "evidence revocation")
        evidence = $evidence
    }
    $manifest.manifest_digest = Get-TestSprintEvidenceManifestDigest -Manifest ([pscustomobject]$manifest)
    return [pscustomobject]$manifest
}

function Write-TestSprintEvidenceManifest {
    param(
        [Parameter(Mandatory)] [string] $Root,
        [Parameter(Mandatory)] $Manifest
    )

    $manifestPath = Join-Path $Root "acceptance/release/v1/sprint-evidence-manifests.yaml"
    $manifests = @()
    if (Test-Path -LiteralPath $manifestPath -PathType Leaf) {
        $existing = Get-Content -LiteralPath $manifestPath -Raw | ConvertFrom-Json
        $manifests = @($existing.manifests | Where-Object manifest_id -cne $Manifest.manifest_id)
    }
    [ordered]@{ schema_version = "1.0"; manifests = @($manifests) + @($Manifest) } |
        ConvertTo-Json -Depth 30 |
        Set-Content -LiteralPath $manifestPath -Encoding utf8
}

function Get-TestSprintEvidenceRefs {
    param([Parameter(Mandatory)] $Manifest)
    if ($Manifest.evidence -is [System.Collections.IDictionary]) {
        return @($Manifest.evidence.Keys | Sort-Object | ForEach-Object { [string]$Manifest.evidence[$_].reference })
    }
    return @($Manifest.evidence.PSObject.Properties | Sort-Object Name | ForEach-Object { [string]$_.Value.reference })
}

function Invoke-TestSprintDeliverable {
    param(
        [Parameter(Mandatory)] [string] $Root,
        [Parameter(Mandatory)] $Manifest
    )

    foreach ($transition in @(
        [pscustomobject]@{ From = "PLANNED"; To = "READY"; Evidence = @() },
        [pscustomobject]@{ From = "READY"; To = "ACTIVE"; Evidence = @() }
    )) {
        $result = Invoke-GoalStateDirect -Root $Root -GoalId $Manifest.goal_id -ExpectedStatus $transition.From -NewStatus $transition.To -EvidenceRefs $transition.Evidence
        if (-not $result.Succeeded) { return $result }
    }
    Write-TestSprintEvidenceManifest -Root $Root -Manifest $Manifest
    return Invoke-GoalStateDirect -Root $Root -GoalId $Manifest.goal_id -ExpectedStatus "ACTIVE" -NewStatus "DELIVERABLE" -EvidenceRefs (Get-TestSprintEvidenceRefs -Manifest $Manifest)
}

function Assert-SprintEvidenceTransitionFailure {
    param(
        [Parameter(Mandatory)] [string] $Name,
        [Parameter(Mandatory)] [string] $Expected,
        [Parameter(Mandatory)] [scriptblock] $Mutate
    )

    $root = New-DeliveryGoalsProjectFixture
    try {
        $manifest = New-TestSprintEvidenceManifest -Root $root
        & $Mutate $manifest $root
        $manifest.manifest_digest = Get-TestSprintEvidenceManifestDigest -Manifest $manifest
        $result = Invoke-TestSprintDeliverable -Root $root -Manifest $manifest
        if ($result.Succeeded -or $result.Code -cne $Expected) {
            throw "ASSERTION_FAILED: $Name expected=$Expected actual=$($result.Code):$($result.Detail)"
        }
        $script:assertions++
    }
    finally {
        Remove-Item -LiteralPath $root -Recurse -Force
    }
}

function Invoke-GoalStateDirect {
    param(
        [Parameter(Mandatory)] [string] $Root,
        [Parameter(Mandatory)] [string] $GoalId,
        [Parameter(Mandatory)] [string] $ExpectedStatus,
        [Parameter(Mandatory)] [string] $NewStatus,
        [string] $Actor = "program-governance:test",
        [string] $IdempotencyKey = ([guid]::NewGuid().ToString()),
        [string[]] $EvidenceRefs = @(),
        [string] $ChangeReason = $null
    )

    return Set-DeliveryGoalState -ProjectRoot $Root -GoalId $GoalId -ExpectedStatus $ExpectedStatus -NewStatus $NewStatus -Actor $Actor -IdempotencyKey $IdempotencyKey -EvidenceRefs $EvidenceRefs -ChangeReason $ChangeReason
}

function Set-SprintGoalDeliverable {
    param(
        [Parameter(Mandatory)] [string] $Root,
        [Parameter(Mandatory)] [string] $GoalId,
        [Parameter(Mandatory)] [string[]] $EvidenceRefs
    )

    foreach ($transition in @(
        [pscustomobject]@{ From = "PLANNED"; To = "READY"; Evidence = @() },
        [pscustomobject]@{ From = "READY"; To = "ACTIVE"; Evidence = @() }
    )) {
        $result = Invoke-GoalStateDirect -Root $Root -GoalId $GoalId -ExpectedStatus $transition.From -NewStatus $transition.To -EvidenceRefs $transition.Evidence
        if (-not $result.Succeeded) { throw "ASSERTION_FAILED: $GoalId $($transition.From)->$($transition.To) actual=$($result.Code):$($result.Detail)" }
    }
    $sprintId = $GoalId.Replace("GOAL-", "")
    $manifest = New-TestSprintEvidenceManifest -Root $Root -GoalId $GoalId -SprintId $sprintId
    Write-TestSprintEvidenceManifest -Root $Root -Manifest $manifest
    $result = Invoke-GoalStateDirect -Root $Root -GoalId $GoalId -ExpectedStatus "ACTIVE" -NewStatus "DELIVERABLE" -EvidenceRefs (Get-TestSprintEvidenceRefs -Manifest $manifest)
    if (-not $result.Succeeded) { throw "ASSERTION_FAILED: $GoalId ACTIVE->DELIVERABLE actual=$($result.Code):$($result.Detail)" }
}

$sprintEvidenceRedFailures = [System.Collections.Generic.List[string]]::new()
foreach ($case in @(
    [pscustomobject]@{
        Name = "one digest reused across evidence classes"
        Expected = "SPRINT_EVIDENCE_MANIFEST_CLASS_REUSED"
        Mutate = {
            param($manifest, $root)
            $manifest.evidence.contract = $manifest.evidence.unit
        }
    },
    [pscustomobject]@{
        Name = "required evidence class missing"
        Expected = "SPRINT_EVIDENCE_MANIFEST_CLASS_MISSING"
        Mutate = {
            param($manifest, $root)
            $manifest.evidence.Remove("observability")
        }
    },
    [pscustomobject]@{
        Name = "external SHA lacks candidate-bound resolution"
        Expected = "SPRINT_EVIDENCE_EXTERNAL_SHA_UNRESOLVED"
        Mutate = {
            param($manifest, $root)
            $manifest.evidence.unit = [pscustomobject][ordered]@{
                reference = "sha256:$('f' * 64)"
                binding_type = "EXTERNAL_SHA256"
                digest = "sha256:$('f' * 64)"
                decision = "PASSED"
            }
        }
    },
    [pscustomobject]@{
        Name = "manifest candidate differs from delivery candidate"
        Expected = "SPRINT_EVIDENCE_CANDIDATE_MISMATCH"
        Mutate = {
            param($manifest, $root)
            $manifest.candidate_commit = "0" * 40
        }
    },
    [pscustomobject]@{
        Name = "manifest evidence validity has expired"
        Expected = "SPRINT_EVIDENCE_EXPIRED"
        Mutate = {
            param($manifest, $root)
            $manifest.issued_at = "2019-09-02T00:00:00Z"
            $manifest.expires_at = "2020-09-02T00:00:00Z"
        }
    }
)) {
    try {
        Assert-SprintEvidenceTransitionFailure -Name $case.Name -Expected $case.Expected -Mutate $case.Mutate
    }
    catch {
        $sprintEvidenceRedFailures.Add($_.Exception.Message)
    }
}
if ($sprintEvidenceRedFailures.Count -gt 0) {
    throw "ASSERTION_FAILED: Sprint evidence RED cases:`n$($sprintEvidenceRedFailures -join "`n")"
}

$validSprintEvidenceRoot = New-DeliveryGoalsProjectFixture
try {
    $manifest = New-TestSprintEvidenceManifest -Root $validSprintEvidenceRoot
    $result = Invoke-TestSprintDeliverable -Root $validSprintEvidenceRoot -Manifest $manifest
    if (-not $result.Succeeded) {
        throw "ASSERTION_FAILED: independent candidate-bound Sprint evidence must support transition actual=$($result.Code):$($result.Detail)"
    }
    if ($result.Receipt.evidence_manifest_id -cne $manifest.manifest_id -or $result.Receipt.evidence_manifest_digest -cne $manifest.manifest_digest) {
        throw "ASSERTION_FAILED: Sprint deliverable receipt must bind the exact evidence manifest"
    }
    $script:assertions++

    $manifest.evidence.contract = $manifest.evidence.unit
    $manifest.manifest_digest = Get-TestSprintEvidenceManifestDigest -Manifest $manifest
    Write-TestSprintEvidenceManifest -Root $validSprintEvidenceRoot -Manifest $manifest
    $validation = Test-DeliveryGoals -ProjectRoot $validSprintEvidenceRoot -RequireDeliverable:$false
    if (@($validation.Failures | ForEach-Object Code) -notcontains "SPRINT_EVIDENCE_MANIFEST_CLASS_REUSED") {
        throw "ASSERTION_FAILED: persisted receipt validation must reject a manifest whose evidence classes were collapsed"
    }
    $script:assertions++
}
finally {
    Remove-Item -LiteralPath $validSprintEvidenceRoot -Recurse -Force
}

$candidateBindingHardeningFailures = [System.Collections.Generic.List[string]]::new()
foreach ($case in @(
    [pscustomobject]@{
        Name = "tree object substituted for candidate commit"
        Mutate = {
            param($receipt)
            $receipt.candidate_commit = $receipt.candidate_tree
        }
    },
    [pscustomobject]@{
        Name = "traversal source binding path"
        Mutate = {
            param($receipt)
            $receipt.source_bindings[0].path = "../$($receipt.source_bindings[0].path)"
        }
    },
    [pscustomobject]@{
        Name = "candidate commit reachable only from the object database"
        Mutate = {
            param($receipt, $root)
            $detachedCandidateCommit = (& git -C $root commit-tree $receipt.candidate_tree -m "test: detached delivery receipt candidate").Trim()
            if ($LASTEXITCODE -ne 0 -or $detachedCandidateCommit -notmatch '^[0-9a-f]{40}$') {
                throw "ASSERTION_FAILED: detached delivery receipt candidate must be created"
            }
            $receipt.candidate_commit = $detachedCandidateCommit
            $manifestPath = Join-Path $root "acceptance/release/v1/sprint-evidence-manifests.yaml"
            $manifestDocument = Get-Content -LiteralPath $manifestPath -Raw | ConvertFrom-Json
            $manifest = @($manifestDocument.manifests | Where-Object manifest_id -ceq $receipt.evidence_manifest_id)[0]
            $manifest.candidate_commit = $detachedCandidateCommit
            $manifest.manifest_digest = Get-TestSprintEvidenceManifestDigest -Manifest $manifest
            $manifestDocument | ConvertTo-Json -Depth 30 | Set-Content -LiteralPath $manifestPath -Encoding utf8 -NoNewline
            $receipt.evidence_manifest_digest = $manifest.manifest_digest
        }
    }
)) {
    $root = New-DeliveryGoalsProjectFixture
    try {
        $manifest = New-TestSprintEvidenceManifest -Root $root
        $result = Invoke-TestSprintDeliverable -Root $root -Manifest $manifest
        if (-not $result.Succeeded) { throw "ASSERTION_FAILED: $($case.Name) fixture delivery failed actual=$($result.Code)" }
        $receiptPath = Join-Path $root "acceptance/release/v1/delivery-receipts.yaml"
        $receipts = Get-Content -LiteralPath $receiptPath -Raw | ConvertFrom-Json
        $receipt = @($receipts.deliverable_receipts | Where-Object goal_id -ceq $manifest.goal_id)[-1]
        & $case.Mutate $receipt $root
        $receipt.candidate_digest = Get-TestDeliveryCandidateDigest -CandidateCommit $receipt.candidate_commit -CandidateTree $receipt.candidate_tree -InputDigest $receipt.input_digest -SourceBindings $receipt.source_bindings -EvidenceBindings $receipt.evidence_bindings
        $receipt.receipt_digest = Get-FixtureReceiptDigest -Receipt $receipt
        $receipts | ConvertTo-Json -Depth 30 | Set-Content -LiteralPath $receiptPath -Encoding utf8
        $validation = Test-DeliveryGoals -ProjectRoot $root -RequireDeliverable:$false
        if (@($validation.Failures | ForEach-Object Code) -notcontains "DELIVERABLE_RECEIPT_CANDIDATE_INVALID") {
            throw "ASSERTION_FAILED: $($case.Name) must fail closed"
        }
        $script:assertions++
    }
    catch {
        $candidateBindingHardeningFailures.Add($_.Exception.Message)
    }
    finally {
        Remove-Item -LiteralPath $root -Recurse -Force
    }
}
if ($candidateBindingHardeningFailures.Count -gt 0) {
    throw "ASSERTION_FAILED: candidate binding hardening cases:`n$($candidateBindingHardeningFailures -join "`n")"
}

if ($Task3Only) {
    Write-Host "DELIVERY_GOAL_TASK3_TESTS_PASS assertions=$script:assertions"
    exit 0
}

function Invoke-GoalStateCommand {
    param(
        [Parameter(Mandatory)] [string] $Root,
        [Parameter(Mandatory)] [string] $GoalId,
        [Parameter(Mandatory)] [string] $ExpectedStatus,
        [Parameter(Mandatory)] [string] $NewStatus,
        [string] $Actor = "program-governance:test",
        [string] $IdempotencyKey = ([guid]::NewGuid().ToString()),
        [string[]] $EvidenceRefs = @(),
        [string] $ChangeReason = $null
    )

    if ($EvidenceRefs.Count -gt 1) {
        $directResult = Set-DeliveryGoalState -ProjectRoot $Root -GoalId $GoalId -ExpectedStatus $ExpectedStatus -NewStatus $NewStatus -Actor $Actor -IdempotencyKey $IdempotencyKey -EvidenceRefs $EvidenceRefs -ChangeReason $ChangeReason
        return [pscustomobject]@{
            ExitCode = if ($directResult.Succeeded) { 0 } else { 1 }
            Output = "$($directResult.Code):$($directResult.Detail)"
        }
    }

    $arguments = @(
        "-NoProfile", "-File", $stateCommandPath,
        "-ProjectRoot", $Root,
        "-GoalId", $GoalId,
        "-ExpectedStatus", $ExpectedStatus,
        "-NewStatus", $NewStatus,
        "-Actor", $Actor,
        "-IdempotencyKey", $IdempotencyKey
    )
    if ($EvidenceRefs.Count -gt 0) {
        $arguments += "-EvidenceRefs"
        $arguments += @($EvidenceRefs)
    }
    if ($null -ne $ChangeReason) {
        $arguments += @("-ChangeReason", $ChangeReason)
    }
    $output = & pwsh @arguments 2>&1
    return [pscustomobject]@{ ExitCode = $LASTEXITCODE; Output = (@($output) -join "`n") }
}

function Assert-GoalTransitionSuccess {
    param(
        [Parameter(Mandatory)] [string] $Name,
        [Parameter(Mandatory)] [string] $GoalId,
        [Parameter(Mandatory)] [string] $ExpectedStatus,
        [Parameter(Mandatory)] [string] $NewStatus,
        [string[]] $EvidenceRefs = @(),
        [string] $ChangeReason = $null
    )

    $fixtureRoot = New-DeliveryGoalsProjectFixture
    try {
        $result = Invoke-GoalStateCommand -Root $fixtureRoot -GoalId $GoalId -ExpectedStatus $ExpectedStatus -NewStatus $NewStatus -EvidenceRefs $EvidenceRefs -ChangeReason $ChangeReason
        if ($result.ExitCode -ne 0) {
            throw "ASSERTION_FAILED: $Name expected success actual=$($result.Output)"
        }
        $goals = Get-Content -LiteralPath (Join-Path $fixtureRoot "acceptance/release/v1/delivery-goals.yaml") -Raw | ConvertFrom-Json
        if (($goals.goals | Where-Object goal_id -eq $GoalId).status -ne $NewStatus) {
            throw "ASSERTION_FAILED: $Name did not persist $NewStatus"
        }
        $script:assertions++
    }
    finally {
        Remove-Item -LiteralPath $fixtureRoot -Recurse -Force
    }
}

function Assert-GoalTransitionFailure {
    param(
        [Parameter(Mandatory)] [string] $Name,
        [Parameter(Mandatory)] [string] $Expected,
        [Parameter(Mandatory)] [scriptblock] $Action
    )

    $fixtureRoot = New-DeliveryGoalsProjectFixture
    try {
        $result = & $Action $fixtureRoot
        if ($result.ExitCode -eq 0 -or $result.Output -notmatch [regex]::Escape($Expected)) {
            throw "ASSERTION_FAILED: $Name expected=$Expected actual=$($result.Output)"
        }
        $script:assertions++
    }
    finally {
        Remove-Item -LiteralPath $fixtureRoot -Recurse -Force
    }
}

if (-not (Test-Path -LiteralPath $stateCommandPath -PathType Leaf)) {
    throw "ASSERTION_FAILED: Set-DeliveryGoalState command must exist"
}

$immutableEvidence = @(New-ImmutableEvidenceRef)
Assert-GoalTransitionSuccess -Name "planned to ready" -GoalId "GOAL-SPRINT-1.1" -ExpectedStatus "PLANNED" -NewStatus "READY"
Assert-GoalTransitionFailure -Name "skip active" -Expected "DELIVERY_GOAL_TRANSITION_INVALID" -Action {
    param($root)
    Invoke-GoalStateCommand -Root $root -GoalId "GOAL-SPRINT-1.1" -ExpectedStatus "PLANNED" -NewStatus "DELIVERABLE" -EvidenceRefs $immutableEvidence
}
Assert-GoalTransitionFailure -Name "missing governance actor" -Expected "DELIVERY_GOAL_ACTOR_INVALID" -Action {
    param($root)
    Invoke-GoalStateCommand -Root $root -GoalId "GOAL-SPRINT-1.1" -ExpectedStatus "PLANNED" -NewStatus "READY" -Actor "program-governance"
}
Assert-GoalTransitionFailure -Name "non-guid idempotency key" -Expected "DELIVERY_GOAL_IDEMPOTENCY_KEY_INVALID" -Action {
    param($root)
    Invoke-GoalStateCommand -Root $root -GoalId "GOAL-SPRINT-1.1" -ExpectedStatus "PLANNED" -NewStatus "READY" -IdempotencyKey "not-a-guid"
}
Assert-GoalTransitionFailure -Name "PI before child Sprints" -Expected "DELIVERY_PI_CHILDREN_NOT_DELIVERABLE" -Action {
    param($root)
    $ready = Invoke-GoalStateCommand -Root $root -GoalId "GOAL-PI-1" -ExpectedStatus "PLANNED" -NewStatus "READY"
    if ($ready.ExitCode -ne 0) { return $ready }
    $active = Invoke-GoalStateCommand -Root $root -GoalId "GOAL-PI-1" -ExpectedStatus "READY" -NewStatus "ACTIVE"
    if ($active.ExitCode -ne 0) { return $active }
    Invoke-GoalStateCommand -Root $root -GoalId "GOAL-PI-1" -ExpectedStatus "ACTIVE" -NewStatus "DELIVERABLE" -EvidenceRefs $immutableEvidence
}
Assert-GoalTransitionFailure -Name "unified deploy uses dedicated command" -Expected "DELIVERY_GOAL_UNIFIED_DEPLOY_FORBIDDEN" -Action {
    param($root)
    Invoke-GoalStateCommand -Root $root -GoalId "GOAL-UNIFIED-DEPLOY" -ExpectedStatus "PLANNED" -NewStatus "READY"
}

$stateFixtureRoot = New-DeliveryGoalsProjectFixture
try {
    $stateKey = [guid]::NewGuid().ToString()
    $stateManifest = New-TestSprintEvidenceManifest -Root $stateFixtureRoot
    Write-TestSprintEvidenceManifest -Root $stateFixtureRoot -Manifest $stateManifest
    $stateEvidenceRefs = Get-TestSprintEvidenceRefs -Manifest $stateManifest
    foreach ($transition in @(
        [pscustomobject]@{ From = "PLANNED"; To = "READY"; Evidence = @() },
        [pscustomobject]@{ From = "READY"; To = "ACTIVE"; Evidence = @() },
        [pscustomobject]@{ From = "ACTIVE"; To = "BLOCKED"; Evidence = $immutableEvidence },
        [pscustomobject]@{ From = "BLOCKED"; To = "ACTIVE"; Evidence = @() },
        [pscustomobject]@{ From = "ACTIVE"; To = "DELIVERABLE"; Evidence = $stateEvidenceRefs }
    )) {
        $result = Invoke-GoalStateCommand -Root $stateFixtureRoot -GoalId "GOAL-SPRINT-1.1" -ExpectedStatus $transition.From -NewStatus $transition.To -EvidenceRefs $transition.Evidence
        if ($result.ExitCode -ne 0) { throw "ASSERTION_FAILED: expected transition $($transition.From) to $($transition.To) actual=$($result.Output)" }
    }
    $receipts = Get-Content -LiteralPath (Join-Path $stateFixtureRoot "acceptance/release/v1/delivery-receipts.yaml") -Raw | ConvertFrom-Json
    if (@($receipts.deliverable_receipts | Where-Object goal_id -eq "GOAL-SPRINT-1.1").Count -ne 1) {
        throw "ASSERTION_FAILED: active to deliverable must append exactly one receipt"
    }
    $deliverableReceipt = @($receipts.deliverable_receipts | Where-Object goal_id -eq "GOAL-SPRINT-1.1")[0]
    $receiptPath = Join-Path $stateFixtureRoot "acceptance/release/v1/delivery-receipts.yaml"
    $deliverableReceipt.input_digest = ("0" * 64)
    $receipts | ConvertTo-Json -Depth 30 | Set-Content -LiteralPath $receiptPath -Encoding utf8
    $digestResult = Test-DeliveryGoals -ProjectRoot $stateFixtureRoot -RequireDeliverable:$false
    if (@($digestResult.Failures | ForEach-Object Code) -notcontains "DELIVERABLE_RECEIPT_INPUT_MISMATCH") {
        throw "ASSERTION_FAILED: stale deliverable receipt digest must fail closed"
    }
    $script:assertions++
}
finally {
    Remove-Item -LiteralPath $stateFixtureRoot -Recurse -Force
}

$invalidationFixtureRoot = New-DeliveryGoalsProjectFixture
try {
    $invalidationManifest = New-TestSprintEvidenceManifest -Root $invalidationFixtureRoot
    Write-TestSprintEvidenceManifest -Root $invalidationFixtureRoot -Manifest $invalidationManifest
    $invalidationEvidenceRefs = Get-TestSprintEvidenceRefs -Manifest $invalidationManifest
    foreach ($transition in @(
        [pscustomobject]@{ From = "PLANNED"; To = "READY"; Evidence = @(); Reason = $null },
        [pscustomobject]@{ From = "READY"; To = "ACTIVE"; Evidence = @(); Reason = $null },
        [pscustomobject]@{ From = "ACTIVE"; To = "DELIVERABLE"; Evidence = $invalidationEvidenceRefs; Reason = $null }
    )) {
        $result = Invoke-GoalStateCommand -Root $invalidationFixtureRoot -GoalId "GOAL-SPRINT-1.1" -ExpectedStatus $transition.From -NewStatus $transition.To -EvidenceRefs $transition.Evidence -ChangeReason $transition.Reason
        if ($result.ExitCode -ne 0) { throw "ASSERTION_FAILED: expected transition $($transition.From) to $($transition.To) actual=$($result.Output)" }
    }
    $invalidationKey = [guid]::NewGuid().ToString()
    $invalidated = Invoke-GoalStateDirect -Root $invalidationFixtureRoot -GoalId "GOAL-SPRINT-1.1" -ExpectedStatus "DELIVERABLE" -NewStatus "INVALIDATED" -IdempotencyKey $invalidationKey -EvidenceRefs $immutableEvidence -ChangeReason "candidate input changed"
    if (-not $invalidated.Succeeded) { throw "ASSERTION_FAILED: expected transition DELIVERABLE to INVALIDATED actual=$($invalidated.Code)" }
    $reactivated = Invoke-GoalStateDirect -Root $invalidationFixtureRoot -GoalId "GOAL-SPRINT-1.1" -ExpectedStatus "INVALIDATED" -NewStatus "READY"
    if (-not $reactivated.Succeeded) { throw "ASSERTION_FAILED: expected transition INVALIDATED to READY actual=$($reactivated.Code)" }
    $replay = Invoke-GoalStateDirect -Root $invalidationFixtureRoot -GoalId "GOAL-SPRINT-1.1" -ExpectedStatus "DELIVERABLE" -NewStatus "INVALIDATED" -IdempotencyKey $invalidationKey -EvidenceRefs $immutableEvidence -ChangeReason "candidate input changed"
    if (-not $replay.Succeeded -or -not $replay.Idempotent -or $replay.Code -ne "DELIVERY_GOAL_STATE_IDEMPOTENT") {
        throw "ASSERTION_FAILED: a historic invalidation replay must remain idempotent after allowed reactivation actual=$($replay.Code)"
    }
    $receipts = Get-Content -LiteralPath (Join-Path $invalidationFixtureRoot "acceptance/release/v1/delivery-receipts.yaml") -Raw | ConvertFrom-Json
    if (@($receipts.invalidation_receipts | Where-Object goal_id -eq "GOAL-SPRINT-1.1").Count -ne 1) {
        throw "ASSERTION_FAILED: invalidation must append a receipt referring to the prior deliverable receipt"
    }
    $script:assertions++
}
finally {
    Remove-Item -LiteralPath $invalidationFixtureRoot -Recurse -Force
}

$idempotencyFixtureRoot = New-DeliveryGoalsProjectFixture
try {
    $idempotencyKey = [guid]::NewGuid().ToString()
    foreach ($transition in @(
        [pscustomobject]@{ From = "PLANNED"; To = "READY" },
        [pscustomobject]@{ From = "READY"; To = "ACTIVE" }
    )) {
        $advance = Invoke-GoalStateCommand -Root $idempotencyFixtureRoot -GoalId "GOAL-SPRINT-1.1" -ExpectedStatus $transition.From -NewStatus $transition.To
        if ($advance.ExitCode -ne 0) { throw "ASSERTION_FAILED: idempotency fixture preparation must succeed" }
    }
    $idempotencyManifest = New-TestSprintEvidenceManifest -Root $idempotencyFixtureRoot
    Write-TestSprintEvidenceManifest -Root $idempotencyFixtureRoot -Manifest $idempotencyManifest
    $idempotencyEvidenceRefs = Get-TestSprintEvidenceRefs -Manifest $idempotencyManifest
    $first = Invoke-GoalStateCommand -Root $idempotencyFixtureRoot -GoalId "GOAL-SPRINT-1.1" -ExpectedStatus "ACTIVE" -NewStatus "DELIVERABLE" -IdempotencyKey $idempotencyKey -EvidenceRefs $idempotencyEvidenceRefs
    if ($first.ExitCode -ne 0) { throw "ASSERTION_FAILED: first idempotent receipt transition must succeed" }
    $conflict = Invoke-GoalStateCommand -Root $idempotencyFixtureRoot -GoalId "GOAL-SPRINT-1.1" -ExpectedStatus "DELIVERABLE" -NewStatus "INVALIDATED" -IdempotencyKey $idempotencyKey -EvidenceRefs $immutableEvidence -ChangeReason "input changed"
    if ($conflict.ExitCode -eq 0 -or $conflict.Output -notmatch "DELIVERY_GOAL_IDEMPOTENCY_CONFLICT") {
        throw "ASSERTION_FAILED: duplicate idempotency key with changed payload must fail closed"
    }
    $script:assertions++
}
finally {
    Remove-Item -LiteralPath $idempotencyFixtureRoot -Recurse -Force
}

$allTransitionIdempotencyRoot = New-DeliveryGoalsProjectFixture
try {
    $readyKey = [guid]::NewGuid().ToString()
    $firstReady = Invoke-GoalStateDirect -Root $allTransitionIdempotencyRoot -GoalId "GOAL-SPRINT-1.1" -ExpectedStatus "PLANNED" -NewStatus "READY" -IdempotencyKey $readyKey
    if (-not $firstReady.Succeeded) { throw "ASSERTION_FAILED: first non-terminal transition must persist idempotency actual=$($firstReady.Code)" }
    $readyReplay = Invoke-GoalStateDirect -Root $allTransitionIdempotencyRoot -GoalId "GOAL-SPRINT-1.1" -ExpectedStatus "PLANNED" -NewStatus "READY" -IdempotencyKey $readyKey
    if (-not $readyReplay.Succeeded -or -not $readyReplay.Idempotent) { throw "ASSERTION_FAILED: identical non-terminal transition replay must be idempotent" }
    $receipts = Get-Content -LiteralPath (Join-Path $allTransitionIdempotencyRoot "acceptance/release/v1/delivery-receipts.yaml") -Raw | ConvertFrom-Json
    if (@($receipts.state_transition_receipts | Where-Object idempotency_key -eq $readyKey).Count -ne 1) {
        throw "ASSERTION_FAILED: every transition must persist exactly one idempotency receipt"
    }
    $conflict = Invoke-GoalStateDirect -Root $allTransitionIdempotencyRoot -GoalId "GOAL-SPRINT-1.1" -ExpectedStatus "READY" -NewStatus "ACTIVE" -IdempotencyKey $readyKey
    if ($conflict.Succeeded -or $conflict.Code -ne "DELIVERY_GOAL_IDEMPOTENCY_CONFLICT") {
        throw "ASSERTION_FAILED: reused non-terminal transition key with changed payload must fail closed"
    }
    $script:assertions++
}
finally {
    Remove-Item -LiteralPath $allTransitionIdempotencyRoot -Recurse -Force
}

$caseSensitiveRoot = New-DeliveryGoalsProjectFixture
try {
    foreach ($case in @(
        [pscustomobject]@{ Expected = "planned"; New = "READY" },
        [pscustomobject]@{ Expected = "PLANNED"; New = "ready" }
    )) {
        $result = Invoke-GoalStateDirect -Root $caseSensitiveRoot -GoalId "GOAL-SPRINT-1.1" -ExpectedStatus $case.Expected -NewStatus $case.New
        if ($result.Succeeded -or $result.Code -ne "DELIVERY_GOAL_STATUS_INVALID") {
            throw "ASSERTION_FAILED: transition state names must be case-sensitive actual=$($result.Code)"
        }
    }
    $script:assertions++
}
finally {
    Remove-Item -LiteralPath $caseSensitiveRoot -Recurse -Force
}

$candidateBindingRoot = New-DeliveryGoalsProjectFixture
try {
    $committedEvidence = "evidence/unit.json"
    Set-SprintGoalDeliverable -Root $candidateBindingRoot -GoalId "GOAL-SPRINT-1.1" -EvidenceRefs @($committedEvidence)
    $receiptPath = Join-Path $candidateBindingRoot "acceptance/release/v1/delivery-receipts.yaml"
    $receipts = Get-Content -LiteralPath $receiptPath -Raw | ConvertFrom-Json
    $receipt = @($receipts.deliverable_receipts | Where-Object goal_id -eq "GOAL-SPRINT-1.1")[-1]
    if ($receipt.candidate_digest -notmatch '^[0-9a-f]{64}$' -or @($receipt.evidence_bindings | Where-Object reference -eq $committedEvidence).Count -ne 1) {
        throw "ASSERTION_FAILED: deliverable receipt must bind the candidate and actual evidence blob"
    }
    $receipt.candidate_digest = ("0" * 64)
    $receipts | ConvertTo-Json -Depth 30 | Set-Content -LiteralPath $receiptPath -Encoding utf8
    $validation = Test-DeliveryGoals -ProjectRoot $candidateBindingRoot -RequireDeliverable:$false
    if (@($validation.Failures | ForEach-Object Code) -notcontains "DELIVERABLE_RECEIPT_CANDIDATE_DIGEST_MISMATCH") {
        throw "ASSERTION_FAILED: candidate digest tampering must fail closed"
    }
    $script:assertions++
}
finally {
    Remove-Item -LiteralPath $candidateBindingRoot -Recurse -Force
}

$deliverableEvidenceDriftRoot = New-DeliveryGoalsProjectFixture
try {
    $originalEvidence = New-ImmutableEvidenceRef
    Set-SprintGoalDeliverable -Root $deliverableEvidenceDriftRoot -GoalId "GOAL-SPRINT-1.1" -EvidenceRefs @($originalEvidence)
    $goalPath = Join-Path $deliverableEvidenceDriftRoot "acceptance/release/v1/delivery-goals.yaml"
    $goals = Get-Content -LiteralPath $goalPath -Raw | ConvertFrom-Json
    ($goals.goals | Where-Object goal_id -eq "GOAL-SPRINT-1.1").evidence_refs = @("sha256:$('b' * 64)")
    $goals | ConvertTo-Json -Depth 30 | Set-Content -LiteralPath $goalPath -Encoding utf8
    $validation = Test-DeliveryGoals -ProjectRoot $deliverableEvidenceDriftRoot -RequireDeliverable:$false
    if (@($validation.Failures | ForEach-Object Code) -notcontains "DELIVERY_GOAL_EVIDENCE_DRIFT") {
        throw "ASSERTION_FAILED: direct deliverable Goal Board evidence edits must fail closed"
    }
    $script:assertions++
}
finally {
    Remove-Item -LiteralPath $deliverableEvidenceDriftRoot -Recurse -Force
}

$candidateBlobRoot = New-DeliveryGoalsProjectFixture
try {
    $evidencePath = Join-Path $candidateBlobRoot "evidence/committed.json"
    '{"result":"changed-only-in-worktree"}' | Set-Content -LiteralPath $evidencePath -Encoding utf8 -NoNewline
    & git -C $candidateBlobRoot add -- evidence/committed.json
    $candidateEvidenceOid = @(& git -C $candidateBlobRoot rev-parse "HEAD:evidence/committed.json" | Select-Object -First 1)[0]
    $workingEvidenceOid = @(& git -C $candidateBlobRoot hash-object -- evidence/committed.json | Select-Object -First 1)[0]
    if ($candidateEvidenceOid -eq $workingEvidenceOid) { throw "ASSERTION_FAILED: staged-evidence fixture must differ from candidate commit" }
    $result = Invoke-GoalStateDirect -Root $candidateBlobRoot -GoalId "GOAL-SPRINT-1.1" -ExpectedStatus "PLANNED" -NewStatus "READY"
    if (-not $result.Succeeded) { throw "ASSERTION_FAILED: fixture preparation READY transition failed actual=$($result.Code)" }
    $result = Invoke-GoalStateDirect -Root $candidateBlobRoot -GoalId "GOAL-SPRINT-1.1" -ExpectedStatus "READY" -NewStatus "ACTIVE"
    if (-not $result.Succeeded) { throw "ASSERTION_FAILED: fixture preparation ACTIVE transition failed actual=$($result.Code)" }
    $result = Invoke-GoalStateDirect -Root $candidateBlobRoot -GoalId "GOAL-SPRINT-1.1" -ExpectedStatus "ACTIVE" -NewStatus "DELIVERABLE" -EvidenceRefs @("evidence/committed.json")
    if ($result.Succeeded -or $result.Code -ne "DELIVERY_GOAL_EVIDENCE_CANDIDATE_MISMATCH") {
        throw "ASSERTION_FAILED: staged evidence differing from candidate commit must be rejected actual=$($result.Code):$($result.Receipt.evidence_bindings | ConvertTo-Json -Depth 10 -Compress)"
    }
    $script:assertions++
}
finally {
    Remove-Item -LiteralPath $candidateBlobRoot -Recurse -Force
}

$transitionChainRoot = New-DeliveryGoalsProjectFixture
try {
    $first = Invoke-GoalStateDirect -Root $transitionChainRoot -GoalId "GOAL-SPRINT-1.1" -ExpectedStatus "PLANNED" -NewStatus "READY"
    if (-not $first.Succeeded) { throw "ASSERTION_FAILED: transition chain fixture must advance" }
    $second = Invoke-GoalStateDirect -Root $transitionChainRoot -GoalId "GOAL-SPRINT-1.1" -ExpectedStatus "READY" -NewStatus "ACTIVE"
    if (-not $second.Succeeded) { throw "ASSERTION_FAILED: transition chain fixture must contain a predecessor link" }
    $receiptPath = Join-Path $transitionChainRoot "acceptance/release/v1/delivery-receipts.yaml"
    $receipts = Get-Content -LiteralPath $receiptPath -Raw | ConvertFrom-Json
    $receipts.state_transition_receipts[0].receipt_digest = ("0" * 64)
    $receipts | ConvertTo-Json -Depth 30 | Set-Content -LiteralPath $receiptPath -Encoding utf8
    $validation = Test-DeliveryGoals -ProjectRoot $transitionChainRoot -RequireDeliverable:$false
    if (@($validation.Failures | ForEach-Object Code) -notcontains "DELIVERY_GOAL_TRANSITION_RECEIPT_DIGEST_MISMATCH") {
        throw "ASSERTION_FAILED: transition receipt hash tampering must fail closed"
    }
    if (@($validation.Failures | ForEach-Object Code) -notcontains "DELIVERY_GOAL_TRANSITION_CHAIN_INVALID") {
        throw "ASSERTION_FAILED: transition receipt predecessor tampering must break the verified chain"
    }
    $script:assertions++
}
finally {
    Remove-Item -LiteralPath $transitionChainRoot -Recurse -Force
}

$replayIntegrityRoot = New-DeliveryGoalsProjectFixture
try {
    $replayKey = [guid]::NewGuid().ToString()
    $first = Invoke-GoalStateDirect -Root $replayIntegrityRoot -GoalId "GOAL-SPRINT-1.1" -ExpectedStatus "PLANNED" -NewStatus "READY" -IdempotencyKey $replayKey
    if (-not $first.Succeeded) { throw "ASSERTION_FAILED: replay integrity fixture must advance" }
    $goalPath = Join-Path $replayIntegrityRoot "acceptance/release/v1/delivery-goals.yaml"
    $goals = Get-Content -LiteralPath $goalPath -Raw | ConvertFrom-Json
    ($goals.goals | Where-Object goal_id -eq "GOAL-SPRINT-1.1").status = "ACTIVE"
    $goals | ConvertTo-Json -Depth 30 | Set-Content -LiteralPath $goalPath -Encoding utf8
    $replay = Invoke-GoalStateDirect -Root $replayIntegrityRoot -GoalId "GOAL-SPRINT-1.1" -ExpectedStatus "PLANNED" -NewStatus "READY" -IdempotencyKey $replayKey
    if ($replay.Succeeded -or $replay.Code -ne "DELIVERY_GOAL_IDEMPOTENCY_REPLAY_INVALID") {
        throw "ASSERTION_FAILED: idempotency replay must validate persisted result actual=$($replay.Code)"
    }
    $script:assertions++
}
finally {
    Remove-Item -LiteralPath $replayIntegrityRoot -Recurse -Force
}

$lockContentionRoot = New-DeliveryGoalsProjectFixture
try {
    $lockPath = Join-Path $lockContentionRoot "acceptance/release/v1/delivery-goal-state.lock"
    $lockStream = [System.IO.File]::Open($lockPath, [System.IO.FileMode]::OpenOrCreate, [System.IO.FileAccess]::ReadWrite, [System.IO.FileShare]::None)
    try {
        $result = Invoke-GoalStateCommand -Root $lockContentionRoot -GoalId "GOAL-SPRINT-1.1" -ExpectedStatus "PLANNED" -NewStatus "READY"
        if ($result.ExitCode -eq 0 -or $result.Output -notmatch "DELIVERY_GOAL_STATE_BUSY") {
            throw "ASSERTION_FAILED: concurrent state writer must fail closed actual=$($result.Output)"
        }
        $goals = Get-Content -LiteralPath (Join-Path $lockContentionRoot "acceptance/release/v1/delivery-goals.yaml") -Raw | ConvertFrom-Json
        if (($goals.goals | Where-Object goal_id -eq "GOAL-SPRINT-1.1").status -ne "PLANNED") {
            throw "ASSERTION_FAILED: lock contention must leave Goal Board unchanged"
        }
    }
    finally {
        $lockStream.Dispose()
    }
    $script:assertions++
}
finally {
    Remove-Item -LiteralPath $lockContentionRoot -Recurse -Force
}

$transactionRecoveryRoot = New-DeliveryGoalsProjectFixture
try {
    $recoveryReleaseRoot = Join-Path $transactionRecoveryRoot "acceptance/release/v1"
    $recoveryGoalPath = Join-Path $recoveryReleaseRoot "delivery-goals.yaml"
    $recoveryReceiptPath = Join-Path $recoveryReleaseRoot "delivery-receipts.yaml"
    $goalBackupPath = "$recoveryGoalPath.interrupted.bak"
    $receiptBackupPath = "$recoveryReceiptPath.interrupted.bak"
    Copy-Item -LiteralPath $recoveryGoalPath -Destination $goalBackupPath
    Copy-Item -LiteralPath $recoveryReceiptPath -Destination $receiptBackupPath
    "interrupted" | Set-Content -LiteralPath $recoveryGoalPath -NoNewline
    "interrupted" | Set-Content -LiteralPath $recoveryReceiptPath -NoNewline
    [ordered]@{
        transaction_id = "INTERRUPTED"
        entries = @(
            [ordered]@{ path = $recoveryReceiptPath; backup_path = $receiptBackupPath },
            [ordered]@{ path = $recoveryGoalPath; backup_path = $goalBackupPath }
        )
    } | ConvertTo-Json -Depth 10 | Set-Content -LiteralPath (Join-Path $recoveryReleaseRoot "delivery-goal-state.transaction.json") -NoNewline
    $recovered = Invoke-GoalStateDirect -Root $transactionRecoveryRoot -GoalId "GOAL-SPRINT-1.1" -ExpectedStatus "PLANNED" -NewStatus "READY"
    if (-not $recovered.Succeeded) { throw "ASSERTION_FAILED: interrupted two-document transaction must recover before the next write actual=$($recovered.Code):$($recovered.Detail)" }
    if (Test-Path -LiteralPath (Join-Path $recoveryReleaseRoot "delivery-goal-state.transaction.json")) {
        throw "ASSERTION_FAILED: recovered transaction journal must be removed"
    }
    $script:assertions++
}
finally {
    Remove-Item -LiteralPath $transactionRecoveryRoot -Recurse -Force
}

$redeliveryRoot = New-DeliveryGoalsProjectFixture
try {
    Set-SprintGoalDeliverable -Root $redeliveryRoot -GoalId "GOAL-SPRINT-1.1" -EvidenceRefs $immutableEvidence
    $redeliveryManifestDocument = Get-Content -LiteralPath (Join-Path $redeliveryRoot "acceptance/release/v1/sprint-evidence-manifests.yaml") -Raw | ConvertFrom-Json
    $redeliveryManifest = @($redeliveryManifestDocument.manifests | Where-Object goal_id -ceq "GOAL-SPRINT-1.1")[0]
    $redeliveryEvidenceRefs = Get-TestSprintEvidenceRefs -Manifest $redeliveryManifest
    $invalidated = Invoke-GoalStateDirect -Root $redeliveryRoot -GoalId "GOAL-SPRINT-1.1" -ExpectedStatus "DELIVERABLE" -NewStatus "INVALIDATED" -EvidenceRefs $immutableEvidence -ChangeReason "candidate changed"
    if (-not $invalidated.Succeeded) { throw "ASSERTION_FAILED: redelivery invalidation must succeed actual=$($invalidated.Code)" }
    $redelivered = Invoke-GoalStateDirect -Root $redeliveryRoot -GoalId "GOAL-SPRINT-1.1" -ExpectedStatus "INVALIDATED" -NewStatus "DELIVERABLE" -EvidenceRefs $redeliveryEvidenceRefs
    if (-not $redelivered.Succeeded) { throw "ASSERTION_FAILED: append-only redelivery must succeed actual=$($redelivered.Code)" }
    $receipts = Get-Content -LiteralPath (Join-Path $redeliveryRoot "acceptance/release/v1/delivery-receipts.yaml") -Raw | ConvertFrom-Json
    if (@($receipts.deliverable_receipts | Where-Object goal_id -eq "GOAL-SPRINT-1.1").Count -ne 2 -or @($receipts.invalidation_receipts | Where-Object goal_id -eq "GOAL-SPRINT-1.1").Count -ne 1) {
        throw "ASSERTION_FAILED: redelivery lifecycle must remain append-only"
    }
    $validation = Test-DeliveryGoals -ProjectRoot $redeliveryRoot -RequireDeliverable:$false
    if ($validation.Status -ne "PASSED") { throw "ASSERTION_FAILED: redelivered goal history must validate actual=$((@($validation.Failures.Code)) -join ',')" }
    $script:assertions++
}
finally {
    Remove-Item -LiteralPath $redeliveryRoot -Recurse -Force
}

$parentInvalidationRoot = New-DeliveryGoalsProjectFixture
try {
    foreach ($sprint in 1..3) { Set-SprintGoalDeliverable -Root $parentInvalidationRoot -GoalId "GOAL-SPRINT-1.$sprint" -EvidenceRefs $immutableEvidence }
    foreach ($transition in @(
        [pscustomobject]@{ From = "PLANNED"; To = "READY"; Evidence = @() },
        [pscustomobject]@{ From = "READY"; To = "ACTIVE"; Evidence = @() },
        [pscustomobject]@{ From = "ACTIVE"; To = "DELIVERABLE"; Evidence = $immutableEvidence }
    )) {
        $result = Invoke-GoalStateDirect -Root $parentInvalidationRoot -GoalId "GOAL-PI-1" -ExpectedStatus $transition.From -NewStatus $transition.To -EvidenceRefs $transition.Evidence
        if (-not $result.Succeeded) { throw "ASSERTION_FAILED: PI fixture transition failed actual=$($result.Code)" }
    }
    $invalidated = Invoke-GoalStateDirect -Root $parentInvalidationRoot -GoalId "GOAL-SPRINT-1.1" -ExpectedStatus "DELIVERABLE" -NewStatus "INVALIDATED" -EvidenceRefs $immutableEvidence -ChangeReason "child evidence revoked"
    if (-not $invalidated.Succeeded) { throw "ASSERTION_FAILED: child invalidation must succeed actual=$($invalidated.Code)" }
    $goals = Get-Content -LiteralPath (Join-Path $parentInvalidationRoot "acceptance/release/v1/delivery-goals.yaml") -Raw | ConvertFrom-Json
    if (($goals.goals | Where-Object goal_id -eq "GOAL-PI-1").status -ne "INVALIDATED") {
        throw "ASSERTION_FAILED: invalidating a deliverable Sprint must invalidate its deliverable parent PI"
    }
    $validation = Test-DeliveryGoals -ProjectRoot $parentInvalidationRoot -RequireDeliverable:$false
    if ($validation.UnifiedDeployReady) { throw "ASSERTION_FAILED: child invalidation must close unified deployment readiness" }
    $script:assertions++
}
finally {
    Remove-Item -LiteralPath $parentInvalidationRoot -Recurse -Force
}

$deliveryFixtureRoot = New-DeliveryGoalsProjectFixture
try {
    $deliveryResult = Test-DeliveryGoals -ProjectRoot $deliveryFixtureRoot -RequireDeliverable:$false
    if ($deliveryResult.Status -ne "PASSED" -or $deliveryResult.Metrics.PIGoals -ne 7 -or $deliveryResult.Metrics.SprintGoals -ne 21 -or $deliveryResult.Metrics.UnifiedDeployGoals -ne 1 -or $deliveryResult.Metrics.DeliverableGoals -ne 0 -or $deliveryResult.UnifiedDeployReady) {
        throw "ASSERTION_FAILED: generated canonical goal board must contain 7 PI, 21 Sprint and 1 unified-deploy PLANNED goal"
    }
    $generatedGoals = Get-Content -LiteralPath (Join-Path $deliveryFixtureRoot "acceptance/release/v1/delivery-goals.yaml") -Raw | ConvertFrom-Json
    foreach ($pi in 0..6) {
        $piGoal = $generatedGoals.goals | Where-Object goal_id -eq "GOAL-PI-$pi"
        if ($piGoal.pi_id -ne "PI-$pi") { throw "ASSERTION_FAILED: PI goal must reference its matching PI source" }
        foreach ($sprint in 1..3) {
            $sprintGoal = $generatedGoals.goals | Where-Object goal_id -eq "GOAL-SPRINT-$pi.$sprint"
            if ($sprintGoal.sprint_id -ne "SPRINT-$pi.$sprint" -or $sprintGoal.parent_goal_id -ne "GOAL-PI-$pi") {
                throw "ASSERTION_FAILED: Sprint goal must reference its source Sprint and matching PI parent"
            }
        }
    }
    $unifiedGoal = $generatedGoals.goals | Where-Object goal_id -eq "GOAL-UNIFIED-DEPLOY"
    if ((@($unifiedGoal.dependency_goal_ids) | Sort-Object) -join "," -ne ((0..6 | ForEach-Object { "GOAL-PI-$_" }) -join ",")) {
        throw "ASSERTION_FAILED: unified deploy must depend on exactly all seven PI goals"
    }
    $script:assertions++
}
finally {
    Remove-Item -LiteralPath $deliveryFixtureRoot -Recurse -Force
}

$traceabilityCases = @(
    [pscustomobject]@{
        Name = "wrong parent"
        Expected = "DELIVERY_GOAL_PARENT_MISMATCH"
        Mutate = {
            param($root)
            $path = Join-Path $root "acceptance/release/v1/delivery-goals.yaml"
            $goals = Get-Content -LiteralPath $path -Raw | ConvertFrom-Json
            Set-GoalParent -Root $goals -GoalId "GOAL-SPRINT-2.1" -ParentGoalId "GOAL-PI-3"
            $goals | ConvertTo-Json -Depth 30 | Set-Content -LiteralPath $path -Encoding utf8
        }
    },
    [pscustomobject]@{
        Name = "unknown interface"
        Expected = "DELIVERY_GOAL_UNKNOWN_INTERFACE"
        Mutate = {
            param($root)
            $path = Join-Path $root "acceptance/release/v1/delivery-goals.yaml"
            $goals = Get-Content -LiteralPath $path -Raw | ConvertFrom-Json
            Add-GoalInterface -Root $goals -GoalId "GOAL-SPRINT-2.1" -InterfaceId "IF-REST-NOT-REGISTERED"
            $goals | ConvertTo-Json -Depth 30 | Set-Content -LiteralPath $path -Encoding utf8
        }
    },
    [pscustomobject]@{
        Name = "unknown requirement"
        Expected = "DELIVERY_GOAL_UNKNOWN_REQUIREMENT"
        Mutate = {
            param($root)
            $path = Join-Path $root "acceptance/release/v1/delivery-goals.yaml"
            $goals = Get-Content -LiteralPath $path -Raw | ConvertFrom-Json
            Add-GoalRequirement -Root $goals -GoalId "GOAL-SPRINT-2.1" -RequirementId "REQ-NOT-REGISTERED"
            $goals | ConvertTo-Json -Depth 30 | Set-Content -LiteralPath $path -Encoding utf8
        }
    },
    [pscustomobject]@{
        Name = "known source requirement drift"
        Expected = "DELIVERY_GOAL_SOURCE_MISMATCH"
        Mutate = {
            param($root)
            $path = Join-Path $root "acceptance/release/v1/delivery-goals.yaml"
            $goals = Get-Content -LiteralPath $path -Raw | ConvertFrom-Json
            ($goals.goals | Where-Object goal_id -eq "GOAL-SPRINT-2.1").requirement_ids = @("REQ-X-CAPABILITY_DEGRADATION")
            $goals | ConvertTo-Json -Depth 30 | Set-Content -LiteralPath $path -Encoding utf8
        }
    },
    [pscustomobject]@{
        Name = "dependency cycle"
        Expected = "DELIVERY_GOAL_DEPENDENCY_CYCLE"
        Mutate = {
            param($root)
            $path = Join-Path $root "acceptance/release/v1/delivery-goals.yaml"
            $goals = Get-Content -LiteralPath $path -Raw | ConvertFrom-Json
            ($goals.goals | Where-Object goal_id -eq "GOAL-SPRINT-2.1").dependency_goal_ids = @("GOAL-SPRINT-2.2")
            ($goals.goals | Where-Object goal_id -eq "GOAL-SPRINT-2.2").dependency_goal_ids = @("GOAL-SPRINT-2.1")
            $goals | ConvertTo-Json -Depth 30 | Set-Content -LiteralPath $path -Encoding utf8
        }
    },
    [pscustomobject]@{
        Name = "production board missing Sprint goal"
        Expected = "DELIVERY_SPRINT_GOAL_COUNT_INVALID"
        Mutate = {
            param($root)
            $path = Join-Path $root "acceptance/release/v1/delivery-goals.yaml"
            $goals = Get-Content -LiteralPath $path -Raw | ConvertFrom-Json
            Remove-Goal -Root $goals -GoalId "GOAL-SPRINT-6.3"
            $goals | ConvertTo-Json -Depth 30 | Set-Content -LiteralPath $path -Encoding utf8
        }
    },
    [pscustomobject]@{
        Name = "production deliverable without receipt"
        Expected = "DELIVERABLE_RECEIPT_MISSING"
        Mutate = {
            param($root)
            $path = Join-Path $root "acceptance/release/v1/delivery-goals.yaml"
            $goals = Get-Content -LiteralPath $path -Raw | ConvertFrom-Json
            Set-GoalStatus -Root $goals -GoalId "GOAL-SPRINT-1.1" -Status "DELIVERABLE"
            $goals | ConvertTo-Json -Depth 30 | Set-Content -LiteralPath $path -Encoding utf8
        }
    },
    [pscustomobject]@{
        Name = "malformed production goal document"
        Expected = "DELIVERY_GOAL_SCHEMA_INVALID"
        Mutate = {
            param($root)
            Set-Content -LiteralPath (Join-Path $root "acceptance/release/v1/delivery-goals.yaml") -Value "{" -Encoding utf8
        }
    },
    [pscustomobject]@{
        Name = "production goal missing required property"
        Expected = "DELIVERY_GOAL_SCHEMA_INVALID"
        Mutate = {
            param($root)
            $path = Join-Path $root "acceptance/release/v1/delivery-goals.yaml"
            $goals = Get-Content -LiteralPath $path -Raw | ConvertFrom-Json
            $goals.goals[0].PSObject.Properties.Remove("updated_at")
            $goals | ConvertTo-Json -Depth 30 | Set-Content -LiteralPath $path -Encoding utf8
        }
    },
    [pscustomobject]@{
        Name = "malformed production receipt document"
        Expected = "DELIVERY_RECEIPT_SCHEMA_INVALID"
        Mutate = {
            param($root)
            Set-Content -LiteralPath (Join-Path $root "acceptance/release/v1/delivery-receipts.yaml") -Value "{" -Encoding utf8
        }
    },
    [pscustomobject]@{
        Name = "source requirement missing ID"
        Expected = "DELIVERY_GOAL_SOURCE_SCHEMA_INVALID"
        Mutate = {
            param($root)
            $path = Join-Path $root "acceptance/release/v1/requirements.yaml"
            $requirements = Get-Content -LiteralPath $path -Raw | ConvertFrom-Json
            $requirements.requirements[0].PSObject.Properties.Remove("id")
            $requirements | ConvertTo-Json -Depth 30 | Set-Content -LiteralPath $path -Encoding utf8
        }
    },
    [pscustomobject]@{
        Name = "source interface missing ID"
        Expected = "DELIVERY_GOAL_SOURCE_SCHEMA_INVALID"
        Mutate = {
            param($root)
            $path = Join-Path $root "acceptance/release/v1/interface-registry.yaml"
            $interfaces = Get-Content -LiteralPath $path -Raw | ConvertFrom-Json
            $interfaces.interfaces[0].PSObject.Properties.Remove("id")
            $interfaces | ConvertTo-Json -Depth 30 | Set-Content -LiteralPath $path -Encoding utf8
        }
    },
    [pscustomobject]@{
        Name = "Sprint PI membership disagreement"
        Expected = "DELIVERY_SPRINT_PI_MEMBERSHIP_MISMATCH"
        Mutate = {
            param($root)
            $path = Join-Path $root "acceptance/release/v1/sprint-board.yaml"
            $board = Get-Content -LiteralPath $path -Raw | ConvertFrom-Json
            ($board.sprints | Where-Object id -eq "SPRINT-2.1").pi = "PI-3"
            $board | ConvertTo-Json -Depth 30 | Set-Content -LiteralPath $path -Encoding utf8
        }
    },
    [pscustomobject]@{
        Name = "Sprint ID PI disagreement"
        Expected = "DELIVERY_SPRINT_PI_IDENTIFIER_MISMATCH"
        Mutate = {
            param($root)
            $path = Join-Path $root "acceptance/release/v1/sprint-board.yaml"
            $board = Get-Content -LiteralPath $path -Raw | ConvertFrom-Json
            ($board.pis | Where-Object id -eq "PI-0").sprint_ids = @("SPRINT-0.2", "SPRINT-0.3")
            ($board.pis | Where-Object id -eq "PI-1").sprint_ids = @((($board.pis | Where-Object id -eq "PI-1").sprint_ids) + @("SPRINT-0.1"))
            ($board.sprints | Where-Object id -eq "SPRINT-0.1").pi = "PI-1"
            $board | ConvertTo-Json -Depth 30 | Set-Content -LiteralPath $path -Encoding utf8
        }
    },
    [pscustomobject]@{
        Name = "unified terminal receipt with unknown candidate"
        Expected = "UNIFIED_DEPLOY_RECEIPT_CANDIDATE_INVALID"
        Mutate = {
            param($root)
            $goalPath = Join-Path $root "acceptance/release/v1/delivery-goals.yaml"
            $goals = Get-Content -LiteralPath $goalPath -Raw | ConvertFrom-Json
            Set-GoalStatus -Root $goals -GoalId "GOAL-UNIFIED-DEPLOY" -Status "PASSED"
            $goals | ConvertTo-Json -Depth 30 | Set-Content -LiteralPath $goalPath -Encoding utf8
            $receiptPath = Join-Path $root "acceptance/release/v1/delivery-receipts.yaml"
            $receipts = Get-Content -LiteralPath $receiptPath -Raw | ConvertFrom-Json
            $receipts.unified_deploy_receipts = @([ordered]@{
                receipt_id = "UNIFIED-DEPLOY-RECEIPT-TEST"
                candidate_id = "UNIFIED-DEPLOY-CANDIDATE-MISSING"
                local_compose_evidence = @("evidence/local-compose")
                topology_evidence_refs = @("evidence/topology")
                recovery_evidence = @("evidence/recovery")
                rollback_evidence = @("evidence/rollback")
                decision = "PASSED"
                issued_at = "2026-09-01T00:00:00Z"
            })
            $receipts | ConvertTo-Json -Depth 30 | Set-Content -LiteralPath $receiptPath -Encoding utf8
        }
    },
    [pscustomobject]@{
        Name = "unified terminal receipt decision disagreement"
        Expected = "UNIFIED_DEPLOY_RECEIPT_DECISION_MISMATCH"
        Mutate = {
            param($root)
            $goalPath = Join-Path $root "acceptance/release/v1/delivery-goals.yaml"
            $goals = Get-Content -LiteralPath $goalPath -Raw | ConvertFrom-Json
            Set-GoalStatus -Root $goals -GoalId "GOAL-UNIFIED-DEPLOY" -Status "PASSED"
            $goals | ConvertTo-Json -Depth 30 | Set-Content -LiteralPath $goalPath -Encoding utf8
            $receiptPath = Join-Path $root "acceptance/release/v1/delivery-receipts.yaml"
            $receipts = Get-Content -LiteralPath $receiptPath -Raw | ConvertFrom-Json
            $receipts.unified_deploy_candidates = @((New-UnifiedDeployCandidate -Roles @("product", "architecture", "security", "data", "operations", "release")))
            $receipts.unified_deploy_receipts = @([ordered]@{
                receipt_id = "UNIFIED-DEPLOY-RECEIPT-TEST"
                candidate_id = "UNIFIED-DEPLOY-CANDIDATE-TEST"
                local_compose_evidence = @("evidence/local-compose")
                topology_evidence_refs = @("evidence/topology")
                recovery_evidence = @("evidence/recovery")
                rollback_evidence = @("evidence/rollback")
                decision = "FAILED"
                issued_at = "2026-09-01T00:00:00Z"
            })
            $receipts | ConvertTo-Json -Depth 30 | Set-Content -LiteralPath $receiptPath -Encoding utf8
        }
    }
)
foreach ($case in $traceabilityCases) {
    $traceabilityResult = Invoke-DeliveryGoalMutation -Mutate $case.Mutate
    if (@($traceabilityResult.Failures | ForEach-Object Code) -notcontains $case.Expected) {
        throw "ASSERTION_FAILED: $($case.Name) expected=$($case.Expected) actual=$((@($traceabilityResult.Failures | ForEach-Object Code)) -join ',')"
    }
    $script:assertions++
}

Write-Host "DELIVERY_GOAL_SCHEMA_TESTS_PASS assertions=$script:assertions"
