# MetaPlatform-Ontology Agent Instructions

本文件是 MetaPlatform-Ontology 仓库中所有 AI Agent 的最高项目约束，适用于 Codex、Claude Code、DeepSeek Harness、Hermes 及其他自动化开发宿主。任何局部 `AGENTS.md` 只能收紧本文件，不能覆盖架构铁律、权限边界或上线标准。

## 1. 项目身份

- 仓库名称：MetaPlatform-Ontology。
- 产品名称：MetaPlatform。
- 目标：完成已确认的技术架构、15 个产品模块、全部接口、四个业务 MVP、混合部署和生产上线闭环。
- 本仓库是后续研发的唯一权威；来源仓库只提供本次迁移快照，不是构建、测试、运行或设计依赖。
- 当前仓库基线只包含架构、产品、计划和治理文档。文档存在不表示功能已经实现。

## 2. 开始工作前

按顺序读取：

1. 本文件；
2. `docs/README.md`；
3. 与任务对应的权威规格、ADR 和主计划；
4. 当前 Requirement、Interface Registry、Sprint Board 和验收证据（文件存在后）；
5. 当前 Git 状态、运行服务、数据库目标和在途修改。

不要根据旧 README、历史验收记录、宿主宣传或来源仓库代码推断当前能力。状态以本仓库当前代码、测试、目标环境和当前 Digest 证据为准。

## 3. 文档权威顺序

1. 本文件定义项目治理与不可绕过规则。
2. `docs/superpowers/specs/2026-08-31-federated-digital-employee-platform-design.md` 定义目标技术架构。
3. `docs/superpowers/specs/2026-09-01-metaplatform-product-modules-design.md` 定义产品范围、对象和功能树。
4. `docs/adr/` 中 Accepted ADR 定义具体技术决策。
5. `docs/superpowers/specs/2026-09-01-metaplatform-agile-delivery-operating-model.md` 定义敏捷治理。
6. `docs/superpowers/plans/2026-09-01-metaplatform-agile-program-delivery.md` 定义 PI/Sprint 顺序与退出条件。
7. 八份工程计划和四份 MVP 计划定义文件、接口、测试与验收步骤。
8. 当前 Gate、恢复、推广和 `platform-ga` 证据定义是否完成和是否上线。

发生冲突时，不得静默选择或拼接结论。停止受影响实现，通过 ADR、规格修订或 Requirement 变更明确解决，并同步所有消费者。

## 4. 架构铁律

- 控制面与数据面分离。控制面管理身份、员工、技能、服务、策略、配置、应用和发布；数据面执行受约束任务、访问业务数据并产生证据。
- Employee Runtime 是 Session、WorkItem、Run、Lease、Checkpoint 和 SubRun 的唯一运行状态权威。宿主、LangGraph、Temporal、前端和布局不得建立第二套权威状态。
- Codex、Claude Code、DeepSeek Harness、Hermes 只加载 UserContextProjection、EmployeeProjection、CapabilityCatalog、AvailabilityProjection 和 Artifact 引用。
- 宿主能力必须通过独立、锁版的 HostCapabilityContract 实测。插件、Skill 或 MCP 支持不等于具备完整数字员工生命周期能力。
- MCP 调用能力；A2A 调度员工；NATS 传递领域事件。协议适配不能改变领域权威或授权事实。
- LangGraph 负责自然语言任务拆解、动态规划、分支和 SubRun 调度；Temporal 只负责持久等待、重试、补偿、定时、幂等和长流程。普通查询和同步 CRUD 不得强制进入 Temporal。
- AI 输出只能是候选、提案、评估或受约束执行计划。模型输出不能直接成为本体发布、权限扩张、审批结论或外部副作用事实。
- 本体必须覆盖 Object、Property、Link、Action、Axiom、Constraint、Version、Proposal、Release、Projection 和 Rollback。
- Artifact、Evidence、Approval、Decision 和 ExecutionReceipt 是独立、不可变、以 Digest 引用的对象。无副作用结论不得伪造成执行回执。
- 记忆必须经过 Candidate、Review、Promotion、Conflict、Revocation、Deletion 和 Snapshot 生命周期。未经评审的记忆不得影响受保护动作。
- 云端和连接型私有部署使用相同 TenantRuntime Package 与契约；两种拓扑的证据不得相互替代。

## 5. 组件选择原则

