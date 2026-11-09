# Phase 5 Slice 2B：识别采纳接入 kernel-first（验证记录）

日期：2026-11-09。分支：`feat/ontology-platform-phase5`（基于 `97833d5a`，未推送、未合并 main）。

## 1 本轮结论

识别采纳已可切换到 kernel-first 内部写路径，但**默认仍是 legacy**，只有服务端环境变量显式启用：

```text
METAONTOOS_RECOGNITION_ADOPTION_CHANNEL=kernel-first
```

- 缺省、空串或 `legacy`：`RecognitionKernelAdoption`（PG outbox → `flushModelSync`）行为不变。
- `kernel-first`：`KernelFirstRecognitionAdoption`。
- 其他值：应用启动失败（不静默回退）。
- 浏览器/工作台/命令 payload 不能控制该开关；`backend/src/app.ts` 只在服务端装配时读取。

### 1.1 新路径顺序

1. PG 已 applied（`recognition_adoptions` 同 `(taskId, operationId)` + 决策 hash）→ 直接返回 receipt。
2. 内核 `saveModel` operation marker（同 operationId）已 committed → 只读重建业务回执并补写 PG applied，
   不二次写内核。
3. 校验 active published 的 `modelId` 与 `expectedModelRevision`（保留 legacy 语义）。
4. `InternalModelWriter.head` 取唯一 `auto-*` draft 或 active published 作为只读基准。
5. PG 只读事务读取 task/candidates/sources，复用 `kernelAdoptionSelections`、`adoptRecognitionCandidates`、
   `captureLocalSources`、`ensureFileBindings`、`validateLinkedData` 计算下一模型；
   `adoptedAt = task.updatedAt` 保证同 operationId 重放的命令 digest 稳定。
6. 再次 `head` 并逐项比较 `source/version/revision/digest`；变化 → `REVISION_CONFLICT`，任务不动。
7. 目标版本：已有 draft → 复用 version + `expectedRevision=draft.revision`；active published →
   `auto-kf-<sha256(operationId)[0..24]>` + `expectedRevision=0`。
8. `saveInternalDraft(operationId=采纳命令 operationId)`；只接受 `committed`。
9. committed 后才写 PG：immutable `recognition_adoptions`（kernel version/revision/digest/receipt，
   **不含模型内容**）+ task workflow；PG 失败 → 命令结果 `unknown`，同 operationId 重放走第 2 步。

不写 `workspaces.snapshot`、不写 `model_sync_intents`、不 flush、不 publish。

### 1.2 变更文件

| 文件 | 变更 |
| --- | --- |
| `backend/src/recognition/kernel-first-adoption.ts`（新增） | 执行器、通道开关、版本命名、sections 保真投影 |
| `backend/src/recognition/kernel-adoption-contracts.ts`（新增） | 执行器 ↔ PG 仓储端口 |
| `backend/src/recognition/repository.ts` | `planKernelAdoption` / `findKernelAdoption` / `recoverKernelAdoption` / `recordKernelAdoption`、无锁 task 读取、recovery 重建 |
| `backend/src/ontology/repository.ts` | `withRecognitionPlanTransaction`（只读、无引导/无锁）与 `withRecognitionRecordTransaction`（只写 receipt/task） |
| `backend/src/ontology-kernel/internal-model-writer.ts` | 新增 `active`、`committedOperation`；未改变 `head`/`saveInternalDraft` 语义 |
| `backend/src/app.ts` | 服务端通道选择；默认 legacy |
| `backend/tests/recognition-kernel-first-adoption.test.ts`（新增） | 执行器单测（fake writer/仓储） |
| `backend/tests/recognition-kernel-first-adoption-db.test.ts`（新增） | 隔离一次性库：plan 零写入、applied 无模型内容、幂等 |
| `backend/tests/ontology-kernel-platform-internal-writer.test.ts` | 新增 `active` / `committedOperation` 覆盖 |

## 2 真实执行结果

工作目录：`backend/`（npm script 以 backend 为 cwd）。

| 命令 | 结果 |
| --- | --- |
| `npm run typecheck --prefix backend` | 通过，0 error |
| `npx tsx --test --test-concurrency=1 tests/recognition-kernel-first-adoption.test.ts` | **14/14 pass** |
| `npx tsx --test --test-concurrency=1 tests/ontology-kernel-platform-internal-writer.test.ts` | **11/11 pass** |
| `npm run test:ontology-kernel-platform --prefix backend` | **67/67 pass** |
| `npx tsx --test --test-concurrency=1 tests/recognition-kernel-adoption.test.ts` | **6/6 pass**（legacy 未回归） |
| 既有 `recognition-kernel-adoption*` 五个文件 | **29 pass / 3 skip / 0 fail**（skip 为需要 `METAONTOOS_NEO4J_ORIGIN` + 一次性库的隔离用例） |
| `.local/scratch-db2.mjs` 隔离一次性库 + `recognition-kernel-first-adoption-db.test.ts` | **1/1 pass** |

隔离一次性库复现命令（在仓库根执行）：

