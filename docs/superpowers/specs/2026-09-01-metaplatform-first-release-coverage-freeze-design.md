# MetaPlatform 首发全量覆盖审计与冻结设计

> 日期：2026-09-01
>
> 状态：设计已批准；覆盖审计和计划修订已通过，待生成冻结证据
>
> 上位权威：`AGENTS.md`、目标总体架构、产品功能模块设计、敏捷交付运行模型、Accepted ADR
>
> 范围：PI-0～PI-6 计划体系、全量首发覆盖、迭代文件、前端体验设计轨道、冻结规则和验证证据

## 1. 决策

MetaPlatform-Ontology 从零开始建立。旧仓库只提供已迁移的文档快照和未来受治理的数据源，不提供代码、数据库迁移、前端页面、运行配置、测试或发布证据。

首发采用全量范围口径：产品主规格、目标总体架构和 Accepted ADR 中出现的产品能力都必须在 PI-1～PI-6 获得明确的实现 Sprint、权威对象、交付接口、测试、Gate、恢复和回退路径。以下能力不得继续作为首发后或可选退出项：

- MCP Apps 及不支持宿主的标准输出 fallback；
- 受治理的可执行插件和 SkillPackage 沙箱；
- 应用与插件商业市场能力；
- 完全断网 Disconnected Cell；
- Codex、Claude Code、DeepSeek Harness、Hermes 四宿主；
- 云端、连接型私有部署和完全断网 Cell 三种目标拓扑。

PI-0 负责把上述全量范围变成可验证的 Requirement、Interface、所有权、Sprint、Gate 和绿地工程前置条件。PI-1～PI-6 负责交付全部产品能力。任何能力都不能仅凭文档存在、健康检查、mock、`NOT_EXERCISED`、`NOT_IN_RUNTIME` 或未启用 Feature Flag 计为完成。

## 2. 目标与非目标

### 2.1 目标

- 证明 15 个一级模块的每个首发管理对象和生命周期操作都由 PI-1～PI-6 覆盖。
- 证明四个业务 MVP、四宿主、三拓扑和所有扩展能力有真实端到端交付路径。
- 建立 7 份 PI 计划、21 份 Sprint 计划和一份机器可验证 Sprint Board。
- 建立独立的前端体验设计计划，并与每个 Sprint 的 Requirement 和 Interface 逐项绑定。
- 修复绿地仓库中仍引用不存在旧文件的 `Modify` 操作或隐含旧实现前提。
- 只有覆盖矩阵、迭代计划、消费者接口、Gate 和冻结验证全部通过后，才把权威规格和主计划标记为 `FROZEN`。

### 2.2 非目标

- 本设计本身不创建业务代码、数据库、容器、云资源或生产环境。
- 本设计不把计划覆盖解释为 Feature Done、PI Exit 或 GA。
- 不从旧仓库复制代码来填补计划缺口。
- 不以新增模块或新的通用聊天前端解决覆盖问题。

## 3. 冻结范围全集

覆盖审计使用以下全集，任一类别缺失即不得冻结。

### 3.1 产品模块

1. 个人中心。
2. 任务与运行中心。
3. 产物与审批中心。
4. 应用中心。
5. 数字员工中心。
6. 本体中心。
7. 技能与能力中心。
8. MCP 服务中心。
9. Action 与工作流中心。
10. 数据与知识中心。
11. 记忆中心。
12. 组织、身份与权限中心。
13. 租户与配置中心。
14. 宿主、环境与部署中心。
15. 运营、审计与质量中心。

每个模块必须覆盖产品主规格中列出的权威对象、创建/读取/修改草稿/删除或停用、校验、审批、发布、执行和治理操作。模块级一行摘要不能替代对象 × 操作 × Surface 粒度的 Requirement。

### 3.2 跨模块能力

- AI 本体自动构建和持续演化。
- 智能任务编排与受约束 SubRun。
- 按需动态员工组装、TTL 回收和跨宿主继续。
- 用户可见能力降级、恢复和通知。
- 标准 JSON Artifact 及 Markdown、HTML、PDF、DOCX 表示。
- MCP Apps 交互表示和标准输出 fallback。
- 声明式 EmployeePackage、SkillPackage、ApplicationPackage 和 DeploymentBundle。
- 可执行插件的签名、SBOM、权限、沙箱、资源、网络、撤销和恢复生命周期。
- 应用、模板、插件和能力市场的发布者、商品、版本、审核、安装、授权、计量、撤回和审计生命周期。

