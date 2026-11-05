# 数据中心代码级能力清单（只读盘点）

- 仓库：`MetaPlatform-Ontology`（NestJS + Fastify / React 工作台 / PostgreSQL + Neo4j）；基线 `git rev-parse --short HEAD` = `4b871ffa`，`node --version` = `v26.3.0`，盘点日 2026-11-03。
- 方法：只读 `rg`/读文件/git；未运行迁移、未写库、未启动服务。读不到的内容一律写“未找到”，不做推断。
- 口径：“数据层”= `backend/src/{data,data-mapping,knowledge,ontology-kernel,storage,observability}` + 其路由、迁移、前端 `features/data`、宿主代理，以及 `engines/`、`tools/` 中与数据相关的组件。
- 说明：`CLAUDE.md` 指定的两份文档在本轮盘点期间由并行工作写入，且已把本清单作为输入：`docs/discussions/2026-11-03-data-center-gap-analysis.md:23`、`docs/superpowers/plans/2026-11-03-data-center-completion-plan.md:1`；本清单数字与之对齐，缺口仍以实测代码为准。

## 1 后端模块总览

| 模块 | 目录 | 文件数 | 行数 | 职责一句话 |
| --- | --- | --- | --- | --- |
| 数据资产与集成 | `backend/src/data` | 22 | 1985 | 资产目录/详情/行读取/按需查询/列式快照/HTTP 来源与运行/登记/运行视图/调用证据 |
| 对象映射 | `backend/src/data-mapping` | 7 | 370 | 已保存数据 → 已发布对象类型的字段映射、预检、物化与复检 |
| 知识库 | `backend/src/knowledge` | 3 | 298 | 文档分块、嵌入、字面量与向量检索（表结构远大于可用能力） |
| 语义内核 | `backend/src/ontology-kernel` | 12 | 1248 | Neo4j 权威模型/对象/关系、路径查询、命令与图内投影，及 `/api/data/semantic` 读接口 |
| 对象存储 | `backend/src/storage` | 2 | 149 | S3/Supabase 兼容对象存储配置与读写，内容按 sha256 寻址 |
| 可观测性 | `backend/src/observability` | 2 | 87 | Prometheus 指标与语义/内核调用证据落库 |
| **数据层小计** / `backend/src` 合计 | 数据层 6 个模块；合计含依赖模块 `ontology`/`shared`/`recognition`/`ai`/`application`/`identity`/`personal-ai` 与 3 个入口文件 | **48 / 109** | **4137 / 9135** | 数据层之外的 61 文件 / 4998 行为本体权威、共享 ACL、识别、AI、应用、身份与进程入口 |

## 2 后端文件清单与职责

### 2.1 `backend/src/data`（22 文件 / 1985 行）

| 文件 | 行 | 职责一句话 |
| --- | --- | --- |
| `backend/src/data/repository.ts:1` | 392 | `DataRepository`：目录、详情、行分页、查询、治理报告、运行视图、调用证据主体实现 |
| `backend/src/data/registration.ts:1` | 81 | 已解析文件登记，幂等 requestId + 任务/模型修订校验 |
| `backend/src/data/controller.ts:1` | 51 | 资产类 14 条路由的控制器工厂 |
| `backend/src/data/integration-controller.ts:1` | 39 | `/api/data/integration` 16 条路由的控制器工厂 |
| `backend/src/data/integration-service.ts:1` | 74 | 来源/数据集/运行的应用服务与进程内运行调度 `DataIntegrationRuntime` |
| `backend/src/data/integration-repository.ts:1` | 115 | HTTP 来源与数据集的持久化与 CAS 修订 |
| `backend/src/data/integration-runs.ts:1` | 93 | 同步/查询运行的租约、状态机、取消与恢复 |
| `backend/src/data/integration-store.ts:1` | 74 | 集成侧连接与 `metaontoos.workspace_id/operator_id` 会话变量设置 |
| `backend/src/data/integration-records.ts:1` | 28 | 集成配额（20 页/2000 行/8 MiB/60 s/2 活跃/3 次重试）与规范哈希 |
| `backend/src/data/integration-session.ts:1` | 6 | 平台账号会话证据折叠为运行所需会话证明 |
| `backend/src/data/integration-access.ts:1` | 9 | HTTP 凭据作用域断言 |
| `backend/src/data/http-domain.ts:1` | 168 | HTTP 来源配置校验：URL、JSON Pointer、鉴权、分页 |
| `backend/src/data/http-network.ts:1` | 53 | 目标解析与网络策略校验（DNS/地址白名单、POST 模板指纹） |
| `backend/src/data/http-network-config.ts:1` | 29 | 只读网络策略配置与发布态读取 |
| `backend/src/data/http-transport.ts:1` | 145 | 单页抓取：位置游标、重试、字节上限、密钥不落日志 |
| `backend/src/data/columnar.ts:1` | 126 | Parquet 快照写入/读取、类型推断、过滤排序聚合（上限 10 万行 / 2 MiB） |
| `backend/src/data/domain.ts:1` | 106 | 资产标识编解码（`datasetId.t.<sheet>` / `datasetId.d`）、目录与数据查询校验 |
| `backend/src/data/governance.ts:1` | 48 | 治理报告覆盖/时效数据模型 |
| `backend/src/data/object-state.ts:1` | 163 | 业务对象状态（身份元组 + 平台值）读写证据 |
| `backend/src/data/file-store.ts:1` | 146 | 已解析数据集的内容寻址读取与缓存 |
| `backend/src/data/asset-lock.ts:1` | 8 | 工作区资产行锁 |
| `backend/src/data/legacy-access.ts:1` | 31 | 旧数据访问形态兼容判定与完整权限断言 |

### 2.2 `backend/src/data-mapping`（7 文件 / 370 行）

| 文件 | 行 | 职责一句话 |
| --- | --- | --- |
| `backend/src/data-mapping/service.ts:1` | 132 | `DataMappingService`：上下文、覆盖、预检、物化、复检；`preserveMappingOutcome` 保住不确定结果 |
| `backend/src/data-mapping/controller.ts:1` | 38 | `/api/data/semantic/mapping` 7 条路由 + 请求体/分页校验 |
| `backend/src/data-mapping/validation.ts:1` | 78 | 映射计划校验、对象 ID 派生 `src_<digest>`、文件资产快照 runId 派生 |
| `backend/src/data-mapping/rules.ts:1` | 48 | 模型规则编译与逐行求值 |
| `backend/src/data-mapping/snapshot.ts:1` | 46 | 授权租约事务、来源锁与快照读取 |
| `backend/src/data-mapping/repository.ts:1` | 21 | `mapping_runs` 持久化与对外形态转换 |
| `backend/src/data-mapping/contracts.ts:1` | 7 | 映射内部类型（含 `keyDigest` 隐藏字段） |

### 2.3 `backend/src/knowledge`（3 文件 / 298 行）

| 文件 | 行 | 职责一句话 |
| --- | --- | --- |
| `backend/src/knowledge/repository.ts:1` | 230 | 入库、分块（`KNOWLEDGE_CHUNK_CHARS=800`）、嵌入写入、字面量/相似/组合检索，逐条走共享 ACL |
| `backend/src/knowledge/embedding.ts:1` | 52 | 调用 OpenAI 兼容嵌入接口并派生 `index_version`（model:dim:metric:chunking） |
| `backend/src/knowledge/controller.ts:1` | 16 | `/api/knowledge` 5 条路由 |

### 2.4 `backend/src/ontology-kernel`（12 / 1248）与 `storage`+`observability`（4 / 236）

