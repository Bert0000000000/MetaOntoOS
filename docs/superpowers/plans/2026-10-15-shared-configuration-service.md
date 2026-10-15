# Shared Configuration Implementation Plan

> Execute in this authorized session; review the finished change with a code-review subagent before integration.

**Goal:** 把SHARED-01–05及dsh开关转为正式页面与真实持久化服务。
**Architecture:** 官方dsh React主插槽 → 受保护同源代理 → Nest/Fastify → Drizzle → Supabase PostgreSQL。独立schema、事务CAS、服务端授权、加密凭据及不可修改历史。
**Tech Stack:** 使用仓库锁定的React、TypeScript、NestJS、Drizzle与postgres，不新增依赖。
**Spec:** docs/superpowers/specs/2026-10-15-shared-configuration-service.md

## Constraints

- 保留并行工作树及3103/3104现有服务；本次独立端口验收。
- 身份、工作区及凭据密钥仅由可信服务私有配置选择。
- 正式数据不回退原型示例；未连接SSO、业务消费者、dsh配置应用均如实标明。
- 只对明确生成的测试工作区执行清理，不删除既有业务数据。

## Tasks

- [x] 1. 写backend/tests/shared-domain.test.ts并运行预期失败；实现frontend/packages/workbench/src/contracts/shared.ts及backend/src/shared/domain.ts。验证空初始化、最后管理员、委托交集、deny优先、版本隔离、互斥开关、参数校验、失效引用。
- [x] 2. 写backend/tests/shared-api.test.ts及shared-repository.test.ts并运行失败；实现shared/schema.ts、repository.ts、vault.ts和0002_shared.sql。注册共享API、本体逐次授权和私有配置路径。验证实际HTTP拒绝、事务冲突/回滚、重启读回、RLS、秘密不出响应。
- [x] 3. 写宿主代理边界及HTTP客户端行为测试，运行失败；实现shared-api-host.mjs、http-shared-service.ts。创建SharedPage及按主题拆分表单、列表与授权试算。注册正式SHARED页面和CSS。
- [x] 4. 新增正式共享页面浏览器验收脚本并纳入CI；核对本机数据库、迁移独立schema，在本次端口验证真实保存/读回、冲突/失败输入保留、主题及移动布局；完成全量适用源码检查和构建。
- [ ] 5. 执行独立代码评审并修复重要发现，更新正式开发记录与模块状态，核验diff、提交、正常合并main并推送，等待最终SHA对应远程CI通过。

各任务完成后更新复选框及开发记录；本机证据与CI证据分别记录，不将已有截图当成本轮结果。

