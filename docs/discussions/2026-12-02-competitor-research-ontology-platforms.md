# 竞品调研：本体/知识图谱平台 TOP3（2026-12-02）

**用途**：为 MetaOntoOS 本体管理平台的产品设计与「腾讯云客户演示」提供外部参照。
**结论级别**：Star 数、许可证、发布节奏、最后提交时间为**实测**（GitHub API，2026-12-02 00:39–00:47 CST）；产品能力与演示形态为**官方文档/README 所述，本次未部署实测**。

## 0 结论摘要

1. **严格按 Star 排序，前三是图数据库，不是本体平台**：Dgraph 21,847 / Neo4j 17,518 / Cayley 15,068。Cayley 已停更（默认分支最后提交 2024-07-06、最后一次发布 2019-10-15），只具反面价值。
2. **剔除停更项目后的有效 TOP3**：Dgraph 21,847 / Neo4j 17,518 / NebulaGraph 12,485（NebulaGraph 最新 release 停在 2024-05，代码仍在维护，发版节奏慢）。
3. **真正的「本体原生」项目都在 5k 以下**：TypeDB 4,538 / TerminusDB 3,500 / Protégé 1,665 / Apache Jena 1,516。它们才是与 MetaOntoOS 同赛道的产品参照。
4. **对产品最有用的一句话**：万星级项目卖的是「存储与查询底座」，5k 以下项目卖的是「建模、版本、校验、治理」。MetaOntoOS 的差异化在工作台层，不必在存储层对标。
5. **最该抄的三件事**：TerminusDB 的版本 diff 叙事、Protégé 的校验解释、Dgraph/Neo4j 的「一键起环境 + 查询即出图」。最不该抄的：直接暴露 Cypher/Gremlin、把图数据库控制台当业务工作台。

## 1 方法与口径

- **查询方式**：GitHub REST API 逐仓库读取（`/repos/{owner}/{repo}`、`/license`、`/releases/latest`、`/releases?per_page=10`、`/commits?per_page=1`），不用记忆、不用搜索结果页。
- **查询时间**：2026-12-02 00:39–00:47 CST（UTC 2026-12-01 16:39–16:47Z）。Star 数为该时点快照，之后会变。
- **候选域**：自称「图数据库 / 知识图谱 / 本体 / 语义 Web」且能承担本体或 KG 存储/建模的项目。
- **筛选规则**：
  - 排除已归档：Kùzu（4,021，`archived=true`，最后提交 2025-10-10）。
  - 排除纯向量库、文档库、图计算框架（TinkerPop 仅列名参照）。
  - 停更项目保留在榜内但标注，不直接当作「有效竞品」。
  - 商业产品（Stardog、TopBraid、GraphDB、Foundry 等）不参与 Star 排名，仅作能力参照。
- **已知偏差**：Neo4j 的 Star 集中在主仓库，但其生态大量分布在 `neo4j-contrib`、`neo4j-labs` 等子仓库，实际影响力被低估；Dgraph 的 Star 含历史版本迁移过来的积累。Star 只反映「关注度存量」，不反映活跃度或本体能力。

## 2 候选池与 Star 榜（实测）