| 文件 | 行 | 职责一句话 |
| --- | --- | --- |
| `backend/src/ontology-kernel/platform-service.ts:1` | 180 | `PlatformKernelService`：status/catalog/page/paths/detail/models/projection 与 2 MiB 响应上限 |
| `backend/src/ontology-kernel/service.ts:1` | 119 | `OntologyKernelService`：命令执行、修订与操作回执 |
| `backend/src/ontology-kernel/platform-authority.ts:1` | 55 | 平台会话证据 → 内核 `Authorizer` 与授权租约 |
| `backend/src/ontology-kernel/controller.ts:1` | 72 | `/api/data/semantic`（7）+ `/api/ontology/kernel`（7）与严格查询/命令编解码 |
| `backend/src/ontology-kernel/validation.ts:1` | 243 | 标识符、修订、形状、规范摘要等校验原语 |
| `backend/src/ontology-kernel/model-projection.ts:1` | 95 | 本体模型 ↔ 内核模型定义互转 |
| `backend/src/ontology-kernel/source-import.ts:1` | 67 | 映射结果批量导入（对象/关系写入内核） |
| `backend/src/ontology-kernel/path-query.ts:1` | 54 | 路径搜索（`maxDepth 4` / 20 路径 / 2000 次展开） |
| `backend/src/ontology-kernel/contracts.ts:1` | 74 | 内核契约类型与 `KernelError` |
| `backend/src/ontology-kernel/neo4j/client.ts:1` | 54 | Neo4j 客户端与“结果未知”包装 |
| `backend/src/ontology-kernel/neo4j/store.ts:1` | 187 | `KernelStore` 的 Neo4j 实现（模型/对象/关系/事务） |
| `backend/src/ontology-kernel/neo4j/projection.ts:1` | 48 | 图内派生投影的构建与状态 |
| `backend/src/storage/object-store.ts:1` | 112 | `ObjectStore`：put/get/head，S3 与 Supabase 两种后端 |
| `backend/src/storage/object-storage-config.ts:1` | 37 | 对象存储配置解析与必填校验 |
| `backend/src/observability/metrics.ts:1` | 51 | 请求计数/时延直方图的进程内注册表与文本渲染 |
| `backend/src/observability/service-calls.ts:1` | 36 | 判定语义/内核面并异步写入 `metaontoos_data.service_calls` |

## 3 HTTP 路由（共 137 条，数据层 56 条）

### 3.1 鉴权模型（全局守卫 `backend/src/app.ts:276`）

| 机制 | 说明 | 位置 |
| --- | --- | --- |
| 宿主 Bearer 令牌 | 除 `GET /health` 外全部要求 `Authorization: Bearer <apiToken>`，sha256 定时安全比较 | `backend/src/app.ts:278`、`backend/src/app.ts:280` |
| 平台账号会话 | 配置 `auth` 时把 `metaontoos_session` cookie 解析为 `request.identity` | `backend/src/app.ts:299` |
| 同源限制 | 非 GET 要求 `Origin === webOrigin` | `backend/src/app.ts:298` |
| 禁止调用者声明身份 | 语义/映射/内核与数据控制器拒绝 `x-account\|identity\|workspace\|user\|operator\|principal\|tenant\|role` 头 | `backend/src/ontology-kernel/controller.ts:8`、`backend/src/app.ts:281`、`backend/src/app.ts:286` |
| 共享 ACL | `assertSharedAccess` 按 `ontology`/`data` 的 read/write 判定 | `backend/src/app.ts:305`、`backend/src/app.ts:311`、`backend/src/app.ts:74` |
| 速率限制 | 语义与内核前缀每 60 s 120 次 | `backend/src/app.ts:261`–`backend/src/app.ts:271` |
| 请求体上限 | 集成 16 KiB（imports 24 MiB）、knowledge 16 KiB（documents 2 MiB）、semantic 64 KiB、kernel 256 KiB | `backend/src/app.ts:254`、`backend/src/app.ts:257`、`backend/src/app.ts:258` |
| 契约版本头 | 语义/内核响应加 `X-MetaOntoOS-Api-Version: 1` | `backend/src/app.ts:273` |

统一预置条件（下表不再重复）：Bearer 令牌 + 账号会话 + 禁身份头 + 同源；`/api/data*` 会话来自 `DataRepository.forActor`，`data/write` 类操作在仓储内断言；语义/映射/内核另有 120 次/分限流。

### 3.2 数据层 56 条路由

