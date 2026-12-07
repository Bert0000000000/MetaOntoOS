# Anonymous probe matrix for MetaOntoOS production (read-only).
# Usage: pwsh -File probe-matrix.ps1 -OutCsv <path>
param(
  [string]$Base = "https://192.144.136.178",
  [string]$OutCsv = ".\probe-matrix.csv"
)
$paths = @(
  "/",
  "/login",
  "/workbench",
  "/workbench/",
  "/WORKBENCH",
  "/WorkBench",
  "/website",
  "/website/",
  "/WEBSITE",
  "/_metaontoos/release.json",
  "/robots.txt",
  "/sitemap.xml",
  "/favicon.ico",
  "/this-path-should-not-exist-abc123",
  "/api/nonexistent-xyz",
  "/metaontoos-platform/",
  "/metaontoos-platform/nope",
  "/metaontoos-platform/auth/",
  "/metaontoos-platform/auth/nope",
  "/metaontoos-platform/auth/session",
  "/metaontoos-platform/auth/login",
  "/..%2f..%2fetc/passwd",
  "/%2e%2e%2f%2e%2e%2fetc%2fpasswd",
  "/..%252f..%252fetc%252fpasswd",
  "/website/..%2f..%2f..%2fetc%2fpasswd",
  "/website/%2e%2e/%2e%2e/etc/passwd",
  "/website/..%5c..%5c..%5cwindows%5cwin.ini",
  "/.git/config",
  "/.git/HEAD",
  "/.env",
  "/website/.env",
  "/backend/.env",
  "/.env.production",
  "/Dockerfile",
  "/docker-compose.yml",
  "/compose.yaml",
  "/package.json",
  "/package-lock.json",
  "/nginx.conf",
  "/server-status",
  "/nginx_status",
  "/actuator/health",
  "/metrics",
  "/swagger",
  "/api-docs",
  "/graphql",
  "/website/assets/index-ZJT_bcIJ.js.map",
  "/website/assets/index-BxBpplBm.css.map",
  "/website/assets/",
  "/_metaontoos/",
  "/_metaontoos/release.json.bak",
  "/backup.zip",
  "/app.tar.gz"
)
$rows = foreach ($p in $paths) {
  $tmp = [System.IO.Path]::GetTempFileName()
  $hdr = [System.IO.Path]::GetTempFileName()
  $code = curl.exe -sk -D $hdr -o $tmp -w "%{http_code}" --max-time 15 "$Base$p"
  $h = Get-Content $hdr -Raw
  $ct = ([regex]::Match($h, "(?im)^Content-Type:\s*(.+)$")).Groups[1].Value.Trim()
  $loc = ([regex]::Match($h, "(?im)^Location:\s*(.+)$")).Groups[1].Value.Trim()
  $len = ([regex]::Match($h, "(?im)^Content-Length:\s*(.+)$")).Groups[1].Value.Trim()
  $body = ""
  if (Test-Path $tmp) {
    $bytes = [System.IO.File]::ReadAllBytes($tmp)
    if ($bytes.Length -gt 0) {
      $take = [Math]::Min(160, $bytes.Length)
      $body = [System.Text.Encoding]::UTF8.GetString($bytes, 0, $take) -replace "[\r\n]+", " "
    }
  }
  [pscustomobject]@{ path = $p; status = $code; content_type = $ct; location = $loc; content_length = $len; body_prefix = $body }
  Remove-Item $tmp, $hdr -ErrorAction SilentlyContinue
}
$rows | Export-Csv -NoTypeInformation -Encoding utf8 -Path $OutCsv
$rows | Format-Table -AutoSize -Wrap
