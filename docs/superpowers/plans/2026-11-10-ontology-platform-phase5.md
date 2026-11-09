# 本体平台 Phase 5：工作区当前模型与后续收敛五切片（2026-11-10）

**Goal:** 把“平台当前模型”从隐含约定变成可验证契约，并依次收敛内部模型写入、跨存储修订 CAS、旧读归档和权威矩阵，使数据中心/应用中心/本体中心对“当前模型”只有一个可解释来源。

**Architecture:** 内核（Neo4j）仍是模型与对象/关系的唯一权威；目录契约显式区分 `activeInModel`（按 `modelId` 的 active 指针）与 `workspaceActive`（绑定工作区的当前模型）。后续切片在同一权威下补齐内部写通道、内核修订 CAS、旧读归档与不变量测试，不引入第二份可独立修改的当前模型。

**当前范围（2026-11-09/10）：Slice 1 已完成；Slice 2A 已完成（基础写入器）；Slice 2B 识别采纳已接入服务端开关（默认 legacy）；Slice 2C 已在真实隔离 Neo4j + 一次性 PostgreSQL 上完成 E2E（5/5）；Slice 3A 已用 PostgreSQL session advisory lock 串行化 workspace/model 级采纳临界区，修复“从 active-published 同时新建 draft”的双赢家问题，隔离 E2E 6/6；Slice 3B 数据登记已接入服务端开关（默认 legacy），登记上下文显式区分 PG workspace revision 与内核 model revision/digest，隔离 E2E 3/3；Slice 4 旧读归档已完成（独立只读归档端点、普通 `/model` 读退役、host 白名单与消费方清零）；Slice 5 权威矩阵与跨界面不变量测试已完成（本地门禁通过，生产未启用）。** 本计划不宣称任何生产开关已切换或生产发布已完成。

**依据：**
1. `docs/superpowers/specs/2026-10-21-ontology-first-database-design.md` §3–§5
2. `docs/adr/0017-neo4j-ontology-authority.md`
3. `docs/adr/0018-workspace-active-model-contract.md`（本轮新增）
4. `docs/verification/2026-11-09-ontology-persistence-chain.md`
5. `docs/superpowers/plans/2026-11-05-ontology-consolidation-phase1-4.md` §2.1/§2.4/§2.5

## 状态总览

| 切片 | 目标 | 状态 |
| --- | --- | --- |
| Slice 1 | `workspaceActive` 契约（内核目录 + semantic catalog + 宿主 + 前端消费方） | ✅ Slice 1a/1b 已实现（本地验证） |
| Slice 2 | 内部模型变更 kernel-first 写入 | 🟡 2A 内部写入器 + ADR 0019；2B 识别采纳已接入服务端开关（默认 legacy）；2C 真实隔离 Neo4j + 一次性 PG E2E 5/5；active-published 并发新建 draft 边界待 Slice 3；登记待接入 |
| Slice 3 | 内核修订与登记/采纳 CAS 统一 | 🟡 3A 采纳并发串行化（E2E 6/6）与 3B 登记 kernel-first + revision/CAS 已完成（单测 16/16、隔离 E2E 3/3）；生产未启用 |
| Slice 4 | 旧读归档（archive-only）与消费方清零 | ✅ 独立只读归档端点、`/model` 410、host 白名单收敛、数据中心 props 清零（本地门禁通过） |
| Slice 5 | 权威矩阵与跨界面不变量测试 | ✅ 权威矩阵 + 目录/catalog/宿主/前端一致性不变量测试（本地门禁通过；生产未启用） |

---

## Slice 1：workspaceActive 契约（Slice 1a/1b，本轮）

### 目标

- 后端内核目录 item 显式返回 `activeInModel` 与 `workspaceActive`。
- semantic catalog 的 `models[]` 返回同一组可选字段，覆盖数据中心业务对象、平台记录与数据服务页面。
- 宿主/工作台/数据中心/识别/图表在字段存在时只认 `workspaceActive === true`。
- 字段缺失（旧后端）保持既有回退，不破坏现有调用方。
- 无 active 时明确失败/不自动打开，不猜测其他 active 模型。