### 3.3 业务 MVP

- MVP1：订单洞察、ActionPlan、人工确认、可逆行动和 ExecutionReceipt。
- MVP2：真实 PDF/DOCX 合同审查、精确证据、风险报告和法务 DecisionRecord。
- MVP3：对话/材料语义抽取、本体候选、SHACL、评审、发布和 Jena 投影。
- MVP4：数据/知识变化、本体漂移、回归、审批、发布/回滚、记忆和恢复。

### 3.4 宿主与拓扑

四个宿主分别形成锁版的 HostCapabilityContract，不允许用一个宿主的证据替代另一个。云端、连接型私有部署和 Disconnected Cell 分别产生目标环境、身份、策略、制品、恢复和推广证据。最终主机/拓扑矩阵为 4 × 3，共 12 组独立证据。

## 4. 计划文件模型

### 4.1 PI 文件

创建：

```text
docs/superpowers/iterations/
  pi-0-foundation-and-scope.md
  pi-1-control-runtime-order.md
  pi-2-application-skill-mcp-host.md
  pi-3-contract-data-action-orchestration.md
  pi-4-ontology-factory-dynamic-employee.md
  pi-5-ontology-memory-operations.md
  pi-6-hybrid-offline-marketplace-ga.md
```

每份 PI 文件必须包含：目标、进入条件、完整 Feature 列表、覆盖的 Requirement、三个 Sprint、接口交付、Schema revisions、Gate、真实演示、恢复/回退、退出条件、负责人和批准人。

### 4.2 Sprint 文件

创建 21 份文件：

```text
docs/superpowers/iterations/sprints/
  sprint-0.1.md ... sprint-0.3.md
  sprint-1.1.md ... sprint-1.3.md
  ...
  sprint-6.1.md ... sprint-6.3.md
```

每份 Sprint 文件至少定义：

- Sprint Outcome 和非目标；
- Story、唯一 DRI、Requirement IDs 和依赖；
- 首次所有权文件使用 `Create`，只有明确前置 Story 已创建的文件才能使用 `Modify`；
- REST/OpenAPI、MCP、A2A、CloudEvent/AsyncAPI、UI/Host Surface；
- 租户、角色、双主体、风险和职责分离策略；
- failing tests、实现步骤、契约/集成/E2E、故障注入、恢复和回退；
- Gate 依赖的目标环境、profile/config Digest、有效期和失效输入；
- Demo、业务签字和 Done 证据；
- 未完成项的 Carryover 规则。

### 4.3 机器可验证交付文件

创建：

```text
acceptance/release/v1/
  requirements.schema.json
  requirements.yaml
  interface-registry.schema.json
  interface-registry.yaml
  ownership-matrix.schema.json
  ownership-matrix.yaml
  migration-chain.schema.json
  migration-chain.yaml
  sprint-board.schema.json
  sprint-board.yaml
  design-traceability.schema.json
  design-traceability.yaml
  coverage-freeze.schema.json
  coverage-freeze.yaml
```

`coverage-freeze.yaml` 聚合范围全集、Requirement、Interface、PI/Sprint、前端设计、Gate 和批准签字。其状态只能是 `DRAFT | FAILED | FROZEN`。只有验证器基于当前 Git tree 重新计算全部 Digest 且无缺口时才能生成 `FROZEN`。

## 5. 前端体验设计并行轨道

### 5.1 定位

前端设计是独立并行工作流，不是新的产品模块，也不拥有用户、员工、Run、Artifact、权限、本体或应用状态。它消费已批准的 Requirement、对象状态机和 Interface，产出实现前的交互契约和可验证设计。

### 5.2 文件结构

```text
docs/superpowers/frontend-design/
  frontend-experience-program.md
  information-architecture.md
  design-system.md
  role-workbenches.md
  accessibility-localization-responsive.md
  pi-0/
  pi-1/
  pi-2/
  pi-3/
  pi-4/
  pi-5/
  pi-6/
```

### 5.3 设计覆盖

