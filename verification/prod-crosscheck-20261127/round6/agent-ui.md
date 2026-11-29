# Round6 · 浏览器级深链落点复测（#104）

- **执行者**：verify6-ui（独立复测 agent）
- **时间**：2026-11-30 06:12 (+08:00)
- **对象**：本地 3103 实例，commit `f50a5af6` `feat(workbench): restore center deep links`
- **性质**：只读验证。未改代码、未连生产、未写生产数据、未猜生产密码。
- **结论**：**3 项全部 pass**，浏览器级验证成立；另记 1 项 minor（AI 子区路由）与 1 项可观测性缺口。

---

## 1 结论摘要

| # | 深链 | 最终 URL | 落点 | 判定 |
| --- | --- | --- | --- | --- |
| 1 | `/workbench/ontology/model` | `/workbench` | 本体中心 · 本体列表（34 个本体对象，snapshot-5） | **pass** |
| 2 | `/workbench/data/catalog` | `/workbench` | 数据中心 · 数据目录（145 份可访问数据 / 121 个来源数据集） | **pass** |
| 3 | `/workbench/ai/knowledge` | `/workbench` | AI 中心 · 数字员工（子区 knowledge 被丢弃，见 F4；**F4 已修复，复测见 `agent-ui-ai-area-retest.md`**） | **pass** |

三项均满足：`panel` 参数已从最终 URL 剥离、对应中心真实渲染、未停在「选择工作区」聊天壳。
控制台 **0 个 JS 错误 / 0 个未捕获异常 / 0 个网络失败**。

对照组证明：同一浏览器不带 `panel` 访问 `/workbench`，主区只有聊天壳（「描述你想要构建的内容」），不渲染任何中心 —— 因此上面的落点确实由 `panel` 参数驱动，不是默认行为。

---

## 2 环境与方法

| 项 | 值 |
| --- | --- |
| 浏览器 | Chrome 158.0.8127.37，`--headless=new`，1440x900 |
| 驱动 | Chrome DevTools Protocol，Node 内置 WebSocket 直连（本机无 playwright/puppeteer 依赖） |
| 登录 | `GET /metaontoos-platform/auth/dev-login` → 303 → `/workbench`，下发 `metaontoos_session`（HttpOnly / SameSite=Strict / Max-Age=86400） |
| 断言 | 按中心分别断言：ONTO 主页面**不**带 `data-metaontoos-main`，改用 `.ontology-center-page` + 标题「本体列表」；DATA/AI 用 `[data-metaontoos-main]` + 标题 |

> 方法说明：先试了本机 `agent-browser` 0.31.1（Playwright 封装）。它在本应用上 `open` 会阻塞（页面维持长连接、等不到 load 稳定），因此改用 CDP 精确控制等待与断言，等待条件是「readyState complete + 主区可见 + URL 已无 panel + 连续两次采样一致」。
>
> 浏览器不可用的情况未发生 —— **本项已完成浏览器级验证，不是静态推断**。

---

## 3 静态检查（curl，作为浏览器结果的对照）

```
GET /metaontoos-platform/auth/dev-login   -> 303 Location: /workbench
GET /workbench/ontology/model  (html, auth) -> 303 Location: /workbench?panel=metaontoos-center-ONTO
GET /workbench/data/catalog    (html, auth) -> 303 Location: /workbench?panel=metaontoos-center-DATA
GET /workbench/ai/knowledge    (html, auth) -> 303 Location: /workbench?panel=metaontoos-center-AI
```

对应 `workbench-deep-link.mjs:12-15` 的 `panelForWorkbenchPath`，与 `personal-runtime-gateway.mjs` 的 303 分支。

---

## 4 逐项证据

### 4.1 `/workbench/ontology/model` — pass

跳转链（CDP 实测）：

```
(direct) -> /workbench/ontology/model
303 /workbench/ontology/model -> /workbench?panel=metaontoos-center-ONTO
客户端 selectPanel -> history.replaceState 剥离 panel
最终 URL: http://127.0.0.1:3103/workbench
```

- 主区可见 `.ontology-center-page`，矩形 `1160x900 @ x=280`
- 标题「本体列表」；正文「NEO4J · 本体定义 / 生效版本 snapshot-5 · 修订 6 · 共 34 个本体对象」
- 侧边导航 `aria-current="page"` = `["本体中心"]`
- 截图：`screens-ui6/R6-01-onto.png`

### 4.2 `/workbench/data/catalog` — pass

```
303 /workbench/data/catalog -> /workbench?panel=metaontoos-center-DATA
最终 URL: /workbench（无 panel）
```

- 主区 `[data-metaontoos-main="DATA"]`，矩形 `1160x900 @ x=280`
- 标题「数据目录」；正文「145 份可访问的数据 / 121 个来源数据集 / 13,618 条已保存记录」
- 导航 `aria-current` = `["数据中心","数据目录"]`
- 截图：`screens-ui6/R6-02-data.png`

### 4.3 `/workbench/ai/knowledge` — pass（带保留意见）

```
303 /workbench/ai/knowledge -> /workbench?panel=metaontoos-center-AI
最终 URL: /workbench（无 panel）
```

- 主区 `[data-metaontoos-main="AI"]`，矩形 `1160x900 @ x=280`
- 标题「AI 中心」；子区停在「数字员工」
- 导航 `aria-current` = `["AI 中心","数字员工"]` —— 见 F4（F4 修复后复测为 `["AI 中心","知识库"]`，见 `agent-ui-ai-area-retest.md`）
- 截图：`screens-ui6/R6-03-ai.png`