| 项目 | Stars | 许可证 | 默认分支最后提交 | 最新发布 | 定位 |
| --- | ---: | --- | --- | --- | --- |
| dgraph-io/dgraph | 21,847 | Apache-2.0 | 2026-12-01 | v25.5.1（2026-10-22） | 属性图数据库，实时查询 |
| neo4j/neo4j | 17,518 | GPL-3.0 | 2026-10-20 | GitHub 标签停在 2017（不作为发版渠道） | 属性图数据库 + 生态 |
| cayleygraph/cayley | 15,068 | Apache-2.0 | **2024-07-06** | v0.7.7（**2019-10-15**） | 四元组存储（停更） |
| vesoft-inc/nebula | 12,485 | Apache-2.0 | 2026-09-08 | v3.8.0（**2024-05-17**） | 分布式图数据库 |
| JanusGraph/janusgraph | 5,873 | Apache-2.0（文档 CC-BY-4.0） | 2026-10-28 | v1.2.0（2026-10-25） | 分布式图数据库（TinkerPop） |
| apache/age | 4,962 | Apache-2.0 | 2026-11-23 | — | PostgreSQL 图扩展 |
| memgraph/memgraph | 4,684 | NOASSERTION（需复核） | 2026-12-01 | — | 内存图数据库 |
| typedb/typedb | 4,538 | MPL-2.0 | 2026-12-01 | 3.15.0（2026-11-16） | 类型系统 + 推理 |
| kuzudb/kuzu | 4,021 | MIT | 2025-10-10（**已归档**） | — | 嵌入式图数据库 |
| terminusdb/terminusdb | 3,500 | Apache-2.0 | 2026-11-30 | v12.1.0-rc5（2026-11-25） | 文档图 + 版本控制 |
| apache/tinkerpop | 2,158 | Apache-2.0 | 2026-12-01 | — | 图计算框架 |
| oxigraph/oxigraph | 2,079 | Apache-2.0 | 2026-12-01 | — | RDF 三元组库 |
| protegeproject/protege | 1,665 | NOASSERTION（BSD 风格，Stanford 版权） | 2026-11-27 | 5.6.9（2026-03-07） | OWL 本体编辑器 |
| apache/jena | 1,516 | Apache-2.0 | 2026-12-01 | GitHub 无 release | 语义 Web 框架 |
| openlink/virtuoso-opensource | 980 | NOASSERTION | 2026-11-16 | — | 多模型 RDBMS / Linked Data |
| eclipse-rdf4j/rdf4j | 427 | BSD-3-Clause | 2026-12-01 | — | RDF 框架 |

2026 年内 GitHub Release 次数（top10 窗口内）：Dgraph 10、TerminusDB 10、TypeDB 10、JanusGraph 1、Cayley 0。

## 3 有效 TOP3 详析

### 3.1 Dgraph（21,847）

- **仓库**：https://github.com/dgraph-io/dgraph
- **许可证**：Apache-2.0（可商用，需保留声明）。
- **活跃度（实测）**：2026-12-01 仍有提交（nightly CVE 清理，Go 1.27.4）；2026 年 10 次 release；最新 v25.5.1（2026-10-22）；open issues 120。
- **核心能力（官方所述）**：DQL 查询、GraphQL 接口、predicate/type schema 与索引、水平扩展、备份恢复；配套 Ratel 可视化控制台。
- **演示亮点**：单机 Docker 起服务，Ratel 里跑一句查询立刻出关系图；schema 可视化与索引配置同屏。
- **可借鉴**：
  1. **一键起环境 + 一键数据集**的演示路径（客户面前不折腾运维）。
  2. 查询结果「图 / JSON / 表」切换的即时反馈。
  3. schema 作为可见对象管理（而不是埋在代码里）。
- **不可照搬**：它没有「对象版本 / 发布 / 回退」语义，也没有本体级校验；Ratel 是开发者工具，不是业务工作台。**我们的对象级发布是差异化，不要为了像它而弱化发布语义。**

### 3.2 Neo4j（17,518）

- **仓库**：https://github.com/neo4j/neo4j
- **许可证**：Community 版 GPL-3.0；Enterprise / Aura 为商业许可。GPL 对嵌入式分发有传染性，作为独立服务使用需法务确认。
- **活跃度（实测）**：默认分支最后提交 2026-10-20（CVE 修复）；GitHub Releases 不作为发版渠道（最新标签 3.2.0-alpha08，2017 年）；open issues 263。
- **核心能力（官方所述）**：Cypher 查询、Browser / Bloom / Workspace 可视化、APOC 过程库、`neosemantics (n10s)` 支持 RDF/OWL 导入导出与 SHACL 校验。
- **演示亮点**：Browser 的「图 / 表 / 文本」三视图联动、点击节点展开邻域、查询历史与参数化示例；Bloom 面向业务人员的无代码探索。
- **可借鉴**：
  1. **点开即邻域**的探索手感（比整图渲染更适合演示）。
  2. 结果三视图切换：业务看关系图，技术看表格/JSON。
  3. 内置示例图 + 引导式查询，新用户 60 秒内出第一个结果。
