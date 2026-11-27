$ErrorActionPreference='Stop'
$d='D:\Hermes\Workspace\10_Projects\MetaPlatform-Ontology\verification\2026-11-26-round1\v3-dsh-platform'
$token=(Get-Content "$d\cookies.txt" | Where-Object {$_ -match "metaontoos_session`t"} | Select-Object -First 1).Split("`t")[-1]
$cookie="metaontoos_session=$token"
$base='http://127.0.0.1:3103/metaontoos-platform'
$tmp="$d\curl-tmp"; New-Item -ItemType Directory -Force -Path $tmp | Out-Null
$rows=@()

function Call($name,$method,$url,$useCookie=$false,$headers=@(),$body=$null){
  $hf="$tmp\h.txt"; $bf="$tmp\b.txt"
  $args=@('-s','-D',$hf,'-o',$bf,'-w','%{http_code}','-X',$method,'--max-redirs','0','--max-time','25')
  foreach($h in $headers){$args+=@('-H',$h)}
  if($useCookie){$args+=@('-H',"Cookie: $cookie")}
  if($null -ne $body){$args+=@('-H','Content-Type: application/json','--data-binary',$body)}
  $args+=$url
  $status=(& curl.exe @args) -join ''
  $text=''; if(Test-Path $bf){$text=(Get-Content $bf -Raw); if($null -eq $text){$text=''}}
  $hdr=''; if(Test-Path $hf){$hdr=(Get-Content $hf -Raw)}
  $ct=[regex]::Match($hdr,'(?im)^Content-Type:\s*(.+)$').Groups[1].Value.Trim()
  $acao=[regex]::Match($hdr,'(?im)^Access-Control-Allow-Origin:\s*(.+)$').Groups[1].Value.Trim()
  $waf=[regex]::Match($hdr,'(?im)^WWW-Authenticate:\s*(.+)$').Groups[1].Value.Trim()
  $xcto=[regex]::Match($hdr,'(?im)^X-Content-Type-Options:\s*(.+)$').Groups[1].Value.Trim()
  $loc=[regex]::Match($hdr,'(?im)^Location:\s*(.+)$').Groups[1].Value.Trim()
  if($text.Length -gt 240){$text=$text.Substring(0,240)}
  $text=($text -replace "`r?`n",' ')
  $script:rows += [pscustomobject]@{name=$name;method=$method;url=$url;cookie=$useCookie;status=$status;contentType=$ct;acao=$acao;wwwAuthenticate=$waf;xcto=$xcto;location=$loc;body=$text}
}

# A. anonymous 3103 proxy prefixes (no session)
Call 'anon data-api connectors' 'GET' "$base/data-api/integration/connectors"
Call 'anon data-api unknown path' 'GET' "$base/data-api/__internal/secret"
Call 'anon data-api traversal' 'GET' "$base/data-api/../auth/dev-login"
Call 'anon knowledge documents' 'GET' "$base/knowledge-api/documents?page=1&pageSize=1"
Call 'anon semantic status' 'GET' "$base/semantic-data-api/status"
Call 'anon ai resources' 'GET' "$base/ai-api/resources"
Call 'anon ontology drafts' 'GET' "$base/ontology-api/drafts"
Call 'anon shared state' 'GET' "$base/shared-api/state"
Call 'anon application capability' 'POST' "$base/application-api/capability" $false @() '{}'
Call 'anon kernel models' 'GET' "$base/ontology-kernel-api/models"
Call 'anon personal-ai config' 'GET' "$base/personal-ai-api/config"
Call 'forged cookie data-api' 'GET' "$base/data-api/integration/connectors" $false @('Cookie: metaontoos_session=<redacted>')
Call 'identity header spoof data-api' 'GET' "$base/data-api/integration/connectors" $false @('X-Operator-Id: admin','X-Account-Id: admin','X-Role: admin')
Call 'evil origin no cookie data-api' 'GET' "$base/data-api/integration/connectors" $false @('Origin: https://evil.example')
Call 'preflight evil origin data-api' 'OPTIONS' "$base/data-api/integration/connectors" $false @('Origin: https://evil.example','Access-Control-Request-Method: GET')
Call 'bad json no cookie ontology query' 'POST' "$base/ontology-api/objects/query" $false @() 'not-json'

# C. authenticated through 3103 proxies (admin fixture)
Call 'auth data-api connectors' 'GET' "$base/data-api/integration/connectors" $true
Call 'auth knowledge documents' 'GET' "$base/knowledge-api/documents?page=1&pageSize=1" $true
Call 'auth semantic status' 'GET' "$base/semantic-data-api/status" $true
Call 'auth ai resources' 'GET' "$base/ai-api/resources" $true
Call 'auth ontology drafts' 'GET' "$base/ontology-api/drafts" $true
Call 'auth shared state' 'GET' "$base/shared-api/state" $true
Call 'auth kernel models' 'GET' "$base/ontology-kernel-api/models" $true
Call 'auth application capability' 'POST' "$base/application-api/capability" $true @() '{}'
Call 'auth evil origin data-api' 'GET' "$base/data-api/integration/connectors" $true @('Origin: https://evil.example')
Call 'auth unknown path data-api' 'GET' "$base/data-api/__internal/secret" $true

# D. direct backend 3104 anonymous and with browser cookie
$api='http://127.0.0.1:3104'
Call 'anon api health' 'GET' "$api/health"
Call 'anon api data connectors' 'GET' "$api/api/data/integration/connectors"
Call 'anon api ontology drafts' 'GET' "$api/api/ontology/drafts"
Call 'anon api knowledge documents' 'GET' "$api/api/knowledge/documents?page=1&pageSize=1"
Call 'anon api ai resources' 'GET' "$api/api/ai/resources"
Call 'anon api shared state' 'GET' "$api/api/shared/state"
Call 'anon api unknown route' 'GET' "$api/api/__nope"
Call 'cookie on api data connectors' 'GET' "$api/api/data/integration/connectors" $true
Call 'spoof host header api data' 'GET' "$api/api/data/integration/connectors" $false @('X-Operator-Id: admin','X-Forwarded-User: admin')

$rows | ConvertTo-Json -Depth 4 | Set-Content "$d\auth-matrix.json" -Encoding utf8
($rows | ForEach-Object { "{0,-38} {1,-4} {2} ct={3} acao={4} www-auth={5} xcto={6}" -f $_.name,$_.status,$_.method,$_.contentType,$_.acao,$_.wwwAuthenticate,$_.xcto }) -join "`n" | Set-Content "$d\auth-matrix.txt" -Encoding utf8
$rows | ForEach-Object { "{0,-38} -> {1} len={2}  {3}" -f $_.name,$_.status,$_.body.Length,$_.body } | Set-Content "$d\auth-bodies.txt" -Encoding utf8
Write-Output 'DONE'
