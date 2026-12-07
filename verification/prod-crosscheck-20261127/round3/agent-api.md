# Round3 API/契约复测（agent: verify-api）

- 日期：2026-11-30（本地时区）
- 站点：UI `http://127.0.0.1:3103` / API `http://127.0.0.1:3104`
- 运行版本：`0fbdaf69f455e48c19239d37bf51dcc15db4dbef`（含未提交修复工作树）
- 方式：只读为主；写操作仅幂等 `POST /api/data/notifications/read-all` 与**会被拒绝**的负向语义命令探测；active 模型前后均为 `revision=6 / version=snapshot-5`，未改定义、未删数据
- 生产 #91：按指令**未访问**，不猜密码，留作 blocked

## 0 结论

| 指标 | 数值 |
| --- | --- |
| 执行检查点 | **175**（矩阵 151 + 认证生命周期 12 + 限流 6 + 补充 6） |
| 通过 | **172** |
| 失败 | **3**（2 个 `/auth/config` 用例 + 1 项读面一致性断言） |
| blocked（findings 口径） | **4** |
| findings | 13：P0 **0** · P1 **1** · P2 **2** · P3 **7** · blocked **3**（另 1 条 P2 标 `blocked:true`） |

一句话：**无 P0；1 个 P1（宿主 `/auth/config` 恒 502，登录页读不到配置）；关键修复 #84/#88/#90(后端)/#92/#93/#96/#97 实测生效；#95 本体已发布面 3 行通过，但语义投影读面为空（P2 一致性）；#85 因数据量 <1000 行无法完成正向验证（blocked）。**

判定口径：#91 只按“本地可复现的部分”判定；数据/验收状态导致的缺口单列 blocked，不混入代码失败。

## 1 环境与方法

| 项 | 值 |
| --- | --- |
| 登录 | `GET /metaontoos-platform/auth/dev-login` → 303 + `Set-Cookie: metaontoos_session=…`（HttpOnly; SameSite=Strict; Path=/; Max-Age=86400） |
| 会话 | account `0c70afbb-ec57-4b6e-ae1a-ad77a12aec4e`；`GET /auth/session` 200 |
| 身份头 | 3103 网关业务前缀需 `x-metaontoos-account-match: <session.user.id>`；缺失 → 409 `ACCOUNT_CHANGED` |
| 3104 直连 | `authorization: Bearer <backend-config.apiToken>`；无 token/错 token → 401 |
| 写方法 Origin | 均为 `http://127.0.0.1:3103`（跨源 → 403） |
| 限流 | 语义/内核面 120 次/60s 按 cookie 哈希分桶，超出 429 `RATE_LIMITED` + `Retry-After` |
| 体限 | objects/query 16 KiB；kernel 命令 256 KiB；saveModel 4 MiB；personal-ai 256 KiB；integration 16 KiB（imports 24 MiB） |
| 证据 | 每 case 原样落 `evidence-api/bodies/<case-id>.body.json|.headers.txt`；脚本输出 `results.json` 等 |

`evidence-api/raw/` 中会话 Cookie 值已按 `<redacted>` 处理（保留头形状），未写入任何 token/密码。

## 2 结果矩阵（矩阵 151 例）

| 领域 | 例数 | 通过 | 失败 | 覆盖 |
| --- | --- | --- | --- | --- |
| auth | 19 | 17 | 2 | session/匿名/坏 cookie、login 415/400/403/401/422、dev-login 303/400、未知 404、方法 405、3104 token 401×2、session 200、login 页 200、**config 502×2** |
| host 代理 | 17 | 17 | 0 | shared/data/ontology-kernel/semantic/knowledge/ai/application 代理、缺参 400、无 Origin 403、personal-ai 410、未知前缀 404、路径注入（plain/encoded/escape）、方法 405、`/config` 200、缺 account-match 409 |
| shared | 5 | 5 | 0 | state/history/parameters 422/commands 422×2 |
| data | 30 | 30 | 0 | assets/operations/governance/services(+consumers/404)、compute、metrics、columnar、integration（connectors/sources/datasets/schedules/runs/events/imports 422）、mapping（context/coverage 422/runs/checks 422）、notifications、metadata proposals、records 404 |
| ontology | 47 | 47 | 0 | archive 167KB、legacy 410、drafts(+query)、registration；objects/query published partner 3 行、inventory draft avg×2、filter、分页 1/2/7/8、filter 633、pageSize 101→422、bad mode/extra/identity/query-string→422、未知类型 404、非 JSON 415、超体 413；measures 404/422；kernel models/active/projection/命令负向；**#84/#96/#97 专项**；semantic 面 12 例 |
| application | 7 | 7 | 0 | apps/list、proposals/list、空体 422、身份头 400、未知 404×2、直连 3104 403 |
| knowledge | 5 | 5 | 0 | docs/search/combined/similar、空体 422 |
| ai | 6 | 6 | 0 | resources/employees/credentials（无 `sk-`）/runs、未知 404×2 |
| personal | 5 | 5 | 0 | config 200、缺头 422、不匹配 403、commands 422、credentials 路由 422 |
| contracts | 10 | 10 | 0 | `/health` 200（**无 `/api` 前缀**）、`/api/health` 404、metrics 200 text/plain、HSTS 缺失×2、nosniff（JSON 有/HTML 无）、未知路由 404、方法 404、未知宿主路由 404 |