- **不可照搬**：直连 Cypher 的开放查询口（我们的 ADR 明确禁止对外直连 Cypher/SQL）；GPL 边界；它同样没有对象级发布/版本语义。
- **注**：n10s 证明「RDF/OWL 本体 + 属性图存储」可以共存，可作为我们语义层与实例层关系的旁证，但它是插件不是产品主线。

### 3.3 NebulaGraph（12,485）

- **仓库**：https://github.com/vesoft-inc/nebula；可视化 https://github.com/vesoft-inc/nebula-studio（278 stars）
- **许可证**：Apache-2.0。
- **活跃度（实测）**：最后提交 2026-09-08；最新 release v3.8.0（2024-05-17），**发版已停约 2.5 年**；open issues 705。
- **核心能力（官方所述）**：nGQL、分布式存储/计算分离、schema（tag/edge type）、Studio 可视化、集群运维。
- **演示亮点**：Studio 里 schema 图 + 查询结果图 + 子图探索；适合讲「万亿级图」的规模故事。
- **可借鉴**：schema 图（tag/edge type 关系图）作为建模总览页；Studio 的「控制台 + 图探索 + schema」三块信息架构。
- **不可照搬**：集群部署重（meta/storaged/graphd），不适合单机演示环境；同样无本体版本/发布语义；发版停滞后生态风险高。
- **判断**：星数高但**不建议作为产品参照主线**，只取「schema 总览图」这一个 UI 手法。

### 3.4 反面案例：Cayley（15,068）

- **实测**：默认分支最后提交 2024-07-06；最后一次 release 2019-10-15；2026 年 0 次发布。
- **结论**：Star 是历史沉淀，不是活跃度，也不是产品价值。**选型/对标必须先看最后提交与发版节奏，再看 Star。**
- 对我们的提醒：对外材料里如果引「行业标杆」，要引仍在发版的项目，否则客户一查就露。

## 4 同赛道：本体原生平台（更值得对标）

| 项目 | Stars | 许可证 | 最新发布 | 与本项目的关系 |
| --- | ---: | --- | --- | --- |
| typedb/typedb | 4,538 | MPL-2.0 | 3.15.0（2026-11-16） | 类型系统 + 推理规则，最接近「本体驱动」叙事 |
| terminusdb/terminusdb | 3,500 | Apache-2.0 | v12.1.0-rc5（2026-11-25） | 文档图 + git 式版本控制，最接近我们的发布/版本能力 |
| protegeproject/protege | 1,665 | BSD 风格 | 5.6.9（2026-03-07） | OWL 编辑器 + reasoner，校验解释的标杆 |
| apache/jena | 1,516 | Apache-2.0 | 无 GitHub release | 语义 Web 框架 + Fuseki SPARQL 端点，标准契约参照 |

- **TypeDB**：把「规则推理」做成演示主线——定义规则后，新事实自动出现，客户能直观看到「本体不只是表结构」。可借鉴「推理结果高亮 + 解释链」；不可照搬其类型系统（非 OWL）与较小生态。
- **TerminusDB**：branch / merge / diff / time-travel，像 Git 一样管数据。**这是我们最该补的演示叙事**：我们已有 release 日志、快照 digest、不可变历史，但界面上只显示「已发布/未发布」，客户看不到「改了什么」。
- **Protégé**：一致性检查 + 解释（哪个类、哪条公理导致不一致）。可借鉴「校验报告分级 + 定位 + 修复建议」；不可照搬桌面单机形态（无多租户、无发布、无 API）。
- **Jena**：SPARQL 作为对外标准契约。可借鉴「查询契约与结果集标准」；不可照搬框架式交付（不是产品）。

## 5 商业产品参照（不参与 Star 排名）

