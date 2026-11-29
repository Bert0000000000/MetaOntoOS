# Round 4 · 跨中心/端到端验收（verify4-cross）

生成时间：2026-11-29T20:29:23.555Z

环境：`http://127.0.0.1:3103`（网关）/ `http://127.0.0.1:3104`（后端）；运行版本 `0fbdaf69f455e48c19239d37bf51dcc15db4dbef`（工作树含未提交 round4 修复）。账号 `0c70afbb-ec57-4b6e-ae1a-ad77a12aec4e`。

**结论：本轮实测未发现 P0；P1 仍 5 项，集中在五中心一致性与两个 UI 入口。**

## Summary

| total | pass | fail | blocked | P0 | P1 | P2 | P3 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 53 | 35 | 12 | 6 | 0 | 5 | 4 | 9 |

## 业务链路（实测）

| 链路 | 结果 | 关键证据 |
| --- | --- | --- |
| 数据资产导入 → 数据集/字段映射 → 语义对象 | pass | import CSV=200；asset rows=3/3；mapping check+apply=200 committed rev1；semantic read=200 total 3 |
| 本体草稿 → 发布 → published 查询/聚合 | pass-with-boundary | draft publish=200 committed rev7；rollback=200 rev6 digest restored；published partner 1.1=200 rows 3；active-source release=rejected SOURCE_NOT_DRAFT |
| 数据服务 → 消费方审批 → 调用/幂等/退订 | pass | create/publish=200；pending invoke=403；approved invoke=200 rowCount 3；replay same invocation=200 same id；retire/afterRetire=200/410 |
| 应用提案 → 确认 → 执行 → 补偿（含 policy gate） | pass | create/read=pending；confirm/execute=confirmed/succeeded；compensate=compensated；policy off/on=403 gate / active rev366 |
| 知识来源接入 → 检索 → 组合检索 | pass | ingest=200 chunks 2；replay=200 reused；search/combined=1 / 3 hits |

### 链路细节

**CHAIN-1 · 数据资产导入 → 数据集/字段映射 → 语义对象**

- import CSV → `200`（`verification/prod-crosscheck-20261127/round4/evidence-cross4/chain-01-import.json`）
- asset rows → `3/3`（`verification/prod-crosscheck-20261127/round4/evidence-cross4/chain-01-import.json`）
- mapping check+apply → `200 committed rev1`（`verification/prod-crosscheck-20261127/round4/evidence-cross4/chain-03-mapping.json`）
- semantic read → `200 total 3`（`verification/prod-crosscheck-20261127/round4/evidence-cross4/chain-04-visibility.json`）

**CHAIN-2 · 本体草稿 → 发布 → published 查询/聚合**

- draft publish → `200 committed rev7`（`verification/prod-crosscheck-20261127/round4/evidence-cross4/publish-object-r4.json`）
- rollback → `200 rev6 digest restored`（`verification/prod-crosscheck-20261127/round4/evidence-cross4/publish-object-r4.json`）
- published partner 1.1 → `200 rows 3`（`verification/prod-crosscheck-20261127/round4/evidence-cross4/final-state.json`）
- active-source release → `rejected SOURCE_NOT_DRAFT`（`verification/prod-crosscheck-20261127/round4/evidence-cross4/chain-06-release.json`）

**CHAIN-3 · 数据服务 → 消费方审批 → 调用/幂等/退订**

- create/publish → `200`（`verification/prod-crosscheck-20261127/round4/evidence-cross4/chain-05b-service.json`）
- pending invoke → `403`（`verification/prod-crosscheck-20261127/round4/evidence-cross4/chain-05-service.json`）
- approved invoke → `200 rowCount 3`（`verification/prod-crosscheck-20261127/round4/evidence-cross4/chain-05-service.json`）
- replay same invocation → `200 same id`（`verification/prod-crosscheck-20261127/round4/evidence-cross4/chain-05b-service.json`）
- retire/afterRetire → `200/410`（`verification/prod-crosscheck-20261127/round4/evidence-cross4/chain-05-service.json`）

**CHAIN-4 · 应用提案 → 确认 → 执行 → 补偿（含 policy gate）**

