[CmdletBinding()]
param()

$ErrorActionPreference = "Stop"
$modulePath = Join-Path $PSScriptRoot "../lib/BoundedProcess.psm1"
Import-Module $modulePath -Force

Describe "Invoke-BoundedProcess" {
    It "returns exit code and captured stdout/stderr" {
        $result = Invoke-BoundedProcess -FilePath "pwsh" -ArgumentList @(
            "-NoProfile", "-Command", "[Console]::WriteLine('stdout'); [Console]::Error.WriteLine('stderr')"
        ) -TimeoutSeconds 10

        $result.ExitCode | Should Be 0
        $result.StdOut.Trim() | Should Be "stdout"
        $result.StdErr.Trim() | Should Be "stderr"
        $result.TimedOut | Should Be $false
    }

    It "consumes large output while retaining only the configured bound" {
        $result = Invoke-BoundedProcess -FilePath "pwsh" -ArgumentList @(
            "-NoProfile", "-Command", "[Console]::Write('x' * 5000)"
        ) -TimeoutSeconds 10 -MaxOutputChars 1024

        $result.ExitCode | Should Be 0
        $result.StdOut | Should Match "output truncated"
        $result.StdOut.Length | Should BeLessThan 1060
    }

    It "fails closed and terminates a process that exceeds the deadline" {
        { Invoke-BoundedProcess -FilePath "pwsh" -ArgumentList @(
                "-NoProfile", "-Command", "Start-Sleep -Seconds 30"
            ) -TimeoutSeconds 1 } | Should Throw "timed out"
    }

    if ($IsWindows) {
        It "terminates descendants when the timed-out process owns a child" {
            $pidFile = Join-Path $TestDrive "bounded-process-child.pid"
            $childCommand = "Start-Sleep -Seconds 30"
            $childEncoded = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($childCommand))
            $command = "`$child = Start-Process -FilePath 'pwsh' -ArgumentList @('-NoProfile','-EncodedCommand','$childEncoded') -PassThru; Set-Content -LiteralPath '$pidFile' -Value `$child.Id; Start-Sleep -Seconds 30"

            { Invoke-BoundedProcess -FilePath "pwsh" -ArgumentList @(
                "-NoProfile", "-Command", $command
                ) -TimeoutSeconds 3 } | Should Throw "timed out"

            (Test-Path -LiteralPath $pidFile) | Should Be $true
            $childPid = [int](Get-Content -LiteralPath $pidFile -Raw).Trim()
            Start-Sleep -Milliseconds 250
            @(Get-CimInstance Win32_Process -Filter "ProcessId=$childPid" -ErrorAction SilentlyContinue).Count | Should Be 0
        }
    }

    It "rejects a non-positive timeout before starting a process" {
        { Invoke-BoundedProcess -FilePath "pwsh" -ArgumentList @(
                "-NoProfile", "-Command", "exit 0"
        ) -TimeoutSeconds 0 } | Should Throw "TimeoutSeconds"
    }

    It "fails when cleanup fails without a prior failure" {
        { Invoke-BoundedCleanup -CleanupCommand { throw "cleanup failed" } } | Should Throw "CLEANUP_INCOMPLETE"
    }

    It "preserves the primary failure while reporting cleanup failure" {
        { Invoke-BoundedCleanup -PrimaryFailure -CleanupCommand { throw "cleanup failed" } } | Should Not Throw
    }
}
