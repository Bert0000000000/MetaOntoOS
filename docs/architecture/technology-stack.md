# MetaOntoOS 技术栈基线 v0.1

- 日期：2026-10-14。
- 状态：本轮讨论确认的技术方向；具体依赖版本、接口和生产部署配置在实施时验证并锁定。
- 确认依据：围绕 dsh 技术选型、Supabase 和前端组件的讨论，用户最后确认“OK。先这么定，然后制定一个技术栈的文档”。前端按最后选择采用 React + TypeScript，先沿用 dsh 现有组件与样式。
- 范围：独立 MetaOntoOS 平台的工作台、业务后端、基础设施与按需扩展。技术选型不代表相关服务已经部署，也不替代各中心功能与业务契约的逐项设计。

## 1. 基线结论

首版技术主线为 **React + TypeScript、dsh 独立插件、NestJS + Fastify、Drizzle、自托管 Supabase**。Supabase 提供 PostgreSQL、Auth、Storage、Realtime 及 PostgreSQL 的 pgvector 扩展能力。平台业务服务负责本体、数据、应用和共享配置的领域规则与执行结果。

**平台主数据库直接使用 Supabase 内置的 PostgreSQL，基线不另部署一套独立业务 PostgreSQL。** 本体定义、发布版本、来源绑定、平台内业务记录、动作执行记录和知识向量均使用这套数据库。Drizzle 是后端的数据访问工具，连接关系为：**NestJS → Drizzle → Supabase PostgreSQL**。

业务主链以 TypeScript 为主要语言。Python 在专用数据处理能力确有需要时以独立 worker 引入。AgentTeam、复杂业务流程、跨宿主协作分别评估，按功能要求采用对应组件。

本文件沿用本轮已确认的[平台与 dsh 关系](../adr/0001-independent-platform-and-dsh.md)、[企业独立部署](../adr/0002-enterprise-independent-deployment.md)、[本体与数据主责](../adr/0008-ontology-data-responsibility-boundary.md)、[业务动作组织边界](../adr/0009-unified-business-action-coordination.md)和[dsh 主工作台](../adr/0013-dsh-primary-workbench.md)。历史已撤回的模块与技术安排不作为实施依据。

## 2. 采用范围

“基线采用”表示后续工程按该方向建设；“按需启用”表示能力纳入方案，但不要求首个交付同时部署或启用。

| 部分 | 技术选择 | 采用范围与职责 |
| --- | --- | --- |
| 主工作台 | 官方 dsh Web + 独立 MetaOntoOS 插件 | 基线采用；保留对话、会话及工作台，通过官方扩展接口承载四中心与共享配置 |
| 模块前端 | React + TypeScript | 基线采用；先复用 dsh 现有组件与样式，构建各中心业务页面 |
| 运行与适配 | Node.js + TypeScript | 基线采用；管理平台委托与 dsh 的进程、会话、事件和结果关联 |
| 业务后端 | NestJS + Fastify | 基线采用；组织领域模块、接口、授权、校验和事务 |
| 主数据库 | Supabase 内置 PostgreSQL | 基线采用；保存平台领域数据，作为唯一业务主数据库 |
| 数据访问 | Drizzle | 基线采用；连接 Supabase PostgreSQL，提供类型化查询、事务和版本化数据库迁移 |
| 基础设施 | 自托管 Supabase | 基线采用；企业环境内运行数据库、认证、文件和实时服务 |
| 登录认证 | Supabase Auth | 基线采用；验证用户身份与会话，企业身份系统接入按客户配置实现 |
| 文件存储 | Supabase Storage | 基线采用；保存知识原文、附件及生成文件，后端存储配置按企业环境确定 |
| 实时通知 | Supabase Realtime | 按需启用；推送受授权的数据变化与任务进展，最终状态由业务服务查询核对 |
| 知识检索 | Supabase PostgreSQL + pgvector | 知识库实施时启用；在同一数据库内使用向量扩展，结合资料权限、关键词与向量检索验证效果 |
| 数据连接 | TypeScript 连接器与后台任务 | 基线采用；按数据源支持同步副本或使用时查询，记录来源和实际操作结果 |
| 业务工具 | 受控 MCP 适配 | 基线采用；将领域查询与动作提供给 dsh，工具实现复用业务服务 |
| 企业部署 | Linux 容器 + Docker Compose | 起步部署方式；具体资源、网络、存储和高可用布局在部署设计中确定 |

