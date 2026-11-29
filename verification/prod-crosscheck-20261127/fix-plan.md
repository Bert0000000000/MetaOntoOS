# MetaOntoOS 腾讯云生产交叉验收修复计划

| 项目 | 内容 |
| --- | --- |
| 依据报告 | `verification/prod-crosscheck-20261127/report.md` |
| 目标版本 | `0fbdaf69f455e48c19239d37bf51dcc15db4dbef`（当前生产/本地同 SHA） |
| 制定时间 | 2026-11-27（2026-11-28 登录后实测更新） |
| 原则 | 先恢复生产可用状态，再修运行风险与数据正确性，最后修产品逻辑；每项必须有可复现测试；不以“本地通过”代替生产回归 |
| 发布门槛 | PROD-01 未恢复 active 本体、P1-04/P1-01/PROD-02/LB-02 未修复并回归前，不把当前版本作为“生产业务已验收” |

## 0 修复批次总览

| 批次 | 内容 | 目标 | 预计工作量 |
| --- | --- | --- | --- |
| B0（生产恢复，最高优先） | PROD-01 生产 active 本体 head 恢复/激活、PROD-05 执行策略初始化 | 五中心核心链路重新可用 | 0.5–1 人日（含验证） |
| B1（阻断业务验收） | P1-04 认证串行化、P1-01 语义截断、PROD-02 avg 溢出、LB-02 published 查询 | 消除 503 放大与数据正确性错误 | 5–7 人日 |
| B2（阻断应用中心验收） | P1-02 整模型 pin、P1-03 列表 gate、P1-05 永久失败回执、PROD-03 对象脏值 | 应用中心可正常协作/重试，对象查询可定位脏值 | 4–5 人日 |
| B3（生产加固/可用性） | PUB-01 邮箱回显、PROD-04 知识库来源、LB-03 冷启动、P2-HEALTH、P2-KNOWLEDGE、PUB-02/07/12 | 安全、知识接入与首登体验 | 5–7 人日 |
| B4（其余 P2/P3） | 审计、owner、asset complete、空集聚合、缓存/Cookie/405 等 | 质量与可观测性 | 5–8 人日 |

建议顺序：**B0 → B1 → B3 的 PUB-01/知识库/冷启动 → B2 → B4**。B0 是业务阻断，必须先恢复；P1-04 与 P1-01/PROD-02 可并行；LB-02 与 P1-01/PROD-02 同属数据读取链路，建议同一人连续修，避免重复改 `data/repository.ts` 与 `ontology/bound-data.ts`。

## 0.1 B0：恢复生产 active 本体（最高优先）

**问题回顾（PROD-01）：**

- 生产 `GET /ontology-api/modeling/registration-context` → 503 `MODEL_HEAD_UNAVAILABLE`；首页“内核已发布的 active 本体模型暂不可用”；本体中心“当前生效版本里还没有本体对象”；业务对象 0 条；数据服务 0；`apps/list` 404 `MODEL_NOT_ACTIVE`；`proposals/list` 403 `APPLICATION_POLICY_UNAVAILABLE`。
- `GET /ontology-api/archive/model` 200，`working.objects` 18 个，但 `releases` 只有 6 个 engine 对象；`verify502_qitao · 1` 只有 2 个类型、0 个实例，不能作为整模型 active。
- 本地同 revision `registration-context` 200（revision 28、`auto-23`、`internal-draft`），说明是生产状态/发布问题，不是全环境代码坏。

**目标：** 生产重新有可读取的 active head，五中心不再报“无生效模型”；恢复过程可审计、可回滚，不把归档快照直接当 active。

**执行步骤：**