- 采用顺序固定为 `Adopt → Configure → Extend → Build`。成熟开源组件已经覆盖通用能力时禁止重复自研。
- Supabase Auth 是人类身份权威；Keycloak 只承担身份代理、Token Exchange 与服务/runtime 客户端。
- OpenFGA 管理关系授权，OPA 执行上下文策略；业务服务在写入和读取时重新授权。
- LiteLLM、RAGFlow、Memory Adapter、Jena、NATS、Temporal、OpenTelemetry 等通过稳定适配器和生产 Gate 接入。
- 组件可替换，但对象契约、业务语义、证据格式和消费者测试不得随实现替换而漂移。
- 新组件必须记录版本、Digest、许可证、SBOM、签名、负责人、RPO/RTO、回退方式和失效条件。

## 6. 绿地数据与迁移规则

- Alembic revision 从 `0001_platform_foundation` 开始，按 PI 实际依赖保持单一 head。
- 一个表、列、OpenAPI 路径、MCP 工具、事件主题和前端路由只能有一个 owner。
- 生产 Schema 只能由签名、最小权限的 Alembic Job 修改；生产应用禁止执行运行时 DDL。
- 禁止在生产路径使用 `create_all()`、内存 Outbox 或模拟成功 Receipt。
- 每个 revision 必须具有 down_revision、owner、upgrade、rollback、replay、兼容和双拓扑证据。
- 旧平台业务数据通过受治理连接器或联邦查询读取。历史平台元数据导入必须是独立、可审计、可对账、可回退的任务，不改变新平台 Schema 权威。

## 7. Requirement 到交付流程

所有工作遵循：

```text
Requirement
→ 权威对象与生命周期
→ Interface Registry
→ ADR/规格
→ failing tests
→ implementation
→ contract/integration/E2E
→ recovery/rollback
→ current evidence
```

没有 Requirement ID、权威对象、生命周期操作、租户/角色策略、接口契约、失败降级、测试路径和回退方式，不得进入 Sprint 开发。

接口必须登记 REST/OpenAPI、MCP、A2A、CloudEvent/AsyncAPI、UI 和 Host Surface 的 provider、consumer、Schema/version/Digest、授权、兼容、弃用、契约测试、E2E 和回退。

## 8. 安全与副作用

- 所有数据访问必须绑定 tenant；受保护操作同时校验 human subject 与 employee subject。
- 变更型操作必须携带 Run、Lease、lease epoch、幂等键和所需 Approval，并在副作用发生前重新验证。
- Secret、访问 Token、刷新 Token、用户隐私、生产数据和可复用授权材料不得写入仓库、日志、Artifact 或模型可见输入。
- Prompt injection、跨租户访问、过期策略、撤销身份、重复消息、回放和并发 Lease 必须有失败关闭测试。
- 不允许以降级模式绕过授权、本体发布、审批或副作用约束。

## 9. 开发与提交纪律

- 开始修改前先只读盘点目录、Git、约定、入口、测试、CI、运行服务和数据库目标。
- 保留用户在途修改、未跟踪文件、临时目录和运行服务；除非用户明确授权，不覆盖、不删除、不重置、不重启。
- 使用小而聚焦的变更；一个提交只包含当前任务范围，遵循 Conventional Commits。
- 先写失败测试，再实现最小变更；按风险执行单元、契约、集成、E2E、恢复和回退验证。
- Python 使用明确类型和异步边界；TypeScript 使用 strict；外部接口以机器可验证 Schema 为权威。
- 文档变更必须同步文档索引、Requirement/Interface 引用和受影响计划，不制造第二份“唯一文档”。

## 10. 完成与上线定义

- 文档完成、代码生成、mock、单元测试、健康检查或本地演示均不等于 Feature Done。
- Feature Done 必须具有实现、测试、真实业务 E2E、租户/安全、审计、可观测、恢复、回退和当前 Gate 证据。
- 受控能力与生产能力分开报告；`NOT_EXERCISED` 不能解释为通过。
- 所有 Sprint 完成后仍不能自动宣称上线。
- 只有冻结的 final candidate 在云端和连接型私有目标环境完成推广、观察、回退、恢复和签字，并取得当前 `platform-ga=PASSED`，才能宣称正式上线。

## 11. 当前基线验证

在业务代码建立前，运行：

```powershell
pwsh -File scripts/verify-repository-baseline.ps1
```

该检查只证明仓库文档和治理基线完整，不证明任何产品功能已经实现。