| 组 | 方法 | 路径 | 额外鉴权/校验 | 文件:行号 |
| --- | --- | --- | --- | --- |
| data | POST | `/api/data/registrations` | ACL `data/write`；拒绝查询参数 | `backend/src/data/controller.ts:10` |
| data | GET | `/api/data/assets` | ACL `data/read`；目录参数白名单 | `backend/src/data/controller.ts:14` |
| data | GET | `/api/data/operations` | `limit` 1–50 | `backend/src/data/controller.ts:15` |
| data | GET | `/api/data/governance` | `staleAfterHours` 1–720 | `backend/src/data/controller.ts:16` |
| data | GET | `/api/data/service-calls` | `limit` 1–100 | `backend/src/data/controller.ts:17` |
| data | POST | `/api/data/assets/:id/columnar` | ACL `data/write`；空体、无查询参数 | `backend/src/data/controller.ts:18` |
| data | GET | `/api/data/columnar` | ACL `data/read` | `backend/src/data/controller.ts:23` |
| data | POST | `/api/data/columnar/:id/query` | 查询体白名单 | `backend/src/data/controller.ts:27` |
| data | GET | `/api/data/assets/:id` | ACL `data/read`；无附加查询参数 | `backend/src/data/controller.ts:31` |
| data | GET | `/api/data/assets/:id/rows` | 分页 ≤100 | `backend/src/data/controller.ts:35` |
| data | POST | `/api/data/assets/:id/query` | 过滤/排序/聚合白名单 | `backend/src/data/controller.ts:36` |
| data | POST | `/api/data/assets/:id/favorite` | ACL `data/write`；单布尔字段 | `backend/src/data/controller.ts:40` |
| data | GET | `/api/data/assets/:id/versions` | ACL `data/read` | `backend/src/data/controller.ts:45` |
| data | PUT | `/api/data/assets/:id` | ACL `data/write`；CAS 修订读回 | `backend/src/data/controller.ts:49` |
| integration | GET | `/api/data/integration/sources` | 每次请求 `assertCurrentSession`；禁查询参数 | `backend/src/data/integration-controller.ts:22` |
| integration | POST | `/api/data/integration/sources` | 创建 requestId 幂等 | `backend/src/data/integration-controller.ts:23` |
| integration | PUT | `/api/data/integration/sources/:id` | CAS 修订 | `backend/src/data/integration-controller.ts:24` |
| integration | POST | `/api/data/integration/sources/:id/inspect` | 可中止（`aborted`/`close`） | `backend/src/data/integration-controller.ts:25` |
| integration | GET | `/api/data/integration/datasets` | — | `backend/src/data/integration-controller.ts:26` |
| integration | GET | `/api/data/integration/schedules` | — | `backend/src/data/integration-controller.ts:27` |
| integration | POST | `/api/data/integration/datasets` | 创建 requestId 幂等 | `backend/src/data/integration-controller.ts:28` |
| integration | GET | `/api/data/integration/datasets/:id` | — | `backend/src/data/integration-controller.ts:29` |
| integration | PUT | `/api/data/integration/datasets/:id` | CAS 修订 | `backend/src/data/integration-controller.ts:30` |
| integration | GET | `/api/data/integration/datasets/:id/rows` | `runId/page/pageSize` 白名单 | `backend/src/data/integration-controller.ts:31` |
| integration | POST | `/api/data/integration/datasets/:id/runs` | `kind ∈ sync\|query` | `backend/src/data/integration-controller.ts:32` |
| integration | GET | `/api/data/integration/runs` | `page/pageSize/datasetId/status` 白名单 | `backend/src/data/integration-controller.ts:33` |
| integration | GET | `/api/data/integration/runs/:id` | — | `backend/src/data/integration-controller.ts:34` |
| integration | POST | `/api/data/integration/runs/:id/cancel` | 仅发起人（服务层断言） | `backend/src/data/integration-controller.ts:35` |
| integration | POST | `/api/data/integration/runs/:id/resume` | 尝试次数 ≤3 | `backend/src/data/integration-controller.ts:36` |
| integration | POST | `/api/data/integration/imports` | 24 MiB 体；可中止 | `backend/src/data/integration-controller.ts:37` |
| semantic | GET | `/api/data/semantic/status` | 内核就绪检查 | `backend/src/ontology-kernel/controller.ts:53` |
| semantic | GET | `/api/data/semantic/catalog` | 已发布模型目录 | `backend/src/ontology-kernel/controller.ts:54` |
| semantic | GET | `/api/data/semantic/objects` | `modelId/version` 必填，`pageSize ≤ 50` | `backend/src/ontology-kernel/controller.ts:55` |
| semantic | GET | `/api/data/semantic/relations` | 同上 | `backend/src/ontology-kernel/controller.ts:56` |
| semantic | GET | `/api/data/semantic/paths` | `from≠to`、`maxDepth/limit/dataRevision` | `backend/src/ontology-kernel/controller.ts:57` |
| semantic | GET | `/api/data/semantic/objects/:id` | 可选 `revision` | `backend/src/ontology-kernel/controller.ts:58` |
| semantic | GET | `/api/data/semantic/relations/:id` | 可选 `revision` | `backend/src/ontology-kernel/controller.ts:59` |
| mapping | GET | `/api/data/semantic/mapping/context` | `canManage` 由后端判定 | `backend/src/data-mapping/controller.ts:29` |
| mapping | GET | `/api/data/semantic/mapping/coverage` | `assetIds` 1–50 且去重 | `backend/src/data-mapping/controller.ts:30` |
| mapping | GET | `/api/data/semantic/mapping/runs` | `page/pageSize/datasetId/assetId/status` | `backend/src/data-mapping/controller.ts:31` |
| mapping | GET | `/api/data/semantic/mapping/runs/:id` | uuid | `backend/src/data-mapping/controller.ts:32` |
| mapping | POST | `/api/data/semantic/mapping/checks` | `requestId/plan/previousRunId` ≤64 KiB | `backend/src/data-mapping/controller.ts:33` |
| mapping | POST | `/api/data/semantic/mapping/runs/:id/apply` | 仅 `revision`；物化 | `backend/src/data-mapping/controller.ts:34` |
| mapping | POST | `/api/data/semantic/mapping/runs/:id/reconcile` | 仅 `revision`；对账 | `backend/src/data-mapping/controller.ts:35` |
| kernel | GET | `/api/ontology/kernel/models` | 分页 ≤50 | `backend/src/ontology-kernel/controller.ts:63` |
| kernel | POST | `/api/ontology/kernel/models/:modelId/versions/:version/check` | 仅 `expectedRevision` ≤64 KiB | `backend/src/ontology-kernel/controller.ts:64` |
| kernel | POST | `/api/ontology/kernel/commands` | `kind ∈ saveModel\|publishModel\|putObject\|putRelation`，≤256 KiB | `backend/src/ontology-kernel/controller.ts:65` |
| kernel | GET | `/api/ontology/kernel/models/:modelId/versions/:version` | 可选 `revision` | `backend/src/ontology-kernel/controller.ts:66` |
| kernel | GET | `/api/ontology/kernel/operations/:id` | 回执查询 | `backend/src/ontology-kernel/controller.ts:67` |
| kernel | GET | `/api/ontology/kernel/projection` | 图内投影状态 | `backend/src/ontology-kernel/controller.ts:68` |
| kernel | POST | `/api/ontology/kernel/projection/rebuild` | 投影重建 | `backend/src/ontology-kernel/controller.ts:69` |
| knowledge | POST | `/api/knowledge/search` | 仓储内逐条共享 ACL `data/read` | `backend/src/knowledge/controller.ts:10` |
| knowledge | POST | `/api/knowledge/similar` | 需已配置嵌入，否则 `EMBEDDING_NOT_CONFIGURED` | `backend/src/knowledge/controller.ts:11` |
| knowledge | POST | `/api/knowledge/combined` | 字面量 + 向量合并 | `backend/src/knowledge/controller.ts:12` |
| knowledge | POST | `/api/knowledge/documents` | ACL `data/write`；2 MiB 体 | `backend/src/knowledge/controller.ts:13` |
| knowledge | GET | `/api/knowledge/documents` | `page/pageSize` | `backend/src/knowledge/controller.ts:14` |

### 3.3 其余 81 条路由（非数据层）

| 控制器 | 前缀 | 方法+路径（逐条） | 鉴权 | 文件:行号 |
| --- | --- | --- | --- | --- |
| Identity | `/api/auth` | GET `config`；POST `login`；POST `initialize`；GET `session`；POST `logout`；GET `accounts`；POST `accounts` | 登录/初始化按邮箱 8 次/分限流 | `backend/src/app.ts:128`–`backend/src/app.ts:134` |
| DshConfig | `/api/internal/dsh` | GET `config`；GET `brand`；GET `version`；POST `version`；POST `feature` | 非 GET 仅两个固定路径 | `backend/src/app.ts:138`–`backend/src/app.ts:142`、`backend/src/app.ts:288` |
| PersonalAi | `/api/personal-ai` | GET `config`；POST `commands` | 账号匹配头 | `backend/src/app.ts:146`–`backend/src/app.ts:147` |
| NativeCredential | `/api/internal/personal-runtime` | POST `credentials` | 禁身份头 + 固定路径 | `backend/src/app.ts:151`、`backend/src/app.ts:289` |
| Shared | `/api/shared` | GET `state`；GET `history`；POST `commands`；POST `evaluate`；POST `credentials/check`；GET `parameters/:centre/:key` | 共享 ACL | `backend/src/app.ts:159`–`backend/src/app.ts:164` |
| Ontology | `/api/ontology` | GET `model`；GET `mirror`；POST `model/publish`；POST `objects/query`；POST `measures/query`；POST `lineage`；POST `modeling/command`；POST `modeling/check`；POST `modeling/preview`；GET `modeling/local-sources`；GET `modeling/local-sources/:id`；PUT `model`；POST `import`；GET `drafts`；POST `drafts`；POST `drafts/copy`；PUT `drafts/:id`；POST `drafts/:id/remove`；POST `drafts/:id/restore`；POST `drafts/:id/complete` | ACL `ontology` read/write（只读 POST 白名单） | `backend/src/app.ts:168`–`backend/src/app.ts:212`、`backend/src/app.ts:305` |
| Recognition | `/api/ontology/recognition` | GET `tasks`；POST `tasks`；POST `tasks/:id/files/:fileId/remove`；POST `tasks/:id/indexes`；POST `tasks/:id/index-suggestions`；GET `tasks/:id`；POST `tasks/:id/draft`；POST `tasks/:id/prepare`；POST `tasks/:id/analyze`；POST `tasks/:id/start`；POST `tasks/:id/candidates`；POST `tasks/:id/cancel`；POST `tasks/:id/adopt` | ACL `ontology` + `data`（create/prepare 追加 `data/write`） | `backend/src/app.ts:216`–`backend/src/app.ts:228`、`backend/src/app.ts:311` |
| Application | `/api/application` | POST `capability`；POST `proposals`；POST `proposals/list`；GET `proposals/:id`；POST `proposals/:id/confirm`；POST `proposals/:id/execute` | 受信入口头 `human\|agent` | `backend/src/application/controller.ts:18`–`backend/src/application/controller.ts:23` |
| Ai | `/api/ai` | POST `resources/:id/check`；POST `resources/:id/calls`；GET `resources/:id/calls`；GET `model-calls/:id`；POST `model-calls/:id/cancel`；GET `model-credentials`；GET `resources`；GET `resources/:id`；POST `resources`；PUT `resources/:id`；POST `resources/:id/publish`；POST `resources/:id/status`；GET `resources/:id/versions`；GET `resources/:id/versions/:version`；GET `employees`；GET `employees/:id/versions/:version`；POST `runs/events`；GET `runs`；GET `runs/:id` | 会话 | `backend/src/ai/controller.ts:7`–`backend/src/ai/controller.ts:25` |
| Health / Metrics | 根 | GET `health`（免令牌）；GET `metrics` | — | `backend/src/app.ts:231`、`backend/src/app.ts:233` |

