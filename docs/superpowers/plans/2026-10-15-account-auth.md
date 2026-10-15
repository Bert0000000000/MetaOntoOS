# 账号接入 Implementation Plan

> **For agentic workers:** 使用subagent-driven-development分工实施并评审，所有工作在当前会话继续。

**Goal:** 在固定3103入口实现真实账号登录及与共享人员、角色、本体API的授权贯通。

**Architecture:** 同源宿主代理→NestJS身份与会话服务→Supabase Auth；加密provider会话和账号绑定存储于既有PostgreSQL。数据库工作区所有者与实际业务actor分离，前端不持有provider token。

**Tech Stack:** React/TypeScript、官方dsh插件、NestJS/Fastify、Drizzle/PostgreSQL、现有GoTrue。

**Spec:** `docs/superpowers/specs/2026-10-15-account-auth-design.md`

## Global Constraints

- 日常入口3103/API3104，保留现有数据及home。
- 初始管理员`admin@MetaOntoOS.com`，密码由用户在初始化页面设置。
- 不重置、不打印/提交秘密、不开放公众注册、不按邮箱自动认领。
- 正式账号模式任何认证/授权失败均关闭访问，不回退固定操作员或预览。

### Task 1: 身份和持久会话服务

Files: `backend/src/identity/*`、`backend/migrations/0003_identity.sql`、`backend/tests/identity*.test.ts`。

- [x] 先写真实数据库和provider边界测试，证明无会话、伪造绑定、错误密码、过期、退出及停用的拒绝。
- [x] 实现配置类型、GoTrue调用、加密会话、初始化互斥、账号人员绑定、当前人员检查和sessionMinutes执行。
- [x] 运行定向测试、类型检查，独立复核密码/令牌不进入响应及日志。

### Task 2: 正式登录及账号管理页面

Files: `frontend/apps/website/src/features/auth/*`、`frontend/apps/website/src/services/platform.ts`、`integrations/dsh-workbench/src/framework/AuthGate.tsx`、`framework/auth.ts`、`client.tsx`、共享账号组件及对应tests。

- [x] 用浏览器/模块测试覆盖密码表单、错误保持、提交禁用、身份恢复、失效、退出和无token存储。
- [x] 实现同源账号登录、初始化及工作台会话门禁；明确隔离历史预览分支。
- [x] 在共享人员页提供管理员账号创建及绑定读回，秘密不进入表单缓冲。
- [x] 类型/构建及定向测试通过后复核请求生命周期和移动布局。

### Task 3: 宿主、API及权限贯通

Files: `backend/src/app.ts`、`backend/src/config.ts`、共享/本体repository、`integrations/dsh-workbench/src/*-host.mjs`、根目录初始化命令、迁移/配置脚本及CI。

- [x] 先写proxy和HTTP测试，证明官方准入不等于业务身份、跨站/伪造头拒绝、低权限不可写。
- [x] 挂载身份控制器，使用同一pool的不可变actor scope，业务审计按真实人员记账。
- [x] 宿主同源cookie代理、登录后官方准入、当前账号门禁与初始化命令；信任既有本地CA，不关闭TLS校验。
- [x] 使用既有管理配置新增schema与私有Auth配置，写前后数据摘要。

### Task 4: 真实接入与交付

- [x] 专用工作区/账号完成真实GoTrue、浏览器、权限、退出、重启读回；清理测试账号和行。
- [x] 原有对象/草稿、Auth用户与Storage保留；主环境初始化保持待用户设置密码。
- [x] 完成独立代码评审、源码/后端/浏览器必要回归。
- 集成交付：普通合并到main、推送远程、核验最终SHA CI，统一重启3103。结果以最终main同SHA的GitHub Actions及固定实例回执为准，开发阶段记录不预写远程成功状态。
