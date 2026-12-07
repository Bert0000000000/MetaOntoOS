# MetaOntoOS 生产交叉验收 · 代码级缺陷审计报告

- 审计对象：`0fbdaf69f455e48c19239d37bf51dcc15db4dbef`（与生产 revision 相同，工作树干净）
- 审计方式：只读代码与文档（`read`/`grep`/`git show`），未启动或重启实例，未写生产，未修改仓库已有文件
- 产物：本报告 + `findings.json`（24 条：P0 0 / P1 5 / P2 13 / P3 6）
- 严重度口径：P0＝已在生产造成数据损坏或越权；P1＝高概率造成线上业务逻辑错误或整体不可用；P2＝特定配置/边界下出错或审计缺口；P3＝一致性、可观测性与硬化项

## 结论摘要

**未发现可直接利用的 P0**（认证 guard、宿主令牌边界、工作区注入路径均无绕过点），但确认 5 条 P1，均可在生产配置下由正常操作触发：

1. **语义来源的数据服务固定只读 1000 行，且把窗口内匹配数当 total** —— 部分结果被当成完整结果返回（数据正确性）。
2. **应用中心把“整个模型 digest”当作对象级定义 pin** —— 任何无关的模型保存都会让在途提案和已发布应用变成 STALE（业务流中断）。
3. **提案列表逐条 gate** —— 一条历史提案的策略过期即让整页 `proposals/list` 409（审批入口不可用）。
4. **身份解析在全局 workspace 行锁（FOR UPDATE）内做 Supabase Auth 网络调用** —— 所有认证请求串行化，Auth 抖动放大成全站排队（可用性）。
5. **执行期 5 位 SQLSTATE（含 40001/40P01/57014）被当作“持久失败”写 receipt** —— 一次瞬时冲突或 15s statement_timeout 会让同一幂等键永久失败。

最可能造成线上逻辑错误的 5 条即以上 5 条（详见第一节）。

---

## 一、最可能造成线上逻辑错误的 5 条

| 序 | ID | 位置 | 现象 |
| --- | --- | --- | --- |
| 1 | DATA-SEMANTIC-TRUNC | `backend/src/data/repository.ts:1202,1211-1215` | 对象类型 >1000 行时，过滤后的 total/loaded 只覆盖前 1000 行，却按“完整”返回；无过滤时 totalPages 按全量算但第 11 页起 422 |
| 2 | APP-WHOLEMODEL-PIN | `backend/src/application/provider.ts:58-59` + `backend/src/application/repository.ts:309,161` | 定义 pin 用整模型 digest，任意对象/属性改动都使在途提案 `APPLICATION_DEFINITION_STALE`、应用 `APPLICATION_APP_STALE` |
| 3 | APP-LIST-GATE | `backend/src/application/repository.ts:195-196` | 窗口内任一提案的 policy pin 过期/提案人失权，整页列表 409，无法处理任何提案 |
| 4 | AUTH-WORKSPACE-FORUPDATE | `backend/src/identity/service.ts:45,100,136` + `backend/src/app.ts:418` | 每个认证请求在 workspace 行 `FOR UPDATE` 内做 1–3 次 Auth HTTP，并发被压到 1，Auth 慢即全站排队 |
| 5 | APP-SQLSTATE-DURABLE-FAIL | `backend/src/application/repository.ts:320-328` | 40001/40P01/57014 等可重试错误被写成 failed receipt，同 key 重试永远返回失败 |

---

## 二、P1 详情

### P1-01 DATA-SEMANTIC-TRUNC · 语义来源数据服务静默截断并谎报完整

**位置**：`backend/src/data/repository.ts:1202`、`:1211-1215`、`:1081-1089`

```ts
// 1202
table=await service.semanticTable(this.session,{modelId:source.id,version:source.modelVersion,typeId:source.typeId,limit:1000});
// 1211-1215
const filtered=filterServiceRows(rows.map(item=>item.values),filters);
const selected=selectVisibleServiceColumns(columns,definition.columns);
const page=selectServiceColumns(columns,filtered,selected,limit,offset);
return {...page,total:filters.length?filtered.length:table.total,loaded:filtered.length};
```

**触发**：数据服务来源为 `kind:'semantic'`，对象类型实例数 > 1000；带任意 filter 调用；或翻到 `offset+pageSize > 1000` 的页。

