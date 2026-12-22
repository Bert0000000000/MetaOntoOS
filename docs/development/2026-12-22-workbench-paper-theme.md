# MetaOntoOS 工作台暖色纸面主题改造

日期：2026-12-22（本地验证持续到 2026-12-23 凌晨）

状态：**已实现并加载到本地固定实例；通过定向回归（11/11）、类型检查、正式客户端构建、独立 DSH 0.3.0-rc.4 浅/深预览及重启后的本地真实登录页面复核。全量宿主测试仍有 1 项已存网络失败（689/718 通过），未提交、未发布生产。**

## 1. 用户目标与边界

用户在独立原型确认后要求“按照这个 UI 风格，修改 MetaOntoOS”，并强调不能影响 DSH 当前框架与未来升级。设计来源：[应用交付模块原型](../prototypes/application-generation-demo.html) 与其[验证说明](../prototypes/application-generation.src/README.md)。

本次只改正式 **MetaOntoOS 客户端表现层**：

- 通过公开 `ctx.theme.overrideTokens('@metaontoos/platform-frontend', overrides)` 投射颜色，所有层可撤销并跟随亮/暗主题。
- 自有页面样式仅作用于 `[data-metaontoos-main]`、`.moo-*`、`.mp-login*` 及 `--moo-*` 变量，不导入或覆盖 DSH 内部 CSS、不修改 DSH 安装包、不改原生侧栏/会话/输入行为。
- 不把原型中虚构的 FDE/应用发布/Agent 能力接入正式后端；正式数据、权限、路由与工作台交互语义保留。
- 验证阶段独立预览不触碰固定实例；最终在本地完成校验后执行 `npm run dev:restart`，用当前源码构建并重启本地开发实例。未执行生产发布、未写业务数据、未发送模型消息。

## 2. 实现

| 文件 | 改动 |
| --- | --- |
| [theme.ts](../../integrations/dsh-workbench/src/framework/theme.ts) | 官方 token 亮/暗覆盖从金棕/冷灰改为暖纸底、白卡、暖边、炭墨主操作与原型状态色；新增暖外壳 `shell`；弱化浅色 tertiary 取 `#6e695f`。保留 `theme/change` 订阅、iframe 桥接和旧 owned 模块变量映射。 |
| [theme.css](../../integrations/dsh-workbench/src/framework/theme.css) | 同步 `--moo-color-*` 浅/深回退值并声明自有 16px 卡片圆角、10px 控件圆角、轻阴影 token。 |
| [workbench-theme.css](../../integrations/dsh-workbench/src/framework/workbench-theme.css) | 新增自有样式：统一字体/标题字距、控件高度与圆角、hover/focus/按压反馈与 reduced-motion；应用中心白卡+炭黑操作；数据/AI/共享/首页面板的暖色细边、圆角、克制阴影；深色自动消费语义 token。 |
| [PlatformNavigation.tsx](../../integrations/dsh-workbench/src/framework/PlatformNavigation.tsx) | 新增自有六中心导航组件（首页、本体、数据、AI、应用、共享）；语义 `<nav>`、当前项 `aria-current="page"`、稳定 `data-testid`，复用自有矢量图标。 |
| [platform-navigation.css](../../integrations/dsh-workbench/src/framework/platform-navigation.css) | 顶栏导航只使用 `moo-platform-nav*` 和主题 token；圆角胶囊轨道、当前项突起、支持自动换行与窄宽图标模式，不含 DSH 内部选择器。 |
| [HomePage.tsx](../../integrations/dsh-workbench/src/framework/HomePage.tsx) | 首页自有标题栏中央嵌入导航；与 `client.tsx` 的共享选择回调连通到宿主公开 `ctx.layout.selectPanel`。 |
| [client.tsx](../../integrations/dsh-workbench/src/client.tsx) | 将 workbench-theme.css 与 platform-navigation.css 并入自有框架样式；注册层通过可选 `framePage` 为五中心套自有主题顶栏，原始页面 props 与组件契约保持原样。 |
| [client.mjs](../../integrations/dsh-workbench/src/client.mjs) | 正式模式不再向宿主侧栏 `sidebar.panellist` 重复注册五中心入口（消除与用户截图相同的双导航）；首页/五中心统一由顶部导航切换；右侧宿主会话能力保持原样。 |
| [platform-theme.test.mjs](../../integrations/dsh-workbench/test/platform-theme.test.mjs)、[platform-navigation.test.mjs](../../integrations/dsh-workbench/test/platform-navigation.test.mjs) | 主题 3 项 + 导航 4 项定向回归：暖暗调色板、WCAG AA 对比度、共享别名、样式顺序与作用域、六中心顶栏顺序/语义/图标、只包一次且不改中心 props、正式模式唯一导航、亮暗对比度；另复跑现有 `data-center-client` 4 项，确认不改中心契约。 |

