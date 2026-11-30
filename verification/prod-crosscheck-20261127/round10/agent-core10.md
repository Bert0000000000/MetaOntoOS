# round10 本地只读回归验收 — 核心面（agent verify10-core）

生成时间：2026-11-30T07:23:43.734Z　源码 HEAD：`fd5756410eac8075b1f456771e345a7a19552cab`　实例：3103/3104（14:42 启动，runningRevision `ede4f620577fc49d63c5dbf627998a546e6e8e54`）

## 结论

- 检查 **108** 项，通过 **108**，失败 **0**，blocked **0**；P0 **0** / P1 **0** / P2 **1** / P3 **8**。
- #109：`GET /shared-api/history?limit=5` → **200**；`limit=0`、`limit=5&workspace=x` → **400**；`POST /shared-api/evaluate` + `amount:-1` → **200 / decision:deny / access:false**（未出现 422，无需 blocked）。
- 鉴权负向全部符合：无 Cookie→401、错误/缺失 account-match→409、跨源/缺 Origin→403；响应不写 Set-Cookie。
- 运行版本：源码 HEAD 为 **fd575641**；实例以 tsx 直接跑工作树源码（行为含该修复），但 `dev:status.runningRevision` 仍为 `ede4f620`——元数据陈旧，见 F2。

## 覆盖面（按套件）

| 套件 | 检查 | 覆盖 |
| --- | --- | --- |
| fix109 | 20 | history 参数边界、evaluate amount 边界/deny/allow/confirm、跨源/身份头 |
| shared | 22 | state 与参数校验、settings/identity、历史 |
| ontology | 17 | kernel models/active、catalog/status、archive、registration-context、退役/校验负向 |
| application | 21 | 应用列表/详情、提案列表/详情、capability、四类 409 门禁、路径/方法/Origin/身份头 |
| knowledge/AI/dsh | 12 | knowledge 5、employees 4、credentials 1、resources/runs 0、dsh-runtime v44、dsh-version |
| auth 负向 | 16 | 401/409/403/415/422、无 Set-Cookie、account-match 设计差异 |
| 并发可用性 | 27 请求 | 3 轮 × 9 并发读，0 失败 |

## Findings

### F1 · P2 · 个人运行时（personal runtime）在首轮冷探测中出现一次瞬时可恢复故障：503 PERSONAL_RUNTIME_UNAVAILABLE 后连续 3 次连接失败，立即重试即恢复

首轮 ontology 探针（2026-11-30 07:03 窗口）GET /metaontoos-platform/ontology-kernel-api/models 返回 503 {"code":"PERSONAL_RUNTIME_UNAVAILABLE","message":"个人运行环境暂时不可用，稍后重试即可；当前输入仍保留。"}，随后 3 个并发请求 fetch failed（status 0），重试后全部 200（0.7–1.3s）。api.log 同一时间窗 2026-11-30T07:00:23Z 记录 POST /api/auth/dev-session → 503 IDENTITY_PROVIDER_UNAVAILABLE。之后 27 次并发读（3 轮 × 9 请求）0 失败，未能复现。无错误数据、无鉴权绕过；网关（personal-runtime-gateway.mjs:143 及 330）自身会将上游失败映射为 503 PERSONAL_RUNTIME_UNAVAILABLE，业务宿主无自动重试。原始响应体所在的首跑 c-ontology.json 已被修正后的重跑覆盖，仅控制台输出文字保留。

- 证据：`probe run log 07:03 (console)`、`D:\Hermes\Runtime\MetaOntoOS\development\api.log 2026-11-30T07:00:23Z`、`d-concurrency.json (27/27 200, drift=0)`
- 建议：验收口径可接受（可重试、无数据错误）；若要在生产纳入 SLO，需要给业务宿主/网关增加一次幂等自动重试并区分 503 语义，或在 runbook 中记录该窗口。