**影响**：
- 带过滤时 `total` 只统计被扫描的前 1000 行里的匹配数，`loaded` 同样只反映窗口内行数；响应不携带 `complete:false`/`truncated`，调用方与前端会按“完整结果”展示（违反 CLAUDE.md “不把部分结果显示成完整结果”）。
- 无过滤时 `total:table.total` 是真实全量，但实际可读行只有 1000；`totalPages` 按全量算出 50 页，读者翻到第 11 页收到 `422 SERVICE_PAGE_OUT_OF_RANGE`（"分页读取最多扫描 1000 行"），分页契约自相矛盾（对应 ACC-025：契约只有 limit、无 page/pageSize）。
- 过滤命中发生在第 1001 行之后的数据永远查不到，且没有任何提示。

**对应 ACC**：ACC-047（P2 PARTIAL，published 对象查询不可用/明细口径）、ACC-025（分页契约）、ACC-029（带过滤 total 低估）。

**修复方向**：语义来源不要走“kernel 取 1000 行 + 内存过滤”的快路径，改为把过滤/聚合/分页下推到 `queryObject`/`semanticTable`（后者已有分页与匹配计数）；短期至少在 source 上标记 `complete:false`、返回 `truncated:true` 并拒绝 `page>1`，或直接返回 422 说明“语义来源不支持超过 1000 行的过滤/分页”。

**回归测试**：造 1500 行对象类型，过滤条件命中第 1200 行 → 断言响应显式标注截断或 422；无过滤请求第 11 页 → 断言与 totalPages 一致。

### P1-02 APP-WHOLEMODEL-PIN · 整模型摘要作为应用定义 pin

**位置**：`backend/src/application/provider.ts:58-59`、`backend/src/application/repository.ts:309`、`:161`

```ts
// provider.ts:58-59
// Pin the whole published definition: any model change between proposal and execution must invalidate it.
return {binding:binding!,object:target,semantics,definition:fingerprint(model),provider:PROVIDER as string};
// repository.ts:309
if(fresh.definition!==p.pins.definition||fresh.provider!==p.pins.provider||fresh.sources!==p.pins.sources)reject('APPLICATION_DEFINITION_STALE');
// repository.ts:161
if(provider&&app&&app.publishedDefinition!==provider.definition)reject('APPLICATION_APP_STALE',409);
```

**触发**：提案创建/应用发布之后，任何人保存或发布本体模型（包括修改与目标对象完全无关的另一对象、属性、关系）。`model` 是当前工作模型整体，`fingerprint(model)` 因此对任何编辑都变化。

**影响**：
- 四眼流程中，确认后执行前如果同事保存了任意模型改动 → 执行 409 `APPLICATION_DEFINITION_STALE`，变更被拒，需重新走提案/确认。
- 已发布应用在任意模型改动后 `capability` 返回 409 `APPLICATION_APP_STALE`，直到重新发布；`appPublish` 还要求 `active.modelRef.version===app.modelVersion`，即每次模型发布都需要重发应用。
- 在活跃建模环境里，应用写动作几乎无法稳定完成；这是新功能（b423b61d）引入的产品级逻辑错误，不是偶发边界。

**对应 ACC**：无（应用授权编写为 2026-11-27 新增，ACC-047 未覆盖）。

**修复方向**：pin 的对象级摘要应为 `ownedObjectProjection(model, objectId)` 或正式 release digest（`objectReleaseDigest`/`release.version`），而不是整模型；`sources` 已单独 pin，`definition` 只需覆盖该对象的 action/flow/属性/来源映射。

**回归测试**：创建提案 → 修改另一个无关对象并发布 → 执行同一提案应成功；应用发布后修改无关对象 → `capability` 仍为 executable。

### P1-03 APP-LIST-GATE · 提案列表被单条陈旧提案拖垮

**位置**：`backend/src/application/repository.ts:195-196`

```ts
const records=rows<{record:ApplicationProposal}>(await a.tx.execute(sql`select record from metaontoos_application.proposals where workspace_id=${this.config.workspaceId} and id > ... limit ${request.limit+1}`));
for(const {record} of records)this.gate(a,record);
```

**触发**：管理员修改 application 策略（金额、模式、确认组、policyVersion）后，列表窗口里仍存在按旧 policy pin 创建的提案；或某提案的提案人被停用/撤销授权。

**影响**：`gate` 抛 `APPLICATION_POLICY_STALE`（409，`reject` 默认 409），整个 `POST /api/application/proposals/list` 失败 → 工作台待办/审批页无法加载任何提案（不是只隐藏那一条）。注释写着“fail closed as its exact read would”，但与列表语义不符：列表本应展示状态，`eligibility` 已有 `REFRESH_REQUIRED` 标记机制。

**对应 ACC**：无（新功能）。

