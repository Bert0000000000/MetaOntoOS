# MetaOntoOS 应用级顶部导航验证（2026-12-23）

## 范围与边界

用户要求把 MetaOntoOS 的六个应用入口（首页、本体中心、数据中心、AI 中心、应用中心、共享配置）从宿主侧栏移到主区顶部中央，与暖色纸面主题保持同一视觉语言。

实现仅消费 MetaOntoOS 自有标记、主题变量、React 组件和宿主公开的 `ctx.theme.overrideTokens`、`ctx.layout.selectPanel` 与 `mainPages` 注册契约；没有改 DSH 安装包、原生会话、工作区、输入组件或内部 CSS/DOM，也没有把离线原型的虚构业务接入正式后端。正式模式下不再向宿主 `sidebar.panellist` 重复注册五中心入口，所以用户截图中的“侧栏五中心 + 顶部导航重复”已消除；DSH 自己的“新会话/会话树/输入区”保留。

## 实现

- `src/framework/PlatformNavigation.tsx`：语义 `<nav aria-label="MetaOntoOS 工作台导航">`，六项使用 `<button aria-current="page">`；首页与五个中心共享组件、图标和 `ctx.layout.selectPanel` 切换。
- `src/framework/platform-navigation.css`：自有 `moo-platform-nav*` 样式；宽屏图标+文字居中，当前项暖白凸起；窄屏仅当前项显示文字、其余保留图标与可访问名称；移动端首页导航自动换行。颜色只用 `--moo-color-*`，无 `!important`、原始业务色或 DSH 私有类。
- `src/framework/HomePage.tsx`：自有首页标题栏中央挂载导航，不移动原有面包屑、账户与“新建对话”。
- `src/client.tsx` + `src/client.mjs`：原始 `PlatformOntology/PlatformApplication/PlatformData/PlatformAi/PlatformShared` 保持不变；`applyWorkbench` 新增可选 `framePage`，仅在正式注册层将五中心页面包入 `PlatformCenterFrame`，不改变中心页面 props、数据服务或测试契约。
- `test/platform-navigation.test.mjs`：4 项回归，覆盖六项顺序/标签/语义/图标、注册层只包一次且不改变 props、正式模式唯一导航及深色可读性。

## 真实浏览器证据

环境：Windows、Node 26.14、仓库隔离安装 DSH `@deepseek-ai/dsh@0.3.0-rc.4` 与真实构建出的正式 MetaOntoOS 客户端，在独立预览 `http://127.0.0.1:3197` 与独立 `.local/theme-preview/home` 中由 headless Chromium 驱动。独立预览没有正式后端账号/授权，因而首页图谱、数据中心、应用中心等显示离线或错误态；这些运行仅证明**导航、主题、布局及切换**，不证明各中心真实业务成功态，也没有写数据库、发模型消息或改 DSH 设置。

