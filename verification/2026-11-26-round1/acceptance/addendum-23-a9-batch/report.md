# Addendum 23 — A9 来源/批次/运行追溯复核（2026-11-26T12:52+08:00）

STATUS: DONE

## 结论

- **A9 = PASS**：运行态对象 source 现含稳定 `batchId`；旧对象由 `mappingRunId + planDigest + inputDigest` 确定性派生，新批次持久化写入并在导入层校验。
- ACC-005 关闭 PASS；ACC-003 仍 PARTIAL，但缺口收窄为“多类型/关系覆盖”，批次缺口已关闭。
- 统计：**47 PASS / 6 PARTIAL / 0 BLOCKED / 0 FAIL**；剩余 PARTIAL：D1、D2、D3、D4、F4、F5；无 blocking finding；总体仍 **不通过**。

## 运行态

- `currentRevision=runningRevision=2e72fad093cf765c2546a0afbc98b437e5f9dcaa`；3103/3104 healthy。
- 独立重跑 `tools/probe-a9-batch.mjs`（2026-11-26T04:47:29Z，status 200，5 objects，verdict true）：5/5 对象均有 `source.batchId`，均为 `55fab8ca9001f0e249ef253602c0aba4`；同时 `mappingRunId=669e7554-b7be-4644-b129-4701c18c5714`、`planDigest=771616c8…`、`inputDigest=e8563519…` 一致。

## 产品实现

- `backend/src/ontology-kernel/validation.ts`：`sourceBatchId({mappingRunId,planDigest,inputDigest}) = canonicalDigest(...).slice(0,32)`。
- `backend/src/ontology-kernel/contracts.ts` / `frontend/.../contracts/semantic-data.ts`：source 契约新增可选 `batchId`。
- `backend/src/data-mapping/service.ts`：新批次计算 `batchId`，写入每个物化对象的 `source.batchId`，并随 `SourceBatch` 传给内核。
- `backend/src/ontology-kernel/source-import.ts`：批次显式带 `batchId` 时，逐对象校验 `source.batchId` 一致，否则 `INVALID_SOURCE`。
- `backend/src/ontology-kernel/service.ts`：旧对象读取时若无 `batchId`，按同一公式从已存在的 `mappingRunId/planDigest/inputDigest` 派生，不改写旧对象。

## 独立验证

1. 运行态 probe：5/5 旧对象派生 batch 一致，见上。
2. 新批次持久化独立 harness：`a9-batch/verify-batch-persist.ts`（EXIT 0）—
   - `SourceImportService.apply` 显式 batch `b×32` → committed；
   - 落库对象 `source.batchId` 读回为 `bbbb…`、`mappingRunId=batch-run`；
   - 对象使用 `c×32` 的错批 batch → `INVALID_SOURCE`，未落库。
   日志 `a9-batch/verify-batch-persist.log`。
3. `npx tsx --test --test-concurrency=1 tests/data-mapping-kernel.test.ts` → **3/3 pass**（含显式 batch 提交/错批拒绝、旧对象派生 32 位 batchId）。
4. `git show 2e72fad0` 代码核对与上述实现一致；未改产品代码。

## 边界

- 135 个旧对象在引入显式批次字段前物化，`batchId` 是读取层稳定派生，不是历史存储字段；其可追溯性依赖 `mappingRunId/planDigest/inputDigest` 三者未变，三者均持久化。
- 本轮未重新物化 135 个对象（避免改写演示对象 revision）；新批次持久化由代码 + 独立 harness + 单测证明，不是新生产批次运行态。
- A9 只要求 source/batch/run 可追溯；未要求多类型/多关系覆盖。多类型/关系仍留在 ACC-003/F2 范围。
