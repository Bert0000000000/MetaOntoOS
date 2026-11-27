## 29. Addendum 2026-11-26T10:46+08:00 — B6 运行时发布/回滚独立复核：读取新值 PASS，但“回滚到上一生效版本”证据不足，B6 仍 PARTIAL

- 触发：lead m03600；只读复核，未改产品代码、未重启、未提交、未合并；仅写 `acceptance/**`。
- 运行态：`npm run dev:status --silent` → `currentRevision=runningRevision=56bfd8f1a12f7dac72aa124fe897ba6569766922`；3103/3104 healthy；分支 `audit/round1-2026-11-26`。
- 独立当前态只读采集（`acceptance/b6-recheck/verify-current.mjs` → `current-check.json`，2026-11-26T02:45:28Z）：shared revision `125`，`dsh.version=8`，`effective.mcp=false`，`draft.mcp=true`，runtime `status=applied`、published/applied `8`、`flags.mcp=false`；UI 行 “MCP 服务与工具 / 工具与访问 / 禁用 / 禁用”，草稿开关 `aria-checked=true`。当前 revision 125 是 B6 之后其他验收活动继续写入所致；B6 自身序列为 111→116，最终 dsh 值与 B6 `final-check.json`（rev116）逐项一致，故不把 revision 数值变化误判为 B6 失败。

### 29.1 证据核对

- `b6-runtime-rollout/result.json`：`feature=mcp`、`status=PASS`、`errors=0`；步骤 111 初始 → save 112 → publish 113/v7 → runtime applied v7（02:34:43Z）→ 新页面 B → save 114 → publish 115/v8 → applied v8（02:34:58Z）→ 新页面 C → final save 116。
- 断言全部为 true：初始仅 mcp 草稿与生效不同、发布 v7 仅 mcp 生效不同、page A 未刷新/未重载、page B/C 的 state/effective/runtime/UI 均正确、回滚后 effective 差异为空、最终 effective/draft 与初始一致、version 增量为 2。
- `b6-runtime-rollout/final-check.json`（02:35:55Z）：rev116、dshVersion 8、effectiveMcp false、draftMcp true、runtime applied v8/published v8/mcp false、UI cells `禁用/禁用`、开关 `true`；页面显示“草稿尚未发布”。
- `b6-runtime-rollout/report.md` 的边界声明与证据一致：只验证 mcp 一个开关；未连接真实 MCP；未验证运行中会话的即时行为；runtime 值来自 `/dsh-runtime` 投影；并发活动使预检 revision 104→111，主实验 111→116 可被 5 条命令解释。

### 29.2 子项判定

| B6 子句 | 判定 | 依据 / 缺口 |
| --- | --- | --- |
| 配置生效后宿主/后端实际读取新值，不只是 UI | **PASS** | publish v7 后 `/dsh-runtime` applied v7，新页面 B 读到 v7/effective true/UI 允许；publish v8 后 applied v8，新页面 C 读到 v8/false/UI 禁用；既有页面 A 未被强制刷新 |
| 回滚可恢复上一生效版本 | **未满足** | 所谓“回滚”实际是 `dsh-save mcp=false` + `dsh-publish` 生成 **v8**（步骤 114/115），不是回退到初始生效版本 **v6**；最终 `dsh.version=8`、shared revision 116；`result.recovery.actions=[]`，没有调用任何回滚命令 |
| 其他 flag 不被顺带改变 | PASS | 发布 v7 effective 仅 mcp 一个差异；回滚后 effective 差异为空；10 个其他 flag 与初始一致 |

### 29.3 为什么不能把 B6 改 PASS

- 验收原文（`criteria-snapshot.md` B6）是“配置生效后宿主/后端实际读取到新值（不是只改 UI 状态）；回滚可恢复上一生效版本”。前半句已满足；后半句的“上一生效版本”是 v6，而证据最终仍是 v8，只是把 v8 的 effective 值设回 false。
- 共享配置动作集 `backend/src/shared/domain.ts:139` 只有 `dsh-save` / `dsh-publish` 等，没有 rollback/revert 动作；`backend/src/shared/repository.ts:106-120` 的 `publishDshFlag` 只是把当前 draft 发布成新 effective，`domain.ts:187` 的 `dsh-publish` 调用 `publish(s.dsh)`。B6 脚本没有走“恢复历史版本”的路径。
- 因此证据证明的是“再次发布旧值可把 effective 值恢复”，不是“回滚到上一生效版本”。若产品明确把“补偿发布”定义为回滚，需要把该语义写入产品契约，并明确版本号会前进；当前验收按原文不能判 PASS。
- 另：B6 没有进程重启，也没有真实 MCP 连接/运行中会话逐项比对；这些是边界，不单独构成失败，但也不能用来补足“上一生效版本”缺口。

### 29.4 统计与 finding

- B6 维持 **PARTIAL**；A–G 统计不变 **38 PASS / 15 PARTIAL / 0 BLOCKED / 0 FAIL**；无 blocking finding；总体验收仍 **不通过**。
- 新增 **ACC-040（P2，非阻断）**：B6 的“回滚”是再次发布旧值（v8），未恢复上一生效版本（v6）；需产品定义/实现真正的版本回滚或明确补偿发布语义并补验收。
- **ACC-039 已解决**：G6 于 §28 已独立复核升 PASS，先前“G6 机器证据 pass=false”记录保留为历史，不再作为当前结论。
- 证据：`acceptance/b6-recheck/current-check.json`、`current-feature-row.png`、`verify-current.mjs`、`verify-current.log`；lead 侧 `b6-runtime-rollout/{report.md,result.json,final-check.json,run-b6.log}`。