## 4 数据库

### 4.1 迁移清单（38 SQL + `manifest.json`；`manifest.json` 同为 38 条）

| 文件 | 组 | 作用一句话 |
| --- | --- | --- |
| `backend/migrations/0001_ontology.sql:1` | ontology | 建 `metaontoos_ontology` 与 5 张本体表，逐表 RLS+FORCE 并仅授权本文件自己的表 |
| `backend/migrations/0002_shared.sql:1` | shared | 共享配置 workspaces/history/secrets，RLS+FORCE |
| `backend/migrations/0003_identity.sql:1` | identity | 账号与会话表，RLS+FORCE |
| `backend/migrations/0004_recognition.sql:2` | recognition | 识别任务/附件/采纳；附件字节原存库 |
| `backend/migrations/0005_ai.sql:2` | ai | AI 资源与变更表 |
| `backend/migrations/0005_personal_ai.sql:2` | personal_ai | 个人 AI 配置与密钥信封 |
| `backend/migrations/0006_ai_versions.sql:1` | ai | 资源不可变版本表 |
| `backend/migrations/0007_ai_models.sql:1` | ai | 资源判别式扩展（method/model） |
| `backend/migrations/0007_native_credentials.sql:1` | personal_ai | 原生凭据表 |
| `backend/migrations/0008_ai_model_calls.sql:2` | ai | 模型调用记录 + 幂等键 |
| `backend/migrations/0009_ai_employees.sql:1` | ai | 数字员工元数据 |
| `backend/migrations/0010_recognition_data.sql:2` | recognition | 内容寻址的解析数据集/行/别名 |
| `backend/migrations/0011_ai_runs.sql:2` | ai | 运行快照与事件账本 |
| `backend/migrations/0012_recognition_upload_requests.sql:4` | recognition | 上传 request_id 唯一索引防重 |
| `backend/migrations/0013_recognition_instance_indexes.sql:2` | recognition | 实例/关系索引 3 张派生表 |
| `backend/migrations/0014_data_assets.sql:2` | data | 建 `metaontoos_data`，仅 `asset_settings` 可写 |
| `backend/migrations/0015_data_integration.sql:2` | data | http_sources/datasets/runs/run_rows/file_imports/files 六表 |
| `backend/migrations/0015_object_state.sql:2` | data | `object_state` 业务身份与平台值 |
| `backend/migrations/0016_application.sql:1` | application | 提案/回执/审计 |
| `backend/migrations/0017_data_mapping.sql:1` | data | `mapping_runs`（列级 UPDATE 授权） |
| `backend/migrations/0018_data_asset_versions_favorites.sql:10` | data | 收藏与显式版本链 |
| `backend/migrations/0019_data_asset_views.sql:2` | data | “最近使用”视图 |
| `backend/migrations/0020_workspace_root_fk.sql:1` | ontology, shared | 单一 workspace 根外键 |
| `backend/migrations/0021_workspace_root_validate.sql:1` | ontology, shared | 外键升为 fully validated |
| `backend/migrations/0022_timestamps.sql:1` | ai, shared | 时间列统一 `timestamptz` |
| `backend/migrations/0023_derived_tables_readonly.sql:1` | recognition | 派生表收回 UPDATE/DELETE |
| `backend/migrations/0024_knowledge.sql:17` | knowledge | `vector` 扩展 + 知识 7 表 + RLS+FORCE |
| `backend/migrations/0025_search.sql:21` | knowledge | `pg_trgm` 标题/正文 GIN 索引（中文只做子串） |
| `backend/migrations/0026_model_sync_intents.sql:17` | ontology | 模型同步 outbox |
| `backend/migrations/0027_object_storage.sql:17` | ontology, shared | `metaontoos_storage.objects` 注册表 + 附件 `storage_key` |
| `backend/migrations/0028_model_sync_payload.sql:1` | ontology | outbox 增加待镜像模型 payload |
| `backend/migrations/0029_restore_recognition_grants.sql:15` | ontology | 修复 0001 每轮撤销识别授权 |
| `backend/migrations/0030_drop_original_column.sql:14` | ontology | 全部外部化后删除 `attachments.original` |
| `backend/migrations/0031_knowledge_document_hash.sql:9` | knowledge | documents 内容哈希唯一索引 |
| `backend/migrations/0032_storage_registry_cascade.sql:11` | ontology, shared | 注册表外键改 `ON DELETE CASCADE` |
| `backend/migrations/0033_service_calls.sql:5` | data | 语义/内核调用证据（不含查询串/请求体） |
| `backend/migrations/0034_columnar_snapshots.sql:9` | data | Parquet 快照清单表 |
| `backend/migrations/0035_recognition_data_locking.sql:14` | ontology | `recognition_data_sets` 补 UPDATE 以支持 `FOR SHARE` |

### 4.2 表清单（37 张：data 14 / knowledge 7 / storage 1 / ontology 15）

