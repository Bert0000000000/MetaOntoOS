[CmdletBinding()]
param([switch]$NoWriteReceipt)

$ErrorActionPreference = "Stop"
$projectRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$failures = [System.Collections.Generic.List[string]]::new()

function Add-Failure([string]$Message) {
    $script:failures.Add($Message)
}

function Require-File([string]$RelativePath) {
    $path = Join-Path $projectRoot $RelativePath
    if (-not (Test-Path -LiteralPath $path -PathType Leaf)) {
        Add-Failure "REQUIRED_FILE_MISSING: $RelativePath"
    }
}

function Read-FileOrEmpty([string]$RelativePath) {
    $path = Join-Path $projectRoot $RelativePath
    if (Test-Path -LiteralPath $path -PathType Leaf) {
        return Get-Content -LiteralPath $path -Raw
    }
    return ""
}

function Get-IndexFileHash([string]$RelativePath) {
    $startInfo = [System.Diagnostics.ProcessStartInfo]::new()
    $startInfo.FileName = "git"
    $startInfo.UseShellExecute = $false
    $startInfo.RedirectStandardOutput = $true
    $startInfo.RedirectStandardError = $true
    $startInfo.ArgumentList.Add("-C")
    $startInfo.ArgumentList.Add($projectRoot)
    $startInfo.ArgumentList.Add("show")
    $startInfo.ArgumentList.Add("--no-textconv")
    $startInfo.ArgumentList.Add(":$RelativePath")
    $process = [System.Diagnostics.Process]::Start($startInfo)
    $content = $process.StandardOutput.ReadToEnd()
    $errorText = $process.StandardError.ReadToEnd()
    $process.WaitForExit()
    if ($process.ExitCode -ne 0) {
        Add-Failure "GIT_INDEX_INPUT_MISSING: $RelativePath ($($errorText.Trim()))"
        return "MISSING"
    }

    $sha256 = [System.Security.Cryptography.SHA256]::Create()
    try {
        return [Convert]::ToHexString($sha256.ComputeHash([Text.Encoding]::UTF8.GetBytes($content))).ToLowerInvariant()
    }
    finally {
        $sha256.Dispose()
        $process.Dispose()
    }
}

$importedDocuments = @(
    "docs/superpowers/specs/2026-08-31-federated-digital-employee-platform-design.md",
    "docs/superpowers/specs/2026-09-01-metaplatform-product-modules-design.md",
    "docs/superpowers/specs/2026-09-01-metaplatform-agile-delivery-operating-model.md",
    "docs/adr/2026-09-01-intelligent-orchestration-engine.md",
    "docs/superpowers/plans/2026-09-01-metaplatform-agile-program-delivery.md",
    "docs/superpowers/plans/2026-09-01-metaplatform-first-release-closure.md",
    "docs/superpowers/plans/2026-09-01-platform-production-convergence-gates.md",
    "docs/superpowers/plans/2026-09-01-metaplatform-control-plane-v1.md",
    "docs/superpowers/plans/2026-09-01-metaplatform-runtime-employee-host-v1.md",
    "docs/superpowers/plans/2026-09-01-metaplatform-artifact-application-output-v1.md",
    "docs/superpowers/plans/2026-09-01-metaplatform-ontology-skill-mcp-v1.md",
    "docs/superpowers/plans/2026-09-01-metaplatform-action-data-knowledge-memory-v1.md",
    "docs/superpowers/plans/2026-09-01-metaplatform-tenant-deployment-operations-v1.md",
    "docs/superpowers/plans/2026-09-01-metaplatform-database-release-and-upgrade-safety.md",
    "docs/superpowers/plans/2026-09-01-metaplatform-ga-release-and-cutover.md",
    "docs/superpowers/plans/2026-09-01-mvp-01-order-insight-action.md",
    "docs/superpowers/plans/2026-09-01-mvp-02-contract-review.md",
    "docs/superpowers/plans/2026-09-01-mvp-03-ontology-factory.md",
    "docs/superpowers/plans/2026-09-01-mvp-04-ontology-operations.md"
)

