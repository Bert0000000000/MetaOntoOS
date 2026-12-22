# MetaOntoOS 暖色纸面主题验证（2026-12-22）

> 后续交付：用户确认暖色风格后进一步要求把六中心放到顶部中央；最终导航、宿主侧栏去重、`framePage` 注册隔离及最新测试计数以[应用级顶部导航验证（2026-12-23）](../ui-nav-20261223/README.md)和[暖色纸面交付记录](../../../../docs/development/2026-12-22-workbench-paper-theme.md)为准。下文保留主题首轮验收的实测范围与截图。

## 范围

把已确认的 `docs/prototypes/application-generation-demo.html` 暖色纸面、炭黑主操作、细描边与克制圆角应用到正式 MetaOntoOS 客户端。主题层仍只通过 DSH 官方 `theme.overrideTokens` 投射颜色，并使用 MetaOntoOS 自己的 `--moo-*` 角色变量与自有 `.moo-*` / `[data-metaontoos-main]` 选择器；没有修改 DSH 安装包、核心 DOM、内部类名、会话或输入组件。官方侧栏、顶栏、对话输入区继续由宿主渲染，只随公开 token 变色。

## 结构改动

- `integrations/dsh-workbench/src/framework/theme.ts`
  - 亮色从白/金棕色改为原型的中性暖纸 `#f5f4ef`、白卡 `#ffffff`、暖边 `#e8e5de`、炭墨 `#24231f`；主操作/hover/active/link 使用炭黑 `#24231f` / `#11110f` / `#efede8`。
  - 柔和状态色采用原型语义：成功 `#177550`、提醒 `#98560d`、错误 `#b83a42`；深色镜像使用暖象牙操作 `#ece5d8`、墨底 `#111110`、暖深卡 `#1b1a18`。
  - 浅色 tertiary/caption 取 `#6e695f`（比静态原型稍深，保证白底与纸底均达到 WCAG AA 普通文本对比度）；主字/次字/亮暗主操作标签与状态色的对比度由回归测试计算。
- `integrations/dsh-workbench/src/framework/theme.css`
  - 同步 `--moo-color-*` 的亮/暗回退角色及 16px 卡片、10px 控件、轻阴影 token。
  - 保留 owned legacy 页面、品牌/登录、iframe 的 `data-metaontoos-theme` 桥接；该桥接与旧主题测试仍按各自边界工作。
- `integrations/dsh-workbench/src/framework/workbench-theme.css`（新自有样式，约 292 行）
  - 仅选 MetaOntoOS 自有范围：`[data-metaontoos-main]`、`.moo-*`、`.mp-login*` 与主题自己的 `--moo-*` 变量；无 `!important`、无原始十六进制颜色、无 DSH 私有类选择器；深色由语义 token 自动切换。
  - 统一自有页面的字体节奏、标题字距、表单控件圆角/高度/hover/focus、按钮按压反馈、reduced-motion；应用中心自有组件采用白卡、细边、轻阴影与炭黑/软灰选中态。
  - 首页、数据中心、AI 中心、共享配置沿用既有信息架构与功能；数据表、标签、对话框仍由原组件渲染。
- `integrations/dsh-workbench/src/client.tsx`
  - 在 `applicationStyles` 之后并入 `workbenchThemeStyles`，确保自有页面在基础业务样式之后消费同一主题；功能与数据逻辑未改。
- `integrations/dsh-workbench/test/platform-theme.test.mjs`（新增）
  - 锁定亮/暗调色板与关键官方 token 映射、共享别名回退、9 组文本/按钮对比度 ≥ 4.5、样式打包顺序、无 `!important`/原始色/原生 token 直用、无 DSH 内部样式导入，以及公开 `theme/change` 订阅。

## 真实浏览器证据

环境：Windows，Node 26，DSH `@deepseek-ai/dsh` 与各客户端 UI SDK `0.3.0-rc.4`，本地 headless Chromium（Playwright 运行时锁在 `.github/ci`）。在独立预览 `http://127.0.0.1:3197`、独立 `.local/theme-preview/home` 与独立进程运行本轮构建；通过正式账号登录层建立隔离会话，仅查看页面，不发送模型消息、不执行写操作。固定 `3101/3103` 实例未重启、未作为本轮新客户端验收对象。

