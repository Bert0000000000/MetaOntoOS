[CmdletBinding()]
param(
    [string] $ProjectRoot = (Join-Path $PSScriptRoot ".."),
    [datetime] $NowUtc = [datetime]::UtcNow,
    [switch] $RequireSatisfied
)

$ErrorActionPreference = "Stop"
$root = (Resolve-Path -LiteralPath $ProjectRoot).Path
$now = $NowUtc.ToUniversalTime()
$failures = [System.Collections.Generic.List[object]]::new()

function Add-GateFailure {
    param([string] $Code, [string] $Detail)

    $failures.Add([pscustomobject]@{ Code = $Code; Detail = $Detail })
}

function Get-PropertyValue {
    param([object] $Object, [string] $Name)

    if ($null -eq $Object) { return $null }
    $property = $Object.PSObject.Properties[$Name]
    if ($null -eq $property) { return $null }
    return $property.Value
}

function Test-NonEmptyString {
    param([object] $Value)

    return $Value -is [string] -and -not [string]::IsNullOrWhiteSpace($Value)
}

function Read-JsonDocument {
    param([string] $Path, [string] $MissingCode, [string] $InvalidCode)

    if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) {
        Add-GateFailure $MissingCode $Path
        return $null
    }
    try {
        return Get-Content -LiteralPath $Path -Raw | ConvertFrom-Json
    }
    catch {
        Add-GateFailure $InvalidCode "${Path}: $($_.Exception.Message)"
        return $null
    }
}

$gateRoot = Join-Path $root "acceptance/gates"
$gateSchemaPath = Join-Path $gateRoot "schema.json"
$environmentSchemaPath = Join-Path $gateRoot "environment-schema.json"
$matrixPath = Join-Path $gateRoot "component-matrix.yaml"
$gatePath = Join-Path $gateRoot "gate-0-enabler.yaml"
$boardPath = Join-Path $root "acceptance/release/v1/sprint-board.yaml"
$boardSchemaPath = Join-Path $root "acceptance/release/v1/sprint-board.schema.json"
$projectIdentityPath = Join-Path $root "AGENTS.md"

foreach ($requiredPath in @(
    [pscustomobject]@{ Path = $gateSchemaPath; Code = "GATE_SCHEMA_MISSING" },
    [pscustomobject]@{ Path = $environmentSchemaPath; Code = "GATE_ENVIRONMENT_SCHEMA_MISSING" },
    [pscustomobject]@{ Path = $matrixPath; Code = "GATE_COMPONENT_MATRIX_MISSING" },
    [pscustomobject]@{ Path = $gatePath; Code = "GATE_DOCUMENT_MISSING" },
    [pscustomobject]@{ Path = $boardPath; Code = "SPRINT_BOARD_MISSING" },
    [pscustomobject]@{ Path = $boardSchemaPath; Code = "SPRINT_BOARD_SCHEMA_MISSING" }
)) {
    if (-not (Test-Path -LiteralPath $requiredPath.Path -PathType Leaf)) {
        Add-GateFailure $requiredPath.Code $requiredPath.Path
    }
}

$gateDocument = Read-JsonDocument -Path $gatePath -MissingCode "GATE_DOCUMENT_MISSING" -InvalidCode "GATE_SCHEMA_INVALID"
$matrixDocument = Read-JsonDocument -Path $matrixPath -MissingCode "GATE_COMPONENT_MATRIX_MISSING" -InvalidCode "GATE_COMPONENT_MATRIX_INVALID"
$boardDocument = Read-JsonDocument -Path $boardPath -MissingCode "SPRINT_BOARD_MISSING" -InvalidCode "SPRINT_BOARD_SCHEMA_INVALID"
$projectIdentityIsCurrent = $false
if (Test-Path -LiteralPath $projectIdentityPath -PathType Leaf) {
    $projectIdentityIsCurrent = (Get-Content -LiteralPath $projectIdentityPath -Raw) -cmatch "(?m)^# MetaPlatform-Ontology(?:\s|$)"
}
if (-not $projectIdentityIsCurrent) {
    Add-GateFailure "GATE_ENVIRONMENT_PROJECT_MISMATCH" "project identity is not MetaPlatform-Ontology"
}

