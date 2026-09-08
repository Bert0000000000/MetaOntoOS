[CmdletBinding()]
param(
    [switch]$Cleanup,
    [switch]$RequireProjection,
    [ValidateRange(1024, 65535)]
    [int]$RuntimeApiPort = 18082,
    [ValidateRange(1024, 65535)]
    [int]$RuntimeDbPort = 55433,
    [string]$RuntimeDatabaseName = "metaplatform_runtime",
    [ValidateRange(30, 3600)]
    [int]$ComposeTimeoutSeconds = 900,
    [ValidateRange(5, 600)]
    [int]$CommandTimeoutSeconds = 60
)

$ErrorActionPreference = "Stop"
$compose = Join-Path $PSScriptRoot "..\docker-compose.sprint-1.2-runtime.yml"
$runtimeImage = "metaplatform-ontology-sprint12-runtime:local"
$runtimeDockerfile = Join-Path $PSScriptRoot "..\mate-platform-backend\services\runtime\Dockerfile"
$runtimeBuildContext = Join-Path $PSScriptRoot ".."
$taskSuffix = [guid]::NewGuid().ToString('N')
$project = "metaplatform-ontology-sprint12-runtime-$taskSuffix"
$mainFailure = $null
Import-Module (Join-Path $PSScriptRoot "lib\BoundedProcess.psm1") -Force

# Keep the disposable Compose project self-contained and let callers select
# ports that do not overlap an already-running preview profile.
$env:SPRINT12_RUNTIME_API_PORT = [string]$RuntimeApiPort
$env:SPRINT12_RUNTIME_DB_PORT = [string]$RuntimeDbPort
if ($RuntimeDatabaseName -notmatch '^[a-z][a-z0-9_]{0,62}$') {
    throw "RuntimeDatabaseName must be a lowercase PostgreSQL identifier (letters, digits, underscore; max 63 characters)."
}
$env:SPRINT12_RUNTIME_DB_NAME = $RuntimeDatabaseName

function Invoke-CheckedCommand {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)]
        [string]$Label,
        [Parameter(Mandatory)]
        [string]$FilePath,
        [string[]]$ArgumentList = @(),
        [Parameter(Mandatory)]
        [int]$TimeoutSeconds
    )

    $result = Invoke-BoundedProcess -FilePath $FilePath -ArgumentList $ArgumentList -TimeoutSeconds $TimeoutSeconds
    if (-not [string]::IsNullOrWhiteSpace($result.StdOut)) { Write-Host $result.StdOut.TrimEnd() }
    if (-not [string]::IsNullOrWhiteSpace($result.StdErr)) { Write-Host $result.StdErr.TrimEnd() }
    if ($result.ExitCode -ne 0) {
        throw "$Label failed with exit code $($result.ExitCode)"
    }
    return $result
}

foreach ($name in @(
    "SPRINT12_DB_ADMIN_PASSWORD",
    "SPRINT12_RUNTIME_DB_PASSWORD",
    "SPRINT12_CONTROL_PLANE_PROJECTION_PASSWORD",
    "SPRINT12_RUNTIME_ASSERTION_KEY"
)) {
    if (-not (Get-Item "Env:$name" -ErrorAction SilentlyContinue)) {
        throw "$name must be injected for the disposable profile; no repository default is provided."
    }
}

function Wait-ComposeServiceHealthy {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory = $true)]
        [string]$Service,
        [int]$TimeoutSeconds = 180
    )

    $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
    do {
        $remainingSeconds = ($deadline - (Get-Date)).TotalSeconds
        if ($remainingSeconds -le 0) { break }
        $callTimeoutSeconds = [Math]::Max(1, [Math]::Min($CommandTimeoutSeconds, [int][Math]::Ceiling($remainingSeconds)))
        $inspectResult = Invoke-BoundedProcess -FilePath "docker" -ArgumentList @(
            "compose", "-p", $project, "-f", $compose, "--profile", "sprint12-runtime", "ps", "-q", $Service
        ) -TimeoutSeconds $callTimeoutSeconds
        if ($inspectResult.ExitCode -ne 0) { throw "unable to inspect disposable Runtime service $Service" }

        $containerId = @($inspectResult.StdOut -split "`r?`n" |
            Where-Object { -not [string]::IsNullOrWhiteSpace($_) } |
            Select-Object -First 1)
        $containerId = ([string]$containerId).Trim()
        if ($containerId) {
            $remainingSeconds = ($deadline - (Get-Date)).TotalSeconds
            if ($remainingSeconds -le 0) { break }
            $callTimeoutSeconds = [Math]::Max(1, [Math]::Min($CommandTimeoutSeconds, [int][Math]::Ceiling($remainingSeconds)))
            $healthResult = Invoke-BoundedProcess -FilePath "docker" -ArgumentList @(
                "inspect", "--format", "{{.State.Health.Status}}", $containerId
            ) -TimeoutSeconds $callTimeoutSeconds
            if ($healthResult.ExitCode -ne 0) { throw "unable to inspect disposable Runtime health for $Service" }

            $status = $healthResult.StdOut.Trim()
            if ($status -eq 'healthy') { return }
            if ($status -eq 'unhealthy') { throw "disposable Runtime service $Service became unhealthy" }
        }

        Start-Sleep -Seconds 2
    } while ((Get-Date) -lt $deadline)

    throw "disposable Runtime service $Service did not become healthy within $TimeoutSeconds seconds"
}

