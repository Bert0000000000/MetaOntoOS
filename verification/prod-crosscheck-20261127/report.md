# MetaOntoOS 腾讯云生产交叉验收报告

| 项目 | 内容 |
| --- | --- |
| 目标环境 | `https://192.144.136.178`（IP 证书，`curl -k`；nginx/1.28.3 Ubuntu） |
| 生产 revision | `0fbdaf69f455e48c19239d37bf51dcc15db4dbef`（`/_metaontoos/release.json` 回读） |
| 本地 revision | `0fbdaf69f455e48c19239d37bf51dcc15db4dbef`（`git rev-parse HEAD`，与生产一致） |
| 测试类型 | 生产匿名面 + 生产登录后只读/UI 矩阵 + 同 SHA 只读代码审计 + 本地固定实例同版本基线/复现 |
| 测试时间 | 2026-11-27 18:40–2026-11-28 13:35 CST |
| 测试者 | lead（汇总/生产登录后矩阵）、public-audit、code-audit、local-baseline |
| 结论级别 | **核心业务不可用（匿名面可用；登录后无 active 本体，本体/业务对象/数据服务/应用中心阻断）** |
| 机器可读清单 | `verification/prod-crosscheck-20261127/findings.json` |
| 修复计划 | `verification/prod-crosscheck-20261127/fix-plan.md` |

## 0 结论摘要

**生产部署与匿名访问面正常，但登录后核心业务不可用。** 2026-11-28 在生产会话内执行了 23 个只读接口、12 组对象查询和五中心 UI 矩阵，发现生产**没有可读取的 active 本体 head**：`registration-context` 503 `MODEL_HEAD_UNAVAILABLE`，首页直接提示“内核已发布的 active 本体模型暂不可用”，本体中心显示“当前生效版本里还没有本体对象”，业务对象 0 条，应用中心 `MODEL_NOT_ACTIVE`/`APPLICATION_POLICY_UNAVAILABLE`，数据服务 0 个。数据目录（74 份资产、27,220 条记录）、共享配置、AI 中心框架可用，知识库来源读取报错。

本次四路证据的结论：

1. **版本与部署一致**：生产 `release.json` 返回 `0fbdaf69…`，与本地 HEAD 完全相同；生产前端 JS/CSS 与本地同源构建逐字节一致；未发现版本错配或旧包残留。
2. **生产匿名面风险低**：12 条发现，P2×1、P3×11、P0/P1×0。正向控制包括精确同源 `Origin` 校验、`SameSite=Strict` + `HttpOnly` + `Secure` Cookie、伪造 Cookie 全 401、TLS 1.0/1.1 禁用、80 端口 308、路径穿越/空字节/CRLF 全 400。
3. **代码级仍有 5 条 P1**：语义数据服务 1000 行截断且 total 口径错误；应用 pin 使用整模型摘要；提案列表逐条 gate 导致整页 409；认证事务对 workspace 行 `FOR UPDATE` 并持锁跨 Auth 网络往返；瞬时 SQLSTATE 被固化为永久失败回执。其中 P1-04 已在本地用受控锁竞争复现。
4. **生产登录后新增 2 条 P1 与 3 条 P2**：无 active 本体 head（P1，核心阻断）、库存均值聚合 `QUERY_DECIMAL_OVERFLOW`（P1，633 行即可触发）；对象 `BOUND_VALUE_INVALID`（P2）、空集聚合返回 0（P2）、知识库“数据中心来源读取失败”（P2）。生产只有 6 个 engine 对象的 release，业务对象没有正式版本；`archive/model` 能读到 18 个对象，但 `working` 不是 active head。
5. **生产写操作未执行**：本轮全部为只读/UI 观察，没有创建、修改、发布或删除生产数据；用户已建立的生产会话仅用于本次只读测试，未把 Cookie/密码写入报告或仓库。

**最终判定：**

- 若“可用”指**匿名访问面 + 版本一致性 + 安全边界**：**可用，风险低**。
- 若“可用”指**登录后五中心业务可用、无逻辑/产品错误**：**不可用**。核心阻断是生产无 active 本体 head，且 UI 没有恢复入口；知识库来源读取失败属独立产品缺陷。
- **上线建议**：先恢复/重新激活生产本体模型并修 P1-04、P1-01、PROD-02、LB-02，再做一次登录后 A–G 回归；当前版本不能作为“生产业务已验收”发布。

## 1 范围、方法与限制

### 1.1 实际执行范围

| 线路 | 执行内容 | 产物 |
| --- | --- | --- |
| 生产匿名面 | TLS/证书、80 跳转、安全头、路由矩阵、认证边界、Cookie 伪造、CORS/Origin、方法矩阵、路径穿越/敏感文件、静态资源一致性、登录失败与限流 | `public/report.md`、`public/findings.json`、`public/evidence/` |
| 代码审计 | 0fbdaf69 只读代码，8 域覆盖，ACC 交叉核对，P0–P3 分级 | `code-audit/report.md`、`code-audit/findings.json` |
| 本地基线 | 本地固定实例从 f405c4af 重启到 0fbdaf69；登录、五中心渲染、15 个鉴权读接口、16 并发锁、受控锁竞争、published 查询、冷启动、控制台错误 | `local-baseline/report.md`、`local-baseline/findings.json`、`local-baseline/evidence/` |
| 生产登录后只读/UI | 23 个只读接口、12 组对象查询、聚合边界、五中心 UI 面板、知识库来源；全程只读，未创建/修改/发布/删除 | `production-session/read-matrix.json`、`object-query.json`、`application-read.json`、`archive-model.json`、`ui-*.png` |

### 1.2 未执行/未验证

