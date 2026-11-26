## §34 Addendum 2026-11-26T12:52+08:00 — A9 来源/批次/运行追溯升 PASS

- **触发**：提交 `2e72fad0 feat(data): expose stable batch identity on materialized objects`；`currentRevision=runningRevision=2e72fad0`，3103/3104 healthy。
- **运行态**：独立重跑 `tools/probe-a9-batch.mjs`（2026-11-26T04:47:29Z）→ 200，5/5 对象 `source.batchId=55fab8ca9001f0e249ef253602c0aba4`，同时 `mappingRunId=669e7554…`、`planDigest=771616c8…`、`inputDigest=e8563519…` 一致。
- **实现**：`validation.ts` 的 `sourceBatchId` 由 `mappingRunId+planDigest+inputDigest` 确定性派生 32 位；`data-mapping/service.ts` 对新批次写入 `source.batchId`；`source-import.ts` 校验显式批次内每个对象 `batchId` 一致，否则 `INVALID_SOURCE`；`service.ts` 对旧对象读取时按同一公式派生，不改写历史对象。
- **新批次持久化独立验证**：`a9-batch/verify-batch-persist.ts`（EXIT 0）显式 batch `b×32` → committed，落库对象读回 `source.batchId=b×32`；错批 `c×32` → `INVALID_SOURCE` 且未落库。`data-mapping-kernel.test.ts` 独立重跑 **3/3 pass**。
- **判定**：**A9 PASS**。旧对象派生稳定（依赖三个已持久化字段），新批次持久化有代码 + harness + 单测；ACC-005 关闭 PASS。ACC-003 仍 PARTIAL，缺口仅“多类型/关系覆盖”，批次已闭环。
- **统计**：**47 PASS / 6 PARTIAL / 0 BLOCKED / 0 FAIL**；剩余 PARTIAL：D1、D2、D3、D4、F4、F5；无 blocking finding；总体仍 **不通过**。
- **边界**：135 个旧对象未重新物化，`batchId` 是读取层派生而非历史存储；A9 只要求 source/batch/run 可追溯，多类型/关系覆盖仍属 ACC-003/F2。
