# Round 6 补测 · AI 子区深链（F4 修复后）

- 复测项：round6 首轮 F4「`/workbench/ai/knowledge` 第二段被丢弃、落在数字员工」
- 被测环境：本地 `http://127.0.0.1:3103`，git HEAD `f50a5af6`（`feat(workbench): restore center deep links`）+ 未提交工作树修复
- 时间：2026-11-30 06:22（Asia/Shanghai）
- 执行：`verify6-ui`（只读验证，未改任何业务代码）
- **结论：PASS —— 12/12 浏览器级检查通过，F4 已修复**

---

## 1 复测结论

| # | 检查项 | 期望 | 实测 | 结果 |
| --- | --- | --- | --- | --- |
| 1 | dev-login 登录 | 落到 `/workbench` 且带会话 | `http://127.0.0.1:3103/workbench`，2350 ms | pass |
| 2 | 最终 URL 去掉 `panel` | `location.search` 为空 | `''` | pass |
| 3 | 最终 URL 去掉 `area` | 不残留 `area=` | 无 `area` | pass |
| 4 | 网关 303 带 `panel` | `panel=metaontoos-center-AI` | 命中 | pass |
| 5 | 网关 303 带 `area` | `area=knowledge` | 命中 | pass |
| 6 | AI 中心渲染 | `[data-metaontoos-main="AI"]` 可见 | 1160×900 @x=280 | pass |
| 7 | 子区激活 `knowledge` | `[data-ai-area="knowledge"][aria-current="page"]` | `["knowledge"]` | pass |
| 8 | 知识库工作区在 DOM | `.moo-knowledge` 存在 | 存在 | pass |
| 9 | 知识库工作区可见 | 高度 > 100px | 1100×523 @(310,182) | pass |
| 10 | 不在数字员工 | 内置数字员工卡片不可见 | 不可见 | pass |
| 11 | 对照：`/workbench/ai` 仍落数字员工 | `employees` 激活、无知识库 | `["employees"]`，`knowledgePresent:false` | pass |
| 12 | 控制台无错误 | 0 error / 0 exception | 0 / 0 | pass |

关键差异对比（同一探针、同一视口）：

| 场景 | 激活子区 | 截图 |
| --- | --- | --- |
| 修复前：`/workbench/ai/knowledge` | `employees`（数字员工） | `screens-ui6/R6-05-ai-deeplink-before-click.png` |
| 修复后：`/workbench/ai/knowledge` | **`knowledge`（知识库）** | `screens-ui6/R6-07-ai-knowledge-deeplink-fixed.png` |

---

## 2 证据：服务端 303 与客户端拿到的东西

浏览器导航链（`Network.requestWillBeSent`，Document 类型，含 `redirectResponse.headers.Location`）：

```
(direct)  GET /metaontoos-platform/auth/dev-login
303       /metaontoos-platform/auth/dev-login      → Location: http://127.0.0.1:3103/workbench
(direct)  GET /workbench/ai/knowledge
303       /workbench/ai/knowledge                   → Location: /workbench?panel=metaontoos-center-AI&area=knowledge
final     GET /workbench?panel=metaontoos-center-AI&area=knowledge   → 200，页面渲染 AI 中心·知识库
```

客户端「第一帧实际收到的查询串」（`Page.addScriptToEvaluateOnNewDocument` 注入 `window.__r6InitialSearch`，在 `replaceState` 之前写入）：

```json
{ "initialHref": "http://127.0.0.1:3103/workbench?panel=metaontoos-center-AI&area=knowledge",
  "initialSearch": "?panel=metaontoos-center-AI&area=knowledge" }
```

说明 `area=knowledge` 确实到达了客户端，不是巧合落在知识库。随后 `openPanelFromLink` 把 `panel` 与 `area` 一并从地址栏删除，最终可见 URL 为 `http://127.0.0.1:3103/workbench`（刷新后落回默认面板，与原设计一致）。

对照组 `/workbench/ai`（无第三段）：`initialSearch` 为 `?panel=metaontoos-center-AI`（**没有** `area`），激活子区 `employees`，正文为「HuntianOS 平台内置 … 开始对话」。说明网关只在路径带合法子段时才追加 `area`，且客户端默认值没有被改坏。

---

## 3 页面实际内容（正文样本，防「空壳通过」）

知识库子区（深链落点）正文：

```
AI 中心 配置数字员工，连接协作能力，管理任务与测评。 数字员工 知识库 A2A / MCP 连接 任务与测评
知识库 知识接入必须引用数据中心资产或数据集；入库时记录来源与来源摘要。文档按空行分段、每段最多 800 字切片…
标题 数据中心来源 正在读取数据中心来源… 正文 入库并切片 子串检索 语义检索 组合检索 已入库文档 0 上一页 第 1 / 1 页
```

数字员工子区（对照组）正文：

```
… HuntianOS 平台内置 以本体理解业务，连接企业数据，提供有来源的分析、交互图表与决策辅助。
企业本体分析与决策助手 · 沿用发起人的个人模型配置 开始对话 … 正在读取数字员工目录…
```

> 「正在读取数据中心来源…」「正在读取知识库…」是首次加载的进行态文案，属接口未返回前的占位，不是错误态；接口侧正确性不在本项范围。

