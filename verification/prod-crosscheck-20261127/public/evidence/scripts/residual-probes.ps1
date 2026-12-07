param(
  [string]$Base = "https://192.144.136.178",
  [string]$OutDir
)
$ErrorActionPreference = "Stop"
if (-not (Test-Path $OutDir)) { New-Item -ItemType Directory -Path $OutDir | Out-Null }
$names = @("Content-Type","Content-Length","Content-Encoding","Cache-Control","Vary","Allow","Accept-Ranges","ETag","Content-Range","Location","Strict-Transport-Security","X-Content-Type-Options","Content-Security-Policy","X-Frame-Options","Referrer-Policy","Permissions-Policy","Alt-Svc")

$cases = @(
  @{ id="opt_login"; method="OPTIONS"; url="/metaontoos-platform/auth/login" },
  @{ id="opt_logout"; method="OPTIONS"; url="/metaontoos-platform/auth/logout" },
  @{ id="head_login"; method="HEAD"; url="/metaontoos-platform/auth/login" },
  @{ id="trace_login"; method="TRACE"; url="/metaontoos-platform/auth/login" },
  @{ id="get_login_json_accept"; method="GET"; url="/metaontoos-platform/auth/login" },
  @{ id="acme_challenge"; method="GET"; url="/.well-known/acme-challenge/test-token-abc" },
  @{ id="acme_dir"; method="GET"; url="/.well-known/acme-challenge/" },
  @{ id="security_txt"; method="GET"; url="/.well-known/security.txt" },
  @{ id="brand_dir"; method="GET"; url="/website/brand/" },
  @{ id="brand_dir_slash"; method="GET"; url="/website/brand" },
  @{ id="website_index_html"; method="GET"; url="/website/index.html" },
  @{ id="index_html"; method="GET"; url="/index.html" },
  @{ id="double_slash_passwd"; method="GET"; url="//etc/passwd" },
  @{ id="website_double_slash"; method="GET"; url="/website//assets/index-ZJT_bcIJ.js" },
  @{ id="api_prefix"; method="GET"; url="/api" },
  @{ id="api_v1"; method="GET"; url="/api/v1/health" },
  @{ id="platform_data"; method="GET"; url="/metaontoos-platform/data/objects" },
  @{ id="platform_knowledge"; method="GET"; url="/metaontoos-platform/knowledge/search" },
  @{ id="platform_semantic"; method="GET"; url="/metaontoos-platform/semantic/objects" },
  @{ id="platform_health"; method="GET"; url="/metaontoos-platform/health" },
  @{ id="platform_metrics"; method="GET"; url="/metaontoos-platform/metrics" },
  @{ id="platform_version"; method="GET"; url="/metaontoos-platform/version" },
  @{ id="release_gzip"; method="GET"; url="/_metaontoos/release.json"; args=@("-H","Accept-Encoding: gzip") },
  @{ id="js_gzip"; method="GET"; url="/website/assets/index-ZJT_bcIJ.js"; args=@("-H","Accept-Encoding: gzip, br") },
  @{ id="js_br"; method="GET"; url="/website/assets/index-ZJT_bcIJ.js"; args=@("-H","Accept-Encoding: br") },
  @{ id="release_range"; method="GET"; url="/_metaontoos/release.json"; args=@("-H","Range: bytes=0-9") },
  @{ id="js_ims"; method="GET"; url="/website/assets/index-ZJT_bcIJ.js"; args=@("-H","If-Modified-Since: Fri, 27 Nov 2026 09:34:57 GMT") },
  @{ id="js_inm"; method="GET"; url="/website/assets/index-ZJT_bcIJ.js"; args=@("-H","If-None-Match: ""abc""") },
  @{ id="xfh_release"; method="GET"; url="/_metaontoos/release.json"; args=@("-H","X-Forwarded-Host: evil.example") },
  @{ id="xfp_release"; method="GET"; url="/_metaontoos/release.json"; args=@("-H","X-Forwarded-Proto: http") },
  @{ id="query_root"; method="GET"; url="/?utm_source=probe" },
  @{ id="query_workbench"; method="GET"; url="/workbench?utm_source=probe" },
  @{ id="workbench_trailing"; method="GET"; url="/workbench/" },
  @{ id="auth_session_trailing"; method="GET"; url="/metaontoos-platform/auth/session/" },
  @{ id="auth_session_query"; method="GET"; url="/metaontoos-platform/auth/session?x=1" },
  @{ id="logout_get"; method="GET"; url="/metaontoos-platform/auth/logout" },
  @{ id="favicon_svg"; method="GET"; url="/favicon.svg" },
  @{ id="robots_website"; method="GET"; url="/website/robots.txt" },
  @{ id="sitemap_website"; method="GET"; url="/website/sitemap.xml" },
  @{ id="website_env_map"; method="GET"; url="/website/assets/index-ZJT_bcIJ.js.map" },
  @{ id="sourcemap_css"; method="GET"; url="/website/assets/index-BxBpplBm.css.map" },
  @{ id="dot_json"; method="GET"; url="/website/brand/../.env" },
  @{ id="case_assets"; method="GET"; url="/WEBSITE/assets/index-ZJT_bcIJ.js" },
  @{ id="options_star"; method="OPTIONS"; url="*" }
)

$rows = foreach ($c in $cases) {
  $hdr = Join-Path $OutDir "$($c.id).hdr"
  $bd  = Join-Path $OutDir "$($c.id).body"
  $args = @("-sk", "-D", $hdr, "-o", $bd, "-X", $c.method, "--max-time", "15", "-w", "%{http_code}|%{size_download}|%{content_type}|%{redirect_url}")
  if ($c.args) { $args += $c.args }
  $args += "$Base$($c.url)"
  $out = & curl.exe @args 2>$null
  $parts = "$out".Split("|")
  $row = [ordered]@{ id = $c.id; method = $c.method; url = $c.url; status = $parts[0]; bytes = $parts[1]; ctype = $parts[2]; redirect = $parts[3] }
  $h = if (Test-Path $hdr) { [System.IO.File]::ReadAllText($hdr) } else { "" }
  foreach ($n in $names) {
    $m = [regex]::Match($h, "(?im)^$([regex]::Escape($n)):\s*(.+)$")
    $row[$n] = if ($m.Success) { $m.Groups[1].Value.Trim() } else { "" }
  }
  $body = if (Test-Path $bd) { Get-Content $bd -Raw -ErrorAction SilentlyContinue } else { "" }
  $row["body_head"] = if ($body) { $body.Substring(0, [Math]::Min(120, $body.Length)).Replace("`r"," ").Replace("`n"," ") } else { "" }
  [pscustomobject]$row
}
$rows | Export-Csv -NoTypeInformation -Encoding utf8 -Path (Join-Path $OutDir "residual-probes.csv")
$rows | Select-Object id,status,bytes,ctype,Allow,'Content-Encoding','Cache-Control','Accept-Ranges','Content-Security-Policy','Strict-Transport-Security',body_head | Format-Table -AutoSize | Out-String -Width 400