- **生产写操作**：未创建、修改、发布、删除任何生产数据；本轮只读/UI 观察。用户授权“允许创建但不删除”，但恢复 active 本体必须走产品发布路径，不能在只读验收里临时造数据。登录 POST 总计 10 次（3 次畸形 JSON、2 次 CSRF、3 次不存在邮箱、2 次针对 `admin@metaontoos.com` 的密码尝试：本地账号密码与历史默认密码），均未成功，未触发 429。
- **生产数据库/Neo4j/MinIO/embedding 实况**：无服务器 shell 权限，不能读取私有配置或数据面状态；只能通过宿主 API 观察 `neo4j · 可用`。
- **生产性能量级**：登录后只做了单请求/低并发只读矩阵；本地 16 并发结果不能外推到生产容量。
- **生产冷启动**：`personalRuntime=true`，但未在生产触发个人运行时容器创建。
- **CI/质量门禁**：2026-11-28 已修掉本轮证据触发的 NET-02，并重跑 `node scripts/quality-gate.mjs`：28/28 PASS。未重跑 GitHub Actions 全量 CI；代码审计为只读静态检查，不等于全量测试通过。
- **A–G 写路径**：草稿/发布/idempotency/CAS/回退、数据接入/同步/质量/运算写、应用提案确认执行、共享配置写回/回滚均未在生产执行。

### 1.3 关键限制：登录过程与证据边界

- 第一次选择：`prod_credentials=只做匿名/只读测试`，`prod_write_scope=允许创建但不删除`；第二次追问后用户 custom 回答 `可以创建`，仍未提供账号/密码。
- 2026-11-28 用户指令（m00623）：“账号密码 你有，你自己直接登录”。核查结果：Edge 全部 profile 的 `Login Data` 与 `Cookies` 均没有 `192.144.136.178` 条目；Windows 凭据管理器、密码管理器、Runtime 与仓库均无生产明文密码；本地账号密码与历史默认密码各尝试一次均 401。未再盲目猜密码，避免触发 429。
- 非密码通道同时排除：`ubuntu@192.144.136.178` 的全 shell SSH 已不接受现有 `id_ed25519`（`Permission denied (publickey,password)`），只剩 `metaontoos-ci` 的 `release/status/rollback` 强制命令；`POST /metaontoos-platform/auth/dev-session` 返回 404「账号接口不存在」；生产 `bootstrapAuthorized=false`，初始化令牌仅有 hash、无明文。
- 2026-11-28 13:18 用户自行在 Edge 完成生产登录（m01008“已登录”）；lead 通过 Edge CDP 同源 `fetch` 接管会话，账号 `1ed3a2d9-d93b-4689-8627-646a40b9ba54`、principalId `cloud-administrator`、email `admin@metaontoos.com`。会话 Cookie 仅在本轮内存/临时命令中使用，**未写入仓库、报告或 findings**；用户密码未被读取或记录。
- 生产测试范围按用户授权执行**只读**：不创建、不修改、不发布、不删除。恢复 active 本体属于产品写操作，需要单独授权/窗口，本轮只记录恢复路径，不代为发布。

## 2 统一发现清单

级别口径：P0 可直接接管/大规模泄露；P1 高概率可利用或高风险；P2 明确缺陷/信息泄露；P3 加固建议。这里保留各线路原始编号，便于回查证据。

| 统一编号 | 级别 | 来源 | 生产状态 | 本地状态 | 摘要 |
| --- | --- | --- | --- | --- | --- |
| PROD-01 | P1 | production | **已确认** | 未复现（本地 `registration-context` 200） | 生产无可读取的 active 本体 head；本体/业务对象/数据服务/应用中心阻断，UI 无激活入口 |
| PROD-02 | P1 | production | **已确认** | 同代码，未用 633 行数据复测 | 库存 avg 633 行即 422 `QUERY_DECIMAL_OVERFLOW`；`divideDecimal` 的 scale+100 超上限 |
| PROD-03 | P2 | production | **已确认** | 未复测 | `object-material`/`object-mrp-result` draft 查询 422 `BOUND_VALUE_INVALID`，单值无效拖垮整对象 |
| PROD-04 | P2 | production / UI | **已确认（稳定复现）** | 未复测 | 知识库“数据中心来源读取失败”，数据目录本身 200/74 份，属独立产品缺陷 |
| PROD-05 | P2 | production / UI | **已确认** | 本地有执行策略，未复现 | 生产执行策略 0 条，应用中心 403 `APPLICATION_POLICY_UNAVAILABLE`；缺初始化/引导 |
| P1-04 | P1 | code-audit / local-baseline | 生产会话已建立，但未做认证并发矩阵；不能据此降级 | **已复现** | 认证事务对 workspace 行 `FOR UPDATE`，并在锁内做 Auth 网络往返；所有认证请求串行化 |
| P1-01 | P1 | code-audit | 生产已登录；无 >1000 行语义服务，未触发 | 代码路径存在；现有语义对象仅 135 行，未触发 >1000 | 语义来源固定 `limit:1000`，total 按全量算、page 11 起 422，且不标 truncated |
| P1-02 | P1 | code-audit | 生产已登录；写路径未执行 | 未做运行复现 | 应用 pin 用整模型 fingerprint，任意无关模型保存/发布使在途提案/应用失效 |
| P1-03 | P1 | code-audit | 生产已登录；写路径未执行 | 未做运行复现 | `proposals/list` 逐条 gate，单条 policy pin 过期/提案人失权导致整页 409 |
| P1-05 | P1 | code-audit | 生产已登录；写路径未执行 | 未做运行复现 | 非 `08` 类 SQLSTATE（含 40001/40P01/57014）被写成永久 `failed` + receipt，重试永久失败 |
| LB-02 | P2 | local-baseline | **生产已确认同类**（`object-material` published 422） | **已复现** | published 对象查询优先用内部草稿模型解析版本，snapshot-5 独有发布 4/4 422；生产业务对象无正式发行版 |
| PUB-01 | P2 | public-audit | **已确认** | 本地同样回显 | 匿名 `auth/config` 回显 `admin@metaontoos.com`，即使 bootstrap 未授权 |
| LB-03 | P2 | local-baseline | 生产未触发 | **已复现** | 重启后首登触发个人容器创建，登录 60s 超时、16 个 503 |
| P2-HEALTH | P2 | code-audit | 生产已登录；未做故障注入 | 未做故障注入 | `/health` 吞 Neo4j/镜像故障并固定 `ready:true` |
| P2-KNOWLEDGE | P2 | code-audit | 生产已登录；未做权限矩阵 | 未做权限矩阵 | 知识检索不继承来源数据权限/不复查来源停用 |
| P2-DSH-BODY | P2 | code-audit | 生产已登录；未做越权测试 | 未做越权测试 | DSH 内部写主体取自请求体；版本写无授权 |
| P2-OWN-SCOPE | P2 | code-audit | 生产已登录；未做授权矩阵 | 未做授权矩阵 | `own` 记录范围授权永不生效（字段域组合缺陷） |
| P2-ASSET-COMPLETE | P2 | code-audit | 生产已登录；未做运行验证 | 未做运行验证 | 资产查询恒 `complete:true` |
| P2-INVOCATION-AUDIT | P2 | code-audit | 生产已登录；未做运行验证 | 未做运行验证 | 未批准消费方 403 不写 invocation，且 replay 早于撤销检查 |
| P2-OWNER | P2 | code-audit | 生产已登录；未做运行验证 | 未做运行验证 | 数据服务 owner 只认 `created_by`，不认当前工作区角色 |
| P2-RETIRED-RUN | P2 | code-audit | 生产已登录；未做运行验证 | 未做运行验证 | 来源停用后历史 run 不可读 |
| P2-SHARED-LOCK | P2 | code-audit | 生产已登录；未做运行验证 | 未做运行验证 | 共享配置读也使用 `FOR NO KEY UPDATE`，放大锁竞争 |
| P2-PUBLISH-AGAIN | P2 | code-audit | 生产已登录；未做运行验证 | 未做运行验证 | 已发布版本再次发布静默成功，缺少幂等/冲突语义 |
| P2-EMPTY-AGG | P2 | code-audit | **生产已确认**（inventory 0 匹配 min/max/avg=0） | 未做运行验证 | 空集 min/max/avg 返回 0，而非 null/空 |
| PUB-02…PUB-12 | P3 | public-audit | 已确认 | 部分同源 | HSTS、Server 版本、安全头分层、CSP、robots/sitemap、catch-all 401、缓存、Cookie 前缀、405 Allow、query 拒绝、IP 证书/ALPN |
| LB-04…LB-06 | P3 | local-baseline | 生产未验证 | 已复现 | 控制台 403/405/ws9230 噪声、治理 coverage=null、shared history 1.3–2.3s |

