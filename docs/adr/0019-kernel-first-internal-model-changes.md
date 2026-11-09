# ADR 0019：内部模型变更的 kernel-first 写入

日期：2026-11-09（2026-11-10 更新 Slice 2C）。状态：**已决定；Slice 2A 基础写入器已实现；Slice 2B 识别采纳已接入服务端开关（默认 legacy）；Slice 2C 已在隔离 Neo4j + 一次性 PostgreSQL 上完成 E2E（5/5）。已确认边界：从 active-published 同时新建 draft 的不同 operationId 可能产生两个 `auto-kf-*` draft，待 Slice 3 收紧。登记接入未开始；未发布。**

## 背景

Phase 5 Slice 2 的输入问题已经明确（见 `docs/superpowers/plans/2026-11-10-ontology-platform-phase5.md`）：

- `backend/src/ontology/repository.ts` 的 `writeModel` 先在 PostgreSQL 提交 `workspaces.snapshot` 与 `model_sync_intents`，再由 `flushModelSync` 异步镜像到内核。PG 事务成功而内核失败时，旧读/登记可能先看到 PG 新模型。
- `flushModelSync` 直接调用 `store.transaction(...tx.saveModel)`，绕过内核 `saveModel` 命令的 `operationId` 幂等与 `expectedRevision` CAS，和用户 `saveModel/publishModel/activateModel` 并发时可能互相覆盖。
- 内部 draft 的追加没有“当前 draft revision”前置条件，多实例仍可竞争；PG revision 与内核 revision 是两套计数器。
- PG intent 与内核没有共享的跨存储幂等键，无法用同一键核对“PG 已 applied、内核是否提交”。

内核本身已经提供正确的写原语：`saveModel` 在同一个 Neo4j 事务内完成严格校验、`expectedRevision` CAS、不可变修订追加和 `operationId` 操作标记；相同 operationId 重放返回原回执，冲突返回 `REVISION_CONFLICT`。缺少的是**内部调用方使用这个原语的通道**，而不是新的存储能力。

## 决定

### 1. 写入顺序

内部模型变更（识别采纳、数据登记、导入等）采用 **kernel-first**：

1. 调用方先读取只读 head（见 §2），在内核模型内容基础上计算本次业务变更，形成完整 `ModelDefinition`。
2. 调用方生成**稳定、服务端拥有**的 `operationId`，并按 head 计算 `expectedRevision`。
3. 调用内核 `saveModel` 命令。内核在同一事务内完成严格 payload 校验、CAS、修订追加和 operation marker。
4. 只有内核返回 `committed` 后，PostgreSQL 才把对应业务记录标记为 `applied`，保存 `operationId / modelId / version / revision / digest / receipt`。
5. PostgreSQL **不再保存模型内容作为第二权威**。它保存的是业务意图、幂等键、可核对回执和失败原因；模型内容只以内核修订为准。
6. PostgreSQL 的 applied 写入失败时，业务记录保持 `pending`；用同一 operationId 重放内核命令会返回原回执，再补记 applied，不会产生第二个内核修订。
7. 内核返回 `conflict` / `rejected` 时，业务记录记为 `conflict` / `failed`（或保持未创建），**不得**标记 applied，也不得让业务读把变更当成已生效。
8. 内核返回 `unknown` 时，业务记录保持 `pending/unknown`；先按同一 operationId 读取内核 operation marker 核对，确认未提交才可重试，且不得为同一逻辑变更生成新 operationId。

| 内核结果 | PostgreSQL 业务记录 | 是否可见为已生效 | 后续动作 |
| --- | --- | --- | --- |
| `committed` | `applied`（含 receipt/digest） | 只代表“已写入内核 draft”，仍不是 published | 完成本次变更；发布需单独命令 |
| `conflict` | `conflict` | 否 | 重新读取 head，按新 revision 重新计算变更 |
| `rejected` | `failed` | 否 | 修正业务输入/权限，不重放同一 command |
| `unknown` | `pending` / `unknown` | 否 | 先读内核 operation marker 核对，再决定重试 |