| 产品 | 形态 | 可借鉴点 |
| --- | --- | --- |
| Stardog | 商业知识图谱平台 | 虚拟图（不搬数据直接映射）、SHACL 校验、推理与解释 |
| TopBraid EDG | 商业本体治理 | 本体生命周期治理、术语/词汇表管理、审批流 |
| Ontotext GraphDB | 商业 RDF 图库（有免费版） | 本体可视化、相似度检索、集群 |
| Palantir Foundry | 商业数据/本体平台 | 「对象类型 → 对象实例 → 应用」的业务叙事与权限穿透 |
| Neo4j Enterprise / Aura | 商业图平台 | 运维控制台、监控、热备 |

**用途**：客户如果拿 Foundry/Stardog 做比较，我们的回答应是「同一套语义驱动，但交付在腾讯云私有环境、可审计、可回退」，而不是比功能数量。

## 6 与 MetaOntoOS 现状对照

依据：`docs/architecture/ontology-center-target-architecture.md`、`docs/superpowers/plans/2026-11-16-ontology-object-release.md`、`verification/prod-crosscheck-20261127/report.md`（均为文档口径）。

| 能力 | 竞品做法 | MetaOntoOS 现状 | 演示影响 |
| --- | --- | --- | --- |
| 版本与发布 | TerminusDB：git 式 branch/merge/diff；图数据库：无 | 对象级发布为唯一发布单元、整模型快照派生、不可变历史、`activateModel` 回退（已实现） | **领先图数据库，落后 TerminusDB 的「diff 可视化」** |
| 数据装载 | Dgraph/Neo4j：内置示例数据集与一键导入 | 仓库有 material/inventory/supplier/purchase-order 参考，但无种子包/重置 | **演示最大风险：空库或脏库** |
| 校验 | Protégé：reasoner 解释；Stardog：SHACL 报告 | `checkModel` 返回错误码（如 `OBJECT_SCOPE_VIOLATION`） | 讲不清「为什么不能发布」 |
| 定义 → 实例 | Stardog：虚拟图同屏；Neo4j：点开即邻域 | 定义在工作台、实例在数据中心，靠跳转；跨中心只读 | 演示来回切页，故事断 |
| 结果完整性 | 主流产品显式分页/截断标注 | 语义服务固定 1,000 行、total 按全量算、不标 truncated（PROD/P1-01） | 把部分结果当完整，客户一问就穿 |
| 状态可见性 | Neo4j Browser：server status 常驻 | 生产无 active 本体 head 时 UI 无恢复入口（PROD-01） | 事故时页面空白，无法自救 |
| 权限 | 商业产品对象级 ACL + 字段掩码 | `evaluateAccess` RLS + 字段掩码（已实现），缺对象级拒绝 | 演示可讲，深度不足 |

## 7 五条改进建议（按客户演示价值排序）

### 建议 1：演示数据种子包 + 一键重置（成本 S–M）

- **对标**：Dgraph 一键数据集、Neo4j 内置示例图。
- **缺口**：演示环境常为空库或半脏数据；样例数据靠人工准备，不可重复。
- **做法**：`demo seed` 幂等命令：独立演示工作区（workspaceId 隔离）→ 装载 1 个已发布模型 + 3 个对象版本链 + 实例/关系 → 输出基线版本号与 digest；配套 `demo reset` 回到基线。UI 给「演示模式」入口。
- **验收**：空库到可演示 ≤ 5 分钟；连续 reset 两次后 active 版本、digest、对象计数完全一致；不触碰生产工作区。
- **为什么排第一**：没有数据，后面所有页面都讲不了。

### 建议 2：发布前版本 diff + 对象时间线（成本 M）

- **对标**：TerminusDB 的 diff / time-travel。
- **缺口**：已有 release 日志、`objectDraftSnapshot`、`canonicalDigest`，但 UI 只显示「已发布/未发布」。
- **做法**：发布抽屉展示 v1.2 → v1.3 的 typed diff（属性/关系/动作/规则/绑定 的增删改），按对象分组；无变更显式 `NO_OBJECT_CHANGES`；跨对象改动提示 `OBJECT_SCOPE_VIOLATION` 并指出越界对象。
- **验收**：任一对象改 3 处 → diff 精确列出 3 条且可跳转；只读历史版本可查看当时 diff；diff 与 `canonicalDigest` 口径一致。