- create/read → `pending`（`verification/prod-crosscheck-20261127/round4/evidence-cross4/chain-08-rest.json`）
- confirm/execute → `confirmed/succeeded`（`verification/prod-crosscheck-20261127/round4/evidence-cross4/chain-08-rest.json`）
- compensate → `compensated`（`verification/prod-crosscheck-20261127/round4/evidence-cross4/chain-08-rest.json`）
- policy off/on → `403 gate / active rev366`（`verification/prod-crosscheck-20261127/round4/evidence-cross4/policy-restore.json`）

**CHAIN-5 · 知识来源接入 → 检索 → 组合检索**

- ingest → `200 chunks 2`（`verification/prod-crosscheck-20261127/round4/evidence-cross4/chain-08-rest.json`）
- replay → `200 reused`（`verification/prod-crosscheck-20261127/round4/evidence-cross4/chain-08-rest.json`）
- search/combined → `1 / 3 hits`（`verification/prod-crosscheck-20261127/round4/evidence-cross4/chain-08-rest.json`）

## 仍失败项（按严重级）

### P1 · X-F02 · 已发布应用的能力仍不可用：应用定义摘要与当前对象范围漂移

- 期望：已发布应用的能力查询返回 executable，提案可提交并进入人工确认。
- 实测：capability 200 status=unavailable code=APPLICATION_APP_STALE；应用 publishedDefinition=602c01a8…eed33a，而按当前 active 模型重算 object-scope digest=4fa7bbe3…6b635c，match=false。
- 影响：应用中心对已发布应用不可用；业务写入只能绕开应用提案接口直接执行。
- 证据：
  - `verification/prod-crosscheck-20261127/round4/evidence-cross4/matrix-fix.json` — capability.full body {status:"unavailable",code:"APPLICATION_APP_STALE"}；no-app body {status:"executable",code:"HUMAN_CONFIRMATION_REQUIRED"}
  - `verification/prod-crosscheck-20261127/round3/evidence-cross/app-stale-check.mjs` — 重算命令：computed=4fa7bbe3701b7e5b396d91895b2ecdfa2d9b869cd3042de741944a0e7d6b635c vs appPin=602c01a814a7b5526dd4bb15aa904432cbb895ffc494d45ca3d9d7b847eed33a match=false
  - `verification/prod-crosscheck-20261127/round4/evidence-cross4/final-state.json` — capability {status:200,statusValue:"unavailable",code:"APPLICATION_APP_STALE"}

### P1 · X-F05 · partner 正式版本 1.0 读取 422：不同规范行具有相同业务身份

- 期望：已发布版本 1.0 与 1.1 均可读，或 1.0 明确标记为不可用并给出可操作原因。
- 实测：POST /ontology-api/objects/query {objectId:partner,mode:published,version:1.0} → 422 {code:STATE_IDENTITY_DUPLICATE, message:"不同规范行具有相同业务身份，拒绝状态操作。"}；1.1 与默认版本 200 rows=3。
- 影响：同一对象的历史正式版本不可读，版本回看/审计不一致；F05 在 round4 仍成立。
- 证据：
  - `verification/prod-crosscheck-20261127/round4/evidence-cross4/final-state.json` — published10={status:422,code:STATE_IDENTITY_DUPLICATE}；published11/default={status:200,rows:3}
  - `verification/prod-crosscheck-20261127/round4/evidence-cross4/matrix-cross.json` — steps.F05.published.partner.1.0 422 同一消息

### P1 · X-F07 · partner 语义投影仍为 0，而正式版本 1.1 有 3 行

- 期望：active 模型 snapshot-5 的 partner 对象在语义投影中与正式版本行数一致（3 行）。
- 实测：GET /semantic-data-api/objects?modelId=local-ontology&version=snapshot-5&typeId=partner → 200 pagination.total=0；同对象已发布查询 200 rows=3；mapped 类型语义投影 total=3，说明投影通道整体可用，partner 专属缺失。
- 影响：五中心一致性破坏：本体/发布读取有数据，语义服务读不到；依赖语义投影的目录、对象页和 AI 检索均缺 partner 数据。
- 证据：
  - `verification/prod-crosscheck-20261127/round4/evidence-cross4/final-state.json` — semanticPartner={status:200,total:0,items:0}；published11={rows:3}；semanticMapped={total:3}
  - `verification/prod-crosscheck-20261127/round4/evidence-cross4/matrix-cross.json` — cross.F07.semantic.partner=0；F05 1.1=3