| 表 | 主键 | RLS | FORCE | 角色授权 | 位置 |
| --- | --- | --- | --- | --- | --- |
| `metaontoos_data.asset_settings` | (workspace_id,dataset_id,kind,sheet) | 有 | **是** | SELECT,INSERT,UPDATE | `backend/migrations/0014_data_assets.sql:3` |
| `metaontoos_data.http_sources` | (workspace_id,id) | 有 | **是** | SELECT,INSERT + UPDATE | `backend/migrations/0015_data_integration.sql:2` |
| `metaontoos_data.integration_datasets` | (workspace_id,id) | 有 | **是** | SELECT,INSERT + UPDATE | `backend/migrations/0015_data_integration.sql:10` |
| `metaontoos_data.integration_runs` | (workspace_id,id) | 有 | **是** | SELECT,INSERT + UPDATE | `backend/migrations/0015_data_integration.sql:21` |
| `metaontoos_data.integration_run_rows` | (workspace_id,run_id,row_index) | 有 | **是** | SELECT,INSERT | `backend/migrations/0015_data_integration.sql:39` |
| `metaontoos_data.file_imports` | (workspace_id,id) | 有 | **是** | SELECT,INSERT | `backend/migrations/0015_data_integration.sql:46` |
| `metaontoos_data.file_import_files` | (workspace_id,import_id,file_id) | 有 | **是** | SELECT,INSERT | `backend/migrations/0015_data_integration.sql:52` |
| `metaontoos_data.object_state` | (workspace_id,object_id,identity_schema_fingerprint,business_identity_key) | 有 | **是** | SELECT,INSERT,UPDATE | `backend/migrations/0015_object_state.sql:2` |
| `metaontoos_data.mapping_runs` | (workspace_id,id) | 有 | **是** | SELECT,INSERT + 列级 UPDATE | `backend/migrations/0017_data_mapping.sql:1` |
| `metaontoos_data.asset_favorites` | (workspace_id,principal_id,dataset_id,kind,sheet) | 有 | **是** | SELECT,INSERT,DELETE | `backend/migrations/0018_data_asset_versions_favorites.sql:10` |
| `metaontoos_data.asset_versions` | (workspace_id,asset_id) | 有 | **是** | SELECT,INSERT | `backend/migrations/0018_data_asset_versions_favorites.sql:30` |
| `metaontoos_data.asset_views` | (workspace_id,principal_id,dataset_id,kind,sheet) | 有 | **是** | SELECT,INSERT,UPDATE,DELETE | `backend/migrations/0019_data_asset_views.sql:2` |
| `metaontoos_data.service_calls` | (workspace_id,id) | 有 | **是** | SELECT,INSERT | `backend/migrations/0033_service_calls.sql:5` |
| `metaontoos_data.columnar_snapshots` | (workspace_id,id) | 有 | **是** | SELECT,INSERT | `backend/migrations/0034_columnar_snapshots.sql:9` |
| `metaontoos_knowledge.documents` | (workspace_id,id) | 有 | **是** | SELECT,INSERT | `backend/migrations/0024_knowledge.sql:20` |
| `metaontoos_knowledge.chunks` | (workspace_id,id) | 有 | **是** | SELECT,INSERT | `backend/migrations/0024_knowledge.sql:31` |
| `metaontoos_knowledge.embeddings` | (workspace_id,id) | 有 | **是** | SELECT,INSERT | `backend/migrations/0024_knowledge.sql:44` |
| `metaontoos_knowledge.citations` | (workspace_id,id) | 有 | **是** | SELECT,INSERT | `backend/migrations/0024_knowledge.sql:61` |
| `metaontoos_knowledge.extraction_runs` | (workspace_id,id) | 有 | **是** | SELECT,INSERT,UPDATE | `backend/migrations/0024_knowledge.sql:75` |
| `metaontoos_knowledge.candidates` | (workspace_id,id) | 有 | **是** | SELECT,INSERT,UPDATE | `backend/migrations/0024_knowledge.sql:87` |
| `metaontoos_knowledge.promotions` | (workspace_id,id) | 有 | **是** | SELECT,INSERT | `backend/migrations/0024_knowledge.sql:99` |
| `metaontoos_storage.objects` | (workspace_id,sha256) | 有 | **是** | SELECT,INSERT | `backend/migrations/0027_object_storage.sql:19` |
| `metaontoos_ontology.workspaces` | (id) | 有 | **是** | SELECT,INSERT,UPDATE | `backend/migrations/0001_ontology.sql:2` |
| `metaontoos_ontology.drafts` | (workspace_id,id) | 有 | **是** | SELECT,INSERT,UPDATE | `backend/migrations/0001_ontology.sql:7` |
| `metaontoos_ontology.objects` | (workspace_id,id) | 有 | **是** | SELECT,INSERT,UPDATE,DELETE | `backend/migrations/0001_ontology.sql:13` |
| `metaontoos_ontology.model_history` | (workspace_id,revision) | 有 | **是** | SELECT,INSERT | `backend/migrations/0001_ontology.sql:20` |
| `metaontoos_ontology.draft_history` | (workspace_id,id,revision) | 有 | **是** | SELECT,INSERT | `backend/migrations/0001_ontology.sql:24` |
| `metaontoos_ontology.recognition_tasks` | (workspace_id,id) | 有 | **是** | SELECT,INSERT,UPDATE | `backend/migrations/0004_recognition.sql:2` |
| `metaontoos_ontology.recognition_attachments` | (workspace_id,task_id,id) | 有 | **是** | SELECT,INSERT | `backend/migrations/0004_recognition.sql:7` |
| `metaontoos_ontology.recognition_adoptions` | (workspace_id,task_id,request_id) | 有 | **是** | SELECT,INSERT | `backend/migrations/0004_recognition.sql:12` |
| `metaontoos_ontology.recognition_data_sets` | (workspace_id,id) | 有 | **是** | SELECT,INSERT,UPDATE | `backend/migrations/0010_recognition_data.sql:2` |
| `metaontoos_ontology.recognition_data_rows` | (workspace_id,dataset_id,sheet,row_index) | 有 | **是** | SELECT,INSERT | `backend/migrations/0010_recognition_data.sql:10` |
| `metaontoos_ontology.recognition_data_aliases` | (workspace_id,id) | 有 | **是** | SELECT,INSERT | `backend/migrations/0010_recognition_data.sql:17` |
| `metaontoos_ontology.recognition_index_builds` | (workspace_id,id) | 有 | **是** | SELECT,INSERT（禁改） | `backend/migrations/0013_recognition_instance_indexes.sql:2` |
| `metaontoos_ontology.recognition_object_instances` | (workspace_id,build_id,dataset_id,object_id,sheet,row_index) | 有 | **是** | SELECT,INSERT（禁改） | `backend/migrations/0013_recognition_instance_indexes.sql:17` |
| `metaontoos_ontology.recognition_instance_links` | (workspace_id,build_id,relation_id,from_key_hash,to_key_hash,from_row,to_row) | 有 | **是** | SELECT,INSERT（禁改） | `backend/migrations/0013_recognition_instance_indexes.sql:32` |
| `metaontoos_ontology.model_sync_intents` | (workspace_id,revision) | 有 | **是** | SELECT,INSERT,UPDATE | `backend/migrations/0026_model_sync_intents.sql:17` |

| 补充事实 | 证据 |
| --- | --- |
| 37 张表全部 `ENABLE` + `FORCE ROW LEVEL SECURITY`，策略统一 `workspace_scope`，`USING/WITH CHECK(workspace_id = current_setting('metaontoos.workspace_id',true))` | `backend/migrations/0034_columnar_snapshots.sql:23`、`backend/migrations/0024_knowledge.sql:116`、`backend/migrations/0027_object_storage.sql:36`、`backend/migrations/0001_ontology.sql:31` |
| 例外：`asset_settings` 与集成六表额外要求父 workspace 存在；knowledge 引用 `metaontoos_shared.workspaces`；`workspaces` 自带 `operator_id` 断言 | `backend/migrations/0014_data_assets.sql:23`、`backend/migrations/0015_data_integration.sql:65`、`backend/migrations/0024_knowledge.sql:121`、`backend/migrations/0001_ontology.sql:36` |
| 派生/证据表一律 `REVOKE ALL` 后只 `GRANT SELECT,INSERT`；迁移经 `set_config('metaontoos.workspace_id'/'metaontoos.operator_id')` 在事务内生效 | `backend/migrations/0034_columnar_snapshots.sql:32`、`backend/migrations/0024_knowledge.sql:128`、`backend/src/data/integration-store.ts:72` |
| 向量维度不在列类型固定，用 `dimension` + CHECK 对齐；HNSW 索引只在 `ensure-knowledge-ann` 建（本地已建 384/1024，生产未建） | `backend/migrations/0024_knowledge.sql:12`、`backend/migrations/0024_knowledge.sql:58`、`backend/scripts/ensure-knowledge-ann.ts:2`、`docs/operations/2026-11-02-delivery-status.md:36` |

## 5 前端 `frontend/packages/workbench/src/features/data/`（24 文件）

### 5.1 工作区入口（代码为 6 个导航项 + 1 个非导航工作区）

| 导航项 | 名称 | 承载组件 | 操作 | 位置 |
| --- | --- | --- | --- | --- |
| `catalog` | 数据目录 | `DataPage` | 目录检索/筛选/收藏/详情五页签/行分页/按需查询/列式快照/编辑配置 | `frontend/packages/workbench/src/features/data/DataCenterPage.tsx:22` |
| `access` | 数据接入 | `DataSourceManager` | 文件上传入口、HTTP 来源列表、连接检查、新建数据集 | `frontend/packages/workbench/src/features/data/DataCenterPage.tsx:45` |
| `objects` | 业务对象 | `SemanticDataExplorer`（经 `SemanticWorkspaceGate`） | 已发布模型下的对象/关系分页、搜索、详情、属性来源血缘 | `frontend/packages/workbench/src/features/data/DataCenterPage.tsx:47` |
| `issues` | 待处理 | `MappingRunPanel mode="governance"` | 治理问题分组、复检、来源覆盖与时效、失败的数据更新 | `frontend/packages/workbench/src/features/data/DataCenterPage.tsx:48` |
| `runs` | 运行记录 | `MappingRunPanel mode="runs"` | 映射运行、定时同步计划、HTTP 获取运行、统一运行视图、导入记录 | `frontend/packages/workbench/src/features/data/DataCenterPage.tsx:49` |
| `service` | 数据服务 | `DataServiceWorkspace` | 只读：引擎状态、契约版本、调用证据、已发布模型 | `frontend/packages/workbench/src/features/data/DataCenterPage.tsx:50` |
| `mapping`（不在导航数组） | 关联业务对象 | `DataMappingPanel`（经 `SemanticWorkspaceGate`） | 四步映射：来源版本→已发布类型→主键与字段转换→保存预检 | `frontend/packages/workbench/src/features/data/DataCenterPage.tsx:21`、`frontend/packages/workbench/src/features/data/DataCenterPage.tsx:46` |

### 5.2 面板与后端接口

