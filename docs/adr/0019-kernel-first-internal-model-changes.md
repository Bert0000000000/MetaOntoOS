# ADR 0019：内部模型变更的 kernel-first 写入

日期：2026-11-09。状态：**已决定；Slice 2A 基础写入器已在本分支实现（本地单测，未接入识别采纳/登记，未发布）。**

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

### 6. Slice 2A 的范围与边界

本轮只实现基础抽象：

- `backend/src/ontology-kernel/internal-model-writer.ts`：`InternalModelWriter.saveInternalDraft` 与只读 `head`；
- 使用 `KernelStore` + `OntologyKernelService` + 可信服务端 `Authorizer`，不经过 HTTP，不接受浏览器传入的 actor/authorizer；
- 写入器自身不写 PostgreSQL、不写 `model_sync_intents`、不发布；
- 识别采纳 `RecognitionKernelAdoption.adopt` 行为不变，仍走 PG outbox；不新增默认开启的开关；
- 真实库、真实 Neo4j、调用方接入和跨存储对账留到 Slice 2B。

### 7. 调用方迁移顺序与回滚

迁移顺序（Slice 2B 起）：

1. **识别采纳**：在默认关闭的 feature flag 后，把 `RecognitionKernelAdoption` 的写入从 PG outbox 切到 `InternalModelWriter`；flag 关闭时保持现有行为。PG 只记录采纳业务结果与 applied receipt。
2. **数据登记**：登记上下文改为只读内核 head；提交时先用 writer 写内核 draft，成功后才记录 applied。
3. **旧建模/内部 `writeModel`/`flushModelSync`**：降为归档/兼容路径，不再作为内部模型变更的写权威；Slice 4 再收紧旧读入口。

边界：

- 同一逻辑变更不得同时走 kernel-first 与 PG outbox 两条写路径；迁移期用 flag 二选一。
- flag 回滚只关闭新路径，不删除已写入的 `auto-*` draft、内核 operation marker 或 PG 业务记录；已写入的 draft 仍是合法 draft，未被发布前不影响 active。
- 回滚前先对账 `pending/unknown` 业务记录与内核 receipt；确认已 committed 的补记 applied，未 committed 的保留可重试状态。
- 不新增 PG 表、不做跨库事务；本轮无迁移文件。

### 8. 验证

Slice 2A 本地单测（fake store/authorizer，不连接真实库）覆盖：

- 成功 `saveModel` → `committed`，记录 operationId/expectedRevision/digest；
- 同一 operationId 重放 → 原 receipt，无第二个修订；
- 同一 operationId 不同 payload → `OPERATION_CONFLICT`；
- `expectedRevision` 冲突 → `REVISION_CONFLICT`，不产生新修订；
- 多个 `auto-*` draft / 无 head → 显式错误；
- 非 `auto-*` 版本、workspace/model 不一致 → 拒绝；
- 模块不依赖 `OntologyRepository`、`postgres`、`model_sync_intents` 或发布命令。

未验证：真实 Neo4j 上的 CAS/并发、PG applied 对账、识别采纳/登记接入、生产启用。这些属于 Slice 2B。

## 后果

- 内部模型变更有了与用户建模命令相同的内核事务、幂等键和冲突语义，不再有“PG 已变、内核未变”的静默窗口。
- 调用方必须显式处理 head、expectedRevision、operationId 和四类结果；不能再把入队当成功。
- PG 业务记录与内核 receipt 的差异成为可核对的运维事实，而不是需要猜测的同步延迟。
- 在 Slice 2B 接入前，生产行为保持不变；本 ADR 不宣称内部写通道已经切换。

## 依据

- `docs/adr/0017-neo4j-ontology-authority.md`
- `docs/adr/0018-workspace-active-model-contract.md`
- `docs/superpowers/plans/2026-11-10-ontology-platform-phase5.md` Slice 2/3
- `docs/verification/2026-11-09-ontology-persistence-chain.md`
- `backend/src/ontology-kernel/service.ts`、`backend/src/ontology/write-model-channel.ts`、`backend/src/ontology/repository.ts`
