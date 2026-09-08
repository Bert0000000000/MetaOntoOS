param(
    [ValidateSet('schema', 'runtime', 'authorization', 'order', 'ontology-factory', 'events', 'drift')]
    [string]$Suite = 'schema'
)

$ErrorActionPreference = 'Stop'
$taskRoot = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$backendRoot = Join-Path $taskRoot 'mate-platform-backend'
$composeFile = Join-Path $backendRoot 'docker-compose.test-postgres.yml'
$taskSuffix = [guid]::NewGuid().ToString('N')
$taskProject = "metaplatform-mvp-postgres-$taskSuffix"
$taskVolume = "${taskProject}_mvp_postgres_data"
$taskNetwork = "${taskProject}_default"
$taskOutput = Join-Path ([System.IO.Path]::GetTempPath()) $taskProject
$oldDatabaseUrl = $env:DATABASE_URL
$oldOrderUrl = $env:ORDER_INSIGHT_POSTGRES_URL
$oldBindPort = $env:MVP_POSTGRES_BIND_PORT
$oldPassword = $env:MVP_POSTGRES_PASSWORD
$oldSourceIsolation = $env:ORDER_SOURCE_ISOLATED_TEST
$taskStarted = $false
$migrationTarget = 'head'

$suiteTests = @{
    'schema' = @(
        'mate-platform-backend/tests/architecture/test_order_review_schema_authority.py',
        'mate-platform-backend/services/order-insight/tests/test_order_repository_postgres.py'
    )
    'runtime' = @(
        'mate-platform-backend/services/order-insight/tests/test_runtime_adapter_postgres.py',
        'mate-platform-backend/services/order-insight/tests/test_runtime_adapter_live.py'
    )
    'authorization' = @('mate-platform-backend/tests/security/test_order_policy_matrix.py')
    'order' = @(
        'mate-platform-backend/services/order-insight/tests/test_order_repository_postgres.py',
        'mate-platform-backend/services/order-insight/tests/test_order_source_postgres.py'
    )
    'ontology-factory' = @('mate-platform-backend/tests/ontology_factory')
    'events' = @('mate-platform-backend/tests/events')
    'drift' = @('mate-platform-backend/tests/migrations/test_canonical_migration_chain.py')
}

function Invoke-Compose([string[]]$Arguments) {
    & docker compose --project-name $taskProject --file $composeFile @Arguments
    if ($LASTEXITCODE -ne 0) { throw "docker compose failed: $($Arguments -join ' ')" }
}

function Get-FreeLoopbackPort {
    $listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, 0)
    try {
        $listener.Start()
        return ([System.Net.IPEndPoint]$listener.LocalEndpoint).Port
    } finally {
        $listener.Stop()
    }
}

function Invoke-PostgresSql([string]$Container, [string]$Statement) {
    $taskDeadline = [DateTime]::UtcNow.AddSeconds(30)
    do {
        & docker exec $Container psql -U meta -d meta -v ON_ERROR_STOP=1 -c $Statement 2>$null | Out-Null
        if ($LASTEXITCODE -eq 0) { return }
        Start-Sleep -Milliseconds 500
    } while ([DateTime]::UtcNow -lt $taskDeadline)
    throw "isolated PostgreSQL did not accept SQL before readiness deadline: $Statement"
}

