# MetaOntoOS

MetaOntoOS 于 2026-10-13 重新启动，当前处于需求重新梳理阶段。

## 本轮用户已确认的方向

- 项目名称与产品名称：MetaOntoOS。
- 以本体为核心，以 DeepSeek Harness（dsh）为工具，通过数据集成为企业打造一个硅基大脑，提供强有力的分析和决策平台。
- 本体的核心作用：描述业务。
- 业务描述的来源：业务人员的知识与现有企业系统、数据相结合。
- 业务描述的创建与维护方式：自然语言与可视化建模结合。
- 可视化业务描述同时包含业务的构成与关联，以及业务运转流程。
- 先打造平台，暂不以具体业务场景作为设计起点。
- 独立 MetaOntoOS 平台，dsh 作为智能体工具层。
- 企业独立部署。
- 同时支持外部模型 API 与企业内部模型推理，按企业配置选择。
- 同时支持经授权的业务动作执行。

## 设计依据

新设计以本轮用户确认的需求为输入。此前提出的模块划分、分层、流程图、组件职责和实现建议已撤回。

模块数量与边界、领域模型、运行职责、接口、部署布局和技术选型需要依据新需求重新推导。历史项目设计及本轮已撤回的建议不作为新设计依据。

当前尚未实现产品功能。

## 资料

- [本轮已确认需求与设计状态](docs/architecture/overview.md)
- [业务描述的内容与形成方式讨论](docs/discussions/2026-10-14-business-description.md)
- [文档索引](docs/README.md)
- [用户确认的平台与 dsh 关系](docs/adr/0001-independent-platform-and-dsh.md)
- [用户确认的部署与模型方向](docs/adr/0002-enterprise-independent-deployment.md)
- [用户确认的业务动作能力](docs/adr/0003-authorized-business-actions.md)
- [DeepSeek Harness 官方源码核验](docs/research/2026-10-13-deepseek-harness/index.html)
