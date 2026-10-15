# MetaOntoOS 本体业务前端

2026-10-15 范围：按原型还原对象目录、四步创建与创建草稿箱，接入实际 Supabase 持久化。页面直接进入官方 dsh 的本体中心 main 插槽，复用宿主 React、Button/Input/Modal 和统一主题；官网与登录继续由 Vite 提供。

## 可操作内容

- 对象树、名称/编码搜索、保留父路径、对象概览及属性页签。
- 新建对象/子对象走四步全屏流程：基本信息、层级与身份、生命周期与语义、核对完成。语义为可选的已发布 ID/version 引用，组织归属不继承属性和动作。
- 独立草稿箱支持自动保存、进度恢复、搜索、移出与恢复；未完成对象不进入目录。完成创建在同一数据库事务内写入对象、模型修订和草稿完成状态。
- 修改现有对象的名称/编码/标识/说明/示例/生命周期与固定版本语义。
- 创建、修改和删除自身属性；来源/平台维护/推导类型、必填、业务类型、说明、示例及语义/单位/枚举固定版本。
- 定义和创建草稿保存到 NestJS → Drizzle → Supabase PostgreSQL，另一浏览器和业务服务重启后能读回。浏览器 sessionStorage 只保留未提交输入。
- 修订冲突时保留输入，读取最新定义，展示差异后继续编辑；只应用本次修改，保留其他页面新增的属性和定义。原定义已移除时可明确选择作为新定义继续。
- 删除前展示当前定义、父子组织与发布历史依赖；服务在保存时再次检查，不能通过同时解除引用绕过旧依赖。
- 保存失败或修订冲突保留输入；换步骤与关闭等待保存读回一致，错误时允许明确重试或复制为新草稿。
- 加载/空目录/无结果/失败/重试与调用方提供的只读能力；深浅主题及390px布局。工作台工具栏保留刷新目录，页面显示业务信息和保存结果。

## 数据与迁移边界

`contracts/ontology.ts` 和 `contracts/object-drafts.ts` 为共享接口；正式平台使用 `services/http-ontology-service.ts`，经宿主受保护的同源代理调用业务 API。`services/ontology-service.ts` 保留模型验证及隔离 Mock 测试工具；Mock 不是运行中的正式页面数据源。

新数据库工作区初始为空，不自动插入示例。历史模型迁移接口仅在修订0且目录/草稿箱均为空时可调用，并保存完整schemaVersion2定义、语义和发布历史；正式页面不提供原型导入入口。原型副本继续独立，旧未完成创建草稿不自动迁移。

后续研发遵循[生产路径开发约定](../../../docs/development/production-workflow.md)。写入浏览器验收仅在一次性CI环境，或明确配置 `METAONTOOS_ACCEPTANCE_MUTATIONS=true` 的本机测试工作区执行。

平台首页星图和对象目录读取同一个服务端模型。无法读取时明确失败，不回退为初始示例或零数据。创建草稿有独立修订；服务端核验顺序、唯一编码、固定语义版本、并发CAS及重复完成。

正式工作台不显示或跳转原型。未完成的本体导航和页签禁用并标记暂未开放；关联语义维护直接使用实际对象编辑器。其余中心显示未开放状态，历史会话模块页签只引导回主工作区。独立原型服务及其数据保持独立。

当前使用官方宿主访问认证及受信服务固定的本地操作员/工作区；企业用户登录和多租户管理尚未接入。业务实体查询、记录写操作、规则执行及模型发布不在本次实现范围。

## 运行与检查

先按 [业务后端说明](../../../backend/README.md)配置、迁移并启动现有 Supabase 上的 API，再从仓库的 `frontend/` 运行 `npm run build`；从 `integrations/dsh-workbench/` 运行 `npm run setup`（首次）、`npm run build:platform`、`npm run start:platform`。本轮独立工作区平台采用 `METAONTOOS_DSH_PORT=3103`、`METAONTOOS_WEBSITE_ORIGIN=http://127.0.0.1:3103`，登录入口为 http://127.0.0.1:3103/website/login。

官网开发在 `frontend/` 配置 `METAONTOOS_WEBSITE_PORT=5175`、`METAONTOOS_WEBSITE_PLATFORM_ORIGIN=http://127.0.0.1:3103` 后运行 `npm run dev`。默认端口3101/5174继续可用；开发代理仅转换明确配置的同源 loopback 请求，其余 Origin 原样传递并由宿主拒绝。

本体组件经官方插件 esbuild 构建，源码修改后运行 `npm run build:platform` 并刷新工作台。React 与官方基础组件使用宿主 ModuleLoader 实例，业务包不创建 React 根。

- `frontend/`: `npm run typecheck`、`npm test`。
- `integrations/dsh-workbench/`: `npm run typecheck`、`npm test`、`npm run test:ontology`、`npm run test:floating-input`。
- [持久化浏览器证据](../../../integrations/dsh-workbench/verification/ontology-persistence/README.md)。旧 Mock 阶段证据保留在 ontology-frontend，不作为本轮真实持久化证明。
