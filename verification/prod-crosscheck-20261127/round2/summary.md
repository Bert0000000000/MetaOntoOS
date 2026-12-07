# Round 2 · 全功能独立验证合并报告（初版）

- 日期：2026-11-30
- 环境：本地 `http://127.0.0.1:3103` / `3104`（revision `0fbdaf69f455e48c19239d37bf51dcc15db4dbef`）；腾讯云 `https://192.144.136.178`（仅匿名只读）
- 方法：3 个独立测试 agent 并行，不共享结论；分别覆盖 API 契约、浏览器 UI/E2E、跨中心/负向/安全。失败项由 lead 逐条复核后才登记为缺陷。
- 产物：`agent-a.*`（API）、`agent-b.*`（UI）、`agent-c.*`（跨中心）、`screens-b/`、`evidence-a/`、`evidence-c/`。

## 0 结论（截至本初版）

| 维度 | 结果 |
| --- | --- |
| 测试规模 | 124 个独立检查点；agent-a 324 次请求/约 150 个端点组合；agent-b 58 项/79 张截图；agent-c 42 条断言 |
| 已确证 | 2 个 P1（生产无 active 本体、认证锁串行化）、若干 P2/P3；无 P0、无 5xx、无鉴权绕过 |
| 核心功能 | **本地多数只读路径可用；生产登录后核心业务不可用；写路径与 published 对象读未走通** |
| 结论 | **不能判定“所有功能可用”**；当前为有条件通过，必须完成 #83–#94 修复与三路复测 |

> 重要边界：本轮只做只读/拒绝侧验证。所有写操作、发布/激活、生产登录后功能均未执行，不能把“未验证”写成“通过”。

## 1 三路测试统计

### agent-a（API 契约）

- 24 条结构化记录：fail 12 / blocked 10 / down 1 / pass 汇总 1；P3×13、P2×11，无 P0/P1。
- 246 个矩阵组合 219 PASS / 27 FAIL；对象扫查 28 类型×2 模式 + 8 边界；生产匿名 14 次。
- 12 条真缺陷均为错误语义/网关漂移/消息一致性，不涉及数据正确性；另有 10 条 blocked 属数据状态/只读约束。
- 关键阻断：published 对象 0/28 可用；全部写路径未执行；生产登录后未验证。

### agent-b（浏览器 UI/E2E）

- 58 项：pass 44 / fail 11 / blocked 3；79 张截图。
- 覆盖侧栏 9 入口、数据中心 7 tab、本体列表/工作台、应用中心、共享配置 7 子页、AI 中心四区、插件、自动化任务、官网、登录/404。
- 无白屏、无未捕获异常、无静默提交成功、无数据误改。
- 最严重：D1 启动期 403 + accountUi 缺失；D6 无登录引导/登出入口；A09 SPA 深链接 404。

### agent-c（跨中心/负向/安全）

- 42 条断言：40 pass / 2 fail（C-39 缺 API 版本头、C-42 不存在对象返回 200 null）。
- 通过：资产→行、接入运行、运行中心双来源聚合、注册上下文→内核→语义目录一致、active 模型对象/关系/路径、知识库检索回读来源、共享 fail-closed、提案/应用读取。
- 负向：缺/坏 Cookie 401、缺/错 account-match 409、坏 Origin 403、伪身份头 400、分页/边界/方法/未知路径均按预期拒绝。
- 主动会话过期、503 KERNEL_NOT_READY、57014、并发/重复提交未构造，明确标为未验证。

## 2 缺陷台账（GitHub）

