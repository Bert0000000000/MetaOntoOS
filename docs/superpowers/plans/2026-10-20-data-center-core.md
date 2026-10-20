# 数据中心核心管理模块实施计划

> **For agentic workers:** 按本计划逐项实现并核验。边界以同轮设计为准；前端、宿主适配与后端在固定契约下分别实现，交叉改动由主代理整合。

**Goal:** 现有持久化数据进入正式数据中心，形成数据层公共存储访问、资产配置、权限和可追溯读取能力。

**Architecture:** 新数据域复用现有数据集及行表，新增独立资产配置，不复制业务事实。前端与本体/识别共同读取数据层，宿主通过同源账号代理提供接口。

**Tech Stack:** React 18、TypeScript、WorkbenchUI、NestJS/Fastify、Drizzle、Supabase PostgreSQL、官方 dsh 独立插件。

**Spec:** `docs/superpowers/specs/2026-10-20-data-center-core-design.md`

## Global Constraints

- 保留既有工作区、原件、数据行、发布历史、个人运行时和官方 dsh 核心。
- 不启用向量扩展，不建立外部连接器，不使用 Mock 作为正式回退。
- 目录每页最多 50 项，数据页最多 100 行，单次响应上限 2 MiB。
- 原始行列、空表和 `saved-sample` 完整性必须可解释；拒绝非法或越界分页。
- 服务端执行数据权限、字段隐藏与工作区 RLS；不支持的 own 范围失败关闭。

## Task 1: 固定契约和数据域行为

- [ ] 在 `frontend/packages/workbench/src/contracts/data.ts` 定义资产、目录、详情、行页、修改请求和 `DataService`。
- [ ] 先写 `backend/tests/data-domain.test.ts`，覆盖不可伪造的资产标识、分页边界、原始列位置与字段隐藏、配置校验。
- [ ] 运行失败测试，确认缺少新能力；实现 `backend/src/data/domain.ts`，再跑通过。
- [ ] 迁移通用文件存储实现至 `backend/src/data/file-store.ts`，保留旧兼容导出，运行既有文件存储与来源绑定回归。

## Task 2: 持久化、授权与 API

- [ ] 新增 `0014_data_assets.sql` 和目标校验迁移脚本，表只保存资产配置及 CAS 修订；强制工作区 RLS。
- [ ] 在共享配置注册并保护 data 资源，验证旧工作区规范化及非管理员默认拒绝。
- [ ] 先写 `backend/tests/data-repository.test.ts`，用独立 UUID 工作区建立真实解析数据；验证目录、分页、来源、配置 CAS、字段隐藏、禁用恢复、跨工作区和撤权。
- [ ] 实现 `backend/src/data/repository.ts`、`backend/src/data/controller.ts`，连接 `app.ts` 生命周期与身份守卫。
- [ ] 将目录、详情、分页和配置端点纳入 HTTP 验收；原始数据读取全部使用数据域公共访问能力。

## Task 3: 正式前端

- [ ] 实现 `services/http-data-service.ts`，对返回结构和请求身份进行验证，取消与错误保留语义与现有服务一致。
- [ ] 实现 `features/data/DataPage.tsx` 和样式；使用真实 API 展示目录、结构、记录、来源和消费者。
- [ ] 配置编辑在成功读回前不更新事实；冲突、失败保留输入。资产切换和分页取消旧请求；明确空表和隐藏列。
- [ ] 编写必要的服务边界/竞态测试，运行前端测试和类型检查。

## Task 4: 宿主与个人运行时

- [ ] 实现 `src/data-api-host.mjs`，复用受信同源代理，限制路径/方法和查询参数；新增代理行为测试。
- [ ] 在 `host.mjs`、`personal-runtime-gateway.mjs` 与策略中注册，保留当前会话和账号绑定。
- [ ] 在 `client.tsx` 注册正式 DataPage、账号隔离 fetch、样式和身份变化清理；按需更新构建打包源文件规则。
- [ ] 运行宿主测试、类型检查和正式工作台构建。

## Task 5: 整合、审阅与实际交付

- [ ] 检查全部任务的设计覆盖，复核授权、计数、响应边界、历史引用及消费者证据。
- [ ] 运行后端/前端/宿主受影响测试、类型与构建；数据库测试仅清理本次 UUID。
- [ ] 记录只读盘点前后的数据集/行数及本体修订，确认正常数据没有被改写。
- [ ] 提交请求范围，按当前项目约定整合至 main，核对对应提交检查结果。
- [ ] 更新固定环境后在 3103 正式入口核验真实文件、末页、空表、来源、消费者和窄屏，保存截图与限制说明。
- [ ] 更新 README/开发记录，向用户展示首个模块及后续模块边界。
