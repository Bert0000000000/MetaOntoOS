
## 23. Addendum 2026-11-26T09:20+08:00 — A3 重复发布幂等性独立复签

触发：commit `01e4d38d fix(ontology): make republishing a published model idempotent`，3103/3104 已重启到该 revision。lead 要求独立复签 A3，并更新统计。运行态 currentRevision = runningRevision = `01e4d38d9eefc848eae588633642dcb9a503fd19`。

### 23.1 判定

**A3 PASS。** “显式发布 + 重复发布 `already:true`”已由运行态、代码、测试三层闭合：再次发布返回 200 committed/already/receipt revision=当前 revision；同 operationId 重放同结果；revision/digest/版本数/published 状态均不变。

### 23.2 独立运行态证据

目标 `acceptance-r6-f1-20261126000349@1`：复核前 published、revision=3、digest `7934e389d166a4227f861d0f6a51aafae578601ad8f2509ecc81e1f3cab20368`，目录中仅 1 条。独立重跑 `tools/probe-a3-republish.mjs`（本次 operationId `a3-republish-1795655929760`）：

| 检查 | 结果 |
| --- | --- |
| 复核前 published | true |
| 再次 publish | 200 `state=committed`、`already=true`、receipt `publishModel` rev3 |
| 同 operationId 重放 | 200 committed/already/receipt rev3 |
| revision / digest | 3→3 / `7934e389…` 不变 |
| 版本数 / 状态 | 1→1 / published 不变 |

### 23.3 代码与合约

- `backend/src/ontology-kernel/service.ts`：`publishModel` 对已发布版本返回 `already=true` 的 committed receipt，不再抛 `MODEL_IMMUTABLE`；不写新 revision、不移动 active 指针；`already` 随 operation record 持久化，重放返回同一结果。
- `backend/src/ontology-kernel/contracts.ts`、`frontend/.../contracts/ontology-kernel.ts`：`CommandResult` committed 增加可选 `already?:true`。
- `integrations/dsh-workbench/src/semantic-api-host.mjs`、`frontend/.../model-contract-validation.ts`：只允许 `publishModel` 带 `already`，且 `receipt.revision===expectedRevision`；伪造 revision+1、`already:false`、非 publishModel、多余字段均判 `unknown`。

### 23.4 测试

| 命令 | 结果 |
| --- | --- |
| `npx tsx --test --test-concurrency=1 tests/ontology-kernel-service.test.ts` | 13/13 pass |
| `node --test integrations/dsh-workbench/test/semantic-api-host.test.mjs` | 27/27 pass |
| `node --test frontend/packages/workbench/tests/ontology-kernel-http.test.mjs` | 14/14 pass |
| `npm run typecheck --prefix backend` | EXIT 0 |
| `npm run typecheck --prefix frontend/packages/workbench` | EXIT 0 |

### 23.5 时间线

| 时间（+08:00） | 事件 |
| --- | --- |
| 08:54:55 | commit `01e4d38d` |
| 09:18:13 | lead 请求独立复签；dev:status 显示 01e4d38d |
| 09:18:49 | 独立探针首次 verdict=true |
| 09:20 | 重跑（operationId `a3-republish-1795655929760`）+ 测试 + 双侧 typecheck |

### 23.6 统计、关闭与残余

- 53 项：**34 PASS / 19 PARTIAL / 0 BLOCKED / 0 FAIL**；blocking findings = 0。
- ACC-012 关闭为 PASS/非阻断。
- **口径纠正：** lead 目标 30/23 基于 §21 的 29/24；§22 已复签 A10/B2/C4/E4 至 33/20，A3 后为 **34/19**。
- D1 仍为 PARTIAL：partner v1.1 是环境纵切，证明执行/回执，不等于应用中心 authoring/form/task 全链路。
- F5 仍 PARTIAL（旧消费方过渡未演练），与 A3 无关。
- 总体验收仍不通过。
