# MetaOntoOS 文档

- [共享配置正式前后端](development/2026-10-15-shared-configuration.md)：SHARED-01–05、加密凭据、服务端授权、真实持久化及本轮验收边界。

- [应用内流程与表单、本体关联](adr/0014-application-owned-flows-and-forms.md)：用户已确认业务应用作为容器，流程先归属应用并有独立 ID，本体编排选用应用流程；应用关联共享本体定义。原型设计与旧功能范围已按此调整。

- [应用中心首版交互原型](prototypes/application-center.html)：应用目录、设计与引用、业务工作台、分析、任务、统一动作确认与版本发布；[设计说明](prototypes/application/design.md)和[40 项范围清单](prototypes/application/coverage.md)记录具体方案、核验及尚未展开事项。所有操作为模拟，待用户反馈。

当前依据本轮用户已确认需求梳理平台架构。需求与用户选择在下列文档中记录，模块边界和具体方案在讨论稿中推导。

- [技术栈基线 v0.1](architecture/technology-stack.md)：记录本轮确认的 React + TypeScript、dsh 独立插件、NestJS + Fastify、Drizzle 与自托管 Supabase；区分采用方向、当前原型和按需扩展。
- [正式业务前端技术方案](architecture/frontend-technology.md)：确定 React + TypeScript、dsh 官方组件与主题、直接挂载及可替换 Mock 数据层；以平台首页为首个正式业务包迁移对象，完善交互后再对接后端。
- [前端原型推进方案](prototypes/README.md)：按用户反馈撤回本体逐模块页面导航，整合[对象主线的本体工作台](prototypes/index.html)；[45 个功能点覆盖方案](prototypes/ontology/workbench-coverage.md)已核验，整合原型已展示待反馈；见 [本轮交互验证](prototypes/verification/context-hierarchy/README.md)。首轮语义库 4/4 结果保留为历史证据；[原型状态台账](prototypes/status.md)与架构共识分别记录。
- [本体工作台原型界面纠正](discussions/2026-10-14-ontology-workbench-prototype.md)：记录用户要求的内容整合与完整定义管理，以及本轮对象主线的连贯工作区方案，11 个领域模块与实际页面导航不一一对应；具体布局为模拟建议。
- [数据中心原型设计](superpowers/specs/2026-10-14-data-center-design.md)：用户已确认数据资产主线并按方案制作；[可交互数据工作台](prototypes/data-center.html)包含五个入口、六个资产页签，[38 个功能点映射](prototypes/data/workbench-coverage.md)已核验；35项状态测试、13组浏览器验收及独立复跑通过，见[验证与截图](prototypes/verification/data/README.md)。
- [AI 中心交互原型](prototypes/ai-center.html)：用户确认按智能资源主线完成制作，包含资源目录、数字员工与团队、智能任务、评测及 dsh 配置读取 / SKILL 装载预览。[设计](prototypes/ai/design.md)、[49 项功能映射](prototypes/ai/coverage.md)及[验证与截图](prototypes/verification/ai/README.md)记录已完成的前端原型范围；107 项状态 / 集成、26 组 AI 浏览器、5 组相关回归与 3 项导航检查通过。配置消费和业务服务仍为模拟，页面待反馈。
- [4 中心 + 1 共享功能架构 · v0.1](architecture/functional-architecture-v0.1.md)：按本次用户要求逐层展开 47 个模块、200 个功能点，明确主责、输入输出、15 组边界与 12 项协作契约；细化方案仍待共识。
- [渐进式 HTML 阅读器](architecture/functional-architecture-v0.1.html)：可从中心下钻到功能点，搜索编号，核对协作链并记录本地意见；本地笔记不代表文档已确认。
- [本体中心目标架构（2026-11-05）](architecture/ontology-center-target-architecture.md)：唯一入口为既有对象主线本体工作台，唯一模型权威为 Neo4j 内核不可变整模型版本；含分层架构、关键流程、不变量与实施状态，配套[可浏览版](architecture/ontology-center-target-architecture.html)与[高清图](assets/architecture/ontology-center-target-architecture.png)。
- [本轮已确认需求与设计状态](architecture/overview.md)：仅记录本轮用户输入和当前未确定事项。
- [四个业务中心与共享配置中心评估](discussions/2026-10-14-centers-architecture.md)：记录中心范围及资源库，评估职责和接口；本体与数据的 Q-01 主责边界已确认，其他细化仍待讨论。
- [业务描述、模块关系与执行讨论](discussions/2026-10-14-business-description.md)：包括能力职责图、记录归属、取值规则、模型发布、流程迁移及接口输入输出，作为中心结构的细化依据，尚未确认为设计。
- [用户确认的平台与 dsh 关系](adr/0001-independent-platform-and-dsh.md)：记录总体关系选择及 AgentTeam 用语澄清。
- [用户确认的 dsh 主工作台](adr/0013-dsh-primary-workbench.md)：dsh 承载登录后主界面，模块为主页面，对话在最右侧并可收起为底部快捷输入；[最新布局记录](superpowers/plans/2026-10-14-dsh-module-main-and-chat-dock.md)记录实施与边界。
- [官方 dsh 主工作台接入验收](prototypes/verification/dsh-workbench/README.md)：实际官方运行时、五入口及右侧模块、草稿保留和访问边界验证；[运行说明](../integrations/dsh-workbench/README.md)。企业登录、真实模型与业务接口仍单独验收。
- [最新模块主页面与对话栏验收](prototypes/verification/dsh-page-layout/README.md)：8 项实际浏览器检查，包含底部快捷输入、主区宽度恢复、会话与业务草稿保留，以及独立运行包完整性。
- [用户确认的部署与模型方向](adr/0002-enterprise-independent-deployment.md)：仅记录部署和模型调用选择。
- [用户确认的流程与业务动作能力](adr/0003-authorized-business-actions.md)：仅记录动作、流程用途及授权方式的选择。
- [用户要求的应用详情对外 API](adr/0015-application-external-api.md)：记录应用详情接口入口范围；[原型验证](prototypes/verification/application-api/README.md)说明接口设计与本地模拟的边界。
- [用户确认的数据接入方式](adr/0004-configurable-data-access.md)：仅记录同步副本和按需查询两种方式及按数据源配置的选择。
- [用户确认的业务记录与统一对象呈现](adr/0005-business-record-scope.md)：仅记录平台内外记录能力及同一对象统一呈现的选择。
- [用户确认的多来源取值与冲突处理](adr/0006-configurable-value-resolution.md)：仅记录企业配置权威来源和业务规则、保留冲突并核对例外的选择。
- [用户确认的业务模型发布与任务流程版本](adr/0007-business-model-publication.md)：仅记录草稿核对后发布、明确生效范围，以及已开始任务保持流程版本和明确迁移的选择。
- [用户确认的本体与数据职责边界](adr/0008-ontology-data-responsibility-boundary.md)：Q-01 已确认本体管理统一对象、来源绑定、取值规则与业务查询，数据承担实际记录获取与读写。
- [用户确认的统一业务动作组织边界](adr/0009-unified-business-action-coordination.md)：Q-02 已确认所有业务写动作由应用中心统一组织，数据实施操作；各中心专业管理保留自身归属。
- [用户确认的语义条目独立发布](adr/0010-independent-semantic-publication.md)：P-ONTO-01 已确认语义条目允许独立发布，保留草稿、核对和生效范围要求；参与者与依赖兼容细则尚未确定。
- [用户确认的本体原型界面组织方向](adr/0011-object-centered-ontology-workbench.md)：对象主线、完整增删改查及删除依赖核对、整合且举例非穷举；不扩展为其他定义发布粒度或领域服务划分的确认。
- [DeepSeek Harness 官方源码核验](research/2026-10-13-deepseek-harness/index.html)：保留上游工具事实，供后续独立评估其接入能力。
- [dsh 作为 AgentTeam 协作基础的源码评估](research/2026-10-14-dsh-agentteam/README.md)：核验原生实验性 Agent Teams、当前限制与平台接入建议，尚未运行接入验证或确认采用。

- [本体对象层级确认](adr/0012-ontology-object-hierarchy.md)：先支持父子组织，继承另行设计；上下游关系图与实体数量为本轮界面反馈。