### P1 · X-UI03 · 共享配置 dsh 功能开关仍失败：dsh-version 404，且前端请求漏带账号匹配头

- 期望：共享配置页显示 dsh 运行版本与实例应用状态，无读取失败。
- 实测：页面显示“平台接口路径不存在。”与“读取失败：账号已切换，请重新加载个人工作台。”。网络证据：GET /dsh-runtime 与 /dsh-version 均未带 x-metaontoos-account-match，返回 409 ACCOUNT_CHANGED / 404 NOT_FOUND；同路径补头后 /dsh-runtime 200 {publishedVersion:34,appliedVersion:34}，/dsh-version 仍 404。
- 影响：共享配置无法核对 dsh 版本/生效状态；安全中间件与前端请求头契约不一致。
- 证据：
  - `verification/prod-crosscheck-20261127/round4/evidence-cross4/ui-flags-net.json` — 实际请求无 x-metaontoos-account-match；响应 409/404
  - `verification/prod-crosscheck-20261127/round4/evidence-cross4/screens/ui-r4-shared-dshflags.png` — 页面两处报错可见
  - `verification/prod-crosscheck-20261127/round4/evidence-cross4/matrix-fix.json` — 补头后 /dsh-runtime 200 {publishedVersion:34,appliedVersion:34}

### P1 · X-UI06 · 业务对象页稳定报 INVALID_SEMANTIC_RESPONSE，但底层接口均为 200 且结构自检通过

- 期望：业务对象页展示 21 个对象，无错误横幅。
- 实测：banner“本体数据响应无效或与请求不一致…INVALID_SEMANTIC_RESPONSE”在重新进入、刷新后仍出现；网络 /semantic-data-api/objects 200 total=21/pageSize=20/dataRevision=69，catalog 200 8 models，status ready；按前端 http-semantic-data-service.ts:4-49 的 shape/id/page 校验逐项复算 21 条与 catalog 无违规。
- 影响：数据中心业务对象入口不可用（仍失败），且错误由前端状态机产生，无法仅凭接口 200 判定通过。
- 证据：
  - `verification/prod-crosscheck-20261127/round4/evidence-cross4/screens/ui-r4-data-objects.png` — INVALID_SEMANTIC_RESPONSE 横幅
  - `verification/prod-crosscheck-20261127/round4/evidence-cross4/ui-objects-reload.json` — 重进后仍报错；请求 200、total 21
  - `verification/prod-crosscheck-20261127/round4/evidence-cross4/ui-objects-net.json` — objects/catalog/status/coverage 全 200 与结构摘要

### P2 · X-F04 · 工作台深链不再 404/503，但只落到“选择工作区”，不恢复目标页

- 期望：已登录访问 /workbench/ontology 或 /workbench/knowledge?section=sources 恢复工作区并打开目标页。
- 实测：未登录 303→/login；带 cookie 200 但 Playwright 渲染为“选择工作区 / 选择一个工作区开始”，未加载本体/知识库页面。
- 影响：刷新与分享链接不可用，round3 F04 仅部分修复。
- 证据：
  - `verification/prod-crosscheck-20261127/round4/evidence-cross4/screens/ui-r4-deeplink-ontology.png` — 深链渲染选择工作区
  - `verification/prod-crosscheck-20261127/round4/evidence-cross4/ui-focus.json` — 深链/页面标题与可见文本

### P2 · X-F08 · 本地网关仍缺 CSP / HSTS / X-Frame-Options

- 期望：业务响应至少带 CSP frame-ancestors、HSTS（HTTPS）与 XFO。
- 实测：响应头仅 cache-control:no-store、x-content-type-options:nosniff、referrer-policy:no-referrer；csp/hsts/xfo 均为 null。
- 影响：缺少点击劫持与内容注入纵深防御；round3 F08 仍成立。
- 证据：
  - `verification/prod-crosscheck-20261127/round4/evidence-cross4/matrix-cross.json` — security.security.headers {csp:null,hsts:null,xfo:null,xcto:"nosniff"}

