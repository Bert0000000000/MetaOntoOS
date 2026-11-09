# Phase 5 Slice 2C：kernel-first 识别采纳的真实 Neo4j + 一次性 PostgreSQL E2E（验证记录）

日期：2026-11-10。分支：`feat/ontology-platform-phase5`（基于 Slice 2B 提交 `77d8049e`；未推送、未合并 main）。
本轮只新增隔离 E2E 与验证记录，**不改变默认 legacy、不写固定实例库/生产、不发布**。

## 1 本轮结论

新增 `backend/tests/recognition-kernel-first-adoption-channel.test.ts`，在**真实 Neo4j（隔离 namespace `p5-kf-slice2c`，非 `metaontoos_local`）+ `.local/scratch-db2.mjs` 创建的一次性 PostgreSQL**上跑通 5 个场景：

| 场景 | 断言 | 结果 |
| --- | --- | --- |
| 主采纳 | 恰好一个 `auto-kf-*` draft；active 仍为 v22；PG 无模型快照/无 `model_sync_intents`/无 objects；receipt 含 kernel version/revision/digest/receipt；同 operationId 重放不产生第二修订；不同 payload → `OPERATION_CONFLICT` | ✅ |
| 并发不同 operationId（唯一 draft head） | 两个采纳在同一 draft revision 上计划，只有一个提交、另一个 `REVISION_CONFLICT`；draft 只 +1 个修订；只写一条 receipt、只推进一个 task | ✅ |
| 与 publish 并发 | 计划窗口内执行真实 `publishModel`；采纳 `REVISION_CONFLICT`，不写 operation/receipt；active 只由显式 publish 移动 | ✅ |
| 与 activate 并发 | 计划窗口内执行真实 `activateModel`；采纳 `REVISION_CONFLICT`（`actualRevision=21`），不写 operation/receipt；active 只由显式 activate 移动 | ✅ |
| PG applied 失败恢复 | 内核已提交但 PG applied 失败 → 命令 `unknown`；内核修订数仍为 1；同 operationId 重放从内核 operation marker 恢复并补写 receipt，不二次写内核；`sections.source` 无损 | ✅ |

真实结果：**E2E 5/5 pass**；`npm run typecheck --prefix backend` **0 error**；既有 legacy 采纳 + Slice 2B 单测 + 内部写入器 **31/31**；kernel platform **67/67**。

**已确认的实现边界（未修复，本轮只记录）：** 当两个采纳**同时从 active-published head 新建版本**（尚无 `auto-*` draft、operationId 不同）时，现有实现可能各写一个 `auto-kf-*` draft 并都成功。上面“只有一个成功”的并发断言成立的前提是**已有唯一 `auto-*` draft head**（采纳的稳定态）。证据与影响见 §4。

## 2 真实命令与环境

工作目录：仓库根。Neo4j 连接值从私有运行配置
`D:/Hermes/Runtime/MetaOntoOS/development/backend-config.json` 的 `ontologyKernel` 读取，
不打印、不落仓库；namespace 强制使用非固定的 `p5-kf-slice2c`：

```bash
eval "$(node -e '...读取私有 backend-config.json 的 ontologyKernel，导出
  METAONTOOS_NEO4J_ORIGIN / _USER / _PASSWORD...')"
METAONTOOS_NEO4J_NAMESPACE=p5-kf-slice2c node .local/scratch-db2.mjs \
  "npx --prefix backend tsx --test --test-concurrency=1 backend/tests/recognition-kernel-first-adoption-channel.test.ts"
```

- 一次性库由 `.local/scratch-db2.mjs` 在 `127.0.0.1:56422` 创建 `metaontoos_personal_ai_<hex>`、应用迁移、运行后恢复私有配置并删除；本轮所有测试结束后 `backend/.local/runtime-config.json` 已回到 `/postgres`。
- Neo4j 每个场景使用随机 workspace（`p5-kf-<label>-<hex>`），finally 内按 `namespace + workspaceId` 删除节点；干净运行结束后 namespace `p5-kf-slice2c` 的节点数为 **0**。
- 未执行 `dev:restart`/`migrate:*`、未写固定 `local-ontology` 工作区、未触碰生产。

## 3 真实执行结果

| 命令 | 结果 |
| --- | --- |
| `npm run typecheck --prefix backend` | **0 error** |
| `.local/scratch-db2.mjs` + `recognition-kernel-first-adoption-channel.test.ts` | **5/5 pass**（4.6s，隔离 Neo4j + 一次性 PG） |
| `npx --prefix backend tsx --test --test-concurrency=1 backend/tests/recognition-kernel-adoption.test.ts backend/tests/recognition-kernel-first-adoption.test.ts backend/tests/ontology-kernel-platform-internal-writer.test.ts` | **31/31 pass**（legacy 采纳未回归） |
| `npm run test:ontology-kernel-platform --prefix backend` | **67/67 pass** |

