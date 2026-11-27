# A9 来源/批次/运行追溯 — 运行态证据

时间：2026-11-26 12:43（北京时间）
运行态：3103/3104 healthy；HEAD `d55c73d6`（产品改动未提交）

## 实现

- `backend/src/ontology-kernel/contracts.ts`：`SourceRef` 增加可选 `batchId`。
- `backend/src/ontology-kernel/validation.ts`：`sourceBatchId({mappingRunId,planDigest,inputDigest})`，返回 32 位稳定批次指纹。
- `backend/src/data-mapping/service.ts`：物化批次计算 `batchId`，写入每个对象的 `source.batchId`，并随 `SourceBatch` 传给内核。
- `backend/src/ontology-kernel/source-import.ts`：显式 `batchId` 存在时，校验每个对象的 `source.batchId` 与批次一致，否则 `INVALID_SOURCE`。
- `backend/src/ontology-kernel/service.ts`：读取旧对象时，若历史 `source` 尚无 `batchId`，按同一公式从 `mappingRunId/planDigest/inputDigest` 派生后返回；这是向后兼容投影，不改写已存对象。

## 运行态

`tools/probe-a9-batch.mjs` 经 `/metaontoos-platform/semantic-data-api` 读取
`local-ontology@23.1` / `object-poc-material` 的前 5 个对象：

- 5/5 对象都有 `source.batchId`（32 位 hex）；
- `batchId` 均为 `55fab8ca9001f0e249ef253602c0aba4`；
- 每个对象同时带 `mappingRunId=669e7554-b7be-4644-b129-4701c18c5714`、
  `planDigest=771616c8…`、`inputDigest=e8563519…`。

`acceptance/a9-batch/result.json` 的 `verdict=true`。

## 边界

- 本轮运行态的 135 个对象在引入显式批次字段前物化，`batchId` 由读取层从已有
  `mappingRunId/planDigest/inputDigest` 稳定派生；新批次会持久化该字段。
- 当前 135 个对象仍是单一对象类型 `object-poc-material`；A9 原文只要求
  source/batch/run 可追溯，未要求多类型演练。
- 运行态未重新物化，避免改写演示对象 revision；新批次持久化路径由
  `data-mapping-kernel.test.ts` 的显式 batchId 用例覆盖。
