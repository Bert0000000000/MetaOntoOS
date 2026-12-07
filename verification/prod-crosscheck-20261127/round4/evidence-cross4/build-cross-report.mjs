import { writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = dirname(fileURLToPath(import.meta.url));
const round4 = join(dir, '..');
const rel = p => `verification/prod-crosscheck-20261127/round4/${p}`;
const ev = p => rel(`evidence-cross4/${p}`);

const now = new Date().toISOString();
const findings = [
  // ---------- P1 ----------
  {
    id: 'X-F02', area: 'cross-center/application', severity: 'P1', status: 'fail',
    title: '已发布应用的能力仍不可用：应用定义摘要与当前对象范围漂移',
    expected: '已发布应用的能力查询返回 executable，提案可提交并进入人工确认。',
    observed: 'capability 200 status=unavailable code=APPLICATION_APP_STALE；应用 publishedDefinition=602c01a8…eed33a，而按当前 active 模型重算 object-scope digest=4fa7bbe3…6b635c，match=false。',
    impact: '应用中心对已发布应用不可用；业务写入只能绕开应用提案接口直接执行。',
    evidence: [
      { path: rel('evidence-cross4/matrix-fix.json'), note: 'capability.full body {status:"unavailable",code:"APPLICATION_APP_STALE"}；no-app body {status:"executable",code:"HUMAN_CONFIRMATION_REQUIRED"}' },
      { path: 'verification/prod-crosscheck-20261127/round3/evidence-cross/app-stale-check.mjs', note: '重算命令：computed=4fa7bbe3701b7e5b396d91895b2ecdfa2d9b869cd3042de741944a0e7d6b635c vs appPin=602c01a814a7b5526dd4bb15aa904432cbb895ffc494d45ca3d9d7b847eed33a match=false' },
      { path: rel('evidence-cross4/final-state.json'), note: 'capability {status:200,statusValue:"unavailable",code:"APPLICATION_APP_STALE"}' }
    ]
  },
  {
    id: 'X-F05', area: 'ontology/published', severity: 'P1', status: 'fail',
    title: 'partner 正式版本 1.0 读取 422：不同规范行具有相同业务身份',
    expected: '已发布版本 1.0 与 1.1 均可读，或 1.0 明确标记为不可用并给出可操作原因。',
    observed: 'POST /ontology-api/objects/query {objectId:partner,mode:published,version:1.0} → 422 {code:STATE_IDENTITY_DUPLICATE, message:"不同规范行具有相同业务身份，拒绝状态操作。"}；1.1 与默认版本 200 rows=3。',
    impact: '同一对象的历史正式版本不可读，版本回看/审计不一致；F05 在 round4 仍成立。',
    evidence: [
      { path: ev('final-state.json'), note: 'published10={status:422,code:STATE_IDENTITY_DUPLICATE}；published11/default={status:200,rows:3}' },
      { path: ev('matrix-cross.json'), note: 'steps.F05.published.partner.1.0 422 同一消息' }
    ]
  },
  {
    id: 'X-F07', area: 'cross-center/ontology', severity: 'P1', status: 'fail',
    title: 'partner 语义投影仍为 0，而正式版本 1.1 有 3 行',
    expected: 'active 模型 snapshot-5 的 partner 对象在语义投影中与正式版本行数一致（3 行）。',
    observed: 'GET /semantic-data-api/objects?modelId=local-ontology&version=snapshot-5&typeId=partner → 200 pagination.total=0；同对象已发布查询 200 rows=3；mapped 类型语义投影 total=3，说明投影通道整体可用，partner 专属缺失。',
    impact: '五中心一致性破坏：本体/发布读取有数据，语义服务读不到；依赖语义投影的目录、对象页和 AI 检索均缺 partner 数据。',
    evidence: [
      { path: ev('final-state.json'), note: 'semanticPartner={status:200,total:0,items:0}；published11={rows:3}；semanticMapped={total:3}' },
      { path: ev('matrix-cross.json'), note: 'cross.F07.semantic.partner=0；F05 1.1=3' }
    ]
  },
  {
    id: 'X-UI03', area: 'ui/shared-config', severity: 'P1', status: 'fail',
    title: '共享配置 dsh 功能开关仍失败：dsh-version 404，且前端请求漏带账号匹配头',
    expected: '共享配置页显示 dsh 运行版本与实例应用状态，无读取失败。',
    observed: '页面显示“平台接口路径不存在。”与“读取失败：账号已切换，请重新加载个人工作台。”。网络证据：GET /dsh-runtime 与 /dsh-version 均未带 x-metaontoos-account-match，返回 409 ACCOUNT_CHANGED / 404 NOT_FOUND；同路径补头后 /dsh-runtime 200 {publishedVersion:34,appliedVersion:34}，/dsh-version 仍 404。',
    impact: '共享配置无法核对 dsh 版本/生效状态；安全中间件与前端请求头契约不一致。',
    evidence: [
      { path: ev('ui-flags-net.json'), note: '实际请求无 x-metaontoos-account-match；响应 409/404' },
      { path: ev('screens/ui-r4-shared-dshflags.png'), note: '页面两处报错可见' },
      { path: ev('matrix-fix.json'), note: '补头后 /dsh-runtime 200 {publishedVersion:34,appliedVersion:34}' }
    ]
  },
  {
    id: 'X-UI06', area: 'ui/data-center', severity: 'P1', status: 'fail',
    title: '业务对象页稳定报 INVALID_SEMANTIC_RESPONSE，但底层接口均为 200 且结构自检通过',
    expected: '业务对象页展示 21 个对象，无错误横幅。',
    observed: 'banner“本体数据响应无效或与请求不一致…INVALID_SEMANTIC_RESPONSE”在重新进入、刷新后仍出现；网络 /semantic-data-api/objects 200 total=21/pageSize=20/dataRevision=69，catalog 200 8 models，status ready；按前端 http-semantic-data-service.ts:4-49 的 shape/id/page 校验逐项复算 21 条与 catalog 无违规。',
    impact: '数据中心业务对象入口不可用（仍失败），且错误由前端状态机产生，无法仅凭接口 200 判定通过。',
    evidence: [
      { path: ev('screens/ui-r4-data-objects.png'), note: 'INVALID_SEMANTIC_RESPONSE 横幅' },
      { path: ev('ui-objects-reload.json'), note: '重进后仍报错；请求 200、total 21' },
      { path: ev('ui-objects-net.json'), note: 'objects/catalog/status/coverage 全 200 与结构摘要' }
    ]
  },
  // ---------- P2 ----------
  {
    id: 'X-F04', area: 'ui/deep-link', severity: 'P2', status: 'fail',
    title: '工作台深链不再 404/503，但只落到“选择工作区”，不恢复目标页',
    expected: '已登录访问 /workbench/ontology 或 /workbench/knowledge?section=sources 恢复工作区并打开目标页。',
    observed: '未登录 303→/login；带 cookie 200 但 Playwright 渲染为“选择工作区 / 选择一个工作区开始”，未加载本体/知识库页面。',
    impact: '刷新与分享链接不可用，round3 F04 仅部分修复。',
    evidence: [
      { path: ev('screens/ui-r4-deeplink-ontology.png'), note: '深链渲染选择工作区' },
      { path: ev('ui-focus.json'), note: '深链/页面标题与可见文本' }
    ]
  },
  {
    id: 'X-F08', area: 'security/headers', severity: 'P2', status: 'fail',
    title: '本地网关仍缺 CSP / HSTS / X-Frame-Options',
    expected: '业务响应至少带 CSP frame-ancestors、HSTS（HTTPS）与 XFO。',
    observed: '响应头仅 cache-control:no-store、x-content-type-options:nosniff、referrer-policy:no-referrer；csp/hsts/xfo 均为 null。',
    impact: '缺少点击劫持与内容注入纵深防御；round3 F08 仍成立。',
    evidence: [
      { path: ev('matrix-cross.json'), note: 'security.security.headers {csp:null,hsts:null,xfo:null,xcto:"nosniff"}' }
    ]
  },
  {
    id: 'X-429', area: 'resilience/rate-limit', severity: 'P2', status: 'fail',
    title: '限流 429 不带 Retry-After，调用方无法确定退避时间',
    expected: '429 响应带 Retry-After（秒或 HTTP 日期），与配额窗口一致。',
    observed: '8 路同 requestId 导入：2×200 + 6×429，响应头无 retry-after；服务 invoke 配额耗尽 429 QUOTA_EXCEEDED，quotaHeaders 无 retry-after；14 次 dev-login 全 303（未触发登录限流，无法验证 F09 的登录分支）。',
    impact: '客户端只能盲目重试或固定等待；与 round3 F09 的证据链合并后仍为 P2。',
    evidence: [
      { path: ev('concurrency-import.json'), note: 'statuses [200,429×6,200]；retryAfter null；distinct 资产仅 1 个' },
      { path: ev('chain-05b-service.json'), note: 'invoke.page2/quota 429 QUOTA_EXCEEDED；quotaHeaders 无 retry-after' }
    ]
  },
  // ---------- P3 ----------
  {
    id: 'X-F10', area: 'auth/logout', severity: 'P3', status: 'fail',
    title: '登出错误分支仍为 415/405 且无 Allow 头',
    expected: '无 JSON 的 POST 登出可被宽容处理，或 415 带可读提示；405 带 Allow。',
    observed: 'POST /auth/logout 无 content-type → 415 {code:"…",message:"请使用JSON账号请求。"}；DELETE → 405“该接口不支持此操作。”，响应头无 allow。',
    impact: '非浏览器/旧客户端登出体验差，接口可发现性不足。',
    evidence: [
      { path: ev('matrix-cross.json'), note: 'security.logout.post.noContentType=415；logout.delete.405+Allow status 405, headers 无 allow' }
    ]
  },
  {
    id: 'X-CONFLICT-ENVELOPE', area: 'contract/kernel', severity: 'P3', status: 'fail',
    title: '内核/映射冲突以 HTTP 200 信封返回，与 409 风格不一致',
    expected: '冲突统一 409 或明确约定“200+state=conflict”，并在契约中声明。',
    observed: '映射 apply revision=999 → HTTP 200 {state:"conflict",code:"REVISION_CONFLICT",actualRevision:0}；对象发布错误 revision 同样 200 state=conflict；而 shared 命令 stale revision 为 409 REVISION_CONFLICT。',
    impact: '调用方若只看状态码会误判成功；跨中心错误处理不一致。',
    evidence: [
      { path: ev('chain-03-mapping.json'), note: 'mapping.apply.staleRevision status 200 state conflict' },
      { path: ev('chain-06-release.json'), note: 'release.wrongRevision 200 state conflict' },
      { path: ev('chain-08-rest.json'), note: 'shared.policy.staleRevision 409 REVISION_CONFLICT' }
    ]
  },
  {
    id: 'X-REPLAY-STALE', area: 'application/idempotency', severity: 'P3', status: 'fail',
    title: '应用提案幂等重放返回创建时的 pending 快照，而非当前状态',
    expected: '同一 idempotencyKey 重放返回与当前资源一致的状态，或明确返回 409 已执行。',
    observed: '提案 ebf29028… 已 confirm→execute→succeeded→compensate 后，用同 key 重放 create，返回同一 id 200 但 status=pending、revision=0（同 id=true）。',
    impact: '调用方可能误以为提案仍未确认并重复确认；需靠后续 read 自纠。',
    evidence: [
      { path: ev('chain-08-rest.json'), note: 'app.create.replay {status:"pending",sameId:true}；app.execute 已 succeeded；app.compensate 已 compensated' }
    ]
  },
  {
    id: 'X-EMPTYAVG', area: 'query/aggregate', severity: 'P3', status: 'fail',
    title: '空集 avg 返回 "0"，而非 null/缺省',
    expected: '空结果集 avg 为 null 或不返回，避免把“无数据”表达为 0。',
    observed: 'partner 1.1 过滤 partner-status=NO_SUCH_VALUE → 200 matchingCount=0 rows=[]，aggregates.avg:partner-quantity="0"、sum="0"。',
    impact: '统计口径误导：空集均值被展示为 0；sum=0 可接受，avg=0 数学上不成立。',
    evidence: [
      { path: ev('aggregate-verify.json'), note: 'empty.status=200,matchingCount=0,aggregates.avg="0"' }
    ]
  },
  // ---------- blocked ----------
  {
    id: 'X-F03', area: 'security/production-config', severity: 'P2', status: 'blocked',
    title: '生产匿名 /auth/config 泄露 bootstrapEmail（本地未复现）',
    expected: '生产匿名 config 不返回 bootstrapEmail 等引导敏感字段。',
    observed: '本地 3103 匿名 /auth/config 200 {mode:account,bootstrapRequired:false,bootstrapAuthorized:false,personalRuntime:true}，无 bootstrapEmail；生产旧构建不可从本机访问，无法确认是否修复。',
    impact: '生产是否仍泄露未知；需生产只读核验（round3 F03）。',
    evidence: [
      { path: ev('matrix-cross.json'), note: 'security.anon.auth.config.local 无 bootstrapEmail/secrets' }
    ]
  },
  {
    id: 'X-F06', area: 'ui/limits', severity: 'P3', status: 'blocked',
    title: '前端模型保存 256KiB 与宿主 4MiB 上限不一致（未复测）',
    expected: '前端与宿主同一保存上限，超限有可读提示。',
    observed: 'round4 未重跑模型编辑器保存路径；仅记录 round3 F06 代码位置（frontend 256KiB vs host 4MiB），本轮不据此判定修复/未修复。',
    impact: '大模型保存可能被前端提前拒绝或宿主拒绝信息不一致。',
    evidence: [
      { path: 'verification/prod-crosscheck-20261127/round3/agent-ui.md', note: 'round3 F06 原始证据与代码位置' }
    ]
  },
  {
    id: 'X-F11', area: 'security/production-tls', severity: 'P3', status: 'blocked',
    title: '生产 HTTPS 是否带 HSTS（本地 HTTP 无法验证）',
    expected: '生产 HTTPS 响应带 Strict-Transport-Security。',
    observed: '本地实例为 HTTP，HSTS 无意义；生产入口不可从本机访问。',
    impact: '生产 TLS 降级防护未核验。',
    evidence: [
      { path: rel('evidence-cross4/matrix-cross.json'), note: 'hsts:null 仅代表本地 HTTP' }
    ]
  },
  {
    id: 'X-UI07', area: 'ui/chat-overlay', severity: 'P3', status: 'blocked',
    title: '聊天浮层遮挡底部控件未复测',
    expected: '浮层不遮挡表格/表单底部操作。',
    observed: '本轮 UI 走查未覆盖所有底部操作场景；round3 UI-07 仍待复测。',
    impact: '小屏/长表格下操作可能不可达。',
    evidence: [{ path: rel('evidence-cross4/screens/ui-r4-catalog2.png'), note: '目录页整体布局截图' }]
  },
  {
    id: 'X-UI08', area: 'ui/logout', severity: 'P3', status: 'blocked',
    title: '登出原因码展示不一致未复测',
    expected: '登出后提示与后端原因码一致。',
    observed: '本轮未重走 UI 登出分支；仅验证 API 415/405。',
    impact: '用户提示可能误导。',
    evidence: [{ path: rel('evidence-cross4/matrix-cross.json'), note: 'API 登出分支证据' }]
  },
  {
    id: 'X-UI09', area: 'ui/console', severity: 'P3', status: 'blocked',
    title: 'remoteConnection/loginUrl 403 控制台噪声未复测',
    expected: '无 403 资源噪声或已明确说明。',
    observed: '本轮 UI 走查未采集全部控制台网络失败；round3 UI-09 未复验。',
    impact: '排障噪声。',
    evidence: [{ path: rel('evidence-cross4/ui-round4.json'), note: '本轮 UI 步骤与截图索引（未含该资源）' }]
  },
  // ---------- pass: E2E ----------
  {
    id: 'E2E-01', area: 'e2e/import', severity: 'P3', status: 'pass',
    title: 'CSV 导入真实落资产并可按行读取',
    expected: '导入返回 assetId，资产详情 rowCount=3，行值完整。',
    observed: 'POST /data-api/integration/imports → 200 assetId 8c98cbc5…f824.t.Q1NW，reusedAssets 0；资产详情 rowCount=3，rows 3 行 R4C-E001/2/3，列 4。',
    impact: '数据接入链路可用。',
    evidence: [{ path: ev('chain-01-import.json'), note: 'import 200、asset detail rowCount 3、rows page 3' }]
  },
  {
    id: 'E2E-02', area: 'e2e/import-idempotency', severity: 'P3', status: 'pass',
    title: '导入幂等与冲突：同字节复用、不同字节 409',
    expected: '同 requestId+同字节返回同一资产；不同字节 409。',
    observed: '同请求重放 200 同 assetIds/reusedAssets 0；改字节 409 REVISION_CONFLICT；空文件 422；非法 base64 422。',
    impact: '重试安全，冲突可见。',
    evidence: [{ path: ev('chain-01-import.json'), note: 'replay/diff/empty/badBase64 状态与 body' }]
  },
  {
    id: 'E2E-03', area: 'e2e/mapping', severity: 'P3', status: 'pass',
    title: '字段映射预检+执行提交，生成 3 个对象',
    expected: 'check 200、apply committed、coverage issueCount=0。',
    observed: 'run 34f07849-… check 200；apply 200 {state:committed,receipt:{kind:materializeObjects,revision:1}}；coverage [{status:committed,issueCount:0}]。',
    impact: '数据→本体映射可用。',
    evidence: [{ path: ev('chain-03-mapping.json'), note: 'check/apply/coverage 步骤与状态' }]
  },
  {
    id: 'E2E-04', area: 'e2e/semantic-read', severity: 'P3', status: 'pass',
    title: '映射后的对象可通过语义服务读取',
    expected: 'semantic objects 返回 total=3 且 digest 与 active 模型一致。',
    observed: 'mapped 类型 200 total=3，digest 111e64f0…96ee 与 active snapshot-5 一致（运行期 dataRevision 69）。',
    impact: '语义读通道打通。',
    evidence: [{ path: ev('chain-04-visibility.json'), note: 'objects total 3、digest、dataRevision' }]
  },
  {
    id: 'E2E-05', area: 'e2e/publish-rollback', severity: 'P3', status: 'pass',
    title: '草稿发布/回滚链路可用；active 源不可作为正式版本source',
    expected: 'draft 源发布成功、回滚恢复 active；active 源发布被明确拒绝。',
    observed: 'publishObjectRelease(auto-23 rev28) 200 committed revision 7；activateModel(snapshot-5) 200 committed revision 6 digest 恢复；从 active 直接发布 → 200 state rejected SOURCE_NOT_DRAFT（边界明确）；300KiB 快照 413 256KiB。',
    impact: '发布/回滚安全；映射数据无法从 active 直接发布是设计边界而非静默失败。',
    evidence: [{ path: ev('publish-object-r4.json'), note: 'publish rev7、rollback rev6、partner rows 3' }, { path: ev('chain-06-release.json'), note: 'SOURCE_NOT_DRAFT、413' }]
  },
  {
    id: 'E2E-06', area: 'e2e/data-service', severity: 'P3', status: 'pass',
    title: '数据服务创建/发布/消费方审批/调用/幂等/退订闭环',
    expected: '未审批 403，审批后 200，同 requestId 返回同 invocation，retire 后 410。',
    observed: 'create/publish 200；pending 403；approved 200 rowCount=3；replay 与 diffInput 均 200 同 invocation 5045fc5e…；filter eq=1 行、empty=0 行；retire 200；afterRetire 410；unknown 404；queryParam 400；badDefinition 422。',
    impact: '数据服务可作为受控消费面。',
    evidence: [{ path: ev('chain-05-service.json'), note: 'invoke public/pending/approved/replay/afterRetire 状态' }, { path: ev('chain-05b-service.json'), note: 'replay/diffInput/filter/quota/retire' }]
  },
  {
    id: 'E2E-07', area: 'e2e/application-write', severity: 'P3', status: 'pass',
    title: '应用提案确认→执行→补偿闭环成功',
    expected: 'pending→confirmed→succeeded，执行产生 partner 修订，可补偿。',
    observed: 'proposal ebf29028… pending rev0；confirm rev1；execute succeeded executionId a5b3b2b7…，partner revision 4；compensate compensated。',
    impact: '业务写动作在应用中心内可执行并可回滚。',
    evidence: [{ path: ev('chain-08-rest.json'), note: 'app.create/read/confirm/execute/compensate 步骤' }]
  },
  {
    id: 'E2E-08', area: 'e2e/policy-gating', severity: 'P3', status: 'pass',
    title: '共享配置执行策略可关闭并阻断应用，随后恢复',
    expected: 'policy disabled 时 capability=APPLICATION_POLICY_UNAVAILABLE、create=403；恢复后 policy active。',
    observed: 'disable 200；capability 200 unavailable/APPLICATION_POLICY_UNAVAILABLE；create 403；restore 200 state active revision 366（policy-restore.json）；state 读回 active。',
    impact: '共享配置对业务执行有真实约束力。',
    evidence: [{ path: ev('chain-08-rest.json'), note: 'policyDisabled 分支' }, { path: ev('policy-restore.json'), note: 'restore revision 366 active' }]
  },
  {
    id: 'E2E-09', area: 'e2e/knowledge', severity: 'P3', status: 'pass',
    title: '知识接入（资产来源）→分块→检索→组合检索闭环',
    expected: 'ingest 200 分块，同内容复用，token 可检索，manual 来源被拒。',
    observed: 'ingest doc 9f08a2d9… chunks=2；同内容重放 reused=true 同 id；search token 1 hit；combined 3 hits；manual source 422 INVALID_KNOWLEDGE_SOURCE。',
    impact: '知识库可消费数据中心来源。',
    evidence: [{ path: ev('chain-08-rest.json'), note: 'knowledge.ingest/replay/search/combined/manual.rejected' }]
  },
  {
    id: 'E2E-10', area: 'e2e/service-negatives', severity: 'P3', status: 'pass',
    title: '数据服务负向分支状态码与码值正确',
    expected: '未授权 403、缺失 requestId 422、错误方法 405、越权调用 403、未知服务 404。',
    observed: 'chain-05-service.json：public 403、pending 403、missingRequestId 422、extraParam 422、GET 405、retire 后 410、unknownId 404、badDefinition 422。',
    impact: '服务面边界清晰。',
    evidence: [{ path: ev('chain-05-service.json'), note: '各负向步骤状态与 code' }]
  },
  // ---------- pass: cross-center ----------
  {
    id: 'X-01', area: 'cross-center/data', severity: 'P3', status: 'pass',
    title: '同一 r4c 数据链在资产/映射/语义/服务四处计数一致（3 行）',
    expected: '资产 3 行=映射提交 3=语义 3=服务调用 3。',
    observed: '资产 rowCount 3、rows 3/3；coverage committed issueCount 0；semantic mapped total 3；服务 invoke rowCount 3。',
    impact: '数据侧跨中心一致性成立。',
    evidence: [{ path: ev('matrix-cross.json'), note: 'cross.catalog.rowCount/rows、semantic.mapped.total、mapping.coverage' }, { path: ev('chain-05b-service.json'), note: 'invoke.rowCount=3' }]
  },
  {
    id: 'X-02', area: 'cross-center/workspace', severity: 'P3', status: 'pass',
    title: 'workspaceActive 唯一且等于 snapshot-5，digest 与语义/发布一致',
    expected: '仅一个 workspaceActive，版本 snapshot-5，digest 111e64f0…。',
    observed: 'models/list 仅 snapshot-5 workspaceActive=true；active revision 6 digest 111e64f0…；语义 mapped digest 同值。',
    impact: '工作区 active 版本一致。',
    evidence: [{ path: ev('matrix-fix.json'), note: 'workspaceActive.one = snapshot-5' }, { path: ev('final-state.json'), note: 'active {snapshot-5,rev6,digest 111e64f0…}' }]
  },
  {
    id: 'X-03', area: 'cross-center/services', severity: 'P3', status: 'pass',
    title: '服务清单计数与状态自洽：11 个（6 published/5 retired）',
    expected: 'published+retired=total，状态枚举有效。',
    observed: 'GET /data-api/services → count 11，published 6，retired 5。',
    impact: '服务注册面计数一致。',
    evidence: [{ path: ev('matrix-cross.json'), note: 'services.list.count {count:11,published:6,retired:5}' }]
  },
  {
    id: 'X-04', area: 'cross-center/ontology', severity: 'P3', status: 'pass',
    title: 'active 模型 digest 在 kernel/语义/发布读取三处一致',
    expected: '同一 active 摘要贯通。',
    observed: 'kernel active digest 111e64f0…、语义 mapped digest 同值、published partner 1.1 revision 28 可读 3 行。',
    impact: '模型版本链路一致（partner 语义缺失另见 F07）。',
    evidence: [{ path: ev('chain-02-model.json'), note: 'active 摘要与模型列表' }, { path: ev('final-state.json'), note: 'active/published 读取' }]
  },
  // ---------- pass: security ----------
  {
    id: 'S-01', area: 'security/auth', severity: 'P3', status: 'pass',
    title: '未登录业务请求 401',
    expected: '无 cookie 访问资产 401 UNAUTHORIZED。',
    observed: 'GET /data-api/assets 无 cookie → 401 {code:UNAUTHORIZED,message:"登录状态已过期，请重新登录后继续。"}。',
    impact: '未认证访问被拒。',
    evidence: [{ path: ev('matrix-cross.json'), note: 'security.unauth.assets 401' }]
  },
  {
    id: 'S-02', area: 'security/tenant', severity: 'P3', status: 'pass',
    title: '缺失账号匹配头 409',
    expected: '不带 x-metaontoos-account-match 的业务请求被拒。',
    observed: '缺头 → 409 {code:ACCOUNT_CHANGED,message:"账号已切换，请重新加载个人工作台。"}。',
    impact: '租户/账号绑定生效。',
    evidence: [{ path: ev('matrix-cross.json'), note: 'security.missing.account.header 409' }]
  },
  {
    id: 'S-03', area: 'security/tenant', severity: 'P3', status: 'pass',
    title: '错误账号头 409（rawFetch 复测）',
    expected: '错误账号 id 被拒，不返回其他账号数据。',
    observed: '使用错误 account-match 直接请求 → 409 ACCOUNT_CHANGED；无跨账号数据返回。',
    impact: '跨账号读取被阻断。',
    evidence: [{ path: ev('matrix-fix.json'), note: 'wrong.account.header 409' }]
  },
  {
    id: 'S-04', area: 'security/cors', severity: 'P3', status: 'pass',
    title: '跨源 GET 403 且无 ACAO；预检 401 无 ACAO（同源产品不依赖 CORS）',
    expected: '不向未授权 Origin 发放 CORS 许可。',
    observed: 'evil Origin GET 403，无 access-control-allow-origin；OPTIONS 同源/异源均 401 且无 ACAO。',
    impact: '未开放跨源读取；属安全通过，非缺陷。',
    evidence: [{ path: ev('matrix-cross.json'), note: 'cors.evil.get 403；preflight 401' }]
  },
  {
    id: 'S-05', area: 'security/secrets', severity: 'P3', status: 'pass',
    title: '本地匿名 config/共享状态/资产详情无凭据或存储路径泄露',
    expected: '无 bootstrapEmail、密钥、storagePath。',
    observed: '匿名 config 200 无 bootstrapEmail；shared state 扫描 keys=[] valueSamples=0；资产详情 pathKeys=[]。',
    impact: '本地泄露面收敛（生产 F03 另见 blocked）。',
    evidence: [{ path: ev('matrix-cross.json'), note: 'anon.auth.config.local、shared.state.secret.scan、asset.path.fields' }]
  },
  {
    id: 'S-06', area: 'security/host-boundary', severity: 'P3', status: 'pass',
    title: '绕过宿主直连 3104 被拒',
    expected: '无宿主令牌直连后端 401。',
    observed: 'GET 127.0.0.1:3104/api/data/assets → 401 {message:"请通过已授权宿主访问本地工作区。"}。',
    impact: '宿主边界有效。',
    evidence: [{ path: ev('matrix-cross.json'), note: 'backend.direct.noHostToken 401' }]
  },
  {
    id: 'S-07', area: 'security/logout', severity: 'P3', status: 'pass',
    title: '登出 POST/DELETE 状态码可预测（行为缺陷见 F10）',
    expected: '错误分支不 5xx。',
    observed: 'POST 无 JSON 415、DELETE 405，均非 5xx。',
    impact: '降级可用。',
    evidence: [{ path: ev('matrix-cross.json'), note: 'logout 415/405' }]
  },
  // ---------- pass: negatives ----------
  {
    id: 'N-01', area: 'negative/query', severity: 'P3', status: 'pass',
    title: '未知对象/版本 404 RELEASE_NOT_FOUND',
    expected: '未知对象/版本明确 404。',
    observed: 'unknown object、version 9.9 → 404 RELEASE_NOT_FOUND。',
    impact: '错误可区分。',
    evidence: [{ path: ev('matrix-cross.json'), note: 'negatives.unknown.object/version' }]
  },
  {
    id: 'N-02', area: 'negative/paging', severity: 'P3', status: 'pass',
    title: '非法分页/排序/未知查询参数 400',
    expected: 'pageSize 0/101、page -1、sort、未知参数全部 400。',
    observed: '均 400 “查询参数无效。”。',
    impact: '入参校验完整。',
    evidence: [{ path: ev('matrix-cross.json'), note: 'negatives.invalid.pageSize/page/sort/query.param' }]
  },
  {
    id: 'N-03', area: 'negative/body', severity: 'P3', status: 'pass',
    title: '超大 body 413、错误方法 405、非法 JSON 422',
    expected: '边界状态码正确。',
    observed: '>2MiB → 413 “提交内容超过允许大小”；GET query → 405；断 JSON → 422 “对象查询格式无效。”。',
    impact: '网关边界防护有效。',
    evidence: [{ path: ev('matrix-cross.json'), note: 'negatives.oversized.body/wrong.method/invalid.json' }]
  },
  {
    id: 'N-04', area: 'negative/filter', severity: 'P3', status: 'pass',
    title: '非法聚合/未知筛选属性/缺失 request 均 422',
    expected: '400/422 且 code 可读。',
    observed: 'median 聚合 422；未知筛选属性 422 QUERY_PROPERTY_INVALID；缺 request 422。',
    impact: '查询契约严格。',
    evidence: [{ path: ev('matrix-cross.json'), note: 'negatives.invalid.aggregate/unknown.filter.property/missing.request' }]
  },
  {
    id: 'N-05', area: 'negative/empty', severity: 'P3', status: 'pass',
    title: '空结果集查询不 500（avg 语义另见 EMPTYAVG）',
    expected: '空集查询 200，rows 0。',
    observed: '空集 filter → 200 matchingCount 0 rows []；avg 返回 0 的语义问题单列 X-EMPTYAVG。',
    impact: '稳定性通过，语义待修。',
    evidence: [{ path: ev('aggregate-verify.json'), note: 'empty.status=200' }]
  },
  {
    id: 'N-06', area: 'negative/semantic', severity: 'P3', status: 'pass',
    title: '语义服务未知 typeId 返回 200 空集',
    expected: '未知类型不 5xx。',
    observed: 'typeId=no-such-type → 200 items []。',
    impact: '空集语义明确。',
    evidence: [{ path: ev('matrix-cross.json'), note: 'negatives.unknown.type.semantic' }]
  },
  // ---------- pass: concurrency ----------
  {
    id: 'K-01', area: 'concurrency/read', severity: 'P3', status: 'pass',
    title: '16 路并发读取全部 200 且计数一致',
    expected: '16 路并发 published/semantic 查询稳定。',
    observed: '16 路 published partner 1.1 全 200 rows 3；16 路 semantic mapped 全 200 total 3。',
    impact: '读并发稳定。',
    evidence: [{ path: ev('matrix-cross.json'), note: 'concurrency published.query.x16 / semantic.query.x16' }]
  },
  {
    id: 'K-02', area: 'concurrency/import', severity: 'P3', status: 'pass',
    title: '8 路同 requestId 并发导入收敛为同一资产',
    expected: '同一 requestId 只产生一个资产，无重复数据。',
    observed: '2×200（同 assetIds）+6×429；distinct assetIds=1（76f92716…t.Q1NW）。',
    impact: '幂等收敛成立；429 头缺失单列 X-429。',
    evidence: [{ path: ev('concurrency-import.json'), note: 'statuses、distinct=[单个资产]' }]
  },
  {
    id: 'K-03', area: 'concurrency/login', severity: 'P3', status: 'pass',
    title: '14 路 dev-login 全 303，未触发本地登录限流',
    expected: '本地登录不做破坏性限流或限流可解释。',
    observed: '14×303，无 429，无 Retry-After；F09 登录限流分支在本地未复现。',
    impact: '本地登录可用；生产限流行为仍见历史问题。',
    evidence: [{ path: ev('matrix-cross.json'), note: 'rateLimit.statuses=14×303' }]
  },
  // ---------- pass: round3 UI/F fixes ----------
  {
    id: 'R-F01', area: 'round3/recheck', severity: 'P3', status: 'pass',
    title: 'F01 已修复：网关 /auth/config 200 且 bootstrapRequired=false',
    expected: '网关不再 502。',
    observed: 'GET /metaontoos-platform/auth/config 200 {mode:"account",bootstrapRequired:false,bootstrapAuthorized:false,personalRuntime:true}。',
    impact: '个人运行时可初始化。',
    evidence: [{ path: ev('matrix-cross.json'), note: 'anon.auth.config.local 200' }]
  },
  {
    id: 'R-UI01', area: 'round3/recheck', severity: 'P3', status: 'pass',
    title: 'UI-01 已修复：/login 渲染真实登录表单',
    expected: '匿名 /login 200 且有表单。',
    observed: 'Playwright 打开 /login 显示工作邮箱/密码/登录按钮，无 502。',
    impact: '登录入口可用。',
    evidence: [{ path: ev('screens/ui-r4-login.png'), note: '登录表单截图' }]
  },
  {
    id: 'R-UI02', area: 'round3/recheck', severity: 'P3', status: 'pass',
    title: 'UI-02 已修复：工作台壳与五个中心导航加载',
    expected: '登录后工作台不白屏，资源正常。',
    observed: '侧栏（平台首页/本体中心/数据中心/AI 中心/应用中心/共享配置）与工作区正常渲染。',
    impact: '工作台可用。',
    evidence: [{ path: ev('screens/ui-r4-workbench-initial.png'), note: '工作台壳截图' }]
  },
  {
    id: 'R-UI04', area: 'round3/recheck', severity: 'P3', status: 'pass',
    title: 'UI-04 已修复：知识来源页正常列出 4 个文档',
    expected: '知识来源页无 400，文档可读。',
    observed: 'AI 中心知识库页列出 4 个文档，无 INVALID 横幅；pageSize=50 API 200，100 仍 422 但前端已不再发 100。',
    impact: '知识来源可见。',
    evidence: [{ path: ev('screens/ui-r4-knowledge-sources.png'), note: '知识来源页截图' }, { path: ev('matrix-fix.json'), note: 'UI04 pageSize 50→200 / 100→422' }]
  },
  {
    id: 'R-UI05', area: 'round3/recheck', severity: 'P3', status: 'pass',
    title: 'UI-05 已修复：数据目录业务关联列显示真实关联与 2 项问题',
    expected: '业务关联列不再 INVALID_DATA_MAPPING_RESPONSE。',
    observed: '目录页该列显示“2 项问题 / object-excel-demo-workshop-1015”；mapping context 200（131 sources）。',
    impact: '目录关联可读。',
    evidence: [{ path: ev('screens/ui-r4-catalog2.png'), note: '目录业务关联列' }, { path: ev('matrix-fix.json'), note: 'UI05 context 200 sources 131' }]
  }
];

const chains = [
  { id: 'CHAIN-1', name: '数据资产导入 → 数据集/字段映射 → 语义对象', result: 'pass', steps: [
    { label: 'import CSV', status: '200', evidence: ev('chain-01-import.json') },
    { label: 'asset rows', status: '3/3', evidence: ev('chain-01-import.json') },
    { label: 'mapping check+apply', status: '200 committed rev1', evidence: ev('chain-03-mapping.json') },
    { label: 'semantic read', status: '200 total 3', evidence: ev('chain-04-visibility.json') }
  ] },
  { id: 'CHAIN-2', name: '本体草稿 → 发布 → published 查询/聚合', result: 'pass-with-boundary', steps: [
    { label: 'draft publish', status: '200 committed rev7', evidence: ev('publish-object-r4.json') },
    { label: 'rollback', status: '200 rev6 digest restored', evidence: ev('publish-object-r4.json') },
    { label: 'published partner 1.1', status: '200 rows 3', evidence: ev('final-state.json') },
    { label: 'active-source release', status: 'rejected SOURCE_NOT_DRAFT', evidence: ev('chain-06-release.json') }
  ] },
  { id: 'CHAIN-3', name: '数据服务 → 消费方审批 → 调用/幂等/退订', result: 'pass', steps: [
    { label: 'create/publish', status: '200', evidence: ev('chain-05b-service.json') },
    { label: 'pending invoke', status: '403', evidence: ev('chain-05-service.json') },
    { label: 'approved invoke', status: '200 rowCount 3', evidence: ev('chain-05-service.json') },
    { label: 'replay same invocation', status: '200 same id', evidence: ev('chain-05b-service.json') },
    { label: 'retire/afterRetire', status: '200/410', evidence: ev('chain-05-service.json') }
  ] },
  { id: 'CHAIN-4', name: '应用提案 → 确认 → 执行 → 补偿（含 policy gate）', result: 'pass', steps: [
    { label: 'create/read', status: 'pending', evidence: ev('chain-08-rest.json') },
    { label: 'confirm/execute', status: 'confirmed/succeeded', evidence: ev('chain-08-rest.json') },
    { label: 'compensate', status: 'compensated', evidence: ev('chain-08-rest.json') },
    { label: 'policy off/on', status: '403 gate / active rev366', evidence: ev('policy-restore.json') }
  ] },
  { id: 'CHAIN-5', name: '知识来源接入 → 检索 → 组合检索', result: 'pass', steps: [
    { label: 'ingest', status: '200 chunks 2', evidence: ev('chain-08-rest.json') },
    { label: 'replay', status: '200 reused', evidence: ev('chain-08-rest.json') },
    { label: 'search/combined', status: '1 / 3 hits', evidence: ev('chain-08-rest.json') }
  ] }
];

const summary = { total: findings.length, pass: 0, fail: 0, blocked: 0, p0: 0, p1: 0, p2: 0, p3: 0 };
for (const f of findings) {
  summary[f.status] += 1;
  if (f.status !== 'pass') summary[f.severity.toLowerCase()] += 1;
}

const report = { generatedAt: now, environment: {
  base: 'http://127.0.0.1:3103', api: 'http://127.0.0.1:3104', account: '0c70afbb-ec57-4b6e-ae1a-ad77a12aec4e',
  revision: '0fbdaf69f455e48c19239d37bf51dcc15db4dbef', runtime: 'uncommitted round4 fixes in working tree; verified against running build (do not restart)',
  activeModel: 'local-ontology snapshot-5 revision 6 digest 111e64f0cd5368dfbc3dd079f9031809a15612ea4959cdbe729f928c4a5496ee',
  note: '所有写操作使用 r4c- 前缀；未改源码、未删数据；共享策略已恢复 active（revision 366）。'
}, summary, chains, findings };

writeFileSync(join(round4, 'agent-cross.json'), JSON.stringify(report, null, 2));

const sevOrder = { P0: 0, P1: 1, P2: 2, P3: 3 };
const fails = findings.filter(f => f.status === 'fail').sort((a, b) => sevOrder[a.severity] - sevOrder[b.severity]);
const blocked = findings.filter(f => f.status === 'blocked');
const passes = findings.filter(f => f.status === 'pass');
const esc = s => String(s).replace(/\|/g, '\\|');
const md = [];
md.push('# Round 4 · 跨中心/端到端验收（verify4-cross）', '');
md.push(`生成时间：${now}`, '');
md.push(`环境：\`${report.environment.base}\`（网关）/ \`${report.environment.api}\`（后端）；运行版本 \`${report.environment.revision}\`（工作树含未提交 round4 修复）。账号 \`${report.environment.account}\`。`, '');
md.push('**结论：本轮实测未发现 P0；P1 仍 5 项，集中在五中心一致性与两个 UI 入口。**', '');
md.push('## Summary', '', '| total | pass | fail | blocked | P0 | P1 | P2 | P3 |', '| --- | --- | --- | --- | --- | --- | --- | --- |', `| ${summary.total} | ${summary.pass} | ${summary.fail} | ${summary.blocked} | ${summary.p0} | ${summary.p1} | ${summary.p2} | ${summary.p3} |`, '');
md.push('## 业务链路（实测）', '', '| 链路 | 结果 | 关键证据 |', '| --- | --- | --- |');
for (const c of chains) md.push(`| ${esc(c.name)} | ${c.result} | ${c.steps.map(s => `${s.label}=${s.status}`).join('；')} |`);
md.push('', '### 链路细节', '');
for (const c of chains) { md.push(`**${c.id} · ${c.name}**`, ''); for (const s of c.steps) md.push(`- ${s.label} → \`${s.status}\`（\`${s.evidence}\`）`); md.push(''); }
md.push('## 仍失败项（按严重级）', '');
for (const f of fails) {
  md.push(`### ${f.severity} · ${f.id} · ${f.title}`, '');
  md.push(`- 期望：${f.expected}`, `- 实测：${f.observed}`, `- 影响：${f.impact}`, '- 证据：');
  for (const e of f.evidence) md.push(`  - \`${e.path}\` — ${e.note}`);
  md.push('');
}
md.push('## Blocked（无法在本地闭环）', '');
for (const f of blocked) { md.push(`### ${f.severity} · ${f.id} · ${f.title}`, '', `- 期望：${f.expected}`, `- 实测/原因：${f.observed}`, `- 证据：\`${f.evidence[0].path}\` — ${f.evidence[0].note}`, ''); }
md.push('## 通过项（摘要）', '', '| id | 条目 | 证据 |', '| --- | --- | --- |');
for (const f of passes) md.push(`| ${f.id} | ${esc(f.title)} | \`${f.evidence[0].path}\` |`);
md.push('', '## round3 逐项复验', '', '| 项 | 结论 | 说明 |', '| --- | --- | --- |');
const rmap = [
  ['F01', 'fixed', '网关 /auth/config 200，bootstrapRequired=false（R-F01）'],
  ['F02', 'still fail', 'APPLICATION_APP_STALE，摘要漂移 4fa7… vs 602c…（X-F02）'],
  ['F03', 'blocked', '本地无 bootstrapEmail；生产旧构建不可达（X-F03）'],
  ['F04', 'partial / fail', '深链 303→200 但只渲染选择工作区（X-F04）'],
  ['F05', 'still fail', 'published 1.0 422 STATE_IDENTITY_DUPLICATE（X-F05）'],
  ['F06', 'blocked', '本轮未复测模型保存上限（X-F06）'],
  ['F07', 'still fail', 'partner 语义投影 0 vs published 3（X-F07）'],
  ['F08', 'still fail', '缺 CSP/HSTS/XFO（X-F08）'],
  ['F09', 'partial', '登录 14 路未限流；导入/服务 429 无 Retry-After（X-429）'],
  ['F10', 'still fail', '登出 415/405 无 Allow（X-F10）'],
  ['F11', 'blocked', 'HSTS 需生产 HTTPS（X-F11）'],
  ['UI-01', 'fixed', '/login 表单可用（R-UI01）'],
  ['UI-02', 'fixed', '工作台壳与导航正常（R-UI02）'],
  ['UI-03', 'still fail', 'dsh-version 404 + 前端漏账号头（X-UI03）'],
  ['UI-04', 'fixed', '知识来源 4 文档（R-UI04）'],
  ['UI-05', 'fixed', '业务关联列真实显示（R-UI05）'],
  ['UI-06', 'still fail', 'INVALID_SEMANTIC_RESPONSE 稳定复现（X-UI06）'],
  ['UI-07/08/09', 'blocked', '本轮未复测（X-UI07/08/09）']
];
for (const [k, v, n] of rmap) md.push(`| ${k} | ${v} | ${n} |`);
md.push('', '## 安全/并发/负向矩阵', '', '| 类别 | 结果 |', '| --- | --- |');
md.push('| 未登录 | 401 UNAUTHORIZED（S-01） |');
md.push('| 缺/错账号头 | 409 ACCOUNT_CHANGED（S-02/03） |');
md.push('| 跨源 | evil Origin 403 无 ACAO；预检 401 无 ACAO（S-04） |');
md.push('| 直连后端 | 401 宿主边界（S-06） |');
md.push('| 敏感字段 | 无密钥/存储路径（S-05） |');
md.push('| 并发读 | 16 路全 200（K-01） |');
md.push('| 并发导入 | 同 requestId 收敛 1 资产；6×429 无 Retry-After（K-02/X-429） |');
md.push('| 负向 | 404/400/413/405/422 全部符合（N-01..06） |');
md.push('', '## 证据索引', '', '- 交付 JSON：`verification/prod-crosscheck-20261127/round4/agent-cross.json`', '- 链路脚本：`evidence-cross4/chain-01-import.mjs` … `chain-08-rest.mjs`', '- 矩阵：`evidence-cross4/matrix-cross.mjs` / `matrix-fix.mjs` / `concurrency-import.mjs`', '- UI：`evidence-cross4/ui-round4.mjs`、`ui-flags-net.mjs`、`ui-objects-net.mjs`，截图 `evidence-cross4/screens/`', '- 最终状态快照：`evidence-cross4/final-state.json`、`aggregate-verify.json`、`policy-restore.json`', '');
writeFileSync(join(round4, 'agent-cross.md'), md.join('\n'));
console.log(JSON.stringify({ total: summary.total, pass: summary.pass, fail: summary.fail, blocked: summary.blocked, p0: summary.p0, p1: summary.p1, p2: summary.p2, p3: summary.p3 }));
