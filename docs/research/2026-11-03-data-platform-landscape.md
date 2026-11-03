# 企业级数据平台 / 数据中心开源对标调研

- 日期：2026-11-03。
- 状态：调研报告，只读调研，不改动任何现有实现或既有文档。
- 目的：为 MetaOntoOS「本体驱动平台 + 数据中心」（六工作区：数据资产、数据集成、数据治理、数据运算、运行中心、数据服务）提供对标基线。
- 数据口径：star 数、`pushed_at`、`license`、`archived` 全部来自 GitHub GraphQL API 实时抓取，**抓取时刻 2026-11-03 19:54（UTC+8）**，共 35 个仓库。star 数是该时刻的近似值，会随时间漂移。

## 0 结论摘要

1. **六工作区的划分与行业主流分层基本对齐，但缺两块"横切件"：元数据变更事件、指标语义层。** 前者是数据治理的地基（DataHub / OpenMetadata / Atlas 三家都用事件驱动），后者是数据服务的出口（Cube / dbt Semantic Layer）。我们两处都还没有独立对象。
2. **本体的路子是对的，但业内成熟做法是"存储 → 语义 → 动作"三段分离**，Palantir Foundry 的 Object Storage V2 / Ontology / Actions 就是这条线；我们的 ADR 0017（Neo4j 承载本体权威）+ ADR 0009（统一业务动作协调）方向一致，缺的是存储层的事务化版本语义（Iceberg / TerminusDB 可借）。
3. **数据集成不必自造协议。** Airbyte 的 `spec / check / discover / read` 四方法契约 + `RECORD / STATE` 两类消息，几乎可以 1:1 映射到我们"连接检查 → 结构发现 → 分页读取 → 检查点"的既定设计。
4. **运行中心的最大缺口不是"能跑"，而是"能按分区重跑"。** Dagster 的 partition + backfill 语义是行业默认预期；我们目前只有检查点，没有分区键作为运行唯一键的一部分。
5. **质量能力的关键不是规则种类，而是结果形状。** Great Expectations 的 `success / observed_value / unexpected_list / unexpected_index` 四元组，直接对应我们"失败不冒充零问题"的要求；SodaCL 的 YAML 断言则是更轻的可执行形态。
6. **star 数不代表适配度。** 排名靠前的 ClickHouse、Airflow、DuckDB、Qdrant 都是各自领域的重型基础设施，直接引入的成本远高于借鉴其契约设计；反倒是 2,000★ 量级的 OpenLineage / Marquez 契约最值得我们抄。

### star 排名前 8（抓取时刻 2026-11-03 19:54 UTC+8）