New-Item -ItemType Directory -Path $taskOutput | Out-Null
Push-Location $taskRoot
try {
    $selectedTests = $suiteTests[$Suite]
    foreach ($testPath in $selectedTests) {
        if (-not (Test-Path -LiteralPath (Join-Path $taskRoot $testPath))) {
            throw "allowlisted $Suite suite is not implemented: $testPath"
        }
    }

    $taskPort = Get-FreeLoopbackPort
    $env:MVP_POSTGRES_BIND_PORT = $taskPort
    $env:MVP_POSTGRES_PASSWORD = [guid]::NewGuid().ToString('N')
    $taskStarted = $true
    Invoke-Compose @('up', '--detach', '--wait', '--wait-timeout', '90')
    $taskContainer = (& docker compose --project-name $taskProject --file $composeFile ps --quiet postgres).Trim()
    if ($LASTEXITCODE -ne 0 -or $taskContainer -notmatch '^[a-f0-9]{64}$') {
        throw 'test PostgreSQL container identity was not resolved'
    }
    $taskBinding = (& docker port $taskContainer 5432/tcp).Trim()
    if ($taskBinding -ne "127.0.0.1:$taskPort") { throw "unexpected test listener: $taskBinding" }

    $roles = @(
        'metaplatform_runtime_app', 'metaplatform_runtime_executor', 'metaplatform_runtime_maintenance',
        'metaplatform_control_plane_app', 'metaplatform_artifact_content_owner',
        'metaplatform_artifact_content_writer', 'metaplatform_artifact_storage_worker',
        'metaplatform_artifact_policy_reader', 'metaplatform_control_approval_owner',
        'metaplatform_control_fence_owner', 'metaplatform_control_plane_projection_owner',
        'metaplatform_control_plane_storage',
        'metaplatform_control_database_executor', 'metaplatform_policy_attestor',
        'metaplatform_order_insight_app', 'metaplatform_order_public_probe'
    )
    foreach ($role in $roles) {
        Invoke-PostgresSql $taskContainer "CREATE ROLE $role NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS"
    }

    $databaseUrl = "postgresql+psycopg://meta:$($env:MVP_POSTGRES_PASSWORD)@127.0.0.1:$taskPort/meta"
    $env:DATABASE_URL = $databaseUrl
    $env:ORDER_INSIGHT_POSTGRES_URL = $databaseUrl
    $env:ORDER_SOURCE_ISOLATED_TEST = $taskProject
    $taskAlembicIni = Join-Path $taskOutput 'alembic.ini'
    $alembicConfig = [System.IO.File]::ReadAllText((Join-Path $backendRoot 'alembic.ini'))
    $scriptLocationTemplate = 'script_location = %(here)s/alembic'
    $databaseUrlTemplate = 'sqlalchemy.url = postgresql+psycopg://migration_user@localhost/metaplatform'
    if ([regex]::Matches($alembicConfig, [regex]::Escape($scriptLocationTemplate)).Count -ne 1) {
        throw 'script_location template did not match exactly once'
    }
    if ([regex]::Matches($alembicConfig, [regex]::Escape($databaseUrlTemplate)).Count -ne 1) {
        throw 'sqlalchemy.url template did not match exactly once'
    }
    $alembicConfig = $alembicConfig.Replace(
        $scriptLocationTemplate,
        "script_location = $($backendRoot.Replace('\', '/'))/alembic"
    ).Replace(
        $databaseUrlTemplate,
        "sqlalchemy.url = $databaseUrl"
    )
    if ($alembicConfig -notlike "*sqlalchemy.url = $databaseUrl*") {
        throw 'rendered Alembic configuration does not contain the isolated URL'
    }
    [System.IO.File]::WriteAllText($taskAlembicIni, $alembicConfig)
    Push-Location $backendRoot
    try {
        & .\.venv\Scripts\alembic.exe -c $taskAlembicIni upgrade $migrationTarget
        if ($LASTEXITCODE -ne 0) { throw 'Alembic initial upgrade failed' }
        & .\.venv\Scripts\alembic.exe -c $taskAlembicIni upgrade $migrationTarget
        if ($LASTEXITCODE -ne 0) { throw 'Alembic idempotent upgrade check failed' }
        # This disposable runner exercises the current guarded rollback path.  It
        # seeds only ephemeral attestation rows; production evidence is never
        # synthesized by application code or persisted outside this task DB.
        $rollbackAttestationSeed = @'
DO $$
DECLARE
  db_identity text := current_database();
  acl_digest text := public.runtime_current_maintenance_acl_digest();
  nonce_suffix text := replace(gen_random_uuid()::text, '-', '');
  payload_digest_18 text := encode(digest(nonce_suffix || ':0018', 'sha256'), 'hex');
  payload_digest_17 text := encode(digest(nonce_suffix || ':0017', 'sha256'), 'hex');
  signature_digest_18 text := encode(digest(nonce_suffix || ':sig18', 'sha256'), 'hex');
  signature_digest_17 text := encode(digest(nonce_suffix || ':sig17', 'sha256'), 'hex');
  issued_at_value timestamptz := clock_timestamp() - interval '1 minute';
  expires_at_value timestamptz := clock_timestamp() + interval '1 hour';
BEGIN
  INSERT INTO public.work_item_lifecycle_rollback_attestations (
    schema_version, kind, payload, payload_digest, signature_digest,
    signing_key_id, issuer_id, source_revision, target_revision,
    database_identity, topology, environment, manifest_digest,
    migration_receipt_digest, quiescence_digest, storage_inventory_digest,
    backup_reconciliation_digest, retained_acl_digest, nonce, issued_at,
    expires_at, verified_by, verified_at
  )
  SELECT '1.0', 'MAINTENANCE_ROLLBACK_ATTESTATION',
    jsonb_build_object(
      'schema_version', '1.0', 'kind', 'MAINTENANCE_ROLLBACK_ATTESTATION',
      'source_revision', '0018_runtime_work_item_lifecycle_v1',
      'target_revision', '0017_runtime_work_item_priority_dependency_v1',
      'database_identity', db_identity, 'topology', 'disposable',
      'environment', 'test', 'manifest_digest', repeat('1', 64),
      'migration_receipt_digest', repeat('2', 64), 'quiescence_digest', repeat('3', 64),
      'storage_inventory_digest', repeat('4', 64), 'backup_reconciliation_digest', repeat('5', 64),
      'retained_acl_digest', acl_digest, 'issuer_id', 'mvp-runner',
      'signing_key_id', 'mvp-runner-key', 'nonce', 'mvp-0018-' || nonce_suffix,
      'issued_at', issued_at_value, 'expires_at', expires_at_value
    ), payload_digest_18, signature_digest_18, 'mvp-runner-key', 'mvp-runner',
    '0018_runtime_work_item_lifecycle_v1', '0017_runtime_work_item_priority_dependency_v1',
    db_identity, 'disposable', 'test', repeat('1', 64), repeat('2', 64),
    repeat('3', 64), repeat('4', 64), repeat('5', 64), acl_digest,
    'mvp-0018-' || nonce_suffix, issued_at_value, expires_at_value,
    'mvp-postgres-runner', clock_timestamp();

  INSERT INTO public.maintenance_rollback_attestations (
    schema_version, kind, payload, payload_digest, signature_digest,
    signing_key_id, issuer_id, source_revision, target_revision,
    database_identity, topology, environment, manifest_digest,
    migration_receipt_digest, quiescence_digest, storage_inventory_digest,
    backup_reconciliation_digest, retained_acl_digest, nonce, issued_at,
    expires_at, verified_by, verified_at
  )
  SELECT '1.0', 'MAINTENANCE_ROLLBACK_ATTESTATION',
    jsonb_build_object(
      'schema_version', '1.0', 'kind', 'MAINTENANCE_ROLLBACK_ATTESTATION',
      'source_revision', '0017_runtime_work_item_priority_dependency_v1',
      'target_revision', '0016_control_plane_outbox_retry_v1',
      'database_identity', db_identity, 'topology', 'disposable',
      'environment', 'test', 'manifest_digest', repeat('6', 64),
      'migration_receipt_digest', repeat('7', 64), 'quiescence_digest', repeat('8', 64),
      'storage_inventory_digest', repeat('9', 64), 'backup_reconciliation_digest', repeat('a', 64),
      'retained_acl_digest', acl_digest, 'issuer_id', 'mvp-runner',
      'signing_key_id', 'mvp-runner-key', 'nonce', 'mvp-0017-' || nonce_suffix,
      'issued_at', issued_at_value, 'expires_at', expires_at_value
    ), payload_digest_17, signature_digest_17, 'mvp-runner-key', 'mvp-runner',
    '0017_runtime_work_item_priority_dependency_v1', '0016_control_plane_outbox_retry_v1',
    db_identity, 'disposable', 'test', repeat('6', 64), repeat('7', 64),
    repeat('8', 64), repeat('9', 64), repeat('a', 64), acl_digest,
    'mvp-0017-' || nonce_suffix, issued_at_value, expires_at_value,
    'mvp-postgres-runner', clock_timestamp();
END $$;
'@
        Invoke-PostgresSql $taskContainer $rollbackAttestationSeed
        & .\.venv\Scripts\alembic.exe -c $taskAlembicIni downgrade 0003b_control_approval_owner_v1
        if ($LASTEXITCODE -ne 0) { throw 'Alembic bounded downgrade failed' }
        & .\.venv\Scripts\alembic.exe -c $taskAlembicIni upgrade $migrationTarget
        if ($LASTEXITCODE -ne 0) { throw 'Alembic bounded replay failed' }
    } finally {
        Pop-Location
    }
    & (Join-Path $backendRoot '.venv\Scripts\python.exe') -m pytest @selectedTests -q --junitxml (Join-Path $taskOutput "$Suite-junit.xml")
    if ($LASTEXITCODE -ne 0) { throw "allowlisted $Suite suite failed" }
    $junit = Get-Content -Raw (Join-Path $taskOutput "$Suite-junit.xml")
    if ($junit -match 'skipped="[1-9]') { throw "required live $Suite suite reported skips" }

    if ($Suite -in @('schema', 'order')) {
        Push-Location $backendRoot
        try {
            Invoke-PostgresSql $taskContainer $rollbackAttestationSeed
        } finally {
            Pop-Location
        }
        Push-Location $backendRoot
        try {
            $nonEmptyDowngradeOutput = (& .\.venv\Scripts\alembic.exe -c $taskAlembicIni downgrade 0003b_control_approval_owner_v1 2>&1 | Out-String)
            $nonEmptyDowngradeExit = $LASTEXITCODE
            if ($nonEmptyDowngradeExit -eq 0) { throw 'Alembic downgraded non-empty order facts' }
            if ($nonEmptyDowngradeOutput -notmatch 'order facts prevent destructive downgrade') {
                throw 'Alembic non-empty downgrade did not fail with the required destructive-downgrade guard'
            }
        } finally {
            Pop-Location
        }
    }
} finally {
    $env:DATABASE_URL = $oldDatabaseUrl
    $env:ORDER_INSIGHT_POSTGRES_URL = $oldOrderUrl
    $env:MVP_POSTGRES_BIND_PORT = $oldBindPort
    $env:MVP_POSTGRES_PASSWORD = $oldPassword
    $env:ORDER_SOURCE_ISOLATED_TEST = $oldSourceIsolation
    $cleanupFailure = $null
    if ($taskStarted) {
        try {
            Invoke-Compose @('down', '--volumes', '--remove-orphans')
        } catch {
            $cleanupFailure = $_
        }
    }
    $remainingContainers = @(& docker container ls --all --filter "label=com.docker.compose.project=$taskProject" --format '{{.ID}}' | Where-Object { $_ })
    if ($LASTEXITCODE -ne 0) { throw 'test project container cleanup could not be verified' }
    if ($remainingContainers.Count -gt 0) { throw "test project containers were not removed: $($remainingContainers -join ',')" }
    & docker network inspect $taskNetwork *> $null
    if ($LASTEXITCODE -eq 0) { throw "test network was not removed: $taskNetwork" }
    & docker volume inspect $taskVolume *> $null
    if ($LASTEXITCODE -eq 0) {
        throw "test volume was not removed: $taskVolume"
    }
    if (Test-Path -LiteralPath $taskOutput) {
        Remove-Item -LiteralPath $taskOutput -Recurse -Force
    }
    if (Test-Path -LiteralPath $taskOutput) { throw "test temporary output was not removed: $taskOutput" }
    if ($cleanupFailure) { throw $cleanupFailure }
    Pop-Location
}