**修复方向**：list 中不要 `gate`，只做读取与 `eligibility` 计算（陈旧项标记 `refreshRequired`）；严格 gate 留在 `read/confirm/execute`。

**回归测试**：3 条提案 → 改策略 → list 返回 200 且 3 条都在，陈旧项带 stale 标记；单条 read 仍 409。

### P1-04 AUTH-WORKSPACE-FORUPDATE · 每请求全局行锁 + 事务内 Auth 调用

**位置**：`backend/src/identity/service.ts:42-47`、`:100`、`:117`、`:136`；`backend/src/app.ts:418`；对照 `backend/src/shared/repository.ts:30`、`backend/src/data/repository.ts:136`

```ts
// identity/service.ts:44-45
await tx.execute(sql`select set_config('metaontoos.workspace_id',...),set_config('metaontoos.operator_id',...)`);
const [row]=await tx.select({state:workspaces.state}).from(workspaces).where(eq(workspaces.id,this.config.workspaceId)).for('update');
// :100
const tokens=await this.provider.login(address,input.password);this.match(account,tokens.user);this.match(account,await this.provider.verify(tokens.accessToken));
```

**触发**：所有已配置 `auth` 的部署；每个带会话的请求都会在 guard 里 `identity.resolve(cookie)`（`app.ts:418`），而 `resolve` 每次 `transaction()` 都先对 workspace 行 `FOR UPDATE`。

**影响**：
- `FOR UPDATE` 与 `shared` 的 `FOR NO KEY UPDATE`（`shared/repository.ts:30`）以及数据读取的 `FOR KEY SHARE`（`data/repository.ts:136`）都冲突；而 `identity.resolve` 在锁内还会调用 `provider.verify`（`:136`）或 `provider.refresh`（`:127`），即持锁跨网络往返。
- 结果是所有已登录请求在 workspace 行上串行，Auth 服务稍慢即形成排队；与生产运行手册 §9 的观测（GET /api/data/operations p50 833ms/p95 1075ms、语义对象 p99 4.5s）方向一致，但代码表明瓶颈不是“快照开销”而是“全局 FOR UPDATE + 事务内 Auth”。
- 会话撤销/过期检查本身正确，因此这是可用性/容量缺陷，不是越权。

**对应 ACC**：ACC-016（首屏秒级）、ACC-022（P2 运维项）。

**修复方向**：`resolve` 改成“普通读会话行 + `FOR UPDATE` 只锁该 session 行（或乐观 CAS 更新 envelope）”，不要把 workspace 行当互斥量；provider 校验结果按 accessToken 做短 TTL 缓存或移出事务，refresh 使用 `sessions` 行锁而非 workspace 锁。

**回归测试**：50 并发带 cookie 的 `GET /api/shared/snapshot`，断言无跨请求 workspace 行锁等待；pg_stat_activity 中 `wait_event_type='Lock'` 不随并发线性增长。

### P1-05 APP-SQLSTATE-DURABLE-FAIL · 可重试数据库错误被固化为“永久失败”

**位置**：`backend/src/application/repository.ts:320-328`、`:133-151`

```ts
const code=(e as any)?.cause?.code??(e as any)?.code;
if(!(e instanceof DomainError)&&!(typeof code==='string'&&/^[0-9A-Z]{5}$/.test(code)&&!/^08/.test(code)))throw e;
p.status='failed';p.revision=admittedRevision+1;p.result={executionId,finishedAt:new Date().toISOString(),errorCode:errorCode(e),changes:[]};
await this.write(a,p);await this.audit(a,p,'failed',p.result.errorCode);
await this.saveReceipt(a,request.idempotencyKey,fp,await this.view(a,p));
```

**触发**：执行事务中出现 40001（serialization_failure）、40P01（deadlock_detected）、57014（statement_timeout，事务在 `:36` 设置了 `statement_timeout=15000`）等 5 位 SQLSTATE，且不是 `08`（连接）类。

**影响**：业务写入已随 savepoint 回滚、并未发生，但 receipt 被写成 failed；客户端用同一 `idempotencyKey` 重试时先命中 receipt（`:120-128` 的 replay），直接拿到“失败”，永远无法成功。一次 15 秒慢查询或并发冲突就会让该业务动作永久失败，需人工换 key，与“可重试幂等”的设计承诺相反。

**对应 ACC**：无。

**修复方向**：只把确定性错误（23xxx 约束冲突、22xxx 数据异常、P0001 等业务拒绝）记为持久失败；40xxx/57014 不写 receipt（或写 `retryable:true` 且 replay 时不短路），返回 409/503 让客户端同 key 重试。

