# MetaOntoOS 浮动输入区与整页布局修复（2026-12-23）

## 问题与根因

用户反馈：五中心页面底部被 DSH 浮动输入区预留的带状区域压缩，页面未铺满可用主区。根因是正式壳层在工作台页面根容器上设置了 `padding-bottom: var(--metaontoos-composer-clearance)`（包括通用的 `[data-metaontoos-main]` 规则、本体工作台覆盖、首页图谱、网站面板等）；输入区虽已浮动，根容器仍为它预留整条空带。

## 修复

- 工作台自有页面根容器铺满 DSH 主列直到下边缘，**根上不再预留输入区净空**；涉及 `workbench-theme.css` 作用域的旧规则、`client.mjs` 注入、`ontology-fullscreen.css`、`ontology-graph.css`、`website-panel.css`、`model-workspace.css`。
- 保留“最后一条内容可滚到输入区上方”的能力：仅真实滚动容器/画布追加底部空白（`::after` 或自身 padding）与 `scroll-padding-bottom`，净空仍由 DSH 发布的 `--metaontoos-composer-clearance` 驱动。
- 新增 `integrations/dsh-workbench/test/composer-clearance-layout.test.mjs` 防回归；同步既有全屏布局断言。
- 顶部导航迁移后，浏览器脚本通过 `openCenter()` 在平台页签与回首页之间切换；浮动输入浏览器脚本断言新 frame 根铺满、画布末端可达，并适配动态画布标记与对齐目标。

## 验证

- `node --test integrations/dsh-workbench/test/composer-clearance-layout.test.mjs integrations/dsh-workbench/test/ontology-fullscreen-shell.test.mjs integrations/dsh-workbench/test/ontology-shell-navigation.test.mjs` → 退出码 **0**，7/7 通过。
- `node --check integrations/dsh-workbench/scripts/test-floating-input-browser.mjs` → 退出码 **0**。
- `npm run typecheck --prefix integrations/dsh-workbench` → 退出码 **0**。
- `npm run build:platform --prefix integrations/dsh-workbench` → 退出码 **0**（611 files）。
- 固定本地实例 `http://127.0.0.1:3103/workbench` 真实登录、独立 Chromium（1680×1050）、只读：
  - ONTO / DATA / AI / APP / SHARED 五个中心根容器均从主列顶 `y=0` 到 `1050`；中心内部页/滚动画布底均为 `1050`，与宿主主列底一致。
  - 官方输入区 `y=896, height=130, bottom=1026`，浮于页面之上而非挤压布局；内部滚动容器仍持有 `--metaontoos-composer-clearance=178px` 留白。
  - `pageErrors=[]`。真实页面截图与几何见 [composer-fill-20261223](../../integrations/dsh-workbench/verification/composer-fill-20261223/)。
- 在固定实例上运行正式浮动输入浏览器流程（仅以临时副本注入本地开发登录并重定向到 3103，不改产品代码），前 5 项通过：首页输入区悬浮/侧栏整页高；五中心主区铺满且草稿保留；画布占满、输入对齐、末项可滚到输入上方；AI 长员工表单桌面与 390px 保存按钮可达；多行输入工具栏可见。第 6 项等待旧版“修改对象”按钮超时，属于当前正式本体 UI 与该既有脚本的 selector 不一致，本次未改业务 UI；不报告全脚本通过。
- 既有状态：全量 `npm test --prefix integrations/dsh-workbench` 仍因既有 `test/semantic-api-host.test.mjs:140` `fetch failed / ECONNRESET` 失败；本轮定向测试通过，不报告全量全绿。未执行生产数据库操作。

## 状态

本地固定实例已加载修复构建；本轮仅修改样式/布局与回归脚本，不调整 DSH 内核、不改变业务写入或数据。生产发布需按仓库既有 CI/发布流程另验。
