Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

if (-not ("MetaPlatform.BoundedStreamReader" -as [type])) {
    Add-Type -TypeDefinition @"
using System;
using System.IO;
using System.Text;
using System.Threading.Tasks;

namespace MetaPlatform {
    public static class BoundedStreamReader {
        public static async Task<string> ReadAsync(StreamReader reader, int maxChars) {
            var buffer = new char[8192];
            var output = new StringBuilder(Math.Min(maxChars, buffer.Length));
            var truncated = false;
            int read;
            while ((read = await reader.ReadAsync(buffer, 0, buffer.Length).ConfigureAwait(false)) > 0) {
                var remaining = maxChars - output.Length;
                if (remaining > 0) {
                    var count = Math.Min(read, remaining);
                    output.Append(buffer, 0, count);
                    if (count < read) truncated = true;
                } else {
                    truncated = true;
                }
            }
            if (truncated) output.Append("\n<output truncated>");
            return output.ToString();
        }
    }
}
"@
}

function Invoke-Taskkill {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)][int]$ProcessId,
        [switch]$Tree,
        [Parameter(Mandatory)][ValidateRange(1, 5000)][int]$TimeoutMilliseconds
    )

    $killerInfo = [System.Diagnostics.ProcessStartInfo]::new()
    $killerInfo.FileName = "taskkill.exe"
    $killerInfo.UseShellExecute = $false
    $killerInfo.CreateNoWindow = $true
    $killerInfo.ArgumentList.Add("/PID")
    $killerInfo.ArgumentList.Add([string]$ProcessId)
    if ($Tree) { $killerInfo.ArgumentList.Add("/T") }
    $killerInfo.ArgumentList.Add("/F")
    $killer = [System.Diagnostics.Process]::new()
    $killer.StartInfo = $killerInfo
    try {
        if (-not $killer.Start()) { return $false }
        if (-not $killer.WaitForExit($TimeoutMilliseconds)) {
            if (-not $killer.HasExited) { $killer.Kill($true) }
            return $false
        }
        return $killer.ExitCode -eq 0
    }
    catch {
        return $false
    }
    finally {
        $killer.Dispose()
    }
}

function Invoke-BoundedProcess {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)]
        [string] $FilePath,
        [string[]] $ArgumentList = @(),
        [Parameter(Mandatory)]
        [ValidateRange(1, 86400)]
        [int] $TimeoutSeconds,
        [ValidateRange(1024, 16777216)]
        [int] $MaxOutputChars = 1048576,
        [string] $WorkingDirectory
    )

    $startInfo = [System.Diagnostics.ProcessStartInfo]::new()
    $startInfo.FileName = $FilePath
    $startInfo.UseShellExecute = $false
    $startInfo.CreateNoWindow = $true
    $startInfo.RedirectStandardOutput = $true
    $startInfo.RedirectStandardError = $true
    if (-not [string]::IsNullOrWhiteSpace($WorkingDirectory)) {
        $startInfo.WorkingDirectory = $WorkingDirectory
    }
    foreach ($argument in $ArgumentList) {
        $startInfo.ArgumentList.Add([string]$argument)
    }

    $process = [System.Diagnostics.Process]::new()
    $process.StartInfo = $startInfo
    try {
        if (-not $process.Start()) {
            throw "Unable to start process '$FilePath'"
        }

        $stdoutTask = [MetaPlatform.BoundedStreamReader]::ReadAsync($process.StandardOutput, $MaxOutputChars)
        $stderrTask = [MetaPlatform.BoundedStreamReader]::ReadAsync($process.StandardError, $MaxOutputChars)
        if (-not $process.WaitForExit($TimeoutSeconds * 1000)) {
            $killError = $null
            $terminationWaitMs = 5000
            $terminationDeadline = [DateTime]::UtcNow.AddMilliseconds($terminationWaitMs)
            if ($IsWindows) {
                $remainingMs = [Math]::Max(1, [int]($terminationDeadline.Subtract([DateTime]::UtcNow).TotalMilliseconds))
                if (-not (Invoke-Taskkill -ProcessId $process.Id -Tree -TimeoutMilliseconds $remainingMs)) {
                    $killError = "taskkill tree termination failed"
                }
            }
            else {
                try {
                    $process.Kill($true)
                }
                catch {
                    $killError = $_.Exception.Message
                }
            }
            $remainingMs = [Math]::Max(1, [int]($terminationDeadline.Subtract([DateTime]::UtcNow).TotalMilliseconds))
            if (-not $process.HasExited -and -not $process.WaitForExit($remainingMs)) {
                $suffix = if ([string]::IsNullOrWhiteSpace($killError)) { "" } else { ": termination error: $killError" }
                throw "Process '$FilePath' timed out after $TimeoutSeconds seconds and could not be terminated within ${terminationWaitMs}ms$suffix"
            }
            $stdout = if ($stdoutTask.Wait(1000)) { $stdoutTask.GetAwaiter().GetResult() } else { "<stdout unavailable after timeout>" }
            $stderr = if ($stderrTask.Wait(1000)) { $stderrTask.GetAwaiter().GetResult() } else { "<stderr unavailable after timeout>" }
            $stdoutDetail = if ($stdout.StartsWith("<stdout unavailable")) { "" } else { $stdout.Trim() }
            $stderrDetail = if ($stderr.StartsWith("<stderr unavailable")) { "" } else { $stderr.Trim() }
            $detail = if ([string]::IsNullOrWhiteSpace($stderrDetail)) { $stdoutDetail } elseif ([string]::IsNullOrWhiteSpace($stdoutDetail)) { $stderrDetail } else { "$stderrDetail`n$stdoutDetail" }
            if ($detail.Length -gt 500) { $detail = $detail.Substring(0, 500) }
            $suffix = if ([string]::IsNullOrWhiteSpace($detail)) { "" } else { ": $detail" }
            throw "Process '$FilePath' timed out after $TimeoutSeconds seconds$suffix"
        }

        $stdoutReady = $stdoutTask.Wait(1000)
        $stderrReady = $stderrTask.Wait(1000)
        return [pscustomobject]@{
            ExitCode = $process.ExitCode
            StdOut = if ($stdoutReady) { $stdoutTask.GetAwaiter().GetResult() } else { "<stdout unavailable after process exit>" }
            StdErr = if ($stderrReady) { $stderrTask.GetAwaiter().GetResult() } else { "<stderr unavailable after process exit>" }
            TimedOut = $false
        }
    }
    finally {
        $process.Dispose()
    }
}

function Invoke-BoundedCleanup {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)][scriptblock]$CleanupCommand,
        [switch]$PrimaryFailure
    )

    try {
        & $CleanupCommand
    }
    catch {
        $message = "CLEANUP_INCOMPLETE: $($_.Exception.Message)"
        Write-Host $message
        if (-not $PrimaryFailure) { throw $message }
    }
}

Export-ModuleMember -Function Invoke-BoundedProcess, Invoke-BoundedCleanup