| Issue | 级别 | 状态 | 内容 |
| --- | --- | --- | --- |
| #83 | P0/P1 | open | 生产无工作区 active 本体，五中心阻断 |
| #84 | P1 | 修复中 | 全量 inventory avg 十进制溢出 422 |
| #85 | P1 | 修复中 | 语义来源固定 1000 行、过滤 total 错误 |
| #86 | P1 | 修复中 | 整模型 digest 当对象级 pin |
| #87 | P1 | 修复中 | proposals/list 单条过期导致整页 409 |
| #88 | P1 | 修复中 | 认证在 workspace 行锁内跨网络，串行化 |
| #89 | P1 | 修复中 | 40001/40P01/57014 被写成持久 failed |
| #90 | P2 | 已修待集成 | 匿名 `/auth/config` 泄露管理员邮箱 |
| #91 | P1 | blocked | 生产管理员登录 401，无合法验收会话 |
| #92 | P2 | 修复中 | 工作台宿主 403/405、登录/登出、SPA 深链接等 UI |
| #93 | P3 | 修复中 | API 契约/网关 14 项一致性缺陷 |
| #94 | P2 | open | 验收夹具缺口：published 0/28、写路径未验证 |

## 3 关键证据

### 生产侧

- 匿名可访问：`/website/`、`/login`、`/metaontoos-platform/config` 200；其余 401。
- 生产登录 `POST /metaontoos-platform/auth/login`（本地同账号同密码）→ 401；`bootstrapRequired:false`、`initialize` 401；无有效会话。
- 生产内核 `verify502_qitao/1` published/active，但 `workspaceActive:false`、`/models/active` 404；`registration-context` 503 `MODEL_HEAD_UNAVAILABLE`。
- 生产首页“内核已发布的 active 本体模型暂不可用”；本体中心“当前生效版本里还没有本体对象”；应用中心“尚无已发布并激活的模型”；知识库“数据中心来源读取失败”。

### 本地侧

- 数据目录、业务对象 draft、数据服务、共享配置、AI 中心、知识库只读基本可用。
- `POST /api/ontology/objects/query` + `text/plain` 200（网关 415）：纵深防御缺口。
- 对象 published 0/28：27 个无正式版本/来源绑定，`object-poc-material` 为 `BOUND_OBJECT_UNBOUND`；应用查询固定 published，因此 422。
- 16 并发认证请求严格线性 206→3737ms；两起 57014→503（#88）。
- 全量 inventory avg 422 `QUERY_DECIMAL_OVERFLOW`（#84）；本地 138 份资产/13,604 条（测试写入后）。

## 4 未验证/阻断边界

- 生产登录后全功能、生产写路径：无有效会话（#91）。
- 本地 published 对象读、应用查询成功链：无已发布且绑定来源的夹具（#94）。
- 全部写路径/状态机：approve/apply/replay、publish/retire、PUT/DELETE、records 写、imports、retry/cancel、notifications、AI publish、application execute/compensate。
- AI 资源 CRUD/模型调用、知识文档写入/索引、指标定义/查询、识别任务、调度执行、列式数据集上传：无样本/无凭证。
- 生产 TLS 证书链细节、HSTS、CORS 全矩阵：部分未取。

## 5 修复与复测门槛

1. 所有 open issue 修复并通过单测/类型检查。
2. 3 个 agent 用同一套全功能清单复测；每个原失败项必须有“通过”证据，不能只写“已修”。
3. 生产必须取得合法会话后重跑登录后矩阵；否则最终结论只能是“生产未验证”，不能宣称线上全功能可用。
4. 修复后更新本报告与 `findings.json`，关闭 issue，合并 main 并推送。
5. 每小时循环一次，直到 bug=0；若仍有 blocked，必须明确列出而不是标通过。

## 6 复现

- agent-a：`cd verification/prod-crosscheck-20261127/round2/evidence-a && node matrix.mjs --cases cases-batch6.json --out results-batch6.json`
- agent-b：`cd D:\Hermes\Runtime\MetaOntoOS\pw-tools && node part1.mjs && node part2.mjs && node part3.mjs && node gen.mjs`
- agent-c：`node verification/prod-crosscheck-20261127/round2/evidence-c/probes/p2-crosschain.mjs`

> 本报告是初版，修复/复测后必须更新计数与结论，不能把“修复中”当作“已通过”。
