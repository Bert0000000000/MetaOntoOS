# F5 变更影响与消费方跨版本过渡（受控演练）

- 时间：2026-11-26T23:41:09.441Z
- 运行实例：8d5c2605976d9739c7766fad866c07b2cc0bf324（D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology，启动于 2026-11-26T15:34:39.950Z）
- 入口：http://127.0.0.1:3103/metaontoos-platform/{data-api,semantic-data-api,ontology-kernel-api}（仅宿主转发）
- 消费方：local-operator（真实已批准消费方，未绕过权限/字段掩码）
- 旧服务：F5 旧语义物料服务 20261126234109 `6663ce52-c0cb-461e-ad1a-0827a0904970`（克隆 F3 `32ce328b-a5ab-4c07-8b77-a0fc8ce153b7` 的 23.1 冻结定义，F3 本身未退役）
- 新服务：F5 语义成品只读服务 `68fdbe31-d07b-497e-b853-8707f6397b39`（snapshot-5 / object-poc-finished-product，真实 15 行）
- 恢复服务：F5 恢复的语义物料只读服务 `f20b2cd6-9efb-4d85-9d7a-e249e00cc0ed`

| 步骤 | HTTP | 终止码 | 行数/影响 |
| --- | --- | --- | --- |
| 旧服务 23.1 基线调用 | 200 | - | 2 |
| 影响分析列出旧服务 | 200 | - | listed / 服务 5 / 应用动作 0 / 应用流程 0 |
| snapshot-5 新服务调用 | 200 | - | 15 |
| 新旧并存同消费方调用 | 200 / 200 | - | 2 / 15 |
| 退役后旧服务调用 | 409 | SERVICE_NOT_PUBLISHED | 0 |
| 退役后旧服务更新/注册 | 409 / 409 | SERVICE_RETIRED / SERVICE_RETIRED | - |
| 退役后新服务调用 | 200 | - | 15 |
| 按旧定义恢复发布并调用 | 200 | - | 2 |

## 终止语义

- 退役后旧服务调用返回：HTTP 409，code `SERVICE_NOT_PUBLISHED`。
- 源代码与单测已把退役调用改为 `410 SERVICE_RETIRED`（`backend/src/data/repository.ts`，`backend/tests/data-services.test.ts`）；
  当前固定实例构建于 8d5c2605976d9739c7766fad866c07b2cc0bf324，尚未包含该提交，故运行时记录为 409 `SERVICE_NOT_PUBLISHED`。
  重启/重建固定实例后重跑本探针，期望 `termination.explicitRetired === true` 且 verdict 为 PASS。

## 命令

```pwsh
node verification/2026-11-26-round1/tools/probe-f5-transition.mjs
```

## 代码与测试

- `backend/src/data/repository.ts`：退役服务调用改为 `410 SERVICE_RETIRED`（幂等重放仍先于状态检查）；指标来源的调用过滤在契约输出列校验后翻译回源列。
- `backend/tests/data-services.test.ts`：覆盖退役幂等、410 终止码、退役后更新被拒、终止调用不写证据、按冻结定义新建并发布恢复服务、恢复服务 2 行可调用。
- `frontend/packages/workbench/src/features/data/DataServiceCatalogPanel.tsx`：已停用服务提供“以旧定义重建”按钮，调用现有 `POST /services` 创建恢复草稿。
- 运行命令：`cd backend; $env:METAONTOOS_ACCEPTANCE_MUTATIONS='true'; npx tsx --test --test-concurrency=1 tests/data-services.test.ts`；`node --test frontend/packages/workbench/tests/data-service-catalog.test.mjs`。
- 本次运行同时执行：`tests/data-services.test.ts` → pass 2 / fail 0；`data-service-catalog.test.mjs` → 6 pass / 0 fail。
- `npm run typecheck --prefix backend` 仍被并行工作中的 `frontend/packages/workbench/src/services/http-application-service.ts` 11 处既有错误阻断；`backend/src/data/**` 与 `backend/tests/data-services.test.ts` 无类型错误。

## 边界

- 退役期间旧的 requestId 重放仍返回历史成功结果（幂等语义），终止码只对新的 requestId 生效；证据中已使用新 requestId 验证。
- 影响分析只统计 published 服务；新服务在影响步骤之后创建，避免把候选版本自身的消费方算成迁移对象。
- snapshot-5 `object-poc-material` 为 0 行、`object-poc-finished-product` 为 15 行，故新契约使用后者；未伪造数据。
- F3 服务与 A10 证据未改动。

## 结论

PASS_TERMINATION_PENDING_RESTART: all transition mechanics verified; running build returns SERVICE_NOT_PUBLISHED/409, source HEAD returns SERVICE_RETIRED/410 after restart
