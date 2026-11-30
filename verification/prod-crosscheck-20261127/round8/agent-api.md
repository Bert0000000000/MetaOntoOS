# Round 8 · 独立 API 回归复测（3103 网关 + 3104 直连）

- 生成时间：2026-11-30T03:23:44.661Z
- HEAD：`1299f5daba58bef1c96d07677c226d1ed94f126e`
- 运行版本：`c33a3314cf26bd60848adeeda570ccd5d51eb03f`（落后一个提交，0a447607 未构建）
- 账号：`0c70af***4e`（principalId local-operator）

## 汇总：total 39 · pass 37 · fail 0 · blocked 2（p0 5 / p1 22 / p2 6 / p3 6）

| id | 检查 | 结果 | 级别 | 证据 |
| --- | --- | --- | --- | --- |
| C01 | auth-config 200 且响应不含 bootstrapEmail | pass | p1 | {"durationMs":51,"status":200,"mode":"account","bootstrapRequired":false,"keys":["mode","bootstrapRequired","bootstrapAuthorized","personalRuntime"],"noBootstrapEmail":true} |
| C02 | auth/session 200（dev-login 建立会话） | pass | p1 | {"durationMs":0,"status":200,"principalId":"local-operator","accountMasked":"0c70af***4e","emailMasked":"admin@***om","expiresAt":"2026-12-01T03:23:27.066Z","capabilities":{"dshAdmin":true}} |
| C03 | GET /workbench 200（已登录） | pass | p1 | {"durationMs":317,"status":200,"htmlBytes":49316,"hasAppBundle":true} |
| C04 | 匿名 GET /workbench 重定向到 /login | pass | p2 | {"durationMs":1,"status":303,"location":"/login?reason=session-expired"} |
| C05 | 工作台深链 ?panel=metaontoos-home 可达（HTTP 层） | pass | p3 | {"durationMs":100,"status":200,"htmlBytes":49316,"note":"panel 由客户端解析，服务端统一回 200 shell"} |
| C06 | /workbench 安全头 XFO/CSP/HSTS | pass | p1 | {"durationMs":101,"status":200,"xFrameOptions":"SAMEORIGIN","csp":"frame-ancestors 'self'","hsts":"max-age=31536000"} |
| C07 | API 安全头 XFO/CSP/HSTS + 语义版本头 | pass | p1 | {"durationMs":262,"status":200,"xFrameOptions":"SAMEORIGIN","csp":"frame-ancestors 'self'","hsts":"max-age=31536000","cacheControl":"no-store","apiVersion":"1"} |
| C08 | dsh-runtime 仅带 Cookie（无 account-match）200 且 applied==published | pass | p1 | {"durationMs":113,"status":200,"publishedVersion":44,"appliedVersion":44,"resolution":"applied","scope":"new-sessions","flags":["plan","goal","subagents","agentTeams","mcp","webSearch","webFetch","fileEditing","shell","backgroundJobs","sessionLog"]} |
| C09 | dsh-version 仅带 Cookie 200 且 current 非空 | pass | p2 | {"durationMs":107,"status":200,"current":"0.2.3-alpha.2","packageName":"@deepseek-ai/dsh","registry":"npm"} |
| C10 | 匿名 dsh-runtime 401 | pass | p1 | {"durationMs":1,"status":401,"body":{"code":"UNAUTHORIZED","message":"登录状态已过期，请重新登录后继续。"}} |
| C11 | semantic-data-api/status 200 state=ready | pass | p1 | {"durationMs":254,"status":200,"engine":"neo4j","state":"ready"} |
| C12 | semantic-data-api/catalog 200 且存在 workspaceActive 模型 | pass | p2 | {"durationMs":385,"status":200,"models":8,"workspaceActive":{"modelId":"local-ontology","version":"snapshot-5","objectTypes":34},"dataRevision":"71"} |
| C13 | semantic-data-api/objects?typeId=<#85 类型> 合理 total | pass | p1 | {"durationMs":315,"status":200,"total":1203,"returned":5,"pageSize":5,"dataRevision":"71"} |
| C14 | mapping/coverage 返回 {items:[...]} 且含真实 assetId | pass | p1 | {"durationMs":241,"status":200,"envelope":["items"],"items":1,"first":{"assetIdMasked":"9cf9ae***Sm","typeId":"object-excel-demo-workshop-1015","status":"blocked","issueCount":2}} |
| C15 | modeling/registration-context 200 且包含工作模型对象 | pass | p1 | {"durationMs":357,"status":200,"workspaceRevision":28,"modelVersion":"auto-23","source":"internal-draft","objectCount":41} |
| C16 | ontology-api/objects/query 200（draft 工作模型，complete=true） | pass | p1 | {"durationMs":0,"status":200,"objectId":"object-excel-demo-device-1015","totalRows":3,"matchingCount":3,"complete":true,"fields":6,"pageSize":1} |
| C17 | ontology-api/objects/query 带过滤 200 且匹配数正确 | pass | p1 | {"durationMs":358,"status":200,"filter":{"propertyId":"property-excel-demo-device-1015-code","key":"device_code","op":"eq","value":"DEMO-E***01"},"matchingCount":1,"totalRows":3,"complete":true} |
| C18 | 度量查询未知 measure → 404 MEASURE_NOT_FOUND（错误映射） | pass | p3 | {"durationMs":400,"status":404,"code":"MEASURE_NOT_FOUND"} |
| C19 | data-api/services 列表 200 | pass | p2 | {"durationMs":242,"status":200,"total":14,"published":7} |
| C20 | data-api/services/:id 详情 200（published） | pass | p3 | {"durationMs":449,"status":200,"serviceStatus":"published","revision":1,"sourceKind":"semantic","typeId":"object-2e18def6-79d7-4457-891b-c91e379fd1f8","invocationCount":7} |
| C21 | data-api/assets 列表 200 | pass | p3 | {"durationMs":692,"status":200,"items":25,"realAsset":{"idMasked":"9cf9ae***Sm","rowCount":3,"sheet":"演示设备台账"}} |
| C22 | assets 列表拒绝不支持的 pageSize（400） | pass | p3 | {"durationMs":41,"status":400,"message":"查询参数无效。"} |
| C23 | 伪造 account-match 经网关对象查询 → 409 ACCOUNT_CHANGED | pass | p0 | {"durationMs":175,"status":409,"code":"ACCOUNT_CHANGED","message":"账号已切换，请重新加载个人工作台。"} |
| C24 | 伪造 account-match 经网关度量查询 → 409 | pass | p0 | {"durationMs":217,"status":409,"code":"ACCOUNT_CHANGED"} |
| C25 | 缺少 account-match 经网关业务查询 → 409 | pass | p0 | {"durationMs":110,"status":409,"code":"ACCOUNT_CHANGED"} |
| C26 | 直连 3104 无 Bearer → 401（宿主令牌边界） | pass | p1 | {"durationMs":64,"health":200,"protectedStatus":401,"code":"UNAUTHORIZED"} |
| C27 | 直连 3104 伪造 account-match 对象查询 → 422 CALLER_IDENTITY_FORBIDDEN | pass | p0 | {"durationMs":154,"status":422,"code":"CALLER_IDENTITY_FORBIDDEN","message":"请求声明的账号与当前会话不一致。"} |
| C28 | 直连 3104 伪造 account-match 度量查询 → 422 | pass | p0 | {"durationMs":166,"status":422,"code":"CALLER_IDENTITY_FORBIDDEN"} |
| C29 | saveModel 300KiB 无效信封 → 422（通过 4MiB 尺寸门，未执行） | pass | p1 | {"durationMs":111,"status":422,"code":"INVALID_REQUEST","bodyBytes":307307,"note":"信封多一个键，结构校验拒绝，未进入 saveModel 执行"} |
| C30 | saveModel 接近 4MiB（4MiB-64KiB）→ 422（近上限可入） | pass | p1 | {"durationMs":133,"status":422,"code":"INVALID_REQUEST","bodyBytes":4128775} |
| C31 | saveModel 超过 4MiB → 413 | pass | p1 | {"durationMs":13,"status":413,"code":"INVALID_REQUEST","bodyBytes":4202603} |
| C32 | 非 saveModel 300KiB → 413 REQUEST_TOO_LARGE | pass | p1 | {"durationMs":2,"status":413,"code":"REQUEST_TOO_LARGE","bodyBytes":307307} |
| C33 | 认证失败限流：第 9 次 429 且 Retry-After 为正整数 | pass | p1 | {"durationMs":143,"sequence":[401,401,401,401,401,401,401,401,429],"retryAfter":"60","retryAfterInt":60,"tenth":429,"code":"RATE_LIMITED","emailMasked":"round8***id"} |
| C34 | 限流按账号隔离：另一个邮箱仍返回 401 | pass | p2 | {"durationMs":21,"status":401,"code":"UNAUTHORIZED"} |
| C35 | #85 既有 1200 行数据带过滤：scanned>=1200 且 complete=true | pass | p1 | {"durationMs":10239,"status":200,"serviceId":"39f890e0-24a6-47af-b211-3c0bf90be885","consumerId":"cross7-big-operator","scanned":1203,"total":300,"totalPages":60,"complete":true,"rows":5,"invocationIdMasked":"e8f061***14"} |
| C36 | 运行版本与 HEAD 一致（0a447607 已构建上线） | blocked | p1 | {"durationMs":335,"message":"本地实例运行 c33a3314cf26bd60848adeeda570ccd5d51eb03f（c33a3314），HEAD 为 1299f5daba58bef1c96d07677c226d1ed94f126e（含 0a447607），服务端 bundle 无 metaontoos-home 标记=false；重启改变运行版本，按约定未执行"} |
| C37 | 工作台首页路由修复在运行产物中可见（metaontoos-home） | blocked | p1 | {"durationMs":106,"message":"运行中客户端 bundle 不含 metaontoos-home（0a447607 未构建），无法在线验证 UI 修复"} |
| C38 | 未知网关路径 → 404 | pass | p3 | {"durationMs":1,"status":404} |
| C39 | 回归后会话仍有效（速率限制未波及已登录会话） | pass | p2 | {"durationMs":123,"status":200,"accountMasked":"0c70af***4e"} |

