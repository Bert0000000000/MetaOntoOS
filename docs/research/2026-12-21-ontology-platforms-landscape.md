# 微软 / 英伟达 / Palantir 本体平台调研

- **日期**：2026-12-21
- **状态**：静态资料调研完成；未部署真实租户、未运行产品、未复测基准
- **目的**：识别三家 Ontology 平台的架构、对象定义、产品功能与开源边界，并给出对 MetaOntoOS 的可执行启示
- **证据口径**：公开官方文档、官方 GitHub 仓库/API、README/架构文档；星数、版本与预览状态均为 2026-12-21 快照
- **范围修正**：用户所称 “palantiar” 对应 Palantir；“GitHub 上开源”需区分「官方开源核心」与「官方周边 SDK / 社区仿制项目」

## 0. 结论速览

| 平台 | 一句话定位 | 核心是否开源 | 架构要点 | 最强能力 | 主要短板 |
| --- | --- | --- | --- | --- | --- |
| **Microsoft Fabric IQ Ontology（预览）** | Fabric 内的共享业务语义层，连接分析、实时体验与 AI agent | **否**（SaaS 预览；Playground、.NET SDK 等周边开源） | 定义与绑定存于 Fabric ontology item；数据留在 OneLake / Lakehouse / Eventhouse / 语义模型等源系统；可选 Graph in Fabric 物化执行 | 数据绑定、图谱探索、GQL/DAX/KQL/SQL 查询、MCP、Ontology Agent、版本历史、RDF/OWL 导入 | 预览功能边界多：单 ontology、无跨 ontology 查询、不支持多态查询、无逐操作撤销、规则不执行 |
| **NVIDIA Auto Ontology** | 面向 text-to-SQL 的自动语义建模与可解释问答层 | **是**（`NVIDIA/auto-ontology`，Apache-2.0，20k+ stars） | Next.js 网关 + FastAPI backend + ingestion/compilation + Postgres/pgvector；MCP server 独立进程；读源库、生成 SQL | 自动从 schema/查询历史起草本体、数据确认 join、只读 MCP、SQL 证据链、Ossie YAML 导入导出 | 不是通用运营本体平台；无动作事务；文档口径漂移；自动生成有占位与人工复核风险 |
| **Palantir Foundry Ontology** | 面向运营决策的 operational layer / 数字孪生 | **否**（核心闭源；OSDK、Platform SDK、CLI、模板开源） | OMS 元数据 + Object Databases（OSv1/OSv2）+ OSS 读服务 + Actions 写服务 + Functions + Object Data Funnel | 对象/链接/动作/函数/接口完整建模，动态安全，动作写回与审计，类型安全 OSDK，规模化对象存储 | 商业闭源、学习与落地成本高；OSDK 读权限不等于端到端数据保护；OSv1 将退役 |

**三条最值得记住的判断：**

1. **只有 NVIDIA 把核心本体引擎开源了。** 微软开源的是学习/建模工具与 API 封装 SDK；Palantir 开源的是访问闭源 Foundry 的 OSDK/Platform SDK 与模板。GitHub 上的 “OpenFoundry” 类项目没有一个是 Palantir 官方开源核心。
2. **三家的本体语义深度与执行层深度不同。** 微软是「定义 + 绑定 + 多引擎查询 + agent」；NVIDIA 是「自动起草 + 语义检索 + 受约束 SQL 问答」；Palantir 是「对象 + 关系 + 动作 + 函数 + 动态权限」的完整运营层。
3. **对 MetaOntoOS 最值得借鉴的是 Palantir 的 Action / OSDK 契约与 NVIDIA 的证据化只读查询，而不是照搬任一家的部署形态。** 尤其应保持 MetaOntoOS 既有的「本体中心只做语义、数据中心管接入、应用中心管动作、唯一写入权威、宿主令牌边界」。

---

## 1. Microsoft Fabric IQ Ontology（预览）

### 1.1 产品定位与架构

Fabric IQ Ontology 是 Microsoft Fabric 中的 **Ontology item（预览）**，官方定位为跨分析、实时运营体验与 AI agent 的共享业务表示。它不是一个独立图数据库，也不是数据副本，而是**语义定义 + 数据绑定 + 消费契约**：

```text
Fabric 工作区
  ├─ Ontology item（预览）
  │    ├─ Entity types / Properties / Relationship types
  │    ├─ Rules（自然语言 guardrail，不执行）
  │    ├─ Metrics（引用语义模型 DAX measure）
  │    ├─ Namespaces / Reusable properties / Contextualizations
  │    └─ Data bindings（指向源表/模型，不复制数据）
  ├─ 源数据与语义资产
  │    ├─ Lakehouse / Eventhouse / KQL DB / Warehouse / SQL DB
  │    ├─ Mirrored DB / Semantic model / OneLake shortcuts/views
  │    └─ 源系统保留原始数据、计算表达式与权限
  ├─ 消费与执行
  │    ├─ Explorer 图谱浏览
  │    ├─ Graph in Microsoft Fabric（可选执行层，按需物化；GQL）
  │    ├─ SQL / KQL / DAX / GQL 查询（由 agent/消费者路由）
  │    ├─ MCP server（预览）
  │    └─ Ontology Agent（Copilot，预览）
  └─ 治理
       ├─ Fabric workspace/item 权限 + Entra ID / Fabric RBAC
       ├─ 源系统权限（delegated identity）
       └─ 版本历史（命名快照）
```

关键架构判断：