- 产品总信息架构、动态菜单和角色工作台。
- 15 个模块的页面地图、对象详情、关系、版本、差异和影响视图。
- 创建、校验、评审、审批、发布、安装、升级、回滚、撤销、归档和恢复流程。
- 四个 MVP 的端到端用户旅程。
- Run/SubRun、跨宿主继续、证据链、ActionPlan、Approval、Decision 和 Receipt。
- AVAILABLE、READ_ONLY、WAITING_RECOVERY、ACTIONS_PAUSED、UNAVAILABLE 五种能力体验。
- 市场浏览、发布者入驻、商品审核、安装授权、计量、升级、撤回和安全事件流程。
- MCP Apps 沙箱交互及不支持宿主的结构化 fallback。
- Disconnected Cell 的离线登录、过期关闭、治理包导入、冲突和恢复体验。
- Ant Design 唯一通用组件体系、Cytoscape.js 专业图谱例外、响应式、多语言和 WCAG 2.2 AA。

### 5.4 Sprint 绑定

前端设计默认领先实现一个 Sprint。每个实现 Story 必须在 `design-traceability.yaml` 中绑定：

```text
requirement_id
sprint_id
role
journey_id
screen_or_surface_id
object_states
interface_ids
authorization_states
empty_loading_error_degraded_states
responsive_and_accessibility_checks
prototype_digest
design_approver
implementation_tests
```

设计未批准不阻止后端契约探索，但阻止对应用户界面 Story 进入实现承诺。视觉稿不能新增未登记对象、权限或业务状态。

## 6. 覆盖审计方法

### 6.1 正向追踪

从产品主规格抽取每个模块的对象、生命周期操作和用户 Surface，要求每一项能追踪到：

```text
Product object/operation
→ Requirement
→ Interface record
→ owning PI
→ owning Sprint/Story
→ engineering or MVP plan
→ tests and business E2E
→ Gate/recovery/rollback
→ frontend design when user-visible
```

### 6.2 反向追踪

每个 PI、Sprint、接口、页面、迁移、事件和 Gate 必须反向引用一个有效 Requirement。没有产品 Requirement 的组件工作只能作为关联 Feature 的 Enabler，不能形成游离平台建设。

### 6.3 绿地文件所有权审计

所有计划中的文件操作统一登记 `path + operation + owner_story + predecessor_story`。验证器必须拒绝：

- 当前 Git tree 不存在、此前 Story 也未创建却声明 `Modify` 的路径；
- 同一路径、数据库表、OpenAPI path、MCP tool、事件 subject 或前端 route 有多个首次 owner；
- 依赖旧仓库绝对路径、旧进程、旧数据库或旧测试结果；
- 未来 PI 的文件、Schema、服务或 Feature 在所属 PI 前被启用。

### 6.4 全量能力审计

验证器必须明确检查 MCP Apps、可执行插件、商业市场和 Disconnected Cell 已分配 Requirement、PI、Sprint、接口、测试、Gate 和恢复路径。以上能力出现 `OUT_OF_SCOPE`、`NOT_IN_RUNTIME` 或永久 `NOT_EXERCISED` 时，冻结失败。

## 7. PI 分配约束

现有 PI 主顺序保持不变，但必须扩展到全量范围：

| PI | 固定主结果 | 全量范围增补 |
|---|---|---|
| PI-0 | Requirement、Interface、所有权、Sprint、0001、Gate 基础 | 绿地脚手架、全量扩展能力 Requirement、前端设计基础、12 组宿主/拓扑承诺 |
| PI-1 | 控制面、Runtime、Artifact 核心、MVP1 | 市场/插件所需身份、租户、审计和风险基础对象 |
| PI-2 | 应用、输出、Skill、MCP、四宿主 | MCP Apps 首版、插件/市场控制面、声明式包与信任目录 |
| PI-3 | MVP2、数据知识、Action、Workflow、智能编排 | 插件沙箱运行契约、市场计量/授权、MCP Apps 复杂交互 |
| PI-4 | MVP3、动态员工、本体演化 | 动态员工与市场资产组合、插件安全撤销和跨宿主交互 |
| PI-5 | MVP4、记忆、运营、降级和恢复 | 市场/插件事件运营、全量用户降级、Disconnected Cell 预生产闭环 |
| PI-6 | 混合部署、升级、灾备、推广和 GA | Disconnected Cell 正式 Gate、4 × 3 宿主拓扑矩阵、市场/插件最终准入 |

详细审计允许在不改变依赖方向和权威边界的前提下移动 Feature；任何跨 PI 移动必须同时更新 Requirement、Interface、Sprint Board、迁移链和消费者计划。

## 8. 冻结状态机

```text
DRAFT
→ AUDITING
→ GAPS_FOUND
→ REVISING
→ VALIDATING
→ REVIEWING
→ FROZEN
```

