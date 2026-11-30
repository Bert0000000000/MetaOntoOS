# Round7 UI P2/P3 修复验证

日期：2026-11-30 08:35–08:45（Asia/Shanghai）
基线：`c33a3314` + 本轮 UI 修复
环境：本地 `http://127.0.0.1:3103`（dev-login 会话），Chrome 158 headless 1440×820

## 结论

- **P3 根路由**：已修。`/workbench` 无 panel 时主区为 `HOME`（平台首页），不再是 dsh 空聊天壳。
- **P2 浮层遮挡**：已修（DATA/AI 两处根容器）。数据目录与数字员工页面的滚动内容底部止于 `491px`，聊天浮层顶部为 `515px`，不再重叠；数据目录第 4/5 行可滚动到浮层上方。
- 本轮只读浏览器验证，未改生产、未提交业务数据。

## 改动

- `integrations/dsh-workbench/src/workbench-deep-link.mjs`
  - 新增 `HOME_PANEL='metaontoos-home'`；
  - `panelPattern` 接受 `metaontoos-home`；
  - `?panel=metaontoos-home` 现在有效。
- `integrations/dsh-workbench/src/client.tsx`
  - `/workbench` 无 `panel` 参数时默认 `selectPanel(HOME)`。
- `integrations/dsh-workbench/src/client.mjs`
  - `[data-metaontoos-main="DATA"]` 与 `[data-metaontoos-main="AI"]` 增加
    `box-sizing:border-box;padding-bottom:var(--metaontoos-composer-clearance,0px)`。
- `integrations/dsh-workbench/test/workbench-deep-link.test.mjs`
  - 更新 home panel 白名单期望。

## 浏览器证据

登录后（`/workbench`，1440×820）：

| 页面 | 主区 | 页面内容底 | 浮层顶 | 结果 |
| --- | --- | ---: | ---: | --- |
| `/workbench` | HOME | — | 539 | 平台首页，无“选择工作区” |
| `/workbench/data/catalog` | DATA | 491 | 515 | 不重叠；148 份/124 来源/14,824 条 |
| `/workbench/ai/knowledge` | AI | 491 | 515 | 不重叠；知识库区正常 |

- 根路由正文包含“平台首页”“选择或新建一个对话”，不含“选择工作区”。
- 数据页正文包含“数据目录”“份可访问的数据”；AI 页正文包含“AI 中心”“知识库”。
- `getComputedStyle(document.documentElement).getPropertyValue('--metaontoos-composer-clearance')` 为 `178px`；
  数据页根 `padding-bottom` 为 `194px`（含页面自身 16px），AI 页为 `50px` + 根容器 178px。
- 构建：`npm run dev:restart` 成功，imageId `sha256:da511a73...`，3103/3104 running，revision `c33a3314`。

## 自动化

- `node --test integrations/dsh-workbench/test/workbench-deep-link.test.mjs` **4/4 pass**。
- `npm run typecheck --prefix integrations/dsh-workbench` **0 error**。
- `npm run build:platform` / `dev:restart` 构建成功。

## 仍未处理（非本轮 P2/P3）

- F3：`manifest.webmanifest` 401、`/api/remoteConnection/loginUrl` 403 日志噪声；
- F4：AI 中心“A2A / MCP 连接”仍是未开放占位；
- 生产 #83/#91 仍阻断；CI #105 计费阻断。
