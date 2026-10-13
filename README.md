# MetaOntoOS

MetaOntoOS 于 2026-10-13 重新启动，当前处于产品目标与架构梳理阶段。

## 已确认

- 项目名称与产品名称：**MetaOntoOS**。
- 代码、文档和本地 Git 历史从新的基线开始。
- 新架构依据本轮确认的需求设计，历史方案和技术选型不默认沿用。

## 产品定位

以本体为核心，以 DeepSeek Harness（dsh）为工具，通过数据集成为企业打造一个硅基大脑，提供强有力的分析和决策平台。

已确认的方向：

- 面向企业的分析与决策需求。
- 本体是平台的核心。
- 数据集成连接企业业务事实。
- DeepSeek Harness（dsh）是平台使用的工具。
- 先梳理通用平台能力和整体架构，暂不以某个业务场景作为设计起点。
- 独立建设 MetaOntoOS 平台，dsh 作为智能体工具层接入，见 [ADR 0001](docs/adr/0001-independent-platform-and-dsh.md)。
- 面向企业独立部署，每个企业拥有自己的平台实例，见 [ADR 0002](docs/adr/0002-enterprise-independent-deployment.md)。
- 模型推理同时支持外部模型 API 与企业内部推理服务，按企业实例配置选择。
- 平台同时支持经授权的业务动作执行，形成分析、决策与执行闭环，见 [ADR 0003](docs/adr/0003-authorized-business-actions.md)。

平台功能边界、dsh 的具体版本与接入方式，以及各组件的职责和接口将在架构梳理中确认。

## 接下来梳理

1. 平台能力边界与使用方式。
2. 本体、数据集成、分析决策与 dsh 的职责分工。
3. 领域模型、接口、数据流、权限与部署要求。
4. 技术选型、架构决策、实施顺序与平台验收标准。

除已确认的 dsh 工具方向外，具体技术栈和系统架构尚未确定，产品功能尚未实现。

## 文档

- [文档索引](docs/README.md)
- [平台架构讨论稿](docs/architecture/overview.md)
- [已确认的平台与 dsh 关系](docs/adr/0001-independent-platform-and-dsh.md)
- [已确认的独立部署与模型推理方向](docs/adr/0002-enterprise-independent-deployment.md)
- [已确认的业务动作执行范围](docs/adr/0003-authorized-business-actions.md)
- [DeepSeek Harness 接入研究与平台能力讨论](docs/research/2026-10-13-deepseek-harness/index.html)
