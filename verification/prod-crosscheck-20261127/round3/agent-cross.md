# Round3 跨中心/回归/安全复测 — agent-cross

- 实例：本地固定实例 `http://127.0.0.1:3103` / API `http://127.0.0.1:3104`，revision `0fbdaf69f455e48c19239d37bf51dcc15db4dbef`（复测前后运行版本一致，未重启、未改产品代码、未提交）。
- 账号：`x-metaontoos-account-match: 0c70afbb-ec57-4b6e-ae1a-ad77a12aec4e`，登录走 `GET /metaontoos-platform/auth/dev-login`。
- 结果：**52 项 = 38 PASS / 11 FAIL / 3 BLOCKED**；**P0 0，P1 3，P2 4，P3 4**。
- 证据目录：`verification/prod-crosscheck-20261127/round3/evidence-cross/`；结构化结果：`agent-cross.json`。

## 1. P0/P1 与关键阻断

| 级别 | ID | 问题 | 阻断层 |
| --- | --- | --- | --- |
| P1 | F01 | 网关 `/metaontoos-platform/auth/config` 恒 **502**，登录/引导页读不到账号配置 | dsh-workbench 账号宿主 ↔ 后端 identity 契约错位 |
| P1 | F02 | 唯一已发布应用带 appId 的 capability 返回 `APPLICATION_APP_STALE`，应用中心不可执行 | 应用中心发布定义/提供者定义校验 |
| P1 | F03 | 生产匿名 `/auth/config` 仍返回 `bootstrapEmail`（生产未包含 #90 修复） | 生产旧版本（只读复核，未改） |

P0：无（未发现数据删除/越权/密钥泄露）。

### F01 细节（最重要回归）
- 现象：匿名和带会话请求 `/metaontoos-platform/auth/config` 都 502 `{"message":"账号服务响应无效，请重试。"}`。
- 根因：`integrations/dsh-workbench/src/account-auth-host.mjs:31-34` 的 `safeResponse('/config')` 仍要求非空 `bootstrapEmail`；`backend/src/identity/service.ts:83-87` 在初始化后只返回 `{mode:'account',bootstrapRequired:false}`（#90 修复语义）。
- 对照：用运行时令牌直连 `http://127.0.0.1:3104/api/auth/config` → **200** `{"mode":"account","bootstrapRequired":false}`，证明后端 `#90` 已修，破在宿主转换层。
- 证据：`evidence-cross/security-local.json`、`evidence-cross/probes3.json`。

### F02 细节
- `app acb6ec56-66f2-461b-a041-498f579674f5` published，modelVersion `snapshot-5`，partner `1.1`，`publishedDefinition 602c01a8…`，publishedAt `2026-11-27T00:34:12Z`。
- capability 不带 appId → `200 status=executable / HUMAN_CONFIRMATION_REQUIRED`；带 appId → `200 status=unavailable / APPLICATION_APP_STALE`。
- round3 对象发布/回滚前后 active digest 均为 `111e64f0…`，且未改应用，故 stale 在本次写入前已存在。
- 证据：`evidence-cross/regressions.json`、`evidence-cross/app-now.json`、`evidence-cross/active-now.json`。

## 2. 数据链路（接入→目录→服务→业务对象）

全部通过，除历史版本读取：

- 资产 138 个；演示台账 `9cf9aed8…` rowCount=3，`/rows?page=2&pageSize=2` 返回 1 行，`page=99` → 422 `DATA_PAGE_RANGE`。
- 数据集 2 个（均 disabled archive）；目录 `/assets` 可读；数据服务 9 个（6 published / 3 retired）。
- 演示服务 `d25a8606…`：分页 page1 2 行 / page2 1 行；过滤 `{columnId:'column-1',op:'eq',value:'DEMO-E001'}` 命中 1 行；空集 0；page3 → 422 `SERVICE_PAGE_OUT_OF_RANGE`。
- 语义成品服务 `68fdbe31…`：15 行、8 页、`complete:true`；page51/size20 → 422。
- partner published：默认与 1.1 均 200 × **3 行**；空集过滤 `rows=0, matchingCount=0, totalRows=3`；page99 返回 200 空页。
- **F05（P2）**：partner published `version:'1.0'` → 422 `STATE_IDENTITY_DUPLICATE`；历史正式发布不可回看。1.1/默认正常。