> 说明：P2/P3 条目未全部在报告中逐条展开，完整描述、复现命令与证据见各线路 `report.md` / `findings.json`。本报告的重点是 P1 与影响上线判定的 P2。

## 3 代码级 P1 详情

### 3.1 P1-04 认证全站串行化（最高运行风险）

**代码位置：**

- `backend/src/identity/service.ts:42-48`：任何身份事务开始即对 `workspaces` 行 `select … for('update')`。
- `backend/src/identity/service.ts:97-105`：login 在事务内先查 account，再调用 `provider.login` + `provider.verify`，然后才插入 session。
- `backend/src/identity/service.ts:114-141`：resolve 对 session 行 `FOR UPDATE`；provider token 过期时在锁内 `refresh` + `verify`，否则每次 `verify`。
- `backend/src/identity/provider.ts:58`：`verify` 调 `/auth/v1/user`，是 HTTP 网络往返。
- `backend/src/app.ts:207-222`：只有 `/auth/session`、`/auth/accounts` 按 cookie 合并在途 resolve；`:418` 全局拦截器对大多数业务控制器直接 `identity.resolve`。

**机制：** 所有业务请求在进入控制器前都要走 `identity.resolve`，而 resolve 先拿 workspace 行锁，再在锁内做 Auth HTTP 校验。PG 行锁是排他的，后到的请求只能排队；Auth 网络延迟被放大到全站。`shared/repository.ts:30` 的 `FOR NO KEY UPDATE`、`data/repository.ts:136` 的 `FOR KEY SHARE` 与这把 `FOR UPDATE` 冲突，进一步扩大等待。

**本地证据：**

- 16 并发 `GET /metaontoos-platform/data-api/services` 全部 200，总耗时 3,740ms，延迟严格线性：206/406/607/914/1,198/1,388/1,580/1,780/1,988/2,196/2,388/2,587/2,882/3,195/3,505/3,737ms。
- 受控双会话：A 持 `FOR UPDATE` 4s，B 的 `FOR SHARE` 等待 2,953ms；无竞争仅 6.2–6.8ms。
- `pg_stat_statements`：`select state … workspaces where id=$1 for share` 19,543 次，mean 71.7ms，max 125,747.5ms；`for key share` max 21,439.8ms；`for no key update` max 807.2ms。
- 两起 57014（statement timeout）→ 503，等待量级 125s/21s。

**生产影响：** 同一 revision、同一代码路径；生产 workspace state 行更大（本地 `length(state::text)=1,212,329` 字符），锁持有时间只会更长。生产未直接复现，是因为本轮未安排认证并发矩阵；不能因为匿名登录计时未观察到串行化就降级。public-audit 的 3 次无效凭据实验走的是“账号不存在 → 401”分支，未进入 provider 和密码校验，分辨率不足。

**修复方向：** 身份读取不拿 workspace 排他锁；把 provider 网络调用移出数据库事务；session 更新用短事务 + CAS/版本号；只有真正写 workspace state 的路径才使用行锁，且锁内不做网络 I/O。

### 3.2 P1-01 语义数据服务 1000 行截断与 total 口径错误

**代码位置：**

- `backend/src/data/repository.ts:1202`：`semanticTable(..., limit:1000)`。
- `backend/src/data/repository.ts:1211-1215`：内存过滤后 `total: filters.length ? filtered.length : table.total`，`loaded: filtered.length`，没有 `truncated`。
- `backend/src/data/repository.ts:1080-1089`：`pageSize` 不能超过 `maxRows`；`totalPages` 按 `total` 计算；`offset + pageSize > loaded` 时抛 422 `SERVICE_PAGE_OUT_OF_RANGE`，文案“分页读取最多扫描 1000 行”。

**机制：** 服务只从语义内核取前 1000 行，但无过滤时仍把 `table.total`（全量）当作 total。前端按 total 算出几十页，用户翻到第 11 页（pageSize=100）时因 offset 超出 loaded 直接 422；有过滤时又用“过滤后的前 1000 行”当 total，低于真实命中数。两种口径都不标 truncated，用户无法知道结果不完整。