- **定义与数据分离**：ontology item 保存实体、属性、关系、规则、指标与绑定；事实数据仍在 Lakehouse、Eventhouse、Warehouse、SQL、Mirrored DB、语义模型等源系统中。查询由消费端按绑定下推到对应引擎，不是把全量数据灌进本体存储。
- **可选图执行层**：`Graph in Microsoft Fabric` 可按需物化实例图，默认不加载全量实例图；GQL 用于关系遍历。无图执行层时仍可对绑定源执行 SQL/KQL/DAX。
- **继承与命名空间**：实体类型支持 base type / 单继承、共享属性、命名空间限定名；SDK 模型中还有 `ReusableProperties`、`Expressions`、`Tables/Partitions` 等结构，说明其定义面已覆盖可复用属性、表达式与物理绑定。
- **规则是语义 guardrail，不是规则引擎**：官方文档明确规则为自然语言，供 agent 消费，ontology 本身不执行；旧体验的 Activator 规则迁移需手工重建。这一点与 Palantir 的可执行业务逻辑、NVIDIA 的 SQL attributes 有本质差异。
- **权限继承**：沿用 Fabric workspace/item 权限与源数据权限，agent 以用户身份（delegated）读取/写入；Viewer 只读，Contributor 及以上才可创建/修改/应用。未看到独立于 Fabric/源系统的对象级、属性级动态策略模型。

### 1.2 对象定义

| 对象/概念 | 定义 | 说明 |
| --- | --- | --- |
| **Ontology item** | 工作区中的本体定义容器 | 预览功能；一个 item 对应一个 ontology 作用域 |
| **Entity type** | 业务实体/事件类型的 schema | 含属性、绑定、上下文；支持 base type / 单继承、命名空间、可复用属性 |
| **Entity instance** | 某个实体类型的真实实例 | 实例数据仍在绑定源中，按需查询/物化 |
| **Property** | 实体或关系的属性 | 有数据类型、绑定列、上下文；可为共享/可复用属性 |
| **Relationship type** | 两个实体类型间的关系 schema | 连接实体类型；由绑定与查询/图执行支撑 |
| **Metric** | 业务度量 | 引用 Power BI semantic model 的 DAX measure；表达式所有权仍在源语义模型 |
| **Rule** | 自然语言业务规则/guardrail | 供 agent 理解与遵循；ontology 不执行；MCP 有只读 `list_ontology_rules` |
| **Namespace** | 命名空间 | 作为限定名/label 前缀，避免同名冲突 |
| **Data binding** | 实体/属性/关系与物理源表、列、模型、视图的映射 | 数据不复制；是查询下推与类型/结构校验的基础 |
| **Contextualization** | 给实体/属性补充业务上下文 | 让 agent 与消费者理解语义；可人工或 agent 起草 |
| **Version** | 命名快照 | 记录定义（实体类型与关系类型等）及创建者/时间/描述；可恢复、可删除 |

### 1.3 产品功能

**建模与编辑**

- Fabric 工作区中的图形化建模画布；支持从空 ontology 创建，或从 Power BI semantic model 等来源生成/导入。
- 从 RDF/OWL/Turtle 导入到**空 ontology**：映射 `owl:Class → Entity type`、`owl:DatatypeProperty → Property`、`owl:ObjectProperty → Relationship`；导入后提供 preserved/adjusted/unsupported 审阅；支持导出 RDF/Turtle。
- 版本历史：手动创建命名 version、编辑描述、恢复、永久删除；恢复会替换整个 ontology 定义（实体类型/关系类型），不是 Git 分支/合并；可先为当前状态建版本再恢复。

**数据绑定与查询**

- 绑定多种 Fabric/关系型/湖仓源：Lakehouse、Eventhouse、KQL database、Warehouse、SQL database、Mirrored database、Semantic model、OneLake shortcuts/views/materialized views 等。
- 绑定后可在 Explorer 浏览实体与关系图；通过 GQL 查询关系；通过 SQL/KQL/DAX 查询绑定源。
- 可选 Graph in Fabric 物化实例图；默认不物化，说明其默认形态是轻量语义层而非重型图数据库。

**AI / Agent**

- **Ontology Agent（预览）**：内置 Copilot，从空 ontology 引导创建（Discover → Draft → Validate → Apply）与运营（解释、查询、改进）。
- 按绑定选择查询语言：Eventhouse → KQL、Lakehouse → SQL、Semantic model → DAX、存在 GraphModel 时关系遍历 → GQL；展示所执行查询、有限结果与解释。KQL/SQL/GQL 默认最多 1,000 行，DAX 200 行；无结果会明确说明，不编造数据。
- **Plan mode（默认）** 只发现、起草、校验、查询、解释与预览；切换到 **Act mode** 才应用变更。变更以 patch 预览，保留稳定 ID；没有逐操作撤销，需用版本历史恢复。
- 会话限制：单个会话只操作一个 ontology，不支持跨 ontology 查询，不支持多态查询（查询父实体类型不会自动返回子类型，MCP 同样受限）；附件最多 10 个、每个 5 MB；会话刷新/关闭即结束，最长 24 小时；对话数据最多保留 2 天。
- **MCP server（预览）**：向 AI 客户端暴露只读本体能力（如列规则）；具体工具以官方文档为准。

**开放与扩展**

- `microsoft/Ontology-Playground`：MIT，3,196 stars（快照），React 19 + TypeScript + Vite + Cytoscape 的纯静态学习/建模站点；内置零售、电商、医疗、金融、制造、教育等目录与学习路径；支持 RDF/XML 导入、可视化编辑、导出、分享；核心零后端。可选的 Azure Functions API 提供 AI ontology builder 与 GitHub OAuth 代理；AI 生成默认关闭，需要受保护 connector gateway 与 `VITE_ENABLE_AI_BUILDER=true`，且仍需人工 preview/edit/apply。它**不是 Fabric 运行时**，不执行 SHACL/OWL 规则，也不替代 Fabric Ontology。
- `microsoft/fabric-iq-ontology-sdk-net`：MIT，5 stars（快照），C# / .NET Standard 2.0，Public Preview `1.0.0-beta.x`，`Microsoft.Fabric.Ontology.Sdk` 封装 Fabric Public API，支持 ontology item 的 CRUD 与模型替换；属于 API SDK，不是本体引擎。