### 建议 3：定义 → 实例同屏，并显式标注「截断/空态/来源」（成本 M）

- **对标**：Stardog 虚拟图、Neo4j Browser 点开即邻域。
- **缺口**：定义与实例跨页跳转；语义服务 1,000 行截断不标注（P1-01）；无数据时空白。
- **做法**：对象页右侧「数据」面板：active 版本徽标 + 实例计数 + 3 条样例 + 来源绑定 + 「只读/截至时间」标注；超限显示「已展示 1,000 / 共 N 条（截断）」；无数据给「未绑定来源」引导。
- **验收**：任一对象 2 秒内出计数与样例；有 ACL 掩码；超 1,000 行时明示截断且 total 口径一致；空态有下一步动作。

### 建议 4：发布校验报告可读化（成本 S）

- **对标**：Protégé reasoner 解释、Stardog SHACL 报告。
- **缺口**：`checkModel` 只回错误码，演示时只能念码。
- **做法**：分级报告（阻断/警告/提示）+ 每条含对象定位、原因、修复建议、一键跳转；顶部汇总「2 阻断 3 警告 → 不可发布」或「校验通过 · 耗时 0.4s · 校验版本 v23」。
- **验收**：构造版本重复、越界改动、sections 缺失 3 类错误，报告逐条解释并可定位；无错误时给出通过凭证（版本 + 时间 + digest 短码）。

### 建议 5：顶部发布状态条 + 一键恢复入口（成本 S）

- **对标**：Neo4j Browser 的 server status。
- **缺口**：生产无 active 本体 head 时 UI 只有空白/「暂不可用」，无激活入口（PROD-01）。
- **做法**：工作台顶部常驻：active 版本、digest 短码、发布时间/发布人、消费者（数据中心/应用中心/AI）读取状态；异常转红并给「激活上一已发布版本 / 重新发布」入口；状态与 `/health`、`release.json` 对齐。
- **验收**：人为置空 active → 顶部红条 + 明确下一步；恢复后自动转绿；状态与后端探针一致，不再出现「页面空白但 /health 200」。

## 8 数据来源

- GitHub API（逐仓库）：`https://api.github.com/repos/<owner>/<repo>`、`/license`、`/releases/latest`、`/releases?per_page=10`、`/commits?per_page=1`
- 仓库页：
  - https://github.com/dgraph-io/dgraph
  - https://github.com/neo4j/neo4j
  - https://github.com/vesoft-inc/nebula
  - https://github.com/JanusGraph/janusgraph
  - https://github.com/typedb/typedb
  - https://github.com/terminusdb/terminusdb
  - https://github.com/protegeproject/protege
  - https://github.com/apache/jena
  - https://github.com/cayleygraph/cayley
- 许可证原文：`https://raw.githubusercontent.com/JanusGraph/janusgraph/master/LICENSE.txt`（Apache-2.0 + CC-BY-4.0）、`https://raw.githubusercontent.com/protegeproject/protege/master/license.txt`（Stanford BSD 风格）

## 9 边界与未验证

- 本次**未部署、未安装、未实际操作**任何竞品；「核心能力/演示亮点」来自官方文档与仓库 README，属**文档口径**，不是实测。
- Star、许可证、提交/发布时间为 2026-12-02 00:39–00:47 CST 快照，会随时间变化；引用时请带查询时间。
- 许可证判断仅基于仓库声明，**商用前需法务复核**（尤其 Neo4j GPL-3.0、JanusGraph/Protégé 的 NOASSERTION、Memgraph）。
- 未评估竞品的性能、集群规模、国产化/信创适配、腾讯云部署成本；这些需要单独立项。
- 与 MetaOntoOS 的对照基于文档与 2026-11-27 生产交叉验收报告，未在本次调研中重新跑本地实例。