## Findings

- **P1 · blocked · C36** 运行版本与 HEAD 一致（0a447607 已构建上线） —— 本地实例运行 c33a3314cf26bd60848adeeda570ccd5d51eb03f（c33a3314），HEAD 为 1299f5daba58bef1c96d07677c226d1ed94f126e（含 0a447607），服务端 bundle 无 metaontoos-home 标记=false；重启改变运行版本，按约定未执行
- **P1 · blocked · C37** 工作台首页路由修复在运行产物中可见（metaontoos-home） —— 运行中客户端 bundle 不含 metaontoos-home（0a447607 未构建），无法在线验证 UI 修复

## 缺口说明

- #85 使用既有数据服务 `39f890e0-24a6-47af-b211-3c0bf90be885`（typeId `object-2e18def6-…`，共 1203 行），未自造数据。
- 4MiB 用例均使用结构非法信封（多一个键），不会进入 saveModel 执行；不改 active 模型。
- 限流用例使用一次性 `@example.invalid` 邮箱，未触达真实账号。
- 未运行全量单测；未重启服务；未访问生产 192.144.136.178。

## 口径说明（与任务书条目的对应）

- **伪造 account-match 的 422**：网关 `personal-runtime-gateway.mjs:93-99` 在转发前按 `matchRequired` 校验并 L219-221 删除该头，因此经 3103 只可能得到 **409 `ACCOUNT_CHANGED`**（C23/C24/C25，同样安全地拒绝）；真正的 **422 `CALLER_IDENTITY_FORBIDDEN`** 在绕过网关直连 3104 时由 `app.ts assertAccountMatch` 返回（C27/C28）。两层均未放行，任务书第 9 条的 422 在后端边界成立。
- **saveModel 4MiB 边界**：C29（300KiB 无效信封）与 C30（4MiB−64KiB 无效信封）均为 422 `INVALID_REQUEST`，证明 4MiB 路由限额放行、且结构校验先于执行；C31（4MiB+8KiB）为 413（Fastify 路由 bodyLimit 拒绝，Nest 映射为 `INVALID_REQUEST`，HTTP 语义仍为 413）；C32（非 saveModel 300KiB）为 413 `REQUEST_TOO_LARGE`。全部用「多一个键」的非法信封，任何请求都不可能进入 saveModel 执行。
- **C36/C37 blocked 的原因**：本地 3103/3104 运行的是 `c33a3314`，HEAD `1299f5da` 多出的 `0a447607` 只改客户端产物；服务端仍提供旧 bundle（`/assets/index-BtxxnGTn.js`，1,188,780B，无 `metaontoos-home` 标记）。按「默认不要重启固定实例」约定未执行 `dev:restart`，因此 UI 修复的在线行为未验证，需 owner 决定是否重启后补测。
- 安全头与 #85 均为运行中真实实例；#85 用例 `pagination.scanned=1203, total=300, complete=true`，证明 c33a3314 的多页扫描修复在生产等价路径上生效。