### 1.4 评价

**优点**：与 Microsoft Fabric/OneLake/Power BI 的绑定顺滑；多引擎查询和 GQL 关系遍历统一在一个语义入口；agent 与 MCP 的产品化程度高；版本历史与导入导出降低建模门槛；权限继承企业既有 Fabric 体系。

**边界与风险**：预览功能限制明显（单 ontology、无跨 ontology、无多态、无逐操作撤销、规则不执行、会话与附件限制）；依赖 Fabric 工作区与容量；规则是自然语言而非可验证逻辑；对非 Microsoft 生态的开放性有限。适合作为「Fabric 内语义层 + Copilot 数据问答」的参考，不适合直接当作独立、开源、强治理的运营本体平台模板。

---

## 2. NVIDIA Auto Ontology

### 2.1 仓库与定位

- 仓库：[NVIDIA/auto-ontology](https://github.com/NVIDIA/auto-ontology)
- 许可证：Apache-2.0；语言 Python；默认分支 `main`
- 快照（2026-12-21）：20,676 stars、1,952 forks、476 open issues；创建于 2026-04-27，最后 push 2026-12-20；最新 release v1.4.0（2026-12-09）
- 官方描述：Python framework for building semantic, graph-based reasoning layers over data；支持 deterministic query generation、better context retrieval、explainable AI for LLM/agent workflows
- 官方 README 的定位很克制：从现有上下文（schema、metadata、query history）**起草** ontology，再由专家校正/认证；第一用例是 structured analytics / text-to-SQL，后续才扩非结构化数据。**“Auto” 仅指首版草稿自动生成，不是自动可信、自动治理。**
- 基准说明：README 自述在 BIRD-Interact / BEAVER 等基准居前，并链接 `auto-ontology-eval` 测试“有/无 ontology 的准确率 lift”。这是项目自述/项目基准，本次未独立复测，不能当作第三方结论。

### 2.2 架构

```text
Browser / 脚本 / REST / MCP 客户端
        │
        ├─ MCP server（FastMCP，只读工具，:3003；不在 Docker Compose / Helm 内，需单独运行）
        │
        ▼
Next.js Web app + Auth + API Gateway（:3000）
  - Better Auth 会话、Prisma、frontend schema、API tokens
  - 以登录用户身份调用公共 API
        │
        ▼
FastAPI Backend（:3001）
  - text-to-SQL agent
  - catalog / ontology API
  - 信任 Web 层转发的身份；必须私网
        │
        ▼
Ingestion & Semantic Compilation（FastAPI，:3002）
  - catalog 抽取、语义编译、嵌入、join 推断
  - 无自身认证；必须私网
        │
        ▼
PostgreSQL + pgvector
  - public schema：catalog、ontology、embeddings
  - frontend schema：users / sessions / settings
        │
        ├─ 源数据库（读 schema、样本、执行 SQL）
        └─ 模型端点（NVIDIA NIM 或 OpenAI-compatible：REASONING / NON_REASONING / EMBED / RERANK）
        └─ 可选：Vault（连接凭据）、KumoRFM（预测，默认关闭）
```

**关键架构判断：**

- **不是图数据库**：虽然宣传语称 “graph-based reasoning”，实际持久化是 PostgreSQL + pgvector；语义图更多是术语/关系/join path 的检索与 UI 表达，没有独立 RDF 三元组库或图查询引擎。
- **四类模型角色**：REASONING（问答规划）、NON_REASONING（抽取/编译）、EMBED（向量）、RERANK（候选重排）。默认模型为 NVIDIA Nemotron 系列（例如 `nvidia/nemotron-3.5-lightning-30b-a3b`、`nvidia/nemotron-3.5-embed-1b`、`nvidia/nemotron-3.5-rerank-8b`），可通过 `<ROLE>_ENDPOINT/_API_KEY/_MODEL` 指向自托管 NIM 或 OpenAI-compatible 端点；要求 structured output；ingest 与 query 的 embedding 模型必须一致。
- **连接器数量口径漂移**：README 正文写 “connects to 12 engines”，实际 bullet 列出 13 个（PostgreSQL、MySQL、Oracle、Databricks、Snowflake、ClickHouse、Trino、Google BigQuery、Apache Kyuubi、HeavyDB、Microsoft Fabric Warehouse/Lakehouse SQL endpoint、DuckDB、SQLite）；architecture 图又写 “11 connectors”。说明项目迭代快、文档尚未完全对齐；也提示集成前需逐项核对，不能只看宣传语。
- **部署与安全边界**：backend 信任 web 转发的身份，3001/3002 必须保持私网；MCP server 独立于 Compose/Helm；有登录、API token、按用户权限的调用，但未看到 Palantir 级的对象/属性/链接动态策略、动作事务、强多租户隔离证据。README 是 AS IS 免责声明；外部检索材料另受其条款约束。可作工程试点/早期产品，不宜直接视为成熟治理型运营平台。

### 2.3 对象定义

NVIDIA 用“六个问题”定义 ontology 的六个元素：

| 对象/元素 | 定义 | 关键细节 |
| --- | --- | --- |
| **Term（Concept）** | 业务概念/术语 | 名称、描述、同义词、display name；是语义检索与问答的锚点 |
| **Column attributes（Mapping）** | 术语到物理表/列的映射 | 把 term 绑定到源列，支撑检索与 SQL 生成；随 catalog 编译产生 |
| **Semantic joins（Relationship）** | 表间语义连接关系 | 包含声明的 key、经数据确认的推断链接、bridge table 与 join paths；是 text-to-SQL 正确性的核心 |
| **SQL attributes（Metric）** | 挂在术语下的可复用 SQL 表达式/度量 | 经审核的 SQL（如 margin），复用以保证同一指标跨查询一致；与 Microsoft 的 DAX measure 类似但更偏 SQL |
| **Lineage** | 术语/属性的血缘 | 每个 term/attribute 可追溯到源表列；每个答案返回 SQL，形成答案到数据的证据链 |
| **Certification** | 专家认证 | 认证名称/描述/属性，标记 reviewed；但当前认证主要影响 UI/搜索标记，并不改变 agent 检索行为，不能当作强制访问控制 |

补充：系统还使用 **term families**（同构表副本归组）、**analyses**、**derived metrics**、**tagging rules** 等中间结构；这些是编译/检索辅助对象，不等同于 Palantir 的 Action/Function/Interface。

### 2.4 自动编译流程

1. **Catalog ingest**：用 SQL 抽取表、列、视图、键、查询历史；PII 规则优先、LLM 兜底（默认关）；表列嵌入默认开。
2. **Per-table pass**：采样最多 1,000 行；`distinct_ratio ≥ 95%` 视为唯一；LLM 找外键/桥接表、写列描述、命名 term（默认开）；可配置每表描述；derived metric SQL attributes 默认关。
3. **Cross-table pass**：同构表副本归为 term families；推断外键时用 embedding + LLM 选候选，再用 distinct values 与 join 返回行确认（默认开）；为每组备选 join 选默认；把未匹配外键归入 term 或新建 junction term；从查询历史为每个 term 最多取 10 条表达式建议 SQL attributes；bridge table 用 LLM + RERANK 选属主 term；重放 tagging rules。
4. **输出**：存入 PostgreSQL，embedding 存 pgvector；可导入导出 **Ossie YAML**（`POST /api/model/import` / `export`）；同名对象冲突返回 409 `model_import_conflict`，整事务回滚，不隐式合并。
5. **人工编辑与重编译**：默认关闭语义编译，需在 Settings 打开；每次只编译尚无 term 的表，人工编辑保留并重嵌入；但每次会重选 semantic FK 的默认 join，关闭不持久；模型失败会写 placeholder term（status fallback），后续可能被跳过，需人工编辑或 reset。**这说明“自动”结果必须配人工审核、失败可见与可重置机制。**

### 2.5 产品功能与问答链

- **Web 工作台**：catalog/ontology 浏览、术语/属性编辑、认证、图谱/join 路径查看、模型与设置；前端与 API 通过 Next.js 网关统一鉴权。
- **MCP server（只读）**：`check_readiness`、`search_terms`、`get_term`、`get_term_columns`、`get_term_sql_attributes`、`get_sql_attribute`、`describe_table`、`ask_question`（返回 answer、SQL、rows）；按登录用户权限运行。MCP 独立进程、不随主 Compose 启动。
- **REST 问答**：`/api/chat/completions`（SSE）；前端展示答案、SQL、步骤与图表，可下载 CSV。
- **ReAct 问答链**：
  - 初始不给 schema，由 REASONING 模型自行选择工具；
  - `retrieve`：pgvector 语义 + 名称子串检索 terms/attributes/definitions/analyses，返回表列、描述、样本值、SQL 定义、`find_join_path`、近似副本；`purpose=information` 可回答元数据问题，`conversation` 默认关；
  - `run_sql`：先基于 catalog 与 retrieve 已展示的表校验表列名，拒绝 retrieve 未出现的表；有超时；最多返回 100 行；
  - `submit`：同样校验后执行最终 SQL；错误回模型修正；信息问题可仅文字；
  - 可选 `grep`、`ask_user`、`predict`（仅 KumoRFM 开启时）；
  - 结果包含 answer + SQL + 步骤 + 图表；没有 accepted query 时明确拒答。
- **默认安全检查**：
  - **fanout check**：单列 join 值重复可能导致聚合重复行；
  - **empty-result check**：最多 4 个过滤条件单独试跑，定位空结果原因；
  - 可选 **answer synthesis**（默认关）：只从已执行 rows 合成，做窄数字核对，失败回退确定性 rows 文本；结果过长/不完整保留草稿并提示；
  - ReAct 受 tool-call limit 限制，不会把未执行 SQL 当数据。
- **可选 KumoRFM 预测**：默认关闭；开启后向外部发送最多 `KUMO_MAX_TABLES`（默认 20）张表的行，需要数据合规审查。
- **开源生态**：Apache-2.0，每文件 SPDX；可作 MetaOntoOS 的 text-to-SQL/语义检索/只读 MCP 工程参考；**不具备** Palantir 式的 Action 事务、对象级动态权限、接口/多态、写回审计。

---

## 3. Palantir Foundry Ontology

### 3.1 定位：不是 semantic layer，而是运营决策层

Palantir 官方文档把 Ontology 描述为组织的 **operational layer / 数字孪生**：把 **Data（数据）+ Logic（逻辑）+ Action（行动）+ Security（安全）** 结合，支持跨业务的决策与执行，而不仅是查询/分析。其关键差异在于：对象不只是“表/行”的语义别名，而是可被搜索、遍历、聚合、函数计算、动作修改、按策略保护的运营实体。

### 3.2 架构

```text
应用层（Workshop / 自定义应用 / OSDK 客户端 / API）
        │  用户身份、受限 token、读/写请求
        ▼
Ontology 元数据与运行时
  ├─ OMS（Ontology Metadata Service）
  │    - Object types / Link types / Action types / Functions / Interfaces 等定义
  ├─ Object Databases
  │    - OSv1 Phonograph（计划弃用）
  │    - OSv2：下一代 canonical data store；索引与查询解耦
  ├─ OSS（Object Set Service）——读
  │    - 搜索、过滤、聚合、加载 objects / object sets
  ├─ Actions Service——写
  │    - 将用户编辑写入 object DB，形成 action log；单 Action 最多编辑 10,000 objects（可申请提高）
  ├─ Object Data Funnel（OSv2）
  │    - 编排 datasource（datasets、restricted views、streams）与 Actions 写入，保持索引最新
  └─ Functions on Objects
       - 服务端隔离执行 TS/Python，读属性、遍历 links、计算与富化
        │
        ▼
Foundry 数据底座
  - datasets / restricted views / streams / models 等
  - 安全：markings、purposes、roles、restricted views、列/属性级权限
```

补充规模与边界（来自官方 object-backend 文档，快照）：

- OSv2 支持单 object type 数百亿对象；增量索引；multi-datasource object types；列/属性级权限；流式数据源低延迟索引；每 object type 最多 2,000 属性；Spark 查询层 Search Around 默认上限 100,000 objects。
- OSv1 Phonograph 计划弃用（文档称 2026-06-30 后不可用）；OSv2 将 indexing 与 querying 解耦，是当前推荐方向。
- OSDK 的读权限（RLS/列权限/object/property security policies）是 **read-time enforcement**：只过滤 SDK 读到的数据，不保护已返回的 payload 及下游；需要 markings/CBAC 等配套。不能把“SDK 读时过滤”误当作端到端数据安全。

### 3.3 对象定义

| 对象/概念 | 定义 | 关键细节 |
| --- | --- | --- |
| **Object type** | 现实实体或事件的 schema | 可绑定多个 backing datasources；也可无 datasource，仅由 Actions 创建对象；属性有类型、主键、展示名、API 名等 |
| **Object instance** | 单个现实实体/事件 | 具有稳定标识；由 datasource 或 Actions 产生；受对象/属性级策略保护 |
| **Object set** | 一组 object instances | 类比 dataset 的过滤结果/行集合；分 static（固定主键列表）、dynamic（保存过滤器随数据更新）、temporary（跨服务传递，仅创建者可见，24 小时过期）、permanent 等 |
| **Property** | Object/Link 的属性 | 支持多数据源、派生/函数属性；列/属性级权限；OSv2 单类型最多 2,000 属性 |
| **Link type / Link** | 两个 object types 间关系的 schema / 一条关系实例 | 同一 Ontology 内；可自链接；不跨 Ontology；双向、两侧各有 display/API name；同一对类型可有多种 link types 表示不同现实关系；many-to-many link 本身可由 datasource 支撑 |
| **Action type** | 对 objects/properties/links 的受控变更集合 | 一次事务；含参数、submission criteria/校验、规则、副作用（通知、自动建 link 等）；所有应用共享同一逻辑；写回 object type 的 writeback dataset；可保留 action log；可配置复杂授权与条件 |
| **Function** | 服务端隔离执行的 TS/Python 逻辑 | 一等公民；可读对象属性、遍历 links、灵活编辑 Ontology；用于 dashboard、function-backed action、派生列、外部 webhook 查询富化、流式处理等 |
| **Interface** | 抽象 Ontology 类型，描述形状与能力 | 不可实例化、不直接绑 datasource；object type 可实现多个接口，接口可多继承；定义 interface properties、link/action constraints、metadata；searchable interface 可跨实现类型统一查询（最多 90 个实现类型）；non-searchable 最多 5,000 个实现类型但不能跨类型统一搜索；Actions（beta）、OSS、OSDK 支持度不同；权限通过 Ontology roles |
| **OSDK** | 面向具体 Ontology 子集生成的类型安全 SDK | TypeScript/Python/Java（npm/pip/Maven）+ OpenAPI；按用户权限 + scoped token；支持订阅 changes（TS/WebSocket）；SuperRepo 支持 ontology-as-code：object types/links/actions/functions 与前端同仓版本化发布，本地生成 OSDK；OSDK 是客户端/生成器/API 封装，不是服务端引擎 |

### 3.4 产品功能

**建模与运营**

- Object/Link/Action/Function/Interface 的完整建模；对象可来自 datasets、restricted views、streams、模型与 Actions。
- Object Explorer / 应用层（Workshop 等）可搜索、过滤、聚合、加载对象集合，沿 links 遍历（Search Around）；OSDK 客户端可嵌入自定义前端。
- Actions 以事务方式写回，带校验、权限、副作用与 action log；这是与 Microsoft（自然语言规则、只读查询为主）和 NVIDIA（只读问答）最大的能力差异。
- Functions 支持在服务端隔离执行逻辑，可做派生属性、动作校验、外部查询富化与流式处理；使本体不止是“数据描述”，还能承载可执行逻辑。
- Interfaces 提供跨对象类型的抽象契约与多态/统一查询能力；这正好补足 Microsoft 预览明确不支持多态查询的短板。

**安全与治理**

- Markings / purposes / roles / restricted views / object & property security policies；官方 why-ontology 文档强调 runtime 对每次交互计算行/列/对象/属性权限，工具调用、agent memory 与日志也受同一安全模型与 markings 约束。
- OSDK 的 read-time enforcement 需配合 markings/CBAC 等；权限模型强，但也意味着治理设计复杂。
- 版本化/发布管理：通过 SuperRepo 的 ontology-as-code 将定义与函数、前端一起版本化发布；与 OSDK 生成链路衔接。

**生态与集成**

- OSDK 按 Ontology 子集生成类型安全客户端；支持 OpenAPI、TypeScript/Python/Java；适合把 Foundry 当 backend 构建自定义应用。
- 官方 why-ontology 文档同时把 Palantir 自身的 AI/agent 能力纳入同一安全模型（工具调用、memory、日志受 markings 管控）；这是“agent 可运营”的前提，而不是把模型直接接数据库。

### 3.5 开源边界与 GitHub 项目

**官方核心闭源。** Palantir 开源的是周边：

| 官方仓库 | 性质 | 许可证/快照 |
| --- | --- | --- |
| [palantir/osdk-ts](https://github.com/palantir/osdk-ts) | TypeScript OSDK 库（`@osdk/client`、`@osdk/api` 等） | 约 127 stars；根目录未检出统一 LICENSE，npm 包声明 Apache-2.0；2026-12-19 仍活跃 |
| [palantir/foundry-platform-python](https://github.com/palantir/foundry-platform-python) | Foundry Platform API 的官方 Python SDK | Apache-2.0；约 217 stars |
| `palantir/foundry-platform-typescript`、`palantir/osdk-ts-clis`、`palantir/ontology-starter-react-app` 等 | TypeScript SDK、CLI、React 模板 | 以仓库实际 LICENSE 为准；均为访问/开发周边 |

**GitHub 上“像 Palantir 的开源项目”都不是 Palantir 官方开源核心**，且范围/成熟度差异很大：

| 项目 | 快照 | 定位与能力 | 与 Palantir Foundry Ontology 的差距 |
| --- | --- | --- | --- |
| [deeplethe/utopia](https://github.com/deeplethe/utopia) | 7,942 stars，Apache-2.0 | 企业知识底座 / world model；README 明确拒绝“开源 Palantir”标签 | 偏知识/记忆与推理，不是运营本体平台；无对象动作事务证据 |
| [HelixDB/helix-foundry](https://github.com/HelixDB/helix-foundry) | 2,734 stars，Apache-2.0 | 连接企业数据 → agent 起草 ontology → 加载 HelixDB 图探索与问答；提供 hosted `foundry.helix-db.com` | 图探索/问答为主；无 Action 事务、动态对象级策略证据 |
| [cloudbadal007/foundry-ontology-open](https://github.com/cloudbadal007/foundry-ontology-open) | 127 stars，MIT | 轻量 Python 建模 + OWL/SHACL 导出 + MCP | 不是完整运行时；缺对象存储、动作、权限、规模化运营 |
| [openshuyi/ontograph-core](https://github.com/openshuyi/ontograph-core) | 42 stars，MIT | TypeScript 本体建模框架；Expr AST、RBAC、SHACL、fluent builder；导出 OWL/SHACL/Cypher/JSON Schema | 建模/生成工具；不含完整运营运行时 |
| [u485349-coder/OpenFoundry](https://github.com/u485349-coder/OpenFoundry) | 198 stars；README 称 Apache-2.0 但 LICENSE 为空；仅 3 次提交 | 名称/愿景对标 Foundry | 不建议参考：许可证与成熟度证据不足 |
| [Przyval/openfoundry](https://github.com/Przyval/openfoundry) | 48 stars，Apache-2.0 | 本地开发/测试模拟器，mock LLM | 非生产运行时；不具真实动作/权限/规模能力 |

> 星数/许可证均为 2026-12-21 GitHub 快照；社区项目代码质量、许可证与路线未做完整审计，不应直接当作可生产替代品。

---

## 4. 横向对比

| 维度 | Microsoft Fabric IQ Ontology | NVIDIA Auto Ontology | Palantir Foundry Ontology |
| --- | --- | --- | --- |
| **核心定位** | Fabric 内的共享业务语义层 | text-to-SQL 优先的自动语义层/可解释问答 | 运营决策层 / 数字孪生 |
| **核心开源** | 否（SaaS 预览） | 是（Apache-2.0） | 否（闭源商业平台） |
| **官方开源周边** | Playground（MIT）、.NET SDK（MIT，预览） | 仓库本身 + eval | OSDK、Platform SDK、CLI、模板 |
| **部署形态** | Fabric SaaS 工作区 item | 自托管 Docker/Helm 组件 + 独立 MCP + 外部模型/数据库 | Palantir 托管/商业部署 + 客户端 SDK |
| **存储** | 定义与绑定在 Fabric；事实在 OneLake/各源 | PostgreSQL + pgvector；事实在源数据库 | Object Databases（OSv1/OSv2）+ 源 datasets/streams/restricted views |
| **核心对象** | Entity type、property、relationship、metric、rule、namespace、binding | Term、column attribute、semantic join、SQL attribute、lineage、certification | Object type/instance/set、link、action、function、interface、OSDK |
| **逻辑/计算** | 绑定源查询（SQL/KQL/DAX/GQL）；规则仅自然语言 | SQL attributes、ReAct 工具、受约束 SQL；无可执行 Action | Functions（TS/Python）、Actions（事务写回）、业务规则/校验、副作用 |
| **写回** | 以源系统/外部应用为主；本体层无 Action 事务 | 只读问答，无写回动作模型 | Action type 事务写回 + action log + 副作用 |
| **AI/Agent** | Ontology Agent、MCP（预览）；Plan/Act、patch、稳定 ID | 只读 MCP + REST SSE；答案带 SQL/rows/步骤；数字核对 | 将 AI/agent 纳入同一安全模型；不依赖单一内置 agent |
| **多态/接口** | 不支持多态查询（预览限制） | 未见接口/多态对象模型 | Interface、多实现、多继承、统一搜索 |
| **治理/安全** | Fabric/Entra 权限 + 源权限；规则是 guardrail | 应用登录/token/按用户权限；缺对象级动态策略证据 | markings/purposes/roles、对象/属性级策略、restricted views、审计 |
| **开放标准/互通** | RDF/OWL/Turtle 导入、RDF/Turtle 导出；MCP | Ossie YAML 导入导出；MCP；模型端点 OpenAI-compatible | OSDK/OpenAPI/类型安全客户端；ontology-as-code；非 RDF 优先 |
| **成熟度** | 预览；企业集成强，功能边界多 | 活跃开源、迭代快；文档漂移、治理不完整 | 商业成熟、语义与运营最深；闭源、复杂、成本高 |
| **最适合参考的点** | 语义层绑定、多引擎查询、agent 体验、版本快照 | 自动起草、可解释 SQL、只读 MCP、评测方法 | 对象/链接/动作/函数/接口、动态权限、OSDK 契约、ontology-as-code |

---

## 5. 对 MetaOntoOS 的启示（建议，不是现状描述）

MetaOntoOS 现有硬约束是：每个数据域只有一个写入权威；跨存储不做全局事务（发件箱/意图 + 幂等 + 可核对回执）；正式产品路径不允许 mock 回退；对外调用只经宿主转发；本体/对象/关系只经语义内核（Neo4j），事实/文件/向量按领域，PG 只保留审批、审计、版本引用与交易；数据中心的接入/映射/同步不编辑业务语义；应用中心组织业务写动作；AI 中心负责模型/方法/知识检索与评测。基于这些约束：

### 5.1 先定边界：本体中心是「语义与契约」，不是数据仓库

- 借鉴 Microsoft「定义与数据分离」：对象类型/链接/动作类型/接口属于本体中心；物理表映射、同步、质量属于数据中心；不要让 Neo4j 承载全量事实或变成 ETL 目标。
- 借鉴 Palantir「OMS 与 Object Databases 分离」：语义元数据与实例索引/查询服务可以分开演进；MetaOntoOS 当前以 Neo4j 作为语义内核权威，后续若要支撑运营查询，应明确实例数据/索引的归属与同步机制，避免语义内核与事实存储职责混淆。
- 借鉴 NVIDIA「绑定 + SQL 证据链」：任何面向 AI/分析的对象查询，应返回可追溯的来源、查询/映射与版本，不返回无出处的自然语言结论。

### 5.2 对象模型：补上 Palantir 已验证的四类一等公民

建议在现有对象/属性/关系基础上，按优先级评估：

1. **Object type / Link type 的稳定标识与版本化**：类型、属性、关系均需稳定 ID、命名空间、版本与兼容性策略；对应 Palantir OSDK/ontology-as-code 与 Microsoft 版本历史中的稳定 ID 经验。
2. **Object set（对象集合）**：把「对象类型」与「按条件筛选出的对象集合」分开建模；至少支持动态过滤器与静态主键集合，作为查询、动作与权限的共同输入。
3. **Action type（受控业务动作）**：这是 MetaOntoOS 应用中心已有的职责，但可借鉴 Palantir 把动作声明为一等契约：参数 schema、前置校验、授权、幂等键、副作用、审批/确认、写回目标、审计回执。动作只能经应用中心组织，最终由对应数据域唯一写入权威执行；跨存储用发件箱/意图 + 幂等 + 核对，不引入全局事务。
4. **Interface（接口/多态）**：若业务存在多类型统一查询（如“所有可搜索资产”），定义接口契约与实现关系；这与 Microsoft 预览不支持多态形成差异化，但不要在没有真实消费方时过度设计。
5. **Function / 派生属性**：如确需服务端计算，优先以受控、可审计、隔离的函数/表达式实现，并明确其是否可产生写入副作用；不要允许任意脚本直接越过宿主令牌或写入权威。
6. **Rule 的语义要写清楚**：Microsoft 的 rule 是自然语言 guardrail，不执行；MetaOntoOS 若需要可执行规则，应把“声明式约束/质量规则/动作校验”与“给 agent 的自然语言说明”分字段、分生命周期管理，避免把提示词当校验。

### 5.3 AI/Agent：采用 NVIDIA 的证据化只读 + Microsoft 的 Plan/Act 纪律

- **只读 MCP 先行**：把对象类型、属性、链接、映射、查询与规则以只读工具暴露给宿主侧 agent；所有对外调用经宿主转发，沿用宿主令牌边界。
- **答案必须带证据**：查询返回结构化结果 + 实际查询/来源/版本/权限过滤说明；工具调用校验对象/字段存在且当前用户可见；无法执行就明确拒答，不编造数据。
- **Plan / Act 分离**：默认只读/预览；写入动作必须显式进入 Act，并走应用中心审批/确认与幂等回执。可借鉴 Microsoft 的 patch 预览与稳定 ID 保留；不照搬其“无逐操作撤销”，MetaOntoOS 应有自己的审计与补偿/回滚策略。
- **生成结果只是草稿**：借鉴 NVIDIA 的人工编辑、认证与失败可见；自动生成的映射/关系必须标记为 draft/uncertified，不能让 agent 自动把推断关系升级为权威。
- **可评测**：为语义检索、对象查询、动作执行建立可重复评测集；不要只引用模型能力或演示效果。

### 5.4 安全与治理：保持宿主边界，补齐对象/属性级策略

- 继续以宿主令牌为唯一边界、后端请求鉴权、共享配置 `evaluateAccess`（RLS + 字段掩码）为基础；Palantir 的 markings/purposes/roles 与“agent 工具调用、memory、日志同受策略约束”值得纳入路线图，但应按真实合规需求逐步落地，不要一次做成重型平台。
- 区分「读时过滤」与「端到端保护」：Palantir OSDK 的 read-time enforcement 教训是，仅过滤 SDK 返回的数据不能保护已返回 payload 与下游副本；MetaOntoOS 需同时考虑传输、缓存、日志、导出与 agent 上下文的权限边界。
- 每个动作必须有授权、校验、幂等、审计与可核对回执；这是运营本体区别于“语义搜索工具”的底线。

### 5.5 产品与工程路线（建议）

1. **阶段 A（语义与契约）**：对象类型/属性/链接/接口/版本化 + 数据中心绑定映射 + 只读查询/图谱/MCP；优先让对象定义可被宿主、前端、agent 共同消费。
2. **阶段 B（受控动作）**：Action type 契约、审批/确认、幂等、发件箱/回执、审计；先在单一数据域打通，再复制到多域；不追求跨存储全局事务。
3. **阶段 C（AI 与运营）**：证据化问答、草稿生成与人工认证、Plan/Act、评测集；再评估动态策略、多态统一查询与规模化实例索引。
4. **互操作**：借鉴 Microsoft 的 RDF/OWL/Turtle 导入导出与 NVIDIA 的 Ossie YAML，按真实生态需求选择；对外 API 继续以语义服务契约与 OSDK 风格的类型安全契约为核心，不新增直连 Cypher/SQL 的对外入口。
5. **不要做的事**：不要宣称“开源 Palantir”；不要把社区 clone 当生产内核；不要把自然语言规则当可执行校验；不要让 LLM 直接生成并执行未校验 SQL/写入；不要为“自动本体”牺牲稳定 ID、来源与审计。

---

## 6. 证据口径与限制

- 本报告为**静态资料调研**：基于 2026-12-21 可访问的官方文档、官方 GitHub 仓库/API、README 与架构文档；未申请/部署 Microsoft Fabric 租户，未安装运行 NVIDIA Auto Ontology，未访问 Palantir Foundry 实例，未执行任何基准或安全测试。
- GitHub stars、forks、issues、release 版本为 2026-12-21 快照，会随时间变化；NVIDIA 仓库更新活跃，文档存在内部口径漂移（连接器数量 11/12/13），报告中已明确标注。
- Microsoft Fabric IQ Ontology 与 Ontology Agent/版本历史/MCP 等均为 **预览**（官方文档更新日期在 2026-11 月），功能、限制与退役时间可能变化；报告中“旧体验 2027-01-31 退役”等时间点来自当时文档，实施前需重新核对。
- NVIDIA 的基准排名与 “lift” 为项目自述/项目自带评测，本报告未复测；其开源许可证为 Apache-2.0，但生产适用性仍需代码审计、威胁建模与实测。
- Palantir 核心闭源；官方 OSDK/Platform SDK 的许可证与仓库活跃度按快照记录，`osdk-ts` 根目录未检出统一 LICENSE、包级声明 Apache-2.0，使用前应逐仓库/逐包核对。社区 “OpenFoundry” 类项目仅做范围与成熟度提示，未做完整代码审计。
- 本报告不构成采购、合规或安全认证建议；涉及真实数据、真实租户与生产写入前，应按 MetaOntoOS 的门禁与生产流程另行验证。

---

## 7. 主要来源

### Microsoft

- [What is ontology (preview)?](https://learn.microsoft.com/en-us/fabric/iq/ontology/overview)
- [How to bind data](https://learn.microsoft.com/en-us/fabric/iq/ontology/how-to-bind-data)
- [How to use ontology graph](https://learn.microsoft.com/en-us/fabric/iq/ontology/how-to-use-ontology-graph)
- [How to use rules](https://learn.microsoft.com/en-us/fabric/iq/ontology/how-to-use-rules)
- [How to use the ontology MCP server](https://learn.microsoft.com/en-us/fabric/iq/ontology/how-to-use-ontology-mcp-server)
- [Import and export ontology](https://learn.microsoft.com/en-us/fabric/iq/ontology/how-to-import-export)
- [Use the ontology agent (preview)](https://learn.microsoft.com/en-us/fabric/iq/ontology/how-to-use-ontology-agent)
- [Manage version history in ontology (preview)](https://learn.microsoft.com/en-us/fabric/iq/ontology/how-to-use-version-history)
- [microsoft/Ontology-Playground](https://github.com/microsoft/Ontology-Playground)
- [microsoft/fabric-iq-ontology-sdk-net](https://github.com/microsoft/fabric-iq-ontology-sdk-net)

### NVIDIA

- [NVIDIA/auto-ontology](https://github.com/NVIDIA/auto-ontology)（README、`docs/architecture.md`、release v1.4.0、仓库 API 元数据）

### Palantir

- [Why ontology](https://www.palantir.com/docs/foundry/ontology/why-ontology)
- [Object types overview](https://www.palantir.com/docs/foundry/object-link-types/object-types-overview)
- [Link types overview](https://www.palantir.com/docs/foundry/object-link-types/link-types-overview)
- [Action types overview](https://www.palantir.com/docs/foundry/action-types/overview)
- [Functions overview](https://www.palantir.com/docs/foundry/functions/overview)
- [Interfaces overview](https://www.palantir.com/docs/foundry/interfaces/interface-overview)
- [Object backend overview](https://www.palantir.com/docs/foundry/object-backend/overview)
- [Ontology SDK overview](https://www.palantir.com/docs/foundry/ontology-sdk/overview)
- [palantir/osdk-ts](https://github.com/palantir/osdk-ts)、[palantir/foundry-platform-python](https://github.com/palantir/foundry-platform-python)
- 社区项目：上述表内各 GitHub 仓库链接