补充 6 项：`conc.logins.16` PASS、`conc.reads.16` PASS、`cov.published.34` PASS、`cov.divergence.partner` **FAIL**、`cov.inventory.draft.633` PASS、`auth.config.backend` PASS。

## 3 认证矩阵

| 检查 | 请求 | 结果 |
| --- | --- | --- |
| dev-login | `GET /metaontoos-platform/auth/dev-login` | 303，`Location: http://127.0.0.1:3103/workbench`，下发 HttpOnly+SameSite=Strict Cookie |
| dev-login 参数 | `?next=1` | 400 |
| session | `GET /metaontoos-platform/auth/session`（带 Cookie） | 200，`user.id=0c70afbb…`，`expiresAt` ≈ +24h |
| 匿名 session | 同上去 Cookie | 401 |
| 坏 Cookie | `metaontoos_session=bogus` | 401 |
| 登录 | `POST /auth/login` 非 JSON | 415 |
| 登录 | 带 `x-operator` 头 | 400 `CALLER_IDENTITY_FORBIDDEN` |
| 登录 | 异源 Origin | 403 |
| 登录 | 错误凭据 | 401（不泄露账号是否存在） |
| 登录 | 错误形状 | 422 |
| 未知路径 / 方法 | `/auth/nope`；`PUT /auth/session` | 404 / 405 |
| 3104 直连 | 无 token / 错 token | 401 / 401（错 token invalid） |
| 生命周期（12/12） | dev-login → GET `/logout` → session → POST `/logout` → session → 再 dev-login | GET logout 303 到 `/login?reason=signed-out` 且 `metaontoos_session=; Max-Age=0`；两次 session 均 401；POST logout 200；再登录 303，session 200 |
| 限流（6/6） | 独立 cookie 连打 semantic/catalog | 前 120 次 200；第 121/122 次 **429 `RATE_LIMITED` + `Retry-After: 28`**；主会话桶不受影响 |
| **config（失败）** | `GET /metaontoos-platform/auth/config`（匿名/带 Cookie） | **502** `{"message":"账号服务响应无效，请重试。"}`；3104 直连为 200 `{"mode":"account","bootstrapRequired":false}` |

## 4 五中心读接口矩阵

| 中心/入口 | 接口 | 实测 |
| --- | --- | --- |
| 共享配置 | `GET /api/shared/state · /history` | 200，1.21 MB / history 200 |
| 数据中心 | `GET /api/data/assets` | 200，25 项 + pagination/summary/categories |
| 数据中心 | `services` / `governance` / `integration/runs` / `schedules` | 200（9 服务；governance coverage=null+PENDING；runs 20/页；schedules 空） |
| 数据中心 | `integration/connectors · datasets · events`；`mapping/context · runs`；`compute/definitions · metrics · columnar` | 全 200 |
| 本体中心 | `archive/model` · `drafts` · `modeling/registration-context` · `kernel/models/active` | 200（167 KB / 13 草稿 / 216 KB rev28 / rev6 snapshot-5, 34 类型） |
| 本体中心 | `POST objects/query`（published partner；draft inventory） | 200：partner `totalRows=3`；inventory draft `totalRows=633` |
| 本体中心 | `POST measures/query` | 404 `MEASURE_NOT_FOUND` / 422 `INVALID_MEASURE_QUERY`（负向） |
| 本体中心 | `GET /api/data/semantic/objects`（host 代理） | 200：partner 空、inventory 空、`dataRevision=65`、`pagination.total=0` |
| 应用中心 | `POST /api/application/apps/list · proposals/list`（经 3103） | 200 / 200；直连 3104 → 403 `APPLICATION_INGRESS_REQUIRED` |
| 知识 | `documents · search · similar · combined` | 全 200（4 篇） |
| AI | `resources`（空）· `employees`（4）· `credentials`（无 `sk-`）· `runs` | 全 200 |
| 个人 | `GET /api/personal-ai/config`（带 account-match） | 200；缺头 422；不匹配 403 |
| 宿主代理 | 白名单前缀（shared/data/ontology/ontology-kernel/semantic/knowledge/ai/application/personal-ai/recognition） | 全通；未知前缀 404；`personal-ai-api/config` 410（设计退役）；路径注入不跨前缀（归一化后落 auth 处理） |

