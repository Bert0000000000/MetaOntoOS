# Collect a security-header matrix for representative response classes (read-only).
param([string]$Base = "https://192.144.136.178", [string]$OutDir = ".")
$classes = @(
  @{ id = "html_200_root";            method = "GET";  url = "/";                                                    args = @() },
  @{ id = "js_200_asset";             method = "GET";  url = "/website/assets/index-ZJT_bcIJ.js";                    args = @() },
  @{ id = "json_200_release";         method = "GET";  url = "/_metaontoos/release.json";                           args = @() },
  @{ id = "json_401_workbench";       method = "GET";  url = "/workbench";                                          args = @() },
  @{ id = "json_403_origin";          method = "GET";  url = "/metaontoos-platform/auth/session";                   args = @("-H", "Origin: https://evil.example") },
  @{ id = "json_404_auth";            method = "GET";  url = "/metaontoos-platform/auth/nope";                      args = @() },
  @{ id = "json_405_login_get";       method = "GET";  url = "/metaontoos-platform/auth/login";                     args = @() },
  @{ id = "html_400_nginx_traversal"; method = "GET";  url = "/..%2f..%2fetc/passwd";                               args = @() },
  @{ id = "json_400_app_target";      method = "GET";  url = "/website/..%5c..%5c..%5cwindows%5cwin.ini";           args = @() },
  @{ id = "html_308_http";            method = "GET";  url = "http://192.144.136.178/";                            args = @() },
  @{ id = "json_415_logout";          method = "POST"; url = "/metaontoos-platform/auth/logout";                    args = @("-H", "Origin: https://192.144.136.178") }
)
$names = @("Strict-Transport-Security","Content-Security-Policy","X-Frame-Options","X-Content-Type-Options","Referrer-Policy","Permissions-Policy","Cross-Origin-Opener-Policy","Cross-Origin-Resource-Policy","X-Powered-By","Server","Cache-Control","Vary","Allow")
$rows = foreach ($c in $classes) {
  $hdr = Join-Path $OutDir "$($c.id).hdr"
  $bd  = Join-Path $OutDir "$($c.id).body"
  $full = if ($c.url -match "^https?://") { $c.url } else { "$Base$($c.url)" }
  $curlArgs = @("-sk", "-D", $hdr, "-o", $bd, "-X", $c.method) + $c.args + @("--max-time", "15", "-w", "%{http_code}", $full)
  $code = & curl.exe @curlArgs
  if (-not (Test-Path $hdr)) { throw "no header file for $($c.id)" }
  $h = Get-Content $hdr -Raw
  $row = [ordered]@{ id = $c.id; status = $code }
  foreach ($n in $names) {
    $v = ([regex]::Match($h, "(?im)^$([regex]::Escape($n)):\s*(.+)$")).Groups[1].Value.Trim()
    $row[$n] = $v
  }
  [pscustomobject]$row
}
$rows | Export-Csv -NoTypeInformation -Encoding utf8 -Path (Join-Path $OutDir "header-matrix.csv")
$rows | Format-List