- `DRAFT/AUDITING`：只读盘点和覆盖抽取。
- `GAPS_FOUND/REVISING`：修改规格、主计划、PI/Sprint、前端设计和追踪矩阵。
- `VALIDATING`：执行 Schema、链接、覆盖、所有权、迁移和绿地路径验证。
- `REVIEWING`：产品、架构、安全、数据、运营和发布责任人签字。
- `FROZEN`：所有冻结输入以 Git tree、Schema 和内容 Digest 固定。

冻结后，Requirement、权威对象、接口消费者、PI 分配、首发范围或 Gate 变化必须通过显式变更记录；修改任一冻结输入都会使 `coverage-freeze` 回到 `DRAFT`，不得静默保持冻结状态。

## 9. 权威文档修订规则

覆盖闭合后统一修订：

- 产品功能模块设计：状态改为首发范围已冻结，并移除首发后/可选退出表述。
- 敏捷交付运行模型：固定全量范围和 7 PI/21 Sprint 文件权威。
- 完整敏捷总计划：引用独立 PI/Sprint 文件，不再把一个标题当作完整迭代计划。
- 八份工程计划和四份 MVP 计划：修复所有绿地 `Create/Modify` 所有权，补齐全量扩展能力消费者。
- 首发收口、数据库安全、生产 Gate 和 GA 计划：覆盖三拓扑、12 组宿主证据、市场、MCP Apps 和可执行插件。
- `docs/README.md`：登记冻结设计、PI/Sprint 和前端设计入口。
- `AGENTS.md`：只在需要增加不可绕过的冻结/变更规则时修改，不复制计划细节。

不得在覆盖审计完成前直接把上述文档状态改为 `FROZEN`。

## 10. 验证与验收

冻结至少要求：

- 15 个模块全部对象/操作的 Requirement 覆盖率为 100%。
- 四个 MVP 的每个任务有唯一 PI/Sprint、接口、测试、Gate、恢复和批准人。
- MCP Apps、可执行插件、商业市场和 Disconnected Cell 无范围退出记录。
- 7 份 PI 和 21 份 Sprint 文件完整且与 Sprint Board 一致。
- 所有用户可见 Requirement 均有前端设计追踪；无障碍、响应式、错误和降级状态齐全。
- 所有首次文件所有权符合绿地 `Create` 规则，后续 `Modify` 均有明确前置 Story。
- REST/OpenAPI、MCP、A2A、Event、UI/Host Surface 均有 provider、consumer、授权、版本、兼容、测试和回退。
- `0001`～`0014` 保持单头、唯一 owner 和 PI 顺序；如全量能力需要新增 Schema，必须在冻结前通过 ADR 调整 canonical chain，不能私自追加漂移 revision。
- 四宿主 × 三拓扑的 12 个 HostCapabilityContract 证据槽位和 Gate 均已计划。
- 每个冻结文件通过 Markdown 链接、Schema、重复 owner、未解析标记、禁用词和 Digest 验证。
- 当前 Git tree 干净，冻结聚合引用确切 Git SHA，产品、架构、安全、数据、运营和发布批准齐全。

通过上述条件只表示首发计划范围完整且已冻结，不表示任何 Feature 已实现或 MetaPlatform 已上线。正式上线仍只由当前目标环境的 `platform-ga=PASSED` 决定。

## 11. 已考虑方案

### 方案 A：PI 文件 + Sprint 文件 + 机器 Board + 独立前端轨道

采用。它同时保留程序级依赖、Sprint 可执行粒度、机器可验证追踪和前端提前量，适合全量首发范围。

### 方案 B：只使用 PI 文件并内嵌 Sprint

不采用。文件会继续过大，Story、接口、Gate、设计和 Carryover 难以独立评审和冻结。

### 方案 C：只使用 Sprint 文件

不采用。缺少 PI 级跨模块集成、迁移波次、Gate 依赖和退出条件权威。

## 12. 后续顺序

1. 用户评审并批准本设计文件。
2. 编写覆盖审计与冻结实施计划。
3. 执行现有文档和文件操作的只读覆盖抽取。
4. 建立 Requirement、Interface、Ownership、PI/Sprint、前端设计和冻结 Schema。
5. 补齐 7 份 PI、21 份 Sprint 和前端设计文件。
6. 修订全部权威规格和工程/MVP/GA 计划，直至覆盖验证为 100%。
7. 运行交叉审查和冻结验证，取得批准后生成 `coverage-freeze=FROZEN`。
