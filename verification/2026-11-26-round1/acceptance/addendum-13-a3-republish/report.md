STATUS: DONE

# A3 重复发布幂等性独立复签

复核时间：2026-11-26T09:20+08:00（Asia/Shanghai）
运行态：currentRevision = runningRevision = `01e4d38d9eefc848eae588633642dcb9a503fd19`；3103/3104 healthy；分支 `audit/round1-2026-11-26`。
边界：只读复核；仅写 `verification/2026-11-26-round1/acceptance/**`；未改产品代码、未提交、未合并、未重启。

## 0. 判定

**A3 PASS。** A3 原文“显式发布与重复发布 `already:true`”已由代码、测试、运行态三层证据闭合：

- 对已发布版本再次 `publishModel` 返回 200 `state=committed`、`already=true`、`receipt.kind=publishModel`、`receipt.revision` 等于当前已发布 revision；
- 同一 `operationId` 重放返回同样的 committed/already 结果；
- revision、digest、版本数、published 状态均不变；
- 宿主/前端合约只允许 `already` 出现在 `publishModel` 且 `receipt.revision===expectedRevision`，伪造/错位 receipt 被拒绝为 `unknown`。

统计：**34 PASS / 19 PARTIAL / 0 BLOCKED / 0 FAIL**；blocking findings = 0。总体验收仍为 **不通过**（F5、A11、C8、D4 等仍 PARTIAL）。

> 口径说明：lead 提供的目标 30/23 基于 §21 的 29/24；§22 已独立复签 A10/B2/C4/E4，统计为 33/20。A3 再升级后为 **34/19**，不是 30/23。D1 未因 A3 改变，仍为 **PARTIAL**。

## 1. 运行态证据

目标：`acceptance-r6-f1-20261126000349@1`，复核前 status=published、revision=3、digest=`7934e389d166a4227f861d0f6a51aafae578601ad8f2509ecc81e1f3cab20368`，目录中该 model/version 仅 1 条。

独立重跑 `verification/2026-11-26-round1/tools/probe-a3-republish.mjs`，结果写入 `acceptance/a3-republish/result.json`：

| 检查 | 结果 |
| --- | --- |
| 复核前已发布 | true |
| 再次 publish HTTP | 200 |
| 第一次再次发布 | `state=committed`、`already=true`、receipt `publishModel`/rev 3 |
| 同一 operationId 重放 | `state=committed`、`already=true`、receipt rev 3 |
| revision 不变 | true（3→3） |
| digest 不变 | true（`7934e389…`） |
| 版本数不变 | true（1→1） |
| 复核后仍 published | true |

本次独立 operationId：`a3-republish-1795655929760`。

## 2. 代码与合约

- `backend/src/ontology-kernel/service.ts`：`publishModel` 分支不再把已发布状态判为 `MODEL_IMMUTABLE`；`previous.status==='published'` 时返回 `receipt={kind:'publishModel',entityId,revision:previous.revision}` 并设置 `already=true`，不写 `saveModel`、不移动 active 指针；`already` 随 committed result 持久化到 operation record，重放返回同一 result。
- `backend/src/ontology-kernel/contracts.ts`：`CommandResult` committed 分支增加可选 `already?:true`。
- `integrations/dsh-workbench/src/semantic-api-host.mjs`：`validCommandResult` 允许 committed 带 `already`，但仅允许 `publishModel`；`already` 时要求 `receipt.revision===command.expectedRevision`（不是 expectedRevision+1）。
- `frontend/packages/workbench/src/services/model-contract-validation.ts`：同样只接受 `publishModel` 的 `already`，且 `receipt.revision===expectedRevision`。
- `frontend/packages/workbench/src/contracts/ontology-kernel.ts`：`ModelCommandResult` 同步可选 `already?:true`。

## 3. 测试

| 命令 | 结果 |
| --- | --- |
| `npx tsx --test --test-concurrency=1 tests/ontology-kernel-service.test.ts` | 13 tests / 13 pass / 0 fail |
| `node --test integrations/dsh-workbench/test/semantic-api-host.test.mjs` | 27 tests / 27 pass / 0 fail |
| `node --test frontend/packages/workbench/tests/ontology-kernel-http.test.mjs` | 14 tests / 14 pass / 0 fail |
| `npm run typecheck --prefix backend` | EXIT 0 |
| `npm run typecheck --prefix frontend/packages/workbench` | EXIT 0 |

新增后端用例断言：重复发布返回 `already:true`、模型记录与 active 指针不变、operation record 也保存 `already`。宿主/前端用例还覆盖 4 类坏 receipt：revision=expected+1、`already:false`、非 `publishModel`、多余字段，均判 `unknown`。

## 4. 时间线

| 时间（+08:00） | 事件 |
| --- | --- |
| 08:54:55 | commit `01e4d38d fix(ontology): make republishing a published model idempotent` |
| 09:18:13 | lead 请求独立复签；dev:status 显示 current/running 均为 `01e4d38d` |
| 09:18:49 | 独立探针首次运行，verdict=true |
| 09:20 | 独立重跑（本次 operationId `a3-republish-1795655929760`）、三组测试与双侧 typecheck |

## 5. 统计、关闭与残余

- 53 项：**34 PASS / 19 PARTIAL / 0 BLOCKED / 0 FAIL**；blocking findings = 0。
- ACC-012 关闭为 PASS/非阻断。
- A3 不再是非阻断证据缺口；D1 仍 PARTIAL（partner v1.1 环境纵切只证明运行态执行，不证明应用中心 authoring/form/task 完整链路）。
- F5 仍 PARTIAL：旧版本消费方过渡未演练；与本项无关。
- 总体验收仍为不通过，不因 A3 一个 PASS 改判。

## 6. 证据

- `a3-republish/result.json`（本次独立探针输出）
- `tools/probe-a3-republish.mjs`
- 后端/宿主/前端测试命令与日志见本报告 §3
- 报告 §23、`addendum-13-a3-republish/section-23.md`