## 5 关键修复逐项判定

| # | 修复点 | 判定 | 证据/说明 |
| --- | --- | --- | --- |
| #84 | 全量 inventory `avg` 不再 422（溢出） | **通过** | `onto.objects.inventory.avg.draft/multi` = 200，返回 `aggregates[0].value`（无 422/无 500）；`avg.published` = 404 `RELEASE_NOT_FOUND`（该类型未发布，正确） |
| #85 | 语义服务 >1000 行 / 过滤分页 | **部分 + blocked** | 本体草稿 633 行分页语义稳定：页 1/2/7/8 = 100/100/33/0，`totalRows=633` 恒定；过滤 `gte:0` 633；`pageSize=101`→422。但**没有任何类型 >1000 行**（published partner 3、语义投影 inventory 0），无法正向验证跨 1000 行稳定跨页；`>1000` 场景 blocked |
| #88 | 认证锁串行化 | **通过** | 16 路并发 dev-login 全 303，wall 1865 ms，p50 1449 ms，串行比 **1.0**（完全并行；round2 为 206→737 ms 串行） |
| #90 | 匿名 config 不含 bootstrapEmail | **后端通过 / 宿主失败（P1）** | 3104 直连（仅 Bearer、无会话 Cookie）200 `{"mode":"account","bootstrapRequired":false}`，无 bootstrapEmail；但 3103 宿主投影仍校验该字段 → 502 |
| #92 | 宿主/UI 契约 | **通过** | GET `/logout` 303+清 Cookie；未映射前缀 404（不再 400）；路径注入不跨前缀；`/config` 精确路由 200；未知路由 404；方法 405 |
| #93 | 对外契约 | **通过** | 415/422/413/404/409/429 与契约一致（objects/query 415、超体 413、pageSize 101 422、身份头 422、缺 account-match 409、限流 429+Retry-After）；语义宿主响应带 `X-MetaOntoOS-Api-Version: 1` |
| #95 | published 对象读 | **本体通过 / 语义 P2** | 本体 `POST /objects/query` published partner = 3 行；语义投影 partner total=0（见 A-P2-01） |
| #96 | 单对象发布（putObject） | **负向通过** | 未知类型 putObject → 200 `state:rejected`（非 500、非变更）；空 payload → 200 `state:rejected, code:INVALID_IDENTIFIER`；active 仍 rev6 |
| #97 | saveModel 4 MiB | **通过** | 294,360 B envelope → **200** rejected（`UNKNOWN_FIELD`，非 413）；4 MiB+1 → 413（Fastify 路由限，code `INVALID_REQUEST`）；300 KB putObject 仍 413 `REQUEST_TOO_LARGE` |

## 6 契约 / 负向矩阵

