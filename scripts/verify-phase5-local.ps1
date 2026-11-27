param(
  [string]$ApiBase = 'http://127.0.0.1:3104',
  [string]$ConfigPath = 'D:/Hermes/Runtime/MetaOntoOS/development/backend-config.json',
  [string]$Email = $env:METAONTOOS_LOCAL_EMAIL,
  [string]$Password = $env:METAONTOOS_LOCAL_PASSWORD,
  [string]$Cookie = $env:METAONTOOS_LOCAL_COOKIE
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

$script:checks = [System.Collections.Generic.List[object]]::new()
$script:failed = 0

function Check([string]$name, [bool]$ok, [string]$detail = '') {
  if ($ok) {
    Write-Host ("PASS  {0}{1}" -f $name, ($(if ($detail) { "  ($detail)" } else { '' }))) -ForegroundColor Green
  } else {
    $script:failed++
    Write-Host ("FAIL  {0}{1}" -f $name, ($(if ($detail) { "  ($detail)" } else { '' }))) -ForegroundColor Red
  }
  $script:checks.Add([pscustomobject]@{ Name = $name; Ok = $ok; Detail = $detail })
}

function Prop($object, [string]$name) {
  if ($null -eq $object) { return $null }
  $property = $object.PSObject.Properties[$name]
  if ($property) { return $property.Value }
  return $null
}

function Invoke-Api([string]$path, [string]$method = 'GET', $body = $null, $session = $null) {
  $headers = @{
    Accept        = 'application/json'
    Origin        = $webOrigin
    Authorization = "Bearer $apiToken"
  }
  if ($Cookie) { $headers['Cookie'] = "metaontoos_session=$Cookie" }
  $params = @{
    Uri              = "$ApiBase$path"
    Method           = $method
    Headers          = $headers
    TimeoutSec       = 30
    UseBasicParsing  = $true
  }
  if ($session) { $params['WebSession'] = $session }
  if ($null -ne $body) {
    $params['ContentType'] = 'application/json'
    $params['Body'] = ($body | ConvertTo-Json -Compress)
  }
  try {
    $response = Invoke-WebRequest @params
    $status = [int]$response.StatusCode
    $content = [string]$response.Content
  } catch {
    $webResponse = $null
    $responseProperty = $_.Exception.PSObject.Properties['Response']
    if ($responseProperty) { $webResponse = $responseProperty.Value }
    if (-not $webResponse) { throw }
    $status = [int]$webResponse.StatusCode
    $reader = New-Object System.IO.StreamReader($webResponse.GetResponseStream())
    try { $content = $reader.ReadToEnd() } finally { $reader.Dispose() }
  }
  $json = $null
  if ($content) {
    try { $json = $content | ConvertFrom-Json } catch { $json = $null }
  }
  [pscustomobject]@{
    Status = $status
    Json   = $json
    Text   = $content
  }
}

function Get-JsonOrFail([string]$path, [string]$label, $session) {
  $result = Invoke-Api $path 'GET' $null $session
  Check "$label 可读取" ($result.Status -eq 200) "HTTP $($result.Status)"
  return $result
}

function Test-WorkspaceMarkers($items, [string]$surface) {
  $markers = @($items | Where-Object { $_.workspaceActive -eq $true })
  $bad = @()
  foreach ($item in @($items)) {
    if ($item.PSObject.Properties.Name -contains 'activeInModel' -and $item.activeInModel -ne $item.active) {
      $bad += "$($item.modelId)@$($item.version): activeInModel != active"
    }
    if ($item.workspaceActive -eq $true) {
      if ($item.activeInModel -ne $true) { $bad += "$($item.modelId)@$($item.version): workspaceActive without activeInModel" }
      if ($item.active -ne $true) { $bad += "$($item.modelId)@$($item.version): workspaceActive without active" }
      if ($item.status -ne 'published') { $bad += "$($item.modelId)@$($item.version): workspaceActive not published" }
    }
  }
  Check "$surface marker 不变量" ($bad.Count -eq 0) ($(if ($bad.Count) { $bad -join '; ' } else { "items=$($items.Count), workspaceActive=$($markers.Count)" }))
  Check "$surface 最多一个 workspaceActive" ($markers.Count -le 1) "workspaceActive=$($markers.Count)"
  return @($markers)
}

function Read-Secret([string]$prompt) {
  $secure = Read-Host -AsSecureString $prompt
  $bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
  try { [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr) }
  finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr) }
}

