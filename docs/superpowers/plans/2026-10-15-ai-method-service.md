# AI 资源目录与方法库正式服务实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox syntax for tracking.

**Goal:** 在正式工作台提供可授权、可持久化的方法目录、维护与版本功能，作为 AI 资源目录第一项可用能力。

**Architecture:** AI 资源使用独立 schema 和逐资源修订，后端在事务内复用共享身份授权；React 页面通过受保护的同源宿主代理访问。先交付 AI-07.01，再以独立功能提交 AI-07.02 与 AI-07.04。AI-07.03 在知识与 SKILL 提供方完成后单独实施。

**Tech Stack:** 已锁定 React + TypeScript、NestJS + Fastify、Drizzle、现有 Supabase PostgreSQL、官方 dsh 独立插件。

**Spec:** [正式服务设计](../specs/2026-10-15-ai-center-service-design.md)。用户本轮已确认实施方案和 GitHub main 逐功能交付。

## Global Constraints

- 保存仅修改草稿；发布版本供新任务使用；运行中的任务固定原版本。停用资源或撤销权限阻止后续调用，保留历史。
- 首版团队在同一个 dsh 实例内由多名数字员工协作；外部 Agent 是独立服务委托。跨机器组成同一团队不在首版范围。
- 数据/应用中心尚未具备正式提供方的路径明确未开放，后续单独联验。
- 每完成一个可验证功能，验证后提交并推送 GitHub main，核对对应 SHA 的 CI，再更新固定 3103/3104 实例并验收。
- 主目录已有并行 WIP，隔离工作树研发，集成不得覆盖并行修改。固定入口只在验证/合入后按约定更新。
- 正式路径不初始化示例、不回退 Mock，不导入原型 localStorage；网页存储只保存界面偏好和未提交输入。
- 本地验收写入只使用生成的测试工作区；不操作既有业务行、秘密、账号或会话。新增迁移仅增量添加 AI schema 和当前工作区必要登记。

## 文件职责

- `frontend/packages/workbench/src/contracts/ai.ts`：资源与方法的共享契约。
- `backend/src/ai/domain.ts`：输入校验、方法转换、修订和状态规则。
- `backend/src/ai/schema.ts`、`repository.ts`：Drizzle 表与带共享授权/会话检查的事务。
- `backend/src/ai/controller.ts`：AI REST 控制器，接入 `backend/src/app.ts` 的服务身份解析。
- `backend/migrations/0005_ai.sql`、`scripts/migrate-ai.mjs`：新增 schema、受限授权/RLS；显式登记当前工作区的 `ai` 资源。CI 配置纳入相同 schema。
- `frontend/packages/workbench/src/services/http-ai-service.ts`：HTTP 服务及领域错误。
- `features/ai/AiPage.tsx`、`MethodEditor.tsx`、`ai.css`：目录、方法详情和编辑器；复用 WorkbenchUI 与主题。
- `integrations/dsh-workbench/src/ai-api-host.mjs`：复用现有受保护代理；`src/host.mjs`、`src/client.tsx` 注册服务与正式页面。
- 领域/API/数据库测试放 `backend/tests/ai-*.test.ts`；HTTP 客户端与编辑状态测试放前端同目录测试；宿主代理测试放集成测试目录。

## Task 1: 方法目标与前提及正式目录（AI-07.01）

**Files:** 上述公共文件；`backend/src/shared/domain.ts` 的初始/受保护资源登记、`backend/scripts/configure-ci.mjs`、`backend/package.json`、现有宿主与客户端注册；测试 `backend/tests/ai-domain.test.ts`、`ai-api.test.ts`、`ai-repository.test.ts`、`frontend/packages/workbench/tests/ai-service.test.mjs`、`integrations/dsh-workbench/test/ai-api-host.test.mjs`。