测试内部通过生产执行器链路：`OntologyKernelService.execute(adoptRecognitionCandidates)` →
`KernelFirstRecognitionAdoption.adopt` → 内核 `saveModel` / PG receipt。写入器、CAS、operation marker
均为真实 `Neo4jKernelStore`；PG 读写为真实 `RecognitionRepository`。

### 3.1 关键断言细节

- **主采纳**：draft `version = auto-kf-<sha256(operationId)[0..24]>`、`status=draft`、`revision=1`；
  `definition.objectTypes.length=2`；`sections.source.working.objects` 同时含基线 `object-a` 与采纳对象；
  active version 仍为 `22`；内核 operation marker 的 `principalId=alice`、`receipt.kind=saveModel`。
  `recognition_adoptions.result.snapshot.model === undefined`，`result.kernel` 与 draft 的
  version/revision/digest/receipt 一致；task `workflow.step=4`、`status=completed`、
  `targetModelRevision=1`。重放返回完全相同的 receipt，draft 未出现 revision 2。
- **并发不同 operationId**：在 `reader.plan` 之后用屏障强制两个执行同时进入提交阶段（否则
  `Promise.all` 可能顺序执行、后者读取新 head 而合法追加）。结果一个 `committed`、一个
  `REVISION_CONFLICT`；draft revision 1→2；两个 operationId 只有一条 receipt、只有对应 task 推进。
- **publish / activate 并发**：通过注入的读端口在**只读计划完成后、head 复核之前**执行真实的
  `publishModel` / `activateModel`；采纳的第二次 head 读取发现 `source/version/revision/digest` 变化，
  返回 `REVISION_CONFLICT`。断言采纳没有写内核 operation、没有写 PG receipt、task 未推进，active
  只等于显式发布/激活的版本。
- **PG applied 失败**：注入 records 端口在第一次 `recordApplied` 抛错；命令返回 `unknown`，
  内核已有 1 个修订、PG 无 receipt、task 未推进。同一 operationId 重放走
  `committedOperation`（按 operation marker 的 command digest 唯一定位修订）→ `recover` → 补写
  receipt；内核仍 1 个修订，`sections.source` 保留基线对象与采纳对象。

## 4 已确认边界：从 active-published 同时新建 draft

单测（fake writer）与 ADR §7.3 描述“同一 head 上后写者因 `expectedRevision` CAS 冲突”。本轮用
真实 Neo4j 探针（`.local/probe-kf-active-race.ts`，非产品代码）验证了**没有既有 draft head** 的
极端同时窗口：

```text
results: [{"state":"committed"},{"state":"committed"}]
autos:   [["auto-kf-6c88db7b685f587fe68e0a50", 1, "draft"],
          ["auto-kf-876d20f08aaf75c3e36ada48", 1, "draft"]]
```

原因：目标版本由 `kernelAdoptionDraftVersion(operationId)` 派生，两个不同 operationId 得到两个不同
version；内核 CAS 是 `(modelId, version)` 维度，二者都以 `expectedRevision=0` 通过。head 复核只能
拦住“在各自写之前已观察到变化”的情况；若两次复核都早于任一写入，就会产生两个 `auto-*` draft。
后续 `InternalModelWriter.head` 会因多 draft 返回 `INTERNAL_DRAFT_AMBIGUOUS`。

影响与建议：

- 本轮按任务要求在**唯一 `auto-*` draft head**（真实运行的稳定态）上证明“并发不同 operationId
  只有一个成功”；该断言不覆盖上述新建窗口。
- 未在 Slice 2C 修改生产语义（只加测试/文档）。建议 Slice 3 收紧：新 draft 使用 workspace 级固定
  target（而非按 operationId），或在 `saveModel` 内增加“该 model 无其他 draft”的唯一性前置条件，
  使两个新版本在同一 CAS 维度冲突。修复前不要把“并发新建 draft 唯一”写成已验证。

## 5 未验证

- publish/activate 并发使用确定性插入点（真实内核命令），未做 OS 级随机时序压测。
- 数据登记尚未接入 kernel-first writer。
- 未启用 `METAONTOOS_RECOGNITION_ADOPTION_CHANNEL=kernel-first` 的固定实例/生产部署；默认仍是 legacy。
- 未推送、未合并 main、未发布。

## 6 回滚

无需数据迁移：移除/关闭 `METAONTOOS_RECOGNITION_ADOPTION_CHANNEL` 即回到 legacy。已写入的
`auto-*` draft、内核 operation marker 与 `recognition_adoptions` receipt 不删除、不发布。