| 面板/组件 | 行 | 能力 | 对应后端接口 |
| --- | --- | --- | --- |
| `DataPage` | 248 | 目录概览、四视图筛选（全部/最近/我负责/已收藏）、详情五页签、收藏、翻页、记录弹窗 | `GET /api/data/assets`、`GET\|PUT /api/data/assets/:id`、`/rows`、`/favorite`、`/versions` |
| `DataAssetViews` / `DataAssetEditor` | 69 / 52 | 概览/字段/行/来源四个只读视图；名称、说明、状态、分组 CAS 保存与读回 | 复用详情与行接口；`PUT /api/data/assets/:id` |
| `DataQueryPanel` / `DataColumnarPanel` | 57 / 48 | 过滤（7 算子）排序聚合分页；导出 Parquet、快照列表、读前 20 行、数值求和 | `POST /api/data/assets/:id/query`、`POST /api/data/assets/:id/columnar`、`GET /api/data/columnar`、`POST /api/data/columnar/:id/query` |
| `DataRegistrationPanel` / `DataAddWizard` | 91 / 106 | 打开识别任务、选工作表/文档、登记与不确定态重放；四步添加数据与“保存新版本” | `POST /api/data/registrations` + 识别任务接口、`POST /api/data/integration/datasets` |
| `DataSourceManager` / `DataSourceEditor` | 64 / 62 | 文件上传块、来源卡片、连接检查、启停；来源 URL/方法/鉴权/分页/指针编辑 | `GET\|POST /api/data/integration/sources`、`POST /api/data/integration/sources/:id/inspect`、`PUT /api/data/integration/sources/:id` |
| `DataDatasetCreator` / `DataDatasetPanel` | 70 / 73 | 新建数据集（复制/按需、字段、定时）与文件导入；运行记录 + 副本版本/查询快照 | `POST /api/data/integration/datasets`、`POST /api/data/integration/imports`、`GET\|PUT /api/data/integration/datasets/:id`、`/runs`、`/rows` |
| `DataIntegrationViews` / `DataMappingPanel` | 17 / 47 | 集成错误文案、行视图、状态标签、Pointer 校验；映射向导、规则勾选、关系外键绑定、幂等预检 | `GET /api/data/semantic/mapping/context`、`POST /api/data/semantic/mapping/checks` |
| `MappingRunPanel` | 120 | `MappingRunDetails` + 治理/运行双模式（问题、计划、覆盖、统一运行视图） | `GET /api/data/semantic/mapping/runs`、`/runs/:id`、`POST /api/data/semantic/mapping/runs/:id/apply\|reconcile`、`GET /api/data/operations\|governance\|service-calls` |
| `SemanticDataExplorer` / `SemanticWorkspaceGate` | 106 / 37 | 已发布模型选择、对象/关系分页搜索、详情、路径、列级血缘；挂载前内核就绪检查与三态区分 | `GET /api/data/semantic/catalog\|objects\|relations\|paths\|objects/:id\|relations/:id`、`/status` |
| `DataServiceWorkspace` / `DataCenterUI` / `DataCenterPage` | 40 / 31 / 56 | 引擎状态卡、契约卡、调用证据、已发布模型表；页面头、标签、空态、分页基元与工作区外壳 | `GET /api/data/semantic/status\|catalog`、`GET /api/data/service-calls`；其余为纯 UI |

前端服务基址（宿主同源代理前缀）：`/metaontoos-platform/data-api`（`frontend/packages/workbench/src/services/http-data-service.ts:248`）、`/metaontoos-platform/data-api/integration`（`frontend/packages/workbench/src/services/http-data-integration-service.ts:111`）、`/metaontoos-platform/semantic-data-api`（`frontend/packages/workbench/src/services/http-semantic-data-service.ts:67`）、`/metaontoos-platform/semantic-data-api/mapping`（`frontend/packages/workbench/src/services/http-data-mapping-service.ts:54`）、`/metaontoos-platform/ontology-kernel-api`（`frontend/packages/workbench/src/services/http-ontology-kernel-service.ts:21`）、`/metaontoos-platform/knowledge-api`（`frontend/packages/workbench/src/services/http-knowledge-service.ts:40`）。

### 5.3 前端数据层测试（15 文件 / 120 个 `test()`）

| 文件 | 行 | 关键断言 |
| --- | --- | --- |
| `frontend/packages/workbench/tests/data-page.test.mjs:14` | 148 | 切换资产/查询/页大小/卸载都中止旧请求且迟到响应不覆盖；禁用资产不读行；返回目录还原页与筛选 |
| `frontend/packages/workbench/tests/data-integration-components.test.mjs:13` | 92 | 来源冲突需读回再保存；导入复用同一 requestId；未查询的按需数据集不请求空行页 |
| `frontend/packages/workbench/tests/data-add-wizard.test.mjs:12`、`frontend/packages/workbench/tests/data-registration.test.mjs:17` | 58 + 41 | 向导确认已保存资产；保存新版本携带 previousAssetId；结果未知时重放同一请求 |
| `frontend/packages/workbench/tests/data-views.test.mjs:14`、`frontend/packages/workbench/tests/http-data-service-integration.test.mjs:7` | 36 + 15 | 保留原始行列位置、隐藏值不出现；空表不编造记录；样本范围不宣称完整；导入即真实来源 |
| `frontend/packages/workbench/tests/http-data-service.test.mjs:9`、`frontend/packages/workbench/tests/http-data-integration-service.test.mjs:9` | 103 + 81 | 同源不带调用者身份；响应不得替换资产/页/形状/完整性；超限拒绝；外来实体与陈旧检查被拒 |
| `frontend/packages/workbench/tests/mapping-components.test.mjs:7`、`frontend/packages/workbench/tests/mapping-host-consumer.test.mjs:9`、`frontend/packages/workbench/tests/mapping-http.test.mjs:6` | 123 + 17 + 50 | 四步显式选择；未知结果不降级；治理只显示真实运行；DTO 拒绝被替换的 run/model/page；不确定动作不重试 |
| `frontend/packages/workbench/tests/semantic-components.test.mjs:12`、`frontend/packages/workbench/tests/semantic-host-consumer.test.mjs:9` | 72 + 20 | 模型摘要必须匹配已发布目录；账号切换清空可见记录；生产消费者经真实宿主读投影 DTO |
| `frontend/packages/workbench/tests/semantic-http.test.mjs:10`、`frontend/packages/workbench/tests/semantic-workspace-gate.test.mjs:19` | 41 + 78 | 公开来源不含内部键摘要；标识为有界 UTF-16；存储未配置/不可用区分且文件入口仍可达 |

## 6 宿主代理白名单（`integrations/dsh-workbench/src/`）