---

## 4 修复实现（只读核对，未修改）

| 文件:行 | 改动 |
| --- | --- |
| `integrations/dsh-workbench/src/workbench-deep-link.mjs:11` | `const aiAreaPattern = /^(employees\|knowledge\|connections\|tasks)$/;` |
| `integrations/dsh-workbench/src/workbench-deep-link.mjs:18-21` | `aiAreaForWorkbenchPath(pathname)`：`/^\/workbench\/ai\/(employees\|knowledge\|connections\|tasks)(?:\/\|$)/`，命中返回子区 id |
| `integrations/dsh-workbench/src/workbench-deep-link.mjs:28-31` | `aiAreaFromWorkbenchSearch(search)`：只接受白名单值，非法值返回 `null` |
| `integrations/dsh-workbench/src/personal-runtime-gateway.mjs:256-260` | 303 目标改为 `new URL('/workbench',origin)`；`panel`、`area` 分别 `searchParams.set`；其余查询参数透传时排除这两个键 |
| `integrations/dsh-workbench/src/client.tsx:122` | `const initialAiArea = aiAreaFromWorkbenchSearch(window.location.search) ?? undefined;` |
| `integrations/dsh-workbench/src/client.tsx:307` | `<AiHubPage … initialArea={initialAiArea}/>` |
| `integrations/dsh-workbench/src/client.tsx:320-321` | `openPanelFromLink` 同时 `delete('panel')`、`delete('area')` |
| `frontend/packages/workbench/src/features/ai/AiHubPage.tsx:14-15` | 新增 `initialArea?:string`；`useState(()=>AI_AREAS.some(i=>i.id===initialArea)?initialArea!:'employees')` |

配套单测（本轮实跑，只读）：

```
node --test integrations/dsh-workbench/test/workbench-deep-link.test.mjs \
              integrations/dsh-workbench/test/personal-runtime-gateway.test.mjs
→ tests 42, pass 42, fail 0
```

包含与本修复直接相关用例：`AI sub-paths keep a validated area and never leak arbitrary values`、`each workbench center deep link keeps its target panel and unrelated query`。

**构建新鲜度核对（排除「旧包导致假失败」）**：`integrations/dsh-workbench/package.json` 的 `exports["./client"]` 指向 `./lib/client.js`（该文件仍是 2026-11-27 的旧产物，不含 area 逻辑），但开发态实际由 `.local/development-build-<ms>/plugin/client.js` 提供；最新一份 `.local/development-build-1795990556960/plugin/client.js`（mtime 2026-11-29T22:16:07Z，3,537,192 B）已包含 `delete("area")`、`aiAreaFromWorkbenchSearch`、`initialAiArea`，故本轮浏览器看到的是**含修复的新构建**，pass 不是旧包偶然。

---

## 5 控制台与网络

- `Runtime.consoleAPICalled`（error）：**0 条**
- `Runtime.exceptionThrown`：**0 条**
- `Network.loadingFailed`：**0 条**
- HTTP 4xx 仅既有环境噪声，与 round6 首轮一致、与深链无关：`401 /manifest.webmanifest`、`403 /api/remoteConnection/loginUrl`（每次整页加载各一次）

---

## 6 证据清单

| 文件 | 说明 |
| --- | --- |
| `agent-ui-ai-area-retest.json` | 本轮结构化结论（12 项 checks、303 链、initialSearch、DOM/矩形、对照、控制台、网络） |
| `agent-ui-ai-area-retest.mjs` | 可复跑探针（CDP，端口 19226） |
| `screens-ui6/R6-07-ai-knowledge-deeplink-fixed.png` | 修复后深链落点：AI 中心 · 知识库子区（1440×900，sha256 `df416dfc…a6ed`） |
| `screens-ui6/R6-05-ai-deeplink-before-click.png` | 修复前同一深链：落在数字员工（对照） |
| `screens-ui6/R6-06-ai-knowledge-after-click.png` | 修复前点击「知识库」后的状态（说明子区本身可用） |

复跑：

```bash
node verification/prod-crosscheck-20261127/round6/agent-ui-ai-area-retest.mjs \
     verification/prod-crosscheck-20261127/round6
```

退出码 0 = pass；JSON 写在 `round6/agent-ui-ai-area-retest.json`，截图覆盖 `screens-ui6/R6-07-*`。

---

## 7 边界与未覆盖

- **仅本地**：本地 3103 + 未提交工作树；生产构建仍是旧包，必须发布后按同一路径复测，不能据此宣布生产已修。
- **只实测了 `knowledge`**：`employees|connections|tasks` 三个子段由同一正则与同一白名单函数处理，只由单测覆盖，未逐一浏览器实测；且 `connections` 页当前文案为「暂未开放」。
- **登录方式**：用 `dev-login`，生产为账号登录，登录态差异未覆盖。
- **单浏览器单视口**（Chrome 158 headless，1440×900，冷启动导航）；未测浏览器前进/后退（`popstate` 分支）、多标签、移动端。
- **未验证**知识库实际数据读取（首屏为「正在读取…」占位）；接口侧正确性由 agent-api / agent-ci 覆盖。
