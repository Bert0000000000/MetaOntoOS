# MetaPlatform-Ontology 绿地仓库设计

**状态：** 已确认
**日期：** 2026-09-01
**产品名称：** MetaPlatform
**仓库名称：** MetaPlatform-Ontology

## 1. 目标

建立一个独立、干净、文档和治理先行的新仓库，承载已确认的 MetaPlatform 技术架构、产品平台设计、完整敏捷计划、业务 MVP、工程子计划和 Agent 工作约束。旧仓库仅作为本次文档来源；功能研发、数据库 Schema 和发布证据均从新仓库重新建立。

## 2. 仓库边界

- 新仓库位于 `D:\Hermes\Workspace\10_Projects\MetaPlatform-Ontology`，默认分支为 `main`。
- 不复制旧仓库代码、Git 历史、临时目录、运行数据、密钥、缓存或生成物。
- 新仓库是后续研发的唯一权威；旧仓库不作为构建、测试或运行时依赖。
- 业务订单、合同和知识数据通过受治理连接器或联邦查询接入；旧平台元数据如需导入，必须使用独立、可对账、可回退的历史导入任务。

## 3. 权威文件

根目录 `AGENTS.md` 是所有 Codex、Claude Code、DeepSeek Harness、Hermes 和其他 Agent 的最高项目约束。`agent.md` 与 `CLAUDE.md` 只提供兼容入口，不复制规则正文。

文档权威顺序为：

1. `AGENTS.md` 项目治理规则；
2. 目标技术架构与产品功能模块设计；
3. 已接受 ADR；
4. 敏捷交付运行模型；
5. 完整敏捷总计划；
6. 八份工程计划与四份业务 MVP 计划；
7. 上线收口、生产 Gate 和当前验收证据。

技术、产品、交付或证据发生冲突时，Agent 不得自行选择旧结论，必须通过 ADR、规格修订或 Requirement 变更解决。

## 4. 迁移范围

迁入三份规格、一份 ADR、三份程序级交付计划、八份工程计划和四份业务 MVP 计划，共十九份权威文档。旧的 `2026-09-01-digital-employee-platform-mvp-roadmap.md` 不迁入；其业务内容已经由完整敏捷总计划和四份 MVP 计划取代，其旧代码盘点不适用于绿地仓库。

迁移期间允许且必须执行以下语义适配：

- 修复对旧 MVP 路线图的引用；
- 删除旧仓库绝对路径和把旧实现状态当作新项目事实的表述；
- 将不存在的新项目文件操作从 `Modify` 改为 `Create`，或绑定到明确的前置任务；
- 删除旧 IAM 双读/退出作为新平台 Schema 前提的设计；
- 将旧 Alembic 链改写为与 PI 顺序一致的绿地单头链；
- 保留 15 个模块、21 个 Sprint、四个业务 MVP、八个工程计划、四种输出格式和四宿主双拓扑验收承诺。

## 5. 绿地数据库链

新仓库从 `0001` 开始，canonical 单头链为：

| Revision | 激活阶段 | 唯一职责 |
|---|---|---|
| `0001_platform_foundation` | PI-0 | PostgreSQL 扩展、Schema、租户/RLS、迁移元数据与安全基础 |
| `0002_control_plane_v1` | PI-1 | 个人、组织、身份策略与租户配置控制面 |
| `0003_runtime_employee_artifact_core_v1` | PI-1 | Session/Run/Lease、数字员工与不可变 Artifact 核心 |
| `0003a_control_seam_canonical_v1` | PI-1 | 七个纯 canonical/transport invoker helper；不改变 0003 领域权威或历史 Digest |
| `0003b_control_approval_owner_v1` | PI-1 | 计划中的 Evidence/Approval owner 与 CP effect/use/Receipt 扩展；无源码，依赖未闭合 |
| `0004_order_insight_action_v1` | PI-1 | 订单洞察与受控行动业务对象 |
| `0005_application_output_v1` | PI-2 | 应用包、输出模板、表示与安装状态 |
| `0006_skill_mcp_catalog_v1` | PI-2 | Skill/Capability 与 MCP Catalog/Binding |
| `0007_contract_review_v1` | PI-3 | 合同解析、证据、报告与决定对象 |
| `0008_action_workflow_data_knowledge_v1` | PI-3 | Action、智能/可靠编排、数据产品与知识对象 |
| `0009_ontology_factory_v1` | PI-4 | 本体候选、评审、发布和投影核心 |
| `0010_ontology_quality_evolution_v1` | PI-4 | 本体质量、差异、演化 Pipeline 与评估 |
| `0011_ontology_operations_v1` | PI-5 | 本体巡检、漂移、维护与回滚对象 |
| `0012_event_inbox_dlq_v1` | PI-5 | 事务 Outbox、Inbox、DLQ 与重放 |
| `0013_memory_operations_v1` | PI-5 | 记忆候选、评审、提升、冲突、撤销与删除 |
| `0014_deployment_operations_v1` | PI-6 | 环境、发布、运维、恢复与 GA 证据元数据 |

每个 revision 只有一个 owner，必须声明 `down_revision`、Owned Tables/Columns/Functions、升级、回退、重放和双拓扑证据。生产 Schema 只能由签名、最小权限的 Alembic Job 修改。

当前规划链共 16 项：0003a 的 down_revision 为 0003，计划中的 0003b 的
down_revision 为 0003a，已分配的 0004 的 down_revision 为 0003b，后续 ID 不变。两项中间 revision 的 owner 为
STORY-1.2-01 / Runtime/Artifact DRI，契约见
[Control seam ADR](../../adr/2026-09-06-control-approval-owner-seam.md#canonical-compatibility-decision-bounded-source-adapter-pending-review)。
0003b 负责计划中的 approval owner 增量，独立 producer/Artifact 读取及降级拒绝边界尚未闭合。
实际源码目前仅到 0003a；完整 source validator 仍拒绝 0003b 和未来 0004–0014 的源码
缺口。0003a 纯 helper 的局部验证不构成完整 Approval seam 或部署完成证据。

## 6. Agent 核心规则

`AGENTS.md` 必须固化以下不可绕过的边界：控制面/数据面分离；Employee Runtime 是运行状态权威；宿主只消费投影；MCP 调能力、A2A 调员工、事件传状态变化；LangGraph 负责智能规划、Temporal 负责可靠长流程；模型输出只生成候选；本体与 Artifact/Approval/Receipt/Memory 均有治理生命周期；开源优先；租户与双主体授权；副作用必须校验 Run/Lease/幂等/审批；只有当前 `platform-ga=PASSED` 才能宣称上线。

## 7. 验收

- Git 仓库位于确认的空目录，首次基线提交后工作树干净。
- 十九份权威文档存在且内部引用可解析；计划内未来创建的文件必须被识别为计划产物，而不是迁移遗漏。
- 文档中不存在旧仓库绝对路径、旧迁移链、旧 IAM 权威或被排除路线图的有效依赖。
- `agent.md`、`CLAUDE.md` 只指向 `AGENTS.md`。
- 迁移清单记录来源仓库、来源提交 `58650fdb`、迁入/排除/改写清单和 SHA-256。
- 文档校验报告覆盖模块、Sprint、MVP、工程计划、格式、宿主、拓扑、迁移单头和禁用词。

## 8. 非目标

本次迁移不创建业务服务、前端页面、数据库、容器、云资源或验收环境，不启动 PI-0 功能研发。后续工作在 MetaPlatform-Ontology 项目会话中按迁入的敏捷总计划执行。