### 2. head 选择与 expectedRevision

内部模型变更的 head 只有两个来源，且必须唯一：

1. **唯一 `auto-*` draft**：同一 `(workspaceId, modelId)` 下恰有一个 `status='draft'` 且 version 以 `auto-` 开头的当前模型版本；
2. 否则，**active published**：内核按 `modelId` 维护的 active 指针指向的已发布修订。

不允许按目录顺序、最大 revision 或“看起来像最新”的条目猜测 head：

- 多于一个 `auto-*` draft：显式 `INTERNAL_DRAFT_AMBIGUOUS`，先审计内核目录，不写入；
- 既无 draft 也无 active published：显式 `MODEL_HEAD_UNAVAILABLE`，不回退 PG 快照；
- active 指针指向的修订缺失、未发布或 digest 不一致：显式 `MODEL_HEAD_UNAVAILABLE`。

`expectedRevision` 是内核 **`(modelId, version)` 维度的模型修订号**，不是 PG `workspaces.revision`：

- 追加到已有 `auto-*` draft：`expectedRevision = draft.revision`；
- 从 head 新建一个 `auto-*` 版本：`expectedRevision = 0`；
- 发布过的版本不可原地修改；`saveModel` 对其返回 `MODEL_IMMUTABLE`。

head 同时返回 `version / revision / digest / definition`。调用方必须在同一份 definition 上计算变更与 digest；version 参与 `canonicalDigest`，重定向版本后必须重算，不能沿用旧 digest。

### 3. 并发、冲突与 operationId 幂等

- `operationId` 是跨存储唯一键，必须由服务端生成并保持稳定；同一逻辑变更不得每次重试换新 key。
- 相同 operationId + 完全相同的 command（含 `expectedRevision` 与 payload）：返回内核原回执，不产生第二个修订。
- 相同 operationId + 不同 command：内核返回 `OPERATION_CONFLICT`，不写入。
- `expectedRevision` 不匹配：返回 `REVISION_CONFLICT` 与 `actualRevision`，不产生新修订。
- 与用户 `publishModel` / `activateModel` 并发：`saveModel` 不移动 active 指针；若目标版本已被并发发布，追加会失败为 `MODEL_IMMUTABLE` 或 CAS 冲突，必须显式暴露，不能静默覆盖。
- PG applied 与内核 receipt 对账必须比较 `operationId + modelId + version + revision + digest`：
  - PG 已 applied 但内核没有对应 operation/receipt，或 digest 不同：这是不一致状态，不得直接重放覆盖，先告警/人工核对；
  - 内核已 committed 但 PG 未 applied：用同一 operationId 重放取回原回执，再补记 applied；
  - 内核 unknown：通过 operation marker 读回，不能仅凭超时判定失败。

### 4. 失败可见性与 sections 保真

失败状态必须对调用方和运维可见，不能把“已入队”显示成“已生效”：

- `pending`：已登记业务意图，尚未取得内核 committed；
- `conflict`：head/revision 已变化，需重新读取；
- `failed`：内核拒绝或重试耗尽；
- `unknown`：提交结果未知，等待对账；
- `applied`：内核 committed 且 PG 已记账；仍只表示 draft 写入，不表示已发布。

`sections.source` 与未编辑分区必须原样保留：

- 写入器接收完整 `ModelDefinition`，只做 `structuredClone`，不投影、不重写、不删除分区；
- digest 覆盖整个 definition（含 `sections.source`）；
- 版本重定向必须重算 digest；Slice 2A 写入器要求调用方在 definition 中给出最终 version，写入器不隐式重定向。

### 5. 只写 draft，不自动发布

内部写入器只调用 `saveModel`，**不调用** `publishModel` 或 `activateModel`：

- `auto-*` draft 不会被 active 指针读取，也不会成为 `workspaceActive`；
- 发布仍是显式 `publishModel` 命令，需要 `model:publish` 授权；
- “已写入内核 draft”是产品文案的准确边界，不能写成“已生效”。

### 6. Slice 2A 的范围与边界（已完成）

