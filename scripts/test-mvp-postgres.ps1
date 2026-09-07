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
        'metaplatform_control_fence_owner', 'metaplatform_control_plane_storage',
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
        & .\.venv\Scripts\alembic.exe -c $taskAlembicIni upgrade 0004_order_insight_action_v1
        if ($LASTEXITCODE -ne 0) { throw 'Alembic initial upgrade failed' }
        & .\.venv\Scripts\alembic.exe -c $taskAlembicIni upgrade 0004_order_insight_action_v1
        if ($LASTEXITCODE -ne 0) { throw 'Alembic idempotent upgrade check failed' }
        & .\.venv\Scripts\alembic.exe -c $taskAlembicIni downgrade 0003b_control_approval_owner_v1
        if ($LASTEXITCODE -ne 0) { throw 'Alembic bounded downgrade failed' }
        & .\.venv\Scripts\alembic.exe -c $taskAlembicIni upgrade 0004_order_insight_action_v1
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