**回归测试**：在 execute 中注入 40001/57014 → 同 key 再次执行应真正重跑并成功；注入唯一约束冲突 → 同 key 重试返回同一失败。

---

## 三、P2 详情（13 条）

### P2-01 DSH-WRITE-TRUST-BODY · dsh 内部写的授权主体来自请求体 / 版本写无任何授权

- `backend/src/app.ts:249`：`@Post('version') saveVersion(@Body() input){return shared.persistDshVersion(input);}`——无 actor 参数。
- `backend/src/app.ts:250`：`shared.forActor({principalId:value.principalId,createdAt:new Date().toISOString()}).publishDshFlag(...)`——principal 来自 body，且伪造 `createdAt` 使会话年龄恒为 0。
- `backend/src/app.ts:418` 明确把 `DshConfigController` 排除在身份解析之外，因此该控制器永不解析 cookie/session。
- `backend/src/shared/repository.ts:69-77` `persistDshVersion` 只检查 `sharedReadOnly`，事务内 `assertActorSession` 在无 `principalId` 时直接返回，**没有任何 `assertSharedAccess`**；对照 `publishDshFlag`（`:108-124`）至少要求 shared manage。
- 触发：任何持宿主 token 的进程/容器/被泄露的 token 直接请求 3104；宿主侧虽有 `personal-runtime-gateway.mjs:237-240` 的 `current.owner.administration` 检查，但后端无法验证该断言。
- 影响：冒充任意管理员切换 agentTeams/subagents、覆写 dsh 版本记录（无审计、无 CAS、无版本号保护）。属“单点信任宿主”的纵深缺陷，不构成未认证远程可利用（宿主 token 仍是前置条件）。
- 修复：feature 改由已解析会话取 principal（或宿主加签名头并校验）；version 至少加 `assertSharedAccess('shared','manage')` + CAS + 审计；DshConfig 写路径纳入 Origin/身份校验。
- 回归：非管理员 principalId 的 feature 请求返回 403；无会话的 version 写返回 401/403。

### P2-02 HEALTH-FALSE-READY · 健康检查吞掉内核故障，发布验证据此判绿

- `backend/src/ontology/repository.ts:56`：`flushModelSync().catch(error=>console.error('MODEL_SYNC_FLUSH_FAILED',error)); ensureModelMirror().catch(...); flushModelSync().catch(...)`——Neo4j 同步/镜像失败只打日志。
- `backend/src/ontology/repository.ts:70-73`：`if(Number(snapshot.revision)!==revision){console.error('KERNEL_MIRROR_UNRECOVERABLE',...);return;}`——注释说“fail loudly”，实际只是返回。
- `backend/src/app.ts:342-344`：HealthController 在身份存在时仅 `identity.publicConfig()` + `repo.ready()`，返回固定 `ready:true` 与 `scope:'local-development-workspace'`；不检查 Neo4j/MinIO/embedding。
- `infra/tencent/verify.mjs:10-11`：发布验证以 `fetch('/health')` 的 `ready===true` 判定业务 API 就绪。
- 影响：Neo4j 不可用或镜像 revision 漂移时，健康检查/发布验证仍全绿；模型读取可能落到 PG 快照（第二权威），违反“模型只经语义内核”。
- 修复：`ready()` 增加 kernel 连通性与 revision 一致性探测、对象存储与（配置时）embedding 检查，失败返回 503；`ensureModelMirror` 不可恢复时抛错并让健康检查反映；verify 增加迁移版本与依赖明细。
- 回归：停 Neo4j → `/health` 非 200 或 `ready:false`。

### P2-03 DEVLOGIN-NO-ENV-GUARD · dev 登录只看配置存在，无环境门禁

- `backend/src/identity/service.ts:110-113`：`devSession()` 仅以 `this.config.auth.devLogin` 是否存在决定启用，无 `NODE_ENV`/模式判断；`app.ts:236-238` 只要求宿主 token 与 `no-store`。
- 触发：生产 `backend-config.json` 误带 `auth.devLogin`（从本地配置复制）。
- 影响：持宿主 token 即可无密码获得该账号会话，且配合 `identity.resolve` 正常通过所有授权。
- 修复：account 模式/生产构建下强制忽略 `devLogin`；或要求显式 `auth.devLogin.enabled` + `NODE_ENV!=='production'`；`verify.mjs` 断言该字段不存在。
- 回归：account 模式且配置含 devLogin → `/api/auth/dev-session` 返回 404。