NestJS 官方提供 [Fastify 适配](https://docs.nestjs.com/techniques/performance)，Supabase 提供 [Drizzle 接入说明](https://supabase.com/docs/guides/database/drizzle)。Supabase 官方建议以 [Docker Compose 自托管](https://supabase.com/docs/guides/self-hosting/docker)，满足企业控制自身基础设施的方向。

## 3. 技术关系示意

下图表达目标技术组合的调用职责；服务实例数量和物理部署拓扑另行确定。

```mermaid
flowchart LR
    UI["dsh 工作台<br/>React / TypeScript 中心页面"]
    API["NestJS / Fastify<br/>本体 · 数据 · 应用 · 共享配置"]
    Agent["dsh 运行进程与适配器<br/>智能任务 · 工具调用"]
    Auth["Supabase Auth<br/>身份与会话"]
    DB["Supabase PostgreSQL<br/>领域数据 · pgvector"]
    Files["Supabase Storage<br/>文件与附件"]
    RT["Supabase Realtime<br/>受授权的变化通知"]

    UI -->|登录| Auth
    UI -->|带身份的业务 API| API
    API -->|身份验证所需的密钥与会话能力| Auth
    API -->|智能任务委托| Agent
    Agent -->|受控 MCP 工具| API
    API -->|Drizzle / 事务| DB
    API -->|文件操作与权限核对| Files
    DB --> RT
    RT -->|订阅通知| UI
```

后端初期按领域组织为模块化单体，dsh 的执行与适配保持独立边界。四个中心及共享配置的功能划分用于明确职责，服务拆分依据实际运行与隔离需求决定。

## 4. 前端与 dsh 接入

### React 页面与工作台

中心页面采用 React + TypeScript。先使用 dsh 现有组件、主题和工作台布局，在插件内形成可复用的业务表单、列表、对象详情和操作反馈组件。shadcn/ui 不作为首版必选依赖；后续引入组件方案时再核对维护成本、样式与版本兼容。

插件复用宿主 React 实例，遵循锁定版本的扩展契约。导航、右栏页签、宽度调整和全屏使用官方接口；业务草稿与未提交表单状态独立于聊天会话管理。无会话时保留明确的初始化交互，页面加载不触发隐藏模型调用。

本体关系与流程编辑优先评估 React Flow；业务表格按需要评估 TanStack Table。二者属于模块实施时的工具候选，尚未完成本项目兼容验收。[React Flow 官方说明](https://reactflow.dev/)

### 当前原型与目标页面的区别

当前 [dsh-workbench 接入包](../../integrations/dsh-workbench/README.md)通过独立插件把五个中心作为主页面挂载同源 iframe，模块内容来自 HTML/JavaScript 原型；非聊天页保留主区悬浮官方输入，并可展开右侧对话栏。该包使用 esbuild，并将 React 标记为宿主提供的依赖。

本轮选择 React + TypeScript，是后续正式模块页面的工程方向。现有插件、静态原型和持久化方式需要在实施中逐步适配。官方 Web 的 Vite 构建与本地插件的 esbuild 构建分别存在；不据此替换现有接入包构建链。[当前插件配置](../../integrations/dsh-workbench/package.json) · [当前构建入口](../../integrations/dsh-workbench/scripts/build.mjs)

2026-10-14 已新增 [统一登录与平台首页框架](../../integrations/dsh-workbench/FRONTEND.md)：React + TypeScript、严格类型检查、宿主 React 复用、平台品牌与五中心导航，以及 Supabase Auth 前端适配。独立平台插件与 3101 home 避免影响既有原型工作台。用户确认 Supabase 尚未配置，当前提供明确的本地界面预览；服务端身份适配、企业多用户隔离和业务授权仍需接入。各中心模块内容仍为原有原型。

2026-10-14 根据用户“dsh 加载真正前端页面，先 Mock、完善交互后再对接后端”的要求，细化[正式业务前端技术方案](frontend-technology.md)：React + TypeScript、dsh 官方基础组件与主题、直接挂载的业务组件，以及可替换 Mock/HTTP 实现的数据访问接口。首页为首个迁移对象；目标目录与状态边界见该方案，本次先完成技术确定。

## 5. 业务后端与数据组织

NestJS 组织本体、数据、应用、AI 接入及共享配置的领域服务。React 页面与 MCP 工具复用同一组领域查询和命令能力，使模型校验、授权、动作确认及结果核对保持一致。

- 本体中心维护业务定义、统一对象识别、来源绑定、取值规则、发布版本与面向业务的对象查询。
- 数据中心实施实际记录获取、同步、查询和读写，保留来源、时间与操作结果。
- 应用中心统一组织所有企业业务写动作，包括普通记录维护：核对授权和业务条件，取得必要人工确认，跟踪执行与业务结果。
- 模型发布、知识维护和数据源配置等专业管理操作仍归各自领域中心。

Supabase 内置 PostgreSQL 使用结构化表保存核心标识、定义、版本、来源与状态，关系采用明确的关系表；需要变化的属性使用受约束 JSONB。数据库支持 [JSONB 查询与索引](https://www.postgresql.org/docs/current/datatype-json.html)及[递归查询](https://www.postgresql.org/docs/current/queries-with.html)，具体表结构在领域模型设计中确定。

结构校验可评估 JSON Schema/Ajv。跨对象引用、关系约束、权威来源取值和发布兼容由领域规则校验，不能由字段格式校验直接推导为有效业务定义。业务模型发布与任务版本遵循 [ADR 0007](../adr/0007-business-model-publication.md)。

Drizzle 管理领域查询和事务。数据库结构、权限策略与变更保持统一、可审查的迁移记录；实施时确定唯一迁移入口。Supabase 自身的认证和存储系统结构与平台业务结构分别维护。

## 6. Supabase 的采用边界

### 身份与权限

Supabase Auth 提供登录身份与会话。平台通过已验证的身份关联用户、组织及业务授权；共享配置提供策略支持，实际业务提供者在操作时核对权限。企业 OAuth/OIDC 或 SAML 接入需要按锁定版本及企业身份系统验证。[自托管 OIDC 配置](https://supabase.com/docs/guides/self-hosting/self-hosted-custom-oauth-providers)

RLS 用于限制数据库行访问，与数据库角色及表权限共同配置。Drizzle 直连不会自动继承浏览器用户的 JWT 上下文；后端使用受限数据库角色，并明确验证身份如何参与查询权限。数据库超级用户、具有 BYPASSRLS 的角色及 Supabase service_role 等特权凭据能够绕过 RLS，管理凭据只由可信服务保管，不能放入浏览器、模型提示或技能包。[RLS 官方说明](https://supabase.com/docs/guides/database/postgres/row-level-security)

前端可接入登录与经过授权的实时订阅。企业业务写动作通过业务 API 或 MCP 工具进入应用中心组织，避免通用表写入接口绕过业务条件、确认与执行记录。文件访问遵循资料权限，上传后的领域关联由相应中心维护。[Storage 访问控制](https://supabase.com/docs/guides/storage/security/access-control)

### 检索、文件与通知

知识原文和附件由 Storage 管理，索引、向量及引用关系由业务服务维护。pgvector 作为首期向量检索方案，评测涵盖权限过滤、召回、来源引用与索引版本。[pgvector 官方说明](https://supabase.com/docs/guides/database/extensions/pgvector)

Realtime 用于受授权的变化通知与界面更新。订阅断线后通过业务 API 重新读取状态；可靠任务执行、恢复及正式业务成功判定由对应业务能力承担。[Realtime 官方说明](https://supabase.com/docs/guides/realtime)

### 自托管责任

每家企业独立部署并维护自己的环境。Supabase 自托管以单项目运行，企业内部组织与用户范围由平台领域模型管理。备份、恢复、监控、高可用与升级需要自行建设；云版托管备份、PITR 等能力不随自托管自动获得。生产使用正式自托管部署方案，开发用 CLI 本地栈只服务开发验证。[自托管差异与责任](https://supabase.com/docs/guides/self-hosting)

SMTP、文件后端、网络入口、容量和恢复目标由企业部署设计确定，当前不预设供应商和资源规格。

## 7. 智能体、模型与业务工具

dsh 承担智能体运行与工作台交互，平台适配器关联智能任务委托、宿主会话、进展和结果。平台业务任务、聊天会话、团队内部任务与业务草稿分别管理，通过明确引用关联。

适配器衔接 Supabase Auth 与 dsh 宿主访问认证，验证平台主体与会话、事件投影及工具作用域的映射。企业接入需验证不同用户或团队的运行上下文、工作目录、会话可见范围与工具权限隔离。宿主事件按平台授权过滤，模型凭据由受控配置管理；具体进程与存储隔离方式在适配设计中确定，当前本地访问 cookie 不作为多用户隔离证明。

每位用户使用并管理自己的模型 API Key，不回退到管理员、平台或其他用户的凭据。本轮复用官方 Models 页面，通过每账号独立 Linux Docker 容器、HOME/work 卷、账号网关和 CredentialProvider 适配保存并消费个人配置。Key 在后端加密保存并受账号/工作区 RLS 约束；官方核心保持锁定版本且未修改。双用户实际对话、持久化、技术识别 Agent 和 3103 交付证据见[开发记录](../development/2026-10-16-personal-dsh-runtime.md)，受控模型验收不等同于真实外部提供方验证。是否采用内部推理引擎取决于模型、硬件与接口兼容；当前未选择固定模型供应商或推理引擎。

跨服务业务工具优先评估 MCP Streamable HTTP，本地进程工具可使用 stdio。MCP 的登记、发现和调用适配归 AI 中心，领域提供者维护工具实现、契约与实际授权。采用的协议版本、身份传递、错误与取消契约在接入时锁定并验证。[MCP 传输规范](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports)

AgentTeam 优先验证 dsh 原生实验性插件。当前源码支持单进程、共享工作目录的协作，逐成员资源范围、任务恢复、结果关联与平台接入仍需验证。内部任务的 completed 状态不能直接认定正式业务动作成功。[本项目源码评估](../research/2026-10-14-dsh-agentteam/README.md) · [官方 Agent Teams 说明](https://github.com/deepseek-ai/deepseek-harness/blob/d743267388641bc76f17c45ce8b4c231aed1d32c/packages/experimental/agent-team/README.md)

## 8. 按需引入的组件

以下组件保留明确引入条件，不加入首个工程的强制依赖集合。

| 组件或能力 | 引入条件 | 实施边界 |
| --- | --- | --- |
| Temporal TypeScript SDK | 出现人工等待、跨系统多步操作、故障恢复或补偿的业务流程 | 承担持久流程执行；固定业务定义与兼容的执行代码版本，下游动作仍需幂等和结果核对 |
| Python worker | 文档解析、数据科学或专用计算库提供明确收益 | 通过接口或任务契约调用，权限、输入输出和结果关联纳入平台管理 |
| 图数据库 | 实际多跳路径、影响分析等查询成为主要负载，PostgreSQL 方案经验证不足 | 先评估可重建的查询投影及一致性方案 |
| RDF / OWL / SHACL | 企业明确要求标准语义交换、形式推理或对应图约束 | 设计与平台业务定义、发布版本和消费者的映射 |
| A2A | 存在真实跨宿主 Agent 互通需求 | 单独验证身份、任务与结果协议，不将 dsh Team 内部消息当作互通证据 |
| shadcn/ui 或其他组件方案 | 现有组件难以满足页面交互或统一设计需要 | 核对 React 版本、CSS 作用范围、主题、浮层与维护成本 |

Temporal 提供可恢复的 [Workflow Execution](https://docs.temporal.io/workflow-execution)。实际外部动作可能重试，需按 [Activity 幂等要求](https://docs.temporal.io/activity-definition)处理；普通记录操作是否需要流程运行实例按业务契约确定。

## 9. 版本与工程管理

### 已存在的本地版本事实

| 项目 | 当前接入包记录 | 适用范围 |
| --- | --- | --- |
| Node.js | `>=24` | 当前本地 dsh-workbench 的运行要求 |
| dsh | `@deepseek-ai/dsh@0.2.1-alpha.2` | 本地工作台精确依赖，属于 alpha 版本，不据此认定生产成熟度 |
| 插件构建器 | `esbuild@0.25.12` | 当前 JavaScript 插件构建 |
| 依赖锁定 | npm + `package-lock.json` | 当前接入包使用的安装与锁定方式 |

以上来自[接入包清单](../../integrations/dsh-workbench/package.json)与[锁文件](../../integrations/dsh-workbench/package-lock.json)。本次文档整理未运行服务、构建或业务验收。

后续工程锁定兼容且受支持的 Node、React、TypeScript、NestJS、Fastify、Drizzle、Supabase 整套镜像、PostgreSQL、pgvector 与 MCP 组合。记录精确依赖、镜像版本及必要的摘要；已有接入包在迁移前继续使用自身锁文件，不为统一工具名称直接替换。

dsh 升级使用独立运行目录和 home 验证，保留用户已有配置与会话。复核导航、右栏、无会话反馈、会话切换、草稿恢复、身份可见范围和业务工具后再采用。数据库升级与数据迁移另行验证备份、恢复和兼容性。

TypeScript 类型检查、领域测试、数据库集成测试与浏览器验收构成工程验证范围。测试工具在工程建立时按兼容性选择；本文件不添加构建、部署或测试脚本。

## 10. 当前实施状态与验收方向

当前仓库已有官方 dsh 与模块原型的本地接入包，具体界面证据见[工作台验证记录](../prototypes/verification/dsh-workbench/README.md)。中心页面仍含示例数据与模拟操作。本文件确认技术基线，不重新证明该接入包的运行结果。

2026-10-15 用户要求前后端同时开发后，本体对象目录、四步创建和草稿箱已采用正式 React 页面、NestJS/Fastify API、Drizzle及现有 Supabase PostgreSQL。模型定义、对象镜像、创建草稿与修订历史保存在新增 `metaontoos_ontology` schema；现有 Auth、Storage及其他服务保留。详情和验收见[本体开发记录](../development/2026-10-15-ontology-object-modeling.md)。

本轮业务服务绑定一个明确的本地开发操作员和工作区，官方宿主认证与同源代理保护访问，应用数据库角色受表权限和强制RLS约束。企业认证、多租户管理、业务实体查询、发布执行及dsh业务工具接入仍需分别实施；官方本地访问 cookie 不等于企业用户登录。其余原型的浏览器保存不代表服务端业务持久化。

技术基线实施后的首条验收链为：

1. 企业身份登录工作台，业务服务验证当前主体与授权范围。
2. 从本体页面和 dsh 工具查询同一真实业务对象，结果与来源一致。
3. 应用中心组织一项业务写动作，执行授权检查与所需人工确认。
4. 数据中心或领域提供者实际实施操作，保存可关联的执行结果。
5. 刷新或重新进入后读回结果，并核对重复请求、权限撤销和越权访问的行为。

进入复杂流程、AgentTeam 或内部模型阶段时，再增加对应的恢复、隔离、模型调用与消费者验收。后续技术变更在本文件记录范围、理由与影响，并与相关领域设计同步。
