# MetaOntoOS 工作台：中心入口移入 DSH 侧栏分组，修复实心按钮文字对比度

日期：2026-12-23

状态：**已实现并本地验证（类型检查、正式客户端构建、定向单测、真实 Chromium 隔离预览探针 8/8、前端构建、合并质量门禁 29/29 通过）。全量源测试仍有 4 项失败（2 项网络 `ECONNRESET`、2 项 Windows ACL 外部命令失败），均为既有环境/既有项，不报告全绿；未做生产发布验证。**

## 1. 目标与边界

暖色纸面主题落地后，六个中心的入口仍是顶部居中的胶囊导航，首页还保留了一条居中导航。本轮按设计把入口收进 **DSH 原生左侧栏** 并分组，首页不再重复导航，形成「侧栏切中心、中心帧面包屑/侧栏账户行回首页」的单一入口模型；同时修复由此轮真实截图复核暴露的实心按钮不可读问题。

- 仅通过公开槽位 `sidebar.session.action`（HOC，接收 `wide`、`children`、`usePanelInfo`）向侧栏追加 MetaOntoOS 自己的分组菜单；DSH 的原生「新会话」按钮（`children`）、托盘折叠行为、原生面板行、图标与会话能力保持宿主所有，不复制、不改写 DSH 内部 DOM/CSS/安装包。
- 本轮未引入新的 DSH 版本依赖；仍以仓库已适配的 `0.3.0-rc.4` 为准。
- 不改业务数据、权限、路由语义；未写数据库、未发送模型消息、未改 DSH 设置。

## 2. 实现

| 文件 | 改动 |
| --- | --- |
| [PlatformNavigation.tsx](../../integrations/dsh-workbench/src/framework/PlatformNavigation.tsx) | 导出 `platformSidebarGroups`：`业务工作台` = 本体中心 / 数据中心 / AI 中心 / 应用中心，`平台管理` = 共享配置；`PlatformSidebarNavigation` 渲染语义 `<nav aria-label="MetaOntoOS 工作台导航">` 与 `role="group"` 分组、`aria-current="page"` 当前项、`data-center-id`/`data-platform-nav`/`data-testid="metaontoos-center-*"`；`PlatformSidebarSlotLayer` 把宿主传入的原生 `children` 原样放在上方，其下接分组菜单；保留 `PlatformCenterFrame` 的 `平台首页 / 当前中心` 面包屑。 |
| [client.tsx](../../integrations/dsh-workbench/src/client.tsx) | 删除正式模式下向 `sidebar.panellist` 注册的「平台首页」行；注册 `sidebar.session.action` 的包装组件 `SidebarSessionAction`，用宿主 `usePanelInfo(info => info.activePanelId)` 计算当前中心并转发 `wide`；`HomePage` 不再接收/渲染中心导航，首页只留面包屑与操作；注释明确首页仅经中心帧面包屑与账户行返回。 |
| [HomePage.tsx](../../integrations/dsh-workbench/src/framework/HomePage.tsx) | 移除顶部 `PlatformNavigation` 及 `onSelectCenter` 属性，首页标题区只保留面包屑与操作按钮。 |
| [platform-navigation.css](../../integrations/dsh-workbench/src/framework/platform-navigation.css) | 自有 `.moo-sidebar-nav*` / `.moo-sidebar-slot*` 样式：分组标题、行高/圆角/hover/focus、亮色纸面与深色暖调、`[data-wide="false"]` 时 36×36 图标栏并隐藏文字、维持 `::before` 命中区与 `title` 可访问名；不包含 DSH 内部选择器。 |
| [platform-navigation.test.mjs](../../integrations/dsh-workbench/test/platform-navigation.test.mjs) | 重写为 5 项导航回归：菜单挂在 `sidebar.session.action` 且只包一次、转发原生 `children`；正式模式只注册右侧模块页签、不再有重复侧栏中心；首页仅面包屑与操作；导航样式限定 MetaOntoOS 作用域、深色适配、折叠为 rail、对比度达 AA；分组顺序与平台首页缺席。 |
| [ontology-lifecycle-studio.css](../../frontend/packages/workbench/src/features/ontology/kernel/ontology-lifecycle-studio.css) | 尾部新增 `.ols .ols-btn--primary,.ols .ols-btn--danger-solid{color:var(--ols-on-accent)}`，在通用按钮重置 `.ols button,.ols input,.ols select,.ols textarea{font:inherit;color:inherit}` 之后以更高特异性恢复实心按钮的反色文字。 |
| [ontology-studio-theme.test.mjs](../../frontend/packages/workbench/tests/ontology-studio-theme.test.mjs) | 新增回归：去除注释后解析含 `--ols-on-accent` 的 `.ols-btn--primary` 规则，要求每个选择器特异性都高于 `.ols button`、规则位于通用重置之后，并断言主按钮、实心危险按钮与主按钮背景渐变仍存在。修复前该测试失败（找不到该规则），修复后通过。 |
| [browser-support.mjs](../../integrations/dsh-workbench/scripts/browser-support.mjs) | `openPlatformHome` 兼容新入口：首页已可见则不动；否则优先点中心帧面包屑 `data-testid="metaontoos-home"`，在原生会话/其他宿主面板下退回侧栏账户行 `[aria-label="返回平台首页与账户"]`；保留预览浮层淡出重试。`openCenter` 改为从侧栏分组入口进入并在需要时先回首页。 |
| [test-platform-browser.mjs](../../integrations/dsh-workbench/scripts/test-platform-browser.mjs) 等浏览器脚本 | `test-platform-browser.mjs` 新增分组断言（两组及组内项、无平台首页按钮、原生新会话行恰 1 个）；其余受影响浏览器脚本更新为经 `openPlatformHome` 返回首页。 |
| [personal-runtime-browser-evidence.test.mjs](../../integrations/dsh-workbench/test/personal-runtime-browser-evidence.test.mjs) | 对齐新入口语义：mock 页面中不可见的首页/缺席的面包屑不再被当作可点，只有账户行可见并先点它，再等首页与原生会话屏障；保留「会话探针 → 原生会话挂载 → document complete、不使用 networkidle」的原断言。 |

