# MetaOntoOS 工作台：平台中心入口恢复顶部导航，保留实心按钮对比度修复

日期：2026-12-23

状态：**已实现并本地验证（类型检查、正式客户端构建、定向单测 18/18、合并质量门禁 29/29、门禁自测 20/20、本地固定实例真实登录探针 11/11 通过）。本轮未做生产发布验证；未运行全量源测试，不报告全绿。**

## 1. 背景与纠偏决定

上一轮（`2e4d3be1`、`ca6537fc`、`4fca6e55`）把“把菜单改到上面”误解为把六个平台中心收进 **DSH 原生左侧栏** 分组，并移除了首页与中心帧顶部的胶囊导航。用户随后明确反馈：**“菜单之前是改到上面了。怎么又到侧面了？”**

本轮纠偏后的有效约定：

- 平台中心入口（首页 / 本体中心 / 数据中心 / AI 中心 / 应用中心 / 共享配置）**位于主面板顶部的居中胶囊导航**，由 MetaOntoOS 自有的 `PlatformNavigation` 渲染，首页与五个中心共用同一组导航。
- 不向 DSH 原生侧栏注册平台中心行：`sidebar.panellist` 只保留右侧模块页签，`sidebar.session.action` 不再被占用；DSH 自有的新会话、插件、自动化任务、工作区等原生入口保持不变。
- 侧栏底部账户行保留为原生会话/其他面板下的常驻平台首页入口（`data-testid="metaontoos-home"`，`aria-label="返回平台首页与账户"`）。
- 仍只使用公开的 `ctx.sidebar`/`ctx.slots` 扩展点与 MetaOntoOS 自有命名空间样式，不改 DSH 安装包或内部 DOM/CSS，不引入新的 DSH 版本依赖（仍为仓库已适配的 `0.3.0-rc.4`）。
- 未改业务数据、权限或路由语义；未写数据库、未发送模型消息。

## 2. 实现

| 文件 | 改动 |
| --- | --- |
| [PlatformNavigation.tsx](../../integrations/dsh-workbench/src/framework/PlatformNavigation.tsx) | 恢复 `platformNavigationItems`（6 项）与 `PlatformNavigation({ active, onSelectCenter })`：语义 `<nav aria-label="MetaOntoOS 工作台导航">`、24×24 图标、激活态 `aria-current="page"`、`data-testid="metaontoos-nav-home"` / `metaontoos-center-*`；`PlatformCenterFrame` 在顶栏内渲染它并保留「平台首页 / 当前中心」面包屑。 |
| [platform-navigation.css](../../integrations/dsh-workbench/src/framework/platform-navigation.css) | 恢复自有 `.moo-platform-nav*` 暖色胶囊样式：浅色纸面与深色暖调映射、hover/focus/激活态、窄宽度下收紧内边距避免与面包屑重叠；不含 DSH 内部选择器。 |
| [HomePage.tsx](../../integrations/dsh-workbench/src/framework/HomePage.tsx) | 首页标题区重新接收 `onSelectCenter` 并在面包屑与操作按钮之间渲染同一组顶部导航。 |
| [client.tsx](../../integrations/dsh-workbench/src/client.tsx) | 删除向 `sidebar.panellist` 注入的「平台首页」行（本轮初版曾移除为侧栏方案新增的 `sidebar.session.action` 包装）；保留 `main` 的 HOME 面板、侧栏品牌/页签/页脚等原生扩展；账户行按钮新增 `data-testid="metaontoos-home"`。 |
| [ontology-lifecycle-studio.css](../../frontend/packages/workbench/src/features/ontology/kernel/ontology-lifecycle-studio.css) | **保留**上一轮实心按钮可读性修复：尾部 `.ols .ols-btn--primary,.ols .ols-btn--danger-solid{color:var(--ols-on-accent)}`，高于通用按钮颜色重置的特异性。 |
| [platform-navigation.test.mjs](../../integrations/dsh-workbench/test/platform-navigation.test.mjs) | 恢复顶栏方案 4 项回归（六中心顺序与可访问状态、首页与中心共用导航、正式模式只注册右侧模块页签、样式作用域/深色/压缩），并**新增第 5 项** `platform home stays in the top navigation and never registers a native sidebar row`：源码不得出现 `sidebar.panellist'` 或 `sidebar.session.action`；必须保留 `{ name: 'main', key: HOME }, PlatformHome`；必须注册 `sidebar.footer.action` 且账户行按钮带 `data-testid="metaontoos-home"` 与 `aria-label="返回平台首页与账户"`。 |
| [ontology-studio-theme.test.mjs](../../frontend/packages/workbench/tests/ontology-studio-theme.test.mjs) | **保留**上一轮新增的实心按钮层叠特异性回归（修复时为先红后绿）。 |
| [browser-support.mjs](../../integrations/dsh-workbench/scripts/browser-support.mjs) | 恢复 `dd763ca2` 逻辑：`openPlatformHome` 点击常驻的 `metaontoos-home`（账户行），`openCenter` 找不到目标时先回首页；保留预览浮层淡出重试。曾尝试用角色名「返回平台首页与账户」回退，会破坏 `personal-runtime-browser-evidence.test.mjs` 的极简 mock，已撤销。 |
| `test-platform-browser.mjs`、`test-icons-browser.mjs`、`test-orbit-home-browser.mjs` 等 | 一并回退到 `dd763ca2` 的顶部导航约定，与恢复后的 `browser-support.mjs` 配套。 |
| [top-nav-20261223](../../integrations/dsh-workbench/verification/top-nav-20261223/README.md) | 新的纠偏验证证据：真实登录探针 `topnav-report.json` 与 3 张截图；旧 `verification/sidebar-nav-20261223` 已移除。 |