| # | 项目 | ★ | 领域 |
| --- | --- | --- | --- |
| 1 | [ClickHouse/ClickHouse](https://github.com/ClickHouse/ClickHouse) | 50,727 | 列式 OLAP |
| 2 | [apache/airflow](https://github.com/apache/airflow) | 47,352 | 编排调度 |
| 3 | [duckdb/duckdb](https://github.com/duckdb/duckdb) | 42,768 | 嵌入式分析引擎 |
| 4 | [qdrant/qdrant](https://github.com/qdrant/qdrant) | 35,404 | 向量检索 |
| 5 | [temporalio/temporal](https://github.com/temporalio/temporal) | 24,157 | 持久化执行 |
| 6 | [pgvector/pgvector](https://github.com/pgvector/pgvector) | 23,571 | PostgreSQL 向量扩展 |
| 7 | [airbytehq/airbyte](https://github.com/airbytehq/airbyte) | 22,308 | 数据集成 |
| 8 | [cube-js/cube](https://github.com/cube-js/cube) | 21,153 | 语义层 |

## 1 调研口径与读法

| 项 | 说明 |
| --- | --- |
| 数据来源 | `gh api graphql` 单次批量查询 35 个仓库，字段 `nameWithOwner`、`stargazerCount`、`pushedAt`、`isArchived`、`licenseInfo.spdxId` |
| 抓取时刻 | 2026-11-03 19:54（UTC+8） |
| star 语义 | 抓取时刻快照，非实时；同一项目在不同日期可能相差数百 |
| `pushed_at` | 默认分支最后一次推送时间，本文按 UTC+8 折算为日期；**它不代表版本发布节奏，只代表仓库活跃** |
| `NOASSERTION` | GitHub 未能识别出单一 SPDX 标识（多许可文件或许可混杂）。**商用前必须人工核对 LICENSE 文件**，本文不替它下结论 |
| 仓库改名 | 请求 `great-expectations/great_expectations` 与 `dbt-labs/dbt-core` 时，API 返回的规范名分别是 `fivetran/great_expectations` 与 `dbt-labs/dbt`，说明仓库已迁移/改名；本文按规范名引用 |
| Singer 生态 | `singer-io/singer-spec` 在本次抓取中 API 返回 NOT_FOUND（仓库不可访问），Singer 协议改以 `singer-io/singer-python` 与 Meltano 为参照 |
| 闭源标注 | Stardog、Ontotext GraphDB、Palantir Foundry 均为闭源商业产品，其 GitHub 仓库只是 SDK / 容器封装，**不构成产品本体**，已在正文单独标注 |
| 既有硬约束 | 建议已对照仓库 `CLAUDE.md` 校准：每个数据域单一写入权威、跨存储不做全局事务（发件箱/意图 + 幂等 + 可核对回执）、对外只经宿主转发、正式路径不允许 mock 回退、已有 `evaluateAccess`（RLS + 字段掩码） |

**六工作区的口径**（依据仓库 `CLAUDE.md` 与既有方案）：数据资产、数据集成、数据治理、数据运算、运行中心、数据服务。当前 UI 是任务式入口（数据目录 / 数据接入 / 业务对象 / 待处理 / 运行记录 / 数据服务），本报告一律按六个能力域归类，**不新增与资产脱节的平行目录**。

## 2 全景映射

| 能力域 | 代表项目（★） | 主要在 MetaOntoOS 的落点 | 可优先借鉴的契约 |
| --- | --- | --- | --- |
| 元数据目录 / 治理 | DataHub 12,942 / OpenMetadata 15,667 / Atlas 2,163 / Amundsen 4,784（归档） | 数据治理（主）+ 数据资产 | aspect + MCE/MAE 事件、change_event、type system |
| 血缘 | OpenLineage 2,739 / Marquez 2,301 | 运行中心 + 数据治理 | RunEvent + facet、run/dataset 版本 |
| 数据集成 | Airbyte 22,308 / Debezium 13,311 / Singer 586 / SeaTunnel 9,784 | 数据集成 | spec/check/discover/read、RECORD/STATE、offset |
| 质量与契约 | Great Expectations 11,914 / Soda Core 2,463 / dbt 14,112 | 数据治理 + 数据运算 | expectation suite、SodaCL、contract enforced |
| 编排调度 | Dagster 16,363 / Airflow 47,352 / Temporal 24,157 / DolphinScheduler 14,550 | 运行中心 + 数据运算 | asset + partition + backfill、durable execution |
| 查询 / 计算 | Trino 13,435 / DuckDB 42,768 / DataFusion 9,565 / ClickHouse 50,727 | 数据运算 | connector SPI、TableProvider、MergeTree 版本 |
| 本体 / 语义层 | TerminusDB 3,469 / Neo4j 17,387 / Cube 21,153 / Stardog、GraphDB（闭源） | 数据资产 + 数据服务 | 分支合并、语义层四要素、OWL 推理 |
| 存储版本 | Iceberg 9,401 | 数据资产 | snapshot / schema evolution / partition evolution |
| 检索 | pgvector 23,571 / Weaviate 16,933 / Qdrant 35,404 | 数据服务 | 过滤下推、多租户、混合检索 |
| 特征 / 发现 | Feast 7,353 / ODD Platform 1,441 / Linkis 3,416 | 数据服务 / 数据治理 / 数据运算 | point-in-time join、统一实体模型、计算网关 |

## 3 分域详述

### 3.1 元数据目录与数据治理

| 项目 | ★ | 一句话定位 | 落点工作区 |
| --- | --- | --- | --- |
| datahub-project/datahub | 12,942 | 事件驱动的元数据平台，事实上的开源目录标准 | 数据治理（主）、数据资产 |
| open-metadata/OpenMetadata | 15,667 | 一体化元数据 + 质量 + 治理 + 血缘平台 | 数据治理（主）、数据资产 |
| apache/atlas | 2,163 | 强类型系统 + 分类 + 血缘的治理型元数据仓库 | 数据治理 |
| amundsen-io/amundsen | 4,784 | 早期数据目录三件套，**已归档** | 数据资产（只作历史参考） |
| OpenLineage/OpenLineage | 2,739 | 血缘事件开放标准，与实现解耦 | 运行中心、数据治理 |
| MarquezProject/marquez | 2,301 | OpenLineage 的参考实现，血缘服务 | 数据治理、运行中心 |

#### 3.1.1 DataHub — [datahub-project/datahub](https://github.com/datahub-project/datahub)

**定位**：把"元数据"当成事件流来管理的平台，目录、搜索、血缘、治理都建立在这条流上。

**核心能力**：实体-切面（entity-aspect）模型与 URN 寻址；MCE/MAE 事件流；GraphQL 读写 API；数据集/作业/列三级血缘；域、术语表、标签、所有权；断言（assertions）与数据契约；Actions 框架（元数据变更触发动作）；采集框架 source → transformer → sink。

**落点**：数据治理（主），数据资产（目录与搜索），运行中心（元数据事件与血缘事件的生产者）。

**可借鉴设计**：

- **MCE / MAE 分离**。MCE（Metadata Change Event）是"实体快照提案"，携带 URN 与若干切面的完整值；MAE / Metadata Change Log 是真正落库的**逐切面增量**。这样变更既可按实体重放（快照），也可按切面订阅（增量）。
- **切面带版本号**（`_version`）做乐观并发：写入方带期望版本，冲突即拒绝，不需要读-改-写锁。这条直接对应我们 `shared.workspaces.state` 用 `revision` + `FOR UPDATE` 的现状——切面版本可以让我们把"整文档加锁"降到"单切面 CAS"。
- **采集三段式**（source / transformer / sink）与声明式 recipe：采集逻辑与落库逻辑解耦，同一来源可喂多个 sink。
- **断言对象挂在资产上**，而不是独立的质量系统——质量结论天然属于资产上下文。

**不要照抄的**：Kafka + Elasticsearch + 图服务的三件套部署成本，对一个以 PostgreSQL 为主库的平台过重。

#### 3.1.2 OpenMetadata — [open-metadata/OpenMetadata](https://github.com/open-metadata/OpenMetadata)

**定位**：把目录、质量、治理、血缘、协作放进同一个模型与同一个 UI 的一体化平台。

**核心能力**：JSON Schema 定义的统一实体模型；`change_event` 变更事件表 + Event Publisher（可推 webhook / Kafka）；搜索索引由变更事件增量维护；Python 采集框架与连接器；profiler 与数据质量测试（test definition / test suite）；列级血缘；术语表与分类分级（PII）；数据契约。

**落点**：数据治理（主），数据资产。

**可借鉴设计**：

- **实体 JSON 与 `change_event` 同事务写入**，再由独立的索引消费者把事件投影到搜索引擎。这是"权威存储 + 派生索引"最干净的做法：索引永远可重建，且重建过程可断点续跑。
- **`change_event` 记录 `previousVersion` / `newVersion` / `changeType`**，使"某字段何时被谁改过"成为一次索引扫描，而不是 diff 两个 JSON 文档。
- **变更事件同时是对外集成契约**：webhook 与 Kafka 复用同一条事件，不需要为集成单独造通知机制。
- 质量测试是**一等实体**（test definition 独立于 test case，可复用），而不是硬编码的规则枚举。

#### 3.1.3 Apache Atlas — [apache/atlas](https://github.com/apache/atlas)

**定位**：Hadoop 时代延续下来的治理型元数据仓库，强在类型系统与分类传播。

**核心能力**：类型系统（EntityDef / RelationshipDef / ClassificationDef / StructDef / EnumDef）；实体与分类（classification）及其**自动传播**（血缘传播、分类传播）；血缘；hooks（preCreate / preUpdate 强制校验）；变更通知走 `ATLAS_ENTITIES` 主题，`addons/kafka-bridge` 负责把通知桥接到下游。

**落点**：数据治理。

**可借鉴设计**：

- **类型即 schema**：元数据类型是可声明、可版本化的定义，而不是代码里的固定表。我们的"结构定义与映射修订"可以借用这个思路，把资产类型做成可发布对象。
- **分类传播**：给上游打 PII 标签，下游自动继承。这比"逐表手工打标"可靠，是细粒度治理省人力的关键机制。
- **hooks 作为写入闸门**：所有元数据写入前强制过校验，而不是靠应用层自觉。这与我们"隔离由数据库保证、不靠约定"的原则同构。
- **kafka-bridge 把内部通知转成标准消息**：内部事件格式不必等于对外契约。

#### 3.1.4 Amundsen — [amundsen-io/amundsen](https://github.com/amundsen-io/amundsen)（**已归档**，勿选型）

**定位**：Lyft 开源的早期数据目录，元数据服务 + 搜索服务 + 前端三件套 + databuilder 采集库。

**核心能力**：表/列级元数据、所有权、标签、搜索、dbt 血缘（另库）。

**落点**：数据资产（历史参考）。

**可借鉴设计**：**页面信息层级**（表 → 列 → 所有者 → 常用查询）至今仍是资产详情页的事实标准；这个信息架构比它的代码更有价值。

**重要**：API 返回 `isArchived: true`、最后推送 2026-09-11。**任何新项目都不应把它当作在维护的依赖**，只作信息架构参考。

#### 3.1.5 OpenLineage — [OpenLineage/OpenLineage](https://github.com/OpenLineage/OpenLineage)

**定位**：血缘的开放事件标准，只定义"事件长什么样"，不规定怎么存、怎么算。

**核心能力**：`RunEvent` 模型；`eventType`（START / RUNNING / COMPLETE / FAIL / ABORT）；`job`（namespace + name + facets）与 `run`（runId + facets）分离；`inputs` / `outputs` 为 Dataset 列表；facet 为开放扩展点（含 `columnLineage` 列级血缘 facet）；`producer` 与 `schemaURL` 用于多实现共存；官方客户端覆盖 Airflow、Spark、dbt、Flink。

**落点**：运行中心（事件生产），数据治理（血缘消费）。

**可借鉴设计**：

- **job / run / dataset 三元分离**。"同一个作业的第 N 次运行"与"作业定义"是不同实体，这正是我们"作业、尝试与事件"三层该有的形状。
- **facet 是唯一扩展机制**：新增信息不改主模型，只在 facet 里加字段，并用 `_producer` / `_schemaURL` 标明来源与版本。这是"标准稳定 + 实现自由"的典范，我们对外契约应当照此设计。
- **dataset 用 namespace + name 两级命名**：避免不同系统同名表互相覆盖，正好匹配我们多来源、多工作区的现实。
- **事件可缺省**：只有 START 没有 COMPLETE 也是合法输入，消费端必须容忍不完整。这条对"失败与未知结果独立标记"（我们已确立的原则）是直接支撑。

#### 3.1.6 Marquez — [MarquezProject/marquez](https://github.com/MarquezProject/marquez)

**定位**：OpenLineage 的参考实现，一个只做血缘的服务。

**核心能力**：接收 OpenLineage 事件；把 START/COMPLETE 聚合成 job version 与 dataset version；REST API（namespaces / jobs / datasets / lineage）；PostgreSQL 存储；独立 Web UI。

**落点**：数据治理、运行中心。

**可借鉴设计**：

- **"事件流进、版本模型出"**：原始事件是 append-only 的事实，job/dataset 的当前版本是从事件推导出的投影。我们的运行事件表也可以这样分层：`run_events`（事实）→ `job_version` / `dataset_version`（投影）。
- **只做一件事**：Marquez 不试图做目录、不做质量，只把血缘做透。这对我们是提醒——血缘可以作为独立模块先做对，不必等治理全量到位。

### 3.2 数据集成

| 项目 | ★ | 一句话定位 | 落点工作区 |
| --- | --- | --- | --- |
| airbytehq/airbyte | 22,308 | 连接器协议 + CDK 的集成平台，生态规模第一 | 数据集成（主） |
| debezium/debezium | 13,311 | 基于数据库日志的 CDC 事实标准 | 数据集成 |
| singer-io/singer-python | 586 | 极简 tap/target 协议与参考实现 | 数据集成 |
| apache/seatunnel | 9,784 | 批流一体的国产集成引擎 | 数据集成、数据运算 |

#### 3.2.1 Airbyte — [airbytehq/airbyte](https://github.com/airbytehq/airbyte)

**定位**：用一套四方法协议把"任意源 → 任意目的地"标准化，靠 CDK 把连接器开发成本压到最低。

**核心能力**：连接器协议 `spec` / `check` / `discover` / `read`；消息类型 `RECORD` / `STATE` / `LOG` / `SPEC` / `CONNECTION_STATUS` / `CATALOG` / `TRACE`；Python 与 Java CDK；连接器元数据 YAML；增量同步与状态检查点；normalization；destination 侧同协议复用。

**落点**：数据集成（主）。

**可借鉴设计**：

- **四方法契约**。`spec`（配置的 JSON Schema）→ `check`（连通性结论）→ `discover`（源端结构目录）→ `read`（数据流）。这四步与我们既定路径"连接检查 → 结构发现 → 分页获取 → 检查点"几乎同构，**可以直接把我们已有的 HTTP 连接器实现抽象成这四方法**，将来数据库连接器只需实现同一接口。
- **`check` 的返回是结构化结论而非布尔值**：区分网络、认证、权限、结构，与我们"不用 HTTP 200 代表数据集获取完成"的要求一致。
- **状态（state）对平台不透明**。连接器只负责产出一个可序列化的 state blob，平台只负责持久化与回传。这一条解决了"每种分页方式都要平台理解"的耦合。
- **`discover` 产出的是完整目录**（streams + JSON Schema + 支持的同步模式），不是仅字段列表——同步模式（全量/增量/去重）由源端声明，而不是平台猜测。

#### 3.2.2 Debezium — [debezium/debezium](https://github.com/debezium/debezium)

**定位**：读取数据库事务日志做 CDC，把每次行变更变成结构化事件。

**核心能力**：日志型捕获（非轮询）；initial snapshot + streaming 两阶段；`before` / `after` / `op`（c/u/d/r）；`source` 元数据（LSN、txId、ts_ms、库表）；offset storage 与 **schema history topic**（DDL 变更历史）；增量快照（signal table 触发）；`ExtractNewRecordState` 单消息转换。

**落点**：数据集成。

**可借鉴设计**：

- **`op` + `before` + `after` 三元组**是变更事件的完整表达，缺 `before` 就无法做幂等更新与审计。我们的批次模型目前只存"原始值"，加上 `before` 才能支持更新去重。
- **schema history 独立存储**：DDL 变化本身是被记录的事实，不是附注。我们"结构与映射修订"应当同构——**修订单独成表并可回放**。
- **offset 与 schema history 分离**：位置和结构是两类状态，混在一起会在 DDL 后无法恢复。
- **增量快照用信号表**：不用改配置、不用重启，向一张表写一行即可触发。这是很值得抄的运维友好设计。

#### 3.2.3 Singer 生态 — [singer-io/singer-python](https://github.com/singer-io/singer-python) / [meltano/meltano](https://github.com/meltano/meltano)

**定位**：最轻的集成协议——stdout 上跑 JSON Lines，三类消息搞定一切。

**核心能力**：`SCHEMA` / `RECORD` / `STATE` 三类消息；`--discover` / `--catalog` / `--state` / `--config` 四个约定参数；tap（源）与 target（目的地）在进程管道上直接对接；Meltano 作为上层编排与 ELT 管理。

**落点**：数据集成。

**可借鉴设计**：

- **协议小到可以在一天内实现**。`STATE` 消息的语义就是"在此处存个档"，与 Airbyte 的 state 等价但更原始——说明**检查点抽象不需要复杂**。
- **进程边界即连接器边界**：连接器是独立进程，崩溃不影响平台。我们的连接器若以 worker 进程运行，可用同样的隔离收益。
- **`--catalog` 支持部分列选择**：字段投影是协议的一部分，不是事后过滤。这对应我们"字段选择"应在读取请求里声明。

**注意**：`singer-io/singer-spec` 本次抓取返回 NOT_FOUND，Singer 已无权威单一规范仓库，生态处于低维护状态；`meltano/meltano` 2,675★ 仍在活跃（2026-11-03 有推送），但其定位是编排器而非协议。

#### 3.2.4 Apache SeaTunnel — [apache/seatunnel](https://github.com/apache/seatunnel)

**定位**：批流一体的数据集成引擎，Source / Transform / Sink 插件化。

**核心能力**：连接器插件 SPI；Zeta 引擎；checkpoint 支撑 exactly-once；HOCON 风格作业配置（env / source / transform / sink 四段）；离线与实时统一 API。

**落点**：数据集成、数据运算。

**可借鉴设计**：**四段式作业配置**（env / source / transform / sink）把"运行参数、输入、转换、输出"显式分区，比把所有东西塞进一个 config 对象更易校验。我们的计算定义可以借用这个形状。

### 3.3 数据质量与数据契约

| 项目 | ★ | 一句话定位 | 落点工作区 |
| --- | --- | --- | --- |
| fivetran/great_expectations | 11,914 | 声明式断言的标杆，结果形状最完整 | 数据治理（质量） |
| sodadata/soda-core | 2,463 | YAML 断言 DSL，最轻的可执行质量层 | 数据治理（质量） |
| dbt-labs/dbt | 14,112 | 模型 + 测试 + 契约 + 版本，转换层的工程化范式 | 数据运算、数据治理 |
| dbt-labs/dbt-semantic-interfaces | 107 | 指标语义层的接口规范 | 数据服务 |

#### 3.3.1 Great Expectations — [fivetran/great_expectations](https://github.com/fivetran/great_expectations)

**定位**：把数据质量写成可复用的声明式断言，并统一结果的形状。

**核心能力**：Expectation（`expectation_type` + `kwargs`）；Expectation Suite（JSON 集合，可版本化）；Checkpoint（对批次跑 suite 并触发动作）；Validation Result 四元组（`success` / `expected_value` / `observed_value` / `unexpected_list`，可选 `unexpected_index_list`）；Data Docs 静态报告；Data Context 管理配置与存储。

**落点**：数据治理（质量）。

**可借鉴设计**：

- **结果形状比规则数量重要**。`unexpected_index_list` 让"哪几行不合格"成为可定位证据，而不是一句"校验失败"。我们的质量结果表应至少存 `observed_value` 与不合格行的定位信息。
- **suite 是可版本化的 JSON 资产**：规则集合本身有版本，运行记录引用"用了哪个版本的 suite"。这正好补上我们"检查所用规则和输入版本"的要求。
- **断言与执行分离**：Expectation 只是声明，Checkpoint 决定对哪个批次跑、跑完做什么。同一套断言可用于开发、CI、生产三种场景。

**注意**：仓库已迁至 `fivetran/great_expectations`（API 返回规范名如此），说明项目已被 Fivetran 收购并转移；许可仍为 Apache-2.0。

#### 3.3.2 Soda Core — [sodadata/soda-core](https://github.com/sodadata/soda-core)

**定位**：用一份 YAML 就能跑的数据质量检查，运维与分析师可读。

**核心能力**：SodaCL 声明式检查（`row_count`、`missing_count`、`duplicate_count`、`schema` 必需列、`freshness`）；`failed rows` 段落可内嵌 SQL 取反例；`soda scan` CLI 与编程式 Scan API；Soda Cloud 提供异常检测与事件管理（商业）。

**落点**：数据治理（质量）。

**可借鉴设计**：

- **DSL 而非 SDK**：质量规则写进版本库、走 code review，而不是在 UI 里点选。这与我们"规则配置 → 对固定版本执行 → 问题定位"的路径天然契合。
- **`failed rows` 内嵌查询**：不合格样本由规则自己声明如何取，平台不需要理解每种规则的语义。
- **`freshness` 是一等检查类型**：新鲜度不是监控指标，而是质量断言（详见第 5 节 G5）。

#### 3.3.3 dbt — [dbt-labs/dbt](https://github.com/dbt-labs/dbt)

**定位**：把 SQL 转换工程化：模型即代码，测试、契约、版本、文档随之而来。

**核心能力**：model（`select` + `ref()` 构成 DAG）；materialization（view / table / incremental / ephemeral）；generic tests（`unique`、`not_null`、`accepted_values`、`relationships`）与 singular tests；**contract**（`contract: {enforced: true}` + 列 `data_type` 与 constraints，强制列集合与类型）；**model versions**（`versions:` + `latest_version`）；sources 与 `freshness`（`warn_after` / `error_after` + `loaded_at_field`）；exposures；`dbt build` 把测试与模型一起跑；`state:modified` 支持 CI 增量选择；manifest.json 作为机器可读产物。

**落点**：数据运算（模型与增量物化）、数据治理（契约与测试）。

**可借鉴设计**：

- **`ref()` 即依赖声明**。依赖不是配置文件里的边，而是代码里的引用——这让 DAG 永远与真实引用一致。我们的计算定义如果允许"引用另一个资产"的语法，就应解析出依赖，而不是让用户另填一张依赖表。
- **契约是"发布时校验"，不是"运行时报警"**。`enforced: true` 让 dbt 在构建期就断言列集合与类型，把破坏性变更挡在上游。
- **model versions 让同一模型多版本并存**，调用方锁定版本，避免"改一次口径全站漂移"。这正是我们"发布版本"该有的语义。
- **`state:modified`**：用上一次的 manifest 做对比，只跑受影响部分。我们做增量同步与重算时同样需要这个"基于上次产物的差异选择"。

#### 3.3.4 dbt Semantic Layer / dbt-semantic-interfaces — [dbt-labs/dbt-semantic-interfaces](https://github.com/dbt-labs/dbt-semantic-interfaces)

**定位**：指标语义层的接口规范，MetricFlow 的模型定义来源。

**核心能力**：semantic model（entities / dimensions / measures）；metric 类型（simple / ratio / cumulative / derived）；时间粒度与维度约束；由 MetricFlow 编译成各方言 SQL；通过 JDBC / GraphQL 暴露查询。

**落点**：数据服务。

**可借鉴设计**：**把"指标"从"查询"里拆出来**——调用方请求的是"指标 + 维度 + 时间粒度 + 过滤"，而不是一段 SQL。这是数据服务能否被复用的分水岭（详见 G3）。

**注意**：该仓库 107★、最后推送 2026-04-13，活跃度低，**规范价值大于实现价值**；实现侧应看 dbt 主仓与 MetricFlow。

### 3.4 编排与调度

| 项目 | ★ | 一句话定位 | 落点工作区 |
| --- | --- | --- | --- |
| dagster-io/dagster | 16,363 | 以"资产"为中心的编排，分区与回填语义最完整 | 运行中心（主）、数据运算 |
| apache/airflow | 47,352 | 以"任务"为中心的编排，生态与运维惯性最大 | 运行中心 |
| temporalio/temporal | 24,157 | 持久化执行引擎，长事务状态机 | 运行中心 |
| apache/dolphinscheduler | 14,550 | 可视化 DAG + 补数，国内企业常见选择 | 运行中心 |

#### 3.4.1 Dagster — [dagster-io/dagster](https://github.com/dagster-io/dagster)

**定位**：把"数据集/资产"而不是"任务"作为编排的第一公民。

**核心能力**：`@asset` 软件定义资产与 `deps` 依赖图；PartitionDefinition（daily / hourly / weekly / static / dynamic）与分区键；asset backfill（按分区区间回填，可单分区重跑）；`BackfillPolicy`（单次运行 vs 逐分区）；asset checks（`@asset_check`）；IOManager 抽象 IO；AutomationCondition / AutoMaterializePolicy 声明式物化；Definitions 与实例存储（PostgreSQL）；asset catalog 与血缘 UI。

**落点**：运行中心（主），数据运算（资产图）。

**可借鉴设计**：

- **资产是编排单元，作业是执行实例**。我们目前"作业 / 尝试 / 事件"三层里缺了"资产图"这一层——没有它，就无法回答"改这个资产要重算哪些下游"。
- **分区键是运行唯一键的一部分**。`(asset, partition_key, run)` 才能让"重跑昨天"是幂等操作而不是重复累积。这正是我们"重复提交不重复累计"要求的实现前提。
- **回填是一等操作**，不是"多跑几次"。回填要有区间、并发上限、逐分区状态与失败重试，且能单独取消。
- **asset checks 与资产同图**：质量结论直接挂在产出它的那次物化上，不需要跨系统关联。
- **声明式物化（AutomationCondition）**：由"数据变了/上游更新了"驱动，而不是只靠 cron。我们的调度若只有定时，会漏掉"上游刚同步完就该跑"的场景。

#### 3.4.2 Apache Airflow — [apache/airflow](https://github.com/apache/airflow)

**定位**：任务编排的事实标准，用 DAG 表达依赖，用 operator 表达动作。

**核心能力**：DAG / task / operator；`data_interval_start` / `data_interval_end` 的时间窗口语义；catchup 与 backfill CLI；XCom 传值；pool 与 priority 做资源约束；多种 executor（Local / Celery / Kubernetes）；TaskFlow API；Dataset（2.4 引入）到 Asset（3.x，资产感知调度）；provider 生态；SLA 与告警回调。

**落点**：运行中心。

**可借鉴设计**：

- **data interval 语义**：每次运行绑定一个时间窗口，而不是"现在"。窗口是幂等重跑的基础，也是"补数"能说清补哪一段的前提。
- **pool 做并发上限**：不是全局并发，而是按资源池限流（例如"数据库连接池 5 个"）。我们的运行限制应当按资源维度而非单一全局值。
- **Asset 演进方向**：Airflow 从 Dataset 走向 Asset，说明连"任务中心"的标杆也在向"资产中心"靠拢——这反向验证了 Dagster 的抽象更贴近数据平台本质。

#### 3.4.3 Temporal — [temporalio/temporal](https://github.com/temporalio/temporal)

**定位**：持久化执行（durable execution），把长时间运行的业务流程写成可靠代码。

**核心能力**：Workflow（确定性、可重放）与 Activity（副作用）分离；Event History 完整记录并支持重放恢复；持久定时器；signal / query 与外部交互；child workflow；可配置重试策略；continue-as-new 控制历史长度；task queue 与 worker 版本化；visibility 存储。

**落点**：运行中心。

**可借鉴设计**：

- **"崩溃后从历史重放"而不是"从检查点续跑"**。我们已有检查点与失败恢复，但检查点只能恢复到"某个位置"；事件历史重放能恢复到"某个决策点"，语义更强。
- **确定性工作流 + 非确定性活动**的强制分离，天然避免"重试导致重复副作用"。对应我们"幂等关联"的要求。
- **continue-as-new**：长流程不无限增长历史。我们的 `run_events` 会无界增长，这个思路可借用（分段归档 + 摘要接续）。

**注意**：引入 Temporal 是重决策（独立集群 + 独立存储），**建议只借语义、不引组件**。

#### 3.4.4 Apache DolphinScheduler — [apache/dolphinscheduler](https://github.com/apache/dolphinscheduler)

**定位**：可视化 DAG 工作流调度，国内企业环境部署量大的选择。

**核心能力**：项目 / 流程定义 / 流程实例 / 任务实例四层模型；可视化 DAG 编辑；定时、依赖、**补数（backfill）**；多租户与 worker 分组；任务类型插件；告警插件。

**落点**：运行中心。

**可借鉴设计**：**四层实例模型**（定义 → 实例 → 任务实例）与"补数"作为显式功能入口。补数在国内企业是高频诉求，产品化程度直接决定运维体验；如果我们的运行中心只有"重跑"，会被立刻拿来对比。

### 3.5 查询与计算引擎

| 项目 | ★ | 一句话定位 | 落点工作区 |
| --- | --- | --- | --- |
| trinodb/trino | 13,435 | 分布式 SQL 联邦查询，连接器生态最广 | 数据运算、数据服务 |
| duckdb/duckdb | 42,768 | 进程内列式分析引擎，零运维 | 数据运算（主） |
| apache/datafusion | 9,565 | Rust 可嵌入查询内核 | 数据运算（内核候选） |
| ClickHouse/ClickHouse | 50,727 | 列式 OLAP 数据库，写入与聚合极快 | 数据资产、数据运算 |

#### 3.5.1 Trino — [trinodb/trino](https://github.com/trinodb/trino)

**定位**：不搬数据的联邦查询——一套 SQL 打多个异构源。

**核心能力**：Connector SPI（Metadata / SplitManager / PageSource）；谓词与列裁剪下推；resource group 与 query queue 做负载管理；fault-tolerant execution（可重试查询）；文件式访问控制与 **column mask（列掩码）/ row filter（行过滤）**；`EXPLAIN` 与 `system.runtime.queries`；Iceberg / Delta 连接器；物化视图。

**落点**：数据运算、数据服务。

**可借鉴设计**：

- **列掩码与行过滤是策略原语，不是应用层逻辑**。把"这个角色看到的手机号中间四位打码"下沉为引擎级策略，比在每个查询接口里判权限可靠得多。我们已有字段隐藏，可升级为"掩码表达式"。
- **resource group 按用户/来源限流**：对应我们"运行限制"应按调用方维度配置。
- **连接器只暴露元数据与分片，不暴露存储细节**：与 Airbyte 四方法契约同构，说明"连接器抽象"在查询侧和集成侧可以统一。

**不建议**：当前阶段不引入 Trino 集群（部署与运维成本远超收益）。

#### 3.5.2 DuckDB — [duckdb/duckdb](https://github.com/duckdb/duckdb)

**定位**：进程内 OLAP 数据库，没有服务端、没有集群。

**核心能力**：直接查询 Parquet / CSV / JSON（含 schema 自动推断）；扩展机制（httpfs、iceberg、delta、postgres_scanner）；`ATTACH` 挂载多个库；MVCC 事务；`Appender` 批量写入；`COPY TO` 导出；向量化执行。

**落点**：数据运算（主）。

**可借鉴设计**：

- **嵌入式引擎是当前阶段的正解**：我们的"数据运算"只需在 NestJS 旁挂一个 worker 进程即可获得完整 SQL 能力，不需要独立集群。对派生结果数据集尤其合适。
- **直接查对象存储上的 Parquet**，省掉"先入库再查"的一步。我们对象存储已定为 MinIO，路径天然契合。
- **单写多读**：DuckDB 的并发模型要求写串行，这反而与我们"派生数据只能整批重建"的原则一致。

#### 3.5.3 Apache DataFusion — [apache/datafusion](https://github.com/apache/datafusion)

**定位**：可嵌入的 Rust 查询内核，Arrow 原生。

**核心能力**：`SessionContext` / `DataFrame` API；LogicalPlan / PhysicalPlan 两阶段；**`TableProvider` 扩展点**（自定义源只需实现 scan → ExecutionPlan）；优化器（投影下推、谓词下推）；UDF / UDAF / UDWF；`ListingTable` + ObjectStore 抽象；被 InfluxDB 3 等项目作为内核使用。

**落点**：数据运算（内核候选）。

**可借鉴设计**：**`TableProvider` 就是"数据资产"的完美抽象**——一个资产 = 一个 TableProvider，schema、统计信息、扫描计划都由它提供，上层 SQL 与优化器完全不感知来源是文件、HTTP 还是 PostgreSQL。若我们将来把运算下沉到独立服务，这是最干净的接口形状。

#### 3.5.4 ClickHouse — [ClickHouse/ClickHouse](https://github.com/ClickHouse/ClickHouse)

**定位**：列式 OLAP 数据库，擅长高吞吐写入与聚合查询。

**核心能力**：MergeTree 家族（`ORDER BY` 排序键、`PARTITION BY` 分区）；**`ReplacingMergeTree(ver)` 按版本去重**；`TTL` 做生命周期；projection 与物化视图；`system.query_log`；quota / profile / settings 三级资源控制；轻量 `DELETE`；`FINAL` 去重读；Replicated 表与 Keeper。

**落点**：数据资产（列式存储）、数据运算。

**可借鉴设计**：

- **`ReplacingMergeTree(ver)` 是"按主键保留最新版本"的现成答案**：写入不更新，靠排序键 + 版本列在合并时收敛。我们的派生结果与快照如果走列式存储，这个模式可以直接用。
- **`PARTITION BY` + `TTL` 一条语句解决"分区 + 保留"**：比应用层定时删除可靠得多。我们 P1 计划里的"按月分区 + 保留策略"可以参考这个表达方式。
- **settings profile 做用户级资源约束**：与我们"运行限制"需求同构。

**不建议**：当前数据量下引入 ClickHouse 属于过早优化（与既有文档"不引入独立大数据平台"的判断一致）。

### 3.6 本体与语义层

| 项目 | ★ | 一句话定位 | 落点工作区 |
| --- | --- | --- | --- |
| terminusdb/terminusdb | 3,469 | 带 git 语义的不可变图/文档库 | 数据资产 |
| neo4j/neo4j | 17,387 | 属性图数据库，我们已定为图权威 | 数据资产（本体权威） |
| cube-js/cube | 21,153 | 语义层 + 预聚合，指标服务的成熟形态 | 数据服务（主） |
| dbt semantic layer | — | 见 3.3.4 | 数据服务 |
| stardog / Ontotext GraphDB | 闭源 | OWL 推理型三元组库 | 数据资产（选型参照） |
| Palantir Foundry | 闭源 | 存储 / 本体 / 动作 三层分工的工业参照 | 全局架构参照 |

#### 3.6.1 TerminusDB — [terminusdb/terminusdb](https://github.com/terminusdb/terminusdb)

**定位**：把"版本控制"做进数据库本体的不可变图库。

**核心能力**：JSON-LD schema 定义类与属性；WOQL 查询语言；GraphQL 接口；**分支 / 合并 / 差异**（git for data）；带作者与说明的 commit；时间旅行；不可变存储（Rust store）。

**落点**：数据资产。

**可借鉴设计**：

- **分支与合并**：本体模型的"草案分支 → 审核 → 合并到主干"是天然的建模工作流，比"直接改 + 版本号"更贴合多人协作。我们有草稿态，但没有"分支"这一级。
- **diff 是可查询操作**：不是事后比对两个 JSON，而是存储层能力。我们的"结构与映射修订"若要支持"这次改动到底动了什么"，需要结构化的 diff。
- **commit 带作者与意图**：审计信息与数据变更同体，不靠旁路日志。

#### 3.6.2 Neo4j — [neo4j/neo4j](https://github.com/neo4j/neo4j)

**定位**：属性图数据库，Cypher 查询，我们已通过 ADR 0017 定为本体权威存储。

**核心能力**：属性图 + Cypher；ACID 事务；索引（范围 / 全文 / 向量）；APOC 过程库；RBAC（Enterprise）；Community 版不含细粒度 RBAC，且**在线备份仅 Enterprise 提供**。

**落点**：数据资产（本体权威）。

**可借鉴设计**：**约束即校验**——唯一性约束与存在性约束由数据库强制，与应用层校验形成双保险。这与我们"隔离由数据库保证"的原则一致，应扩展到图侧：把"对象键唯一""关系端点类型合法"做成约束而非代码检查。

**注意**（与既有 P0 文档一致）：Community 无在线备份，这是生产选型必须先定的分叉点。

#### 3.6.3 Cube — [cube-js/cube](https://github.com/cube-js/cube)

**定位**：语义层的事实标准实现——把指标定义与 SQL 生成、缓存、预聚合打包在一起。

**核心能力**：data model（`cubes` / `views`）；**measures / dimensions / segments / joins 四要素**；多方言 SQL 编译；**pre-aggregations**（外部汇总，含 `refreshKey`、`partitionGranularity`、定时刷新）；查询缓存；REST / GraphQL / **SQL（Postgres 线协议）** 三种 API；`queryRewrite` 做行级安全；访问策略。

**落点**：数据服务（主）。

**可借鉴设计**：

- **四要素是最小完备集**：度量（算什么）、维度（按什么切）、分段（预置过滤）、连接（怎么关联）。少任何一个都无法表达常见指标。
- **语义层对外提供 SQL 接口**（Postgres wire），意味着 BI 工具无需改造即可接入。我们的数据服务若要被外部消费，这是最低摩擦的形态。
- **预聚合是一等公民**：指标不仅有定义，还有"物化到哪一层、按什么粒度刷新"的元数据。否则大表指标查询会拖垮主库。
- **`queryRewrite` 把行级权限注入查询**：权限判定不依赖调用方，而是编译期改写。这与我们"RLS 强制"的思路同源，可推广到语义层。

#### 3.6.4 Stardog 与 Ontotext GraphDB（**闭源**）

**定位**：支持 OWL 推理的 RDF 三元组库，面向知识图谱与强语义场景。

**核心能力**（据公开文档）：RDF/OWL 本体存储；**推理**（RDFS / OWL 子集，可推导隐含事实）；SPARQL 1.1；虚拟图 / 关系映射（把关系库映射为 RDF）；全文与向量混合检索；GraphDB 的 Lucene/Solr 连接器与 Workbench；Stardog 的虚拟图与语音查询。

**落点**：数据资产（选型参照）。

**可借鉴设计**：**推理换来的是"不落库的隐含事实"**——传递闭包、类型继承、等价类不需要物化。我们的本体若只存显式边，多层继承与等价判断就要靠应用递归；这是"属性图 vs 三元组"最实质的差异，值得在 ADR 里明确取舍。

**必须标注**：

- Stardog 为商业闭源产品，GitHub 上仅有客户端 SDK（[stardog-union/stardog.js](https://github.com/stardog-union/stardog.js) 83★、[stardog-union/pystardog](https://github.com/stardog-union/pystardog) 42★），**仓库不代表产品能力**。
- Ontotext GraphDB 为商业产品（有免费版），GitHub 上仅容器封装（[Ontotext-AD/graphdb-docker](https://github.com/Ontotext-AD/graphdb-docker) 96★，API 未返回 SPDX 许可）。
- 两者均**不可通过 star 数评估**，本报告不给出其 star 排名。

#### 3.6.5 Palantir Foundry —— 分层架构参照（**闭源**，无开源仓库）

官方文档站：[https://www.palantir.com/docs/foundry/](https://www.palantir.com/docs/foundry/)（本轮未逐页验证深链，仅确认站点可达）。

公开文档描述的三层分工：

| 层 | 职责 | 对我们的对应 |
| --- | --- | --- |
| Object Storage V2 | 对象级存储：事务化写入、schema 演进、支撑高并发对象读取 | 数据资产的事实层（我们目前是 PostgreSQL jsonb + 规划中的列式存储） |
| Ontology | 对象类型 / 链接类型 / 动作类型 / 函数：业务语义与统一识别 | 本体中心（我们已有，且是产品核心） |
| Actions | 带校验与副作用的写回：校验规则、写后副作用、外部回写 | ADR 0009 统一业务动作协调 + 数据服务 |

**可借鉴的三条**：

1. **存储层与语义层解耦**：对象存储只管"对象及其属性的事实"，本体只管"类型与关系"，动作只管"如何合法地改"。三者独立演进，任一层换实现不动另两层。我们 ADR 0008（本体与数据主责边界）已是这个方向，值得在数据中心内部继续贯彻。
2. **动作是"带校验的写"**，不是"直接改表"：校验、写入、副作用、回执是一个原子流程。这与我们"授权请求 → 实施 → 读回 → 应用判断"的链路一致，可进一步把**校验规则**显式化为动作定义的一部分。
3. **本体不是文档，是可查询的运行时**：对象类型一旦发布，就应能直接支撑列表、详情、搜索、权限，而不是仅作为建模产物。我们的"发布版本"概念需要承载这个承诺。

**必须标注**：Foundry 为闭源商业产品，上述分层来自公开文档与产品描述，**无源码可核**，仅作架构参照，不作为选型依据。

### 3.7 检索

| 项目 | ★ | 一句话定位 | 落点工作区 |
| --- | --- | --- | --- |
| pgvector/pgvector | 23,571 | PostgreSQL 的向量扩展，与 RLS 同库 | 数据服务（主） |
| weaviate/weaviate | 16,933 | 带混合检索与多租户的向量库 | 数据服务（备选） |
| qdrant/qdrant | 35,404 | 过滤能力最强的向量库 | 数据服务（备选） |

#### 3.7.1 pgvector — [pgvector/pgvector](https://github.com/pgvector/pgvector)

**定位**：把向量检索做进 PostgreSQL，与业务数据和 RLS 同库。

**核心能力**：`vector(n)` / `halfvec` / `bit` / `sparsevec` 类型；HNSW 与 IVFFlat 索引；距离算子 `<->`（L2）、`<=>`（余弦）、`<#>`（内积）、`<+>`（L1）；`hnsw.ef_search` / `ivfflat.probes` 调召回；**iterative scan**（`hnsw.iterative_scan`）缓解"先过滤后检索导致召回不足"；`vector_dims` 等函数。

**落点**：数据服务（主）。

**可借鉴设计**：

- **同库意味着 RLS 自动生效**：向量查询与业务查询在同一个事务、同一套策略下，不会出现"索引把无权内容编码后提供给受限用户"的漏洞——这正是我们数据层方案第 5 节的要求，也是"暂不引入第二套向量库"的最强理由。
- **过滤与召回的冲突要显式处理**：带 `WHERE` 的向量查询会先过滤再取 top-k，高选择性过滤下可能召回为空。iterative scan 是官方解法，**必须在接入时就开启并写进验收**。
- **维度是列类型的一部分**（我们文档已识别），补充一条：**索引类型与距离度量也要一起锁定**，因为它们同样不可平滑变更。

#### 3.7.2 Weaviate — [weaviate/weaviate](https://github.com/weaviate/weaviate)

**定位**：开箱即用的向量数据库，模块化向量化 + 混合检索。

**核心能力**：对象/类与交叉引用；内置向量化模块；**hybrid search**（BM25 关键词 + 向量，`alpha` 调权）；**多租户**（tenant 级分片）；备份（S3/GCS/文件系统）；复制；`nearVector` / `nearText` / `nearObject`；PQ/BQ 压缩。

**落点**：数据服务（备选）。

**可借鉴设计**：**混合检索是一等能力**。纯向量召回在企业场景常输给"关键词精确匹配 + 向量补召回"，`alpha` 调权比自建融合逻辑简单。我们的知识检索若只用向量，命中率会明显吃亏。

#### 3.7.3 Qdrant — [qdrant/qdrant](https://github.com/qdrant/qdrant)

**定位**：Rust 实现的向量库，payload 过滤与工程化能力突出。

**核心能力**：collection；**payload 索引 + 过滤下推**；量化（scalar / product / binary）；HNSW 参数（`m`、`ef_construct`）；快照；分布式分片与复制；named vectors；稀疏向量（混合检索）；`group_by`。

**落点**：数据服务（备选）。

**可借鉴设计**：**payload 索引把过滤做进检索路径**（而不是检索后丢弃），这是"向量 + 结构化条件"场景的性能关键。若将来 pgvector 在带复杂过滤的高并发场景实测不达标，Qdrant 是首选迁移目标——但按既有判断，**现在不引入**。

### 3.8 补充项目（存储版本 / 特征 / 发现 / 计算网关）

#### 3.8.1 Apache Iceberg — [apache/iceberg](https://github.com/apache/iceberg)

**定位**：开放表格式，给对象存储上的文件加上"表"的全部语义。

**核心能力**：元数据文件 + manifest list + manifest + 数据文件的分层；**snapshot**（时间旅行、按 snapshot_id 读取）；**schema evolution**（按 field-id 增删改名重排）；**partition evolution**（隐式分区，改分区策略不重写历史）；行级删除（position / equality delete）；sort order；分支与标签；REST catalog 规范；列级统计用于裁剪。

**落点**：数据资产。

**可借鉴设计**：

- **"提交即快照"**：每次写入产生不可变快照，读者按快照读，写者互不阻塞。我们的"批次/数据版本"应照此建模——**版本是快照引用，不是行上的标志位**。
- **schema evolution 靠 field-id 而非列名**：改名不丢数据、加列不重写文件。这解决我们"结构变更"最痛的部分。
- **partition evolution 允许历史与新数据用不同分区策略**：不必为了换分区方式重写全部历史。

#### 3.8.2 Feast — [feast-dev/feast](https://github.com/feast-dev/feast)

**定位**：特征存储，解决"训练与推理取数一致"的问题。

**核心能力**：Entity / FeatureView / FeatureService；离线存储（文件、BigQuery 等）与在线存储（Redis 等）双写；**point-in-time correct join**（按事件时间取当时的值，避免标签泄漏）；`materialize` 把离线数据推到在线；feature server（REST）；registry；`feast apply`。

**落点**：数据服务。

**可借鉴设计**：**point-in-time 正确性**。任何"按时间取当时状态"的查询（如"下单时的价格"）都必须按事件时间而非当前值 join。我们的"按需数据集 + 快照"若不做这件事，历史报表会随源数据变化而漂移。这条对数据服务的正确性价值极高，且实现成本不高（多一个时间谓词）。

#### 3.8.3 ODD Platform — [opendatadiscovery/odd-platform](https://github.com/opendatadiscovery/odd-platform)

**定位**：轻量级数据发现与可观测平台，模型简洁。

**核心能力**：统一 `DataEntity` 及其子类型（数据源 / 数据集 / 转换器 / 消费者 / 质量测试 / 实体组）；`MetadataIngestion` + 适配器采集；由转换器的输入输出推导血缘；告警（Alert / AlertManager）；质量测试与其运行记录；GenAI 助手。

**落点**：数据治理、数据资产。

**可借鉴设计**：**"转换器"作为一等实体**——它既是血缘的中间节点，又是运行的载体。我们的"计算定义"其实就是转换器，把这个对象同时用于血缘与运行，可以少建一套模型。

#### 3.8.4 Apache Linkis — [apache/linkis](https://github.com/apache/linkis)

**定位**：计算中间件，把"提交 SQL/脚本"与"底层引擎"解耦。

**核心能力**：统一入口（Entrance）；EngineConnManager / EngineConn 管理引擎生命周期；上下文与会话隔离；多引擎支持（Spark / Hive / Flink / Python）；资源管理与队列；UDF 与变量；结果集管理。

**落点**：数据运算。

**可借鉴设计**：**计算网关的职责边界**——接收请求、路由到引擎、管理会话与资源、回传结果集，但**不解释 SQL 语义**。我们若把"数据运算"做成独立服务，这个边界划分可直接沿用。

## 4 star 全量排名（35 个仓库，2026-11-03 19:54 UTC+8）

| # | 项目 | ★ | 最近推送 | 许可 | 状态 |
| --- | --- | --- | --- | --- | --- |
| 1 | [ClickHouse/ClickHouse](https://github.com/ClickHouse/ClickHouse) | 50,727 | 2026-11-03 | Apache-2.0 | — |
| 2 | [apache/airflow](https://github.com/apache/airflow) | 47,352 | 2026-11-03 | Apache-2.0 | — |
| 3 | [duckdb/duckdb](https://github.com/duckdb/duckdb) | 42,768 | 2026-11-03 | MIT | — |
| 4 | [qdrant/qdrant](https://github.com/qdrant/qdrant) | 35,404 | 2026-11-03 | Apache-2.0 | — |
| 5 | [temporalio/temporal](https://github.com/temporalio/temporal) | 24,157 | 2026-11-03 | MIT | — |
| 6 | [pgvector/pgvector](https://github.com/pgvector/pgvector) | 23,571 | 2026-11-03 | NOASSERTION | — |
| 7 | [airbytehq/airbyte](https://github.com/airbytehq/airbyte) | 22,308 | 2026-11-03 | NOASSERTION | — |
| 8 | [cube-js/cube](https://github.com/cube-js/cube) | 21,153 | 2026-11-03 | NOASSERTION | — |
| 9 | [neo4j/neo4j](https://github.com/neo4j/neo4j) | 17,387 | 2026-10-23 | GPL-3.0 | — |
| 10 | [weaviate/weaviate](https://github.com/weaviate/weaviate) | 16,933 | 2026-11-03 | NOASSERTION | — |
| 11 | [dagster-io/dagster](https://github.com/dagster-io/dagster) | 16,363 | 2026-11-03 | Apache-2.0 | — |
| 12 | [open-metadata/OpenMetadata](https://github.com/open-metadata/OpenMetadata) | 15,667 | 2026-11-03 | Apache-2.0 | — |
| 13 | [apache/dolphinscheduler](https://github.com/apache/dolphinscheduler) | 14,550 | 2026-11-03 | Apache-2.0 | — |
| 14 | [dbt-labs/dbt](https://github.com/dbt-labs/dbt) | 14,112 | 2026-11-03 | Apache-2.0 | — |
| 15 | [trinodb/trino](https://github.com/trinodb/trino) | 13,435 | 2026-11-03 | Apache-2.0 | — |
| 16 | [debezium/debezium](https://github.com/debezium/debezium) | 13,311 | 2026-11-03 | Apache-2.0 | — |
| 17 | [datahub-project/datahub](https://github.com/datahub-project/datahub) | 12,942 | 2026-11-03 | Apache-2.0 | — |
| 18 | [fivetran/great_expectations](https://github.com/fivetran/great_expectations) | 11,914 | 2026-11-03 | Apache-2.0 | — |
| 19 | [apache/seatunnel](https://github.com/apache/seatunnel) | 9,784 | 2026-11-03 | Apache-2.0 | — |
| 20 | [apache/datafusion](https://github.com/apache/datafusion) | 9,565 | 2026-11-03 | Apache-2.0 | — |
| 21 | [apache/iceberg](https://github.com/apache/iceberg) | 9,401 | 2026-11-03 | Apache-2.0 | — |
| 22 | [feast-dev/feast](https://github.com/feast-dev/feast) | 7,353 | 2026-11-01 | Apache-2.0 | — |
| 23 | [amundsen-io/amundsen](https://github.com/amundsen-io/amundsen) | 4,784 | 2026-09-11 | Apache-2.0 | **已归档** |
| 24 | [terminusdb/terminusdb](https://github.com/terminusdb/terminusdb) | 3,469 | 2026-11-03 | Apache-2.0 | — |
| 25 | [apache/linkis](https://github.com/apache/linkis) | 3,416 | 2026-11-03 | Apache-2.0 | — |
| 26 | [OpenLineage/OpenLineage](https://github.com/OpenLineage/OpenLineage) | 2,739 | 2026-11-03 | Apache-2.0 | — |
| 27 | [meltano/meltano](https://github.com/meltano/meltano) | 2,675 | 2026-11-03 | MIT | — |
| 28 | [sodadata/soda-core](https://github.com/sodadata/soda-core) | 2,463 | 2026-11-03 | NOASSERTION | — |
| 29 | [MarquezProject/marquez](https://github.com/MarquezProject/marquez) | 2,301 | 2026-10-30 | Apache-2.0 | — |
| 30 | [apache/atlas](https://github.com/apache/atlas) | 2,163 | 2026-10-30 | Apache-2.0 | — |
| 31 | [opendatadiscovery/odd-platform](https://github.com/opendatadiscovery/odd-platform) | 1,441 | 2026-10-19 | Apache-2.0 | — |
| 32 | [singer-io/singer-python](https://github.com/singer-io/singer-python) | 586 | 2026-11-02 | Apache-2.0 | — |
| 33 | [dbt-labs/dbt-semantic-interfaces](https://github.com/dbt-labs/dbt-semantic-interfaces) | 107 | 2026-04-13 | Apache-2.0 | — |
| 34 | [Ontotext-AD/graphdb-docker](https://github.com/Ontotext-AD/graphdb-docker) | 96 | 2026-10-29 | NOASSERTION | 闭源产品的容器封装 |
| 35 | [stardog-union/stardog.js](https://github.com/stardog-union/stardog.js) | 83 | 2026-08-19 | NOASSERTION | 闭源产品的 SDK |

**读表提示**：

- 第 34、35 行不是产品本体，**不可据此评估 Stardog / GraphDB**。
- 第 23 行已归档，**任何新依赖都不要选 Amundsen**。
- 第 33 行活跃度低（最后推送 2026-04-13），作为规范参考而非依赖。
- `NOASSERTION` 表示 GitHub 未识别出单一许可，**商用前需人工核对 LICENSE**。

## 5 行业成熟数据中心必备、我们尚未覆盖或只覆盖一部分的 5 项能力

判断依据：对照 [数据中心平台能力](../discussions/2026-10-20-data-center-platform-capabilities.md)、[数据层建设方案](../superpowers/specs/2026-10-29-data-layer-architecture.md)、[生产交付 P0](../superpowers/plans/2026-11-03-data-center-production-p0.md) 三份现有文档。仓库 `CLAUDE.md` 提到的 `2026-11-03-data-center-completion-plan.md` 与 `2026-11-03-data-center-gap-analysis.md`，本轮检索时**在磁盘上不存在**，故未纳入对照。

### G1 元数据变更事件模型 + 列级血缘

**我们的现状**：治理能力表写的是"质量执行、完整血缘和细粒度治理待实现"；数据层方案里没有元数据事件表；血缘只有"部分消费者引用"。也就是说，**"谁在什么时候把哪个字段从 string 改成 int、影响了哪些下游"目前无法回答**。

**为什么必备**：资产、映射、运行三类对象的任何变更都要能被重放、审计、增量索引。没有事件表，审计只能存"操作日志"文本，索引只能全量重建，影响分析只能人工翻配置。

**参考实现**：

- DataHub 的 MCE/MAE 分离与切面版本：[datahub-project/datahub](https://github.com/datahub-project/datahub)（12,942★）
- OpenLineage 的 `RunEvent` 与 `columnLineage` facet：[OpenLineage/OpenLineage](https://github.com/OpenLineage/OpenLineage)（2,739★），规范文档：[openlineage.io/docs/spec/object-model](https://openlineage.io/docs/spec/object-model/)（本轮已验证可达）
- OpenMetadata 的 `change_event` 与索引消费者：[open-metadata/OpenMetadata](https://github.com/open-metadata/OpenMetadata)（15,667★）

**可执行落法**：

```text
metadata_change_proposal(id, workspace_id, entity_kind, entity_id, aspect,
                         payload jsonb, aspect_version int, producer, created_at)
metadata_change_log(id, proposal_id, entity_kind, entity_id, aspect,
                    previous_version int, new_version int, change_type,
                    payload jsonb, applied_at)          -- append-only
column_lineage(upstream_asset_id, upstream_column, downstream_asset_id,
               downstream_column, run_id, source='declared|observed', created_at)
```

约束：`(entity_kind, entity_id, aspect)` 上加唯一版本序列；写入走"提案 → 校验 → 落日志 → 异步投影索引"，其中"日志 → 索引"直接复用既有的发件箱/意图 + 幂等 + 可核对回执模式，不必新造一套跨存储事务；索引可从 `metadata_change_log` 全量重建。

### G2 数据契约与结构演进兼容性门禁

**我们的现状**：有"结构与映射修订"，有"失败批次不替换上一可用版本"，但**没有任何机制判断一次结构变更是否破坏兼容**。源端把一个字段从 `string` 改成 `number`，我们目前只能等同步失败。

**为什么必备**：源端结构漂移是生产环境最高频的故障源，且往往在夜间批量同步时才暴露。契约把"字段类型"从文档描述变成**发布前的可执行校验**。

**参考实现**：

- dbt 的 `contract: {enforced: true}` + 列 `data_type` / constraints：[dbt-labs/dbt](https://github.com/dbt-labs/dbt)（14,112★）
- dbt model versions 支持多版本并存：[dbt-labs/dbt](https://github.com/dbt-labs/dbt)
- Great Expectations 的列集合断言：[fivetran/great_expectations](https://github.com/fivetran/great_expectations)（11,914★）
- OpenMetadata 的数据契约：[open-metadata/OpenMetadata](https://github.com/open-metadata/OpenMetadata)

**可执行落法**：

```text
dataset_contract(id, asset_id, version int, compat_policy, columns jsonb, created_at)
-- columns = [{name, data_type, nullable, unique, primary_key, ordinal}]
```

发布/同步前对新旧契约做 diff，分类为 `BREAKING`（删列、改类型、改主键、非空变可空以外）与 `COMPATIBLE`（加可空列、加宽类型）。`BREAKING` 必须显式批准并生成新 major 版本，且保留旧版本可读。

### G3 指标语义层与口径版本化

**我们的现状**：本体管业务含义，数据服务管授权读取，中间**没有"指标定义"这一层**——"口径引用"只在计算定义里作为一个字段出现，没有独立对象、没有版本、没有一致性校验。结果是同一个"活跃客户数"在不同页面各写一段 SQL。

**为什么必备**：指标是最常被复用、也最容易漂移的资产。没有指标对象，就不可能有口径审计，也不可能给 BI / AI 提供一致的取数入口。

**参考实现**：

- Cube 的 measures / dimensions / segments / joins 四要素 + 预聚合：[cube-js/cube](https://github.com/cube-js/cube)（21,153★）
- dbt Semantic Layer 的 semantic model / metric 类型：[dbt-labs/dbt-semantic-interfaces](https://github.com/dbt-labs/dbt-semantic-interfaces)（107★）
- 指标编译与行级权限改写：Cube 的 `queryRewrite`（同上）

**可执行落法**：

```text
metric_definition(id, workspace_id, key, version int, owner,
                  measure_expression, aggregation, dimensions jsonb,
                  filters jsonb, grain, source_asset_ids uuid[], status)
metric_version_diff(metric_id, from_version, to_version, diff jsonb, approved_by)
```

调用方请求"指标 key + 维度 + 时间范围 + 过滤"，服务端编译成 SQL 并注入工作区谓词与字段掩码；口径变更必须新版本 + 对同一快照跑一致性对比（新旧结果差异留证）。

### G4 资产级编排：依赖图 / 分区 / 回填

**我们的现状**：已交付 HTTP 手动同步、检查点、失败恢复与取消；"通用作业、调度、质量和告警待实现"。**没有 DAG、没有分区键、没有回填**。这意味"补昨天的数据"只能整体重跑，"重复提交不重复累计"缺少结构性保证。

**为什么必备**：数据平台日常运维的第一诉求是"按分区重跑"，不是"重跑整条链路"。分区键缺失时，幂等只能靠应用层去重，最终一定出重复。

**参考实现**：

- Dagster 的 PartitionDefinition + asset backfill + asset checks：[dagster-io/dagster](https://github.com/dagster-io/dagster)（16,363★）
- Airflow 的 `data_interval_start/end` 与 backfill：[apache/airflow](https://github.com/apache/airflow)（47,352★）
- DolphinScheduler 的补数：[apache/dolphinscheduler](https://github.com/apache/dolphinscheduler)（14,550★）
- 长流程重放语义参考 Temporal：[temporalio/temporal](https://github.com/temporalio/temporal)（24,157★）

**可执行落法**：

```text
asset_dependency(upstream_asset_id, downstream_asset_id, partition_mapping, created_at)
run_partition(run_id, asset_id, partition_key)          -- 唯一键 (asset_id, partition_key, run_id)
backfill(id, asset_id, partition_range, concurrency, status)
```

`partition_key` 建议用 `YYYY-MM-DD` 或 `static:<value>`；回填 = 对区间内每个 key 建 run，逐分区独立状态、可单分区重试与取消；运行中固定启动时的资产版本与配置修订。

### G5 资产级 SLO：新鲜度 / 量级 / 质量水位与告警

**我们的现状**：P0 的可观测性清单是"同步滞后、内核分歧、存储故障、限流、检索失败"——**全是基础设施指标**，没有一条回答"这张表今天更新了吗、数据量正常吗"。这正是数据平台最常见的宕机形态：服务 200，数据三天没动。

**为什么必备**：数据产品的可用性口径不是接口成功率，而是"数据是否新鲜、完整、符合预期"。没有资产级 SLO，告警只能在业务方发现问题之后触发。

**参考实现**：

- dbt sources 的 `freshness`（`warn_after` / `error_after` + `loaded_at_field`）：[dbt-labs/dbt](https://github.com/dbt-labs/dbt)
- SodaCL 的 `freshness` 与量级检查：[sodadata/soda-core](https://github.com/sodadata/soda-core)（2,463★）
- DataHub 的 assertions：[datahub-project/datahub](https://github.com/datahub-project/datahub)
- ODD Platform 的 `DataQualityTest` + 运行记录：[opendatadiscovery/odd-platform](https://github.com/opendatadiscovery/odd-platform)（1,441★）

**可执行落法**：

```text
asset_slo(id, asset_id, kind, threshold jsonb, window, severity, owner)
-- kind = freshness | volume | schema | quality
slo_evaluation(id, asset_id, evaluated_at, status, observed_value, evidence)
```

新鲜度：`now() - max(source_updated_at)` 对比阈值；量级：与上周同分区比较，偏离超阈值告警；schema：复用 G2 契约判定；质量：复用 G1 的质量结果。**评估必须产生 `slo_evaluation` 记录，"没评估"与"通过"严格区分**——这与既有"失败不冒充零问题"的原则一致。

## 6 对 MetaOntoOS 数据中心的 10 条具体建议

1. **新增元数据事件双表（提案表 + 变更日志表，带切面版本），把资产/映射/契约的写入改成"先提案、后落日志、异步投影索引"**，投影走既有发件箱/意图模式，参考 [DataHub](https://github.com/datahub-project/datahub) 的 MCE/MAE 分离与切面 `_version` 乐观并发。
2. **把 OpenLineage `RunEvent` 的最小子集（runId / job / inputs / outputs / facets）定为运行中心对外事件契约，并把列级血缘做成一个 facet**，参考 [OpenLineage](https://github.com/OpenLineage/OpenLineage) 与 [Marquez](https://github.com/MarquezProject/marquez) 的"事件流进、版本模型出"。
3. **给每个数据集加一份可执行契约（字段类型/非空/唯一/主键）并在发布与同步前做 BREAKING / COMPATIBLE 判定，BREAKING 需显式批准并升 major 版本**，参考 [dbt contract](https://github.com/dbt-labs/dbt) 与 [OpenMetadata 数据契约](https://github.com/open-metadata/OpenMetadata)。
4. **把质量规则落成可版本化的声明式断言（`expectation_type` + `kwargs`），结果至少存 `observed_value`、不合格行定位与所用 suite 版本**，参考 [Great Expectations](https://github.com/fivetran/great_expectations) 的结果四元组与 [SodaCL](https://github.com/sodadata/soda-core) 的 YAML 形态。
5. **把"计算定义"建模为资产图上的节点（输入资产版本 + 分区键 + 依赖），回填作为一等操作支持区间与单分区重跑**，参考 [Dagster](https://github.com/dagster-io/dagster) 的 partition/backfill/asset checks，长流程恢复语义参考 [Temporal](https://github.com/temporalio/temporal)。
6. **建独立指标语义层对象（度量/维度/分段/连接四要素 + 版本 + 预聚合元数据），由服务端编译 SQL 并注入工作区谓词与字段掩码，禁止调用方自带 SQL**，参考 [Cube](https://github.com/cube-js/cube) 的 `queryRewrite` 与 [dbt Semantic Layer](https://github.com/dbt-labs/dbt-semantic-interfaces)。
7. **把连接器抽象收敛为 `spec / check / discover / read` 四方法，数据通道只产出 RECORD 与 STATE 两类消息，state 对平台不透明且可版本化持久化**，参考 [Airbyte 协议](https://github.com/airbytehq/airbyte) 与 [Debezium](https://github.com/debezium/debezium) 的 offset / schema-history 分离。
8. **数据运算先以嵌入式 DuckDB（或 DataFusion）worker 起步，直接读对象存储上的 Parquet，不引入 Trino/ClickHouse 集群**，参考 [DuckDB](https://github.com/duckdb/duckdb) 的进程内模型与 [DataFusion](https://github.com/apache/datafusion) 的 `TableProvider` 抽象。
9. **把批次与派生结果升级为 Iceberg 风格快照（不可变 `snapshot_id` + 按快照读 + 按 field-id 的 schema 演进 + 分区演进），至少先在派生结果数据集落地**，参考 [Apache Iceberg](https://github.com/apache/iceberg)。
10. **检索继续用 pgvector，但必须先开启 `hnsw.iterative_scan` 并从查询构造器强制注入 workspace 谓词，把"过滤后召回不足"和"索引越权"两条写进验收**，参考 [pgvector](https://github.com/pgvector/pgvector)；若实测不达标再评估 [Qdrant](https://github.com/qdrant/qdrant) 的 payload 索引下推。

## 7 局限与未验证

| 项 | 说明 |
| --- | --- |
| star 数时效 | 单次快照（2026-11-03 19:54 UTC+8）。抓取过程中观察到 trino 在两次调用间由 13,434 变为 13,435，说明数字实时漂移 |
| 实现细节未逐行核对 | DataHub 切面版本、OpenMetadata `change_event`、Atlas `addons/kafka-bridge` 等处依据公开文档与项目描述撰写，**未在本轮克隆源码逐行验证**，选型前需复核 |
| 闭源产品 | Palantir Foundry、Stardog、GraphDB 无源码可核，其能力描述来自公开文档；本报告不给出其 star 排名，也不以其 star 推断能力 |
| 未做实测 | 本报告未对任何项目做安装、压测或兼容性验证；所有"可借鉴"均为设计层面判断 |
| 版本与 API 差异 | 各项目 API 随版本变化（如 Airflow 2.4 Dataset → 3.x Asset），落地时需锁定版本后重新核对 |
| 未覆盖 | 商业化托管形态（DataHub Cloud、OpenMetadata Collate、Cube Cloud）、以及 BI 层（Superset、Metabase）不在本次范围 |
| 本地文档引用 | 第 5 节的"现状"依据仓库内三份文档的**文字描述**，未读实现代码；若实现已超前于文档，结论需相应调整 |
