param(
  [Parameter(Mandatory=$true)][string]$CasesFile,
  [Parameter(Mandatory=$true)][string]$OutFile
)
$ErrorActionPreference='Stop'
$root='D:\Hermes\Workspace\10_Projects\MetaPlatform-Ontology'
$ev="$root\verification\prod-crosscheck-20261127\round2\evidence-a"
$cfg=Get-Content 'D:/Hermes/Runtime/MetaOntoOS/development/backend-config.json' -Raw | ConvertFrom-Json
$TOK=$cfg.apiToken
$BASE='http://127.0.0.1:3104'
$COOKIES=@{
  valid='metaontoos_session=9p7WHAHNnPPXHGwR1GL9TB_JnTWDOqdaoaM36_qcf-U'
  legacy='metaontoos_session=r6VT604Vdr4P5J1V0tCWBgrBYhMErJXYp4OzwbTg68E'
  bad='metaontoos_session=invalid-invalid-invalid-invalid-invalid'
}
$cases=Get-Content $CasesFile -Raw -Encoding UTF8 | ConvertFrom-Json
$results=@()
foreach($c in $cases){
  $id=$c.id
  $bodyFile="$ev\$id.body.json"
  $headFile="$ev\$id.headers.txt"
  $url="$BASE$($c.path)"
  $a=@('-s','-k','--max-time','60','-o',$bodyFile,'-D',$headFile,'-w','%{http_code}|%{content_type}|%{size_download}|%{time_total}','-X',$c.method,$url,'-H','Accept: application/json')
  $who='valid'
  if($c.PSObject.Properties.Name -contains 'cookie'){$who=$c.cookie}
  if($who -ne 'none' -and $COOKIES.ContainsKey($who)){$a+=@('-H',"Cookie: $($COOKIES[$who])")}
  $tokenMode='valid'; if($c.PSObject.Properties.Name -contains 'token'){$tokenMode=$c.token}
  if($tokenMode -eq 'valid'){$a+=@('-H',"Authorization: Bearer $TOK")}
  elseif($tokenMode -eq 'bad'){$a+=@('-H','Authorization: Bearer deadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeef')}
  $originMode='valid'; if($c.PSObject.Properties.Name -contains 'origin'){$originMode=$c.origin}
  if($c.method -ne 'GET' -and $c.method -ne 'HEAD' -and $c.method -ne 'OPTIONS'){
    if($originMode -eq 'valid'){$a+=@('-H','Origin: http://127.0.0.1:3103')}
    elseif($originMode -eq 'bad'){$a+=@('-H','Origin: https://evil.example')}
  } elseif($originMode -eq 'bad'){
    $a+=@('-H','Origin: https://evil.example')
  }
  if($c.PSObject.Properties.Name -contains 'headers'){
    foreach($p in $c.headers.PSObject.Properties){$a+=@('-H',"$($p.Name): $($p.Value)")}
  }
  $hasBody=$false
  if($c.PSObject.Properties.Name -contains 'body' -and $null -ne $c.body){$hasBody=$true}
  if($hasBody){
    $json=if($c.body -is [string]){$c.body}else{$c.body | ConvertTo-Json -Depth 12 -Compress}
    $ct='json'; if($c.PSObject.Properties.Name -contains 'contentType'){$ct=$c.contentType}
    if($ct -eq 'json'){$a+=@('-H','Content-Type: application/json')}
    $a+=@('--data-binary',$json)
  }
  $raw=(& curl.exe @a | Out-String).Trim()
  $parts=$raw -split '\|'
  $http=[int]$parts[0]; $ctOut=if($parts.Count -gt 1){$parts[1]}else{''}; $bytes=if($parts.Count -gt 2){[int64]$parts[2]}else{0}; $secs=if($parts.Count -gt 3){[double]$parts[3]}else{0}
  $snippet=''
  if(Test-Path $bodyFile){
    $t=Get-Content $bodyFile -Raw -Encoding UTF8 -ErrorAction SilentlyContinue
    if($t){$snippet=$t.Substring(0,[Math]::Min(220,$t.Length)) -replace '\s+',' '}
  }
  $expect=@($c.expect)
  $verdict=if($expect -contains $http){'PASS'}elseif($expect -contains 0){'INFO'}else{'FAIL'}
  $record=[ordered]@{
    id=$id; area=$c.area; method=$c.method; path=$c.path; note=$c.note
    http=$http; contentType=$ctOut; bytes=$bytes; seconds=[Math]::Round($secs,3)
    verdict=$verdict; expect=($expect -join ','); snippet=$snippet
    evidence=@("$id.body.json","$id.headers.txt")
  }
  $results+=[pscustomobject]$record
  "{0,-34} {1,-6} {2,4} {3,-8} {4,6} {5,5:N2}s  {6}" -f $id,$c.method,$http,$verdict,$bytes,$secs,$snippet.Substring(0,[Math]::Min(110,$snippet.Length))
}
$results | ConvertTo-Json -Depth 6 | Set-Content -Path $OutFile -Encoding UTF8
"TOTAL=$($results.Count) PASS=$(($results|Where-Object verdict -eq 'PASS').Count) FAIL=$(($results|Where-Object verdict -eq 'FAIL').Count) INFO=$(($results|Where-Object verdict -eq 'INFO').Count)"
