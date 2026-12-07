param(
  [string]$Base = "https://192.144.136.178",
  [string]$OutDir
)
$ErrorActionPreference = "Stop"
if (-not (Test-Path $OutDir)) { New-Item -ItemType Directory -Path $OutDir | Out-Null }

function Probe($id, $method, $url, $extra) {
  $hdr = Join-Path $OutDir "$id.hdr"
  $bd  = Join-Path $OutDir "$id.body"
  $a = @("-sk", "-D", $hdr, "-o", $bd, "-X", $method, "--max-time", "20", "-w", "%{http_code}|%{size_download}|%{time_total}")
  if ($extra) { $a += $extra }
  $a += "$Base$url"
  $out = & curl.exe @a 2>$null
  $p = "$out".Split("|")
  $h = if (Test-Path $hdr) { [System.IO.File]::ReadAllText($hdr) } else { "" }
  $body = if (Test-Path $bd) { [System.IO.File]::ReadAllText($bd) } else { "" }
  $short = if ($body.Length -gt 140) { $body.Substring(0,140) } else { $body }
  "### $id`n$method $url`nstatus=$($p[0]) bytes=$($p[1]) time=$($p[2])`n$($h.Trim())`n--body--`n$($short.Replace("`r"," ").Replace("`n"," "))`n"
}

$rows = @()
$rows += Probe "q_session_qonly" "GET" "/metaontoos-platform/auth/session?" $null
$rows += Probe "q_session_x" "GET" "/metaontoos-platform/auth/session?x" $null
$rows += Probe "q_session_xy" "GET" "/metaontoos-platform/auth/session?x=1&y=2" $null
$rows += Probe "q_login_x" "GET" "/metaontoos-platform/auth/login?x=1" $null
$rows += Probe "q_workbench" "GET" "/workbench?x=1" $null
$rows += Probe "q_api_unknown" "GET" "/api/nonexistent-xyz?x=1" $null

# conditional requests against the real validators
$jsHdr = Join-Path $OutDir "js_base.hdr"
& curl.exe -sk -D $jsHdr -o (Join-Path $OutDir "js_base.body") "$Base/website/assets/index-ZJT_bcIJ.js" | Out-Null
$hs = [System.IO.File]::ReadAllText($jsHdr)
$etag = ([regex]::Match($hs, "(?im)^ETag:\s*(.+)$")).Groups[1].Value.Trim()
$lm   = ([regex]::Match($hs, "(?im)^Last-Modified:\s*(.+)$")).Groups[1].Value.Trim()
$rows += Probe "cond_js_inm_real" "GET" "/website/assets/index-ZJT_bcIJ.js" @("-H", "If-None-Match: $etag")
$rows += Probe "cond_js_ims_real" "GET" "/website/assets/index-ZJT_bcIJ.js" @("-H", "If-Modified-Since: $lm")
$relHdr = Join-Path $OutDir "rel_base.hdr"
& curl.exe -sk -D $relHdr -o (Join-Path $OutDir "rel_base.body") "$Base/_metaontoos/release.json" | Out-Null
$rh = [System.IO.File]::ReadAllText($relHdr)
$retag = ([regex]::Match($rh, "(?im)^ETag:\s*(.+)$")).Groups[1].Value.Trim()
$rows += Probe "cond_release_inm_real" "GET" "/_metaontoos/release.json" @("-H", "If-None-Match: $retag")

# abuse-ish single requests (bounded, not DoS)
$rows += Probe "path_nullbyte" "GET" "/website/assets/index-ZJT_bcIJ.js%00.png" $null
$rows += Probe "path_bad_utf8_on_workbench" "GET" "/workbench/%C3%28" $null
$rows += Probe "hdr_xff_spoof" "GET" "/metaontoos-platform/auth/session" @("-H", "X-Forwarded-For: 127.0.0.1", "-H", "X-Real-IP: 127.0.0.1")
$rows += Probe "hdr_bearer_workbench" "GET" "/workbench" @("-H", "Authorization: Bearer invalid.token.value")
$rows += Probe "hdr_override_workbench" "GET" "/workbench" @("-H", "X-HTTP-Method-Override: POST")
$badJson = Join-Path $OutDir "bad-body.json"; [System.IO.File]::WriteAllText($badJson, '{bad')
$arrJson = Join-Path $OutDir "array-body.json"; [System.IO.File]::WriteAllText($arrJson, '[1,2]')
$bigJson = Join-Path $OutDir "big-body.json"; [System.IO.File]::WriteAllText($bigJson, '{"x":"' + ('a' * 1048576) + '"}')
$rows += Probe "logout_badjson" "POST" "/metaontoos-platform/auth/logout" @("-H", "Origin: https://192.144.136.178", "-H", "Content-Type: application/json", "--data-binary", "@$badJson")
$rows += Probe "logout_array_json" "POST" "/metaontoos-platform/auth/logout" @("-H", "Origin: https://192.144.136.178", "-H", "Content-Type: application/json", "--data-binary", "@$arrJson")
$rows += Probe "logout_textplain" "POST" "/metaontoos-platform/auth/logout" @("-H", "Origin: https://192.144.136.178", "-H", "Content-Type: text/plain", "--data-binary", "@$badJson")
$rows += Probe "logout_1mb" "POST" "/metaontoos-platform/auth/logout" @("-H", "Origin: https://192.144.136.178", "-H", "Content-Type: application/json", "--data-binary", "@$bigJson")

$rows -join "`n" | Set-Content -Encoding utf8 (Join-Path $OutDir "edge-probes.txt")
$rows -join "`n"
