# MetaOntoOS 工作台：恢复左侧功能菜单与真实入口页

日期：2026-12-24

状态：**已实现并完成本地定向验证（正式客户端构建、13/13 定向单测、975/975 前端测试、6/6 隔离浏览器探针、29/29 合并质量门禁通过）。当前未做生产发布验证，也尚未把工作树推送到 CI；不能报告为生产就绪或修复了全部环境测试。**

## 1. 背景与决定

上一轮为了恢复主面板顶部的六中心胶囊导航，把 DSH 原生左侧栏集中交给了宿主，且回归测试直接禁止了任何 `sidebar.panellist` 注册。用户给出的目标界面左侧栏还需要个人与交付快捷入口，因此本轮把两套导航的职责重新划清：

- **顶部六中心不变**：首页、本体中心、数据中心、AI 中心、应用中心、共享配置继续由 `PlatformNavigation` 渲染，不注册为 DSH 侧栏中心行。
- **左侧栏只放真实功能入口**：宿主自有的「新会话」「插件」「自动化任务」、底部账户行、「更多」等 chrome 不隐藏、不替换。MetaOntoOS 通过公开的 `sidebar.panellist` 注册 14 个真实可点击行，按截图显示「我的任务 / 我的会话」及开发、发布、洞察、Agent 管理四组标题和 14 个已注册图标。
- **不伪造数据**：徽标取真实会话数；未接后端的入口显示诚实的「尚未接入」边界说明，不画假待办、假用量、假实例；已存在的平台区域（任务与测评、知识库、数字员工、质量待处理）直接导航到真实位置。
- **宿主兼容边界**：DSH `0.3.0-rc.4` 只提供一维面板行列表，没有分组标题/角标原语。实现只注册真实行与自有图标标记；四组标题由 MetaOntoOS 样式绘制在图标标记的 `::before` 上，不产生额外按钮、焦点或点击目标。选中行淡紫底与紫字规则限定在包含 `data-moo-feature-id` 的原生 `nav` 上，属于对 rc.4 宿主行 DOM 的受控视觉覆盖，不修改 DSH 安装包，并以真实浏览器回归锁定。宿主 DOM 升级时需要重跑该探针。

## 2. 实现

| 文件 | 改动 |
| --- | --- |
| [feature-menu.mjs](../../integrations/dsh-workbench/src/feature-menu.mjs) | 新增纯数据目录：`FEATURE_GROUPS` 四组、`SIDEBAR_FEATURES` 14 行（id、label、icon、order、group、destination）、`SIDEBAR_ENTRIES` 排序结果、边界文案与 `featureRequiresRedirect`。排序留出宿主行间距：插件/自动化任务之后是我的任务/我的会话，再是任务…技能；不重复六中心。 |
| [FeaturePages.tsx](../../integrations/dsh-workbench/src/framework/FeaturePages.tsx) | 新增原生「我的会话」面板：从会话 store 读取真实列表，可打开最近会话或开始新会话，空/加载/错误态诚实说明；新增未接能力的边界页，展示状态、说明和真实的下一步入口。 |
| [feature-pages.css](../../integrations/dsh-workbench/src/framework/feature-pages.css) | 新增自有页面与原生行视觉：四组无交互标题、34px 组间距、选中行 `#eef0ff` 底与 `#4f46e5` 紫字（深色映射 `#a5b4fc`）、真实会话数橙色徽标、边界页与响应式布局。注释与实现一致标明 rc.4 DOM 依赖边界。 |
| [client.tsx](../../integrations/dsh-workbench/src/client.tsx) | 接入 14 个 `sidebar.panellist` 注册、`sidebar.panellist.trailing` 的会话数徽标、对应 `main` 面板；`navigateFeature` 将「我的会话」切到面板、「我的任务」等无后端入口渲染边界页，并把已接线的任务/知识库/Agent（AI 区域）与质量（DATA 待处理）直接切到真实中心区域。打开中心前清空另一中心的待处理区域，避免两个导航互相抢状态。 |
| [PlatformNavigation.tsx](../../integrations/dsh-workbench/src/framework/PlatformNavigation.tsx)、[HomePage.tsx](../../integrations/dsh-workbench/src/framework/HomePage.tsx)、[DataCenterPage.tsx](../../frontend/packages/workbench/src/features/data/DataCenterPage.tsx)、[icons.mjs](../../integrations/dsh-workbench/src/icons.mjs) | 首页与中心帧支持从功能入口请求 AI/数据初始区域；`DataCenterPage` 新增 `initialArea` 并在请求区域变化时重挂载，保证「质量」落到「待处理」而不是停在默认页签；补齐面板可用的 14 个图标。 |
| [platform-navigation.test.mjs](../../integrations/dsh-workbench/test/platform-navigation.test.mjs)、[recognition-binding.test.mjs](../../integrations/dsh-workbench/test/recognition-binding-client.test.mjs) | 纠偏旧回归：不再一律禁止 `sidebar.panellist`，而是锁定「六中心只留在顶部、14 行只留在侧栏、不重复」；识别绑定 mock 补上新导入并保持原有真实契约断言。 |
| [feature-menu.test.mjs](../../integrations/dsh-workbench/test/feature-menu.test.mjs) | 新增独立防复发回归 2 项：14 行/4 组顺序与图标一致、分组首行间距标记、仅已接区域重定向、9 个未接入口有边界页、客户端注册/真实区域接线且不把功能行当中心。 |
| [test-feature-menu-browser.mjs](../../integrations/dsh-workbench/scripts/test-feature-menu-browser.mjs)、[package.json](../../integrations/dsh-workbench/package.json) | 新增 `npm run test:menu` 独立隔离浏览器探针，6 项断言覆盖实际 DOM 顺序、分组标题内容/颜色/指针穿透、行高与组间距、真实会话数与选中样式、9 个边界页与 4 条真实区域路由、页面零异常。 |

