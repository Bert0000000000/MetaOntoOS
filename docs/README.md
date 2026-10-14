# MetaOntoOS 文档

当前依据本轮用户已确认需求梳理平台架构。需求与用户选择在下列文档中记录，模块边界和具体方案在讨论稿中推导。

- [本轮已确认需求与设计状态](architecture/overview.md)：仅记录本轮用户输入和当前未确定事项。
- [四个业务中心与共享配置中心评估](discussions/2026-10-14-centers-architecture.md)：记录中心范围及新增知识库、SKILL 技能库、方法库、评测与语义库，评估职责和接口边界；具体划分尚未确认为设计。
- [业务描述、模块关系与执行讨论](discussions/2026-10-14-business-description.md)：包括能力职责图、记录归属、取值规则、模型发布、流程迁移及接口输入输出，作为中心结构的细化依据，尚未确认为设计。
- [用户确认的平台与 dsh 关系](adr/0001-independent-platform-and-dsh.md)：记录总体关系选择及 AgentTeam 用语澄清。
- [用户确认的部署与模型方向](adr/0002-enterprise-independent-deployment.md)：仅记录部署和模型调用选择。
- [用户确认的流程与业务动作能力](adr/0003-authorized-business-actions.md)：仅记录动作、流程用途及授权方式的选择。
- [用户确认的数据接入方式](adr/0004-configurable-data-access.md)：仅记录同步副本和按需查询两种方式及按数据源配置的选择。
- [用户确认的业务记录与统一对象呈现](adr/0005-business-record-scope.md)：仅记录平台内外记录能力及同一对象统一呈现的选择。
- [用户确认的多来源取值与冲突处理](adr/0006-configurable-value-resolution.md)：仅记录企业配置权威来源和业务规则、保留冲突并核对例外的选择。
- [用户确认的业务模型发布与任务流程版本](adr/0007-business-model-publication.md)：仅记录草稿核对后发布、明确生效范围，以及已开始任务保持流程版本和明确迁移的选择。
- [DeepSeek Harness 官方源码核验](research/2026-10-13-deepseek-harness/index.html)：保留上游工具事实，供后续独立评估其接入能力。
- [dsh 作为 AgentTeam 协作基础的源码评估](research/2026-10-14-dsh-agentteam/README.md)：核验原生实验性 Agent Teams、当前限制与平台接入建议，尚未运行接入验证或确认采用。