### P2-04 SERVICE-DENIED-NO-AUDIT · 未批准消费方的 403 不写调用记录，且 replay 早于撤销/退役检查

- `backend/src/data/repository.ts:1056-1057`：先查同 `(service,consumer,requestId)` 的 invocation 并直接 `replay`，**早于** `:1058` retired(410)、`:1059` not published(409)、`:1060-1061` consumer active(403)。
- `:1060-1061` 的 `CONSUMER_NOT_APPROVED` 在 `try`（`:1075`）之外抛出，因此 catch 中的 denied 记录不会执行——安全事件无审计（ACC-024 的代码根因）。
- 影响：撤销/退役后用旧 requestId 仍拿到缓存的 succeeded 结果（数据已看过，属审计/配额完整性问题）；未批准调用完全不可见。
- 修复：先做状态与消费方校验（或把校验移入 try），再决定 replay；denied 也写 invocation（可在 read committed 的独立事务）；replay 响应标注服务当前状态。
- 回归：撤销后调用 → 403 且 invocation 表出现 denied 行；同 requestId replay 返回 409/410。

### P2-05 SERVICE-OWNER-CREATEDBY · 数据服务“所有者”只认 created_by

- `backend/src/data/repository.ts:1128-1130` `assertDataServiceOwner` 用 `row.created_by!==this.principal`，被 `updateDataService`/`publishDataService`/`retireDataService`/`approve...` 使用。
- 影响：被授予 data manage 的管理员无法发布/退役他人创建的服务；创建者账号停用后服务永久停在当前状态，只能改库；与 `evaluateAccess` 授权模型不一致。
- 修复：owner 判定改为 `evaluateAccess(data, write/manage, scope=all)` 或引入显式“服务管理员”角色。
- 回归：另一名 data manage 成员可以发布/退役该服务。

### P2-06 DATA-COMPLETE-TRUE · 资产查询恒返回 complete:true

- `backend/src/data/repository.ts:297`：`return {...,complete:true,...}`（query 结果）；而 `backend/src/ontology/bound-data.ts:115` 对同一语义使用 `complete:table.scope==='original'`，说明系统里存在“样本/截断”概念。
- 触发：`scope='saved-sample'` 的资产、document 分块被截断或超出扫描上限的查询。
- 影响：UI 与消费者把样本/截断当完整结果（CLAUDE.md 硬约束）。
- 修复：query/rows 返回真实 `complete` 与 `scope`，前端显式标注“样本/截断”。
- 回归：saved-sample 资产查询 → `complete:false` 且 scope 正确。

### P2-07 RUN-ROWS-DISABLED · 来源停用后历史运行数据不可读

- `backend/src/data/repository.ts:199-241`：`rows()` 先校验 asset 状态（停用 409），再要求 `run.status==='succeeded' && run.complete`，否则 409 `DATA_RUN_UNAVAILABLE`；历史 run 的 rows 读取走同一路径。
- 影响：停用/退役来源后，历史运行证据链无法回看（与 ACC-041 一致），审计与追溯能力缺失。
- 修复：历史 run 读取与“当前可服务状态”解耦——按 run id 读取已落库证据，仅禁止新查询。
- 回归：停用 asset 后按 run id 读历史 rows 仍 200。

### P2-08 KNOWLEDGE-CROSS-CENTER · 知识检索不继承来源数据权限，也不复查来源生命周期

- `backend/src/knowledge/repository.ts:91-97` 只对 `knowledge` 资源做 `evaluateAccess`；`:111-150` 仅在 ingest 时校验来源存在/未停用；`:218-224` 的 similar SQL 与 `:297-300` 的 search 只按 `workspace_id` 过滤。
- 影响：数据资产 A 的字段被掩码、或 A 已停用/退役，但其知识文档仍可被只有 knowledge read 的用户全文检索（跨中心掩码缺失）；`hidden.has('text')` 只掩盖 knowledge 资源自己的掩码字段。
- 修复：文档记录来源 `asset/dataset id + digest`，检索时联查来源状态并按来源 hiddenFields 二次过滤；停用来源的文档排除或标 stale。
- 回归：停用来源后检索不到其文档；来源掩码列文本不出现在检索结果。

### P2-09 SHARED-NOKEYUPDATE-SERIAL · 共享配置读也拿 NO KEY UPDATE

- `backend/src/shared/repository.ts:30`：`for('no key update')`，而 `load()`（`:39`）被所有授权读取调用。
- 影响：`NO KEY UPDATE` 彼此互斥，所有共享授权读（每次 data/application 事务前的状态读取）串行化；叠加 P1-04 的 `FOR UPDATE` 后，锁等待成为常态而不是边界。
- 修复：读路径改为普通 `select` 或 `FOR KEY SHARE`；写路径才用 `NO KEY UPDATE`/`FOR UPDATE`。
- 回归：并发 20 个 `shared.load()` 无锁等待。