# 1. Private config: local token and web origin are needed only for the fixed instance boundary.
if (-not (Test-Path -LiteralPath $ConfigPath)) {
  Write-Host "FAIL  找不到本地私有配置：$ConfigPath" -ForegroundColor Red
  exit 1
}
$config = Get-Content -LiteralPath $ConfigPath -Raw | ConvertFrom-Json
$apiToken = [string]$config.apiToken
$webOrigin = if ($config.webOrigin) { [string]$config.webOrigin } else { 'http://127.0.0.1:3103' }
Check '本地私有配置可读' ([bool]$apiToken) "webOrigin=$webOrigin"

# 2. Login. Preferred order: explicit cookie -> email/password -> interactive prompt.
$session = $null
if (-not $Cookie) {
  if (-not $Email) { $Email = Read-Host '本地登录邮箱' }
  if (-not $Password) { $Password = Read-Secret '本地登录密码' }
  $login = $null
  try {
    $login = Invoke-WebRequest -Uri "$ApiBase/api/auth/login" -Method Post -Headers @{
      Accept = 'application/json'; Origin = $webOrigin; Authorization = "Bearer $apiToken"
    } -ContentType 'application/json' -Body (@{ email = $Email; password = $Password } | ConvertTo-Json -Compress) `
      -SessionVariable session -TimeoutSec 30 -UseBasicParsing
  } catch {
    $responseProperty = $_.Exception.PSObject.Properties['Response']
    $login = if ($responseProperty) { $responseProperty.Value } else { $null }
    if ($login) {
      $reader = New-Object System.IO.StreamReader($login.GetResponseStream())
      try { Write-Host $reader.ReadToEnd() -ForegroundColor DarkGray } finally { $reader.Dispose() }
    }
  }
  $loginStatus = if ($login -and $login.StatusCode) { [int]$login.StatusCode } else { 0 }
  Check '本地账号登录' ($loginStatus -eq 200) "HTTP $loginStatus"
  if ($loginStatus -ne 200) { exit 1 }
} else {
  Check '使用提供的 session cookie' ($Cookie -match '^[A-Za-z0-9_-]+$') '只接受 metaontoos_session 的值，不记录值'
}

# 3. Health and auth session.
$health = Invoke-Api '/health'
Check 'API 健康检查' ($health.Status -eq 200 -and $health.Json.ready -eq $true) "HTTP $($health.Status)"
$sessionInfo = Invoke-Api '/api/auth/session' 'GET' $null $session
Check '已登录会话可读取' ($sessionInfo.Status -eq 200 -and [bool](Prop $sessionInfo.Json 'user')) "HTTP $($sessionInfo.Status)"
if ($sessionInfo.Status -ne 200) {
  Write-Host '会话无效，停止后续业务检查。' -ForegroundColor Yellow
  exit 1
}

# 4. Legacy current-model read must be retired; explicit archive read must be the only legacy read.
$legacy = Invoke-Api '/api/ontology/model'
$legacyCode = Prop $legacy.Json 'code'
Check '普通 /api/ontology/model 已退役' ($legacy.Status -eq 410 -and $legacyCode -eq 'LEGACY_MODEL_READ_RETIRED') "HTTP $($legacy.Status), code=$legacyCode"
$archive = Invoke-Api '/api/ontology/archive/model'
$archiveModel = Prop $archive.Json 'model'
$archiveSchema = Prop $archive.Json 'schemaVersion'
Check '归档模型只读端点' ($archive.Status -eq 200 -and $null -ne $archiveModel -and [int]$archiveSchema -eq 1) "HTTP $($archive.Status)"

# 5. Kernel model directory: collect all bounded pages, then validate workspace marker.
$allItems = @()
$page = 1
$totalPages = 1
do {
  $directory = Invoke-Api "/api/ontology/kernel/models?page=$page&pageSize=100"
  Check "内核目录第 $page 页可读取" ($directory.Status -eq 200 -and [bool]$directory.Json.items) "HTTP $($directory.Status)"
  if ($directory.Status -ne 200) { break }
  $allItems += @($directory.Json.items)
  $totalPages = [int]$directory.Json.pagination.totalPages
  $page++
} while ($page -le $totalPages -and $page -le 10)
Check '内核目录分页不超过测试上限' ($totalPages -le 10) "totalPages=$totalPages"
$workspaceMarkers = Test-WorkspaceMarkers $allItems '内核目录'
$workspaceMarker = if ($workspaceMarkers.Count -eq 1) { $workspaceMarkers[0] } else { $null }
$markerDetail = if ($workspaceMarker) { $workspaceMarker.modelId + '@' + $workspaceMarker.version } else { '未找到 workspaceActive' }
Check '内核目录存在工作区当前模型' ($null -ne $workspaceMarker) $markerDetail

# 6. Semantic catalog must expose the same workspace-active fact when the backend declares it.
$catalog = Get-JsonOrFail '/api/data/semantic/catalog' 'semantic catalog' $session
$catalogMarkers = @()
if ($catalog.Status -eq 200 -and $catalog.Json.PSObject.Properties.Name -contains 'models') {
  $catalogMarkers = Test-WorkspaceMarkers @($catalog.Json.models) 'semantic catalog'
  if ($catalogMarkers.Count -eq 1 -and $workspaceMarker) {
    $c = $catalogMarkers[0]
    $catalogMatches = ($c.model.modelId -eq $workspaceMarker.modelId) -and
      ($c.model.version -eq $workspaceMarker.version) -and
      ($c.model.digest -eq $workspaceMarker.digest)
    Check '目录与 semantic catalog 的当前模型一致' $catalogMatches "catalog=$($c.model.modelId)@$($c.model.version), directory=$($workspaceMarker.modelId)@$($workspaceMarker.version)"
  } else {
    Check '目录与 semantic catalog 的当前模型一致' ($false) "catalogMarkers=$($catalogMarkers.Count), directoryMarkers=$($workspaceMarkers.Count)"
  }
} else {
  Check 'semantic catalog 返回 models' ($false) "HTTP $($catalog.Status)"
}

# 7. Registration context must distinguish the PG workspace revision from the kernel model revision.
$context = Get-JsonOrFail '/api/ontology/modeling/registration-context' '登记上下文' $session
if ($context.Status -eq 200) {
  $names = @($context.Json.PSObject.Properties.Name)
  $hasWorkspaceRevision = $names -contains 'workspaceRevision'
  $hasModelRevision = $names -contains 'modelRevision'
  $hasModelDigest = $names -contains 'modelDigest'
  Check '登记上下文暴露 workspaceRevision 与 modelRevision' ($hasWorkspaceRevision -and $hasModelRevision) "fields=$($names -join ',')"
  Check '登记上下文 modelRevision 为整数' ($hasModelRevision -and [int]$context.Json.modelRevision -ge 0) "modelRevision=$($context.Json.modelRevision)"
  Check '登记上下文 workspaceRevision 为整数' ($hasWorkspaceRevision -and [int]$context.Json.workspaceRevision -ge 0) "workspaceRevision=$($context.Json.workspaceRevision)"
  Check '登记上下文 modelDigest 为 64位十六进制' ($hasModelDigest -and [string]$context.Json.modelDigest -match '^[a-f0-9]{64}$') "digest=$($context.Json.modelDigest)"
  if ($context.Json.source -eq 'active-published' -and $workspaceMarker) {
    $contextHeadMatches = ($context.Json.modelId -eq $workspaceMarker.modelId) -and
      ($context.Json.version -eq $workspaceMarker.version) -and
      ($context.Json.modelDigest -eq $workspaceMarker.digest)
    $contextDetail = 'context=' + $context.Json.modelId + '@' + $context.Json.version + ', directory=' + $workspaceMarker.modelId + '@' + $workspaceMarker.version
    Check 'context 的 active-published head 与目录当前模型一致' $contextHeadMatches $contextDetail
  } else {
    Write-Host ("INFO  registration-context source={0}; active-published 对比按实际状态跳过" -f $context.Json.source) -ForegroundColor DarkGray
  }
}

Write-Host ''
Write-Host ('=' * 64)
$resultText = 'RESULT: ' + $script:checks.Count + ' checks, ' + $script:failed + ' failed'
$resultColor = if ($script:failed) { 'Red' } else { 'Green' }
Write-Host $resultText -ForegroundColor $resultColor
Write-Host ('=' * 64)
if ($script:failed) { exit 1 }
exit 0