| 证据 | 内容 |
| --- | --- |
| [baseline-1600.png](baseline-1600.png) | 改造前：暖色主题已生效，但六中心仍在宿主侧栏，主区顶部无 MetaOntoOS 应用级导航 |
| [nav-live-1600.png](nav-live-1600.png) / [nav-live-1600-AI.png](nav-live-1600-AI.png) | 1600×1000 浅色：六项图标+完整文字居中，切换 AI 中心，右侧宿主操作保持 |
| [nav-live-1440.png](nav-live-1440.png) / [nav-live-1440-AI.png](nav-live-1440-AI.png) | 1440×1000 浅色：六项标签全部可读且居中 |
| [nav-live-1280.png](nav-live-1280.png) / [nav-live-1280-ONTO.png](nav-live-1280-ONTO.png) | 1280×1000：响应式间距收紧，仍保留六项完整标签 |
| [nav-live-1024.png](nav-live-1024.png) / [nav-live-1024-ONTO.png](nav-live-1024-ONTO.png) | 1024×1000：仅当前项显示文字，其余五个图标带 title/可访问名；中心页外部宿主标题栏独立存在，自有顶栏位于其上方 |
| [nav-live-768.png](nav-live-768.png) / [nav-live-768-AI.png](nav-live-768-AI.png) | 768×1000：DSH 原生侧栏折叠为图标栏，顶部六项仅当前项带文字，不溢出 |
| [nav-live-390.png](nav-live-390.png) / [nav-live-390-ONTO.png](nav-live-390-ONTO.png) | 390×1000：DSH 移动布局下首页标题、导航分两行，五中心为满宽自有顶栏；六项不溢出、当前项文字可见 |
| [nav-live-dark-1600.png](nav-live-dark-1600.png) / [nav-live-dark-1600-AI.png](nav-live-dark-1600-AI.png) | 1600×1000 深色：墨底、深轨，当前项暖象牙底+墨字；未出现白块或不可读文字 |
| [final-1440.png](final-1440.png) 及 `final-1440-*.png` | `framePage` 重构后的最终客户端实跑：首页及五中心逐项点击切换成功；桌面中心自有顶栏六项全标签居中，页面契约未变 |
| [live-3103-home.png](live-3103-home.png)、[live-3103-data.png](live-3103-data.png)、[live-3103-ai.png](live-3103-ai.png)、[live-3103-shared.png](live-3103-shared.png)、[live-3103-app-permission.png](live-3103-app-permission.png) | 本地固定实例经 `npm run dev:restart` 加载最终构建后的真实登录只读复核（1600×1000）：首页、数据中心、AI、共享配置收到真实业务数据并显示最终顶部导航；应用中心为本地账号权限提示态，未冒充成功态 |

隔离预览浅色与深色探针均退出码 0、`pageErrors=[]`；1440/1280/1024/768/390 与深色 1600 七组尺寸截图已逐张检查。截图中右下角“会话账号绑定不可用（HTTP 405）”与页面业务错误来自隔离预览 env/账号边界，是宿主真实状态，不是本次导航或主题引入的 console error。固定实例重启后的真实登录探针同样退出码 0、`pageErrors=[]`，浅色 token 测得 `accent=#24231f / surface=#ffffff / canvas=#f5f4ef`。

## 命令证据

| 命令（在仓库根执行） | 退出码 | 结果 |
| --- | --- | --- |
| `node --test integrations/dsh-workbench/test/platform-navigation.test.mjs` | 0 | 4/4 通过 |
| `node --test integrations/dsh-workbench/test/platform-theme.test.mjs` | 0 | 3/3 通过 |
| `node --test integrations/dsh-workbench/test/data-center-client.test.mjs` | 0 | 4/4 通过，验证重构未破坏现有页面契约 |
| `npm run typecheck --prefix integrations/dsh-workbench` | 0 | tsc 无错误 |
| `npm run build:platform --prefix integrations/dsh-workbench` | 0 | 正式客户端构建成功，611 files |
| `npm test --prefix integrations/dsh-workbench` | 1 | 718 tests / 689 pass / 1 fail / 28 skip；唯一失败为既有 `semantic-api-host.test.mjs:140` 的 `fetch failed / ECONNRESET`，不在本次表现层改动范围，未修复也不报告全绿 |
| `node scripts/quality-gate.mjs` | 0 | 29 项 PASS / 0 警告 / 0 失败（仓库技术约束合并门禁；不替代全量测试） |

## 未验证 / 边界

- 已执行 `npm run dev:restart` 并确认本地固定 `127.0.0.1:3103` 加载最终构建，完成真实开发登录下的只读导航/主题/布局复核；独立验证用预览进程（3197）已停止，固定实例保持运行。未发布到生产环境。
- 本地“工作台操作员”账号的应用中心返回业务权限提示（HTTP 403，与改造前基线一致），因此真实应用中心成功态、业务写入和企业身份端到端回归仍未验证；未整套重跑既有 `test-platform-browser.mjs` 等脚本，生产发布后应补跑。
- 本目录摘录的隔离预览仅用于导航/主题/布局；`live-3103-*` 为本地真实会话只读证据，均非生产成功态或真实业务操作证据。
