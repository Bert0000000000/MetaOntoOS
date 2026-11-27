## 31. Addendum 2026-11-26T11:30+08:00 — B6 dsh 配置回滚独立复签：PASS，统计 44/9

- 触发：lead m03821 + m03855；只读复核，未改产品代码、未重启、未提交、未合并；只写 `acceptance/**`。
- 产品实现：`bed84b76 feat(shared): allow rolling back dsh settings to previous effective version`（4 files, +22/−5）。
- 证据提交：`27fbe189 test(verification): prove dsh rollback restores previous effective version`（仅 `result.json` + `probe-b6-rollback.mjs`；工作树文件与提交内容 sha256 一致：`result.json` = `86276efb0a7d877a71d5cba4e2286b98b31aaf0e977a2e4ab7127c1fca92d8b6`）。
- 运行态：`currentRevision=27fbe18980da693e0346d5ac9652cb689e707986`（证据提交，不改产品代码）；`runningRevision=98324c5dbfef159ae7a5909b3925c3baf7067faf`；3103/3104 healthy。
- 结论：**B6 PASS**。A–G 统计由 **43 PASS / 10 PARTIAL** 更新为 **44 PASS / 9 PARTIAL / 0 BLOCKED / 0 FAIL**；无 blocking finding；总体验收仍 **不通过**。

### 31.1 证据与代码

- 结果：`acceptance/b6-rollback/result.json`（probedAt 2026-11-26T03:25:20Z–03:26:05Z；`verdict=true`；8 项 checks 全 true）。
- 探针：`verification/2026-11-26-round1/tools/probe-b6-rollback.mjs`。
- 版本链（result 为准，绝对版本号与 lead 口述不同）：
  - initial **v25**：effective `mcp=false`、draft `mcp=true`、`sessionLog=true`；
  - publish v26：`sessionLog=false`；
  - publish v27：`sessionLog=true`；
  - `dsh-rollback` → **v28**：effective 恢复 v26 内容（`sessionLog=false`），`previous.version=27`、`previous.flags` 为 v27 内容；runtime `appliedVersion=28`，新页面读回 v28/flag false；
  - 二次 `dsh-rollback` → **v29**：恢复 v27 内容（`sessionLog=true`）；
  - cleanup → **v30**：effective/draft 与 initial 完全一致，`matchesInitial=true`。
- 8 项 checks：`rollbackRestoresPrevious`、`rollbackUsesNewVersion`、`rollbackKeepsMonotonic`、`previousPointsAtReplacedVersion`、`runtimeApplied`、`runtimeFlagMatches`、`newSessionReadback`、`secondRollbackRestoresOtherVersion` 全 true。
- 代码：`backend/src/shared/domain.ts` 动作表新增 `dsh-rollback`；`dsh-publish` 保存 `previous={version,flags}`；`dsh-rollback` 以新的单调版本恢复 `previous.flags`，并把被替换的当前版本写入 `previous`；`frontend/.../SharedPage.tsx:77` 提供“回滚到上一生效版本”按钮，确认文案明确“以新的发布版本恢复上一生效内容，并同步到新会话”。
- 测试：`backend/tests/shared-domain.test.ts` 8/8 pass；`frontend/packages/workbench/tests/*.test.mjs` 741/741 pass（含 shared rollback UI/HTTP 测试）。

### 31.2 为什么可判 PASS

- B6 原文要求“配置生效后宿主/后端实际读取到新值；回滚可恢复上一生效版本”。本实现通过**显式 `dsh-rollback` 动作**把上一生效内容恢复为新的生效版本；`previous` 指针记录被替换版本，runtime 实际 applied 并在新会话读回；二次回滚可切回，cleanup 后内容恢复 initial。
- 版本号单调递增不等于“没有回滚”：这是配置审计的正常语义；UI 与 API 都明确“以新的发布版本恢复上一生效内容”。旧实现的问题是只有 `save+publish` 补偿发布、没有回滚动作和 `previous` 语义；本实现已补齐。
- 与 §29 的区别：§29 的证据没有 `dsh-rollback`，只是再次发布旧值；§31 的证据调用显式回滚命令并验证 `previous`、runtime、新会话、二次回滚。故 §29 的 B6 PARTIAL 被本节取代，历史保留。

### 31.3 版本号差异与边界

- lead m03821 口述 v14→v15/v16→v17→v18；实际 result 为 v25→v26/v27→v28→v29→cleanup v30。差异来自共享配置在并行验收活动中已推进；**相对语义完全一致**，以 result/探针为准，不按口述绝对数字判失败。
- 未做进程重启；未连接真实 MCP 服务器；未逐项验证运行中会话的即时行为；runtime 值来自 `/dsh-runtime` 投影。这些是边界，不影响本次“显式回滚恢复上一生效内容”的判定。
- cleanup v30 后未再次读取 runtime；result 中 runtime 读回针对回滚 v28。cleanup 的 effective/draft 已与 initial 一致。
- 一次 pre-probe 只读检查（03:25:19Z）实际捕获 initial v25（effective.mcp=false/draft.mcp=true），与 result initial 一致；其校验按旧 cleanup 版本硬编码而 verdict=false，未用作回滚证据，文件已移除。

### 31.4 统计与 finding

- B6 由 PARTIAL 升 **PASS**；ACC-040 关闭（PASS/非阻断）。
- A–G：**44 PASS / 9 PARTIAL / 0 BLOCKED / 0 FAIL**；无 blocking finding；总体验收仍 **不通过**（剩余 PARTIAL：A9、A11、C8、D1、D2、D3、D4、F4、F5）。
- 证据路径：`acceptance/b6-rollback/result.json`、`verification/2026-11-26-round1/tools/probe-b6-rollback.mjs`、`acceptance/addendum-20-b6-rollback/report.md`。