## 3. 验证证据（逐条命令 + 退出码）

| 检查 | 退出码 | 结果 |
| --- | --- | --- |
| `node --test frontend/packages/workbench/tests/ontology-studio-theme.test.mjs integrations/dsh-workbench/test/platform-navigation.test.mjs integrations/dsh-workbench/test/personal-runtime-browser-evidence.test.mjs` | 0 | 18/18 通过（主题 9、导航 5 含新增顶栏约束、个人运行时宿主证据 4）。 |
| `npm run typecheck --prefix integrations/dsh-workbench` | 0 | `tsc --noEmit` 无错误。 |
| `npm run build --prefix integrations/dsh-workbench` | 0 | 正式客户端构建成功：快照 `24e1cc6b…`（611 个文件），与回退前构建一致。 |
| `npm run dev:restart` | 0 | 重建并重启本地固定实例，加载当前工作树；`npm run dev:status` 显示 `runningRevision=currentRevision=4fca6e55`，平台与 API 运行中。 |
| `node integrations/dsh-workbench/.local/theme-preview/probe-live-topnav.mjs`（真实登录 `http://127.0.0.1:3103`，开发账号经表单登录） | 0 | 11/11 通过、`pageErrors=[]`：首页顶栏实测 `x631,y13,w618,h40` 非侧栏区域、六项胶囊「首页」激活；侧栏「平台首页」文本计数 0；进入本体中心后同一顶栏仍在主面板顶部并激活「本体中心」；顶部「首页」可返回；点击原生「新建会话」后平台顶栏不渲染，账户行仍可回平台首页。证据见 [验证 README](../../integrations/dsh-workbench/verification/top-nav-20261223/README.md)、`topnav-report.json`、3 张截图。 |
| `node scripts/quality-gate.mjs` | 0 | 29 项全部 PASS，0 警告、0 失败（含 REL-03 实现与文档同步、QA-01 缺陷台账关闭规则）。 |
| `node --test scripts/tests/quality-gate.test.mjs` | 0 | 20/20 通过。 |
| 全量源测试、官方 CI 浏览器全量、腾讯云生产验证 | 未运行 | 本轮只运行上述定向回归与本地固定实例探针；不声称全绿或生产就绪。 |

## 4. 边界与防复发

- **单测锁定约束**：`platform-navigation.test.mjs` 新增断言直接禁止向 `sidebar.panellist` / `sidebar.session.action` 注册平台中心，防止同类“误移到侧栏”再次发生；并在 `docs/quality/recurrence-register.md` 登记 `UI-WORKBENCH-TOPNAV-REGRESSION`。
- **保留已修复缺陷**：实心按钮反色规则与 `UI-ONTO-FILLED-BUTTON-CONTRAST` 回归继续保留（主题测试 9 项全部通过）。
- **探针边界**：仅验证浅色主题（live 页面不随 `prefers-color-scheme` 切换，深色子项按设计跳过，不计失败）；隔离预览与本地固定实例都不是生产环境。
- **提交范围**：本轮仅回退与补测上述 `integrations/dsh-workbench` 文件、删除旧侧栏验证目录、新增顶栏验证目录并更新本文档与缺陷台账；不包含工作区其他会话的未提交改动。未推送、未执行生产发布。

## 5. 本地实例复核与发布状态

- `npm run dev:restart` 后固定实例 `http://127.0.0.1:3103/workbench` 已呈现顶部六项胶囊导航，首页图谱与本体总览显示真实数据。
- 截图见 [topnav-home-light-1600.png](../../integrations/dsh-workbench/verification/top-nav-20261223/topnav-home-light-1600.png)、[topnav-onto-light-1600.png](../../integrations/dsh-workbench/verification/top-nav-20261223/topnav-onto-light-1600.png) 与 [topnav-native-session-1600.png](../../integrations/dsh-workbench/verification/top-nav-20261223/topnav-native-session-1600.png)。
- 生产页面不会自动更新：需另行按既有 CI/发布流程推送验证。
