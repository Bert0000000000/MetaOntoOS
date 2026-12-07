# Login boundary probes: EXACTLY 5 POSTs to /metaontoos-platform/auth/login.
# Budget fixed by the task assignment (<=5 total). Do not re-run this script.
param(
  [string]$Base = "https://192.144.136.178",
  [string]$OutDir = "."
)
$Origin = "https://192.144.136.178"
$Evil = "https://evil.example"
$Body = '{"email":"audit-invalid@example.invalid","password":"NotARealPassword-2026!"}'
$endpoint = "$Base/metaontoos-platform/auth/login"

$cases = @(
  @{ id = "r1_baseline_sameorigin"; origin = $Origin; ct = "application/json"; body = $Body; note = "invalid creds, trusted Origin, JSON" },
  @{ id = "r2_repeat_sameorigin";  origin = $Origin; ct = "application/json"; body = $Body; note = "repeat #2 for limiter observation" },
  @{ id = "r3_repeat_sameorigin";  origin = $Origin; ct = "application/json"; body = $Body; note = "repeat #3 for limiter observation" },
  @{ id = "r4_no_origin";          origin = $null;   ct = "application/json"; body = $Body; note = "missing Origin header" },
  @{ id = "r5_cross_origin";       origin = $Evil;   ct = "application/json"; body = $Body; note = "cross-origin Origin" }
)

$results = foreach ($c in $cases) {
  $hdr = Join-Path $OutDir "$($c.id).hdr"
  $bd  = Join-Path $OutDir "$($c.id).body"
  $curlArgs = @("-sk", "-D", $hdr, "-o", $bd, "-X", "POST",
            "-H", "Accept: application/json",
            "-H", "Content-Type: $($c.ct)",
            "--data-binary", $c.body,
            "--max-time", "20", "-w", "%{http_code}|%{time_total}|%{size_download}")
  if ($c.origin) { $curlArgs += @("-H", "Origin: $($c.origin)") }
  $meta = & curl.exe @curlArgs $endpoint
  $status = ($meta -split '\|')[0]
  $time = ($meta -split '\|')[1]
  $size = ($meta -split '\|')[2]
  $raw = if (Test-Path $bd) { [System.IO.File]::ReadAllText($bd) } else { "" }
  $hdrs = if (Test-Path $hdr) { Get-Content $hdr -Raw } else { "" }
  $setCookie = ([regex]::Match($hdrs, "(?im)^Set-Cookie:\s*(.+)$")).Groups[1].Value.Trim()
  $retryAfter = ([regex]::Match($hdrs, "(?im)^Retry-After:\s*(.+)$")).Groups[1].Value.Trim()
  $rateHdrs = (($hdrs -split "`r?`n") | Where-Object { $_ -match '(?i)^(RateLimit|X-RateLimit|Retry-After)' }) -join ' ; '
  Write-Output "[$($c.id)] $($c.note) -> status=$status time=$time size=$size setcookie=[$setCookie] retry=[$retryAfter] rate=[$rateHdrs] body=$raw"
  [pscustomobject]@{ id = $c.id; note = $c.note; status = $status; time_total = $time; size = $size; set_cookie = $setCookie; rate_headers = $rateHdrs; body = $raw }
  Start-Sleep -Milliseconds 300
}
$results | Export-Csv -NoTypeInformation -Encoding utf8 -Path (Join-Path $OutDir "login-probes.csv")
