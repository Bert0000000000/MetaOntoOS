STATUS: DONE

# Addendum 18 — B6 运行时发布/回滚独立复核

- 日期：2026-11-26T10:46+08:00
- 触发：lead m03600；只读复核，未改产品代码、未重启、未提交、未合并；只写 `acceptance/**`。
- 运行态：`currentRevision=runningRevision=56bfd8f1a12f7dac72aa124fe897ba6569766922`；3103/3104 healthy。
- 结论：**B6 维持 PARTIAL**。读取新值子项 PASS；但“回滚可恢复上一生效版本”的证据实际是再次发布旧值（v8），没有恢复到 v6；统计维持 **38 PASS / 15 PARTIAL / 0 BLOCKED / 0 FAIL**，无 blocking，总体验收仍 **不通过**。

## 证据

- lead 侧：`b6-runtime-rollout/report.md`（140 行）、`result.json`（断言全 true；序列 111→113/v7→115/v8→116；page A 未刷新；page B/C 读回正确）、`final-check.json`（rev116/dsh8/effective false/draft true/runtime applied v8）、`run-b6.log`。
- 独立只读：`b6-recheck/verify-current.mjs` → `current-check.json`（2026-11-26T02:45:28Z）：shared rev125、dsh v8、effective mcp false、draft true、runtime applied v8/published v8/mcp false、UI 行 `禁用/禁用`、开关 `true`。当前 rev125 是 B6 之后其他验收写入；dsh 值与 B6 final-check 一致。
- 判定：`backend/src/shared/domain.ts:139` 无 rollback/revert 动作；`repository.ts:106-120` 的 `publishDshFlag` 只发布当前 draft；`domain.ts:187` 的 `dsh-publish` 只 `publish(s.dsh)`。B6 的“回滚”步骤是 save false + publish，生成新版本 v8，不是回到 v6。

## 验收边界

- 只验证 mcp 一个开关；未连接真实 MCP；未验证运行中会话逐项行为；未做进程重启；`/dsh-runtime` 是管理端投影。
- 若产品把“补偿发布”定义为回滚，需要契约明确“版本号前进、仅 effective 值恢复”，并补相应验收；当前 B6 原文“上一生效版本”不支持直接判 PASS。

## 产物

- `b6-recheck/verify-current.mjs`、`current-check.json`、`current-feature-row.png`、`verify-current.log`
- `addendum-18-b6-runtime/section-29.md`
- 已同步 `coverage.json`（B6 PARTIAL，证据更新）、`findings.json`（ACC-040 P2；ACC-039 解决）、`report.md` §0/§2/§8/§9 + §29。