| 场景 | 期望 | 实测 |
| --- | --- | --- |
| objects/query 非 JSON | 415 | 415 `JSON_REQUIRED` |
| objects/query 带 query string | 422 | 422 `CALLER_IDENTITY_FORBIDDEN` |
| objects/query 身份头（`x-operator` 等） | 422 | 422 |
| objects/query >16 KiB | 413 | 413 |
| 语义/whoami 身份头 | 422 | 422「语义请求不得声明身份」 |
| pageSize 越界 | 422 | 422（`INVALID_REQUEST` / `SEMANTIC_PAGE_OUT_OF_RANGE`） |
| 未知对象类型 / 未知 measure / 未知 app/proposal | 404 | 404 |
| 未知资产 id（非 digest） | 422；digest 不存在 → 404 | 均符合 |
| 缺 account-match | 409 | 409 `ACCOUNT_CHANGED` |
| 21 次以上语义请求 | 429 + Retry-After | 429 + `Retry-After: 28` |
| 超体 300 KB putObject / 4 MiB+1 saveModel | 413 | 413 |
| 路径注入 `..` | 400/404 | `/data-api/../auth/config` 归一化到 auth 路由（不跨前缀读数据）；`/data-api/../../outside` 404 |
| 未知路由 | 404 | 404；`/api/health` 404（健康检查在 `/health`） |
| 空结果语义 | 200 空集或 404 | semantic 未知 typeId 200 空页（不可区分，P3）；本体越界 200 空页（P3） |
| HSTS / nosniff | HTTPS 应带 HSTS；HTML 宜 nosniff | 两端口无 HSTS；HTML 壳无 nosniff（P3） |

## 7 并发与限流

| 场景 | 结果 |
| --- | --- |
| 16 路并发 dev-login | 303×16，wall 1865 ms，min 1106 / p50 1449 / p95 1865 / max 1865，串行比 1.0 |
| 16 路并发混合读（session/assets/services/governance/runs/schedules/semantic status+catalog/shared/ai/knowledge/archive/drafts/3 网关） | 200×16，wall 858 ms，p50 348 / p95 855；**0×5xx、0×409**，无连接耗尽 |
| 限流 | 120×200 → 429×2（`Retry-After: 28`）；按 cookie 分桶，主会话隔离 |

## 8 失败详情

### A-P1-01（P1）宿主 `/auth/config` 投影仍强制 `bootstrapEmail`，账号模式下恒 502

- 端点：`GET http://127.0.0.1:3103/metaontoos-platform/auth/config`（转 3104 `/api/auth/config`）
- 期望：200 `{"mode":"account","bootstrapRequired":false}`（3104 直连即此）；页面据此渲染登录表单
- 实际：**502** `{"message":"账号服务响应无效，请重试。"}`（匿名与已登录一致）
- 根因：`integrations/dsh-workbench/src/account-auth-host.mjs:37` 仍要求 `text(payload.bootstrapEmail)`，而后端 `backend/src/identity/service.ts:86` 在 `bootstrapRequired=false` 时按 #90 省略该字段 → 抛错 → `account-auth-host.mjs:190` catch 返回 502
- 影响：官网登录页显示「暂时无法读取登录配置，请稍后重试。」（`frontend/apps/website/src/features/auth/LoginPage.tsx:50`）；工作台 `http-auth-service.ts:76-78` 已容忍缺失，但**官网密码登录被完全阻断**
- 复现：`node -e "fetch('http://127.0.0.1:3103/metaontoos-platform/auth/config').then(async r=>console.log(r.status,await r.text()))"`
- 证据：`evidence-api/bodies/auth.config.anon.body.json`、`.headers.txt`、`auth.config.authed.*`、`evidence-api/raw/auth-config-3104.txt`
- 修复建议（一行）：宿主投影改为 `bootstrapEmail` 可选（仅当 `bootstrapRequired===true` 必填），并把 `test/account-auth-host.test.mjs` 的 mock 增加“无 bootstrapEmail”分支。

### A-P2-01（P2）已发布读面不一致

- 本体 `POST /api/ontology/objects/query`（published partner）`totalRows=3`；语义 `GET /api/data/semantic/objects?...&typeId=partner` `pagination.total=0`、`items=[]`，且 `partner-001` detail 404。
- 反向：语义面 `object-excel-demo-device-1015=3`、`object-poc-finished-product=15`（共 18）在本体已发布面 404 `RELEASE_NOT_FOUND`。
- 结论：两读面互不覆盖（数据中心页 vs 本体对象浏览）；无法排除“投影待重建”（A-BLK-03）。
- 复现：见 `evidence-api/compile.mjs` findings A-P2-01 repro；证据 `bodies/onto.objects.partner.published.body.json`、`bodies/sem.objects.partner.p1.body.json`、`published-coverage.json`。

### A-P2-02（P2，blocked）已发布覆盖 1/34 类型