**Interfaces:**
- 资源 `AiMethodResource`：服务端 UUID `id`、不可变 `key`、`kind:'method'`、名称 `name`、逐记录 `revision`、`status:'active'|'disabled'`、`publishedVersion:number|null`、`draft:MethodConfig`、创建/更新时间与创建/修改 principal。
- `MethodConfig` 初始字段为 `description:string, goal:string, situations:string[], assumptions:string[]`；严禁浏览器传入 actor、workspace、更新时间、发布内容和历史。
- key 使用 `/^[A-Za-z][A-Za-z0-9_-]{0,79}$/`，工作区内唯一，创建后不可修改。名称 1–100 字、描述不超过 4000 字、目标 1–2000 字；适用情形与假设各 1–50 条、每条 1–2000 字；未知字段和类型错误拒绝。
- `GET /api/ai/resources` 返回资源列表、当前 principal 和 `canWrite/canPublish`；`GET /api/ai/resources/:id` 返回单条记录；`POST /api/ai/resources` 接受 `{key,kind:'method',name,config}`；`PUT /api/ai/resources/:id` 接受 `{revision,name,config}`。创建用服务端 UUID；更新是 CAS，成功后 revision 加一。
- 前端 `AiService.list(signal?)`, `get(id,signal?)`, `create(input)`, `save(id,input)` 与上述 HTTP 契约一致；宿主前缀 `/metaontoos-platform/ai-api`，上游 `/api/ai`。
- `metaontoos_ai.resources` 保存逐记录 JSONB draft 与关系字段；`changes` 追加不可变操作快照，应用角色只有 SELECT/INSERT；没有模拟数据。RLS 同时核对 workspace/operator。共享 `ai` 资源登记为 AI/configuration 且受保护。

- [x] 先写并运行失败测试：无凭据 401；没有 AI 读取授权 403（含编码路由）；未知字段和无效前提 422；相同 key 409；创建和更新后重新实例化服务仍能读回；同一 revision 的并发更新恰好一个成功；撤权在事务内生效；跨 workspace/operator 读不到记录；历史不能被应用角色改写。

```ts
const created = await api('POST', '/api/ai/resources', {
  key: 'compare-method', kind: 'method', name: '资料核对方法',
  config: {description:'核对来源资料',goal:'形成带出处的结论',situations:['资料差异核对'],assumptions:['资料来源可访问']}
});
assert.equal(created.statusCode, 200);
assert.equal(created.json().revision, 0);
assert.equal(created.json().publishedVersion, null);
const updated = await api('PUT', '/api/ai/resources/'+created.json().id,
  {revision:0,name:'已更新方法',config:created.json().draft});
assert.equal(updated.statusCode, 200);
assert.equal(updated.json().revision, 1);
const stale = await api('PUT', '/api/ai/resources/'+created.json().id,
  {revision: 0,name:'已过期编辑',config:created.json().draft});
assert.equal(stale.statusCode, 409);
```

- [x] 新增契约、最小校验与持久化。事务内设置既有 workspace/operator 上下文，按共享授权 → AI 资源顺序锁定，核对当前会话与实际 actor；不支持的 own/hidden-field 范围明确拒绝。复用 SharedRepository 的真实授权语义。新共享工作区包含 `ai`，既有工作区只由显式迁移登记；不改变其他工作区。
- [x] 接入实际 HTTP 控制器和宿主代理，读/写方法白名单、同源与账号规则沿用既有代理。禁止直接浏览器 bearer、配置泄漏和绕过来源校验。
- [x] 制作正式资源目录与方法表单：空列表可创建；搜索；选择详情；编辑目标/情形/假设；保存后实际读回；失败和冲突保留输入；未保存保护；键盘与焦点。其他资源类型及团队/任务/评测入口明确未开放。当前只有草稿时显示草稿，不提供无实现的发布/试运行按钮。
- [x] 使用原生 WorkbenchUI 控件、真实主题和 390px 响应式；前端页面在账号切换后销毁旧状态，不能把前一账号异步结果展示给新账号。正式身份 fetch 与平台现有服务同方式绑定。
- [x] 运行新领域/HTTP/数据库测试、相关前端/宿主测试、前后端类型与构建；运行现有后端和集成测试做回归。提交前自查，报告 RED/GREEN 命令与结果、文件及限制。不要推送或合并，主代理完成独立复核、实际浏览器与 GitHub 交付。

