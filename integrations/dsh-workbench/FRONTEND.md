# 统一前端框架：平台登录与 dsh 首页

2026-10-14 新增 `src/client.tsx` 与 `src/framework/`，使用 React + TypeScript，复用宿主 React 和主题。登录使用统一浏览器模态层；配置加载、失败、登录检查和退出共用焦点边界。首页提供本体、数据、AI、应用与共享配置入口，以及原生对话和账户退出。中心继续使用现有模块主页面与官方对话辅助栏。

## 本体星图首页

用户已要求用本体星图替换平台首页，加载全部本体对象。首页复用 [星图效果稿](../../docs/prototypes/orbit/index.html)，画布无标题，搜索固定底部居中，右上显示本体对象、业务关系和自身属性数量；仅保留一个 2D/3D 切换开关。下钻时父级在左、当前对象居中、直属下级或自身属性在右，父级节点可直接点击返回。平台账户、五中心侧栏和官方对话输入继续可用。

`ontology-orbit-model.ts` 只读本体中心当前保存的工作副本；未保存时通过现有 `/metaontoos/assets/` 路径读取与本体中心相同的模型种子。所有节点、层级、关系及统计均由该模型推导，平台首页不使用效果稿的固定 24 个对象。有效空模型显示 0，读取失败显示暂无数据；不读取实体记录，不写入本体模型或发布版本。页面区分当前本地模型与初始示例。

客户端构建会核对导航目标是否属于当前已验证快照。仅更新首页客户端时，AI 中心继续使用当前快照已有入口；完整快照包含独立 AI 页面后自动使用新入口，避免并行页面开发导致已运行版本出现 404。

进入首页、同源文档保存、窗口恢复焦点会重新读取；保留对象、搜索、模式和属性选择，已删除对象返回总览。画布通过当前平台客户端打包，不修改各中心不可变快照；原型脚本仍从受保护、经哈希核对的模块路径加载。官方对话输入的实际高度用于画布和搜索避让。

执行 `npm run test:home`（`test:dashboard` 同样指向当前首页验证），见[星图首页验收](verification/orbit-home/README.md)。原 Dashboard 设计及验收保留为[历史](verification/home-dashboard/README.md)，不作为当前首页的通过证据。

## 统一主题

首页、五中心、主导航与官方对话输入采用 [React 官网配色](https://github.com/reactjs/react.dev/blob/main/colors.js)：灰阶表面与青蓝强调色，跟随浅色、深色或系统外观。`framework/theme.ts` 使用 dsh 官方 `theme.overrideTokens` 注册可撤销的颜色层；`theme.css` 提供统一的 `--moo-color-*` 语义变量。浅色主色为 `#087EA4`，深色为 `#58C4DC`，深色画布为 `#23272F`；成功、警告和错误使用独立语义色。

现有模块仍为固定 HTML 原型，主题适配只调整自有同源 iframe 的运行时颜色；随文档加载、页面切换和宿主主题变化同步，卸载时清理自有样式与标记。不会修改固定快照或业务草稿。验证与截图见[统一主题验收](verification/unified-theme/README.md)。

用户已确认当前设计作为其他页面的统一基准，后续列表、详情、表单、抽屉和弹窗均须继承。配色、顶部面包屑、页面层次、输入窗口和响应式规则见[全平台页面设计基准](../../docs/architecture/frontend-technology.md#全平台页面设计基准2026-10-14-用户确认)，已补齐的子页面细节与浏览器检查见[页面一致性验收](verification/page-design/README.md)。

## 统一图标

平台图标统一维护于 `src/icons.mjs`，使用 24 单位画布、1.75 线宽与圆角端点的 SVG。侧栏、首页指标、中心卡片和辅助操作直接复用 `PlatformIcon`；图标继承当前主题颜色。`src/module-icons.mjs` 在同源本体模块运行时复用同一绘图定义，保持对象目录、模块导航与树节点展开图标一致，并跟随页面重新渲染更新。图标只负责展示，导航和业务动作仍使用现有按钮及处理器。验收见 [统一图标](verification/icons/README.md)，复跑 `npm run test:icons`。

## 安装与启动

正式官网与登录现在位于 [frontend/](../../frontend/README.md)。在前端目录完成依赖安装并运行 `npm run build`，再启动本平台实例；官网地址为 `/website/`，登录为 `/website/login`。平台还提供有严格同源与 loopback 条件的本地体验跳转，配置 Supabase 后关闭。直接访问旧官方认证入口的方式仍保留。

首次安装时先运行 `npm ci --ignore-scripts --no-audit --no-fund` 建立包根工程依赖，再运行 `npm run setup` 建立独立 dsh 运行环境。已有正在运行的 `.local` 环境时保留它，只安装包根依赖即可。

```powershell
npm run typecheck
npm test
npm run build:platform
npm run start:platform
```

平台入口使用 `http://127.0.0.1:3101/` 和独立 `.local/platform/home/`，访问凭据位于 `.local/platform/runtime.json`。平台构建生成 `.local/platform/plugin/`，不覆盖既有 `lib/client.js`；原工作台服务可继续运行。首次建立同一浏览器访问时使用该 runtime 文件的 `entryUrl`，随后地址自动去除凭据：

```powershell
Start-Process -FilePath ((Get-Content -Raw .local/platform/runtime.json | ConvertFrom-Json).entryUrl)
```

`start:platform` 和 `build:platform` 默认沿用已验证的模块快照；首次 `setup` 创建该快照。更新模块源页面时另行执行 `npm run build` 采集新版本。平台客户端与原工作台客户端分别构建。

## 身份接入

用户确认尚无 Supabase 环境。本地登录页因此显示身份服务待配置，并提供“进入本地预览”；预览只在当前浏览器会话恢复，退出会清除该状态。

接入时在启动进程配置 `METAONTOOS_SUPABASE_URL` 与 `METAONTOOS_SUPABASE_PUBLISHABLE_KEY`，仅接受公开 publishable/anon key，拒绝 secret 和 service_role。配置完整后自动禁止预览。`METAONTOOS_ALLOW_PREVIEW=false` 可关闭未配置环境的预览入口。

SDK 固定为 `@supabase/supabase-js@2.117.3`，通过密码登录、`getUser()` 验证、会话变化和本地退出管理前端身份。默认使用 sessionStorage，不保存密码；退出网络失败也撤销当前页面身份并清理缓存。参考 [Supabase getUser](https://supabase.com/docs/reference/javascript/auth-getuser) 与 [会话变化回调](https://supabase.com/docs/reference/javascript/auth-onauthstatechange)。

前端登录不是宿主的企业授权适配。官方本地 cookie 仍代表同一操作者；企业多用户的工作区、会话、事件和工具隔离，以及业务 API 授权，需服务端另行接入。真实 Supabase 登录未作环境验收，各中心仍使用模块原型。

## 验证

截图、检查结果和复跑方式见 [平台前端验收](verification/platform-frontend/README.md)。框架严格类型检查使用 TypeScript `5.9.3`，插件构建继续使用 esbuild `0.25.12`，React 为官方宿主依赖。
