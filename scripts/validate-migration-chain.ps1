[CmdletBinding()]
param(
    [Parameter(Mandatory)]
    [string] $Chain,
    [Parameter(Mandatory)]
    [string] $ProjectRoot
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$foundationRevision = "0001_platform_foundation"
$alembicBaseMarker = "<alembic-none-base>"
$foundationObjects = @(
    "table:platform_tenants",
    "table:platform_subjects",
    "table:policy_watermarks",
    "table:audit_events",
    "table:outbox_events",
    "table:migration_receipts",
    "column:tenant_id"
)

function Get-FailureCode {
    param([Parameter(Mandatory)] [string] $Code)
    return $Code
}

function Get-PiNumber {
    param([Parameter(Mandatory)] [string] $Pi)
    if ($Pi -notmatch '^PI-([0-6])$') {
        return $null
    }
    return [int] $Matches[1]
}

function Get-RevisionAssignment {
    param(
        [Parameter(Mandatory)] [string] $Source,
        [Parameter(Mandatory)] [string] $Name
    )

    $content = Get-Content -LiteralPath $Source -Raw
    $noneExpression = '(?m)^\s*' + [regex]::Escape($Name) + '\s*=\s*None\s*$'
    $quotedExpression = '(?m)^\s*' + [regex]::Escape($Name) + '\s*=\s*["'']([^"'']+)["'']\s*$'
    $noneAssignments = [regex]::Matches($content, $noneExpression)
    $quotedAssignments = [regex]::Matches($content, $quotedExpression)
    if (($noneAssignments.Count + $quotedAssignments.Count) -ne 1) {
        return $null
    }
    if ($noneAssignments.Count -eq 1 -and $Name -eq "down_revision") {
        return $alembicBaseMarker
    }
    if ($quotedAssignments.Count -eq 1) {
        return $quotedAssignments[0].Groups[1].Value
    }
    return $null
}

function Test-RuntimeDdlProhibition {
    param([Parameter(Mandatory)] [string] $Root)

    $backendRoot = Join-Path $Root "mate-platform-backend"
    if (-not (Test-Path -LiteralPath $backendRoot -PathType Container)) {
        return $false
    }
    foreach ($source in Get-ChildItem -LiteralPath $backendRoot -Recurse -File -Filter "*.py") {
        if ($source.FullName -match '[\\/]alembic[\\/]' -or $source.FullName -match '[\\/]tests[\\/]') {
            continue
        }
        $content = Get-Content -LiteralPath $source.FullName -Raw
        if ($content -match '(?i)(?:metadata\s*\.\s*)?create_all\s*\(' -or
            $content -match '(?is)\b(?:execute|exec_driver_sql)\s*\(\s*(?:text\s*\(\s*)?["'']\s*(?:create|alter|drop|truncate)\s+(?:table|schema|index|database|type)\b' -or
            $content -match '(?is)\btext\s*\(\s*(?!["''])' -or
            $content -match '(?is)\b(?:execute|exec_driver_sql)\s*\(\s*(?!["'']|text\s*\(\s*["''])') {
            return $true
        }
    }
    return $false
}

function Validate-MigrationChain {
    param(
        [Parameter(Mandatory)] [string] $Chain,
        [Parameter(Mandatory)] [string] $ProjectRoot
    )

    if (-not (Test-Path -LiteralPath $Chain -PathType Leaf)) {
        return Get-FailureCode "MIGRATION_CHAIN_MISSING"
    }
    if (-not (Test-Path -LiteralPath $ProjectRoot -PathType Container)) {
        return Get-FailureCode "MIGRATION_CHAIN_PROJECT_ROOT_MISSING"
    }
    try {
        $contract = Get-Content -LiteralPath $Chain -Raw | ConvertFrom-Json -Depth 20
    } catch {
        return Get-FailureCode "MIGRATION_CHAIN_INVALID"
    }
    if ($null -eq $contract.migrations -or @($contract.migrations).Count -eq 0) {
        return Get-FailureCode "MIGRATION_CHAIN_INVALID"
    }

    $migrations = @($contract.migrations)
    $revisions = @($migrations | ForEach-Object { $_.revision })
    if (@($revisions | Group-Object | Where-Object Count -gt 1).Count -gt 0) {
        return Get-FailureCode "MIGRATION_CHAIN_REVISION_DUPLICATE"
    }
    foreach ($migration in $migrations) {
        if ([string]::IsNullOrWhiteSpace($migration.revision) -or [string]::IsNullOrWhiteSpace($migration.down_revision)) {
            return Get-FailureCode "MIGRATION_CHAIN_INVALID"
        }
        if ($migration.down_revision -ne "base" -and $migration.down_revision -notin $revisions) {
            return Get-FailureCode "MIGRATION_CHAIN_UNKNOWN_DOWN_REVISION"
        }
        $introducedPi = Get-PiNumber $migration.introduced_pi
        $activationPi = Get-PiNumber $migration.feature_activation_pi
        if ($null -eq $introducedPi -or $null -eq $activationPi -or $introducedPi -gt $activationPi) {
            return Get-FailureCode "MIGRATION_CHAIN_PI_ORDER_INVALID"
        }
    }

    $migrationByRevision = @{}
    foreach ($migration in $migrations) {
        $migrationByRevision[$migration.revision] = $migration
    }
    foreach ($startRevision in $revisions) {
        $visited = @{}
        $currentRevision = $startRevision
        while ($currentRevision -ne "base") {
            if ($visited.ContainsKey($currentRevision)) {
                return Get-FailureCode "MIGRATION_CHAIN_NOT_ROOTED"
            }
            $visited[$currentRevision] = $true
            $currentRevision = $migrationByRevision[$currentRevision].down_revision
        }
    }

    $heads = @($migrations | Where-Object { $_.revision -notin @($migrations | ForEach-Object down_revision) })
    if ($heads.Count -ne 1 -or $heads[0].revision -ne $contract.single_head) {
        return Get-FailureCode "MIGRATION_CHAIN_SECOND_HEAD"
    }

    $foundation = @($migrations | Where-Object revision -eq $foundationRevision)
    if ($foundation.Count -ne 1) {
        return Get-FailureCode "MIGRATION_CHAIN_FOUNDATION_REVISION_INVALID"
    }
    if ($foundation[0].down_revision -ne "base") {
        return Get-FailureCode "MIGRATION_CHAIN_FOUNDATION_DOWN_REVISION_INVALID"
    }
    $ownedObjects = @($foundation[0].owned_objects | Sort-Object -Unique)
    if (($ownedObjects.Count -ne $foundationObjects.Count) -or (Compare-Object $ownedObjects ($foundationObjects | Sort-Object) -SyncWindow 0)) {
        return Get-FailureCode "MIGRATION_CHAIN_FOUNDATION_OBJECTS_INVALID"
    }

    foreach ($migration in $migrations) {
        $revisionSource = Join-Path $ProjectRoot "mate-platform-backend/alembic/versions/$($migration.revision).py"
        if (-not (Test-Path -LiteralPath $revisionSource -PathType Leaf)) {
            return Get-FailureCode "MIGRATION_CHAIN_REVISION_SOURCE_MISSING"
        }
    }

    foreach ($migration in $migrations) {
        $revisionSource = Join-Path $ProjectRoot "mate-platform-backend/alembic/versions/$($migration.revision).py"
        $sourceDownRevision = Get-RevisionAssignment -Source $revisionSource -Name "down_revision"
        $sourceSemanticDownRevision = if ($migration.down_revision -eq "base") {
            if ($sourceDownRevision -eq $alembicBaseMarker) { "base" } else { $null }
        } elseif ($sourceDownRevision -eq $alembicBaseMarker) {
            $null
        } else {
            $sourceDownRevision
        }
        if ((Get-RevisionAssignment -Source $revisionSource -Name "revision") -ne $migration.revision -or
            $sourceSemanticDownRevision -ne $migration.down_revision) {
            return Get-FailureCode "MIGRATION_CHAIN_REVISION_SOURCE_MISMATCH"
        }
    }
    if (Test-RuntimeDdlProhibition -Root $ProjectRoot) {
        return Get-FailureCode "MIGRATION_CHAIN_RUNTIME_DDL_PROHIBITED"
    }
    return "MIGRATION_CHAIN_VALID"
}

$result = Validate-MigrationChain -Chain $Chain -ProjectRoot $ProjectRoot
Write-Output $result
if ($result -ne "MIGRATION_CHAIN_VALID") {
    exit 1
}