## 3. 本体中心

### #96 对象级发布（真实写入 + 回滚，PASS）
- 发布前：active `local-ontology snapshot-5` revision **6**，digest `111e64f0…`，34 类型；head `auto-23` revision 28，41 对象。
- 目标：head-only 对象 `engine_ebbb526fb5bb0648263376f20d727560`（位置，1 属性，0 关系/绑定）。
- 5 条失败路径均 HTTP 200 `state` 非 committed，active 不变：`REVISION_CONFLICT`（expectedRevision 5）、`SOURCE_OUTDATED`、`SOURCE_NOT_FOUND`、`OBJECT_NOT_FOUND`、`OBJECT_VERSION_EXISTS`。
- 正式发布 expectedRevision 6 → **committed，revision 7，snapshot-6，35 类型**；`unchangedOtherObjects:true`（其余 34 对象 canonical JSON 完全一致）；partner 查询仍 200×3。
- 回滚 `activateModel` revision 7 → snapshot-5 → **committed，revision 6，digest 与对象数完全恢复**；未删除数据。
- 证据：`evidence-cross/publish-object.json`。
- 任务 2“保存临时草稿”未执行：保存草稿会产生不可删除的 head 版本，为可回滚改用既有 head-only 对象；预检由 `publishObjectRelease` 的 `validateModel` 覆盖（`BLOCKED` B01）。

### #84 avg（PASS）
- 库存 `object-poc-inventory`（无正式发布，draft 读）：633 行。
- `avg` = `476.0481753554502370854660347551342812006319115323854660347551342812006319115323854660347551342812006319115324`；`sum` = `301338.4950000000000751`；`count` = `633`；无 `QUERY_DECIMAL_OVERFLOW`/422。
- 修复前（round2）：完整库存 avg 422 `QUERY_DECIMAL_OVERFLOW`。
- 证据：`evidence-cross/regressions.json`。

### #88 并发（PASS）
- 16 路认证：全部 200，p50 **107ms**，max 108ms（两次波次一致）——不再串行化，无 503/57014。
- 16 路对象读：全部 200，p50 1642ms；16 路数据服务写：全部 200，p50 757ms；共享状态读 p50 576ms。
- 修复前（round2）：认证 16 路 206→3737ms 严格线性，两次 57014→503。
- 证据：`evidence-cross/concurrency.json`。

### 语义投影（F07，P2）
- `/semantic-data-api/status` → `{engine:'neo4j',state:'ready'}`；catalog 含 `local-ontology snapshot-5`（workspaceActive=true，34 类型），但 `/semantic-data-api/objects` 与 `/relations` 对 **全部 34 类型 total=0**。
- 同一 active 模型的 ontology 查询 partner 3 行、inventory 633 行；语义数据服务 15 行，说明破在 **语义内核→Neo4j 投影未物化/未同步**，不是数据服务查询层。
- 证据：`evidence-cross/semantic-totals.json`、`evidence-cross/regressions.json`。

## 4. 应用中心与共享配置

- `apps/list` 200（1 个 published），`proposals/list` 200（2 条：compensated / succeeded）。
- 执行策略缺失：将 `policy-application-default` 置 `disabled`（shared revision **251→252**）后，`proposals/list` → **403 `APPLICATION_POLICY_UNAVAILABLE`**，capability → `unavailable/APPLICATION_POLICY_UNAVAILABLE`，`apps/list` 仍 200；恢复 `active`（rev **253**）后 capability 恢复 executable。符合“403/空态”预期，PASS。
- 共享配置写入/回滚用 revision 精确控制且无副作用，PASS。
- 知识库：4 条文档，`D3 资产来源验收` 的 asset 来源（sourceId/sourceDigest/contentHash/chunkCount）可读；`/documents/<uuid>` 404 是宿主只暴露列表/搜索的契约，不算缺陷。检索 `演示设备台账` 返回 0 命中，记录观察项。
- 证据：`evidence-cross/app-policy.json`、`evidence-cross/probes5.json`。

## 5. 安全

