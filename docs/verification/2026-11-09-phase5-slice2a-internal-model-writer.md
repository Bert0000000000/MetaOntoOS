# Phase 5 Slice 2A：kernel-first 内部模型写入器（本地验证）

日期：2026-11-09。分支：`feat/ontology-platform-phase5`（基于 `f01217e5`，未推送、未合并 main）。

## 1 本轮结论

已落地一个**未接入调用方**的内部内核写入器：

- `backend/src/ontology-kernel/internal-model-writer.ts`
  - `saveInternalDraft`：严格校验后调用内核 `saveModel` 命令，使用 `operationId` 幂等与 `expectedRevision` CAS，返回 `committed/conflict/rejected/unknown`；
  - `head`：只读解析唯一 `auto-*` draft（优先）或 active published，返回 `source/version/revision/digest/definition`；多 draft、无 head 显式失败；
  - 不写 PostgreSQL、不写 `model_sync_intents`、不 publish。
- `docs/adr/0019-kernel-first-internal-model-changes.md`：定义 kernel-first 写入顺序、head/expectedRevision、operationId 幂等、PG applied 与内核 receipt 对账、失败可见性、sections 保真、只写 draft、迁移/回滚顺序。
- `docs/superpowers/plans/2026-11-10-ontology-platform-phase5.md`：Slice 2 标记为 2A 已完成、2B 待接入。

`RecognitionKernelAdoption.adopt`、`OntologyRepository.writeModel/flushModelSync`、数据登记和所有生产路径**未修改**；没有 feature flag，也没有行为切换。

## 2 真实执行结果

工作目录：仓库根；Node/tsx 使用仓库依赖。

| 命令 | 结果 |
| --- | --- |
| `npm run typecheck --prefix backend` | 通过，0 error |
| `npx tsx --test --test-concurrency=1 tests/ontology-kernel-platform-internal-writer.test.ts` | **9/9 pass** |
| `npm run test:ontology-kernel-platform --prefix backend` | **65/65 pass**（含新增 9 项） |
| `npx tsx --test --test-concurrency=1 tests/ontology-kernel-adoption.test.ts` | **8/8 pass** |
| `npx tsx --test --test-concurrency=1 tests/recognition-kernel-adoption.test.ts` | **6/6 pass** |

新增测试覆盖：

1. 成功 `saveModel` → `committed`，写入一个修订与一个 operation marker，记录 operationId/expectedRevision/digest；
2. 同一 operationId + 相同 command → 原 receipt，无第二个修订；
3. 同一 operationId + 不同 payload → `OPERATION_CONFLICT`，不写入；
4. `expectedRevision` 过期 → `REVISION_CONFLICT`（`actualRevision=1`），不产生新修订/标记；
5. 非 `auto-*`、workspace/model 不一致、definition.modelId 不一致、未知字段 → `rejected`，不进入内核命令；
6. 无 draft 时 head 取 active published；
7. 有唯一 `auto-*` draft 时 head 优先 draft；
8. 多 `auto-*` draft → `INTERNAL_DRAFT_AMBIGUOUS`；
9. 无 draft 且无 active → `MODEL_HEAD_UNAVAILABLE`；
10. 模块可执行源码不含 `OntologyRepository`、`model_sync_intents`、`flushModelSync`、`postgres`、`publishModel`、`activateModel`。

测试 fake store 只在 `write=true` 事务提交时替换状态，因此被拒绝/冲突的命令不会留下修订或 operation marker。

## 3 设计取舍

- **只接受 `auto-*` 版本**：写入器是内部 draft 通道，不允许把普通用户版本当作内部目标；调用方传错版本会在内核调用前被拒绝。
- **要求 `workspaceId === modelId`**：Phase 5 的目标是工作区绑定模型；当前内部通道（识别采纳/登记）都写 `config.workspaceId`。这条约束防止误写其他 `modelId` 的 active 空间。
- **head 优先 draft**：与现有 `registrationContext()` 的 D7 顺序一致；唯一 draft 代表尚未发布的内部分支，active published 是其基线。
- **不实现跨存储对账代码**：Slice 2A 只提供 writer 与只读 head；PG applied 与内核 receipt 的对账规则写入 ADR，留到 2B 接入时实现。
- **不新增 feature flag**：本轮没有接线，因此不存在默认行为变化；2B 接入时再加默认关闭的开关。

## 4 未验证边界

- 未连接真实 Neo4j、未使用一次性数据库：CAS/并发、目录分页、operation marker 重放的真实行为仍以现有内核真库测试为准，本轮未新增真库证据。
- 未接入识别采纳/数据登记：`RecognitionKernelAdoption.adopt` 仍走 PG outbox；本轮 6/6 单测证明行为未变，但没有新的隔离 E2E。
- 未实现 PG 业务记录表/状态机：ADR 只定义 `pending/applied/conflict/failed/unknown` 与 receipt 对账；2B 需要决定复用现有表还是新增迁移。
- 未验证生产部署、固定实例写入或发布批次；本轮无迁移、无 `dev:restart`、无库操作。

## 5 下一轮（2B）入口

1. 识别采纳在默认关闭的 flag 后改为 `head → saveInternalDraft → PG 业务记录 applied`；flag 关闭保持 legacy。
2. 登记上下文改用 writer 的只读 head（内核 revision/digest），不再用 PG revision 做模型 CAS。
3. 对 `unknown` 先按 operationId 读内核 operation marker，再决定补记 applied 或重试；同一逻辑变更不换 key。
4. 在隔离一次性库 + 隔离 Neo4j namespace 上补真实证据，再讨论发布。