### P2 · X-429 · 限流 429 不带 Retry-After，调用方无法确定退避时间

- 期望：429 响应带 Retry-After（秒或 HTTP 日期），与配额窗口一致。
- 实测：8 路同 requestId 导入：2×200 + 6×429，响应头无 retry-after；服务 invoke 配额耗尽 429 QUOTA_EXCEEDED，quotaHeaders 无 retry-after；14 次 dev-login 全 303（未触发登录限流，无法验证 F09 的登录分支）。
- 影响：客户端只能盲目重试或固定等待；与 round3 F09 的证据链合并后仍为 P2。
- 证据：
  - `verification/prod-crosscheck-20261127/round4/evidence-cross4/concurrency-import.json` — statuses [200,429×6,200]；retryAfter null；distinct 资产仅 1 个
  - `verification/prod-crosscheck-20261127/round4/evidence-cross4/chain-05b-service.json` — invoke.page2/quota 429 QUOTA_EXCEEDED；quotaHeaders 无 retry-after

### P3 · X-F10 · 登出错误分支仍为 415/405 且无 Allow 头

- 期望：无 JSON 的 POST 登出可被宽容处理，或 415 带可读提示；405 带 Allow。
- 实测：POST /auth/logout 无 content-type → 415 {code:"…",message:"请使用JSON账号请求。"}；DELETE → 405“该接口不支持此操作。”，响应头无 allow。
- 影响：非浏览器/旧客户端登出体验差，接口可发现性不足。
- 证据：
  - `verification/prod-crosscheck-20261127/round4/evidence-cross4/matrix-cross.json` — security.logout.post.noContentType=415；logout.delete.405+Allow status 405, headers 无 allow

### P3 · X-CONFLICT-ENVELOPE · 内核/映射冲突以 HTTP 200 信封返回，与 409 风格不一致

- 期望：冲突统一 409 或明确约定“200+state=conflict”，并在契约中声明。
- 实测：映射 apply revision=999 → HTTP 200 {state:"conflict",code:"REVISION_CONFLICT",actualRevision:0}；对象发布错误 revision 同样 200 state=conflict；而 shared 命令 stale revision 为 409 REVISION_CONFLICT。
- 影响：调用方若只看状态码会误判成功；跨中心错误处理不一致。
- 证据：
  - `verification/prod-crosscheck-20261127/round4/evidence-cross4/chain-03-mapping.json` — mapping.apply.staleRevision status 200 state conflict
  - `verification/prod-crosscheck-20261127/round4/evidence-cross4/chain-06-release.json` — release.wrongRevision 200 state conflict
  - `verification/prod-crosscheck-20261127/round4/evidence-cross4/chain-08-rest.json` — shared.policy.staleRevision 409 REVISION_CONFLICT

### P3 · X-REPLAY-STALE · 应用提案幂等重放返回创建时的 pending 快照，而非当前状态

- 期望：同一 idempotencyKey 重放返回与当前资源一致的状态，或明确返回 409 已执行。
- 实测：提案 ebf29028… 已 confirm→execute→succeeded→compensate 后，用同 key 重放 create，返回同一 id 200 但 status=pending、revision=0（同 id=true）。
- 影响：调用方可能误以为提案仍未确认并重复确认；需靠后续 read 自纠。
- 证据：
  - `verification/prod-crosscheck-20261127/round4/evidence-cross4/chain-08-rest.json` — app.create.replay {status:"pending",sameId:true}；app.execute 已 succeeded；app.compensate 已 compensated

### P3 · X-EMPTYAVG · 空集 avg 返回 "0"，而非 null/缺省

- 期望：空结果集 avg 为 null 或不返回，避免把“无数据”表达为 0。
- 实测：partner 1.1 过滤 partner-status=NO_SUCH_VALUE → 200 matchingCount=0 rows=[]，aggregates.avg:partner-quantity="0"、sum="0"。
- 影响：统计口径误导：空集均值被展示为 0；sum=0 可接受，avg=0 数学上不成立。
- 证据：
  - `verification/prod-crosscheck-20261127/round4/evidence-cross4/aggregate-verify.json` — empty.status=200,matchingCount=0,aggregates.avg="0"