### F2 · P3 · dev:status 的 runningRevision（ede4f620）落后于 currentRevision（fd575641）；运行实例并非该提交触发重启，而是 tsx 直跑工作树源码

npm run dev:status 显示 currentRevision=fd5756410eac8075b1f456771e345a7a19552cab、runningRevision=ede4f620577fc49d63c5dbf627998a546e6e8e54；3103/3104 进程均在 2026-11-30T14:42 启动，而 fd575641 于 14:49 提交（started-before-commit）。因为实例用 tsx 从工作树加载源码，运行行为已经包含 fd575641 的修复（#109 的 history 400、evaluate deny 均按新行为通过验证）。运行元数据/回执版本是陈旧值，不能作为“运行版本=fd575641”的机器证据。

- 证据：`dev:status JSON`、`git rev-parse HEAD`、`process start times 14:42:53/14:42:58`、`#109 behavior verified 200/400 & deny`
- 建议：对外汇报请写成“源码 HEAD fd575641 + 以工作树源码运行的实例（runningRevision 元数据陈旧）”，或执行一次 dev:restart 让 runningRevision 更新（本轮任务禁止重启）。

### F3 · P3 · GET /metaontoos-platform/dsh-version 语义是官方 dsh 包版本，不含仓库 commit；无法用它确认 fd575641

返回 {current:"0.2.3-alpha.2",packageName:"@deepseek-ai/dsh",status:"current",official:[latest 0.2.0-rc.2,next 0.2.1-rc.2,alpha 0.2.1-alpha.5],recommended:alpha 0.2.1-alpha.5,updateAvailable:false,autoCheck:{enabled:false,...}}；仓库提交确认只能走 dev:status / git HEAD。查询串 ?x=1 → 400 版本检查参数无效；POST 是 autoCheck 设置端点，{} → 422（本轮未做有效设置写入）。

- 证据：`D10-M10`、`D10-M11`、`D10-M12`
- 建议：验收报告里把 dsh-version 与仓库版本分开表述；如需机器可核的 commit，应新增只读 build 端点或在实例状态里带 revision（另立任务）。

### F4 · P3 · POST /shared-api/evaluate 对空对象 {} 返回 200 deny，而不是 422；必填字段缺失被宽松处理

实测 body={} → 200 {decision:"deny",access:false}。同样，amount:"1"（字符串）、amount:-0.5 均 deny/access:false（非 422）；历史端点对非法参数严格 400，evaluate 相对宽松。安全方向正确（失败关闭），但契约严格度低于其他写/查询路径。

- 证据：`D10 (a-fix109.json) empty-body probe`
- 建议：若契约要求必填，补 422 校验；若有意宽松，写入契约文档避免下游误判。

### F5 · P3 · authorizationRevision / dataRevision 以字符串返回（"374"/"80"），shared state 与 kernel models 的 revision 为数字，客户端需容错

GET /semantic-data-api/catalog → authorizationRevision:"374"、dataRevision:"80"；GET /shared-api/state → revision:374（数字）。数值一致，类型不一致；验收断言已按数值比较通过。

- 证据：`D10-K3`、`D10-K5(shared state)`
- 建议：统一为数字，或在前端契约中显式声明 string 类型；属兼容性技术债。

### F6 · P3 · GET /ontology-api/drafts?status=… 的过滤被接受但被后端忽略（任何 status 值都返回全量 13 条）

?status=draft 与 ?status=zzz 均返回 13 条（draft/removed/completed 混合）；宿主 ontology-api-host.mjs archiveFilters 只做参数形状放行，注释说明后端不按值过滤，页面自身取 /drafts 全量。属“宽容放行”而非越权：GET 读、数据未泄露给无权者。

- 证据：`D10-A2`、`D10-A3`、`D10-A3b`
- 建议：要么后端实现过滤并补测试，要么在契约里删除该参数；当前文档/实现/宿主三处语义不一致，建议记录为已知宽松点。

