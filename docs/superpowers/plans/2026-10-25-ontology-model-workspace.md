# 本体模型工作区 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement task-by-task. Steps use checkbox syntax for tracking.

**Goal:** 将本体中心的模型生命周期接入 Neo4j，并经数据中心验证发布后的真实消费。

**Architecture:** 独立模型工作区使用现有语义内核，旧建模入口明确保留；PG 只提供账号和授权及数据集成，Neo4j 保存模型权威。新增目录/只读校验服务，不重写已有命令事务。

**Tech Stack:** TypeScript, NestJS/Fastify, React, existing native Neo4j adapter, dsh official workbench.

**Spec:** `docs/superpowers/specs/2026-10-25-ontology-model-workspace-design.md`

## Global Constraints

- 基线 main ad389d86；只在附着 ontology-g0 隔离工作区的 codex/ontology-model-workspace 分支提交。
- 不迁移、删除、双写现有业务数据；保留 main 配置、旧预览和共享容器。
- 当前账号和 Shared 授权是唯一调用者权威；目录/历史是完整结构，不允许字段隐藏权限绕过。
- 页码最大 1000000，每页最大 50，默认 20；响应 2 MiB；写请求 64 KiB。
- 不实现来源关系导入、身份合并、任意 Cypher 或路径/聚合/向量功能。

### Task 1: 模型目录和只读发布校验

**Files:** backend/src/ontology-kernel/{contracts,platform-service,controller}.ts; backend/src/ontology-kernel/neo4j/store.ts; integrations/dsh-workbench/src/semantic-api-host.mjs; backend/tests/ontology-kernel-model-workspace.test.ts; integrations/dsh-workbench/test/ontology-model-host.test.mjs.

**Interfaces:** 按 Spec 增加 `PlatformKernelService.models(identity,query)`、`checkModel(identity,modelId,version,expectedRevision)`；KernelTransaction 可选 listModels；宿主透传精确新增路由。目录查询类型 `{page?:number,pageSize?:number,dataRevision?:string}`。

- [ ] 写失败测试：草稿/发布同目录、稳定分页、预期 Graph 修订和模型修订、model:read 拒绝不触碰 Graph、结束租约检查，校验无写入。关键断言：`assert.equal(result.items[0].status,'draft')`；`assert.equal(result.valid,false)`；`assert.equal(writes,0)`；`await assert.rejects(api.models(identity,{dataRevision:'0'}),{code:'SEMANTIC_REVISION_CHANGED'})`。
- [ ] 运行 `node backend/node_modules/tsx/dist/cli.mjs --test backend/tests/ontology-kernel-model-workspace.test.ts` 记录预期失败。
- [ ] 实现受限 listModels 查询，读回模型；controller 严格查询/请求体；check 调用 validateModel(true)，只转换 KernelError 语义验证码，权限/存储异常向外传播。
- [ ] 宿主新增 GET models 的规范查询，POST check 的 exact `{expectedRevision}`；check 非命令不合成 unknown。测试伪造身份、错误方法/字段/查询及合法代理 cookie/host token。
- [ ] 跑相关后端/宿主回归、backend typecheck，记录报告并提交 `feat(ontology): expose model workspace lifecycle reads`。

### Task 2: HTTP 客户端和结构化本体模型工作区

**Files:** frontend/packages/workbench/src/contracts/ontology-kernel.ts; src/services/http-ontology-kernel-service.ts; src/features/ontology/kernel/{OntologyModelWorkspace,ModelDefinitionEditor,ModelVersionDirectory}.tsx, workspace-state.ts, model-workspace.css; integrations/dsh-workbench/src/client.tsx; corresponding frontend/tests/*ontology-kernel* and *model-workspace*.

**Interfaces:** `OntologyKernelService.models(query,signal?)`, `model(modelId,version,revision?,signal?)`, `checkModel(modelId,version,expectedRevision,signal?)`, `command(command,signal?)`, `operation(operationId,signal?)`。前端契约独立复刻精确公共模型/命令形状。保存和发布的 `command.kind` 仅 saveModel/publishModel。现有 semantic/mapping 服务不改契约。

- [ ] HTTP 失败测试：同源/上限/形状、版本和摘要不一致、幂等固定命令、known拒绝与unknown分离。关键断言：`assert.equal((await service.command(command)).operationId,command.operationId)`；不一致 receipt 必须 unknown，不一致模型必须拒绝。
- [ ] 组件失败测试：新建与编辑类型/属性/角色，草稿保存/校验/发布，已发布只读与复制新版本，指定修订历史只读；输入变更撤销校验、切换保留输入、未知禁止新操作、读回失败保留已提交状态、晚到结果/账号切换不泄漏。
- [ ] 实现客户端固定命令深拷贝、严格业务校验及有界读取；使用已有当前账号 fetch，绝不导入 backend 源码或向本地存储写模型/凭证。
- [ ] 实现结构化工作区和有语义标签的响应式布局；发布要求已保存且服务校验通过，用户显式确认发布。无可写假数据/自由 JSON 编辑器。定义历史可以用 revision 输入和读取按钮，明确显示当前/历史状态。
- [ ] 本体中心默认使用新工作区，“既有建模”打开现有 OntologyPage，识别任务/图表对象深链接仍能路由旧页；保持 ApplicationCapabilityContext。服务随账号 generation 重建。
- [ ] 跑 focused frontend tests、两侧 typecheck 和官方 client build；记录报告并提交 `feat(ontology): add Neo4j model authoring workspace`。

### Task 3: 隔离官方工作台全链路验收和交付记录

**Files:** tools/ontology-model-acceptance/*; docs/verification/2026-10-25-ontology-model-workspace/*; docs/discussions/2026-10-21-platform-data-redesign-roadmap.md。

**Interfaces:** 复用经过审查的专用 PG 测试库和已配置 GoTrue/Neo4j，新的 workspace/namespace/端口及私有配置。不得复用或覆盖既有 workspace/配置文件；所有凭证和日志在独立 ignored `.local/ontology-model-acceptance`。

- [ ] 创建 guarded acceptance helpers：验证 checkout、数据库名、容器 ID/镜像/卷、普通 app role、空新 namespace、端口空闲；建模不需新迁移。配置和进程记录分别保存，独立 build 路径，不改共享运行配置。仅精确确认 PID/命令/监听后才能重启自有 API/UI。
- [ ] 通过真实 GoTrue 登录与 Shared 管理员引导，在官方 UI 建模发布；HTTP 本地 synthetic fixture 供集成服务完整快照。UI 映射产品及供应商，对现有服务提交合法供货关系，数据中心 UI 读取对象/关系及历史。负例验证未发布、不可变、冲突、错误角色类型/基数、权限撤销及未知结果。
- [ ] API 自有重启并读回相同模型/实例；新版发布旧版历史可读；桌面与手机截图、console/page error 独立断言。保存构建/源码/进程/实际回执，核对原库与预览不变。
- [ ] 完成必要后端/数据库/宿主/前端回归及整分支审查，修复实质问题；归档准确覆盖范围、未完成项和代码提交，再向用户展示。没有新授权不自动合并/部署本轮分支。