### 非目标

- 不改变内核 active 指针语义、`activateModel` 行为或命令回执。
- 不新增后端路由、数据库迁移或生产写操作。
- 不解决 PG revision 与内核 revision 口径（Slice 3）。
- 不把 `workspaceActive` 变成可写字段。

### 实现边界（已落地）

1. **后端契约**：`backend/src/ontology-kernel/contracts.ts` 增加 `ModelDirectoryItem`；`platform-service.models()` 计算
   `activeInModel = published && active pointer matches`，
   `workspaceActive = activeInModel && modelId === config.workspaceId`；
   `active` 保持原义（等价 `activeInModel`）。
2. **宿主**：`integrations/dsh-workbench/src/semantic-api-host.mjs`
   - `activeModelEntry` 可选严格 boolean；`workspaceActive === true` 必须 `active === true`；
   - `readActiveModel` 字段存在时只接受 `workspaceActive === true`，字段缺失回退 `modelId === workspaceId && active && published`。
   - `metaontoos-chart-host.mjs` 采用同一选择规则。
3. **前端契约**：`frontend/packages/workbench/src/contracts/ontology-kernel.ts`
   - `workspaceActive?: boolean`（兼容旧后端）；
   - `model-contract-validation.ts` 严格校验类型、`workspaceActive ⇒ active`、单页最多一个 marker。
4. **前端消费方**：
   - `OntologyModelWorkspace.tsx` 首屏优先当前页 `workspaceActive`；没有则 `activeModel()`；旧响应才 `find(active)`；marker 在后续页时当前页无结果则回退 `activeModel()`，无该适配器时做有界分页。
   - `ModelVersionDirectory.tsx` 优先 `item.workspaceActive` 显示“当前生效”，旧响应回退 `workspaceModel` / `item.active`。
   - `services/ontology-kernel-active.ts`、`RecognitionToolPanel.tsx` 同步“marker 优先、旧响应回退”。
5. **文档**：ADR 0018 定义字段语义、无 active 行为、兼容与部署边界。
6. **Slice 1b：semantic catalog 与其数据中台消费方**（2026-11-09 补齐）
   - 后端 `PlatformKernelService.catalog()` 每个 model 增加 `activeInModel` / `workspaceActive`；`active` 保持按 `modelId` 的原义，响应为加性扩展。
   - 宿主 `semantic-api-host.mjs` 的 `/catalog` 仍透传可选字段，但对已声明的 marker 做严格校验：boolean、`activeInModel === active`、`workspaceActive === true` 必须 `active === true`、单目录最多一个 true；不合规返回 502，旧目录（无字段）不受影响。
   - 前端 `contracts/semantic-data.ts`、`http-semantic-data-service.ts` 校验可选字段与不变量；新增 `services/semantic-model-selection.ts` 统一“marker 优先、旧 `active` 回退、声明后无 marker 不猜测”。
   - `SemanticDataExplorer` 默认模型与下拉标签、`PlatformRecordsPanel` 活动模型、`DataServiceWorkspace` 状态标记全部改用该选择规则；声明了 marker 但没有 true 时显示“尚无已发布生效模型”，不自动读取其他 active 模型。
   - 契约文档 `docs/api/2026-10-30-semantic-service-contract.md` 增补 semantic catalog 字段表与兼容规则。

### 验收（本轮）

- 后端 `npm run typecheck --prefix backend` 0 error。
- 后端聚焦测试：内核目录与 semantic catalog 都区分 `activeInModel` / `workspaceActive`；其他 active 排前不影响工作区选择；既有 `active` 断言仍通过。
- 宿主测试：
  - 其他 active 模型排前面仍选工作区模型；
  - `workspaceActive:false` 不误选（404/明确失败）；
  - 非 boolean / 与 `active` 不一致被拒绝；
  - semantic `/catalog` 透传可选字段，声明后不合规返回 502；
  - 旧目录（无字段）仍走原回退。