### F7 · P3 · 调用方身份头（x-workspace-*）在中央网关以 400 拒绝，而应用宿主契约声明 422 —— 同一 code 两种状态码

POST /application-api/proposals/list 带 x-workspace-id: tamper → 400 {"code":"CALLER_IDENTITY_FORBIDDEN"}；personal-runtime-gateway.mjs:70 trust() 先于 application-api-host.mjs:28 的 422 生效。拒绝有效、无旁路，但状态码与契约/前端分支不一致。

- 证据：`D10-APP14`、`D10-APP19 (no mutation)`、`personal-runtime-gateway.mjs:70`
- 建议：统一 422（或让应用契约接受 400），并让前端错误分支同时覆盖两种；属契约漂移。

### F8 · P3 · 各宿主鉴权/错误码风格不一致：shared 的 403 只有 message 无 code，且不拒绝 x-metaontoos-workspace/operator 身份头；application 拒绝并带 code

shared-api 跨源 POST → 403 {"message":"仅允许当前工作台的同源操作。"}（无 code）；application 同名错误 → 403 {"code":"UNTRUSTED_ORIGIN",...}。shared 宿主对 x-metaontoos-workspace/x-metaontoos-operator 头仍返回 200（网关未拦截这些名字、宿主也未拒绝），application 宿主会把 x-workspace 类头判为 CALLER_IDENTITY_FORBIDDEN（网关先以 400 拒）。数据未被越权访问（shared 的授权由后端按会话主体判定），但接口行为不统一。

- 证据：`D10-S4`、`D10-S5`、`D10-S9`、`D10-APP14`
- 建议：统一拒绝身份头的正则（含 x-metaontoos-*）与错误体结构；或在网关层统一拦截并返回固定 code。

### F9 · P3 · dsh-version / dsh-runtime 不校验 x-metaontoos-account-match（有意设计），而业务 API 会 409 ACCOUNT_CHANGED

错误 account-match 下 GET /dsh-version、GET /dsh-runtime 仍 200；GET /knowledge-api/documents 同条件 409 ACCOUNT_CHANGED。源码 personal-runtime-gateway.mjs:233-243 注释 #92 UI-03 说明官方设置页不带该头，故实例状态面板只做会话绑定。属有意差异，建议在契约文档中显式写明，避免验收误判为缺口。

- 证据：`D10-S11`、`D10-S11b`、`D10-S11c`
- 建议：文档化该例外；不视为缺陷。

## 边界与说明

- 所有写路径探针只使用故意陈旧的 revision/digest/idempotencyKey，命中 409/422 分支后无业务写入；应用详情在探针结束后复读仍 published/revision=1（D10-APP19）。
- evaluate 的 live 合法主体/资源已构造成功（subjectId=local-operator、resourceId=application、amount=-1），结果为 deny/false；无需按 blocked 标注。
- c-ontology.json 为修正断言后的重跑结果；首跑瞬时 503 的原始 body 已被覆盖，仅文字证据保留（见 F1）。
- dsh-version 不是 commit 端点；运行版本结论见 F2：源码 HEAD fd575641，实例以工作树源码运行，元数据 runningRevision 陈旧。
- 本轮未重启、未改源码、未改数据库、未触生产。

## 证据

全部在 `D:\Hermes\Workspace\10_Projects\MetaPlatform-Ontology\verification\prod-crosscheck-20261127\round10\evidence-core10`：`a-fix109.json`、`b-shared.json`、`c-ontology.json`、`d-concurrency.json`、`e-app-misc-auth.json`、`discover.json`、`discover-extract.json`、`scratch.json`、`scratch2.json`；探针 `probe-core10-fix109.mjs`、`probe-core10-shared.mjs`、`probe-core10-ontology.mjs`、`probe-core10-concurrency.mjs`、`probe-core10-app-misc-auth.mjs`。
