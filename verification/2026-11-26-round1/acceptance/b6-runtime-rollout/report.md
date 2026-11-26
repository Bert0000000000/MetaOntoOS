# B6 运行态发布 / 回滚验收报告

- 结论：**PASS**
- 时间：2026-11-26 10:34:32 – 10:35:05（Asia/Shanghai，UTC 02:34–02:35）
- 仓库：`D:\Hermes\Workspace\10_Projects\MetaPlatform-Ontology`
- 分支：`audit/round1-2026-11-26`，HEAD `56bfd8f1a12f`
- 实例：工作台 `http://127.0.0.1:3103`，API `http://127.0.0.1:3104`；未重启、未迁移、未改产品代码、未提交。

## 1. 开关选择与初始状态

选择开关：**`mcp`（MCP 服务与工具）**。任务允许 `sessionLog` 或 `mcp`；未触碰 `tool`、`webFetch`。

进入实验时共享配置的实际状态（2026-11-26T02:34:33Z）：

| 字段 | 初始值 |
| --- | --- |
| shared revision | `111` |
| `dsh.version` | `6` |
| `dsh.effective.mcp` | `false` |
| `dsh.draft.mcp` | `true` |
| 其他 10 个 flag | `goal/plan/shell/webFetch/webSearch/fileEditing/backgroundJobs=true`；`subagents/sessionLog=false`；`agentTeams=true` |
| runtime | `status=applied`，published/applied=`6`，`flags.mcp=false` |

`draft` 与 `effective` 的唯一差异是 `mcp`，且该差异在实验前已存在。选择 `mcp` 的原因是：`dsh-save mcp=true` 只把已有草稿值固化，`dsh-publish` 只会改变 `mcp` 一个 effective flag，不会顺带发布其他未发布的草稿；若改用 `sessionLog`，会把预置的 `mcp` 草稿一并发布，无法满足“只变一个开关”的验证目标。

> 说明：10:27Z 的只读预检看到 revision=`104`；10:34Z 实验开始时为 `111`，是期间其他并发验收活动造成的推进。实验自身的 5 条命令严格对应 revision `111→112→113→114→115→116`，期间没有其他 revision 插入。

## 2. 版本与操作序列

| 步骤 | 操作 | revision | `dsh.version` | effective `mcp` | runtime |
| --- | --- | --- | --- | --- | --- |
| 0 | 初始快照 | 111 | 6 | false | applied v6, false |
| 1 | `dsh-save {id:"mcp",enabled:true}` | 112 | 6 | false（只改 draft） | — |
| 2 | `dsh-publish {}` | 113 | 7 | **true** | applying |
| 3 | 轮询 `/dsh-runtime` | — | 7 | true | **applied v7**（02:34:43Z） |
| 4 | 新页面 B 读回 | 113 | 7 | true | applied v7 |
| 5 | `dsh-save {id:"mcp",enabled:false}` | 114 | 7 / draft false | true | — |
| 6 | `dsh-publish {}` | 115 | 8 | **false** | applying |
| 7 | 轮询 `/dsh-runtime` | — | 8 | false | **applied v8**（02:34:58Z） |
| 8 | 新页面 C 读回 | 115 | 8 | false | applied v8 |
| 9 | `dsh-save {id:"mcp",enabled:true}`（恢复初始 draft） | 116 | 8 | false | applied v8 |

发布 v7 时 `effective` 相对初始只有 `mcp` 一个差异；发布 v8 时相对初始差异为空。两次 publish 分别把 `dsh.version` 从 6 推进到 7、8；最后恢复草稿 `mcp=true`，不产生第三次 publish。

最终状态（独立只读复核 `verify-final.mjs`，2026-11-26T02:36Z）：

- shared revision `116`，`dsh.version=8`
- `effective.mcp=false`，`draft.mcp=true`
- 其余 10 个 flag 与初始完全一致
- runtime `status=applied`，published/applied=`8`，`flags.mcp=false`
- `draft`/`effective` 与初始逐项 deep-equal：**true / true**

## 3. 新会话读回证据

### 3.1 发布后新页面 B（mcp=true）

- 新页面：`page.timeOrigin=1795660483958`，晚于发布/应用时间；URL `http://127.0.0.1:3103/workbench`。
- `/shared-api/state`：`dsh.version=7`，`effective.mcp=true`。
- `/dsh-runtime`：`status=applied`，`appliedVersion=7`，`flags.mcp=true`。
- UI `共享配置 → dsh 功能开关` 的 `MCP 服务与工具` 行：**已发布值=允许 / 实例应用值=允许**，草稿开关 `aria-checked=true`。
- 截图 `page-b-new-session-mcp-on.png` 记录了“版本 v7 / 实例应用版本 v7 / 已应用”；行 DOM 文本与单元格值保存在 `result.json` 的 `snapshots.pageBUi`。

### 3.2 回滚后新页面 C（mcp=false）

- 新页面：`page.timeOrigin=1795660498338`，晚于回滚/应用时间。
- `/shared-api/state`：`dsh.version=8`，`effective.mcp=false`。
- `/dsh-runtime`：`status=applied`，`appliedVersion=8`，`flags.mcp=false`。
- UI 同一行：**已发布值=禁用 / 实例应用值=禁用**，草稿开关 `aria-checked=false`。
- 截图 `page-c-new-session-rollback.png` 记录了 v8 已应用；行 DOM 文本保存在 `result.json` 的 `snapshots.pageCUi`。