- 前端测试：
  - 目录首项是其他 active、工作区模型排后且 `workspaceActive:true` 时首屏打开工作区模型；
  - marker 在后续页时通过 `activeModel()` 打开；
  - 版本目录只有工作区模型显示“当前生效”；
  - 数据中心的业务对象默认模型、平台记录目标、数据服务状态只认 marker；
  - 声明 marker 但全部 `false` 时不读取/不显示其他 active 模型；
  - 识别采纳目标只认 marker；
  - HTTP 契约接受可选 marker、拒绝非法组合，旧目录仍可读；
  - 旧的工作台测试保持通过。
- `node --test frontend/packages/workbench/tests/*.test.mjs`、workbench typecheck、`npm run build --prefix frontend` 通过。
- 固定实例/生产库零写入；无 `dev:restart`/`migrate:*`。

### 迁移边界

- 加性读字段；无数据库迁移。
- 新前端兼容旧后端；旧前端（严格字段集合）不兼容新后端，后端与工作台需同批发布；宿主代理两种形态都兼容。
- `workspaceActive` 可能不在目录第一页；消费方不得用“当前页没有 marker”改选其他 active。

### 风险与遗留

- 宿主/前端多个选择点若漏改，仍可能取错模型；本轮用测试覆盖已知消费方，Slice 5 再加跨界面不变量。
- 目录页大小 ≤50 且最多 10 页是有界保护，不保证超过 500 个版本时 marker 仍在回退范围内；超出时应由 `activeModel()` 解析（宿主已有适配器）。
- ~~未纳入本轮：`GET /api/data/semantic/catalog` 的 `models[].active` 仍是按 `modelId` 的事实，`DataServiceWorkspace`、`PlatformRecordsPanel`、`SemanticDataExplorer` 等消费方仍可能把它当成工作区当前模型。~~ **Slice 1b 已闭合**：catalog 增加 `activeInModel` / `workspaceActive`，三个页面统一 marker 优先、声明后不猜测；仍待 Slice 5 做跨界面不变量。
- semantic catalog 无分页：`workspaceActive` 由后端按工作区计算，消费方不需要跨页查找；但目录很大时仍是单次响应（受 2 MiB 响应上限保护）。

---

## Slice 2：内部模型变更 kernel-first 写入

### 目标

数据中心识别采纳、数据登记等**内部模型变更**不再先写 PG 快照再异步镜像，而是以内核为第一写入权威：PG 只保存业务意图、幂等键与可核对回执；内核 `saveModel(draft)` 成功后 PG 再标记 applied。失败不产生“PG 已变、内核未变”的可见状态。

### 当前问题清单（Slice 2 输入）

1. **双写顺序**：`backend/src/ontology/repository.ts` 的 `writeModel` 先提交 PG `workspaces.snapshot` + `model_sync_intents`，再由 `flushModelSync` 调内核；PG 事务成功后内核失败时，旧读/登记可能先看到 PG 新模型。
2. **绕过内核命令账本**：`flushModelSync` 直接 `store.transaction(...tx.saveModel)`，没有 `operationId`/operation marker，也没有内核 `expectedRevision` CAS；与用户 `saveModel/publishModel/activateModel` 并发时可能互相覆盖。
3. **draft 选择/追加竞态**：`internalDraft()` 只选一个 `auto-*` draft，新增时做版本碰撞检查，但追加时没有“当前 draft revision”前置条件；并发 flush 只有进程内 `modelSyncFlushes` 串行化，多实例仍可竞争。
4. **重定向 digest**：`retargetInternalDefinition` 修改 `version` 后 digest 需要重算；若内核提交成功、PG `finishIntent` 前崩溃，重放可能按不同 draft 版本写入并产生不同 digest。
5. **跨存储幂等键缺失**：PG 用 `revision`/intent 行，内核没有共享 `operationId`；无法用同一键核对“PG 已 applied、内核是否提交”。
6. **revision 口径混用**：`currentRevision()` / intent revision 来自 PG，内核模型 revision 是另一计数器；`revision < current` 被标记 superseded，可能静默丢弃仍有效的变更意图。
7. **启动/失败处理**：`ready()` 两次 `flushModelSync` 且只 `console.error`；失败 intent 5 次后置 `failed`，但缺少面向运维的核对/重放入口。
8. **sections 保真**：内部通道必须继续保留 `sections.source` 与未编辑分区；重定向/投影不得隐式删分区。
9. **发布语义**：内部变更只写 draft、不自动发布是产品规则；kernel-first 后仍必须显式发布，且登记 head 与 active 的切换要可解释。
10. **失败可见性**：调用方需要明确 `pending/applied/conflict/failed` 与可核对回执，不能把“已入队”显示成“已生效”。

