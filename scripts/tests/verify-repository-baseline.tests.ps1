[CmdletBinding()]
param()

$ErrorActionPreference = "Stop"
$projectRoot = (Resolve-Path (Join-Path $PSScriptRoot "../..")).Path
$baselineScript = Join-Path $projectRoot "scripts/verify-repository-baseline.ps1"

function Invoke-ScriptProcess {
    param([Parameter(Mandatory)] [string] $ScriptPath)

    $stdout = [System.IO.Path]::GetTempFileName()
    $stderr = [System.IO.Path]::GetTempFileName()
    try {
        $process = Start-Process -FilePath "pwsh" -ArgumentList @("-NoProfile", "-File", $ScriptPath) -Wait -PassThru -NoNewWindow -RedirectStandardOutput $stdout -RedirectStandardError $stderr
        return [pscustomobject]@{
            ExitCode = $process.ExitCode
            Output = ((Get-Content -LiteralPath $stdout -Raw) + (Get-Content -LiteralPath $stderr -Raw))
        }
    }
    finally {
        Remove-Item -LiteralPath $stdout, $stderr -Force
    }
}

$current = Invoke-ScriptProcess -ScriptPath $baselineScript
if ($current.ExitCode -ne 0) {
    throw "ASSERTION_FAILED: CRLF-compatible repository baseline should pass. output=$($current.Output)"
}

$fixtureRoot = Join-Path ([System.IO.Path]::GetTempPath()) ("metaplatform-baseline-" + [guid]::NewGuid().ToString("N"))
try {
    New-Item -ItemType Directory -Path $fixtureRoot -Force | Out-Null
    foreach ($name in @(".gitattributes", ".gitignore", "AGENTS.md", "agent.md", "CLAUDE.md", "README.md")) {
        Copy-Item -LiteralPath (Join-Path $projectRoot $name) -Destination (Join-Path $fixtureRoot $name)
    }
    Copy-Item -LiteralPath (Join-Path $projectRoot "docs") -Destination (Join-Path $fixtureRoot "docs") -Recurse
    Copy-Item -LiteralPath (Join-Path $projectRoot "scripts") -Destination (Join-Path $fixtureRoot "scripts") -Recurse
    # docs/README.md retains links to the two historical control-plane reports;
    # include those evidence targets so the fixture exercises link validation
    # instead of failing because the fixture omitted referenced documents.
    $fixtureSddRoot = Join-Path $fixtureRoot ".superpowers/sdd/2026-09-01-metaplatform-control-plane-v1"
    New-Item -ItemType Directory -Path $fixtureSddRoot -Force | Out-Null
    foreach ($reportName in @(
        "task-3b3b-0003b-live-red-report.md",
        "task-3b3b-0003b-owner-vertical-slice-report.md"
    )) {
        Copy-Item -LiteralPath (Join-Path $projectRoot ".superpowers/sdd/2026-09-01-metaplatform-control-plane-v1/$reportName") -Destination (Join-Path $fixtureSddRoot $reportName)
    }
    # The fixture represents the pre-implementation greenfield baseline. Keep
    # only the declaration-only deployment contract; active Helm/Compose
    # implementation files belong to the release-board phase and are tested by
    # the sprint gates instead.
    $fixtureInfraCompose = Join-Path $fixtureRoot "infra/compose"
    New-Item -ItemType Directory -Path $fixtureInfraCompose -Force | Out-Null
    Copy-Item -LiteralPath (Join-Path $projectRoot "infra/compose/unified-deploy.contract.yaml") -Destination (Join-Path $fixtureInfraCompose "unified-deploy.contract.yaml")

    & git -C $fixtureRoot init --quiet
    & git -C $fixtureRoot config user.name "Baseline Test"
    & git -C $fixtureRoot config user.email "baseline@example.invalid"
    & git -C $fixtureRoot config core.autocrlf false
    & git -C $fixtureRoot add --all 2>$null
    & git -C $fixtureRoot commit --quiet -m "fixture"

    $fixtureScript = Join-Path $fixtureRoot "scripts/verify-repository-baseline.ps1"
    $indexedBefore = Invoke-ScriptProcess -ScriptPath $fixtureScript
    if ($indexedBefore.ExitCode -ne 0) {
        throw "ASSERTION_FAILED: indexed fixture baseline should pass. output=$($indexedBefore.Output)"
    }
    $runtimePath = Join-Path $fixtureRoot "infra/compose/docker-compose.yaml"
    "services: {}" | Set-Content -LiteralPath $runtimePath -Encoding utf8 -NoNewline
    $runtimePresent = Invoke-ScriptProcess -ScriptPath $fixtureScript
    if ($runtimePresent.ExitCode -ne 1 -or $runtimePresent.Output -notmatch "SOURCE_RUNTIME_DIRECTORY_PRESENT: infra/compose/docker-compose.yaml") {
        throw "ASSERTION_FAILED: allowing the declaration-only contract must not admit runtime Compose files. output=$($runtimePresent.Output)"
    }
    Remove-Item -LiteralPath $runtimePath -Force
    $digestBefore = (Get-Content -LiteralPath (Join-Path $fixtureRoot "acceptance/repository-baseline.json") -Raw | ConvertFrom-Json).baselineDigest
    Add-Content -LiteralPath (Join-Path $fixtureRoot "README.md") -Value "unstaged working-tree change"
    $indexedAfter = Invoke-ScriptProcess -ScriptPath $fixtureScript
    $digestAfter = (Get-Content -LiteralPath (Join-Path $fixtureRoot "acceptance/repository-baseline.json") -Raw | ConvertFrom-Json).baselineDigest
    if ($indexedAfter.ExitCode -ne 0 -or $digestAfter -ne $digestBefore) {
        throw "ASSERTION_FAILED: baseline digest must consume Git index, not unstaged content. before=$digestBefore after=$digestAfter output=$($indexedAfter.Output)"
    }
    Copy-Item -LiteralPath (Join-Path $projectRoot "README.md") -Destination (Join-Path $fixtureRoot "README.md") -Force

    Remove-Item -LiteralPath (Join-Path $fixtureRoot "AGENTS.md") -Force

    $missing = Invoke-ScriptProcess -ScriptPath $fixtureScript
    $receiptPath = Join-Path $fixtureRoot "acceptance/repository-baseline.json"
    if ($missing.ExitCode -ne 1 -or -not (Test-Path -LiteralPath $receiptPath -PathType Leaf)) {
        throw "ASSERTION_FAILED: missing required file must return stable FAILED receipt. exit=$($missing.ExitCode) output=$($missing.Output)"
    }
    $receipt = Get-Content -LiteralPath $receiptPath -Raw | ConvertFrom-Json
    if ($receipt.status -ne "FAILED" -or @($receipt.failures) -notcontains "REQUIRED_FILE_MISSING: AGENTS.md") {
        throw "ASSERTION_FAILED: receipt must contain REQUIRED_FILE_MISSING. receipt=$($receipt | ConvertTo-Json -Compress -Depth 6)"
    }
}
finally {
    if (Test-Path -LiteralPath $fixtureRoot) {
        Remove-Item -LiteralPath $fixtureRoot -Recurse -Force
    }
}

Write-Host "REPOSITORY_BASELINE_TESTS_PASS assertions=4"