## Blocked（无法在本地闭环）

### P2 · X-F03 · 生产匿名 /auth/config 泄露 bootstrapEmail（本地未复现）

- 期望：生产匿名 config 不返回 bootstrapEmail 等引导敏感字段。
- 实测/原因：本地 3103 匿名 /auth/config 200 {mode:account,bootstrapRequired:false,bootstrapAuthorized:false,personalRuntime:true}，无 bootstrapEmail；生产旧构建不可从本机访问，无法确认是否修复。
- 证据：`verification/prod-crosscheck-20261127/round4/evidence-cross4/matrix-cross.json` — security.anon.auth.config.local 无 bootstrapEmail/secrets

### P3 · X-F06 · 前端模型保存 256KiB 与宿主 4MiB 上限不一致（未复测）

- 期望：前端与宿主同一保存上限，超限有可读提示。
- 实测/原因：round4 未重跑模型编辑器保存路径；仅记录 round3 F06 代码位置（frontend 256KiB vs host 4MiB），本轮不据此判定修复/未修复。
- 证据：`verification/prod-crosscheck-20261127/round3/agent-ui.md` — round3 F06 原始证据与代码位置

### P3 · X-F11 · 生产 HTTPS 是否带 HSTS（本地 HTTP 无法验证）

- 期望：生产 HTTPS 响应带 Strict-Transport-Security。
- 实测/原因：本地实例为 HTTP，HSTS 无意义；生产入口不可从本机访问。
- 证据：`verification/prod-crosscheck-20261127/round4/evidence-cross4/matrix-cross.json` — hsts:null 仅代表本地 HTTP

### P3 · X-UI07 · 聊天浮层遮挡底部控件未复测

- 期望：浮层不遮挡表格/表单底部操作。
- 实测/原因：本轮 UI 走查未覆盖所有底部操作场景；round3 UI-07 仍待复测。
- 证据：`verification/prod-crosscheck-20261127/round4/evidence-cross4/screens/ui-r4-catalog2.png` — 目录页整体布局截图

### P3 · X-UI08 · 登出原因码展示不一致未复测

- 期望：登出后提示与后端原因码一致。
- 实测/原因：本轮未重走 UI 登出分支；仅验证 API 415/405。
- 证据：`verification/prod-crosscheck-20261127/round4/evidence-cross4/matrix-cross.json` — API 登出分支证据

### P3 · X-UI09 · remoteConnection/loginUrl 403 控制台噪声未复测

- 期望：无 403 资源噪声或已明确说明。
- 实测/原因：本轮 UI 走查未采集全部控制台网络失败；round3 UI-09 未复验。
- 证据：`verification/prod-crosscheck-20261127/round4/evidence-cross4/ui-round4.json` — 本轮 UI 步骤与截图索引（未含该资源）

## 通过项（摘要）

