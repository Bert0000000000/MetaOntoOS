# Platform Frontend Framework Implementation Plan

> **For agentic workers:** Use independent agents for auth, homepage and review; preserve concurrent WIP.

**Goal:** 完成平台登录页与继承官方 dsh 的统一首页。

**Architecture:** 新增 client.tsx 包装现有 client.mjs，登录使用 shell.overlay 独立注册，首页使用 main 与 sidebar.panellist。通过受官方 admission 保护的独立配置路由提供公开认证配置。登录与首页组件分别实现；不占用对话 dock 的 shell.bottom。

**Tech Stack:** dsh 0.2.1-alpha.2、宿主 React 18、TypeScript 5.9.3、Supabase JS 2.117.3、esbuild 0.25.12。

**Spec:** ../specs/2026-10-14-platform-frontend-framework.md

## Global Constraints

- 不覆盖并行 client.mjs/conversation-dock.mjs；不修改官方依赖核心。
- React external，TS严格；新样式限定 moo 类名。
- 不请求模型、不伪造身份/统计；真实 Supabase 未配置时仅明确本地预览。
- 保留 3099 与既有 home，3101 使用独立 platform home/receipt。
- 前端 gate 不充当服务端业务授权或多用户隔离。

## Tasks

- [x] 登录：auth.ts、AuthGate.tsx、login.css；先验证公开配置和预览持久化边界；实现 SDK 登录、恢复、退出及可访问表单。
- [x] 首页：HomePage.tsx、home.css；全部中心和对话按钮触发传入回调，布局适配390px，账户可退出。
- [x] 接入：platform-host.mjs 与测试验证官方admission401/403、仅GET/HEAD、公开字段、拒绝管理key；client.tsx 注册品牌、首页、身份桥和全局gate；tsconfig、锁文件和构建入口接入。
- [x] 验证：类型检查、既有及新增单元测试、独立宿主构建、真实浏览器预览进入/恢复/退出/中心导航/官方对话、桌面与窄屏截图。
- [x] 复核：独立审查新增代码与权限边界，修正问题，记录启动方法和实际验收范围。

## 实际结果

严格类型检查、19项单元测试与9项浏览器验收通过，pageErrors为空。Supabase认证路径使用明确HTTP协议fixture验证，真实企业环境未配置。复审发现的配置失败键盘穿透已用单一常驻原生dialog解决。平台构建最终生成独立 `.local/platform/plugin/` 包（factory id `@metaontoos/platform-frontend`），默认工作台构建继续使用现有 `client.mjs`。启动说明见 `integrations/dsh-workbench/FRONTEND.md`；检查记录见该包 `verification/platform-frontend/`。