### 4.4 对照组 `/workbench`（无 panel）

- 主区**无**任何中心，仅聊天壳：「探索未至之境预览版 / 个人工作区 / 描述你想要构建的内容」
- `aria-current` 为空，文档请求只有 `/workbench`（无 303）
- 截图：`screens-ui6/R6-04-baseline-plain-workbench.png`

---

## 5 控制台与网络

| 项 | 结果 |
| --- | --- |
| `Runtime.consoleAPICalled` (error) | 0 |
| `Runtime.exceptionThrown` | 0 |
| `Log.entryAdded` (error) | 0 |
| `Network.loadingFailed` | 0 |
| HTTP 4xx | `401 /manifest.webmanifest` ×10、`403 /api/remoteConnection/loginUrl` ×10 |

这些 4xx 是环境噪声：每页各 1 次，**基线页 `/workbench` 同样出现**，与深链无关（headless 未带 manifest 鉴权、`remoteConnection` 未在本地启用）。

---

## 6 发现

### F1 / F2 / F3（pass）

深链真实打开对应中心；URL 被规整为 `/workbench` 且去掉了内部 `panel` id（不会随分享/刷新残留）；主区为对应中心内容，不是聊天壳。

关于「是否仍停在『选择工作区』聊天壳」：本会话中**「选择工作区」提示在任何页面都未出现**（该 headless 配置下已存在 `workspace` 与 `个人工作区`，不会触发工作区选择）。因此改用更严格的等价判据 —— 「主区渲染的是中心内容，还是只有聊天输入区」，结论是中心内容，且基线页只有聊天壳。

### F4（minor，**已修复并通过浏览器复测**）`/workbench/ai/knowledge` 的第二段 `knowledge` 未被消费

- `workbench-deep-link.mjs:13` 正则 `/^\/workbench\/([^/]+)(?:\/|$)/` 只取第一段，第二段被丢弃。
- `frontend/packages/workbench/src/features/ai/AiHubPage.tsx:15` 的 `area` 固定初值 `'employees'`，不读 URL/hash。
- 实测：深链后 `activeAiArea=["employees"]`；点击「知识库」页签后 `activeAiArea=["knowledge"]` 且知识库工作区正常渲染。
- **判定**：AI 中心打开成功（本 issue 目标达成），但子区深链不通；属独立小缺陷，非阻塞。
- **修复后复测（2026-11-30 06:22）**：网关 303 现为 `/workbench?panel=metaontoos-center-AI&area=knowledge`，客户端首帧即落到知识库子区，最终 URL 无 `panel`/`area`；对照 `/workbench/ai`（无子段）仍落「数字员工」。结论见 `agent-ui-ai-area-retest.md`。

### F5（info）ONTO 主页面缺 `data-metaontoos-main`

`OntologyCenterPage.tsx:50-53` 只渲染 `.ontology-center-page` 与 `aria-label="本体中心"`，没有其它中心都有的 `data-metaontoos-main`。
影响：脚本/运维核对无法用统一选择器判定 ONTO 落点。本轮已按内容断言通过，建议后续补齐该标记以统一可观测性。

---

## 7 证据清单

| 文件 | 说明 |
| --- | --- |
| `agent-ui.json` | 本轮结构化结论（含逐项 observed / checks / redirectChain / console / timing） |
| `agent-ui-raw.json` | CDP 原始采集（全量控制台日志、网络 4xx、DOM 文本样本） |
| `agent-ui-ai-subpath.json` | F4 专项：深链后 vs 点击「知识库」后 |
| `agent-ui-ai-area-retest.json` / `.md` / `.mjs` | F4 修复后复测（12/12 通过，含 303 带 `area`、首帧 `initialSearch`、`/workbench/ai` 对照） |
| `evidence-ui6/static-redirects.txt` | curl 原始响应头 |
| `agent-ui-probe.mjs` / `agent-ui-ai-subpath.mjs` | 可复跑探针 |
| `screens-ui6/R6-00-dev-login-landing.png` | 登录落点 |
| `screens-ui6/R6-01-onto.png` | 本体中心 · 本体列表 |
| `screens-ui6/R6-02-data.png` | 数据中心 · 数据目录 |
| `screens-ui6/R6-03-ai.png` | AI 中心 |
| `screens-ui6/R6-04-baseline-plain-workbench.png` | 对照组：聊天壳 |
| `screens-ui6/R6-05-ai-deeplink-before-click.png` | AI 深链后（数字员工） |
| `screens-ui6/R6-06-ai-knowledge-after-click.png` | 点击知识库后（子区可用） |

复跑：`node verification/prod-crosscheck-20261127/round6/agent-ui-probe.mjs verification/prod-crosscheck-20261127/round6`

---

## 8 边界

- 只在本地 3103（`f50a5af6`）验证，**不代表生产环境**。
- 用的是 dev-login；生产走账号登录，登录态与 `dev-login` 的差别未覆盖。
- 单浏览器、单视口（1440x900）、冷启动导航；未测浏览器前进/后退（`popstate` 分支）、多标签并发、移动端。
- 建库/接口侧的正确性不在本项范围（由 agent-api / agent-ci 覆盖）。