Slice 2A 只实现基础抽象（Slice 2B 的接入见 §7）：

- `backend/src/ontology-kernel/internal-model-writer.ts`：`InternalModelWriter.saveInternalDraft` 与只读 `head`；
- 使用 `KernelStore` + `OntologyKernelService` + 可信服务端 `Authorizer`，不经过 HTTP，不接受浏览器传入的 actor/authorizer；
- 写入器自身不写 PostgreSQL、不写 `model_sync_intents`、不发布；
- 识别采纳 `RecognitionKernelAdoption.adopt` 行为不变，仍走 PG outbox；不新增默认开启的开关；
- 真实库、真实 Neo4j、调用方接入和跨存储对账留到 Slice 2B。

### 7. Slice 2B：识别采纳接入（服务端开关，默认 legacy）

实现位于 `backend/src/recognition/kernel-first-adoption.ts`（执行器）与
`backend/src/recognition/kernel-adoption-contracts.ts`（端口）；生产 PostgreSQL 读写通过
`RecognitionRepository` 的 `planKernelAdoption / findKernelAdoption / recoverKernelAdoption /
recordKernelAdoption`，并使用 `OntologyRepository` 新增的只读/写入事务边界。

#### 7.1 通道选择

- 服务端环境变量 `METAONTOOS_RECOGNITION_ADOPTION_CHANNEL`：
  - 缺省、空串或 `legacy` → 现有 `RecognitionKernelAdoption`（PG outbox → `flushModelSync`），行为不变；
  - 仅显式 `kernel-first` → `KernelFirstRecognitionAdoption`；
  - 其他值 → 应用启动即失败（不静默回退）。
- 浏览器请求、命令 payload 和工作台均不能选择通道；`app.ts` 只在服务端装配时读取一次。

#### 7.2 顺序与幂等

1. **PG 已 applied**：按 `(taskId, operationId)` 查 `recognition_adoptions`。命中且决策 hash 相同 →
   直接返回原 receipt，不触内核；hash 不同 → `OPERATION_CONFLICT`。
2. **内核已 committed、PG 未 applied**：按同一 operationId 读内核 `saveModel` operation marker。
   命中 → 只读重建业务回执并补写 PG applied，**不二次写内核**。marker 属于其他 principal 或
   其他命令 → `FORBIDDEN` / `OPERATION_CONFLICT`；无法唯一定位已提交修订 → `RECONCILIATION_REQUIRED`。
3. **active 基线**：读取 active published 记录，保留 legacy 语义：无 active、`modelId` 不匹配 →
   `MODEL_NOT_ACTIVE`；active revision 与 `payload.expectedModelRevision` 不同 → `REVISION_CONFLICT`
   （带 `actualRevision`）。
4. **只读 head**：`InternalModelWriter.head` 解析唯一 `auto-*` draft（优先）或 active published。
5. **只读计划**：在 `withRecognitionPlanTransaction` 内读取 task/candidates/sources，复用
   `kernelAdoptionSelections`、`adoptRecognitionCandidates`、`captureLocalSources`、
   `ensureFileBindings`、`validateLinkedData`；`adoptedAt = task.updatedAt`，使同一 operationId 重放
   可复现相同内核命令 digest。该事务不引导工作区、不锁行、不读 PG 快照/内核、不写任何表。
6. **head 复核**：写入前再次 `head`，逐项比较 `source/version/revision/digest`；变化 →
   `REVISION_CONFLICT`，任务保留原状、可重试。
7. **目标版本**：已有唯一 draft → 复用 `version`，`expectedRevision = draft.revision`；active
   published → 新建 `auto-kf-<sha256(operationId) 前 24 位>`，`expectedRevision = 0`。
8. **内核提交**：`saveInternalDraft({operationId: 采纳命令 operationId, expectedRevision, definition})`；
   `sections.source` 与未编辑 sections 原样保留（投影只替换 `source`/`snapshot`，其余 sections 从
   head 定义合并）。只接受 `committed`；`conflict` → `REVISION_CONFLICT`/`OPERATION_CONFLICT`，
   `rejected` → 稳定拒绝码，`unknown` → 命令结果 `unknown`。