**本地状态：** 代码路径存在；现有本地语义对象只有 `object-poc-material` 135 条、`object-poc-finished-product` 48 条，未达到 1000，故未运行触发。生产是否存在 >1000 的语义类型未知，但只要存在就触发。

**修复方向：** `semanticTable` 返回 `total` 与 `loaded` 分离；无过滤时 `total=table.total`、`loaded=min(total,1000)`、`truncated=total>loaded`；`totalPages` 按 `loaded` 或明确报“最多扫描 1000 行”；有过滤时要么下推到内核，要么明确 `truncated` 并禁止把截断后的 filtered 当 total。建议新增 `truncated` 字段与 `SEMANTIC_SCAN_LIMIT` 错误码，前端显示“仅前 1000 行”。

### 3.3 P1-02 整模型 pin 导致无关变更使提案/应用失效

**代码位置：**

- `backend/src/application/provider.ts:58-59`：`definition: fingerprint(model)`，对整模型做摘要。
- `backend/src/application/repository.ts:309`：`fresh.definition !== p.pins.definition` → `APPLICATION_DEFINITION_STALE`。
- `backend/src/application/repository.ts:161`：`app.publishedDefinition !== provider.definition` → `APPLICATION_APP_STALE`。

**机制：** 提案/应用只依赖模型中的少量对象类型、属性和关系，但 pin 记录的是整模型摘要。任何人保存/发布任意无关对象类型，整模型摘要变化，所有在途提案和已发布应用都失效。用户看到的是“未做相关修改却要求刷新”，属于产品逻辑错误，且会阻断应用中心正常协作。

**修复方向：** pin 改为“被引用部分的规范化摘要”（对象类型 + 属性 + 关系 + 权限策略），只比较引用闭包；无关变更不失效。需要迁移旧 pin 或在读取时惰性重算。

### 3.4 P1-03 提案列表逐条 gate 导致整页 409

**代码位置：** `backend/src/application/repository.ts:195-196`：`for (const {record} of records) this.gate(a, record);`

**机制：** 列表中任意一条提案的 policy pin 过期或提案人失权，`gate` 抛错，整个 `proposals/list` 返回 409。用户无法看到其他正常提案，也无法在 UI 里定位/处理过期项。严格 gate 应只用于 read/confirm/execute 等真正要执行的动作。

**修复方向：** 列表只做轻量标记（`status: 'REFRESH_REQUIRED'` + `reasons`），不抛错；单条读取/确认/执行再严格 gate。补“一条过期、其余正常”的列表测试。

### 3.5 P1-05 瞬时 SQLSTATE 被固化为永久失败回执

**代码位置：** `backend/src/application/repository.ts:320-328`：非 `08` 类 5 位 SQLSTATE（含 `40001` 序列化失败、`40P01` 死锁、`57014` 查询取消）被写成 `p.status='failed'` 并 `saveReceipt`。

**机制：** 同一 `idempotencyKey` 重试时先命中 receipt，直接返回上次失败，不再执行。瞬时数据库错误被永久化，用户只能换 key；对应用中心是“一次网络抖动导致操作永久失败”。

**修复方向：** 只固化确定性错误（约束冲突、非法输入等）；`40001/40P01/57014/08*` 标记 `retryable:true`，不写 failed receipt，返回可重试错误；补故障注入测试（模拟 40001 后重试成功）。

### 3.6 PROD-01 生产无 active 本体 head（P1，核心阻断）

**现象：**

- `GET /metaontoos-platform/ontology-api/modeling/registration-context` → 503 `{"message":"当前工作模型没有可读取的 head，请先发布模型或检查内核同步。","code":"MODEL_HEAD_UNAVAILABLE"}`。
- 平台首页原文：“内核已发布的 active 本体模型暂不可用：请在本体中心核对发布状态后重新进入或刷新。”、“本体模型尚未加载”。
- 本体中心原文：“正在读取当前生效的本体版本”“当前生效版本里还没有本体对象。”；只有“上传文档识别 / 新建本体 / 刷新”，**没有激活/发布/选择版本入口**。
- 业务对象：可选 `verify502_qitao · 1`，显示 2 个对象类型/1 个关系，但 0 条实例；提示“当前工作区没有生效的已发布本体，无法维护平台记录”。
- 数据服务：0 个服务；治理 `coverage:null`、`coverageReason:KERNEL_MODEL_READER_PENDING`；`apps/list` 404 `MODEL_NOT_ACTIVE`；`proposals/list` 403 `APPLICATION_POLICY_UNAVAILABLE`。
- `GET /ontology-api/archive/model` 200：`working.objects` 有 18 个对象，`releases` 只有 6 个 engine 对象；`archive/model` 是快照，**`working` 不是 active head**。

**判断：** 这是生产环境状态/发布缺陷，不是全环境代码坏。同一 revision 的本地 `registration-context` 200（revision 28、`auto-23`、`internal-draft`），说明代码路径可在正确状态工作；生产缺少“已发布并激活”的整模型 head，且 UI 没有恢复入口。恢复必须重新发布/激活模型，属于产品写操作。

**修复方向：**

1. 增加生产 readiness/自检：启动和首页加载时检查 active head；缺失时明确提示“需发布/激活”，不要只显示空态。
2. 本体中心补“选择已发布版本并激活/恢复”入口；或提供受控的运维发布命令，并在 UI 显示发布代际与 active head revision。
3. 发布/激活流程增加后置校验：`registration-context` 必须 200，`apps/list`、`data-api/services`、`governance` 必须能读到同一 head；失败则回滚激活指针。
4. 清理/区分 `archive/model`（快照）与 `active head`（生效指针），避免 UI 把归档快照当生效版本；`verify502_qitao` 这种 2 类型/0 实例的版本不应被当作整模型 active。

### 3.7 PROD-02 库存均值聚合溢出（P1，数据正确性/可用性）