1. **冻结与备份**：确认当前 revision `0fbdaf69`；备份 Neo4j 当前快照/`archive/model`、PG `workspaces.state`、`shared/backend-config.json`；记录当前 active head 缺失状态。
2. **选择恢复路径**：优先用产品发布/激活流程（内核 publish/activate），不要直接写 Cypher active 指针；若当前 UI 没有入口，先用受控后端命令/运维脚本，补 UI 入口作为同一修复的一部分。
3. **构造整模型版本**：至少包含业务对象（material/inventory/supplier/purchase-order 等）与 6 个 engine 对象；不要把 `verify502_qitao`（2 类型/0 实例）当整模型；不要复制 `archive` 的 `working` 到草稿绕过发布。
4. **激活并校验**：`registration-context` 200；首页不报“active 不可用”；本体中心可见对象；`data-api/services`、`governance`、`apps/list` 能读到同一 head；`archive/model` 与 active head 的 revision/对象数一致。
5. **初始化执行策略（PROD-05）**：共享配置创建最小执行策略，确认 `proposals/list` 不再 403；应用中心空态区分“未配置/无权限/模型未激活”。
6. **只读回归**：重跑 `read-matrix.json` 23 个端点与五中心 UI 截图；记录 200/非 200 对照。

**验收：**

- 生产 `registration-context` 200，`modelRevision`/`version` 与发布记录一致；
- 首页、本体中心、业务对象、数据服务、应用中心不再显示“无 active 模型”；
- `data-api/services` 至少返回发布的服务（若确实没有服务，需在报告中标注“无服务”而不是“阻断”）；
- 生产只读矩阵 23/23 200（允许业务空集，但不允许 503 `MODEL_HEAD_UNAVAILABLE`/404 `MODEL_NOT_ACTIVE`）；
- 执行策略存在，`proposals/list` 200（允许空列表）。

**风险/回滚：** 激活失败时回滚到上一 active 指针/快照；不要删除 archive；不要把“恢复”做成直接改数据库指针。生产写操作需在维护窗口执行并留审计。

**注意：** 本轮只读测试没有执行该恢复；PROD-01 仍是当前生产业务阻断项，修复前不能把登录后矩阵判为 PASS。

## 1 B1：阻断业务验收（必须先做）

### 1.1 P1-04 认证全站串行化

**问题回顾**：`identity.resolve` 在 `workspaces` 行上 `FOR UPDATE`，并在锁内调用 Auth `/auth/v1/user`；所有业务请求经全局拦截器走该路径。本地 16 并发线性 3,740ms，受控 `FOR SHARE` 等待 2,953ms，已出现 57014→503。

**目标**：身份读取不再持有 workspace 排他锁；provider 网络调用不发生在数据库事务内；并发请求延迟不随排队线性增长。

**改动点：**

1. `backend/src/identity/service.ts:42-48`
   - 把 `transaction()` 拆成两类：`readTransaction()` 不加 workspace 行锁；`writeTransaction()` 只在真正写 workspace state 时 `FOR UPDATE`。
   - 身份读取（resolve/session/accounts）使用 `readTransaction`，或直接普通查询 + 短事务更新 session。
2. `backend/src/identity/service.ts:97-105`（login）
   - 先查 account（短事务/普通查询），释放事务；
   - 在事务外调用 `provider.login` + `provider.verify`；
   - 再用短事务插入 session，必要时用唯一约束/CAS 处理并发。
3. `backend/src/identity/service.ts:114-141`（resolve）
   - 读取 session 不做 `FOR UPDATE`；provider `verify` 在事务外；
   - 需要刷新时，用短事务更新 `providerExpiresAt`/token，使用 `WHERE revision = ?` 或 `lastSeenAt` CAS，冲突则重读；
   - 不要为了“保证一致”把整个请求串行化。
4. `backend/src/app.ts:207-222` 的合并逻辑可保留，但不要把它当作锁问题的修复；`:418` 全局拦截器继续统一鉴权，但底层 resolve 必须无长事务。
5. 审计 `shared/repository.ts:30`、`data/repository.ts:136` 的锁模式：读路径统一 `FOR SHARE`/`FOR KEY SHARE`，避免与写路径 `FOR UPDATE` 冲突；写路径锁粒度按 state 行/版本，不做全 workspace。

**测试/验收：**