9. **PG applied**：仅 committed 后在 `withRecognitionRecordTransaction` 内写 immutable
   `recognition_adoptions`（含 `kernel.version/revision/digest/receipt`，**不含模型内容**）并推进任务
   workflow（step 4 / completed / adoptedCandidateIds），锁 workspace 后再锁 task。
   任何 PG 失败 → 命令结果 `unknown`；同 operationId 重放走第 2 步恢复。

不写 `workspaces.snapshot`、不写 `model_sync_intents`、不 flush、不 publish；PG 不保存第二份模型内容。

#### 7.3 head 变化与并发

- 同一 head 上的两个并发采纳：后写者因 `expectedRevision` CAS 得到 `REVISION_CONFLICT`，不产生修订；
  若二者使用同一 operationId，内核 operation marker 使后者返回原 receipt（不产生第二修订）。
  **Slice 2C 实测边界（2026-11-10）：** 该“后写者冲突”只在**已有唯一 `auto-*` draft head** 时成立
  （两个 operationId 追加同一 version）。若尚无 draft、两个采纳同时从 active-published 新建版本，
  目标 version 按 operationId 各自派生为不同 `auto-kf-*`，内核 CAS 是 `(modelId, version)` 维度，
  二者都以 `expectedRevision=0` 通过，探针实测两个都提交并产生两个 draft；随后 `head` 会
  `INTERNAL_DRAFT_AMBIGUOUS`。修复留 Slice 3（workspace 级固定 target，或 `saveModel` 增加
  “该 model 无其他 draft”的唯一性前置条件）。
- 与用户 `publishModel`/`activateModel` 并发：head 复核或内核 CAS 返回冲突；active 指针只由显式
  发布命令移动，采纳不会静默覆盖。
- PG task 状态在计划后被其他操作改变：PG applied 仍会记录（内核已提交）；任务推进读取最新行并合并
  `adoptedCandidateIds`，不覆盖并发字段。

#### 7.4 回滚

- 关闭 / 移除 `METAONTOOS_RECOGNITION_ADOPTION_CHANNEL`（或设为 `legacy`）即回到旧 outbox 路径；
  不需要数据迁移。
- 已写入的 `auto-*` draft、内核 operation marker、`recognition_adoptions` receipt **不删除、不发布**；
  未发布的 draft 不影响 active/`workspaceActive`，仍可由显式 `publishModel` 决定去留。
- 回滚前对账：PG 没有 applied 的 operationId 会用内核 marker 在读路径恢复；`RECONCILIATION_REQUIRED`
  表示无法唯一识别已提交修订，需要人工核对内核目录，不得直接重放。

### 8. 调用方迁移顺序与回滚

迁移顺序：

1. **识别采纳**：在默认关闭的 feature flag 后，把 `RecognitionKernelAdoption` 的写入从 PG outbox 切到 `InternalModelWriter`；flag 关闭时保持现有行为。PG 只记录采纳业务结果与 applied receipt。
2. **数据登记**：登记上下文改为只读内核 head；提交时先用 writer 写内核 draft，成功后才记录 applied。
3. **旧建模/内部 `writeModel`/`flushModelSync`**：降为归档/兼容路径，不再作为内部模型变更的写权威；Slice 4 再收紧旧读入口。

边界：

- 同一逻辑变更不得同时走 kernel-first 与 PG outbox 两条写路径；迁移期用 flag 二选一。
- flag 回滚只关闭新路径，不删除已写入的 `auto-*` draft、内核 operation marker 或 PG 业务记录；已写入的 draft 仍是合法 draft，未被发布前不影响 active。
- 回滚前先对账 `pending/unknown` 业务记录与内核 receipt；确认已 committed 的补记 applied，未 committed 的保留可重试状态。
- 不新增 PG 表、不做跨库事务；本轮无迁移文件。

### 9. 验证

Slice 2A 本地单测（fake store/authorizer，不连接真实库）覆盖：