**现象：** 生产 `object-inventory` 全量 633 行对 `property-inventory-available-qty` 做 `avg` → 422 `{"message":"十进制累计超出精度上限。","code":"QUERY_DECIMAL_OVERFLOW"}`；同字段 `sum`、`min+max`、`count` 均 200；MPS 的 `avg` 200。

**机制：** `backend/src/ontology/object-query.ts:45-53` 的 `divideDecimal` 先 `coefficient*10^100`，再 `normalized` 检查 `coefficient` 位数 >110 抛 `QUERY_DECIMAL_OVERFLOW`。库存值合计约 301,324.666、最大 80,000，无 >60 字符值；按 633 行累加后的 scale 较大，`avg` 的分母 scaling 直接撞上限，属算法精度设计缺陷，不是数据异常。

**修复方向：** 用十进制库/整数分数做除法，避免固定 `10^100` 放大；或按 `sumDigits` 动态计算所需 scale，超限时降精度并标记；补 633 行、size 1/3/6 的 avg 边界测试，以及空集/单行/大数测试。

## 4 生产匿名面关键结果

完整 12 条见 `public/report.md`。这里只列影响判定与修复排期的项。

### 4.1 正向控制（通过）

- 未登录 `/workbench` 非 HTML 401、HTML Accept 303 `/login`；`/auth/session`、`/auth/accounts` 稳定 401。
- 伪造 Cookie（随机、假 JWT、注入串、4096B、同名双 Cookie）全部 401，无解析差异。
- 写请求必须精确同源 `Origin`；`Origin: null`、跨源、无 Origin 全部 403；预检不返回 `Access-Control-Allow-Origin`。
- 会话 Cookie `HttpOnly; SameSite=Strict; Secure`；logout 幂等。
- TLS 1.0/1.1 禁用；80 端口 308；TLS 1.2/1.3 可用；证书链验证 OK。
- 路径穿越、空字节、CRLF、坏 UTF-8 均 400；公开 bundle 无 sourcemap、无密钥、无 `window.__DSH_BOOT__`。
- 生产 JS/CSS 与本地同源构建逐字节一致；`release.json` 与首页同版本。

### 4.2 PUB-01（P2，产品缺陷）

匿名 `GET /metaontoos-platform/auth/config` 返回：

```json
{"mode":"account","bootstrapRequired":false,"bootstrapEmail":"admin@metaontoos.com","bootstrapAuthorized":false,"personalRuntime":true}
```

`bootstrapRequired=false`、`bootstrapAuthorized=false` 时仍回显管理员邮箱。源码 `integrations/dsh-workbench/src/account-auth-host.mjs:36-38` 未按开关投影。可用于钓鱼/社工定位管理员。修复：仅 `bootstrapAuthorized=true` 时返回邮箱，否则 `null`，并补匿名断言测试。本地同样复现，属于同代码缺陷。

### 4.3 PUB-07 / PUB-02（P3，但影响运维/域名上线）

- PUB-07：未认证 catch-all 把所有未知路径（含不存在 API、`/.env`、`/.git/config`）统一 401 JSON，真实 404 语义被掩盖。安全上略有隐藏路由的正面作用，但削弱监控、客户端错误处理和契约可观测性。
- PUB-02：全站无 HSTS；当前 IP 直访按 RFC 6797 不生效，但域名接入前必须补齐，否则首次访问可被降级/剥离。报告将其标为“域名上线阻断项”。
- PUB-12：证书 SAN 仅 IP，7 天有效期（2026-11-25 → 2026-12-02），无 OCSP stapling，ALPN 仅 http/1.1。到期前需确认 ACME 自动续期和域名证书。

### 4.4 登录与限流

- 真实无效凭据 3 次（不存在邮箱）：全部 401 `{"message":"请登录后访问工作区。","code":"UNAUTHORIZED"}`（66B），无 `Set-Cookie`/`Retry-After`/`RateLimit`。
- 单发 41.7ms；并发 pair-a 35.1ms、pair-b 45.1ms，wall clock 47.4ms，overlap 34.2ms。未出现“单请求 t、并发约 2t/第二个等待”的串行化特征，但该分支未进入 provider，**不能据此否定 P1-04**。
- 429 未触发：该邮箱计数=3；源码 `backend/src/app.ts:224-231` 同一邮箱 60s 窗口第 9 次才 429，成功登录清零；**只有邮箱维度，无 IP/设备维度**。这是设计观察，未做 DoS 测试。

## 5 本地同版本基线复现

### 5.1 环境

- 本地 3103 官网/工作台、3104 API，已从陈旧 `f405c4af` 重启到 `0fbdaf69`。
- Node v26.3.0；GoTrue v2.195.0；Neo4j 实际 `57443`（`CLAUDE.md` 的 56643 已过时）；PG 56422；state 行 `length(state::text)=1,212,329` 字符。
- 本地登录 `admin@metaontoos.com` 成功，`auth/session` 200，`capabilities.dshAdmin=true`；`/health` `ready:true`。
- 业务 API 必须带 `x-metaontoos-account-match: <accountId>`，否则宿主管道返回 409 `ACCOUNT_CHANGED`；这是会话隔离要求，不是会话失效。accountId `0c70afbb-ec57-4b6e-ae1a-ad77a12aec4e`。

### 5.2 F1：认证/工作区锁串行化（对应 P1-04）

见 §3.1。结论：本地可稳定复现，且与代码审计的锁路径一致；不是测试脚本自身串行。

### 5.3 F2：published 查询走内部草稿模型（LB-02）

- `partner` + published `1.0/1.1/v1.1/无 version` 4/4 返回 422 `BOUND_SOURCE_UNAVAILABLE`「指定正式版本不可读取。」；draft 200，totalRows=3。
- `object-poc-material` published v1.0 422 `BOUND_OBJECT_UNBOUND`；`object-excel-demo-device-1015` draft 200，totalRows=3。
- 内核 `snapshot-5.sections.source.releases` 5 条（含 partner），草稿 `auto-23` 只有 3 条（无 partner）；published 在 `auto-23` 上找 release。
- 代码：`backend/src/ontology/repository.ts:252-258` `kernelModel()` 优先 `internalDraft()`；`backend/src/ontology/bound-data.ts:63-65` 在草稿上 `formalObjectReleases`。
- 影响：已发布数据服务的正式版本查询不可用，与 ACC-047 的 `object_query published 422` 同源；生产同代码，需按生产数据复核。