## 3. 验证证据（命令 + 退出码）

| 检查 | 退出码 | 结果 |
| --- | --- | --- |
| `npm run build --prefix frontend`（含 `npm run typecheck --workspaces`） | 0 | website 与 workbench `tsc --noEmit` 无错误，Vite 构建成功。 |
| `npm test --prefix frontend` | 0 | **975/975** 通过，0 失败、0 跳过。 |
| `node --test test/feature-menu.test.mjs test/platform-navigation.test.mjs test/recognition-binding.test.mjs test/data-center-sync-guidance.test.mjs`（workbench 包根） | 0 | **13/13** 通过（输出中的通过用例为 feature-menu 8 项、platform-navigation 5 项）。 |
| `npm run typecheck`（workbench 包根） | 0 | 无类型错误。 |
| `npm run build:platform`（workbench 包根） | 0 | 正式客户端产物构建成功，供隔离实例加载。 |
| `node scripts/test-feature-menu-browser.mjs`（workbench 包根；与 `npm run test:menu` 同一入口，`METAONTOOS_PLAYWRIGHT_PACKAGE` 指向仓库已有的 `.github/ci/node_modules/playwright/package.json`，`METAONTOOS_RUNTIME_FILE` 指向隔离的 3101 运行时，`METAONTOOS_BROWSER_OUTPUT=verification/feature-menu-20261224`） | 0 | **6/6 PASS，`pageErrors=[]`**。真实页面观测：14 行无缺失、每行高 32、组首行间距 34、四个伪元素标题为「开发 / 发布 / 洞察 / Agent 管理」且 `pointer-events:none`；会话数 1 与橙色徽标一致；选中行背景 `rgb(238,240,255)`、图标/标题/按钮字色 `rgb(79,70,229)`；任务→AI 任务与测评、知识库→AI 知识库、Agent→AI 数字员工、质量→DATA 待处理均激活真实页签且不留下空白 MetaOntoOS 面板。证据：[report.json](../../integrations/dsh-workbench/verification/feature-menu-20261224/report.json) 与 6 张 PNG。 |
| `npm test`（workbench 包全量） | **1** | 748 测试：**737 通过、2 失败、9 跳过**。两个失败均在既有 `test/build-reproducibility.test.mjs:45` 与 `:50`：测试在 `%TEMP%` 下重放 esbuild，写临时 checkout 的 `.local/platform/plugin/client.js` 时被系统拒绝 `Access is denied.`；仓库内正式构建（上表）与同一测试环境外的目标均正常。本轮未改该测试来绕过失败，故不报告全绿。 |
| `node scripts/quality-gate.mjs`（仓库根） | 0 | **29/29 PASS**，0 警告、0 失败（含 REL-03、QA-01）。 |
| 官方 CI 全量浏览器、生产发布、腾讯云验证 | 未运行 | 仅本地隔离实例与本地门禁，生产页面不会随工作树自动更新。 |

## 4. 边界、取舍与防复发

- **截图与真实数据的差别**：参考图在「我的任务」旁有 `3` 的徽标。当前工作台没有统一的个人任务来源，因此「我的任务」没有伪造 `3`；当前徽标只显示真实会话数量（本次隔离实例为 `1`），并挂在「我的会话」。等有真实待办 API 后再接任务计数。
- **哪些入口是真正的业务页面**：「我的会话」是真实动态页；任务、知识库、Agent、质量直接去已有真实平台区域；我的任务、项目、项目记忆、发布、托管环境、交付效率、用量、运行环境、技能 9 项目前只提供诚实的边界说明和可用跳转，不声称已实现其业务台账。
- **旧回归的纠偏**：上一轮 `platform-navigation.test.mjs` 及缺陷台账 `UI-WORKBENCH-TOPNAV-REGRESSION` 的「绝不允许 `sidebar.panellist`」只适用于当时的顶栏纠偏，不能继续作为永久禁令；本轮改为锁定中心不重复进入侧栏、侧栏仅注册功能快捷行，并新增浏览器实测防止样式/顺序漂移。静态约束不等同于视觉验收。
- **宿主样式依赖**：选中底色/字色和分组标题依赖 rc.4 原生导航的行结构与 CSS 类名片段；升级 DSH 时必须重跑 `npm run test:menu`。标题是不可聚焦的伪元素，不进入可访问名称；已接区域跳转时会离开功能行选中态，由目标中心自己的顶部导航显示激活态。
- **未改动的范围**：未修改 DSH 安装目录、DSH 应用源码、后端、数据库、权限或发布流程；未操作固定 3103/3104 实例，未执行生产发布。本轮未提交、未推送，提交前仍需按仓库约定只暂存本次文件。
- **防复发登记**：`UI-WORKBENCH-SIDEBAR-FEATURE-MENU` 已写入 [recurrence-register.md](../quality/recurrence-register.md)，回归命令见该条与上表。

## 5. 复核入口

- 本地隔离复核：仓库构建后在 `integrations/dsh-workbench` 通过现有平台启动脚本加载本次产物；本轮使用 3101 隔离实例生成上述证据，不改变 3103 固定实例或 51457 当前 DSH GUI。
- 浏览器证据：[sidebar-home-1440.png](../../integrations/dsh-workbench/verification/feature-menu-20261224/sidebar-home-1440.png)、[sidebar-sessions-1440.png](../../integrations/dsh-workbench/verification/feature-menu-20261224/sidebar-sessions-1440.png)、[feature-my-tasks-1440.png](../../integrations/dsh-workbench/verification/feature-menu-20261224/feature-my-tasks-1440.png) 等；JSON 报告逐项列出 passed 与实际颜色/位置观测。