### Slice 2A：基础写入器（本轮已落地）

- **ADR**：`docs/adr/0019-kernel-first-internal-model-changes.md` 定义 kernel-first 顺序、head/`expectedRevision`、operationId 幂等、PG applied 与内核 receipt 对账、失败可见性、sections 保真、只写 draft、迁移与回滚。
- **实现**：`backend/src/ontology-kernel/internal-model-writer.ts`
  - `InternalModelWriter.saveInternalDraft({workspaceId,modelId,operationId,expectedRevision,definition})`：严格校验（`shape`/`identifier`/`revision`/`validateModel`/`canonicalDigest`），要求目标 version 为 `auto-*`、`workspaceId === modelId`、`definition.modelId === modelId`；调用内核 `saveModel` 命令，返回 `committed/conflict/rejected/unknown`，带 `version/revision/digest/receipt`（或 `code/actualRevision`）。
  - `InternalModelWriter.head({workspaceId,modelId})`：只读解析唯一 `auto-*` draft（优先）或 active published，返回 `source/version/revision/digest/definition`；多 draft → `INTERNAL_DRAFT_AMBIGUOUS`，无 head → `MODEL_HEAD_UNAVAILABLE`，不按目录顺序猜、不回退 PG。
  - 使用 `OntologyKernelService` + `Neo4jKernelStore` + 可信服务端 `Authorizer`；`createInternalModelWriter` 仅供服务端装配。不写 PG、不写 `model_sync_intents`、不 publish。
- **测试**：`backend/tests/ontology-kernel-platform-internal-writer.test.ts`（fake store/authorizer，无真实库）：成功提交、同 operationId 重放、不同 payload 冲突、`expectedRevision` 冲突、非法 target 拒绝、active/draft head、多 draft/无 head 显式失败、模块无 PG/outbox/publish 依赖。
- **未接入**：`RecognitionKernelAdoption.adopt`、`OntologyRepository.writeModel/flushModelSync`、数据登记均未改；生产行为不变。
- **验证记录**：`docs/verification/2026-11-09-phase5-slice2a-internal-model-writer.md`（typecheck 0 error、专项 9/9、平台 65/65、采纳相关 8/8 + 6/6）。

### Slice 2B：接入识别采纳与登记

**识别采纳：已实现（服务端 flag，默认 legacy；本轮）**

- `backend/src/recognition/kernel-first-adoption.ts`
  - `KernelFirstRecognitionAdoption`：PG 已 applied 重放 → 内核 operation marker 恢复 → active/head 校验 → 只读计划 → head 复核 → `saveInternalDraft` → committed 后 PG applied。
  - 目标版本：已有唯一 `auto-*` draft 追加（`expectedRevision=draft.revision`）；active published 新建 `auto-kf-<sha256(operationId)>`（`expectedRevision=0`）。
  - `sections.source` 与未编辑 sections 保留；不写 snapshot/outbox，不 publish。
