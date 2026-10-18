# MetaOntoOS 正式前端

正式工程起点为 React + TypeScript + Vite 官网与登录。平台主页面继承官方 dsh 独立插件；本体对象目录、四步创建及草稿箱现通过 NestJS/Drizzle 保存到现有 Supabase PostgreSQL。

## 目录与职责

```text
frontend/
├─ package.json                  npm workspace 与统一命令
├─ package-lock.json             精确依赖锁定
├─ tsconfig.base.json            共享严格类型设置
├─ apps/website/
│  ├─ index.html                 页面元数据与入口
│  ├─ public/                    本地品牌图标
│  ├─ dev/                       有来源校验的本地工作台代理
│  ├─ vite.config.ts             开发热更新、/website/ 构建基路径
│  └─ src/
│     ├─ app/                    路由与应用入口
│     ├─ components/             品牌、图标、动效设置与原创空间粒子视觉
│     ├─ features/marketing/     官网介绍、问题探索与交互架构
│     ├─ features/auth/          登录页面与前端体验入口
│     ├─ features/leads/         意向登记表单、本地仓储与校验
│     ├─ services/               平台入口适配，后续服务接入边界
│     └─ styles/                 设计变量、基础、官网与登录样式
├─ tests/                        校验、代理与真实浏览器验收
└─ verification/                 本轮截图与验收报告
```

dsh 适配在 `../integrations/dsh-workbench/`，该插件复用宿主 React 与现有 esbuild。2026-10-15 起本体对象目录与建模首版直接加载 React 业务页面；本体全部建模页签及共享配置使用原生业务页面，其余中心显示未开放边界；独立原型保留供设计参考。

正式首页及后续中心页面按[正式业务前端技术方案](../docs/architecture/frontend-technology.md)推进。[业务包 packages/workbench](packages/workbench/README.md)交付对象目录、对象/属性管理、四步创建及独立草稿箱，正式平台采用HTTP数据接口；首页读取同一服务端模型，关联语义、关系、动作/编排、来源绑定、规则、预览与版本通过真实建模API持久化；正式页面不提供原型入口。

## 开发与生产预览