$governanceFiles = @(
    ".gitattributes",
    ".gitignore",
    "AGENTS.md",
    "agent.md",
    "CLAUDE.md",
    "README.md",
    "docs/README.md",
    "docs/superpowers/specs/2026-09-01-metaplatform-ontology-greenfield-repository-design.md",
    "docs/superpowers/plans/2026-09-01-metaplatform-ontology-repository-migration.md",
    "docs/migration/2026-09-01-source-manifest.md",
    "scripts/verify-repository-baseline.ps1"
)

foreach ($relativePath in $importedDocuments + $governanceFiles) {
    Require-File $relativePath
}

$forbiddenRuntimeDirectories = @(
    "mate-platform-backend",
    "metaplatform-frontend",
    "vendor"
)
# The greenfield baseline gate applies before the frozen release registries
# activate implementation work. Once the active release board exists, source
# directories are expected and are validated by the sprint/feature gates.
$activeReleaseBoard = Join-Path $projectRoot "acceptance/release/v1/sprint-board.yaml"
if (-not (Test-Path -LiteralPath $activeReleaseBoard -PathType Leaf)) {
    foreach ($relativePath in $forbiddenRuntimeDirectories) {
        if (Test-Path -LiteralPath (Join-Path $projectRoot $relativePath)) {
            Add-Failure "SOURCE_RUNTIME_DIRECTORY_PRESENT: $relativePath"
        }
    }
}