- `backend/src/recognition/kernel-adoption-contracts.ts`：执行器与 PG 仓储之间的端口。
- `backend/src/recognition/repository.ts`：`planKernelAdoption / findKernelAdoption / recoverKernelAdoption / recordKernelAdoption`。
- `backend/src/ontology/repository.ts`：`withRecognitionPlanTransaction`（无引导/无锁/无快照的内核只读规划）与 `withRecognitionRecordTransaction`（仅写 receipt/task）。
- `backend/src/ontology-kernel/internal-model-writer.ts`：新增 `active`（active 指针只读）与 `committedOperation`（按 operation marker 的 command digest 在目录中唯一定位已提交修订）。
- `backend/src/app.ts`：`METAONTOOS_RECOGNITION_ADOPTION_CHANNEL` 缺省/空/`legacy` → 旧执行器；仅 `kernel-first` → 新执行器；其他值启动失败。浏览器不能控制。
- 回滚：关闭 flag 回 legacy；已写 `auto-*` draft/operation marker/adoption receipt 不删除、不发布。
- 验证记录：`docs/verification/2026-11-09-phase5-slice2b-kernel-first-adoption.md`（typecheck 0 error、专项单测 14/14、写入器 11/11、平台 67/67、既有采纳 6/6 + 通道/链接 3 skip、隔离一次性库 1/1）。
- 未验证（2B 当时）：真实 Neo4j 的 CAS/并发与跨存储恢复；**已由 Slice 2C 补齐，见下方**。

**Slice 2C：隔离 Neo4j + 一次性 PostgreSQL E2E（本轮已完成）**

- 新增 `backend/tests/recognition-kernel-first-adoption-channel.test.ts`：真实隔离 Neo4j namespace（非 `metaontoos_local`）+ `.local/scratch-db2.mjs` 一次性库；通过 `OntologyKernelService.execute` / `KernelFirstRecognitionAdoption` 走生产链路。
- 覆盖：主采纳（唯一 `auto-kf-*` draft、active 不变、PG 无 snapshot/intents/objects、receipt 含 kernel 指针）、同 operationId 重放、不同 payload `OPERATION_CONFLICT`、唯一 draft head 上并发不同 operationId 单赢家、publish/activate 插入导致 `REVISION_CONFLICT` 且 active 不被采纳覆盖、PG applied 失败后同 operationId 从内核 marker 恢复且 `sections.source` 无损。
- 真实结果：E2E **5/5**；typecheck 0；legacy 采纳 + 2B 单测 + 写入器 **31/31**；kernel platform **67/67**。记录：`docs/verification/2026-11-10-phase5-slice2c-kernel-first-adoption-e2e.md`。
- **已确认边界（已由 Slice 3A 修复）**：两个采纳同时从 active-published head 新建版本（无既有 `auto-*` draft、operationId 不同）时，按 operationId 派生的两个 `auto-kf-*` version 各自以 `expectedRevision=0` 通过 `(modelId,version)` CAS，探针实测两个都提交并产生两个 draft；随后 head 会 `INTERNAL_DRAFT_AMBIGUOUS`。Slice 3A 用 workspace/model 级 advisory lock 串行化该临界区后，冲突窗口消失，E2E 断言改为“两个都提交、只有一个 draft”（见上方 Slice 3A）。

**数据登记：下一轮**

2. 登记上下文改用只读内核 head（内核 revision/digest），提交走 writer；PG 只保留业务记录与 receipt。
3. 失败/未知：按 ADR 0019 的 `pending/conflict/failed/unknown` 与 operationId 对账；不为同一逻辑变更换新 key。
4. 迁移完成后旧 `writeModel`/`flushModelSync` 只作归档/兼容，不在同一变更上双写。

### 验收

- 内部采纳/登记在隔离一次性库上：内核 saveModel 成功 → PG applied；内核失败/冲突 → PG 保持 pending/conflict，业务读不到“已生效”。
- 同一 `operationId` 重放不产生第二个内核修订；并发两个 flush 只一个提交。
- 与用户 `publishModel`/`activateModel` 并发时返回明确 conflict，不静默覆盖 active。
- sections 无损（digest 与来源快照一致）；有真实隔离证据。

### 迁移边界

- 只改内部写通道；用户建模命令路径不变。
- 需要新增/调整 PG 表或状态时先出迁移设计并登记 manifest，默认不新增迁移。
- 固定实例/生产库零写入；用隔离 namespace + 一次性库验证。

---

## Slice 3：内核修订与登记/采纳 CAS 统一

### 目标

所有“基于当前模型修订”的读—改—写路径使用**内核模型修订**作为 CAS 依据；登记上下文返回内核 revision/version/digest，而不是 PG 管理 revision。跨存储不做全局事务，但冲突必须显式、可核对。