- 新增或扩展 `backend/tests/identity.test.ts`：
  - 模拟 provider `verify` 延迟 200ms，32 并发 resolve，p95 不超过单请求的 3 倍，且无事务持有超过 500ms；
  - login 在 provider 慢时，其他读请求不被阻塞；
  - provider refresh 与并发 resolve 的 CAS 冲突可重试成功。
- 新增 `backend/tests/identity-concurrency.test.ts`（真实库）：
  - 两个连接：A 写 workspace state，B 读身份；B 不应等待 A 的整个网络调用；
  - `pg_stat_activity` 中断言无 `FOR UPDATE` 长等待。
- 本地回归：16 并发 `data-api/services` 总耗时从 3,740ms 降到接近单请求 × 并发上限（目标 <1,000ms，或至少不严格线性）；无 57014/503。
- 生产回归：用只读账号跑 32 并发 `GET /data-api/services` 与 `GET /shared-api/state`，p95、5xx、PG 锁等待三项留证。

**风险/回滚：** 身份读取去掉锁后，可能出现 session 并发刷新；用 CAS + 重试兜底，不做“全局串行”。回滚按单文件/开关，不回滚数据库。

### 1.2 P1-01 语义数据服务 1000 行截断与 total 口径

**问题回顾**：`data/repository.ts:1202` 固定 `limit:1000`；`:1211-1215` 无过滤时用 `table.total` 当 total，有过滤时用截断后的 filtered 当 total；`:1080-1089` 第 11 页起 422，且不标 truncated。

**目标**：用户看到的 total、totalPages、loaded、truncated 彼此一致；超过扫描上限时明确告知，不谎报全量。

**改动点：**

1. `backend/src/data/repository.ts:1198-1216`
   - `semanticTable` 返回值增加 `loaded`/`truncated`（或由 repository 计算）；
   - 无过滤：`total = table.total`，`loaded = min(table.total, 1000)`，`truncated = table.total > 1000`；
   - `totalPages = Math.ceil(loaded / pageSize)`（或返回 `scannedPages`），不要用未加载的全量算页数；
   - 有过滤：先判断是否能下推到内核；不能下推时，`loaded` 只代表扫描窗口，`truncated = table.total > 1000`，`total` 不能直接用 `filtered.length` 冒充全量。
2. `backend/src/data/repository.ts:1080-1089`
   - 超出 loaded 时返回明确错误码 `SEMANTIC_SCAN_LIMIT`，文案“仅扫描前 1000 行，请缩小过滤范围”；
   - 保留 `SERVICE_PAGE_OUT_OF_RANGE` 用于真正页码越界，两者分开。
3. 前端 `frontend/packages/workbench/src/features/data/DataServiceCatalogPanel.tsx`
   - 调用结果展示 `truncated` 提示；分页器按 `totalPages`/`loaded` 显示，不显示“共 N 页”误导。
4. 契约 `frontend/packages/workbench/src/contracts/data.ts:262-265`
   - `DataServiceInvokeResult`/`pagination` 增加 `loaded?: number`、`truncated?: boolean`；同步宿主代理白名单与测试。

**测试/验收：**

- `backend/tests/data-services.test.ts`：
  - 构造 1,001 行语义对象（或 mock `semanticTable` 返回 total=1,001、rows=1,000），断言 total=1,001、loaded=1,000、truncated=true、totalPages 按 loaded；
  - 第 11 页 pageSize=100 返回 422 `SEMANTIC_SCAN_LIMIT`，不是 `SERVICE_PAGE_OUT_OF_RANGE`；
  - 过滤命中 5 行且 total>1000 时，truncated=true，不能把 5 当全量。
- 本地回归：现有 135 行服务分页仍正常；新增测试数据不污染固定库（用一次性库或测试夹具）。
- 生产回归：用只读账号查一个有语义来源的服务，核对 total、页数、truncated；若生产无 >1000 数据，记录“未触发”而不是 PASS。

**风险/回滚：** 契约新增字段向后兼容；前端旧版本忽略字段。回滚只回滚展示，不回滚 total 口径修复。