- partner 200/3 行；31 类 404 `RELEASE_NOT_FOUND`；2 类 422 `BOUND_OBJECT_UNBOUND`（`object-create-ab7ec79e-…`、`object-poc-material`）。
- 属数据/验收状态（发布时未纳入对象数据），非代码路径失败 → `blocked:true`。

### P3 一览

| id | 内容 |
| --- | --- |
| A-P3-01 | 两端口均无 `Strict-Transport-Security`（本地 HTTP 风险低，生产需前置 TLS 补齐） |
| A-P3-02 | HTML 工作台壳缺 `X-Content-Type-Options`（JSON 面已有 nosniff） |
| A-P3-03 | 分页越界两面不一致：语义 422 `SEMANTIC_PAGE_OUT_OF_RANGE` vs 本体 200 空页；契约未声明 |
| A-P3-04 | 语义未知 typeId → 200 空页，与“类型存在但无数据”不可区分 |
| A-P3-05 | `governance.coverage` 恒 null（`KERNEL_MODEL_READER_PENDING`）、`schedules` 恒空（runs 有 20+） |
| A-P3-06 | data/integration 非 JSON 体返回 422 而非 415（objects/measures 为 415；契约未统一） |
| A-P3-07 | 库存草稿 633 行 `recordId=""`、`identityStatus=missing`（数据绑定状态，已显式标记，可接受） |

### blocked

| id | 原因 |
| --- | --- |
| A-BLK-01 | #85 的 >1000 行分页无数据可验：published 投影 0 行、草稿最大 633 行 |
| A-BLK-02 | #91 生产登录按指令不测（无合法生产会话、禁止猜密码） |
| A-BLK-03 | 语义投影重建是运维写操作（`/api/ontology/kernel/projection/rebuild` 不在对外契约），A-P2-01 不能排除“待重建” |

## 9 复现命令

```powershell
cd D:\Hermes\Workspace\10_Projects\MetaPlatform-Ontology\verification\prod-crosscheck-20261127\round3\evidence-api
node harness.mjs            # 151 例矩阵，自动 dev-login；结果 results.json + bodies/
node authflow.mjs           # 12 项登出/再登录生命周期
node concurrency.mjs        # 16 路登录 + 16 路混合读（注意：不要带 account-match 直连 3104 语义面）
node ratelimit.mjs          # 120→429 + Retry-After + 桶隔离
node published-coverage.mjs # 34 个类型逐个 published 查询 → published-coverage.json
node compile.mjs            # 汇总生成 agent-api.json
```

最小复现（P1）：

```powershell
curl.exe -s -o NUL -w "%{http_code}`n" http://127.0.0.1:3103/metaontoos-platform/auth/config
# 502；对照 3104 直连（需 bearer）：
# curl.exe -s http://127.0.0.1:3104/api/auth/config -H "authorization: Bearer $TOKEN"   → 200 {"mode":"account","bootstrapRequired":false}
```

## 10 证据索引

| 路径 | 内容 |
| --- | --- |
| `agent-api.json`（本目录） | 机器可读结果（summary/findings/breakdown/supplemental） |
| `evidence-api/harness.mjs` | 151 例矩阵（case 命名即矩阵项） |
| `evidence-api/results.json` | 每例 status/bytes/ms/verdict/checks |
| `evidence-api/bodies/` | 每例 body + headers 原样落盘（348 个文件 = 151 当前用例 + 23 早期探测用例，Cookie 已 redact） |
| `evidence-api/raw/` | dev-login/session/preflight/authflow/projection/auth-config-3104/并发/限流/published-coverage/发现阶段响应（Cookie 已 redact） |
| `evidence-api/{authflow,concurrency,ratelimit,published-coverage}.json` | 专项脚本输出 |
| `evidence-api/compile.mjs` | JSON 生成逻辑（计数公式可审计） |

## 11 边界与未覆盖

- 仅本地固定实例；生产 #91 未测（blocked），不得据本报告推断生产可用。
- 写路径只做了负向/拒绝探测与一次幂等 read-all；未验证真实 `putObject` 成功写、`publishObjectRelease`、应用 `propose/confirm/execute`、数据服务 invoke 的业务正确性。
- #85 的 >1000 行、投影重建后的语义一致性、已发布数据覆盖 34 类，需数据/运维侧补齐后方可复测（见 blocked）。
- 语义面 >1000 行的“过滤分页”只验证到 633 行；未验证 50,000 行上限与 2 MiB 响应上限。
