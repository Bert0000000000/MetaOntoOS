param(
    [ValidateSet('owner', 'rollback')]
    [string]$Test = 'owner'
)
$ErrorActionPreference = 'Stop'
$taskTestPath = if ($Test -eq 'rollback') {
    '.superpowers/sdd/2026-09-01-metaplatform-control-plane-v1/owner_0003b_rollback_red.py'
} else {
    @(
        '.superpowers/sdd/2026-09-01-metaplatform-control-plane-v1/owner_0003b_live_red.py',
        '.superpowers/sdd/2026-09-01-metaplatform-control-plane-v1/owner_0003b_stage_positive.py'
    )
}
$taskSuffix = [guid]::NewGuid().ToString('N')
$taskContainer = 'metaplatform-0003b-live-red-' + $taskSuffix
$taskDatabase = 'metaplatform_0003b_red_' + $taskSuffix
$taskLabel = '0003b-live-red'
$taskContainerId = $null
$taskOldUrl = $env:METAPLATFORM_0003B_RED_DATABASE_URL
$taskOldSuffix = $env:METAPLATFORM_0003B_RED_SUFFIX
$taskResult = 1
$taskRepo = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../../..')).Path
$taskTemp = Join-Path ([System.IO.Path]::GetTempPath()) $taskContainer
if (Test-Path -LiteralPath $taskTemp) { throw 'Task temporary directory already exists' }
$null = New-Item -ItemType Directory -Path $taskTemp
Push-Location $taskRepo
try {
    # Resolve the already-present image before creation; never pull an arbitrary tag.
    $taskImage = (& docker image inspect postgres:16 --format '{{.Id}}').Trim()
    if ($LASTEXITCODE -ne 0 -or $taskImage -notmatch '^sha256:[a-f0-9]{64}$') {
        throw 'Local PostgreSQL16 image is required; no image was pulled'
    }
    $taskContainerId = (& docker run --detach --name $taskContainer --label "metaplatform.task=$taskLabel" --publish 127.0.0.1::5432 --tmpfs /var/lib/postgresql/data:size=512m --env POSTGRES_HOST_AUTH_METHOD=trust --env "POSTGRES_DB=$taskDatabase" $taskImage).Trim()
    if ($LASTEXITCODE -ne 0 -or $taskContainerId -notmatch '^[a-f0-9]{64}$') { throw 'Disposable container creation failed' }
    $taskReady = $false
    for ($taskAttempt = 0; $taskAttempt -lt 100; $taskAttempt++) {
        & docker exec $taskContainerId pg_isready -h 127.0.0.1 -U postgres -d $taskDatabase 2>$null | Out-Null
        if ($LASTEXITCODE -eq 0) { $taskReady = $true; break }
        Start-Sleep -Milliseconds 200
    }
    if (-not $taskReady) { throw 'Disposable PostgreSQL readiness failed' }
    $taskPort = (& docker port $taskContainerId 5432/tcp).Trim()
    if ($taskPort -notmatch '^127\.0\.0\.1:([0-9]+)$' -or $Matches[1] -eq '5432') { throw 'Unexpected disposable listener' }
    $taskPortNumber = $Matches[1]
    & docker exec $taskContainerId psql -h 127.0.0.1 -U postgres -d $taskDatabase -v ON_ERROR_STOP=1 -c "COMMENT ON DATABASE $taskDatabase IS 'codex-0003b-live-red:$taskSuffix'" | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'Disposable database marker failed' }
    $env:METAPLATFORM_0003B_RED_DATABASE_URL = "postgresql+psycopg://postgres@127.0.0.1:$taskPortNumber/$taskDatabase"
    $env:METAPLATFORM_0003B_RED_SUFFIX = $taskSuffix
    Write-Output "Task PostgreSQL: name=$taskContainer id=$taskContainerId listener=$taskPort image=$taskImage"
    Write-Output "Retained outputs: $taskTemp"
    Write-Output "Test packet: $taskTestPath"
    & mate-platform-backend/.venv/Scripts/python.exe -m pytest $taskTestPath -q --tb=short --basetemp (Join-Path $taskTemp 'pytest') --junitxml (Join-Path $taskTemp 'results.xml') 2>&1 | Tee-Object -FilePath (Join-Path $taskTemp 'pytest-output.txt')
    $taskResult = $LASTEXITCODE
} finally {
    $env:METAPLATFORM_0003B_RED_DATABASE_URL = $taskOldUrl
    $env:METAPLATFORM_0003B_RED_SUFFIX = $taskOldSuffix
    if ($taskContainerId -match '^[a-f0-9]{64}$') {
        $taskActualName = (& docker inspect --format '{{.Name}}' $taskContainerId).Trim()
        $taskActualLabel = (& docker inspect --format '{{index .Config.Labels "metaplatform.task"}}' $taskContainerId).Trim()
        if ($taskActualName -ne ('/' + $taskContainer) -or $taskActualLabel -ne $taskLabel) { throw 'Exact cleanup identity mismatch' }
        & docker rm --force --volumes $taskContainerId
        if ($LASTEXITCODE -ne 0) { throw 'Disposable cleanup failed' }
        Write-Output "Removed exact task container and anonymous volumes: $taskContainerId; temporary outputs retained"
    }
    Pop-Location
}
exit $taskResult
