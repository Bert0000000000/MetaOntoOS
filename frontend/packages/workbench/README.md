# MetaOntoOS 本体业务前端

2026-10-15 首版范围：对象目录与对象建模。页面直接进入官方 dsh 的本体中心 main 插槽，复用宿主 React、Button/Input/Modal、图标和统一主题；官网与登录继续由 Vite 提供。

## 可操作内容

- 对象树、名称/编码搜索、保留父路径、对象概览及属性页签。
- 新建对象/子对象、修改名称/编码/标识/说明/示例/生命周期与固定版本语义；组织归属不继承属性和动作。
- 创建、修改和删除自身属性；来源/平台维护/推导类型、必填、业务类型、说明、示例及语义/单位/枚举固定版本。
- 保存到本地 Mock 后刷新读回；未提交编辑缓冲保存在当前会话中，刷新或切换中心后继续。
- 修订冲突时保留输入，读取最新定义，展示差异后继续编辑；只应用本次修改，保留其他页面新增的属性和定义。原定义已移除时可明确选择作为新定义继续。
- 删除前展示当前定义、父子组织与发布历史依赖；服务在保存时再次检查，不能通过同时解除引用绕过旧依赖。
- 加载/空目录/无结果/失败/重试与只读示例；深浅主题、390px布局与持续显示的示例标识。

## Mock 与迁移边界

`contracts/ontology.ts` 是页面数据接口，`services/ontology-service.ts` 是当前异步 Mock。`mocks/ontology-seed.json` 保留原型完整 schemaVersion 2 示例，包括尚未迁移的关系、动作、绑定、规则、语义与发布历史。

新保存键为 `metaontoos-ontology-frontend-v1`；旧原型键 `metaontoos-ontology-workbench-v2` 保持独立。首次使用可明确“导入原型工作副本”，复制全部已保存内容；新键已存在后阻止再次覆盖。未完成的旧四步创建/多草稿箱仍在原型参考中，本轮不自动迁移其未提交内容。

首次保存前展示初始示例；已保存后首页星图及统计与正式对象页读取同一模型。没有新保存时，首页继续支持旧原型副本。损坏数据或未知版本明确失败，不回退为零或初始示例。浏览器 Web Locks 串行化同源保存，服务同时检查修订、取消信号、写入错误和读回一致性。

“原型参考”保留本体其余功能与旧交互。前端工作副本与原型副本分开管理，不自动双向同步。本轮没有接入企业业务 API、服务端授权、正式持久化、记录写操作、规则求值或发布能力；页面与反馈明确标注示例/模拟。

## 运行与检查

从仓库的 `frontend/` 运行 `npm run build`；从 `integrations/dsh-workbench/` 运行 `npm run setup`（首次）、`npm run build:platform`、`npm run start:platform`。本轮独立工作区平台采用 `METAONTOOS_DSH_PORT=3103`，登录入口为 http://127.0.0.1:3103/website/login。

官网开发在 `frontend/` 配置 `METAONTOOS_WEBSITE_PORT=5175`、`METAONTOOS_WEBSITE_PLATFORM_ORIGIN=http://127.0.0.1:3103` 后运行 `npm run dev`。默认端口3101/5174继续可用；开发代理仅转换明确配置的同源 loopback 请求，其余 Origin 原样传递并由宿主拒绝。

本体组件经官方插件 esbuild 构建，源码修改后运行 `npm run build:platform` 并刷新工作台。React 与官方基础组件使用宿主 ModuleLoader 实例，业务包不创建 React 根。

- `frontend/`: `npm run typecheck`、`npm test`。
- `integrations/dsh-workbench/`: `npm run typecheck`、`npm test`、`npm run test:ontology`、`npm run test:floating-input`。
- [本轮浏览器证据](../../../integrations/dsh-workbench/verification/ontology-frontend/README.md)。