| 前缀 | 上游 | 白名单路由 | 方法与校验 | 位置 |
| --- | --- | --- | --- | --- |
| `/metaontoos-platform/data-api` | `/api/data` | `/integration/sources`、`/sources/:uuid`、`/:uuid/inspect`、`/integration/datasets`、`/datasets/:id`、`/:id/runs`、`/:id/rows`、`/integration/schedules`、`/integration/runs`、`/runs/:uuid`、`/runs/:uuid/(cancel\|resume)`、`/integration/imports`、`/registrations`、`/assets`、`/operations`、`/governance`、`/service-calls`、`/columnar`、`/columnar/:uuid/query`、`/assets/:id(.rows/.query/.favorite/.versions/.columnar)` | 逐路由方法表；GET 查询键白名单与上限；PUT/POST ≤16 KiB（imports 24 MiB）；响应 ≤2 MiB；`Content-Type` 必须 JSON | `integrations/dsh-workbench/src/data-api-host.mjs:11`–`integrations/dsh-workbench/src/data-api-host.mjs:54` |
| 同上（身份隔离与路径） | 同上 | 整前缀共用（20 条子路径见上一行） | 拒绝 `x-*` 身份头与 `x-forwarded-*`；请求体顶层不得出现 workspace/account/principal 等字段；非 GET 必须同源；路径 ≤8192、禁 `%` 与 `.`/`..`；资产 id 必须 `sha256.d` 或 `sha256.t.<base64url(工作表)>` 且可逆 | `integrations/dsh-workbench/src/data-api-host.mjs:7`、`integrations/dsh-workbench/src/data-api-host.mjs:118`、`integrations/dsh-workbench/src/data-api-host.mjs:145`、`integrations/dsh-workbench/src/data-api-host.mjs:147`、`integrations/dsh-workbench/src/data-api-host.mjs:27` |
| 同上（上游主体） | 同上 | 整前缀共用 | 转发用宿主 `Authorization: Bearer <token>`；`authMode==='account'` 时附平台 session cookie 与同源 Origin | `integrations/dsh-workbench/src/data-api-host.mjs:172` |
| `/metaontoos-platform/semantic-data-api` | `/api/data/semantic` | `/status`、`/catalog`、`/objects`、`/relations`、`/paths`、`/objects\|relations/:id`、`/mapping/context`、`/mapping/coverage`、`/mapping/runs`、`/mapping/checks`、`/mapping/runs/:uuid(/apply\|/reconcile)` | 逐路由方法；查询键白名单；`paths` 要求 `from≠to` 且 `maxDepth 1–4`、`limit 1–20`；请求体 ≤64 KiB | `integrations/dsh-workbench/src/semantic-api-host.mjs:15`、`integrations/dsh-workbench/src/semantic-api-host.mjs:45`、`integrations/dsh-workbench/src/semantic-api-host.mjs:74` |
| `/metaontoos-platform/ontology-kernel-api` | `/api/ontology/kernel` | `/models`、`/models/:m/versions/:v`、`/models/:m/versions/:v/check`、`/commands`、`/operations/:id` | 命令必须恰好 4 字段且 `kind ∈ saveModel\|publishModel\|putObject\|putRelation`；回执须与 `expectedRevision+1` 一致 | `integrations/dsh-workbench/src/semantic-api-host.mjs:24`、`integrations/dsh-workbench/src/semantic-api-host.mjs:67`、`integrations/dsh-workbench/src/semantic-api-host.mjs:83` |
| 语义/内核共用 | — | 账号强制 | 要求 `authMode==='account'` 否则 503；缺 session cookie 返回 401；已派发后的未知结果返回 200 + `state:'unknown'` | `integrations/dsh-workbench/src/semantic-api-host.mjs:102`、`integrations/dsh-workbench/src/semantic-api-host.mjs:106`、`integrations/dsh-workbench/src/semantic-api-host.mjs:116` |
| `/metaontoos-platform/knowledge-api` | `/api/knowledge` | `/search`(POST)、`/similar`(POST)、`/combined`(POST)、`/documents`(GET/POST) | `GET /documents` 仅 `page/pageSize` 且 ≤7 位正整数；请求与响应各 2 MiB | `integrations/dsh-workbench/src/knowledge-api-host.mjs:4`、`integrations/dsh-workbench/src/knowledge-api-host.mjs:5` |

## 7 引擎与工具

| 组件 | 数据层作用 | 位置 |
| --- | --- | --- |
| 反向本体引擎（Python） | 表格行 → 概念/映射/质量的 JSONL 子进程协议；识别链路的上游，不直接读写数据库 | `engines/reverse-ontology/runner.py:1`、`engines/reverse-ontology/README.md:3` |
| 引擎核心/质量/提案 | 概念发现、映射编排、质量诊断与受约束修复；`provenance.json` 固定源快照哈希 | `engines/reverse-ontology/portable_ontology/core.py:1`、`engines/reverse-ontology/portable_ontology/generation_quality.py:1`、`engines/reverse-ontology/provenance.json:1` |
| 本地嵌入服务与探针 | OpenAI 兼容 `/v1/embeddings` + `/health`，`all-MiniLM-L6-v2` 384 维、批量 ≤64、文本 ≤8000 字（注释明确“非生产嵌入选择”）；探针校验外部端点维度/范数/时延且不落密钥 | `tools/local-embedding/server.mjs:1`、`tools/local-embedding/server.mjs:18`、`tools/embedding-probe.mjs:1` |
| 列式快照与验收工具 | 列式读写由后端 `hyparquet-writer`/`hyparquet` 实现，`tools/` 无独立列式组件（未找到）；G0/G1 与平台验收脚本不在请求路径 | `backend/src/data/columnar.ts:9`、`tools/ontology-g0/neo4j.mjs:1`、`tools/ontology-g1/verify.mjs:1` |

## 8 测试与 npm script

### 8.1 数据层后端测试（33 文件）

| 文件 | 覆盖点 |
| --- | --- |
| `backend/tests/data-repository.test.ts:1`、`backend/tests/data-integration-repository.test.ts:1`、`backend/tests/data-integration-session.test.ts:1` | 目录/详情/行分页/收藏/版本；来源与数据集 CAS、幂等创建、运行状态；集成会话证明 |
| `backend/tests/data-registration.test.ts:1`、`backend/tests/data-registration-browser.test.ts:1`、`backend/tests/data-domain.test.ts:1` | 登记幂等与浏览器链路；资产标识编解码与查询信封 |
| `backend/tests/data-http-domain.test.ts:1`、`backend/tests/data-http-transport.test.ts:1` | 配置/指针/分页校验；抓取重试、字节上限、游标、密钥不外泄 |
| `backend/tests/data-operations.test.ts:1`、`backend/tests/data-schedules.test.ts:1`、`backend/tests/data-governance.test.ts:1`、`backend/tests/data-governance-report.test.ts:1` | 统一运行视图；定时同步到期；覆盖/时效计算；kernel 配置下报告降级 |
| `backend/tests/data-projection.test.ts:1`、`backend/tests/columnar.test.ts:1`、`backend/tests/columnar-repository.test.ts:1` | 数据侧投影；Parquet 类型推断与聚合（非数值单独计数）；快照清单持久化 |
| `backend/tests/data-mapping-validation.test.ts:1`、`backend/tests/data-mapping-service.test.ts:1` | 映射计划/标识/转换校验；预检、物化、复检与不确定结果保留 |
| `backend/tests/data-mapping-repository.test.ts:1`、`backend/tests/data-mapping-asset.test.ts:1` | `mapping_runs` 持久化；文件资产作为映射来源（冻结修订） |
| `backend/tests/data-mapping-kernel.test.ts:1`、`backend/tests/data-mapping-relations-neo4j.test.ts:1`、`backend/tests/rule-semantics.test.ts:1` | 映射结果写入内核；关系实例写入 Neo4j；规则求值语义 |
| `backend/tests/semantic-contract-api.test.ts:1`、`backend/tests/knowledge-api.test.ts:1`、`backend/tests/knowledge-ann.test.ts:1` | 语义契约端到端；知识库 5 条路由与 ACL；ANN 缺失/维度变化行为 |
| `backend/tests/knowledge-chunking.test.ts:1`、`backend/tests/knowledge-embedding.test.ts:1`、`backend/tests/object-store.test.ts:1` | 800 字分块；嵌入调用与 `index_version`；S3/Supabase put/get 与内容寻址 |
| `backend/tests/service-calls.test.ts:1`、`backend/tests/metrics.test.ts:1`、`backend/tests/ontology-kernel-platform-http.test.ts:1`、`backend/tests/ontology-kernel-paths.test.ts:1`、`backend/tests/ontology-kernel-dual-write.test.ts:1` | 调用证据落库；指标渲染；内核平台 HTTP 契约；路径边界；PG 与内核双写一致 |

### 8.2 数据层相关 npm script