```bash
node .local/scratch-db2.mjs "npx --prefix backend tsx --test --test-concurrency=1 backend/tests/recognition-kernel-first-adoption-db.test.ts"
```

该命令创建 `metaontoos_personal_ai_<hex>` 一次性库、应用迁移、运行测试、恢复私有配置并删除库；
未连接 Neo4j、未写固定 `postgres` 库。

### 2.1 单测覆盖

1. committed → 先写内核、后写 PG applied；
2. 已有唯一 draft → 复用 version，`expectedRevision=draft.revision`；
3. 内核 conflict/rejected/unknown → 不写 applied；
4. PG applied 失败 → `StoreOutcomeUnknown`；同 operationId 重放读内核 marker 补写，`saveInternalDraft` 只调用一次；
5. 已 applied 的 operationId 重放只查 PG，不触内核；
6. 同 operationId 不同候选 → `OPERATION_CONFLICT`；
7. head 在计划后变化 → `REVISION_CONFLICT`（`actualRevision`），不写；
8. active revision 变化 → 在计划前 `REVISION_CONFLICT`；
9. 稳定计划拒绝码（如 `TASK_STATE`）→ 内核 `rejected`；
10. workspace/model 不一致 → `MODEL_NOT_ACTIVE`，无任何读取；
11. 通道缺省 legacy、非法值启动失败；
12. `auto-kf-*` 版本确定、URL-safe；
13. 投影保留 `sections.source` 与未编辑 sections；
14. 执行器可执行源码不含 `persistRecognitionModel`/`writeModel`/`flushModelSync`/`model_sync_intents`/`publishModel`/`activateModel`。

### 2.2 隔离库覆盖

- 计划阶段：`workspaces.snapshot/revision` 不变，`model_sync_intents`/`objects`/`recognition_adoptions` 均为 0。
- applied：adoption receipt 含 `kernel.version/revision/receipt`，`snapshot` 只有 `updatedAt`、**无 model**；
  `workspaces` 不变、无 intent/objects；task 进入 workflow step 4 / completed，`targetModelRevision` 为内核 revision。
- 重放：同 operationId + 同 hash → 同 receipt，adoption 仍 1 行，task revision 不再推进；
  同 operationId + 不同 hash → `OPERATION_CONFLICT`。

## 3 与 legacy 行为差异

| 维度 | legacy（默认） | kernel-first（开关启用） |
| --- | --- | --- |
| 写入顺序 | PG snapshot + `model_sync_intents` → `flushModelSync` 镜像 | 内核 `saveModel` 先提交 → PG receipt |
| 模型权威 | PG snapshot 仍随 revision 更新 | PG 不保存模型内容，只存 kernel 指针/回执 |
| 幂等键 | `recognition_adoptions.request_id` + intent revision | 同一 operationId 同时是内核 operation marker 键 |
| 冲突语义 | 内核 active revision 检查 + 进程内串行 flush | 内核 operation marker + `expectedRevision` CAS + head 复核 |
| 任务推进 | `targetModelRevision = PG snapshot.revision` | `targetModelRevision = 内核 model revision` |
| 失败可见性 | `flushModelSync` failed 计数、intent 重试 | 命令 `unknown`；同 operationId 从内核 marker 恢复 |
| 发布 | 不发布 | 不发布 |

**未改变**：legacy 执行器、`OntologyRepository.writeModel/flushModelSync`、数据登记、前端命令契约、
发布命令与 `workspaceActive` 选择规则。默认装配仍走 legacy，生产行为不变。

## 4 回滚

1. 移除 `METAONTOOS_RECOGNITION_ADOPTION_CHANNEL` 或设为 `legacy`，重启服务 → 回到旧路径；无迁移。
2. 已写入的 `auto-*` draft、operation marker、`recognition_adoptions` receipt 不删除、不发布。
3. 回滚前核对 `RECONCILIATION_REQUIRED` 的 operationId；无法唯一识别已提交修订时人工审计内核目录，
   不得直接重放。

## 5 未验证与下一轮

- **真实 Neo4j E2E**：本轮未连接 Neo4j。单测用 fake store 覆盖 CAS/operation marker；隔离库只验证 PG 边界。
  下一轮在隔离 namespace（非 `metaontoos_local`）+ 一次性库上运行：
  `node .local/scratch-db2.mjs "METAONTOOS_NEO4J_ORIGIN=<isolated> METAONTOOS_NEO4J_NAMESPACE=p5-kf METAONTOOS_NEO4J_USER=<u> METAONTOOS_NEO4J_PASSWORD=<p> npx --prefix backend tsx --test --test-concurrency=1 backend/tests/recognition-kernel-first-adoption-channel.test.ts"`
  （需新增对应 E2E 文件；运行器只在隔离 namespace/workspace 内清理）。
- **并发 publish/activate 的真实时窗**：单测用 head 变化模拟；未做真实并发压测。
- **数据登记**：尚未接入 writer。
- **生产启用**：未部署、未改固定实例、未执行 `dev:restart`/`migrate:*`、未推送/合并 main。
