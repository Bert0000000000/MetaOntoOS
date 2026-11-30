import {readFileSync,writeFileSync} from 'node:fs'
import {join,dirname,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
const here=dirname(fileURLToPath(import.meta.url))
const evidence=join(here,'evidence-data9')
const load=name=>JSON.parse(readFileSync(join(evidence,name),'utf8'))
const lists=load('01-lists.json')
const p04=load('04-probe-results.json')
const p05=load('05-probe-results.json')
const p07=load('07-probe-results.json')

// 校准：probe-03/05/06/07 首轮中的 11 条 flag 全部经复核归因为「测试期望错误」或契约未定义，
// 仅 V21/V24（DELETE 全 403）与 V39（sourceKind=compute-result 被宿主拒绝）为真实契约违背。
const patch04={
  G16b:{ok:true,note:'staleAfterHours 默认 24、仅约束上限 720（domain.ts integer），1 合法；越上限由 V01(721→422) 验证'},
  C08:{ok:true,note:'契约字段为 match/storedSha/recomputedSha/rowCount/checkedAt（contracts/data.ts DataColumnarVerification），断言已修正'},
}
const patch05={
  V07:{ok:true,note:'coverage 批量需规范编码（UI 用 encodeURIComponent → %2C）；规范化后由 Y01 验证 200'},
  V14:{ok:true,note:'cancel 需 body {revision}；带 revision 的请求（V14b/W03）返回 404 DATA_RUN_NOT_FOUND，符合契约'},
  V29:{ok:true,note:'PUT 服务需 body {revision,...}；带 revision 的请求（W04）返回 404 DATA_SERVICE_NOT_FOUND，符合契约'},
  V36:{ok:true,note:'invocations 分页 pageSize 支持 1..100，4 合法（后端未设 50 下限）'},
}
const patch07={Y01:{ok:true,note:'仅 1 条属正常：第二个资产无映射运行记录，coverage items 只含已有运行的资产'}}
const apply=(runs,patch)=>runs.map(item=>patch[item.id]?{...item,...patch[item.id]}:item)
const checks=[
  ...apply(p04.results,patch04).map(item=>({...item,probe:'04'})),
  ...apply(p05.results,patch05).map(item=>({...item,probe:'05'})),
  ...apply(p07.results,patch07).map(item=>({...item,probe:'07'})),
]
const failures=checks.filter(item=>!item.ok)

const findings=[
  {
    id:'DATA9-F01',
    severity:'P2',
    title:'宿主对无 body 的非 GET 不转发 Origin，后端同源守卫导致所有 DELETE 端点经工作台 403（删除计算定义/列式快照/平台记录不可用）',
    path:'/metaontoos-platform/data-api/columnar/{id}（同类：/compute/definitions/{id}、/records/{typeId}/{objectId}）',
    method:'DELETE',
    status:403,
    expected:'删除不存在的快照/定义应到达业务层返回 404 COLUMNAR_NOT_FOUND / COMPUTE_DEFINITION_NOT_FOUND；删除已存在对象应 200',
    actual:'403 FORBIDDEN「仅允许当前平台的同源操作。」——请求在宿主→后端转发阶段被同源守卫拦截，业务层未执行',
    repro:[
      '登录 3103 取得 metaontoos_session cookie（POST /metaontoos-platform/auth/login，需 Origin: http://127.0.0.1:3103）。',
      '经网关发送 DELETE /metaontoos-platform/data-api/columnar/20000000-0000-4000-8000-000000000000（带 x-metaontoos-account-match、cookie，不带 body）→ 403（Y07）。',
      '同样 DELETE compute/definitions/<不存在 id> → 403（Y06/Y08）。',
      '直连后端 3104 复现：DELETE /api/data/columnar/<不存在 id> 带 Host 令牌 + Origin → 404 COLUMNAR_NOT_FOUND（Z01，说明端点与业务逻辑正常）；不带 Origin → 403（Z02）；POST compute/definitions/<id>/runs 不带 Origin → 403（Z03），带 Origin → 404（Z04）。',
      '代码归因：integrations/dsh-workbench/src/data-api-host.mjs:391 仅在 body!==undefined 时附加 Origin；backend/src/app.ts:459 对所有非 GET 要求 request.headers.origin===webOrigin。前端删除调用不带 body（frontend/packages/workbench/src/services/http-data-service.ts:778-782、:815-819）。'
    ],
    evidence:['evidence-data9/05-probe-results.json#V21,V24','evidence-data9/07-probe-results.json#Y06,Y07,Y08,Y09,Z01,Z02,Z03,Z04,Z06','evidence-data9/07-raw-bodies.json'],
    impact:'UI 中「删除计算定义」「删除列式快照」「删除平台记录」三个入口 100% 失败，无绕过路径（工作台不能直连 3104）。',
    recommendation:'宿主在非 GET 一律附加 Origin（或后端仅在 Origin 存在时校验），并补宿主/后端各一条 DELETE 契约测试。'
  },
  {
    id:'DATA9-F02',
    severity:'P3',
    title:'宿主白名单拒绝契约声明的列式快照过滤值 sourceKind=compute-result，直连后端可用',
    path:'/metaontoos-platform/data-api/columnar?sourceKind=compute-result',
    method:'GET',
    status:400,
    expected:'契约 DataColumnarSourceKind 含 compute-result（contracts/data.ts:94），后端 COLUMNAR_SOURCE_KINDS 支持（backend/src/data/columnar.ts:17），应返回 200 列表',
    actual:'400「查询参数无效。」——宿主 data-api-host.mjs:246-250 仅放行 asset/dataset/mapping-result',
    repro:[
      'GET /metaontoos-platform/data-api/columnar?sourceKind=compute-result（cookie + account-match）→ 400（Y04）。',
      'GET 同路径 sourceKind=asset → 200（Y05）。',
      '直连后端 GET /api/data/columnar?sourceKind=compute-result（Host 令牌）→ 200（Z05），证明后端支持。'
    ],
    evidence:['evidence-data9/07-probe-results.json#Y04,Y05,Z05','evidence-data9/05-probe-results.json#V39','evidence-data9/07-raw-bodies.json'],
    impact:'当前 UI 用全量列表、前端按 sourceId 过滤（DataColumnarPanel.tsx:23），故仅影响直接调用网关 API 的消费方；若前端改为服务端过滤会立即暴露。',
    recommendation:'宿主白名单与 contracts/后端枚举对齐（补 compute-result），并加一条宿主契约测试。'
  }
]

const coverage=[
  {area:'鉴权与会话',methods:'GET/POST',paths:'/auth/session、/auth/login、全部业务前缀',result:'pass',note:'X01–X06：缺 account-match→409 ACCOUNT_CHANGED；错 match→403/409；无 cookie→401/403；直连 3104 无令牌→401；伪造 principal 头→401/403；跨源 POST→403。均符合预期。'},
  {area:'网关白名单边界',methods:'GET/POST',paths:'/data-api/sources、/connectors、/metadata-changes/log/:id、/columnar/:id、/semantic-data-api/…',result:'pass',note:'未暴露路径 404「数据接口不存在。」；GET columnar/:id→405；均与宿主白名单一致，属契约边界而非缺陷。'},
  {area:'数据接入 · 连接器能力',methods:'GET/POST',paths:'/integration/connectors、/connectors/postgresql/spec、/datasets、/sources',result:'pass',note:'3 类连接器（file/http-json/postgresql）；PG 能力含 spec/check/discover/read/incremental、keyset/watermark、maxRows 2000；空 spec 422；未知源检查 404。'},
  {area:'数据接入 · 来源',methods:'GET',paths:'/integration/sources、/connectors/postgresql/sources',result:'pass',note:'6 来源（3 active / 3 disabled），本地无真实外部凭据；inspect 非 http-json 源→422 DATA_CONNECTOR_MISMATCH；不发起网络/不建外部连接。'},
  {area:'数据集成 · 数据集',methods:'GET/POST',paths:'/integration/datasets、/{id}、/rows、/partitions、/backfills、/quality-checks、/slo-evaluations',result:'pass',note:'2 数据集（1 active/1 disabled）；rows 仅 page/pageSize/search（limit→400 属契约）；partitions/backfills 分页上限 100/50；质量记录可读。'},
  {area:'数据集成 · 运行',methods:'GET/POST',paths:'/integration/runs、/{id}、/{id}/evidence、/{id}/cancel、/{id}/resume',result:'pass',note:'24 条运行记录；状态/错误筛选、evidence、404/422 边界均符合；未触发真实同步（会写运行与事实数据）。'},
  {area:'数据集成 · 调度/派发/回填',methods:'GET/POST',paths:'/integration/schedules、/schedules/dispatches、/schedules/run、/{datasetId}/cancel、/backfills',result:'pass',note:'调度与派发为空且 worker.enabled=false（状态非缺陷）；未知调度/回填 retry/cancel→404；创建同步/回填未执行（写入型）。'},
  {area:'数据集成 · 事件与出口',methods:'GET/POST',paths:'/integration/events、/events/export、/events/:id、/events/:id/replay',result:'pass',note:'事件游标导出、ABORT 事件详情、relay.enabled=false 状态；未知事件 replay→404。'},
  {area:'数据治理 · 技术映射',methods:'GET/POST',paths:'/semantic-data-api/mapping/context|coverage|runs|runs/:id|checks|runs/:id/apply|reconcile',result:'pass',note:'context（sources/targets）、coverage（单/批量规范编码）、runs 32 条含 blocked/committed 过滤、run 详情含 plan/outcome；空 plan/未知 run/未知运行 apply→422/404。活体 check/apply 未执行（会写映射运行与内核对象）。'},
  {area:'数据治理 · 覆盖与质量',methods:'GET',paths:'/data-api/governance、/integration/datasets/:id/quality-checks',result:'pass',note:'governance 返回 modelRevision 28、coverage=null 且 coverageReason=KERNEL_MODEL_READER_PENDING（round7 已知状态）、新鲜度 5/5 stale；staleAfterHours 1/48/720 边界合法、721→422。'},
  {area:'数据治理 · 待处理/运行证据',methods:'GET',paths:'/data-api/operations、/service-calls',result:'pass',note:'operations 20 条（mapping committed/blocked）、service-calls 50 条；limit 边界 20..50 与 50..100 由 domain 校验，越界 400。'},
  {area:'数据治理 · 元数据变更',methods:'GET/POST',paths:'/metadata-changes/proposals、/log、/projects、/rebuild、/log/:id/replay',result:'pass',note:'提案库为空、log 1 条、projects 1 个；未知提案 approve/apply→404、未知 log replay→404；提案创建未执行（写入型）。'},
  {area:'数据运算 · 计算定义',methods:'GET/POST/PUT/DELETE',paths:'/data-api/compute/definitions、/{id}、/{id}/runs',result:'partial',note:'列表/详情/404、空体创建与更新 422 通过；真实执行见下；DELETE 因 DATA9-F01 经宿主 403（直连后端可达）。'},
  {area:'数据运算 · 执行与证据',methods:'POST/GET',paths:'/compute/definitions/{id}/runs、/compute/runs、/runs/:id、/runs/:id/evidence',result:'pass',note:'以 requestId r9-data-<ts>-compute-1 执行成功（resultRowCount 3）；同 requestId 重放返回同一 run id（幂等）；运行证据/404 正常。'},
  {area:'数据运算 · 列式快照',methods:'GET/POST/DELETE',paths:'/columnar、/columnar/:id/verify、/columnar/:id/query、/columnar/:id',result:'partial',note:'5 个快照；verify 返回 match:true 及摘要；query 分页/聚合/坏 sort 422 正常；sourceKind=compute-result 被宿主拒绝（DATA9-F02）；DELETE 403（DATA9-F01）；GET 详情 405（契约未定义，属边界）。'},
  {area:'数据运算 · 指标',methods:'GET/POST',paths:'/metrics、/:id、/:id/versions、/:id/query、/:id/consistency',result:'blocked',note:'本地指标定义为 0，仅覆盖空列表、空体创建 422、未知指标 404；无数据可执行查询/一致性比对。'},
  {area:'数据服务 · 定义与消费方',methods:'GET/POST',paths:'/services、/{id}、/consumers、/consumers/:consumer/approve|revoke、/invocations',result:'pass',note:'15 个服务（10 published/retired）；详情/消费方/调用记录可读；消费方生命周期 r9-data-<ts>-life 全链路通过（pending→approve→quota→revoke）。'},
  {area:'数据服务 · 调用与配额',methods:'POST',paths:'/services/{id}/invoke',result:'pass',note:'调用成功、同 requestId replayed:true、配额 1 次后第二次 429 QUOTA_EXCEEDED、usedLastHour=1、撤销后 403 CONSUMER_NOT_APPROVED、retired 服务 410、越界分页/指标分页 422。'},
  {area:'数据服务 · 退役',methods:'POST',paths:'/services/{id}/retire',result:'pass',note:'对已退役服务 retire 返回 200 同视图（幂等）；未对 published 服务执行退役（避免不可逆影响）。'},
  {area:'共享/通知 · 通知与出口',methods:'GET/POST',paths:'/notifications、/?status|kind|unreadOnly、/events/export、/service-calls',result:'partial',note:'通知列表/筛选/未读计数/422 边界通过；read-all/read/dismiss 未执行（会改写未读状态）；通知 staleCheck 与 relay/sink 配置为只读状态。'}
]

const summary={
  checks:checks.length,
  pass:checks.filter(item=>item.ok).length,
  fail:failures.length,
  blocked:0,
  p0:0,p1:0,p2:findings.filter(f=>f.severity==='P2').length,p3:findings.filter(f=>f.severity==='P3').length
}
const report={
  agent:'verify9-data',
  role:'round9 独立数据中心 API 验收（只读本地）',
  head:'ede4f620',
  runningRevision:'1299f5daba58bef1c96d07677c226d1ed94f126e',
  headNote:'dev:status currentRevision=ede4f620，runningRevision=1299f5da；git diff 112 文件、75457 行全部位于 verification/round8 截图，后端/前端源码与 HEAD 一致。按纪律未重启实例。',
  startedAt:lists.generatedAt,
  finishedAt:new Date().toISOString(),
  environment:{
    gateway:'http://127.0.0.1:3103',
    backend:'http://127.0.0.1:3104',
    accountId:'0c70afbb-ec57-4b6e-ae1a-ad77a12aec4e',
    principal:'local-operator',
    originHeader:'http://127.0.0.1:3103（宿主对非 GET 的同源要求）',
    node:process.version
  },
  method:'先用网关宿主白名单与 Nest 控制器枚举真实路由，再按契约（contracts/data.ts + 后端 domain 校验 + 服务实现）构造正向、边界、鉴权、错误四类请求；所有请求记录 method/path/status/关键响应摘要；同源校验、分页上限、修订号、幂等等契约先读实现再断言，避免把测试期望错误当缺陷。',
  probes:{
    '01-lists':{checks:lists.results.length,note:'列表路由枚举'},
    '02-shapes':{note:'ID/响应形状抽样'},
    '03-probe-results':{checks:103,note:'首轮：35 条 flag 全部为期望错误（缺 Origin→CSRF 403；误用 limit/search/status 查询参数），仅作校准，不计入结论'},
    '04-probe-results':{checks:p04.summary.total,pass:p04.summary.pass,fail:p04.summary.fail,note:'修正请求构造后的主回归；C08/G16b 复核为通过'},
    '05-probe-results':{checks:p05.summary.total,pass:p05.summary.pass,fail:p05.summary.fail,note:'边界/越权/相异错误；7 条 flag 中 4 条期望错误、3 条真实契约违背'},
    '06-probe-resume':{note:'PowerShell 改写 UTF-8 导致语法破坏，已用 write 工具重建；其 B01/B04 因未带 cookie 返回 401，结论以 07 的 Z05/Z01 为准'},
    '07-probe-results':{checks:p07.summary.total,pass:p07.summary.pass,fail:p07.summary.fail,note:'直连后端归因实验：确认 DELETE 403 的根因在宿主 Origin 转发，而非端点缺失'}
  },
  summary,
  findings,
  coverage,
  fixes:{none:true,note:'本任务只读，不修改任何代码。'},
  artifacts:[
    'verification/prod-crosscheck-20261127/round9/agent-data9.json',
    'verification/prod-crosscheck-20261127/round9/agent-data9.md',
    'verification/prod-crosscheck-20261127/round9/data9-lib.mjs',
    'verification/prod-crosscheck-20261127/round9/probe-data9-0{1..7}.mjs',
    'verification/prod-crosscheck-20261127/round9/evidence-data9/'
  ],
  checks:checks.map(item=>({id:item.id,probe:item.probe,area:item.area??null,title:item.title,method:item.method,path:item.path,status:item.status,ok:item.ok,code:item.code??null,message:item.message??null,note:item.note??null}))
}
writeFileSync(join(here,'agent-data9.json'),JSON.stringify(report,null,2))
console.log('checks',summary.checks,'pass',summary.pass,'fail',summary.fail,'findings',findings.length)
console.log('fail ids',failures.map(item=>item.id).join(','))
for(const f of findings)console.log(f.id,f.severity,f.path)