| id | 条目 | 证据 |
| --- | --- | --- |
| E2E-01 | CSV 导入真实落资产并可按行读取 | `verification/prod-crosscheck-20261127/round4/evidence-cross4/chain-01-import.json` |
| E2E-02 | 导入幂等与冲突：同字节复用、不同字节 409 | `verification/prod-crosscheck-20261127/round4/evidence-cross4/chain-01-import.json` |
| E2E-03 | 字段映射预检+执行提交，生成 3 个对象 | `verification/prod-crosscheck-20261127/round4/evidence-cross4/chain-03-mapping.json` |
| E2E-04 | 映射后的对象可通过语义服务读取 | `verification/prod-crosscheck-20261127/round4/evidence-cross4/chain-04-visibility.json` |
| E2E-05 | 草稿发布/回滚链路可用；active 源不可作为正式版本source | `verification/prod-crosscheck-20261127/round4/evidence-cross4/publish-object-r4.json` |
| E2E-06 | 数据服务创建/发布/消费方审批/调用/幂等/退订闭环 | `verification/prod-crosscheck-20261127/round4/evidence-cross4/chain-05-service.json` |
| E2E-07 | 应用提案确认→执行→补偿闭环成功 | `verification/prod-crosscheck-20261127/round4/evidence-cross4/chain-08-rest.json` |
| E2E-08 | 共享配置执行策略可关闭并阻断应用，随后恢复 | `verification/prod-crosscheck-20261127/round4/evidence-cross4/chain-08-rest.json` |
| E2E-09 | 知识接入（资产来源）→分块→检索→组合检索闭环 | `verification/prod-crosscheck-20261127/round4/evidence-cross4/chain-08-rest.json` |
| E2E-10 | 数据服务负向分支状态码与码值正确 | `verification/prod-crosscheck-20261127/round4/evidence-cross4/chain-05-service.json` |
| X-01 | 同一 r4c 数据链在资产/映射/语义/服务四处计数一致（3 行） | `verification/prod-crosscheck-20261127/round4/evidence-cross4/matrix-cross.json` |
| X-02 | workspaceActive 唯一且等于 snapshot-5，digest 与语义/发布一致 | `verification/prod-crosscheck-20261127/round4/evidence-cross4/matrix-fix.json` |
| X-03 | 服务清单计数与状态自洽：11 个（6 published/5 retired） | `verification/prod-crosscheck-20261127/round4/evidence-cross4/matrix-cross.json` |
| X-04 | active 模型 digest 在 kernel/语义/发布读取三处一致 | `verification/prod-crosscheck-20261127/round4/evidence-cross4/chain-02-model.json` |
| S-01 | 未登录业务请求 401 | `verification/prod-crosscheck-20261127/round4/evidence-cross4/matrix-cross.json` |
| S-02 | 缺失账号匹配头 409 | `verification/prod-crosscheck-20261127/round4/evidence-cross4/matrix-cross.json` |
| S-03 | 错误账号头 409（rawFetch 复测） | `verification/prod-crosscheck-20261127/round4/evidence-cross4/matrix-fix.json` |
| S-04 | 跨源 GET 403 且无 ACAO；预检 401 无 ACAO（同源产品不依赖 CORS） | `verification/prod-crosscheck-20261127/round4/evidence-cross4/matrix-cross.json` |
| S-05 | 本地匿名 config/共享状态/资产详情无凭据或存储路径泄露 | `verification/prod-crosscheck-20261127/round4/evidence-cross4/matrix-cross.json` |
| S-06 | 绕过宿主直连 3104 被拒 | `verification/prod-crosscheck-20261127/round4/evidence-cross4/matrix-cross.json` |
| S-07 | 登出 POST/DELETE 状态码可预测（行为缺陷见 F10） | `verification/prod-crosscheck-20261127/round4/evidence-cross4/matrix-cross.json` |
| N-01 | 未知对象/版本 404 RELEASE_NOT_FOUND | `verification/prod-crosscheck-20261127/round4/evidence-cross4/matrix-cross.json` |
| N-02 | 非法分页/排序/未知查询参数 400 | `verification/prod-crosscheck-20261127/round4/evidence-cross4/matrix-cross.json` |
| N-03 | 超大 body 413、错误方法 405、非法 JSON 422 | `verification/prod-crosscheck-20261127/round4/evidence-cross4/matrix-cross.json` |
| N-04 | 非法聚合/未知筛选属性/缺失 request 均 422 | `verification/prod-crosscheck-20261127/round4/evidence-cross4/matrix-cross.json` |
| N-05 | 空结果集查询不 500（avg 语义另见 EMPTYAVG） | `verification/prod-crosscheck-20261127/round4/evidence-cross4/aggregate-verify.json` |
| N-06 | 语义服务未知 typeId 返回 200 空集 | `verification/prod-crosscheck-20261127/round4/evidence-cross4/matrix-cross.json` |
| K-01 | 16 路并发读取全部 200 且计数一致 | `verification/prod-crosscheck-20261127/round4/evidence-cross4/matrix-cross.json` |
| K-02 | 8 路同 requestId 并发导入收敛为同一资产 | `verification/prod-crosscheck-20261127/round4/evidence-cross4/concurrency-import.json` |
| K-03 | 14 路 dev-login 全 303，未触发本地登录限流 | `verification/prod-crosscheck-20261127/round4/evidence-cross4/matrix-cross.json` |
| R-F01 | F01 已修复：网关 /auth/config 200 且 bootstrapRequired=false | `verification/prod-crosscheck-20261127/round4/evidence-cross4/matrix-cross.json` |
| R-UI01 | UI-01 已修复：/login 渲染真实登录表单 | `verification/prod-crosscheck-20261127/round4/evidence-cross4/screens/ui-r4-login.png` |
| R-UI02 | UI-02 已修复：工作台壳与五个中心导航加载 | `verification/prod-crosscheck-20261127/round4/evidence-cross4/screens/ui-r4-workbench-initial.png` |
| R-UI04 | UI-04 已修复：知识来源页正常列出 4 个文档 | `verification/prod-crosscheck-20261127/round4/evidence-cross4/screens/ui-r4-knowledge-sources.png` |
| R-UI05 | UI-05 已修复：数据目录业务关联列显示真实关联与 2 项问题 | `verification/prod-crosscheck-20261127/round4/evidence-cross4/screens/ui-r4-catalog2.png` |