### P2-10 RLS-OWN-NEVER · `own` 记录范围授权永不生效，数据路径又只允许 `all`

- `backend/src/shared/domain.ts:90-97`：scope `own` 需要 `r.ownerId===ownerId`，而所有调用方都不传 ownerId；`data/domain.ts:104` 要求 `decision.scope==='all'` 才放行，否则 403。
- 影响：配置 `recordScope:'own'` 的授权对数据/本体路径等于“无权限”（全拒），管理员为“能用”通常改成 all → 行级隔离名义存在、实际从未执行；与“RLS 在读取路径生效”的宣称不符。
- 修复：要么在 SQL 层实现 owner 过滤（把 ownerId 传进来），要么在配置校验阶段拒绝 `own` 用于 data/ontology，明确只支持 all。
- 回归：own 授权用户只能看到 ownerId 匹配的行（或配置保存时 422）。

### P2-11 PUBLISH-ALREADY-NOOP · 已发布版本再次发布会静默成功而不校验内容

- `backend/src/ontology-kernel/platform-service.ts:67-74`：读到已 published 的 (modelId,version) 时直接 `return {published:true,already:true}`，不比较镜像内容与 `expectedRevision` 之外的状态。
- 触发：R2 回滚把 active 指回旧版本后，用户再次点“发布”；或镜像与内核内容漂移。
- 影响：UI 显示发布成功但 active 模型未变化，用户误以为已切换；漂移无法被发现。
- 修复：already 分支校验内容 digest 与当前 active head，并在响应里返回 activeVersion 供前端核对。
- 回归：activateModel 到旧版本后再 publish 应返回 activeVersion 与状态差异。

### P2-12 BOUND-PUBLISHED-422 · 发布态对象查询 422 的代码根因（ACC-047/ACC-026）

- `backend/src/ontology/bound-data.ts:84,90`：release 存在但 `snapshot.sources` 缺失时直接抛 `BOUND_SOURCE_UNAVAILABLE`（‘历史来源缺少冻结定义，不能借用当前来源’）。
- `:162`：`if(plans.some(p=>!p.public.complete||p.public.status!=='available'))fail('来源不完整，无法确认完整行集。','DATA_INCOMPLETE')`——任何来源降级即 422，而不是返回 partial/带标记。
- 影响：published 绑定（尤其旧 release 快照、5f823c7b 之前的发布）稳定 422；而 draft 可读，形成“发布态反而不如草稿”的产品悖论（与 ACC-047/ACC-026 观测一致）。
- 修复：旧 release 缺冻结来源时，回退到“按 bindingId + pin 的不可变来源”并在响应里标注 `complete:false/sourceBackfillRequired`，不要一律 422；或提供一次性迁移回填 `boundFilePins.snapshot.sources`。
- 回归：用 5f823c7b 之前的 release 复现 → 不再 422，返回带 complete 标记的结果；新 release 仍要求完整。

### P2-13 OBJQUERY-EMPTY-AGG · 空结果集 min/max/avg 返回 0

- `backend/src/ontology/object-query.ts:129-131`：`min → formatDecimal(state.min??decimal('0'))`、`max → ...decimal('0')`、`avg → state.count?divide(...):decimal('0')`。
- 触发：筛选条件零匹配行且请求包含 min/max/avg 聚合。
- 影响：聚合结果为 "0"（complete:true），与“无数据”无法区分；报表/指标会显示 0 而不是空，属确定性逻辑错误。
- 修复：空集返回 `null`（或省略该聚合键），仅 sum 的 0 语义可保留。
- 回归：零匹配 + min/max/avg → 结果为 null。

---

## 四、P3 详情（6 条）

### P3-01 COOKIE-ATTRS · 会话 cookie 未使用 `__Host-` 前缀，Secure 取决于 webOrigin

`backend/src/identity/service.ts:104` 拼接 `metaontoos_session=...; HttpOnly; SameSite=Strict; Path=/; Max-Age=...`，只有 `webOrigin` 以 `https:` 开头才追加 `Secure`。生产配置错误（webOrigin 写成 http）时 cookie 明文传输，且 `Path=/` 允许同域其他路径覆盖（缺 `__Host-`）。建议生产固定 `__Host-` + `Secure`，启动时校验 webOrigin 协议。