### Slice 3A：采纳并发串行化（2026-11-10 已完成）

- **问题**：两个不同 operationId 同时从 active-published 新建时，目标 version 按 operationId 各自派生为不同 `auto-kf-*`；内核 CAS 是 `(modelId, version)` 维度，二者都以 `expectedRevision=0` 通过，产生两个 draft，随后 head `INTERNAL_DRAFT_AMBIGUOUS`。
- **实现**：`backend/src/ontology-kernel/model-change-lock.ts`
  - `modelChangeLockKey(workspaceId, modelId)` 用 SHA-256 派生两个 int4；`PostgresModelChangeLock`
    使用**独立 PostgreSQL 客户端**（与识别读写连接池分开）reserve 会话，轮询
    `pg_try_advisory_lock(int4,int4)`；`finally` 中解锁并 `release()`。
  - reserve 与轮询共用一个总 deadline（默认 15s），超时抛 `MODEL_CHANGE_LOCK_TIMEOUT`（命令
    `rejected`）；超时后才完成的 reserve 会显式 release，避免连接泄漏。
  - `KernelFirstRecognitionAdoption` 在 applied 重放/内核 marker 恢复之后、读取 active/head 之前
    获取锁；锁内只做 PG applied 复查、内核 active/head、只读计划、二次 head 复核、
    `saveInternalDraft` 与 PG applied。锁内不调用外部 AI/解析/网络长任务。
  - 同一 operationId 的并发重复在锁内再次查询 PG applied，命中直接返回原 receipt。
- **并发语义**：从 active 同时开始的两个不同 operationId 串行后**都提交**，只有一个 `auto-*` draft（先到者新建、后到者追加）；从唯一 draft 同时开始则各追加一个修订。发布/激活不获取该锁，仍由 head 复核返回 `REVISION_CONFLICT`。
- **边界**：锁只覆盖 kernel-first 采纳；legacy `flushModelSync`、用户 `saveModel`、数据登记等未接入的写入者不参与串行化，竞争仍由内核 CAS/head 复核暴露。默认通道仍为 legacy。
- **验证**：隔离 Neo4j + 一次性 PostgreSQL E2E **6/6**；新增锁单测 6 项；既有 legacy 采纳 + 2B 单测 + 写入器 **38/38**；kernel platform **67/67**；typecheck 0 error。记录：`docs/verification/2026-11-10-phase5-slice3a-active-adoption-serialization.md`。

### Slice 3B：数据登记 kernel-first + revision/CAS 闭环（2026-11-10 已完成，默认 legacy）

- **实现**：`backend/src/data/kernel-first-registration.ts`、`backend/src/data/registration-contracts.ts`；
  `ParsedFileRegistrationRepository` 新增 `findKernelRegistration / planKernelRegistration /
  recoverKernelRegistration / recordKernelRegistration`；`app.ts` 按
  `METAONTOOS_DATA_REGISTRATION_CHANNEL` 装配（默认 legacy，kernel-first 缺内核配置启动失败）。
- **顺序**：已 applied 回执重放 → 内核 operation marker 恢复 → workspace/model advisory lock →
  head 读取 → 以 `modelRevision + modelDigest` CAS → 只读 task/文件/数据集校验 →
  `ensureRegisteredFileSources` → 二次 head 复核 → `saveInternalDraft` → committed 后 PG 回执 +
  task revision。no-op 不写内核；不写 snapshot/outbox、不 flush、不 publish。
- **revision/CAS 契约**：`registrationContext` 新增 `workspaceRevision`（PG，兼容旧 `revision`）与
  `modelRevision/modelVersion/modelDigest`（内核 head）；登记输入新增可选 `modelDigest` /
  `workspaceRevision`，kernel-first 必填 digest；legacy 仍以 PG workspace revision 做 CAS（新前端
  显式传 `workspaceRevision`）。前端 `DataRegistrationPanel` 按通道比较正确的计数器并校验 digest。
