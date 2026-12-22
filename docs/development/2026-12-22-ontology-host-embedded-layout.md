# 本体工作台嵌入宿主：保留导航、恢复独立滚动

日期：2026-12-22  
状态：**本地实现与验证完成，待生产验证**

## 现象与根因

正式本体工作台启用「铺满」样式后，进入设备本体看不到 DSH 的左侧主导航与底部对话入口。根因是宿主样式 `ontology-fullscreen.css` 把 `.ontology-center-page` 设为 `position: fixed; inset: 0; width: 100vw; height: 100dvh; z-index: 9000`，工作室因此脱离 DSH 主面板的布局流，覆盖整个视口。

这是本日早先「全宽铺满」修复的回归：旧测试只检查固定定位声明存在，把覆盖宿主误写成预期，没有验证导航可见、可点击或页面可滚动。

## 修复

- [宿主样式](../../integrations/dsh-workbench/src/framework/ontology-fullscreen.css)：工作室改回 DSH 主面板内的 `position: relative` 弹性子项，去掉覆盖全屏的定位、层叠和视口单位。宽高只填充 DSH 主面板，底部保留宿主 composer 的净空；只隐藏工作室自己的滚动占位，不隐藏宿主任何区域。
- 工作台内部保留两处独立滚动：浏览器视口不滚动；对象/属性表格位于 `.ols-main` 内，长内容可纵向滚动；1280×720 等窄视口下九页签换行，全部可见。
- [新增回归测试](../../integrations/dsh-workbench/test/ontology-shell-navigation.test.mjs)：检查布局规则不得重新引入 fixed/inset:0/视口单位/高层级；所有覆盖都限定在 `.ontology-center-page` 范围内，仅允许隐藏工作室自己的占位。
- [更新布局契约测试](../../integrations/dsh-workbench/test/ontology-fullscreen-shell.test.mjs)：与「嵌入主面板、保留宿主导航」的新契约一致。

## 真实浏览器证据

验证对象是重启后固定实例上的真实 DSH 页面，以及本地 Neo4j 中的 `设备运营本体`（`ontology-equipment-ops`，九页签和真实草稿数据）。命令：

```powershell
node verification/nav-visibility/verify-embedded.mjs
```

结果：退出码 0，**54 项检查、0 失败、0 页面异常**。脚本与原始数据位于 `verification/nav-visibility/verify-embedded.mjs` 和 `embedded-report.json`，截图为同目录 `embedded-<视口>.png`（领域总览）及 `embedded-<视口>-workspace.png`（设备本体编辑页）。

| 视口 | DSH 左侧导航 / 底部入口 | 工作台区域 | 九页签 | 内部滚动 |
| --- | --- | --- | --- | --- |
| 1280×720 | 导航命中 `true`，底部入口命中 `true` | x=280、宽 1000、高 542 | 全部可见，分两行 | `.ols-main` 高 478，内容高 2296；滚轮后 `scrollTop > 0` |
| 1366×768 | 导航与底部入口均可命中 | x=280、宽 1086、高 590 | 全部可见，分两行 | 内容高 1937；滚轮后 `scrollTop > 0` |
| 1600×1000 | 导航与底部入口均可命中 | x=280、宽 1320、高 822 | 全部可见，分两行 | 内容高 1376；滚轮后 `scrollTop > 0` |

编辑态下 DSH 导航仍保持可见且可点击；点击「平台首页」能卸载本体工作台并恢复宿主对话区。目视核对截图确认：左侧 HuntianOS 菜单完整保留，右侧工作台贴合视口右边界，无文档级横向滚动，底部 composer 未被遮住。

## 门禁与边界

- 本轮改动只在宿主样式与宿主测试，不改后端、内核、数据库或前端数据逻辑；未做生产发布。
- 本地执行结果、远端 CI 与生产验证边界见下方实测记录。
- 本次不重置、删除或改写用户已有本体数据。

## 本地实测记录

本地环境：Windows、Node `v26.14.0`；固定实例已重启并加载本轮宿主产物。以下均为实际执行的命令和退出码，日志保存在 `verification/nav-visibility/`。

| 命令 | 退出码 | 实际结果 |
| --- | --- | --- |
| `node --test integrations/dsh-workbench/test/ontology-shell-navigation.test.mjs integrations/dsh-workbench/test/ontology-fullscreen-shell.test.mjs` | 0 | 4 tests / 4 pass / 0 fail |
| `npm run typecheck --prefix integrations/dsh-workbench` | 0 | 宿主 TypeScript 类型检查通过 |
| `npm run build:platform --prefix integrations/dsh-workbench` | 0 | HuntianOS client 构建完成；verified prototype snapshot `24e1cc6b2df9b3c6f38477f71976344743ac750556b3c1d3ad631cde54238061`（611 files） |
| `npm test --prefix integrations/dsh-workbench` | 1 | 711 tests / 682 pass / **1 fail** / 28 skipped。失败项为未修改的 `test/semantic-api-host.test.mjs:140` `kernel command envelope keeps 256 KiB...`，`fetch failed / ECONNRESET`；单独以 `--test-name-pattern="kernel command envelope"` 重跑仍失败。该测试与本次仅 CSS/测试/文档改动无直接关系，具体根因未定位；按已知失败记录，不写作全绿 |
| `npm run build --prefix frontend` | 0 | 前端类型检查及网站构建通过 |
| `node --test frontend/packages/workbench/tests/*.test.mjs` | 0 | 964 tests / 964 pass / 0 fail / 0 skipped |
| `node scripts/quality-gate.mjs` | 0 | 29/29 通过，0 警告；包括 QA-01 台账规则 |
| `node verification/nav-visibility/verify-embedded.mjs` | 0 | 真实 Chromium 三视口 54 项检查 / 0 失败 / 0 页面异常 |

**未验证范围**：GitHub Actions 远端 `Source tests and builds`（Node 24/一次性真库/全浏览器矩阵）、`Browser (website and official dsh)`、腾讯云生产部署及生产浏览器验收。本地通过不等同于 CI 全绿或生产验证；特别是上述宿主流 1 项既有失败须在远端或独立修复中继续跟踪。