| 项 | 结果 |
| --- | --- |
| 匿名 config 不含邮箱 | 后端 200 无 email；网关 502（F01）；生产泄露（F03） |
| Cookie | `HttpOnly; SameSite=Strict; Path=/; Max-Age=86400`（本地 HTTP 无 Secure，符合环境） |
| HSTS/安全头 | 本地缺失（F08）；生产无 HSTS（F11） |
| 路径穿越 | `..%2f..%2fetc%2fpasswd` → 400 `INVALID_REQUEST_TARGET` |
| 身份头注入 | `x-account-id` → 400；`x-operator-id`/`x-workspace-id` → 400 `CALLER_IDENTITY_FORBIDDEN` |
| 限流 | 第 9 次 `/auth/login` → **429 `RATE_LIMITED`**；无 `Retry-After`（F09） |
| 错误回显 | 未出现堆栈/SQL/内部标识；404/422 均为通用消息 |
| 工作台深链 | 404 空响应 / 503 `PERSONAL_RUNTIME_UNAVAILABLE` 交替（F04） |

## 6. 网关/前后端契约回归

- 登出：`POST /auth/logout` 带 JSON 头 → 200 且清 Cookie，随后 session 401；不带 content-type → 415（F10，P3）。
- 405 无 `Allow` 头（F10）；对象查询非 JSON → 415；非法 JSON → 422“对象查询格式无效”。
- #97：宿主接受 >256KiB 模型体（300KB 到达后端返回业务校验错误；4.2MB → 413 请求超过 4 MiB）；前端仍 `256*1024`（`frontend/packages/workbench/src/services/model-contract-validation.ts:133`，F06，P2）。
- 证据：`evidence-cross/probes4.json`、`evidence-cross/regressions.json`。

## 7. 生产只读复核（未写、未猜密码）

`https://192.144.136.178`：

- `/`、`/login`、`/website/` → 200；`/health`、`/metaontoos-platform/internal/dsh/config`、`/metaontoos-platform/auth/session`、`/workbench` → 401。
- `/metaontoos-platform/auth/config` → **200**，body 含 `bootstrapEmail`（F03，生产旧版本未含 #90）；响应无 HSTS（F11）。
- `POST /auth/login` 无凭据 → 403（同源检查），未做任何登录尝试；#91 标记 BLOCKED（B02）。

## 8. 回归前后对照（摘要）

| 项 | 修复前 | 本次实测 |
| --- | --- | --- |
| #84 | 完整库存 avg 422 `QUERY_DECIMAL_OVERFLOW` | 633 行 avg 476.048175…，无异常 |
| #85 | 固定 1000 行、过滤 total 错 | 数据服务分页/空集/越界 422 正确；语义 source 分页 15 行 8 页；>1000 行 scan-limit 因无数据 BLOCKED |
| #90 | 匿名 config 泄露管理员邮箱 | 后端 200 无邮箱；网关 502；生产仍泄露 |
| #92 | host 403/405、login/logout、SPA 深链 | 登出可用；深链仍 404/503（F04） |
| #93 | 14 项契约/网关缺陷 | 405/415/400/穿越/身份头基本通过；405 无 Allow、logout 415 残留 |
| #95 | published 0/28、partner 422 | partner 200×3 |
| #96 | 要求 head/active 逐字节相等，发布冲突 | 合并目标对象到 active 成功，其余 34 对象逐字节不变，回滚恢复 |
| #97 | 256KiB 限制 | 宿主 4MiB 通过（300KB 转发、4.2MB 413）；前端仍 256KiB |
| #88 | 16 路认证线性 206→3737ms、57014/503 | 16 路认证 p50 107ms，无 503/57014 |

## 9. 未完成/需后续

- **B01**：临时草稿保存需可删除的草稿/实验模型机制，否则会残留不可回滚 head 版本。
- **B02**：生产 #91 需合法会话（人工提供），本次只做匿名只读。
- **B03**：#85 的 `SEMANTIC_SCAN_LIMIT` 需要 >1000 行语义来源（当前夹具 15/0 行）。
- F01/F02/F04/F07 是当前最影响“生产全功能闭环”的四项，建议优先修复 F01（登录入口）与 F02/F07（应用/语义中心）。