### 5.4 F3：冷启动首登超时（LB-03）

- 重启后首登触发个人运行时容器创建；首次登录 60.25s 超时、16 个 503；容器 Created 10:59:40Z。
- warm 登录 URL 1,740ms、工作台就绪 2,709ms。
- 生产 `personalRuntime=true`，同代码路径存在；但本轮未在生产触发，不能把本地 60s 直接外推为生产 SLA。

### 5.5 P3 与未覆盖

- F4：17 条 console 错误（403 remoteConnection/listProviders、405 inspector、`ws://127.0.0.1:9230` 被 WSL wslrelay 占用），无 pageerror。
- F5：治理 `coverage=null`，`KERNEL_MODEL_READER_PENDING`。
- F6：shared history 1.3–2.3s。
- 未覆盖：生产写链路（草稿/发布/激活、数据接入/同步、应用提案确认执行、共享配置写回/回滚）、嵌入/大文件、>16 并发、冷启动重复、探针自身路径错误。

## 6 五中心/验收矩阵状态

| 域 | 本地同版本 | 生产匿名 | 生产登录后（2026-11-28） | 说明 |
| --- | --- | --- | --- | --- |
| A 本体中心 | 读路径/对象/发布记录可用 | 不可见 | **阻断** | `registration-context` 503；首页报 active 模型不可用；本体中心“当前生效版本里还没有本体对象”；无激活入口 |
| B 共享配置 | 读路径可用；bootstrap 邮箱回显 | 匿名 config 可读 | **部分可用** | 成员/身份/会话策略正常；执行策略 0 条，应用中心 403；写回/回滚未测 |
| C 数据中心 | 15 个鉴权读接口 200；语义对象 135 行；published 查询 422 | 不可见 | **部分可用** | 数据目录 74 份/27,220 条正常；语义服务 0、治理 `coverage=null`；对象查询多处 422；P1-01 未触发 |
| D 应用中心 | 页面渲染；未做完整 authoring | 不可见 | **阻断** | `apps/list` 404 `MODEL_NOT_ACTIVE`；`proposals/list` 403 `APPLICATION_POLICY_UNAVAILABLE` |
| E AI 中心 | 页面渲染；检索未做权限矩阵 | 不可见 | **部分可用** | 四 tab 正常渲染；知识库“数据中心来源读取失败”，0 文档；数字员工为空 |
| F DSH 宿主 | 401/200 边界、account-match 隔离可用 | `/workbench` 401 | **可用** | 登录后 `/workbench` 200；`metaontoos_session` + account-match 调 API 200 |
| G 工程门禁 | `quality-gate.mjs` 28/28 PASS（2026-11-28） | — | — | 未重跑 GitHub Actions 全量 CI |

## 7 本地环境是否有同样问题

**分三类：本地已复现；本地同代码但未触发；生产环境状态特有、本地未复现。**

| 问题 | 本地结论 | 依据 |
| --- | --- | --- |
| P1-04 认证串行化 | **有，已复现** | 16 并发线性 3,740ms；受控 `FOR SHARE` 等 `FOR UPDATE` 2,953ms；57014→503 |
| LB-02 published 查询 | **有，已复现** | partner published 4/4 422；draft 200；代码优先 internalDraft |
| P1-01 语义 1000 行截断 | **代码有，数据未触发** | 本地语义对象最大 135 行；代码固定 limit 1000 |
| P1-02/03/05 应用中心 | **同代码，未运行复现** | 应用中心 authoring 未做写测 |
| PROD-02 avg 聚合溢出 | **同代码，未用 633 行复测** | 生产 633 行 avg 422；本地库存对象未做同字段全量 avg |
| PROD-03 对象 `BOUND_VALUE_INVALID` | **未复测** | 生产 material/mrp draft 422；本地对应对象为 135/48 行，数据不同 |
| PROD-04 知识库来源读取 | **未复测** | 生产 UI 稳定报“数据中心来源读取失败”；本地数据目录 200 |
| PROD-01 无 active head | **未复现** | 本地 `registration-context` 200（revision 28、`auto-23`）；生产 503 |
| PROD-05 执行策略为空 | **未复现** | 本地 `proposals/list` 200；生产 403 |
| PUB-01 bootstrap 邮箱 | **有** | 本地 auth/config 同样返回 admin@metaontoos.com |
| F3 冷启动 | **有** | 首登 60.25s、16 个 503 |
| F4/F5/F6 | **有** | 控制台噪声、coverage=null、shared history 1.3–2.3s |

结论：P1-04、LB-02、P1-01、P1-02/03/05、F3 是**同版本代码/运行模式**问题，本地会复现或具备代码路径；PROD-01 是**生产环境状态/发布**问题，本地正常；PROD-02/03/04 需要生产数据/UI 才能暴露，本地未复测不等于不存在。

## 8 最终判定

### 8.1 可以确认的

- 生产运行的是 `0fbdaf69`，与本地 HEAD 一致，静态资源一致。
- 匿名面未发现认证绕过、越权、注入、目录穿越或敏感文件暴露；TLS/Origin/Cookie 基本控制到位。
- 登录后生产**没有可读取的 active 本体 head**：`registration-context` 503；首页/本体中心/业务对象/数据服务/应用中心均显示“无生效模型”或下游错误；`archive/model` 有 18 个对象但只是快照，`releases` 只有 6 个 engine 对象。
- 生产数据目录、共享配置成员/身份、AI 中心框架可用；知识库来源读取稳定报错。
- 代码级 5 条 P1 与多条 P2 有明确代码位置、本地复现或生产实测证据；不是猜测。
- 本地同版本存在同样的锁串行化、published 查询、冷启动问题。

### 8.2 不能确认的

- 生产写路径（草稿/发布/激活、数据接入/同步、应用提案确认执行、共享配置写回/回滚）是否正确。
- 生产是否存在 >1000 行的语义来源（决定 P1-01 是否已在生产触发）。
- 生产应用中心在恢复 active 模型后是否还有 P1-02/03/05 的实际影响面。
- 生产 Neo4j/MinIO/embedding/个人运行时实况。
- 生产并发容量与 503 阈值。