日常完整平台入口固定为 [3103](http://127.0.0.1:3103/)，在仓库根目录使用 `npm run dev`、`npm run dev:restart`、`npm run dev:status`。详见[固定开发环境](../docs/development/local-environment.md)。以下 Vite 热更新和 3101 示例用于独立设计与隔离验收。

在本目录运行：

```powershell
npm ci --ignore-scripts --no-audit --no-fund
npm run dev
```

开发入口：[http://127.0.0.1:5174/website/](http://127.0.0.1:5174/website/)，支持保存文件后热更新。官网与登录可独立设计。登录进入官方工作台时，还需运行下述本地 dsh 平台实例。

先在前端目录构建：

```powershell
npm run build
npm test
```

按 [backend/README.md](../backend/README.md)先启动本体业务API，再在 `../integrations/dsh-workbench/` 运行 `npm run start:platform`。首次环境安装遵循该包 [FRONTEND.md](../integrations/dsh-workbench/FRONTEND.md)，已有环境保留原 `.local` 依赖与工作区即可。

生产构建的本地访问路径为：

- [官网](http://127.0.0.1:3101/)：根路径始终展示公开官网，登录后也不会自动替换为工作台。
- [登录](http://127.0.0.1:3101/login)：独立登录页，登录成功进入工作台，退出后回到此页。
- [工作台](http://127.0.0.1:3101/workbench)：未登录时跳转登录页；已登录可直接进入并刷新。工作台内打开官网后，“进入工作台”返回当前面板，保留会话。

旧 `/website/` 与 `/website/login` 入口继续兼容；`/website/assets/` 保留为构建资源路径。公网 IP／域名使用同样的三个页面入口。官方 dsh 的资源与 API 路径保持现有规则，页面映射、登录交换和尾部斜杠由本项目宿主适配。

构建产物 `apps/website/dist/` 独立于源码。平台实例启动时记录允许托管文件的哈希，拒绝越界与修改后的产物。更新生产构建后需重启**自己的 3101 平台实例**加载新清单；开发热更新用 5174 即可。原 3099 布局工作台继续保留。

## 页面与状态

官网采用黑、白、银灰设计，包括平台定位、客户问题、平台架构、联系方式和意向登记。原创 Canvas 空间粒子球体、轨道、关系图与滚动呈现提供视觉动效；支持暂停、系统减少动态效果、离屏与后台停止绘制。没有远程字体、跟踪、虚构客户或成效统计。

官网动效增强：粒子球包含沿网络移动的信号、轨道光迹、扫描纬线与鼠标惯性；平台和方案图显示方向光流；架构选择同步切换连接脉冲，鼠标悬停提供局部光照与轻微倾斜。章节分层进入，顶部显示阅读进度。动效由独立 `styles/motion.css` 与 `useWebsiteMotion` 管理，离屏图形暂停，触屏减少粒子与绘制分辨率。页脚“暂停动效”统一关闭 Canvas、SVG 与装饰动画，系统减少动态效果设置自动生效。

动效默认跟随浏览器设置。启用了“减少动态效果”时，首屏“播放特效”仍可显式开启 Canvas、SVG 与 CSS 动画，无需更改系统设置。手动播放或暂停仅保存在此浏览器的动效偏好中，刷新以及进入登录页后沿用；页脚“跟随系统”可恢复默认。首屏和页脚控制都反映实际播放状态。

登录页使用独立的全页背景层：放大的粒子球、光流、轨道和空间网格贯穿左侧，文案叠在背景上方。右侧取消外层卡片边框、底板、模糊和阴影，让文字、输入框与按钮悬浮在背景中；输入框各自保留轻薄玻璃表面，文字对比度同步提高。手机布局保留同一悬浮效果，画布随页面高度调整，不遮挡表单或导航。背景绘制的像素倍率上限为1.25，继续遵循既有动效偏好及后台暂停。

登录页背景进一步强化了浮动粒子、节点光晕、信号拖尾和轨道亮点，保留黑白银灰视觉。左侧中文文案优先使用系统黑体 `SimHei`，桌面主标题最大60px、字重800，副文案18px并加粗；窄屏按宽度缩小标题，保持完整两行内容。无需下载字体，缺少黑体的设备沿用中文无衬线字体回退。

用户确认官方联系方式“待公布”。意向登记仅在同意后保存当前浏览器一条记录，可刷新读回、修改、导出和删除；不会发送团队。界面和导出副本均明确此边界。

固定3103环境的登录现使用真实Supabase Auth邮箱密码账号，通过同源宿主代理和NestJS身份服务建立HttpOnly应用会话。首个管理员使用根目录`npm run auth:setup`打开初始化表单，由本人设置密码；共享配置管理员可以为有效人员创建登录账号。合法初始化入口会兑换10分钟加密HttpOnly授权cookie，支持同一浏览器刷新和新标签页继续；原始初始化令牌和provider凭据不进入DOM，密码和令牌不写入localStorage或sessionStorage。当前原生dsh工作台限共享配置管理员进入；SMTP找回、SSO/MFA及原生多账号会话隔离另行实施，详见[账号接入记录](../docs/development/2026-10-15-account-auth.md)。

没有Auth配置的隔离原型/历史CI可显式使用原有loopback预览分支，该分支仍要求同源POST。开发代理保留非本页Origin；其他本地端口也被拒绝。账号模式故障不会降级预览，平台退出回到官网的正式登录页。

## 检查

```powershell
npm run typecheck
npm test
npm run test:entry
npm run test:browser
npm run test:motion
npm run test:motion-preference
npm run test:login-background
```

`test:entry` 自动构建隔离官网和客户端，使用临时端口、独立 dsh home 与明确标注的 HTTP 身份 fixture，验证三个入口、登录、刷新、内嵌官网、退出、旧链接和手机布局。不连接真实 Auth 服务、业务数据库或模型；报告与截图写入仓库根目录 `.local/entry-routing/verification/`。此项也纳入平台浏览器 CI。

`test:browser` 检查 3101 的实际生产构建，同时核对 5174 的代理来源拒绝，因此需先启动这两个自己的实例。默认使用本机 Codex 配置的 Playwright；可设置 `METAONTOOS_PLAYWRIGHT_PACKAGE` 为另一个已安装 Playwright 的 package.json。检查仅使用虚构登记资料，不保存浏览器 cookie 或输出访问凭据。

`test:motion` 对实际图像帧、关系图流动、离屏冻结、架构悬停/选择、暂停/恢复、减少动态效果以及 390/768 触屏布局作浏览器检查。可通过 `METAONTOOS_WEBSITE_ORIGIN` 指向 5174 开发页面或 3101 生产预览。

`test:motion-preference` 复现减少动态效果下的实际问题，并验证显式播放同时恢复 Canvas/CSS/SVG、刷新保留选择、暂停与恢复跟随系统、登录页沿用以及390px首屏入口。

`test:login-background` 验证登录背景覆盖范围、真实连续绘制、登录按钮接收点击、1440/1280/2017宽桌面与390/768布局，以及减少动态效果时的静态背景。

结果与截图见 [verification/README.md](verification/README.md)。锁定 React `18.3.1`、TypeScript `5.9.3`、Vite `6.4.3`，不改变官方 dsh `0.2.1-alpha.2`。
