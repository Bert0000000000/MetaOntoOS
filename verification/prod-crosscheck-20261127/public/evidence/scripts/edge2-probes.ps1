param(
  [string]$Base = 'https://192.144.136.178',
  [string]$OutDir = (Join-Path $PSScriptRoot '..\edge2')
)
$ErrorActionPreference = 'Continue'
$OutDir = [System.IO.Path]::GetFullPath($OutDir)
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null

$cases = @(
  @{ id='gate_xff_workbench';        m='GET';    p='/workbench'; a=@('-H','X-Forwarded-For: 127.0.0.1') },
  @{ id='gate_forwarded_workbench';  m='GET';    p='/workbench'; a=@('-H','Forwarded: for=127.0.0.1') },
  @{ id='gate_xuser_workbench';      m='GET';    p='/workbench'; a=@('-H','X-User-Id: admin') },
  @{ id='gate_xworkspace_workbench'; m='GET';    p='/workbench'; a=@('-H','X-Workspace-Id: w1') },
  @{ id='gate_xff_static_js';        m='GET';    p='/website/assets/index-ZJT_bcIJ.js'; a=@('-H','X-Forwarded-For: 127.0.0.1') },
  @{ id='origin_same_workbench';     m='GET';    p='/workbench'; a=@('-H','Origin: https://192.144.136.178') },
  @{ id='origin_evil_workbench';     m='GET';    p='/workbench'; a=@('-H','Origin: https://evil.example') },
  @{ id='sfs_crosssite_workbench';   m='GET';    p='/workbench'; a=@('-H','Sec-Fetch-Site: cross-site') },
  @{ id='origin_evil_static_js';     m='GET';    p='/website/assets/index-ZJT_bcIJ.js'; a=@('-H','Origin: https://evil.example') },
  @{ id='config_public';             m='GET';    p='/metaontoos-platform/config'; a=@() },
  @{ id='host_8080_root';            m='GET';    p='/'; a=@('-H','Host: 192.144.136.178:8080') },
  @{ id='host_443_root';             m='GET';    p='/'; a=@('-H','Host: 192.144.136.178:443') },
  @{ id='host_localhost_root';       m='GET';    p='/'; a=@('-H','Host: localhost') },
  @{ id='put_static_js';             m='PUT';    p='/website/assets/index-ZJT_bcIJ.js'; a=@() },
  @{ id='delete_static_js';          m='DELETE'; p='/website/assets/index-ZJT_bcIJ.js'; a=@() },
  @{ id='patch_static_js';           m='PATCH';  p='/website/assets/index-ZJT_bcIJ.js'; a=@() },
  @{ id='post_static_js';            m='POST';   p='/website/assets/index-ZJT_bcIJ.js'; a=@() },
  @{ id='static_js_query';           m='GET';    p='/website/assets/index-ZJT_bcIJ.js?x=1'; a=@() },
  @{ id='brand_public';              m='GET';    p='/metaontoos-platform/brand'; a=@() },
  @{ id='ontology_api_objects';      m='GET';    p='/metaontoos-platform/ontology-api/objects'; a=@() },
  @{ id='data_api_prefix';           m='GET';    p='/metaontoos-platform/data-api/objects'; a=@() },
  @{ id='ai_settings_page';          m='GET';    p='/website/ai-settings'; a=@() },
  @{ id='ai_settings_page_slash';    m='GET';    p='/website/ai-settings/'; a=@() },
  @{ id='dsh_update_public';         m='GET';    p='/metaontoos-platform/dsh-update'; a=@() },
  @{ id='preflight_static_evil';     m='OPTIONS'; p='/website/assets/index-ZJT_bcIJ.js'; a=@('-H','Origin: https://evil.example','-H','Access-Control-Request-Method: GET') },
  @{ id='login_page';                m='GET';    p='/website/login'; a=@() },
  @{ id='login_page_header_case';    m='GET';    p='/Website/Login'; a=@() },
  @{ id='auth_config';               m='GET';    p='/metaontoos-platform/auth/config'; a=@() },
  @{ id='auth_accounts';             m='GET';    p='/metaontoos-platform/auth/accounts'; a=@() }
)

$rows = @()
foreach ($c in $cases) {
  $hdr = Join-Path $OutDir ($c.id + '.hdr')
  $bod = Join-Path $OutDir ($c.id + '.body')
  $args = @('-sk','--max-time','20','-X',$c.m,'-D',$hdr,'-o',$bod) + $c.a + @($Base + $c.p)
  & curl.exe @args | Out-Null
  $status = ''; $ct = ''; $loc = ''; $srv = ''
  if (Test-Path $hdr) {
    $lines = [System.IO.File]::ReadAllLines($hdr)
    if ($lines.Count -gt 0 -and $lines[0] -match '^HTTP/\S+\s+(\d{3})') { $status = $Matches[1] }
    foreach ($l in $lines) {
      if ($l -match '^Content-Type:\s*(.+)$') { $ct = $Matches[1].Trim() }
      if ($l -match '^Location:\s*(.+)$') { $loc = $Matches[1].Trim() }
      if ($l -match '^Server:\s*(.+)$') { $srv = $Matches[1].Trim() }
    }
  }
  $size = 0; if (Test-Path $bod) { $size = (Get-Item $bod).Length }
  $bodyPreview = ''
  if ($size -gt 0 -and $size -le 4096) {
    $bodyPreview = ([System.IO.File]::ReadAllText($bod)).Trim()
    if ($bodyPreview.Length -gt 300) { $bodyPreview = $bodyPreview.Substring(0, 300) + '...' }
  }
  $rows += [pscustomobject]@{
    id = $c.id; method = $c.m; path = $c.p; status = $status; bytes = $size
    content_type = $ct; location = $loc; server = $srv; extra_headers = ($c.a -join ' | ')
    body_preview = $bodyPreview
  }
}
$rows | Export-Csv -NoTypeInformation -Encoding UTF8 (Join-Path $OutDir 'edge2-probes.csv')
$rows | Format-Table id,status,bytes,content_type,location -AutoSize | Out-String -Width 220