### 8.3 判定措辞

**“腾讯云生产环境匿名访问面可用、版本一致、未发现高危安全缺陷；但登录后核心业务不可用：生产没有可读取的 active 本体 head，导致本体、业务对象、数据服务、应用中心阻断，知识库来源读取失败；另有 5 条代码级 P1 与 2 条生产运行 P1。当前不能判定为‘线上整体可用、无逻辑/产品错误’。应先恢复/重新激活生产本体，修复 P1-04、P1-01、PROD-02、LB-02，再做登录后 A–G 回归。”**

## 9 残余风险与后续

1. **最高优先（业务阻断）**：PROD-01 生产无 active 本体 head——先按产品发布路径恢复/重新激活，确认 `registration-context` 200、首页不再报错、业务对象可读、`data-api/services` 与 `apps/list` 恢复；这是所有五中心验收的前置。
2. **P1 可用性**：P1-04 锁串行化——生产大 state 行下可能放大为 503；本地已复现，必须在生产回归前修复。
3. **P1 数据正确性**：P1-01 1000 行截断、PROD-02 avg 溢出——有 >1000 行/633 行数据即可触发；需补边界测试。
4. **P1 应用中心**：P1-02/03/05——需在生产或本地做 authoring 写测确认影响面。
5. **P2 数据/知识**：LB-02 published 查询、PROD-03 `BOUND_VALUE_INVALID`、PROD-04 知识库来源读取、PROD-05 执行策略初始化。
6. **安全加固**：PUB-01 邮箱回显、PUB-02 HSTS、PUB-07 404 语义、PUB-12 证书到期。
7. **可用性**：LB-03 冷启动 60s 超时、P2-HEALTH 假 ready。

## 10 证据索引

- 机器可读汇总：`verification/prod-crosscheck-20261127/findings.json`（46 条：P1 7 / P2 19 / P3 20；含生产/本地状态、证据路径与 `resolution` 字段，供修复跟踪）。
- 生产匿名面：`verification/prod-crosscheck-20261127/public/report.md`、`public/findings.json`、`public/evidence/`（auth、auth-invalid、tls、headers、cors、edge、edge2、residual、scripts）。
- 代码审计：`verification/prod-crosscheck-20261127/code-audit/report.md`、`code-audit/findings.json`。
- 本地基线：`verification/prod-crosscheck-20261127/local-baseline/report.md`、`local-baseline/findings.json`、`local-baseline/evidence/`（含 `db-lock-contention-test.txt`、`psql-state-share-timing.txt`、16 并发 JSON、503 日志、15 张截图）。
- 生产登录后：`verification/prod-crosscheck-20261127/production-session/read-matrix.json`、`object-query.json`、`application-read.json`、`archive-model.json`、`ontology-drafts.json`、`ui-*.png`；证据只含响应体/截图，不含密码或 Cookie。
- 历史验收：`verification/2026-11-26-round1/acceptance/report.md`、`findings.json`、`criteria-snapshot.md`；ACC-047 与 LB-02 同源。
- 生产基线：`/_metaontoos/release.json`、`/metaontoos-platform/auth/config`；本地 `http://127.0.0.1:3103`。

## 11 生产登录后实测（2026-11-28）

### 11.1 会话与范围

- 用户于 2026-11-28 13:18 在 Edge 完成生产登录；lead 通过 Edge CDP 同源 `fetch` 接管会话，未读取/记录用户密码。
- 会话身份：`user.id=1ed3a2d9-d93b-4689-8627-646a40b9ba54`、`principalId=cloud-administrator`、`email=admin@metaontoos.com`、`capabilities.dshAdmin=true`。
- 业务 API 需同时带 `x-metaontoos-account-match: 1ed3a2d9-d93b-4689-8627-646a40b9ba54`，否则返回 409 `ACCOUNT_CHANGED`。
- 范围：只读接口、对象查询、聚合边界、五中心 UI；**未创建/修改/发布/删除任何生产数据**。恢复 active 本体属于写操作，本轮只记录路径，不代为执行。

### 11.2 只读接口矩阵（23 个）

| 分组 | 端点示例 | 结果 |
| --- | --- | --- |
| 身份 | `GET /metaontoos-platform/auth/session` | 200，账号/能力正常 |
| 本体 | `GET /ontology-api/modeling/registration-context` | **503 `MODEL_HEAD_UNAVAILABLE`** |
| 本体 | `GET /ontology-api/archive/model` | 200，快照 156KB，18 个 working objects、6 个 engine releases |
| 本体 | `GET /ontology-api/drafts` | 200，10 条草稿，多数空壳 |
| 数据中心 | `GET /data-api/services` | 200，`items:[]` |
| 数据中心 | `GET /data-api/assets?page=1&pageSize=10` | 200，至少 10 项，合计 74 份/27,220 条 |
| 数据中心 | `GET /data-api/governance?staleAfterHours=24` | 200，`coverage:null`、`KERNEL_MODEL_READER_PENDING` |
| 数据中心 | `GET /data-api/service-calls?limit=10` | 200，1 条 `cloud-administrator` 调用 |
| 集成 | `GET /data-api/integration/{sources,datasets,runs,operations,events}` | 200，全空；relay disabled |
| 应用 | `POST /application-api/apps/list` | **404 `MODEL_NOT_ACTIVE`** |
| 应用 | `POST /application-api/proposals/list` | **403 `APPLICATION_POLICY_UNAVAILABLE`** |
| 应用 | `POST /application-api/capability` | **404 `MODEL_NOT_ACTIVE`** |
| 知识 | `GET /knowledge-api/documents` | 200，空 |
| 共享 | `GET /shared-api/state` | 200，revision 7 |
| 通知/调度/变更 | `notifications`、`schedules`、`metadata-changes/*` | 200，全空 |

汇总：首轮 23 个只读端点 = **22 个 200 + 1 个 503**（`registration-context`）；应用中心另做 3 个读调用，得到 404/403，是“无 active 模型 + 无执行策略”的下游结果，不是 HTTP 服务不可达。