## round3 逐项复验

| 项 | 结论 | 说明 |
| --- | --- | --- |
| F01 | fixed | 网关 /auth/config 200，bootstrapRequired=false（R-F01） |
| F02 | still fail | APPLICATION_APP_STALE，摘要漂移 4fa7… vs 602c…（X-F02） |
| F03 | blocked | 本地无 bootstrapEmail；生产旧构建不可达（X-F03） |
| F04 | partial / fail | 深链 303→200 但只渲染选择工作区（X-F04） |
| F05 | still fail | published 1.0 422 STATE_IDENTITY_DUPLICATE（X-F05） |
| F06 | blocked | 本轮未复测模型保存上限（X-F06） |
| F07 | still fail | partner 语义投影 0 vs published 3（X-F07） |
| F08 | still fail | 缺 CSP/HSTS/XFO（X-F08） |
| F09 | partial | 登录 14 路未限流；导入/服务 429 无 Retry-After（X-429） |
| F10 | still fail | 登出 415/405 无 Allow（X-F10） |
| F11 | blocked | HSTS 需生产 HTTPS（X-F11） |
| UI-01 | fixed | /login 表单可用（R-UI01） |
| UI-02 | fixed | 工作台壳与导航正常（R-UI02） |
| UI-03 | still fail | dsh-version 404 + 前端漏账号头（X-UI03） |
| UI-04 | fixed | 知识来源 4 文档（R-UI04） |
| UI-05 | fixed | 业务关联列真实显示（R-UI05） |
| UI-06 | still fail | INVALID_SEMANTIC_RESPONSE 稳定复现（X-UI06） |
| UI-07/08/09 | blocked | 本轮未复测（X-UI07/08/09） |

## 安全/并发/负向矩阵

| 类别 | 结果 |
| --- | --- |
| 未登录 | 401 UNAUTHORIZED（S-01） |
| 缺/错账号头 | 409 ACCOUNT_CHANGED（S-02/03） |
| 跨源 | evil Origin 403 无 ACAO；预检 401 无 ACAO（S-04） |
| 直连后端 | 401 宿主边界（S-06） |
| 敏感字段 | 无密钥/存储路径（S-05） |
| 并发读 | 16 路全 200（K-01） |
| 并发导入 | 同 requestId 收敛 1 资产；6×429 无 Retry-After（K-02/X-429） |
| 负向 | 404/400/413/405/422 全部符合（N-01..06） |

## 证据索引

- 交付 JSON：`verification/prod-crosscheck-20261127/round4/agent-cross.json`
- 链路脚本：`evidence-cross4/chain-01-import.mjs` … `chain-08-rest.mjs`
- 矩阵：`evidence-cross4/matrix-cross.mjs` / `matrix-fix.mjs` / `concurrency-import.mjs`
- UI：`evidence-cross4/ui-round4.mjs`、`ui-flags-net.mjs`、`ui-objects-net.mjs`，截图 `evidence-cross4/screens/`
- 最终状态快照：`evidence-cross4/final-state.json`、`aggregate-verify.json`、`policy-restore.json`