配色角色：`#f5f4ef` 画布、`#ffffff` 白卡、`#efede8` 柔和面/选中底、`#24231f` 墨字与主操作、`#11110f` 主操作悬停、`#e8e5de` 普通边、`#6e695f` 弱化文字；语义色成功 `#177550`、警告 `#98560d`、错误 `#b83a42`。深色镜像：墨底 `#111110`、表面 `#1b1a18`、象牙操作 `#ece5d8` 与暖辅助文字。选择 `#6e695f` 是为保证小号文字在白色与暖纸底都有足够对比，而非照抄离线原型的低对比灰。

## 3. 验证结果

### 已通过

- `node --test integrations/dsh-workbench/test/platform-theme.test.mjs` → 退出码 **0**，3/3 通过（退出码 0）。新增对比度断言按 WCAG 相对亮度计算，包含亮色主/次/弱文字、主操作标签，以及暗色主/次/弱文字、主操作标签，阈值 4.5:1。
- `npm run typecheck --prefix integrations/dsh-workbench` → 退出码 **0**。
- `npm run build:platform --prefix integrations/dsh-workbench` → 退出码 **0**；产出正式客户端并验证原型快照 `24e1cc6b2df9b3c6f38477f71976344743ac750556b3c1d3ad631cde54238061`（611 个文件）。
- 真实浏览器预览（隔离安装：DSH `0.3.0-rc.4`、独立 `.local/theme-preview/home`、独立端口 `127.0.0.1:3197`、独立进程、通过正式账号层建立隔离会话）：浅色测得 `accent=#24231f`, `surface=#ffffff`, `canvas=#f5f4ef`；深色 `accent=#ece5d8`, `surface=#1b1a18`, `canvas=#111110`。共 8 张 1600×1000 截图见证据 README。
- 首页（当前静态图谱渲染）、数据中心（真实数据：51 可访问数据 / 51 数据源 / 5,002 记录）、AI 中心、共享配置（真实成员/角色/登录账号表）在浅/深模式下均无水平溢出、`pageErrors=[]`；侧栏/输入区由公共 token 随主题变色，结构与交互未改。
- 本地固定实例重启后复核（`http://127.0.0.1:3103/workbench`，经由现有开发登录表单真实会话）：首页、数据中心、AI 中心、共享配置四个路由实际加载最终顶部导航与主题，数据中心真实目录数据正常显示，共享配置成员/登录账号表可读，`pageErrors=[]`；应用中心在当前本地“工作台操作员”账号下返回业务权限提示 403（与改造前基线一致，非样式/脚本异常）。重启后 `dev:status` 返回平台/API 均运行，HTTP 3103 返回 200。最终观察为只读，未执行业务写入。
- 全部验证仅只读观察，没有业务写入、模型消息或修改 DSH 设置。
- 用户截图要求把六个应用入口放到顶部中央后，最终导航在 1440×1000 浅色下六项全部可读且居中，在 1024/768/390 下自动退化为图标模式、仅当前项显示文字，无横向溢出；深色 1600×1000 当前项为暖象牙底+墨字。首页与五个中心均通过顶部导航实际点击切换成功，`pageErrors=[]`。独立预览中的应用 API 缺账号/授权而显示错误态，只用于验证导航/主题/布局，不能作为业务成功态证据。证据见 [应用级顶部导航记录](../../integrations/dsh-workbench/verification/ui-nav-20261223/README.md)。