if ($null -ne $gateDocument) {
    $gates = @(Get-PropertyValue -Object $gateDocument -Name "gates")
    if ($gates.Count -eq 0) {
        Add-GateFailure "GATE_SCHEMA_INVALID" "gate registry has no records"
    }
    foreach ($gate in $gates) {
        $environment = Get-PropertyValue -Object $gate -Name "environment"
        $identity = Get-PropertyValue -Object $environment -Name "identity"
        if (-not (Test-NonEmptyString (Get-PropertyValue -Object $environment -Name "environment_id")) -or
            -not (Test-NonEmptyString (Get-PropertyValue -Object $environment -Name "environment_type")) -or
            -not (Test-NonEmptyString (Get-PropertyValue -Object $identity -Name "repository")) -or
            -not (Test-NonEmptyString (Get-PropertyValue -Object $identity -Name "validation_target"))) {
            Add-GateFailure "GATE_ENVIRONMENT_IDENTITY_MISSING" "$(Get-PropertyValue -Object $gate -Name 'gate_id')"
        }
        elseif ([string](Get-PropertyValue -Object $environment -Name "environment_id") -cne "ENV-METAPLATFORM-ONTOLOGY-REPOSITORY" -or
            [string](Get-PropertyValue -Object $identity -Name "repository") -cne "METAPLATFORM-ONTOLOGY" -or
            [string](Get-PropertyValue -Object $identity -Name "validation_target") -cne "REPOSITORY_VALIDATION") {
            Add-GateFailure "GATE_ENVIRONMENT_PROJECT_MISMATCH" "$(Get-PropertyValue -Object $gate -Name 'gate_id')"
        }

        $gateValidUntil = Get-PropertyValue -Object $gate -Name "valid_until"
        if ($null -ne $gateValidUntil) {
            try {
                if (([datetime]$gateValidUntil).ToUniversalTime() -le $now) {
                    Add-GateFailure "GATE_VALIDITY_EXPIRED" "$(Get-PropertyValue -Object $gate -Name 'gate_id')"
                }
            }
            catch {
                Add-GateFailure "GATE_SCHEMA_INVALID" "$(Get-PropertyValue -Object $gate -Name 'gate_id') has an invalid Gate validity timestamp"
            }
        }

        foreach ($evidence in @(Get-PropertyValue -Object $gate -Name "evidence")) {
            $validUntil = Get-PropertyValue -Object $evidence -Name "valid_until"
            if ($null -ne $validUntil) {
                try {
                    $parsedValidUntil = ([datetime]$validUntil).ToUniversalTime()
                    if ($parsedValidUntil -le $now) {
                        Add-GateFailure "GATE_EVIDENCE_STALE" "$(Get-PropertyValue -Object $gate -Name 'gate_id'):$(Get-PropertyValue -Object $evidence -Name 'evidence_class')"
                    }
                }
                catch {
                    Add-GateFailure "GATE_SCHEMA_INVALID" "$(Get-PropertyValue -Object $gate -Name 'gate_id') has an invalid evidence validity timestamp"
                }
            }
        }
    }

    if (Test-Path -LiteralPath $gateSchemaPath -PathType Leaf) {
        try {
            $schemaValid = (Get-Content -LiteralPath $gatePath -Raw) | Test-Json -SchemaFile $gateSchemaPath -ErrorAction Stop
            if (-not $schemaValid) { Add-GateFailure "GATE_SCHEMA_INVALID" $gatePath }
        }
        catch {
            Add-GateFailure "GATE_SCHEMA_INVALID" "${gatePath}: $($_.Exception.Message)"
        }
    }
}

$matrixComponents = @()
if ($null -ne $matrixDocument) {
    $matrixComponents = @(Get-PropertyValue -Object $matrixDocument -Name "components")
    if ((Get-PropertyValue -Object $matrixDocument -Name "schema_version") -cne "1.0" -or $matrixComponents.Count -eq 0) {
        Add-GateFailure "GATE_COMPONENT_MATRIX_INVALID" $matrixPath
    }
    foreach ($component in $matrixComponents) {
        if (-not (Test-NonEmptyString (Get-PropertyValue -Object $component -Name "component_id")) -or
            -not (Test-NonEmptyString (Get-PropertyValue -Object $component -Name "owner_story")) -or
            @((Get-PropertyValue -Object $component -Name "gate_ids")).Count -eq 0 -or
            @((Get-PropertyValue -Object $component -Name "required_evidence_classes")).Count -eq 0) {
            Add-GateFailure "GATE_COMPONENT_MATRIX_INVALID" $matrixPath
        }
    }
}

if ($null -ne $gateDocument -and $matrixComponents.Count -gt 0) {
    foreach ($gate in @(Get-PropertyValue -Object $gateDocument -Name "gates")) {
        $gateId = [string](Get-PropertyValue -Object $gate -Name "gate_id")
        foreach ($componentId in @((Get-PropertyValue -Object $gate -Name "component_ids"))) {
            $components = @($matrixComponents | Where-Object {
                [string](Get-PropertyValue -Object $_ -Name "component_id") -ceq [string]$componentId
            })
            if ($components.Count -ne 1 -or @((Get-PropertyValue -Object $components[0] -Name "gate_ids")) -cnotcontains $gateId) {
                Add-GateFailure "GATE_COMPONENT_MAPPING_INVALID" "${gateId}:$componentId"
            }
        }
    }
}