### 1.3 LB-02 published 查询走内部草稿模型

**问题回顾**：`ontology/repository.ts:252-258` `kernelModel()` 优先 `internalDraft()`；`ontology/bound-data.ts:63-65` 在草稿上找 `formalObjectReleases`。本地 partner published 4/4 422，snapshot-5 独有发布丢失；与 ACC-047 同源。

**目标**：published 查询按“已发布模型/版本快照”解析 release，不再依赖内部草稿；草稿查询仍可用草稿。

**改动点：**

1. `backend/src/ontology/repository.ts:252-258`
   - 区分调用意图：`published` 路径使用 `publishedModel`/`modelAtVersion`；只有显式 draft 查询才用 `internalDraft()`；
   - 不要把“当前草稿”作为 published 的默认模型。
2. `backend/src/ontology/bound-data.ts:63-65`
   - `formalObjectReleases` 接收明确的模型版本（source.modelVersion/version），在该版本快照上解析；
   - 找不到时返回明确 `BOUND_SOURCE_UNAVAILABLE`，并带上“可用版本列表”便于排查。
3. 数据服务 `data/repository.ts` 语义来源调用处确认传入 `modelVersion`，不要用 `internalDraft` 兜底。
4. 若历史数据只存在于 snapshot-5，提供一次性只读回填/兼容映射（不要把 snapshot-5 的 release 复制进草稿，避免双写）。

**测试/验收：**

- `backend/tests/bound-data.test.ts`：
  - published 1.0/1.1/v1.1 均 200；
  - 只有 snapshot-5 才有的 release 可读；
  - draft 查询仍走 auto-23；
  - 不存在版本返回 422 且错误体含可用版本。
- 本地回归：`partner`、`object-poc-material`、`object-excel-demo-device-1015` 三组 published/draft 矩阵全过。
- 生产回归：只读账号查 published 数据服务，确认不再 422；与 ACC-047 一并复签。

## 2 B2：阻断应用中心验收

### 2.1 P1-02 整模型 pin → 引用闭包 pin

**改动点：**

1. `backend/src/application/provider.ts:58-59`
   - 用 `fingerprint(model, refs)` 只摘要提案/应用实际引用的对象类型、属性、关系、权限策略；
   - 保存 `pins.refs`（结构化引用清单）与 `pins.definition`（闭包摘要）。
2. `backend/src/application/repository.ts:309,161`
   - 比较闭包摘要，不再比较整模型；
   - 迁移旧 pin：读取时若 `pins.refs` 缺失，按当前引用重算并标记 `legacy:true`，不直接判 stale。
3. 事件/日志：只有引用闭包变化才发 `APPLICATION_DEFINITION_STALE`；无关变更不通知。

**测试/验收：**

- `backend/tests/application.test.ts`：
  - 编辑无关对象类型 → 提案仍可读/确认；
  - 编辑引用属性 → 提案变 `REFRESH_REQUIRED`；
  - 发布无关模型 → 已发布应用不 409。
- 生产/本地 authoring 回归：创建提案 → 改无关模型 → 确认提案成功。

### 2.2 P1-03 提案列表逐条 gate → 列表标记

**改动点：**

1. `backend/src/application/repository.ts:195-196`
   - 列表不调用 `gate`；改为 `evaluateProposalState(record)` 返回 `{status:'READY'|'REFRESH_REQUIRED'|'FORBIDDEN', reasons:[]}`；
   - 严格 `gate` 只保留在 `read`、`confirm`、`execute`。
2. 前端提案列表展示 `REFRESH_REQUIRED` 与原因，允许用户刷新/重建，不整页报错。

**测试/验收：**

- 一条过期 + 两条正常 → list 200，三条都在，状态分别正确；
- 读取过期条 → 409/422 明确；确认/执行过期条 → 拒绝；
- 前端提案列表无整页错误态。

### 2.3 P1-05 瞬时 SQLSTATE 永久失败 → 可重试