### P3-02 VERIFY-HEALTH-GAP · 发布验证对 /health 的依赖过强且信息不足

`infra/tencent/verify.mjs:10-11` 仅以 `/health` 的 `ready===true` 判定；`app.ts:342-344` 返回固定 `ready:true` 与 `scope:'local-development-workspace'`。迁移版本、内核、对象存储、embedding 均未纳入；建议 verify 增查 `metaontoos_deployment.migrations` 最新 name 与 manifest 一致，并输出各依赖明细。

### P3-03 SERVICE-EDIT-UNPUBLISH · 编辑已发布数据服务会无提示退回 draft

`backend/src/data/repository.ts:935-955`：编辑 published 服务后 `status='draft'`, `published_at=null`，消费方立刻 409 `SERVICE_NOT_PUBLISHED`；`data_service_versions` 只增不改但旧版本不可回滚发布。建议“发布态编辑”创建新 revision 并保留旧 published 版本直到显式重新发布，或二次确认。

### P3-04 ONTOLOGY-LINEAGE-DELETED · 删除 release 后对象历史/血统不可读

`backend/src/ontology/repository.ts:454-481`：lineage 对已删除 release 返回 404 `RELEASE_NOT_FOUND`；`backend/src/ontology-kernel/object-release.ts:100-113` 只在 `sections.releases` 追加日志，不保留可读的不可变快照。与 ACC-041（对象历史 revision 不可读）一致，建议 release 快照独立存储（对象级 immutable snapshot）供历史读取。

### P3-05 OBJQUERY-TOTALROWS · `totalRows` 是扫描行数而非匹配行数

`backend/src/ontology/object-query.ts:133`：`totalRows:evidence.totalRows`（全量扫描行），同时返回 `matchingCount`。前端若按 `totalRows` 算分页会得到“总行数”幻觉；ACC-029 的总数口径问题与此同源，建议契约改名 `scannedRows` 或分页只用 `matchingCount`。

### P3-06 LOGIN-ENUM · 登录失败信息可能区分账户存在性

`backend/src/app.ts:110-124` 对 DomainError 直出 message；`backend/src/identity/service.ts:96-100` 将 provider（Supabase Auth）的 DomainError 原样上抛。若 provider 返回 “Invalid login credentials” 之外的区分性文案，可被用于账户枚举；建议统一 401 文案并在服务端记录细节。

---

## 五、按 8 个域覆盖情况

| 域 | 覆盖方式 | 结论 |
| --- | --- | --- |
| 认证/会话 | 通读 `identity/service.ts`、`app.ts` guard/IdentityController、cookie/限流/CSRF | 无绕过；P1-04 锁、P2-03 devLogin、P3-01/P3-06 |
| 工作区/租户隔离 | `set_config` 来源、`app.ts:405` 禁身份头、`verify.mjs:29-44` RLS 回读 | 无请求体控制 workspaceId；未见跨租户入口（正向） |
| 本体中心 | `ontology/repository.ts` 查询/快照/血统、`ontology-kernel/platform-service.ts`、`object-release.ts` | P2-11、P2-12、P3-04、P3-05、P2-02 |
| 数据中心 | `data/repository.ts` catalog/rows/query/数据服务/连接器运行、`bound-data.ts` | P1-01、P2-04~07、P2-12 |
| 应用中心 | `application/repository.ts` 全量、`provider.ts`、`authority.ts` | P1-02、P1-03、P1-05 |
| AI 中心 | `knowledge/repository.ts`、`ai/model-call-service.ts` | P2-08；无 mock 回退（正向） |
| 共享配置 | `shared/domain.ts` evaluateAccess、`shared/repository.ts` command/lock/secret | P2-01、P2-09、P2-10；凭据无浏览器路由（正向） |
| 运维/迁移 | `infra/tencent/migrate.mjs`、`verify.mjs`、迁移 manifest 与目录、`ready()` | P2-02、P3-02；manifest 49=49、sha256 记账、启动不自动迁移（正向） |

## 六、已核实无缺陷 / 已缓解（正面结论）