| script | 内容 | 位置 |
| --- | --- | --- |
| `test:data-mapping` | `tsx --test tests/data-mapping*.test.ts`（6 文件） | `backend/package.json:11` |
| `test:ontology-kernel-platform` | 内核平台/模型工作区/域/客户端/服务 5 组 | `backend/package.json:12` |
| `test`（默认串行） | 含 data-domain、columnar、data-projection、data-http-*、knowledge-*、semantic-contract 等 | `backend/package.json:13` |
| `test:db` | 需真库：knowledge-api、semantic-contract-api、data-*-repository/registration、columnar-repository 等 21 文件 | `backend/package.json:14` |
| `test:data-registration-browser` / `migrate:data` / `migrate:knowledge` / `ensure:knowledge-ann` | 浏览器登记；数据层迁移；按配置模型建/复用 HNSW | `backend/package.json:26`、`backend/package.json:28`、`backend/package.json:24`、`backend/package.json:31` |
| `data:setup` / `data:status`（根）/ 前端 `test` | 工作区存储初始化与状态；前端全量 `node --test` | `package.json:13`、`package.json:14`、`frontend/package.json:12` |

## 9 已知缺口（代码与文档实证）

| 缺口 | 证据 | 现状 |
| --- | --- | --- |
| 知识抽取链路无出口 | `metaontoos_knowledge.extraction_runs`/`candidates`/`promotions` 仅在 `backend/migrations/0024_knowledge.sql:75`–`backend/migrations/0024_knowledge.sql:110` 定义，`backend/src` 内无任何读写引用；控制器仅 5 条路由（`backend/src/knowledge/controller.ts:8`） | 模型抽取结果无人工评审与晋升入口 |
| 检索能力受限 | 生产无嵌入与 ANN（本地已建 `knowledge_embeddings_ann_384_cosine`/`_1024_cosine`）：`docs/operations/2026-11-02-delivery-status.md:36`、`docs/operations/2026-11-02-delivery-status.md:83`；未配置抛 `EMBEDDING_NOT_CONFIGURED`：`backend/src/knowledge/repository.ts:145`；中文仅 trigram 子串：`backend/migrations/0025_search.sql:6`–`backend/migrations/0025_search.sql:19` | `similar` 不可用、`combined` 仅字面量；无分词/同义词/词干 |
| 列式快照来源单一且不可删 | `CHECK(source_kind IN ('asset'))`：`backend/migrations/0034_columnar_snapshots.sql:12`；仅导出/列表/查询三条路由：`backend/src/data/controller.ts:18`–`backend/src/data/controller.ts:30` | HTTP 数据集与映射结果不能列式化，快照不可删 |
| 能力入口缺失 | 六工作区无“运算”：`frontend/packages/workbench/src/features/data/DataCenterPage.tsx:22`–`frontend/packages/workbench/src/features/data/DataCenterPage.tsx:24` 无该入口，运算内联在 `frontend/packages/workbench/src/features/data/DataPage.tsx:221`–`frontend/packages/workbench/src/features/data/DataPage.tsx:222`；对象存储仅 put/get/head：`backend/src/storage/object-store.ts:1`，孤儿对象靠桶生命周期：`backend/migrations/0032_storage_registry_cascade.sql:6` | 与设计口径（资产/集成/治理/运算/运行/服务）不一致；`/api/data` 无对象存储路由。**后续（2026-11-05，R4a）：** 已新增只读“数据运算”入口（列式快照列表/过滤/查询），计算定义与指标语义层仍缺，见计划 §9 R4a |
| 删除与校验缺口 | 内核仅 4 条命令无删除：`backend/src/ontology-kernel/controller.ts:35`；`/api/data*` 无任何 DELETE：`backend/src/data/controller.ts:10`–`backend/src/data/controller.ts:49`、`backend/src/data/integration-controller.ts:22`–`backend/src/data/integration-controller.ts:37`；映射规则条件/动作引用仍在工作台侧：`docs/superpowers/plans/2026-10-30-data-layer-target-iterations.md:978` | 删除依赖停用/级联；服务端只做形状与值规则子集 |
| ACL、性能与文案 | ACL 无按对象 id 的拒绝能力、语义对象读取本地 p95 ≈4.2 s：`docs/operations/2026-11-02-delivery-status.md:29`、`docs/operations/2026-11-02-delivery-status.md:82`；`TODO\|FIXME\|XXX\|HACK` 在 `backend/src`、`features/data`、宿主、`engines`、`tools` 检索为空 | 生产多租户授权与性能待复测；其他“未开放”：`backend/src/ai/model-transport.ts:18`、`integrations/dsh-workbench/src/client.mjs:106` |
| 工程质量阻断（并行文档实测，非本清单实测） | 后端 typecheck 2 个 TS7006（`backend/tests/object-query.test.ts:55`、`backend/tests/object-query.test.ts:57`）致 CI `Source tests and builds` 红：`docs/discussions/2026-11-03-data-center-gap-analysis.md:158`；`data-metaontoos-main="DATA"` 出现两次（本清单已核对：`frontend/packages/workbench/src/features/data/DataPage.tsx:162`、`frontend/packages/workbench/src/features/data/DataCenterPage.tsx:43`） | 阻断发布；浏览器回归同样红：`docs/discussions/2026-11-03-data-center-gap-analysis.md:159` |

## 10 统计

| 指标 | 数值 | 依据 |
| --- | --- | --- |
| 数据层后端模块数 / 文件数 / 行数 | 6 / 48 / 4137（`backend/src` 合计 109 / 9135） | §1 逐目录统计 |
| 注册路由总数 / 数据层路由数 | 137 / 56 | §3；`@(Get\|Post\|Put\|Delete\|Patch)` 装饰器实测 137 |
| 迁移 SQL 总数 | 38（+1 `manifest.json`，38 条记录、8 个组、43 次组引用） | `backend/migrations/`、`backend/migrations/manifest.json:3` |
| 目标 schema 表数 / RLS FORCE | 37（data 14 / knowledge 7 / storage 1 / ontology 15）；37/37 = 100% FORCE | §4.2 逐表 `FORCE ROW LEVEL SECURITY` |
| 前端文件 / 面板 / 导航工作区 / 测试 | 24 文件（16 面板组件 + 2 状态样式 + 6 CSS/工具）；16 面板；6 导航（另有 1 个非导航 `mapping`）；15 文件 / 120 个 `test()` | `frontend/packages/workbench/src/features/data/`、§5.1–§5.3 |
| 后端数据层测试 / 宿主前缀 | 33 文件；4 个前缀（data-api / semantic-data-api / ontology-kernel-api / knowledge-api） | §8.1、§6 |

### 最值得补齐的 5 个代码级缺口

1. **知识评审链路无出口**：`extraction_runs`/`candidates`/`promotions` 在 `backend/src` 中零引用（`backend/migrations/0024_knowledge.sql:75`–`backend/migrations/0024_knowledge.sql:110`），控制器只有 5 条路由（`backend/src/knowledge/controller.ts:8`），抽取结果无法经 HTTP 完成人工评审与晋升。
2. **生产缺嵌入与 ANN**：本地已用 MiniLM 384 + HNSW 验证，但生产未配置嵌入，未配置时只能退化到字面量（`docs/operations/2026-11-02-delivery-status.md:36`、`docs/operations/2026-11-02-delivery-status.md:83`、`backend/src/knowledge/repository.ts:145`）。
3. **中文检索无语义**：`backend/migrations/0025_search.sql:6`–`backend/migrations/0025_search.sql:19` 自证 `tsvector` 对中文失效，只用 trigram + `LIKE`，缺分词、同义词与词干。
4. **列式快照被单一来源与缺失删除 API 卡住**：`backend/migrations/0034_columnar_snapshots.sql:12` 只允许 `asset`，`backend/src/data/controller.ts:18`–`backend/src/data/controller.ts:30` 无删除/重建，HTTP 数据集与映射结果进不了列式通路。
5. **六个工作区与设计口径不一致**：`frontend/packages/workbench/src/features/data/DataCenterPage.tsx:22`–`frontend/packages/workbench/src/features/data/DataCenterPage.tsx:24` 的导航为目录/接入/业务对象/待处理/运行/服务，“运算”无独立入口，只能从 `frontend/packages/workbench/src/features/data/DataPage.tsx:221`–`frontend/packages/workbench/src/features/data/DataPage.tsx:222` 进入。（**后续（2026-11-05，R4a）：** 已新增“数据运算”入口，提供只读列式快照列表、来源过滤与筛选/排序/聚合查询；计算定义与指标语义层仍缺。）