**改动点：**

1. `backend/src/application/repository.ts:320-328`
   - 分类函数 `isRetryableSqlState(code)`：`08*`、`40001`、`40P01`、`57014` 为可重试；
   - 可重试：不写 `status='failed'`，不写 failed receipt，返回 `RETRYABLE_CONFLICT`（503/409 带 `retryable:true`）；
   - 确定性错误（23*、22* 等）保持 failed + receipt。
2. 幂等：同一 `idempotencyKey` 重试时，如果 receipt 是 retryable，不直接返回失败，允许重新执行。
3. 监控：记录 retryable 次数与最终成功率。

**测试/验收：**

- 故障注入：第一次 40001、第二次成功 → 同一 key 最终成功，只有一条成功 receipt；
- 死锁 40P01、57014 同样可重试；
- 约束冲突 23505 仍永久失败，不无限重试。

## 3 B3：生产加固与可用性

### 3.1 PUB-01 匿名回显管理员邮箱

**改动点：** `integrations/dsh-workbench/src/account-auth-host.mjs:36-38`

- 仅 `bootstrapAuthorized === true` 时返回 `bootstrapEmail`，否则 `null`；
- `bootstrapRequired`/`bootstrapAuthorized` 仍按实际返回；
- 补 `integrations/dsh-workbench/test/account-auth-host.test.mjs`：匿名 config 断言无邮箱；授权初始化场景才返回。

**验收：** 生产 `GET /auth/config` 不再出现 `admin@metaontoos.com`；`bootstrapAuthorized=true` 的测试环境仍可用。

### 3.2 LB-03 冷启动首登 60s 超时

**改动点：**

1. 登录/进入工作台时，如果 personal runtime 容器未就绪，返回可重试状态（202/`PERSONAL_RUNTIME_STARTING`）而不是阻塞 60s；
2. 前端轮询就绪状态，显示“正在启动个人工作台”，超时时间可配置；
3. 预热：发布/重启后异步拉起常用账号容器，或至少启动健康检查；
4. 记录容器创建耗时、首登耗时、503 次数。

**验收：** 冷启动首登在 10s 内返回“启动中”，轮询后进入；不出现 60s 表单超时与 16 个 503；warm 登录保持 <3s。

### 3.3 P2-HEALTH `/health` 假 ready

**改动点：** `backend/src/ontology/repository.ts:56,70-73`、`backend/src/app.ts:342`、`infra/tencent/verify.mjs:10`

- `/health` 区分 liveness/readiness；readiness 检查 Neo4j、PG、镜像/关键依赖；
- 依赖故障返回 503 + 具体 `checks`，不固定 `ready:true`；
- 部署脚本按 readiness 判定，不按进程存活。

**验收：** 停 Neo4j/模拟镜像故障，`/health` 返回 503 且 `checks.neo4j=false`；恢复后自动 200。

### 3.4 PUB-02 / PUB-07 / PUB-12

- PUB-02：域名接入前加 HSTS（`max-age=31536000; includeSubDomains`，先短 max-age 观察）；IP 直访可不生效，但配置要有。
- PUB-07：未认证 catch-all 只对已知路由返回 401；未知路径返回 404 JSON，保留“不泄露路由”的边界；同步监控。
- PUB-12：证书到期前确认 ACME 自动续期；域名证书 + OCSP stapling + HTTP/2 作为域名上线项。

### 3.5 P2-KNOWLEDGE 知识检索权限

**改动点：** `backend/src/knowledge/repository.ts:91-97,111-150,218-224`

- 检索前继承来源数据权限（RLS/字段掩码）；
- 每次检索复查来源是否停用；
- 补权限矩阵测试：无权限用户检索不到、停用来源不返回、字段掩码生效。

## 4 B4：其余 P2/P3 排期

