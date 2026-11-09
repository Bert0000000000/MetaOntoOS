# Phase 5 Slice 3B 验证记录：数据登记 kernel-first + revision/CAS 闭环

日期：2026-11-10。分支：`feat/ontology-platform-phase5`。状态：**已实现、默认 legacy、未推送、未生产启用。**

## 1 范围

- 新增 kernel-first 数据登记执行器：先在内核 `saveModel` 追加/新建 `auto-*` draft，成功后才写 PG 登记回执与 task revision。
- `registrationContext` 显式区分 PostgreSQL workspace revision 与内核 model revision/version/digest。
- 登记输入新增 `modelDigest` / `workspaceRevision`；kernel-first 必填 digest，legacy 输入保持旧语义。
- 服务端环境变量 `METAONTOOS_DATA_REGISTRATION_CHANNEL`（默认 `legacy`，仅 `kernel-first` 启用新路径；其他值启动失败）。
- 复用 Slice 3A 的 `PostgresModelChangeLock`；不新增 PG 表/迁移。

## 2 实现文件

| 文件 | 内容 |
| --- | --- |
| `backend/src/data/kernel-first-registration.ts` | 执行器、通道选择、operationId/draft version、definition 投影、失败映射 |
| `backend/src/data/registration-contracts.ts` | 执行器 ↔ PostgreSQL 仓储端口与计划类型 |
| `backend/src/data/registration.ts` | 共享校验抽取；legacy 兼容；4 个 kernel-first 仓储方法 |
| `backend/src/ontology/repository.ts` | `registrationContext` 新增 workspace/kernel revision 字段；plan 事务可带 write 授权 |
| `backend/src/data/controller.ts`、`backend/src/app.ts` | 执行器接口与按环境变量装配；锁生命周期 |
| `frontend/packages/workbench/src/contracts/data.ts` | 登记输入/回执加性字段 |
| `frontend/packages/workbench/src/contracts/registration-context.ts`、`services/http-registration-context-service.ts` | 可选内核/PG revision 字段与严格校验 |
| `frontend/packages/workbench/src/features/data/DataRegistrationPanel.tsx` | 按通道发送/比较正确的 revision，并校验 digest |
| `integrations/dsh-workbench/src/data-api-host.mjs` | 宿主白名单接受可选 `modelDigest` / `workspaceRevision` |

## 3 revision / CAS 语义

| 字段 | 来源 | 用途 |
| --- | --- | --- |
| `registrationContext.revision` / `workspaceRevision` | PostgreSQL `workspaces.revision` | legacy 登记 CAS；业务元数据 |
| `registrationContext.modelRevision` | 内核 head（唯一 `auto-*` draft 优先，否则 active published） | kernel-first 登记 CAS |
| `registrationContext.modelVersion` / `modelDigest` | 内核 head definition | kernel-first CAS + 回执核对 |
| 输入 `modelRevision` | 由前端按上下文填写 | kernel-first = 内核 revision；legacy 旧输入 = PG revision |
| 输入 `modelDigest` | 内核 head digest | kernel-first 必填；legacy 忽略 |
| 输入 `workspaceRevision` | PG revision | 新前端同时发送；legacy 用它做 CAS，避免把内核 revision 当 PG revision |

冲突码：revision 不符 → `REVISION_CONFLICT`；digest 不符 → `MODEL_DIGEST_CONFLICT`；同 `requestId` 不同内容 → `IDEMPOTENCY_CONFLICT`；内核/存储结果未知 → `REGISTRATION_RESULT_UNKNOWN`（503）。

## 4 真实命令与结果

后端：

```bash
npm run typecheck --prefix backend
# 0 error

npx --prefix backend tsx --test --test-concurrency=1 backend/tests/data-registration-kernel-first.test.ts
# 16/16 pass

npm run test:ontology-kernel-platform --prefix backend
# 67/67 pass
```

隔离真库（真实 Neo4j namespace + `.local/scratch-db2.mjs` 一次性 PostgreSQL）：

```bash
METAONTOOS_NEO4J_ORIGIN=... METAONTOOS_NEO4J_USER=... METAONTOOS_NEO4J_PASSWORD=... \
METAONTOOS_NEO4J_NAMESPACE=p5-registration-e2e \
node .local/scratch-db2.mjs "npx --prefix backend tsx --test --test-concurrency=1 backend/tests/data-registration-kernel-first-channel.test.ts"
# 3/3 pass

METAONTOOS_NEO4J_NAMESPACE=p5-reg-context-e2e \
node .local/scratch-db2.mjs "npx --prefix backend tsx --test --test-concurrency=1 backend/tests/registration-context.test.ts"
# 4/4 pass
```

legacy 回归：

```bash
node .local/scratch-db2.mjs "cd backend && npx tsx --test --test-concurrency=1 tests/data-registration.test.ts"
# 7/7 pass
```

前端/宿主：

```bash
node --test frontend/packages/workbench/tests/*.test.mjs
# 698/698 pass

node --test integrations/dsh-workbench/test/data-api-host.test.mjs
# 40/40 pass

npm run typecheck --prefix integrations/dsh-workbench
# 0 error

npm run build --prefix frontend
# typecheck + vite build 通过
```

说明：`backend/tests/data-registration-browser.test.ts` 在本分支存在与本次改动无关的预存构建错误
（`http-ontology-service.ts` 不再导出 `createHttpOntologyServices`），未纳入本次回归；本次未修改该文件。

## 5 E2E 覆盖（`data-registration-kernel-first-channel.test.ts`）

- 单个 `auto-reg-*` draft，active 仍为 v22；PG snapshot/revision 不变、无 `objects`、无 `model_sync_intents`；task revision 只 +1；回执含 kernel version/revision/digest/receipt 与独立 `workspaceRevision`。
- 同 `requestId` 重放：无第二内核修订、无第二回执、task 不重复推进。
- 不同文件内容同 `requestId` → `IDEMPOTENCY_CONFLICT`；stale `modelRevision` → `REVISION_CONFLICT`；stale digest → `MODEL_DIGEST_CONFLICT`。
- 重复登记同一来源（同 provenance）→ no-op：不写内核 draft，回执指向当前 head revision，task 仍 +1。
- PG applied 失败 → `REGISTRATION_RESULT_UNKNOWN`；同 `requestId` 从内核 operation marker 恢复并补写，内核仍只有 1 个修订，`sections.source` 保留基线与登记来源。

## 6 未验证 / 遗留

- 生产启用、固定实例/宿主浏览器端到端、跨渠道（legacy 与 kernel-first 同时写同一工作区）未验证；迁移期应二选一。
- 锁只覆盖 kernel-first 采纳/登记；legacy `flushModelSync`、用户 `saveModel` 不参与串行化。
- 回执仍存放在 task payload 的 `registrations`（append-only），未新增独立表/迁移；与 ADR “PG 不保存模型内容”一致。
- `recoverKernelRegistration` 重新执行文件/数据集只读校验；若 PG applied 失败期间数据集被停用/删除，恢复会失败并要求人工核对（命令保持 unknown）。
