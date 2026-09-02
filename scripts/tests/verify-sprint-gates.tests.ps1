[CmdletBinding()]
param()

$ErrorActionPreference = "Stop"
$projectRoot = (Resolve-Path (Join-Path $PSScriptRoot "../..")).Path
$verifierPath = Join-Path $projectRoot "scripts/verify-sprint-gates.ps1"
$script:assertions = 0

function New-GateFixture {
    $root = Join-Path ([System.IO.Path]::GetTempPath()) ("metaplatform-sprint-gates-" + [guid]::NewGuid().ToString("N"))
    New-Item -ItemType Directory -Path $root -Force | Out-Null
    Copy-Item -LiteralPath (Join-Path $projectRoot "acceptance") -Destination (Join-Path $root "acceptance") -Recurse
    Copy-Item -LiteralPath (Join-Path $projectRoot "AGENTS.md") -Destination (Join-Path $root "AGENTS.md")
    return $root
}

function Write-JsonFile {
    param(
        [Parameter(Mandatory)] [string] $Path,
        [Parameter(Mandatory)] [object] $Value
    )

    $Value | ConvertTo-Json -Depth 30 | Set-Content -LiteralPath $Path -Encoding utf8
}

function Invoke-GateVerifier {
    param(
        [Parameter(Mandatory)] [string] $Root,
        [switch] $RequireSatisfied
    )

    $arguments = @("-NoProfile", "-File", $verifierPath, "-ProjectRoot", $Root, "-NowUtc", "2026-09-02T12:00:00Z")
    if ($RequireSatisfied) { $arguments += "-RequireSatisfied" }
    $output = @(& pwsh @arguments 2>&1)
    return [pscustomobject]@{
        ExitCode = $LASTEXITCODE
        Output = [string]::Join("`n", @($output))
    }
}

function Assert-Rejected {
    param(
        [Parameter(Mandatory)] [string] $Name,
        [Parameter(Mandatory)] [scriptblock] $Mutate,
        [Parameter(Mandatory)] [string] $ExpectedCode,
        [switch] $RequireSatisfied
    )

    $root = New-GateFixture
    try {
        & $Mutate $root
        $result = Invoke-GateVerifier -Root $root -RequireSatisfied:$RequireSatisfied
        if ($result.ExitCode -eq 0 -or $result.Output -notmatch [regex]::Escape($ExpectedCode)) {
            throw "ASSERTION_FAILED: $Name must fail closed with $ExpectedCode actual_exit=$($result.ExitCode) actual=$($result.Output)"
        }
        $script:assertions++
    }
    finally {
        Remove-Item -LiteralPath $root -Recurse -Force -ErrorAction SilentlyContinue
    }
}

Assert-Rejected -Name "free-text Gate document" -ExpectedCode "GATE_SCHEMA_INVALID" -Mutate {
    param($root)
    Set-Content -LiteralPath (Join-Path $root "acceptance/gates/gate-0-enabler.yaml") -Value 'GATE-0 is ready' -Encoding utf8
}

Assert-Rejected -Name "Gate without environment identity" -ExpectedCode "GATE_ENVIRONMENT_IDENTITY_MISSING" -Mutate {
    param($root)
    $path = Join-Path $root "acceptance/gates/gate-0-enabler.yaml"
    $gateDocument = Get-Content -LiteralPath $path -Raw | ConvertFrom-Json
    $gateDocument.gates[0].environment.identity.PSObject.Properties.Remove("repository")
    Write-JsonFile -Path $path -Value $gateDocument
}

Assert-Rejected -Name "Gate with stale evidence" -ExpectedCode "GATE_EVIDENCE_STALE" -Mutate {
    param($root)
    $path = Join-Path $root "acceptance/gates/gate-0-enabler.yaml"
    $gateDocument = Get-Content -LiteralPath $path -Raw | ConvertFrom-Json
    $gateDocument.gates[0].evidence[0].valid_until = "2026-09-01T00:00:00Z"
    Write-JsonFile -Path $path -Value $gateDocument
}

Assert-Rejected -Name "NOT_EXERCISED Gate required as satisfied" -ExpectedCode "SPRINT_GATE_UNSATISFIED" -RequireSatisfied -Mutate {
    param($root)
}

Assert-Rejected -Name "PASSED Gate with unexercised evidence required as satisfied" -ExpectedCode "SPRINT_GATE_UNSATISFIED" -RequireSatisfied -Mutate {
    param($root)
    $path = Join-Path $root "acceptance/gates/gate-0-enabler.yaml"
    $gateDocument = Get-Content -LiteralPath $path -Raw | ConvertFrom-Json
    $gateDocument.gates[0].status = "PASSED"
    Write-JsonFile -Path $path -Value $gateDocument
}

Assert-Rejected -Name "Gate with a non-empty but wrong repository identity" -ExpectedCode "GATE_ENVIRONMENT_PROJECT_MISMATCH" -Mutate {
    param($root)
    $path = Join-Path $root "acceptance/gates/gate-0-enabler.yaml"
    $gateDocument = Get-Content -LiteralPath $path -Raw | ConvertFrom-Json
    $gateDocument.gates[0].environment.identity.repository = "UNRELATED-REPOSITORY"
    Write-JsonFile -Path $path -Value $gateDocument
}

Assert-Rejected -Name "Gate expiring at validation time" -ExpectedCode "GATE_VALIDITY_EXPIRED" -Mutate {
    param($root)
    $path = Join-Path $root "acceptance/gates/gate-0-enabler.yaml"
    $gateDocument = Get-Content -LiteralPath $path -Raw | ConvertFrom-Json
    $gateDocument.gates[0].valid_until = "2026-09-02T12:00:00Z"
    Write-JsonFile -Path $path -Value $gateDocument
}

Assert-Rejected -Name "Gate evidence expiring at validation time" -ExpectedCode "GATE_EVIDENCE_STALE" -Mutate {
    param($root)
    $path = Join-Path $root "acceptance/gates/gate-0-enabler.yaml"
    $gateDocument = Get-Content -LiteralPath $path -Raw | ConvertFrom-Json
    $gateDocument.gates[0].evidence[0].valid_until = "2026-09-02T12:00:00Z"
    Write-JsonFile -Path $path -Value $gateDocument
}

Assert-Rejected -Name "Sprint 0.1 without a registered Enabler Gate" -ExpectedCode "SPRINT_GATE_NOT_REGISTERED" -Mutate {
    param($root)
    $path = Join-Path $root "acceptance/gates/gate-0-enabler.yaml"
    $gateDocument = Get-Content -LiteralPath $path -Raw | ConvertFrom-Json
    $gateDocument.gates = @()
    Write-JsonFile -Path $path -Value $gateDocument
}

Write-Host "SPRINT_GATE_TESTS_PASS assertions=$script:assertions"