## Task 2: 方法步骤、输入输出与判断依据（AI-07.02）

**Files:** `contracts/ai.ts`、`backend/src/ai/domain.ts`、`features/ai/MethodEditor.tsx`、`AiPage.tsx`、相关领域/HTTP/前端测试。

**Interfaces:** `MethodConfig` 扩展 `steps:{id:string,title:string,instructions:string}[]`, `input:string`, `output:string`, `criteria:string[]`。既有 Task 1 草稿读取时用空值显式兼容，保存时写入完整结构，不篡改历史。

- [x] 先用接口测试保存包含两步和输入输出的配置，再重新读取；确保步骤 id 重复、超限或无效类型返回 422，失败不递增 revision。

```ts
assert.deepEqual(readback.draft.steps.map(step=>step.id), ['collect','compare']);
assert.equal(readback.draft.output, '差异清单及出处');
assert.equal(readback.draft.criteria[0], '每条结论有依据');
```

- [x] 实现 0–100 步草稿，每步 id 为有效 key，title 1–200 字，instructions 1–4000 字；input/output 各 0–4000 字、criteria 0–50 条且每条 1–2000 字。空值仅表示未完成草稿，发布检查在 Task 3 拒绝不完整内容。
- [x] 表单能增删/排序步骤、维护输入输出和判断依据；保存、失败、刷新与旧草稿兼容均走实际服务。
- [x] 运行覆盖变更的类型/领域/API及浏览器验证，单独提交本功能，交由主代理复核和 GitHub 交付。

## Task 3: 方法版本、案例、使用限制和停用（AI-07.04）

**Files:** AI 契约/领域/仓储/控制器、迁移新增 `versions` 及不可变权限、方法页面/编辑器、相关测试。

**Interfaces:** config 扩展 `cases:{id:string,title:string,input:string,expected:string}[]`, `restrictions:string[]`。案例沿用原型的输入/预期结果与稳定标识，标题可选，不合并成无结构描述。`POST /resources/:id/publish` 与 `/status` 接受 `{revision}` 或 `{revision,status}`；`GET /resources/:id/versions?cursor=...` 返回 `{versions,nextCursor}`。版本由服务器从已保存草稿生成，不接受客户端快照。目录支持服务端`search`及`cursor`；两类列表均最多20条且完整JSON页不超过8MiB。AI专用请求8MiB/响应9MiB，其他领域原有限额不变。

- [x] 先测试发布后继续编辑不改变 v1；无 publish 权限不能发布；停用阻止新发布/运行解析但历史可读；未完整步骤/输入输出/依据不能发布；旧 revision 无法发布。发布、保存与授权变更交错时按事务顺序确定结果。

```ts
assert.equal(published.publishedVersion, 1);
assert.equal(versions[0].config.goal, '形成带出处的结论');
assert.equal(afterDraftChange.publishedVersion, 1);
assert.equal(afterDisable.status, 'disabled');
```

- [x] 新增不可变版本与历史记录，发布重新核对草稿内容/授权；案例 0–50 个，id 为有效且不重复的 key，title 0–200 字，input/expected 各 1–4000 字；限制 0–50 条、每条 1–2000 字。引用检查接口供后续类型和运行复用；被引用记录不硬删除。
- [x] 页面展示草稿/可引用版本/停用，能编辑案例限制、核对后发布、看历史及停用；所有结果来自服务，未接入运行的能力保持未开放。
- [x] 验证持久化读回/授权/旧版本不变/并发发布及 UI；实现提交768be7e、42c7db9，容量/分页与查询回退修复9a910c5、7051add。整体独立复核无剩余发现；本地23/13/7组验收通过，main/CI/固定实例交付另见当前交付记录。

## 后续子计划与追踪

资源类型按模型 → 知识 → 方法来源与 SKILL → MCP/外部服务/dsh → 数字员工/团队/任务 → 评测顺序增加，每个可验证功能独立测试、复核、提交和推送。完整 49 项当前状态见 `docs/development/2026-10-15-ai-center-services.md`；本计划不宣称未实现模块可用。
