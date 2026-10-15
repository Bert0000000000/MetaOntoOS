# MetaOntoOS

MetaOntoOS 于 2026-10-13 重新启动，当前处于需求重新梳理阶段。

## 本轮用户已确认的方向

- 项目名称与产品名称：MetaOntoOS。
- 以本体为核心，以 DeepSeek Harness（dsh）为工具，通过数据集成为企业打造一个硅基大脑，提供强有力的分析和决策平台。
- 本体的核心作用：描述业务。
- 业务描述的来源：业务人员的知识与现有企业系统、数据相结合。
- 数据接入同时支持同步副本和使用时查询原系统，按数据源配置。
- 同时对接现有系统，并支持企业直接在平台创建和维护业务记录。
- 同一真实业务对象的多系统记录统一识别和查看，保留各项信息的来源与写入位置。
- 多来源属性不一致时，由企业配置权威来源和业务规则，保留冲突并核对例外。
- 业务描述的创建与维护方式：自然语言与可视化建模结合。
- 本体中的业务定义、流程和规则修改后，先保存草稿，经核对后发布，并明确生效范围。
- 已开始的业务任务保持启动时的流程版本；需要更新时明确迁移并核对影响。
- 可视化业务描述同时包含业务的构成与关联，以及业务运转流程。
- 可视化流程同时用于描述、分析和驱动执行，包括业务任务与经授权的动作。
- 先打造平台，暂不以具体业务场景作为设计起点。
- 独立 MetaOntoOS 平台，dsh 作为智能体工具层。
- 登录后的主界面采用 dsh 工作台；点击四中心或共享配置后直接显示模块主页面，对话位于最右侧，收起后底部保留快捷输入，使用独立插件跟进官方升级。
- AgentTeam 指多 Agent 团队协作能力，具体框架后续评估。
- AI 中心的范围补充知识库、SKILL 技能库、方法库与评测。
- AI 中心管理数字员工 Agent 与配置，dsh 启用 AgentTeam 后从此处读取相关配置与 SKILL 等资源，见 [ADR 0016](docs/adr/0016-ai-center-digital-employee-source.md)。
- 本体中心的范围补充语义库。
- 企业独立部署。
- 同时支持外部模型 API 与企业内部模型推理，按企业配置选择。
- 同时支持经授权的业务动作执行。
- 执行授权按企业配置，支持预授权自动执行和执行前人工确认。

## 设计依据

后续模块采用[生产路径开发约定](docs/development/production-workflow.md)：同步前后端与真实持久化，产品页面展示业务信息，Mock只用于隔离测试与独立原型；按已授权范围提交main并核验对应CI。

正式前端已启动：React + TypeScript 官网与登录工程见 [frontend/README.md](frontend/README.md)，包含平台介绍与本地意向登记，官网登录接续官方 dsh 主工作台。本体对象目录、四步创建及草稿箱已接入 [NestJS/Drizzle业务API](backend/README.md) 与现有 Supabase PostgreSQL；邮箱密码账号已接入现有Supabase Auth及共享人员授权，企业SSO与意向登记后端继续按模块推进。

新设计以本轮用户确认的需求为输入。本轮模块关系图和具体方案作为讨论草案维护。

模块数量与边界、领域模型、运行职责、接口和部署布局需要依据新需求继续推导。技术方向已整理为[技术栈基线 v0.1](docs/architecture/technology-stack.md)，具体兼容版本与实施配置后续验证并锁定。历史项目设计及本轮已撤回的建议不作为新设计依据。

当前对象定义、创建草稿和共享配置具有实际服务端持久化；共享配置包含身份登记、角色、执行策略、加密凭据、参数及dsh开关的正式页面。本体API已消费共享授权。邮箱密码账号及服务端会话已接入；企业SSO、模型调用、业务实体查询及dsh实例下发分别接入和验收。其他中心的正式服务仍待开发，独立原型仅用于设计和隔离验证；详见[本体开发记录](docs/development/2026-10-15-ontology-object-modeling.md)、[共享配置开发记录](docs/development/2026-10-15-shared-configuration.md)与[账号接入记录](docs/development/2026-10-15-account-auth.md)。

[AI 中心交互原型](docs/prototypes/ai-center.html)已按智能资源主线完成，包含数字员工配置、团队读取与装载预览、智能任务和评测；[49 项范围核验与验证记录](docs/prototypes/verification/ai/README.md)说明当前结果及前端模拟边界。

## 本地工作台

固定开发入口为 [3103 工作台](http://127.0.0.1:3103/) 与 [3103 登录页](http://127.0.0.1:3103/website/login)，业务 API 为 3104。根目录 `npm run dev` 启动、`npm run dev:restart` 更新、`npm run dev:status` 检查；源码统一使用主目录 main，运行配置和会话固定保存在仓库外。详见[固定开发环境](docs/development/local-environment.md)。

首个管理员为`admin@MetaOntoOS.com`。根目录运行`npm run auth:setup`在本机打开初始化页面，由本人设置密码；无需将密码发给开发者。当前原生dsh工作台限共享配置管理员进入，多账号会话隔离与SMTP恢复尚未接入。

[官方 dsh 工作台运行说明](integrations/dsh-workbench/README.md) · [最新布局验收](docs/prototypes/verification/dsh-page-layout/README.md) · [布局实施记录](docs/superpowers/plans/2026-10-14-dsh-module-main-and-chat-dock.md)。通过独立插件与独立本地 home 运行，保留原有 dsh 配置与会话。模块占主区域，右侧对话可收起为底部快捷输入。

## 资料

- [应用内流程、表单与共享本体关联](docs/adr/0014-application-owned-flows-and-forms.md)：业务应用为容器，应用流程使用独立 ID，并可被本体语义编排引用。

- [技术栈基线 v0.1](docs/architecture/technology-stack.md)：React + TypeScript、dsh 独立插件、NestJS + Fastify、Drizzle 与自托管 Supabase；明确当前实施状态和按需扩展范围。
- [4 中心 + 1 共享功能架构 · v0.1 讨论稿](docs/architecture/functional-architecture-v0.1.md)：47 个模块、200 个功能点，包含模块边界、协作契约与逐轮共识议题。
- [渐进式 HTML 架构阅读器](docs/architecture/functional-architecture-v0.1.html)：总览、完整功能、边界对照、协作链与本地讨论笔记。
- [本轮已确认需求与设计状态](docs/architecture/overview.md)
- [四个业务中心与共享配置中心评估](docs/discussions/2026-10-14-centers-architecture.md)
- [业务描述、模块关系与执行讨论](docs/discussions/2026-10-14-business-description.md)
- [文档索引](docs/README.md)
- [用户确认的平台与 dsh 关系](docs/adr/0001-independent-platform-and-dsh.md)
- [用户确认的 dsh 主工作台与对话辅助栏](docs/adr/0013-dsh-primary-workbench.md)
- [用户确认的部署与模型方向](docs/adr/0002-enterprise-independent-deployment.md)
- [用户确认的流程与业务动作能力](docs/adr/0003-authorized-business-actions.md)
- [用户确认的数据接入方式](docs/adr/0004-configurable-data-access.md)
- [用户确认的业务记录与统一对象呈现](docs/adr/0005-business-record-scope.md)
- [用户确认的多来源取值与冲突处理](docs/adr/0006-configurable-value-resolution.md)
- [用户确认的业务模型发布与任务流程版本](docs/adr/0007-business-model-publication.md)
- [DeepSeek Harness 官方源码核验](docs/research/2026-10-13-deepseek-harness/index.html)