- **锁**：复用 Slice 3A 的 `PostgresModelChangeLock`，锁内只做 head/plan/复核/save/回执。
- **验收**：单测 16/16；隔离 Neo4j + 一次性 PostgreSQL E2E 3/3；登记上下文真库 4/4；legacy
  registration 7/7；平台 67/67；workbench 698/698；typecheck 0；frontend build 通过。
- **回滚**：`METAONTOOS_DATA_REGISTRATION_CHANNEL=legacy` 或移除；已写 `auto-*` draft / operation
  marker / 登记回执不删除、不发布。
- **未验证**：生产启用、宿主+固定实例浏览器端到端、跨渠道混跑；锁只覆盖 kernel-first 写入者。

### 问题

- `registrationContext()` 返回 `revision: snapshot.revision`（PG 工作区 revision，本地实测 22），而内核 active 模型 revision 是 23；调用方若用该值做 CAS，比较的是两套计数器。
- 识别采纳的 `expectedModelRevision` 来自内核目录 revision，但链路前面可能经过 PG revision 的 intent。
- `dataRevision`、`authorizationRevision` 与内核 revision 的职责需要写清楚，避免前端把“版本 22 / 修订 23”误读成两份数据。
- 旧 intent / 旧登记在模型已切换后应被拒绝还是 superseded，需要契约化。

### 验收

- `registrationContext` 明确返回内核 `modelRevision`（或等价字段）与 digest，PG revision 单独命名。
- 登记/采纳在模型 pointer 或 revision 变化后返回稳定冲突码，不写入。
- 并发测试：读上下文后 active 被切换/发布 → 提交被拒；重试新 revision 成功。
- 不再把 PG revision 展示为用户可见“内核修订”。

### 迁移边界

- 可能修改登记上下文响应（加性字段优先）；前端/宿主同步。
- 不做跨库事务；只做 CAS + 幂等 + 核对。

---

## Slice 4：旧读归档（archive-only）

### 目标

旧 PG 模型快照只作为**显式归档/导出**读取，不再作为任何产品页面的当前模型 fallback；`GET /api/ontology/model` 等旧读路径仅由归档入口使用，其他消费方清零。

### 问题

- Phase 4 后仍有归档读 `/model` 的保留路径；需要证明无产品消费方，或将其改名/加显式 archive 标记。
- 归档读与内核 active 的 digest/行数核对属于离线证据，不应在正常会话中隐式触发。
- 旧写路由 410 周期、删除计划需要发布周期批准。

### 验收

- 静态/测试证明产品代码不调用旧模型读（仅 archive 模块/显式 hash）。
- 归档导出/校验脚本可重复运行；与内核 active 对账一致。
- 无 active 时不回退归档快照。

### 迁移边界

- 不改旧数据、不删表；只收紧读入口和调用方。
- 生产删除/关闭路由需单独批准与发布窗口。

### 完成记录（2026-11-10，本地未发布）

- 新增 `GET /api/ontology/archive/model`：只读 PostgreSQL 冻结快照，不经过内核投影/head、不 bootstrap、不写；无快照返回 `404 ARCHIVE_SNAPSHOT_UNAVAILABLE`；保留原 `load` 的 legacy 数据完整授权检查。
- `GET /api/ontology/model` 在 `readonly`/`retired`（默认）返回 `410 LEGACY_MODEL_READ_RETIRED`；仅显式 `writable` 回滚模式仍可读。路由与表均未删除。
- host 白名单只保留归档读、`/drafts` 只读列表、登记上下文、对象/度量查询与识别任务；`/model`、`/import`、`/model/publish`、`/modeling/(command|check)`、草稿写路由均不再代理（404，且不触达后端）。
- `LegacyArchiveOntologyService` 改读 `/archive/model`；`DataCenterPage`/`SemanticDataExplorer`/`client.tsx` 删除未使用的 `ontology` prop；识别原生 `read_ontology` 工具移除（曾直连旧 `/model`）。
- 验证：backend typecheck、workbench typecheck + 698 tests、host typecheck + 定点测试、frontend build；真库用例在一次性 `.local/scratch-db2.mjs` 库上通过（不写固定/生产库）。详见 `docs/development/2026-11-10-ontology-platform-phase5-slice4.md`。
- 未验证：生产开关切换、浏览器端到端、旧写路由的最终删除（需发布窗口批准）。