if ($null -ne $boardDocument -and (Test-Path -LiteralPath $boardSchemaPath -PathType Leaf)) {
    try {
        $boardSchemaValid = (Get-Content -LiteralPath $boardPath -Raw) | Test-Json -SchemaFile $boardSchemaPath -ErrorAction Stop
        if (-not $boardSchemaValid) { Add-GateFailure "SPRINT_BOARD_SCHEMA_INVALID" $boardPath }
    }
    catch {
        Add-GateFailure "SPRINT_BOARD_SCHEMA_INVALID" "${boardPath}: $($_.Exception.Message)"
    }

    $sprint = @((Get-PropertyValue -Object $boardDocument -Name "sprints") | Where-Object { [string](Get-PropertyValue -Object $_ -Name "id") -ceq "SPRINT-0.1" })
    if ($sprint.Count -ne 1) {
        Add-GateFailure "SPRINT_GATE_DEPENDENCY_INVALID" "SPRINT-0.1 is not uniquely registered"
    }
    else {
        $dependency = Get-PropertyValue -Object $sprint[0] -Name "gate_dependency"
        $dependencyGateId = [string](Get-PropertyValue -Object $dependency -Name "gate_id")
        if ($dependencyGateId -cne "GATE-0" -or
            [string](Get-PropertyValue -Object $dependency -Name "classification") -cne "ENABLER" -or
            [string](Get-PropertyValue -Object $dependency -Name "required_status") -cne "PASSED" -or
            [string](Get-PropertyValue -Object $dependency -Name "registry_ref") -cne "acceptance/gates/gate-0-enabler.yaml" -or
            [string](Get-PropertyValue -Object $sprint[0] -Name "gate") -cne $dependencyGateId) {
            Add-GateFailure "SPRINT_GATE_DEPENDENCY_INVALID" "SPRINT-0.1"
        }
        else {
            $registeredGate = @(@(Get-PropertyValue -Object $gateDocument -Name "gates") | Where-Object {
                [string](Get-PropertyValue -Object $_ -Name "gate_id") -ceq $dependencyGateId -and
                [string](Get-PropertyValue -Object $_ -Name "classification") -ceq "ENABLER"
            })
            if ($registeredGate.Count -ne 1) {
                Add-GateFailure "SPRINT_GATE_NOT_REGISTERED" "SPRINT-0.1:$dependencyGateId"
            }
            elseif ($RequireSatisfied -and [string](Get-PropertyValue -Object $registeredGate[0] -Name "status") -cne [string](Get-PropertyValue -Object $dependency -Name "required_status")) {
                Add-GateFailure "SPRINT_GATE_UNSATISFIED" "SPRINT-0.1:$dependencyGateId status=$(Get-PropertyValue -Object $registeredGate[0] -Name 'status')"
            }
            elseif ($RequireSatisfied) {
                $requiredEvidenceClasses = @(
                    $matrixComponents |
                    Where-Object { @((Get-PropertyValue -Object $registeredGate[0] -Name "component_ids")) -ccontains [string](Get-PropertyValue -Object $_ -Name "component_id") } |
                    ForEach-Object { @(Get-PropertyValue -Object $_ -Name "required_evidence_classes") } |
                    Sort-Object -Unique
                )
                $evidenceByClass = @{}
                foreach ($evidence in @(Get-PropertyValue -Object $registeredGate[0] -Name "evidence")) {
                    $evidenceByClass[[string](Get-PropertyValue -Object $evidence -Name "evidence_class")] = $evidence
                }
                $unsatisfiedEvidence = @($requiredEvidenceClasses | Where-Object {
                    $evidence = $evidenceByClass[[string]$_]
                    if ($null -eq $evidence -or [string](Get-PropertyValue -Object $evidence -Name "status") -cne "PASSED") { return $true }
                    try {
                        return ([datetime](Get-PropertyValue -Object $evidence -Name "valid_until")).ToUniversalTime() -le $now
                    }
                    catch {
                        return $true
                    }
                })
                $gateValid = $false
                try {
                    $gateValid = ([datetime](Get-PropertyValue -Object $registeredGate[0] -Name "valid_until")).ToUniversalTime() -gt $now
                }
                catch { }
                if ($unsatisfiedEvidence.Count -gt 0 -or -not $gateValid) {
                    Add-GateFailure "SPRINT_GATE_UNSATISFIED" "SPRINT-0.1:$dependencyGateId evidence=$($unsatisfiedEvidence -join ',')"
                }
            }
        }
    }
}

if ($failures.Count -gt 0) {
    Write-Host "SPRINT_GATE_VALIDATION_FAILED failures=$($failures.Count)"
    foreach ($failure in $failures) {
        Write-Host " - $($failure.Code): $($failure.Detail)"
    }
    exit 1
}

Write-Host "SPRINT_GATE_VALIDATION_PASS gates=$(@(Get-PropertyValue -Object $gateDocument -Name 'gates').Count)"
if ($RequireSatisfied) {
    Write-Host "SPRINT_GATE_SATISFACTION_PASS"
}
