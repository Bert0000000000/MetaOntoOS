Set-StrictMode -Version Latest

function Read-HostContract {
    param(
        [Parameter(Mandatory = $true)][string] $ProjectRoot,
        [Parameter(Mandatory = $true)][string] $HostId
    )

    $path = Join-Path $ProjectRoot ("acceptance/hosts/v1/{0}.yaml" -f $HostId)
    if (-not (Test-Path -LiteralPath $path -PathType Leaf)) {
        throw "HOST_CONTRACT_MISSING: $path"
    }
    try {
        $contract = Get-Content -LiteralPath $path -Raw | ConvertFrom-Json
    }
    catch {
        throw "HOST_CONTRACT_INVALID_JSON: $path"
    }
    if ([string]$contract.host -cne $HostId) {
        throw "HOST_CONTRACT_HOST_MISMATCH: expected=$HostId actual=$($contract.host)"
    }
    if ([string]$contract.transport -cne "streamable-http") {
        throw "HOST_CONTRACT_TRANSPORT_UNSUPPORTED: $HostId"
    }
    if ([string]$contract.gate_id -cnotmatch '^GATE-HOST-[A-Z0-9-]+$') {
        throw "HOST_CONTRACT_GATE_ID_INVALID: $HostId"
    }
    return $contract
}

function Test-HostContractDeclaration {
    param(
        [Parameter(Mandatory = $true)][object] $Contract,
        [Parameter(Mandatory = $true)][string] $HostId
    )

    $expectedScenarios = @(
        "bootstrap",
        "catalog_visibility",
        "task_resume",
        "artifact_link_read",
        "revoked_projection_rejection",
        "availability_fallback"
    )
    foreach ($scenario in $expectedScenarios) {
        if ($null -eq $Contract.scenarios.PSObject.Properties[$scenario]) {
            throw "HOST_CONTRACT_SCENARIO_MISSING: host=$HostId scenario=$scenario"
        }
    }
    if ([string]$Contract.status -notin @("NOT_EXERCISED", "FAILED", "PASSED")) {
        throw "HOST_CONTRACT_STATUS_INVALID: host=$HostId"
    }
    if ([string]$Contract.status -ne "PASSED" -and @($Contract.known_limitations).Count -eq 0) {
        throw "HOST_CONTRACT_LIMITATION_MISSING: host=$HostId"
    }
    if ([string]$Contract.status -ne "PASSED") {
        if ($null -ne $Contract.host_version -or $null -ne $Contract.connector_version -or $null -ne $Contract.connector_digest) {
            throw "HOST_CONTRACT_UNEXERCISED_VERSION_MUST_BE_NULL: host=$HostId"
        }
    }
}

function Invoke-HostContractJob {
    param(
        [Parameter(Mandatory = $true)][string] $ProjectRoot,
        [Parameter(Mandatory = $true)][string] $HostId,
        [ValidateSet("check", "run-all")][string] $Mode = "run-all"
    )

    $contract = Read-HostContract -ProjectRoot $ProjectRoot -HostId $HostId
    Test-HostContractDeclaration -Contract $contract -HostId $HostId
    if ($Mode -eq "check") {
        Write-Host "HOST_CONTRACT_DECLARATION_PASS host=$HostId status=$($contract.status)"
        return 0
    }

    # A declaration is not a host observation.  Do not fabricate bootstrap,
    # resume, Artifact or revocation results when the host surface is absent.
    if ([string]$contract.status -ne "PASSED") {
        Write-Host "HOST_GATE_NOT_EXERCISED host=$HostId gate=$($contract.gate_id)"
        Write-Host " - no documented noninteractive host surface was exercised"
        return 2
    }
    throw "HOST_GATE_RUNNER_UNIMPLEMENTED: a PASSED declaration requires a live, version-pinned job"
}

Export-ModuleMember -Function Invoke-HostContractJob