## 3. 验证证据（逐条命令 + 退出码）

| 检查 | 退出码 | 结果 |
| --- | --- | --- |
| `node --test frontend/packages/workbench/tests/ontology-studio-theme.test.mjs integrations/dsh-workbench/test/platform-navigation.test.mjs` | 0 | 14/14 通过（主题文件 9 项含新层叠回归 + 导航 5 项）。修复前该命令表现为主题文件 1 项失败，修复后通过。 |
| `node --test integrations/dsh-workbench/test/personal-runtime-browser-evidence.test.mjs` | 0 | 4/4 通过（调整 mock 前为 1 项失败，原因是旧断言仍假设首页可见并点它）。 |
| `npm run typecheck --prefix integrations/dsh-workbench` | 0 | `tsc --noEmit` 无错误。 |
| `npm run build:platform --prefix integrations/dsh-workbench` | 0 | 正式客户端构建成功：原型快照 `24e1cc6b2df9b3c6f38477f71976344743ac750556b3c1d3ad631cde54238061`（611 个文件）。 |
| `node integrations/dsh-workbench/.local/nav-preview/probe-nav-regression.mjs`（隔离 DSH `0.3.0-rc.4` 预览，`http://127.0.0.1:3196`） | 0 | 8/8 通过，`pageErrors=[]`、`consoleErrors=[]`；证据见 [侧栏导航验证 README](../../integrations/dsh-workbench/verification/sidebar-nav-20261223/README.md) 与 `report.json`、10 张截图。实心主按钮：浅色 `rgb(255, 255, 255)` 文字 on 炭黑渐变、深色 `rgb(27, 25, 21)` 文字 on 象牙渐变。 |
| `npm run build --prefix frontend` | 0 | Vite 构建官网产物成功（`dist/index.html`、CSS/JS 资产）。 |
| `node scripts/quality-gate.mjs` | 0 | 29 项全部 PASS，0 警告、0 失败（含 QA-01 防复发表格校验）。 |
| 全量 `node --test scripts/tests/*.test.mjs frontend/tests/*.test.mjs frontend/packages/workbench/tests/*.test.mjs integrations/dsh-workbench/test/*.test.mjs docs/prototypes/tests/*.test.cjs` | 1 | **2125 tests / 2093 pass / 4 fail / 28 skipped**。关联的 `personal-runtime-browser-evidence` 已修复通过；剩余 4 项为既有环境/既有项：`knowledge-api-host.test.mjs:6` 与 `semantic-api-host.test.mjs:140` 的 `fetch failed / read ECONNRESET`，`scripts/tests/ontology-storage-runtime.test.mjs:106` 与 `:116` 的 `EXTERNAL_COMMAND_FAILED`（`ontology-storage.mjs` 调用 PowerShell 设置 Windows 私有目录 ACL 失败）。本次改动未触及这些模块；不报告全绿。 |
| `node integrations/dsh-workbench/scripts/test-native-theme-browser.mjs` | 1 | 环境缺失导致无法加载 Playwright 运行时（`MODULE_NOT_FOUND`，来自本机缓存的 Node 依赖），属于**未验证**，不是通过；本页的亮暗主题由上面的隔离预览探针实测覆盖。 |
| `.github/ci/run-browser.mjs platform`、`node scripts/ai-acceptance.mjs`、`scripts/recognition-acceptance.mjs` 等完整浏览器/真库验收 | 未运行 | 需要完整 CI 浏览器工具链、账号与数据库环境；本地只跑了隔离预览与定向回归，**未验证**，不声称生产就绪。 |