1. **工作区隔离**：所有 `set_config('metaontoos.workspace_id')` 均取 `config.workspaceId`，无请求头/请求体来源；`app.ts:405` 对数据类控制器显式拒绝 `x-workspace/tenant/...` 头（422）；`verify.mjs:40-41` 的跨 workspace 读校验在生产发布流程内执行。
2. **宿主令牌边界**：`app.ts:398-399` 用 `timingSafeEqual(sha256(...))` 校验 Bearer；语义控制器另加 Origin 与禁身份头（`:400-404`）；`/health` 是唯一匿名 GET（`:397`，用于发布探针）。
3. **会话撤销**：数据与应用事务内 `assertPersistedCurrentSession`（`data/repository.ts:139`、`application/repository.ts:40`）会检查 session 行未撤销；identity resolve 对过期会话置 `revokedAt` 并返回 401。
4. **迁移安全**：`backend/migrations/manifest.json` 49 条与目录 49 个文件双向一致、无重复；`infra/tencent/migrate.mjs:9-31` 使用 advisory lock、单事务、sha256（CRLF 归一）、已应用校验和保护、检出 DB 中多出的迁移即失败；生产启动不自动迁移。
5. **AI 无 mock 回退**：`backend/src` 无 mock provider；`ai/model-call-service.ts:40-64` 仅在 provider 显式 429/503 时重试/切换备份，超时与连接歧义不重放，失败落库 failed/unknown。
6. **凭据不落响应**：`shared/repository.ts:130-135` 的 `readCredential` 注释明确“Never register a browser route returning this value”，`app.ts` 无对应路由；`ApiErrors` 只记录 method/path/cause，不回显 body。
7. **应用写入保护**：执行前 fresh scan、`assertWrite`（gate+decision+confirmation digest/expiry）、`compareAndSet(expectedRevision)`、4 眼确认（`application/repository.ts:291-335`）；撤销/过期有明确错误码。
8. **数据服务配额与上限**：按小时配额（`:1065-1073`）、1MiB 响应上限（`:1091`）、page 越界 422、消费方必须 active（`:1060`）。

## 七、与 ACC 的交叉核对

| ACC | 本轮结论 |
| --- | --- |
| ACC-003（多类型/关系物化未闭环） | 代码路径未新增证据；`object-release.ts` 的单对象 release 投影已按 objectId 隔离，但多类型物化仍走 bound-data 单 reader，维持 PARTIAL |
| ACC-024（未批准消费方 403 不写 invocation） | **代码根因确认**：`data/repository.ts:1060-1061` 在 try 外抛出（见 P2-04） |
| ACC-025（调用契约只有 limit） | 与 P1-01/P2-12 的 1000 行与分页契约矛盾同源 |
| ACC-026（bound-object published 旧快照不可用） | **代码根因确认**：`bound-data.ts:84,90`（见 P2-12） |
| ACC-029（带过滤 total 低估） | 与 P1-01（semantic 窗口计数）和 P3-05（totalRows 口径）同源 |
| ACC-030（计算运行证据缺 sourceRevision/sourceDigest） | 本轮未复核 compute 运行证据写入；`data/repository.ts:1062` 的 source digest 在 invoke 时才拼装，维持 PARTIAL |
| ACC-038（首次保存 500 PERSISTENCE_FAILED） | 未复现；`ApiErrors` 对非 DomainError 5xx 统一 `PERSISTENCE_FAILED`，与观测一致 |
| ACC-041（历史 revision 不可读 / 停用 source 历史 run 409） | **代码根因确认**：`data/repository.ts:199-241`（P2-07）、`ontology/repository.ts:454-481`（P3-04） |
| ACC-047（object_query published 422） | **代码根因确认**：`bound-data.ts:162` 的 `DATA_INCOMPLETE`（P2-12）；ACC-047 的“经 object_instances 可读”与 published 绑定 422 并存，属同一根因的两条路径 |
| ACC-013（ws/Reminders 插件流 403） | 可疑线索：`app.ts:417` 对无 Origin 的非 GET 一律 403；若宿主转发未携带 Origin 会命中。需运行验证（未在本地启动实例） |

## 八、未验证 / 边界

- 生产私有配置是否含 `auth.devLogin`（不可读取；由 P2-03 给出运行断言建议）。
- Neo4j 实际版本、Community 冷备份、R2 `activateModel` 与 R3 `restoreSnapshotFromKernel` 的运行时行为（未执行写操作）。
- 宿主 broker 转发时是否保留 `Origin`（影响 ACC-013 线索与 dsh 写路径）。
- 1000 行语义窗口的实际线上影响面取决于对象类型实例数；需用生产只读查询确认哪些 `typeId` 超过 1000。
- 本轮未启动任何服务、未调用生产 API，所有结论均来自静态代码路径与已有验收证据。

## 附录：findings.json

字段：`id / severity / area / title / evidence / trigger / impact / related_acc / confidence / recommendation / regression_test`。
`confidence` 取值：`high`（代码路径可直接证明）、`medium`（需运行/配置验证）、`low`（推断）。