$infraRoot = Join-Path $projectRoot "infra"
$allowedDeclarationOnlyInfraFiles = @("infra/compose/unified-deploy.contract.yaml")
if ((Test-Path -LiteralPath $infraRoot -PathType Container) -and (-not (Test-Path -LiteralPath $activeReleaseBoard -PathType Leaf))) {
    foreach ($infraFile in @(Get-ChildItem -LiteralPath $infraRoot -File -Recurse)) {
        $relativePath = [System.IO.Path]::GetRelativePath($projectRoot, $infraFile.FullName).Replace("\", "/")
        if ($allowedDeclarationOnlyInfraFiles -cnotcontains $relativePath) {
            Add-Failure "SOURCE_RUNTIME_DIRECTORY_PRESENT: $relativePath"
        }
    }
    $contractRelativePath = "infra/compose/unified-deploy.contract.yaml"
    $contractPath = Join-Path $projectRoot $contractRelativePath
    if (Test-Path -LiteralPath $contractPath -PathType Leaf) {
        try {
            $contract = Get-Content -LiteralPath $contractPath -Raw | ConvertFrom-Json -ErrorAction Stop
            $sectionNames = @("services", "networks", "volumes", "bootstrap", "migrations", "seed", "health", "mvp_e2e", "fault_injection", "recovery", "rollback")
            $implementedSections = @($sectionNames | Where-Object {
                $sectionName = $_
                $contract.$sectionName.status -ne "NOT_IMPLEMENTED"
            })
            if ($contract.implementation_status -ne "NOT_IMPLEMENTED" -or $null -ne $contract.compose_file -or $implementedSections.Count -ne 0) {
                Add-Failure "SOURCE_RUNTIME_DIRECTORY_PRESENT: $contractRelativePath"
            }
        }
        catch {
            Add-Failure "SOURCE_RUNTIME_DIRECTORY_PRESENT: $contractRelativePath"
        }
    }
}

$excludedRoadmap = "docs/superpowers/plans/2026-09-01-digital-employee-platform-mvp-roadmap.md"
if (Test-Path -LiteralPath (Join-Path $projectRoot $excludedRoadmap)) {
    Add-Failure "SUPERSEDED_ROADMAP_PRESENT: $excludedRoadmap"
}

$agentRules = Read-FileOrEmpty "AGENTS.md"
foreach ($requiredRule in @(
    "控制面与数据面分离",
    "Employee Runtime",
    "Adopt → Configure → Extend → Build",
    "Supabase Auth",
    "0001_platform_foundation",
    "platform-ga=PASSED"
)) {
    if (-not $agentRules.Contains($requiredRule)) {
        Add-Failure "AGENT_RULE_MISSING: $requiredRule"
    }
}

foreach ($pointerFile in @("agent.md", "CLAUDE.md")) {
    $pointerPath = Join-Path $projectRoot $pointerFile
    $pointerLines = if (Test-Path -LiteralPath $pointerPath -PathType Leaf) { @(Get-Content -LiteralPath $pointerPath) } else { @() }
    $pointerText = $pointerLines -join "`n"
    if ($pointerLines.Count -gt 8 -or -not $pointerText.Contains("AGENTS.md")) {
        Add-Failure "AGENT_POINTER_DUPLICATES_AUTHORITY: $pointerFile"
    }
}

$canonicalCorpus = ($importedDocuments | ForEach-Object {
    Read-FileOrEmpty $_
}) -join "`n"

if ($canonicalCorpus -match 'D:\\Hermes\\Workspace\\10_Projects\\2026-07-02-MetaPlatform') {
    Add-Failure "SOURCE_ABSOLUTE_PATH_IN_CANONICAL_DOCS"
}
if ($canonicalCorpus.Contains("2026-09-01-digital-employee-platform-mvp-roadmap.md")) {
    Add-Failure "SUPERSEDED_ROADMAP_REFERENCED_BY_CANONICAL_DOCS"
}
if ($canonicalCorpus -match '(0015_merge|0016_|0017_|0018_|0019_|0020_|0021_|0022_|0023_|0024_|0025_|0026_|0027_)') {
    Add-Failure "HISTORICAL_REVISION_IN_CANONICAL_DOCS"
}
if ($canonicalCorpus -match '(旧 IAM|legacy[-_ ]iam|legacy identity authority)') {
    Add-Failure "HISTORICAL_IDENTITY_AUTHORITY_IN_CANONICAL_DOCS"
}
if ($canonicalCorpus -match '(?im)\b(?:TODO|TBD|FIXME)\b|<placeholder>') {
    Add-Failure "UNRESOLVED_DEFERRED_WORK_MARKER_IN_CANONICAL_DOCS"
}

$chain = @(
    @{ Revision = "0001_platform_foundation"; Down = "base" },
    @{ Revision = "0002_control_plane_v1"; Down = "0001_platform_foundation" },
    @{ Revision = "0003_runtime_employee_artifact_core_v1"; Down = "0002_control_plane_v1" },
    @{ Revision = "0003a_control_seam_canonical_v1"; Down = "0003_runtime_employee_artifact_core_v1" },
    @{ Revision = "0003b_control_approval_owner_v1"; Down = "0003a_control_seam_canonical_v1" },
    @{ Revision = "0004_order_insight_action_v1"; Down = "0003b_control_approval_owner_v1" },
    @{ Revision = "0005_application_output_v1"; Down = "0004_order_insight_action_v1" },
    @{ Revision = "0006_skill_mcp_catalog_v1"; Down = "0005_application_output_v1" },
    @{ Revision = "0007_contract_review_v1"; Down = "0006_skill_mcp_catalog_v1" },
    @{ Revision = "0008_action_workflow_data_knowledge_v1"; Down = "0007_contract_review_v1" },
    @{ Revision = "0009_ontology_factory_v1"; Down = "0008_action_workflow_data_knowledge_v1" },
    @{ Revision = "0010_ontology_quality_evolution_v1"; Down = "0009_ontology_factory_v1" },
    @{ Revision = "0011_ontology_operations_v1"; Down = "0010_ontology_quality_evolution_v1" },
    @{ Revision = "0012_event_inbox_dlq_v1"; Down = "0011_ontology_operations_v1" },
    @{ Revision = "0013_memory_operations_v1"; Down = "0012_event_inbox_dlq_v1" },
    @{ Revision = "0014_deployment_operations_v1"; Down = "0013_memory_operations_v1" }
)

$databasePlan = Read-FileOrEmpty "docs/superpowers/plans/2026-09-01-metaplatform-database-release-and-upgrade-safety.md"
foreach ($entry in $chain) {
    $tableRow = "(?m)^\|\s*" + [regex]::Escape($entry.Revision) + "\s*\|.*\|\s*" + [regex]::Escape($entry.Down) + "\s*\|\r?$"
    if ($databasePlan -notmatch $tableRow) {
        Add-Failure "CANONICAL_REVISION_ROW_INVALID: $($entry.Revision) -> $($entry.Down)"
    }
    if (-not $canonicalCorpus.Contains($entry.Revision)) {
        Add-Failure "CANONICAL_REVISION_UNREFERENCED: $($entry.Revision)"
    }
}
$canonicalTableRows = [regex]::Matches($databasePlan, '(?m)^\|\s*(?:00(?:0[1-9]|1[0-4])_[a-z0-9_]+|0003a_control_seam_canonical_v1|0003b_control_approval_owner_v1)\s*\|').Count
if ($canonicalTableRows -ne 16) {
    Add-Failure "CANONICAL_REVISION_COUNT_INVALID: expected=16 actual=$canonicalTableRows"
}

$productSpec = Read-FileOrEmpty "docs/superpowers/specs/2026-09-01-metaplatform-product-modules-design.md"
$moduleHeadingCount = [regex]::Matches($productSpec, '(?m)^### 6\.(?:[1-9]|1[0-5])\s').Count
if ($moduleHeadingCount -ne 15) {
    Add-Failure "PRODUCT_MODULE_COUNT_INVALID: expected=15 actual=$moduleHeadingCount"
}
foreach ($format in @("Markdown", "HTML", "PDF", "DOCX")) {
    if (-not $productSpec.Contains($format)) {
        Add-Failure "OUTPUT_FORMAT_MISSING: $format"
    }
}

$agilePlan = Read-FileOrEmpty "docs/superpowers/plans/2026-09-01-metaplatform-agile-program-delivery.md"
$sprintCount = [regex]::Matches($agilePlan, '(?m)^\s*- \[ \] \*\*Sprint\s+[0-9]').Count
if ($sprintCount -ne 21) {
    Add-Failure "SPRINT_COUNT_INVALID: expected=21 actual=$sprintCount"
}

$businessPlanCount = @(Get-ChildItem -LiteralPath (Join-Path $projectRoot "docs/superpowers/plans") -File -Filter "2026-09-01-mvp-0*.md").Count
if ($businessPlanCount -ne 4) {
    Add-Failure "BUSINESS_MVP_PLAN_COUNT_INVALID: expected=4 actual=$businessPlanCount"
}
$engineeringPlanNames = @(
    "2026-09-01-metaplatform-control-plane-v1.md",
    "2026-09-01-metaplatform-runtime-employee-host-v1.md",
    "2026-09-01-metaplatform-artifact-application-output-v1.md",
    "2026-09-01-metaplatform-ontology-skill-mcp-v1.md",
    "2026-09-01-metaplatform-action-data-knowledge-memory-v1.md",
    "2026-09-01-metaplatform-tenant-deployment-operations-v1.md",
    "2026-09-01-metaplatform-database-release-and-upgrade-safety.md",
    "2026-09-01-metaplatform-ga-release-and-cutover.md"
)
$engineeringPlanCount = @($engineeringPlanNames | Where-Object {
    Test-Path -LiteralPath (Join-Path $projectRoot "docs/superpowers/plans/$_")
}).Count
if ($engineeringPlanCount -ne 8) {
    Add-Failure "ENGINEERING_PLAN_COUNT_INVALID: expected=8 actual=$engineeringPlanCount"
}

foreach ($hostName in @("Codex", "Claude Code", "DeepSeek Harness", "Hermes")) {
    if (-not $canonicalCorpus.Contains($hostName)) {
        Add-Failure "HOST_CONTRACT_SCOPE_MISSING: $hostName"
    }
}
foreach ($topology in @("Cloud", "Connected Private")) {
    if (-not $canonicalCorpus.Contains($topology)) {
        Add-Failure "DEPLOYMENT_TOPOLOGY_MISSING: $topology"
    }
}

$manifest = Read-FileOrEmpty "docs/migration/2026-09-01-source-manifest.md"
$manifestRows = [regex]::Matches($manifest, '(?m)^\|\s*(?:[1-9]|1[0-9])\s*\|').Count
if ($manifestRows -ne 19) {
    Add-Failure "SOURCE_MANIFEST_COUNT_INVALID: expected=19 actual=$manifestRows"
}

foreach ($indexRelativePath in @("README.md", "docs/README.md")) {
    $indexPath = Join-Path $projectRoot $indexRelativePath
    if (-not (Test-Path -LiteralPath $indexPath -PathType Leaf)) {
        continue
    }
    $indexDirectory = Split-Path -Parent $indexPath
    $indexText = Get-Content -LiteralPath $indexPath -Raw
    foreach ($match in [regex]::Matches($indexText, '(?<!\!)\[[^\]]+\]\(([^)]+)\)')) {
        $linkTarget = $match.Groups[1].Value
        if ($linkTarget -match '^(?:https?://|#)') {
            continue
        }
        $resolvedTarget = Join-Path $indexDirectory $linkTarget
        if (-not (Test-Path -LiteralPath $resolvedTarget)) {
            Add-Failure "BROKEN_INDEX_LINK: $indexRelativePath -> $linkTarget"
        }
    }
}

$gitAvailable = (& git -C $projectRoot rev-parse --is-inside-work-tree 2>$null) -eq "true"
if (-not $gitAvailable) {
    Add-Failure "GIT_INDEX_UNAVAILABLE"
}
$hashInput = ($importedDocuments + $governanceFiles | Sort-Object | ForEach-Object {
    $hash = if ($gitAvailable) { Get-IndexFileHash $_ } else { "MISSING" }
    "$_=$hash"
}) -join "`n"
$sha256 = [System.Security.Cryptography.SHA256]::Create()
try {
    $baselineDigest = [Convert]::ToHexString($sha256.ComputeHash([Text.Encoding]::UTF8.GetBytes($hashInput))).ToLowerInvariant()
}
finally {
    $sha256.Dispose()
}

$receiptDirectory = Join-Path $projectRoot "acceptance"
if (-not $NoWriteReceipt) {
    New-Item -ItemType Directory -Path $receiptDirectory -Force | Out-Null
}
$receiptPath = Join-Path $receiptDirectory "repository-baseline.json"
$receipt = [ordered]@{
    schemaVersion = "1.0"
    project = "MetaPlatform-Ontology"
    importedAuthorityDocuments = $importedDocuments.Count
    productModules = $moduleHeadingCount
    sprints = $sprintCount
    migrationStart = "0001_platform_foundation"
    migrationHead = "0014_deployment_operations_v1"
    digestSource = "git-index"
    baselineDigest = $baselineDigest
    status = if ($failures.Count -eq 0) { "PASSED" } else { "FAILED" }
    failures = @($failures)
}
if (-not $NoWriteReceipt) {
    $receipt | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath $receiptPath -Encoding utf8
}

if ($failures.Count -gt 0) {
    Write-Host "Repository baseline verification FAILED ($($failures.Count) issue(s)):"
    foreach ($failure in $failures) {
        Write-Host " - $failure"
    }
    exit 1
}

Write-Host "REPOSITORY_BASELINE_PASS"
Write-Host " - imported authority documents: $($importedDocuments.Count)"
Write-Host " - product modules: $moduleHeadingCount"
Write-Host " - planned sprints: $sprintCount"
Write-Host " - migration chain: 0001_platform_foundation -> 0014_deployment_operations_v1"
if ($NoWriteReceipt) {
    Write-Host " - receipt: not written (-NoWriteReceipt)"
}
else {
    Write-Host " - receipt: acceptance/repository-baseline.json"
}