try {
    Invoke-CheckedCommand -Label "disposable Runtime image build" -FilePath "docker" -ArgumentList @(
        "build", "--file", $runtimeDockerfile, "--tag", $runtimeImage, $runtimeBuildContext
    ) -TimeoutSeconds $ComposeTimeoutSeconds | Out-Null

    $composeArgs = @(
        "compose", "-p", $project, "-f", $compose, "--profile", "sprint12-runtime", "up", "-d", "--no-build", "--pull", "never"
    )
    Invoke-CheckedCommand -Label "disposable Runtime compose" -FilePath "docker" -ArgumentList $composeArgs -TimeoutSeconds $ComposeTimeoutSeconds | Out-Null

    $seedLogResult = Invoke-CheckedCommand -Label "runtime-seed logs" -FilePath "docker" -ArgumentList @(
        "compose", "-p", $project, "-f", $compose, "--profile", "sprint12-runtime", "logs", "--no-color", "--no-log-prefix", "runtime-seed"
    ) -TimeoutSeconds $CommandTimeoutSeconds
    $seedLog = @($seedLogResult.StdOut -split "`r?`n") + @($seedLogResult.StdErr -split "`r?`n")
    $seedRecord = $seedLog | Where-Object { $_ -match '\{"run_id"' } | Select-Object -Last 1
    if (-not $seedRecord) { throw "runtime-seed did not emit its authoritative host/run record" }
    $seed = $seedRecord | ConvertFrom-Json
    if (-not $seed.host_session_id) { throw "runtime-seed record has no host_session_id" }
    if (-not $seed.work_item_id) { throw "runtime-seed record has no work_item_id" }
    $env:SPRINT12_RUNTIME_HOST_SESSION_ID = [string]$seed.host_session_id
    $env:SPRINT12_RUNTIME_WORK_ITEM_ID = [string]$seed.work_item_id
    $env:SPRINT12_RUNTIME_BASE_URL = "http://127.0.0.1:$RuntimeApiPort"
    Wait-ComposeServiceHealthy -Service 'runtime-api'
    $python = Join-Path $PSScriptRoot "..\mate-platform-backend\.venv\Scripts\python.exe"
    Invoke-CheckedCommand -Label "Runtime HTTP E2E" -FilePath $python -ArgumentList @(
        (Join-Path $PSScriptRoot "..\mate-platform-backend\services\runtime\e2e_http.py")
    ) -TimeoutSeconds $CommandTimeoutSeconds | Out-Null
    if ($RequireProjection) { Write-Host "projection owner snapshot acceptance required and passed" }
}
catch {
    $mainFailure = $_
    Write-Host "Runtime E2E failed; collecting bounded disposable diagnostics."
    try {
        $psResult = Invoke-BoundedProcess -FilePath "docker" -ArgumentList @(
            "compose", "-p", $project, "-f", $compose, "--profile", "sprint12-runtime", "ps", "-a"
        ) -TimeoutSeconds $CommandTimeoutSeconds
        if (-not [string]::IsNullOrWhiteSpace($psResult.StdOut)) { Write-Host $psResult.StdOut.TrimEnd() }
        if (-not [string]::IsNullOrWhiteSpace($psResult.StdErr)) { Write-Host $psResult.StdErr.TrimEnd() }
    }
    catch { Write-Host "diagnostic ps collection failed: $($_.Exception.Message)" }
    try {
        $logsResult = Invoke-BoundedProcess -FilePath "docker" -ArgumentList @(
            "compose", "-p", $project, "-f", $compose, "--profile", "sprint12-runtime", "logs", "--no-color", "--no-log-prefix", "--tail", "200"
        ) -TimeoutSeconds $CommandTimeoutSeconds
        if (-not [string]::IsNullOrWhiteSpace($logsResult.StdOut)) { Write-Host $logsResult.StdOut.TrimEnd() }
        if (-not [string]::IsNullOrWhiteSpace($logsResult.StdErr)) { Write-Host $logsResult.StdErr.TrimEnd() }
    }
    catch { Write-Host "diagnostic logs collection failed: $($_.Exception.Message)" }
    throw
}
finally {
    if ($Cleanup) {
        Invoke-BoundedCleanup -PrimaryFailure:($null -ne $mainFailure) -CleanupCommand {
            Invoke-CheckedCommand -Label "disposable Runtime cleanup" -FilePath "docker" -ArgumentList @(
                "compose", "-p", $project, "-f", $compose, "--profile", "sprint12-runtime", "down", "--volumes", "--remove-orphans"
            ) -TimeoutSeconds $CommandTimeoutSeconds | Out-Null
        }
    }
}