| 项 | 改动方向 | 验收 |
| --- | --- | --- |
| P2-DSH-BODY | DSH 内部写主体从宿主令牌/配置取，不信任请求体；版本写加授权 | 伪造 body 主体无效；越权写 403 |
| P2-INVOCATION-AUDIT | 403 也写 invocation；replay 前检查撤销 | 未批准消费方 403 有审计；撤销后 replay 拒绝 |
| P2-OWNER | 数据服务 owner 认工作区角色，不只 `created_by` | 转交/角色变更后权限正确 |
| P2-ASSET-COMPLETE | 资产查询按实际扫描窗口返回 `complete` | 截断样本 complete=false |
| P2-RETIRED-RUN | 来源停用后历史 run 仍可读（只读归档） | 停用后历史 run 200 |
| P2-SHARED-LOCK | 共享读改 `FOR SHARE`/无锁，写用短事务 | 并发读不排队 |
| P2-PUBLISH-AGAIN | 已发布版本再发布返回冲突/幂等，不静默成功 | 重复发布 409/200 幂等，有审计 |
| P2-EMPTY-AGG | 空集 min/max/avg 返回 null | 空集断言 null |
| PUB-03/04/05/06/08/09/10/11 | nginx 版本、HSTS/头分层、CSP、robots/sitemap、缓存、`__Host-`、405 Allow、query 拒绝 | 按 public/report.md 逐项复测 |

## 4.1 登录后新增项（2026-11-28）

### 4.1.1 PROD-02 库存均值聚合溢出（B1）

**现象：** 生产 633 行库存 `avg(property-inventory-available-qty)` → 422 `QUERY_DECIMAL_OVERFLOW`；sum/min+max/count 200；MPS avg 200。

**改动点：**

1. `backend/src/ontology/object-query.ts:45-53`：`divideDecimal` 不再固定 `coefficient*10^100`；用十进制库（如 decimal.js）或整数分数求和/除法，按实际 scale 计算。
2. 保留 `sumDigits` 上限，但超限时返回“精度不足，建议降精度/分组”，不要直接 422 整个查询。
3. 聚合结果增加 `scale`/`precision` 元数据；前端显示精度说明。

**测试：** 633 行、1/3/6 位小数、空集、单行、最大 80,000；avg 与 sum 一致；`QUERY_DECIMAL_OVERFLOW` 只在真正无法表示时出现。

### 4.1.2 PROD-03 对象脏值 `BOUND_VALUE_INVALID`（B2）

**现象：** 生产 `object-material`/`object-mrp-result` draft 查询 422“来源包含无效数值”；整对象不可读。

**改动点：**

1. `backend/src/ontology/bound-data.ts`：解析失败时记录 `rowIndex/propertyId/rawValue/reason`；可选跳过无效行并返回 `partial:true`，或在错误体列出字段级问题。
2. 区分“整批不可读”（如 source 不存在）与“个别值无效”；后者不能 422 掉所有正常行。
3. 数据质量页展示无效值明细，支持修复/忽略。

**测试：** 构造 1 个无效数值 + 99 个正常值，断言正常行可读且错误明细准确；全无效时再整批失败。

### 4.1.3 PROD-04 知识库来源读取失败（B3）

**现象：** 生产 AI 中心→知识库稳定显示“数据中心来源读取失败。知识接入必须选择数据中心来源，请稍后重试。”；数据目录本身 200/74 份。

**改动点：**

1. 复核知识页读取数据源的前端调用/宿主代理路径（`knowledge-api` 只暴露 `/search`、`/similar`、`/combined`、`/documents`，来源列表应走 `data-api`）；确认 account-match 头是否传递。
2. 区分“无来源”“读取失败”“无权限”三种状态；读取失败时显示可重试与 traceId，不要笼统提示。
3. 补 UI 回归：数据目录有资产时知识库来源下拉必须非空；无资产时显示“先去数据中心接入”。

**测试：** 生产只读复测知识库来源下拉；本地用同一前端构建复现/回归。

### 4.1.4 PROD-05 执行策略初始化（B0）

**现象：** 生产共享配置执行策略“暂无记录”，应用中心 403 `APPLICATION_POLICY_UNAVAILABLE`。