---

## Slice 5：权威矩阵与跨界面不变量

### 目标

把“每个数据域只有一个写入权威、读取有明确 head”写成可执行矩阵，并用契约级测试锁定：
平台首页星图 active 模型 == 本体中心首屏模型 == 登记上下文 head（版本/摘要一致）；目录最多一个 `workspaceActive`；宿主 `models/active` 与目录 marker 一致。

### 验收

- 新增权威矩阵文档（模型/对象关系/原始事实/文件/向量/PG 管理事务）。
- 不变量测试覆盖：
  - 多 modelId active 目录下 `workspaceActive` 唯一且与宿主选择一致；
  - 无 active 时三处都明确失败，不互相 fallback；
  - 发布/回退后三处同步变化（隔离环境）；
  - 消费方不得仅用 `item.active` 选平台当前模型（代码检索/契约测试）。
- 记录真实证据与未验证边界。

### 迁移边界

- 文档 + 测试为主；若发现第二个写权威，先出 ADR/计划，不在本切片直接改存储。

### 完成记录（2026-11-10，本地未发布）

- **权威矩阵**：`docs/architecture/2026-11-10-ontology-authority-matrix.md`，覆盖模型定义/修订/active/草稿、对象身份/平台关系、业务事实/数据集/文件原件、识别任务/候选/回执、应用/共享/AI 数据、派生索引与旧归档；明确唯一写权威、只读投影、允许的跨存储事件与禁止的双写，并给出 kernel-first/legacy 通道、`workspaceActive`、两套 revision、归档只读、启用顺序与回滚边界。
- **新增不变量测试**：
  - `backend/tests/ontology-authority-invariants.test.ts`（4/4）：目录与 semantic catalog 的 `active === activeInModel`、`workspaceActive ⇒ activeInModel ⇒ active`、workspaceActive 必须 published、单页/单目录最多一个、分页跨页唯一、其他 modelId active 不是 workspaceActive、draft 不是 workspaceActive、无绑定工作区时全 false 不回退。
  - `frontend/packages/workbench/tests/workspace-model-selection-consistency.test.mjs`（3/3）：目录顺序误导时，本体中心首屏、semantic catalog 选择与宿主 `/models/active` 选同一 workspaceActive 修订；声明 marker 但全 false 时三处一致失败；旧目录无 marker 时保留旧回退。
- **复用的既有证据**：`ontology-kernel-model-workspace.test.ts`、`ontology-kernel-platform-service.test.ts`、`semantic-api-host.test.mjs`、`ontology-api-host.test.mjs`、`api.test.ts`、`registration-context.test.ts`、`recognition-kernel-first-adoption-channel.test.ts`、`data-registration-kernel-first-channel.test.ts`。
- **真实门禁**：backend typecheck 0 error；内核平台 67/67；写入器/采纳/登记聚焦单测 46/46；一次性库 + 隔离 Neo4j 16/16（含登记上下文 4/4、采纳 E2E 6/6、登记 E2E 3/3、API 归档/410）；workbench 701/701、typecheck 通过；frontend build 通过；host 聚焦 59/59、typecheck 通过。
- **未做/未验证**：生产开关切换与生产发布、宿主+固定实例浏览器端到端、宿主全量套件、双通道混跑、旧写控制器路由删除。生产默认仍是 legacy；启用是独立发布决定。详见 `docs/verification/2026-11-10-phase5-final.md`。

---

## 执行约定

- 每个切片独立任务分支，从 `main` 起；不推 `origin/main`、不合并他人分支、不 `git add -A`。
- 禁止写生产/固定实例数据库；真库验证只用一次性库 + 隔离 namespace。
- 提交前核对 `git status` 只含本切片文件；保留 `backend/scripts/rehearse-g5-models.ts` 等非本任务未跟踪文件不动。
- 每个切片同步：实现、测试、`docs/` 计划/记录（含真实命令与输出摘要）、边界与未验证项。