### 3.3 既有页面未被强制切换

页面 A 在发布前写入 `window.__b6Marker`（token `58aad539-1dce-4440-a2c9-b28b57e8010d`，`timeOrigin=1795660441682.5`），并回到平台首页。发布后复核：

- marker token / marker 时间 / `performance.timeOrigin` / URL 全部未变；
- `performance.getEntriesByType("navigation").length` 仍为 1；
- 发布后主 frame `framenavigated` 次数 = 0。

即 `scope:new-sessions` 的行为符合界面提示：新页面 B/C 读到新值，既有页面 A 未被强制刷新或重载。

## 4. 最终页面状态截图

`final-feature-row.png`（独立复核时截取）展示最终行：

- `MCP 服务与工具`：已发布值 **禁用**，实例应用值 **禁用**，草稿开关 **开启**；
- 页面顶部的实例应用状态为 v8 / v8，且 `草稿尚未发布`。

![最终 MCP 行](final-feature-row.png)

## 5. 产物与复现

产物目录：`verification/2026-11-26-round1/acceptance/b6-runtime-rollout/`

| 文件 | 说明 |
| --- | --- |
| `preflight.json` / `preflight.png` | 实验前只读预检（revision 104 时点） |
| `probe-state.mjs` | 只读状态采集脚本 |
| `run-b6.mjs` | 发布、回滚、恢复、新页面读回脚本（含 finally 恢复） |
| `run-b6.log` | 运行日志 |
| `result.json` | 全量证据：初始/发布/回滚/最终快照、UI 行、页面身份、断言、恢复结果 |
| `page-a-before-publish.png` | 页面 A 发布前 |
| `page-a-after-publish.png` | 页面 A 发布后（未刷新） |
| `page-b-new-session-mcp-on.png` | 新页面 B，v7 |
| `page-c-new-session-rollback.png` | 新页面 C，v8 |
| `final-feature-row.png` | 最终状态完整 11 行表格 |
| `verify-final.mjs` / `final-check.json` / `final-check.log` | 独立只读复核 |

实际命令：

```powershell
node verification/2026-11-26-round1/acceptance/b6-runtime-rollout/run-b6.mjs
node verification/2026-11-26-round1/acceptance/b6-runtime-rollout/verify-final.mjs
```

脚本仅调用已登记的浏览器侧接口：

- `GET /metaontoos-platform/shared-api/state`
- `POST /metaontoos-platform/shared-api/commands`（`dsh-save` / `dsh-publish`）
- `GET /metaontoos-platform/dsh-runtime`
- `GET/POST` 页面内 `/api/settings/describe`（只读观察）

未使用内部 `POST /api/internal/dsh/feature`（`publishDshFlag`），未调用 `dev:restart` / `dev:stop` / `migrate:*`。

## 6. 恢复与失败处理

脚本设置了 `recover()` finally 分支：

- 若抛错时 `effective` 已不是初始值，且差异仅为 `mcp`，则 `dsh-save` 回初始 effective + `dsh-publish` + 等 applied；若发现其他 flag 漂移则拒绝自动恢复并报告；
- 随后把 `draft.mcp` 恢复为初始值；
- 本次运行正常走到显式恢复，`recover()` 复核时状态已与初始一致，`actions=[]`，`status=restored`，`error=null`。

## 7. 边界与未覆盖项

1. **只验证了 `mcp` 一个开关**；其他 10 个 flag 未做开/关切换，只核对了它们在发布/回滚前后未变化。`mcp` 是任务明确允许的安全观察项。
2. **未验证真实 MCP 服务连接**：当前实例未配置 MCP 服务器，UI 也提示“允许不代表已连接”。本实验验证的是功能开关、策略应用、新会话读回与回滚，不是 MCP 运行时连通性。
3. **未验证运行中会话的即时行为**：按产品设计，配置只对新会话/恢复会话生效；既有页面 A 未刷新，仅证明未被强制切换。运行中会话是否保留原配置，未通过真实会话逐项比对。
4. **runtime 读回依赖管理端的 `/dsh-runtime` 投影**：其 `applied` 状态由管理端轮询与官方适配器校验后给出；未直接读取容器内进程内存/最终 SDK 配置。`/dsh-runtime` 的契约与 5 秒轮询行为已在实现中确认。
5. **并发写边界**：预检（10:27Z）到主实验（10:34Z）之间 revision 从 104 变为 111，属于其他并发验收活动；主实验的 revision 增量 111→116 可被 5 条命令完整解释，期间无其他插入。
6. **截图取景**：`page-b` / `page-c` 截图停在页面上半部（版本面板可见，功能表在折叠下方）；v7/v8 的行级 UI 文本已完整保存在 `result.json` 的 `snapshots.pageBUi` / `snapshots.pageCUi`，并用 `final-feature-row.png` 补充最终行截图。
7. 本任务不涉及上一轮 E4 的容器健康检查缺陷（`127.0.0.1:3080` vs `172.27.0.2:3080`），该问题仍按上轮 PARTIAL 记录，未在本实验重测。