**改动点：**

1. 生产恢复 active 模型后，创建最小执行策略（至少覆盖当前工作区/平台管理员动作）；记录策略版本与审计。
2. 应用中心空态区分“模型未激活”“执行策略未配置”“无权限”，分别给不同入口。
3. 初始化脚本/运维手册加入“执行策略必须存在”检查。

**测试：** 无策略时应用中心显示配置引导而非仅技术码；创建后 `proposals/list` 200。

## 5 回归与发布门槛

### 5.1 每批必须跑的本地门禁

```bash
npm run typecheck --prefix backend
npm test --prefix backend
npm run test:db --prefix backend
node --test integrations/dsh-workbench/test/*.test.mjs
npm run typecheck --prefix integrations/dsh-workbench
npm run build --prefix frontend
node scripts/quality-gate.mjs
```

> 真库用例使用一次性库或测试夹具，不在固定开发库上跑破坏性写测；固定实例回归用只读/可清理测试前缀。

### 5.2 生产回归（需要只读账号）

1. `GET /auth/config` 无管理员邮箱（PUB-01）。
2. **B0 恢复校验**：`registration-context` 200、首页不报“active 不可用”、本体中心可见对象、`data-api/services` 与 `apps/list` 恢复；执行策略存在（PROD-01/PROD-05）。
3. 32 并发 `GET /data-api/services`、`GET /shared-api/state`：p95、5xx、PG 锁等待；无 57014/503（P1-04）。
4. 语义来源服务分页：total/loaded/truncated 一致；>1000 行时明确提示（P1-01）。
5. 库存 avg 633 行 200 且与 sum/count 一致；空集聚合返回 null（PROD-02/P2-EMPTY-AGG）。
6. published 数据服务/业务对象查询 200；与 ACC-047 一并复签（LB-02）。
7. 应用中心：创建提案 → 改无关模型 → 确认成功；一条过期提案不阻断列表；模拟 40001 重试成功（P1-02/03/05）。
8. 知识库：来源下拉非空、可入库 1 条文档、检索 1 次（PROD-04）。
9. 冷启动：清空个人运行时后首登 10s 内进入“启动中”，轮询成功（LB-03）。
10. `/health` 依赖故障返回 503（P2-HEALTH）。

### 5.3 发布判定

- **B0 未完成**：不得把当前生产判为“业务可用”；B0 是五中心验收前置。
- **B1 全绿**：允许进入生产业务回归；否则不上“业务已验收”标签。
- **B2 全绿**：允许应用中心对外试用。
- **B3 的 PUB-01/PUB-02/PUB-12/知识库**：公网/域名上线前必须完成；PUB-01 可先热修。
- **B4**：可排期，不阻断本次业务验收，但需登记 ACC/风险台账。

## 6 建议排期（5 个工作日示例）

| 日 | 工作 |
| --- | --- |
| D0 | B0：生产 active 本体恢复/激活 + 执行策略初始化 + 只读矩阵复验 |
| D1 | P1-04 重构 + 单测/真库并发测试；P1-01 契约与 total 口径 |
| D2 | P1-01 前端/测试；PROD-02 avg 修复；LB-02 published 解析 + 回归 |
| D3 | P1-02 闭包 pin + 迁移；P1-03 列表标记；PROD-03 脏值 |
| D4 | P1-05 可重试；PUB-01 热修；PROD-04 知识库；LB-03 启动状态 |
| D5 | 全量门禁 + 生产只读回归 + 报告复签；B4 排期 |

## 7 责任与证据

- 每项修复的 PR 必须附：失败用例（先红）、修复后通过、生产/本地证据路径。
- 修复记录追加到 `verification/prod-crosscheck-20261127/` 对应 finding 的 `resolution` 字段；不要删除原始证据。
- 生产回归必须使用只读账号或用户明确授权的测试账号；不得用管理员密码做压力测试。
- 生产发布仍走 `metaontoos-ci` 受限通道；本计划不授权直接改生产数据库或重启生产容器。