## 4. 边界与结论

- **结构**：中心入口只存在于 DSH 原生侧栏的 MetaOntoOS 分组中；首页标题区不再有第二套导航；回首页只有中心帧面包屑（中心内）与侧栏账户行（原生会话/其他面板）两条可见路径。槽位契约与 `children` 转发有单测锁定，升级 DSH 时只需复核该公开槽位与 `usePanelInfo` 字段。
- **可读性**：实心按钮的不可读来自样式表内层叠而非 token 数值，单纯检查 token 对比度无法发现；新增的静态特异性回归可防复发，并已在 `docs/quality/recurrence-register.md` 登记 `UI-ONTO-FILLED-BUTTON-CONTRAST`。
- **证据限制**：隔离预览缺少企业后端账号，截图中的中心页显示「本体数据入口需要平台账号服务」等离线/权限态与 0 计数，只用于证明导航、布局、主题与槽位行为，不代表业务成功态。未执行生产发布或生产验证；本地通过只写「已修复待生产验证」。

## 5. 提交

本轮改动与证据文件按范围单独提交（仅上述源码、测试、文档与 `verification/sidebar-nav-20261223`），不包含工作区中其他会话的未提交改动。

## 6. 固定本地实例复核与发布状态

- 首次交付时固定本地实例（`http://127.0.0.1:3103/workbench`）仍运行 `dd763ca2`，因此页面上看不到本轮侧栏改动；两个提交仅存在于源码与隔离预览。
- 随后执行 `npm run dev:restart`（退出码 0），`npm run dev:status` 显示 `currentRevision` 与 `runningRevision` 均为 `ca6537fc`，平台与 API 运行中。
- 使用运行配置中的开发账号经真实登录表单只读复核：侧栏为 `业务工作台` 与 `平台管理` 分组，导航中无「平台首页」；首页显示真实图谱数据，进入本体中心后显示 `领域本体总览` 与正式数据，`pageErrors=[]`。截图见 `integrations/dsh-workbench/verification/sidebar-nav-20261223/live-3103-home.png` 与 `live-3103-onto.png`。
- 仍未推送、未执行生产发布；生产页面不会自动更新，需另行按既有 CI/发布流程处理。