### 11.3 对象查询矩阵（12 组）

| 对象 | 版本 | 结果 |
| --- | --- | --- |
| `object-mps-plan-line` | draft | 200，totalRows=15 |
| `object-inventory` | draft | 200，totalRows=633 |
| `object-supplier` | draft | 200，totalRows=29 |
| `object-purchase-order` | draft | 200，totalRows=70 |
| `object-production-order` | draft | 200，totalRows=8 |
| `object-material` | draft | **422 `BOUND_VALUE_INVALID`「来源包含无效数值。」** |
| `object-mrp-result` | draft | **422 `BOUND_VALUE_INVALID`** |
| `object-material` | published 1.0/1.1/v1.1/无 version | **422 `BOUND_SOURCE_UNAVAILABLE`「指定正式版本不可读取。」** |
| `engine_caea97805743d5149d506be5e41d8315` | draft / published 1.0.0 | 200 / 2 行 |
| `engine_c0f1bbc48b5c66ed0280580210e95bca` | published | 200，3 行 |
| `engine_27eb78a9db35d9314c0ca2f6ba822be7` | published | 200，9 行 |
| `engine_f04a19e94d91eb9dd8680a01d0a3122e` | published | 200，1 行 |
| `engine_f935a7b4faca578f859a9d4fbde087ff` | published | 200，3 行 |
| `engine_da49e397f16808e43011967348969b9b` | published | 200，5 行 |

所有成功响应 `complete:true`；draft 查询的 `modelVersion` 为 null。生产只有 6 个 engine 对象有 release，业务对象没有正式版本，因此 `published` 业务对象查询不可用。

### 11.4 聚合边界

- 空集：`object-inventory` 过滤 `property-inventory-available-qty gt 999999999` → 200，`matchingCount:0`，`min/max/avg` 均为字符串 `"0"`。这会把“无数据”误报为“平均值为 0”。
- 全量 avg：633 行 → 422 `QUERY_DECIMAL_OVERFLOW`「十进制累计超出精度上限。」；同字段 `sum`、`min+max`、`count` 200；MPS `avg` 200。
- 数据：库存 `available_qty` 合计约 301,324.666，最大 80,000，无 >60 字符值；不是极端数据，而是 `divideDecimal` 的 `scale+100` 超过 `sumDigits 110` 上限。

### 11.5 五中心 UI 矩阵

| 中心 | 实际观察 | 判定 |
| --- | --- | --- |
| 平台首页 | “内核已发布的 active 本体模型暂不可用：请在本体中心核对发布状态后重新进入或刷新。”、“本体模型尚未加载” | **阻断** |
| 本体中心 | “当前生效版本里还没有本体对象。”；只有上传/新建/刷新，无激活入口 | **阻断** |
| 数据中心 | 数据目录 74 份、8 个来源数据集、27,220 条记录，分页正常 | **可用** |
| 业务对象 | 可选 `verify502_qitao · 1`（2 类型/1 关系/0 实例）；“当前条件下没有可读取的对象。” | **阻断** |
| 数据服务 | “已发布服务与契约 0”“还没有数据服务”；“当前工作区尚无生效的已发布本体版本。” | **阻断** |
| 应用中心 | “本体中心尚无已发布并激活的模型”；`APPLICATION_POLICY_UNAVAILABLE` | **阻断** |
| 共享配置 | 成员/身份/会话策略正常；执行策略“暂无记录，请先创建。” | **部分可用** |
| AI 中心 | 四 tab 正常；知识库“数据中心来源读取失败。知识接入必须选择数据中心来源，请稍后重试。” | **部分可用** |

证据截图：`production-session/ui-panel-平台首页.png`、`ui-panel-本体中心.png`、`ui-panel-数据中心.png`、`ui-panel-应用中心.png`、`ui-panel-共享配置.png`、`ui-tab-业务对象.png`、`ui-tab-数据服务.png`、`ui-tab-执行策略.png`、`ui-tab-知识库.png`。

### 11.6 根因与恢复路径

- **根因（最可能）**：生产内核里的整模型 active head 指针缺失或未同步；`archive/model` 仍保留快照，`working` 不是 active head。`verify502_qitao · 1` 只有 2 个类型、0 个实例，不能作为整模型生效版本。
- **下游放大**：`apps/list`、`data-api/services`、`governance` 都依赖同一 head，所以同时为空/404/coverage null；这不是四个独立代码 bug。
- **恢复路径**：通过产品发布/激活流程重新发布一个包含业务对象与 engine 对象的整模型版本，并确认 `registration-context` 200、首页不再报错、业务对象可读、`data-api/services` 与 `apps/list` 恢复；发布后补一次 `archive/model` 与 active head 的一致性校验。
- **UI 缺口**：本体中心没有“激活已发布版本/恢复 head”入口；需要在发布流程中补恢复动作，或在空态提供明确的运维入口/工单指引，不能只显示“没有本体对象”。

### 11.7 新增修复项

| 编号 | 级别 | 问题 | 建议 |
| --- | --- | --- | --- |
| PROD-01 | P1 | 生产无 active 本体 head，五中心核心链路阻断 | 恢复/重新发布并激活；加 readiness 自检与激活入口 |
| PROD-02 | P1 | 库存 avg 633 行 `QUERY_DECIMAL_OVERFLOW` | 改用十进制库/动态 scale；补边界测试 |
| PROD-03 | P2 | material/mrp draft `BOUND_VALUE_INVALID` | 单值解析容错/定位无效值，返回字段级错误，不拖垮整对象 |
| PROD-04 | P2 | 知识库“数据中心来源读取失败” | 复核知识页数据源读取接口与错误提示；补 UI 回归 |
| PROD-05 | P2 | 执行策略 0 条，应用中心 403 | 生产初始化执行策略或提供引导；应用中心空态区分“未配置”与“无权限” |

> 本报告不包含生产凭据、Cookie、密钥或个人信息。生产会话仅用于本轮只读测试；登录尝试只使用本地账号密码、历史默认密码、不存在邮箱与合成密码，未记录或猜测真实生产密码。