证据与截图清单：[主题验证 README](../../integrations/dsh-workbench/verification/ui-theme-20261222/README.md)。

### 未通过 / 未完成

- 最终完整宿主测试复跑（包含本次新增回归后）→ 退出码 **1**：**718 tests，689 pass，1 fail，28 skipped**。唯一失败仍为 `test/semantic-api-host.test.mjs:140` 的 `TypeError [Error]: fetch failed` / `read ECONNRESET`，与本次改动前同一既有项；定向 `platform-theme + platform-navigation + data-center-client` 11/11 通过。不能报告全量宿主测试全绿。
- **应用中心成功态**未在隔离预览完成：后端按配置只接受 `webOrigin=http://127.0.0.1:3103`，隔离 origin3197 的真实 `proposals/list` 返回 403（同源保护）。已保留错误态日志而不把错误态当通过截图；static contract/typecheck/build 覆盖自有样式，正式实例更新后的成功态仍需在3103补验。
- 固定实例重启后仅完成真实登录下的只读导航/主题复核；应用中心受当前本地账号缺少执行策略/授权影响仍为权限提示态，未获得成功态截图；真实企业账号下的完整 `test-platform-browser.mjs` 等端到端浏览器脚本未全套重跑。
- `node scripts/quality-gate.mjs` → 退出码 **0**，29 项检查全部 PASS、0 警告、0 失败（基线 `426806e0`）。该门禁是仓库技术约束合并检查，不替代全量测试；上述 1 项既有宿主测试失败仍按未通过保留。
- 已按本地开发流程 `npm run dev:restart` 重启本地固定实例以加载最终构建；独立隔离预览进程已停止。未提交、未推送，也未执行生产发布。生产环境仍需走既有 CI/发布流程并在企业账号下补验。

## 4. DSH 升级影响结论

可以把这个视觉风格用于 MetaOntoOS，而**不增加 DSH 内核耦合**。本轮全部颜色覆盖走官方 `theme.overrideTokens`；CSS 限定在 MetaOntoOS 自有标记，不改 DSH 原生组件 DOM/CSS/包，不复制会话。

这不等于“升级零适配”：仓库 DSH 已升级到 `0.3.0-rc.4`，已有宿主兼容适配层。若未来 DSH 改动官方 token集合或自有页面挂载契约，应只调整主题/宿主适配边界，并在隔离 HOME 与独立端口重跑主题、类型、构建、真实页面和官方 smoke；不应通过覆写 DSH 内部来维持外观。

## 5. 最终门禁记录

| 检查（2026-12-23 最终代码） | 退出码 | 结果 |
| --- | --- | --- |
| 定向回归 `platform-theme` + `platform-navigation` + `data-center-client` | 0 | 11/11 通过（3 + 4 + 4） |
| `npm run typecheck --prefix integrations/dsh-workbench` | 0 | tsc 无错误 |
| `npm run build:platform --prefix integrations/dsh-workbench` | 0 | 正式客户端构建成功（611 files；最终客户端 4,183,125 bytes） |
| `npm test --prefix integrations/dsh-workbench` | 1 | 718 tests / 689 pass / 1 fail / 28 skipped；唯一失败为既有 `semantic-api-host.test.mjs:140` 的 `fetch failed / ECONNRESET`，未修复，不报告全绿 |
| `node scripts/quality-gate.mjs` | 0 | 29 项 PASS / 0 警告 / 0 失败 |

未提交、未推送；本地固定 `3103/3104` 实例已由 `npm run dev:restart` 重启加载最终本地构建，并完成真实登录只读复核。生产环境未发布，仍需按既有流程发布后在企业账号下补验应用中心等业务成功态。