| 证据 | 内容 |
| --- | --- |
| [home-after.png](home-after.png) | 浅色首页：暖纸底、白卡、炭黑“进入本体中心” |
| [data-after.png](data-after.png) | 浅色数据中心：真实目录快照 51 可访问数据/51 采集源/5,002 记录，表单/标签/表格重绘 |
| [ai-after.png](ai-after.png) | 浅色 AI 中心：白卡、炭黑主操作、圆角控件 |
| [shared-after.png](shared-after.png) | 浅色共享配置：真实成员/角色/登录账号表格在新纸面卡片内 |
| [home-after-dark.png](home-after-dark.png) | 深色首页：`#111110` 墨底、暖象牙主操作、暖线框 |
| [data-after-dark.png](data-after-dark.png) | 深色数据中心：真实数据行可读，状态标签/输入框保持语义对比 |
| [ai-after-dark.png](ai-after-dark.png) | 深色 AI 中心 |
| [shared-after-dark.png](shared-after-dark.png) | 深色共享配置 |
| [probe-light.log](probe-light.log) / [probe-dark.log](probe-dark.log) | 隔离预览计算样式、token、视口宽度与 `pageErrors=[]` |
| [ui-theme-baseline](../ui-theme-baseline/) | 改造前对照（历史基线，仅用于比较；旧版金色/冷灰不是新主题失败） |

实测（1600×1000）：

- 浅色：`accent=#24231f`、`surface=#ffffff`、`canvas=#f5f4ef`；数据根背景计算值 `rgb(245,244,239)`。
- 深色：`accent=#ece5d8`、`surface=#1b1a18`、`canvas=#111110`；数据根背景 `rgb(17,17,16)`。
- 首页、应用、数据、AI、共享根节点 width 均为 1600、无水平溢出；两轮 `errors=[]`。
- 应用中心截图未纳入本轮交付：隔离预览的 `proposals/list` 被后端同源策略拒绝（403），不能把错误态当作成功态视觉验收。应用中心自有样式由静态回归、类型检查与构建覆盖；其成功态的真实账号截图留待允许该 origin 的正式实例更新后补验。
- 本轮预览的服务端业务数据读取为只读；没有写入数据库、没有发送模型消息、没有改 DSH 设置。截图中的历史时间/数量来自现有本地数据。

## 命令证据

| 命令 | 退出码 | 结果 |
| --- | --- | --- |
| `node --test integrations/dsh-workbench/test/platform-theme.test.mjs` | 0 | 3 tests / 3 pass / 0 fail（含新增对比度断言） |
| `npm run typecheck --prefix integrations/dsh-workbench` | 0 | 客户端类型检查通过 |
| `npm run build:platform --prefix integrations/dsh-workbench` | 0 | 正式客户端构建通过（本次构建快照 `24e1cc6b…`，611 files） |
| `node --test integrations/dsh-workbench/test/*.test.mjs`（等价 `npm test --prefix integrations/dsh-workbench`） | 1 | 主题首轮时 714 tests / 685 pass / 1 fail / 28 skip；加入导航回归后的最终结果为 718 tests / 689 pass / 1 fail / 28 skip。唯一失败仍是 `semantic-api-host.test.mjs:140` 的 `fetch failed / ECONNRESET`，未修复，按未通过记录 |
| `node scripts/quality-gate.mjs` | 0 | 29 项检查全部 PASS，0 警告，0 失败（合并技术约束；不替代全量测试） |

## 边界与后续

- 本轮是界面/主题层改造，不是把离线原型里的虚构 FDE/应用中心功能搬入正式后端；正式页面的信息架构与真实接口契约保留。
- 不影响 DSH 升级指**没有改 DSH 内核或私有实现**，并非承诺升级零改动：若官方 `theme.overrideTokens` 或自有页面挂载契约变化，需在独立预览跑本主题回归与仓库升级 smoke。
- 正式实例若已运行旧进程，需按项目既有发布流程在版本验证后重启并让客户端加载新构建；本轮未执行固定实例重启/发布。