- 成功 `saveModel` → `committed`，记录 operationId/expectedRevision/digest；
- 同一 operationId 重放 → 原 receipt，无第二个修订；
- 同一 operationId 不同 payload → `OPERATION_CONFLICT`；
- `expectedRevision` 冲突 → `REVISION_CONFLICT`，不产生新修订；
- 多个 `auto-*` draft / 无 head → 显式错误；
- 非 `auto-*` 版本、workspace/model 不一致 → 拒绝；
- 模块不依赖 `OntologyRepository`、`postgres`、`model_sync_intents` 或发布命令。

Slice 2B 本地单测（fake writer/read store/record store）覆盖：

- committed → PG applied，且 applied 在 `save` 之后；
- 内核 conflict/rejected/unknown → 不写 applied；
- PG applied 失败 → 命令 `unknown`；同 operationId 重放只读内核 marker 并补写 applied，不二次写内核；
- 已 applied 的 operationId 重放直接返回 receipt，不触内核；
- 同 operationId 不同候选 → `OPERATION_CONFLICT`；
- head 在计划后变化 → `REVISION_CONFLICT`；active revision 变化在计划前 → `REVISION_CONFLICT`；
- 已有 draft 追加使用 `expectedRevision=draft.revision`；active 新建使用 `auto-kf-*` + `expectedRevision=0`；
- `sections.source` 与未编辑 sections 保留；
- 执行器不依赖 snapshot/outbox/publish 代码路径。

Slice 2B 隔离一次性库证据（`recognition-kernel-first-adoption-db.test.ts`）：

- 计划阶段不改 `workspaces.snapshot/revision`、不写 `objects`/`model_sync_intents`/`recognition_adoptions`；
- applied 只写 immutable adoption receipt（含 kernel receipt，不含模型内容）与 task；
- 重复记录幂等（adoption 1 行、task 不重复推进）；不同 hash → `OPERATION_CONFLICT`。

Slice 2C 隔离真库 E2E（`backend/tests/recognition-kernel-first-adoption-channel.test.ts`，
真实 Neo4j namespace + `.local/scratch-db2.mjs` 一次性库，**5/5 pass**）：

- 主采纳只产生一个 `auto-kf-*` draft，active 不变，PG 无模型快照/`model_sync_intents`/objects，
  receipt 含 kernel version/revision/digest/receipt；同 operationId 重放不产生第二修订，不同
  payload 为 `OPERATION_CONFLICT`；
- 唯一 draft head 上并发不同 operationId：一个提交、一个 `REVISION_CONFLICT`；
- 计划窗口内插入真实 `publishModel`/`activateModel`：采纳 `REVISION_CONFLICT`，且不移动 active；
- PG applied 失败后同 operationId 从内核 operation marker 恢复并补写 receipt，内核修订仍为 1，
  `sections.source` 无损。

未验证/未修复：从 active-published 同时新建 draft 的双 operationId 窗口（§7.3，可能产生两个
draft）、数据登记接入、生产启用。证据记录：
`docs/verification/2026-11-10-phase5-slice2c-kernel-first-adoption-e2e.md`。

## 后果

- 内部模型变更有了与用户建模命令相同的内核事务、幂等键和冲突语义，不再有“PG 已变、内核未变”的静默窗口。
- 调用方必须显式处理 head、expectedRevision、operationId 和四类结果；不能再把入队当成功。
- PG 业务记录与内核 receipt 的差异成为可核对的运维事实，而不是需要猜测的同步延迟。
- Slice 2B 后识别采纳可在服务端开关后走新通道；默认仍是 legacy，因此本 ADR 不宣称生产已经切换。

## 依据

- `docs/adr/0017-neo4j-ontology-authority.md`
- `docs/adr/0018-workspace-active-model-contract.md`
- `docs/superpowers/plans/2026-11-10-ontology-platform-phase5.md` Slice 2/3
- `docs/verification/2026-11-09-ontology-persistence-chain.md`
- `backend/src/ontology-kernel/service.ts`、`backend/src/ontology/write-model-channel.ts`、`backend/src/ontology/repository.ts`
