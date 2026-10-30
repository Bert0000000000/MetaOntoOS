# 数据层建设方案：把不可逆的决策一次做对

日期：2026-10-29。版本：0.1。状态：**建议稿，未批准，未实施。**

范围：平台数据层（PostgreSQL 43 张表 / 7 个 schema，加上规划中的图存储与检索存储），并覆盖 AI 中心知识库与 GraphRAG 需要的前置条件。

## 0 「一次性做到位」的边界

数据层的决策分两类，判断标准只有一条：**改一次要不要停机搬数据。**

| 类别 | 特征 | 处理方式 |
| --- | --- | --- |
| 不可逆 | 改一次要重写表、搬历史、重建索引，且会波及所有领域代码 | 现在必须定，晚了成本指数上升 |
| 可逆 | 藏在接口后面，换实现不动数据 | 现在留缝，别锁死 |

这份方案只对第一类下结论。第二类明确写"暂不决定"，并把缝留在哪里写清楚——**现在把可逆决策提前锁死，本身就是一种错误的"到位"**。

## 1 现状核对

以下都可以直接在仓库复现。

| 项目 | 现状 | 位置 |
| --- | --- | --- |
| schema / 表 | 7 个 schema，43 张表 | `backend/migrations/`（19 个文件） |
| 租户隔离 | 全部表 `ENABLE`+`FORCE ROW LEVEL SECURITY`，策略读 `current_setting('metaontoos.workspace_id')`；另有逐表 `GRANT/REVOKE` | 各迁移文件 |
| 迁移机制 | 云端有账本；本地脚本按硬编码数组执行，靠 `IF NOT EXISTS` 幂等 | `infra/tencent/migrate.mjs`、`backend/scripts/migrate-*.mjs` |
| 迁移版本记录 | **云端有**：`metaontoos_deployment.migrations(name, sha256, applied_at)`，含校验和比对与降级保护；本地脚本不使用它 | `infra/tencent/migrate.mjs` |
| 文件名序号 | 存在重复前缀：`0005_ai` / `0005_personal_ai`、`0007_ai_models` / `0007_native_credentials`、`0015_data_integration` / `0015_object_state`；顺序实际由脚本数组决定 | `backend/migrations/` |
| 时间类型 | `identity` 用 `timestamptz`；`ai`、`shared.history` 用 `text` 存 `created_at` / `at` | `identity/schema.ts` vs `ai/schema.ts` |
| 二进制原件 | `recognition_attachments.original` 是 `bytea`，上限 8 MiB | `0004_recognition.sql` |
| 行式事实 | `recognition_data_rows.values` 是整行 jsonb 数组，按 `(workspace, dataset, sheet, row_index)` 主键 | `0010_recognition_data.sql` |
| 分区 | 无。`recognition_data_rows`、`run_events`、`model_calls` 都会无界增长 | 全仓库无 `PARTITION` |
| 向量 | 未启用。任何迁移里都没有 `CREATE EXTENSION vector` | `backend/migrations/` |
| 图存储 | `ontologyKernel` 未配置，语义接口返回 503；Neo4j 容器 384m heap / 1.5 CPU / 1.5 GB | `config.ts`、`infra/tencent/compose.yml` |

## 2 六项不可逆决策

### 2.1 收敛到单一的 workspace 根（优先级最高）

现在平台有**两个互不约束的工作区根**：

```
metaontoos_ontology.workspaces  ← ontology、recognition、data、application 全部 FK 到这里
metaontoos_shared.workspaces    ← shared、identity、ai 全部 FK 到这里（personal_ai 经 identity.accounts 间接指向）
```

两边的 RLS 策略各查各的根：`0014_data_assets.sql`、`0016_application.sql` 的 `EXISTS` 子查询查 `metaontoos_ontology.workspaces`；`0005_ai.sql` 查 `metaontoos_shared.workspaces`。两张表之间**没有任何外键或约束**，同步完全靠应用层用同一个 `config.workspaceId` 各写一行。

这和平台已经确立的"隔离由数据库保证、不靠约定"是矛盾的：隔离的最外一层恰恰还是约定。后果是具体的——两行之间没有外键，同步只能靠应用层用同一个 `config.workspaceId` 各写一行；一旦漂移，同一个 workspace id 在 AI 侧和数据侧会解析出不同状态，而且没有任何机制会发现。

更具体的不对称：数据侧的外键大多带 `ON DELETE CASCADE`（`0015_data_integration.sql`、`0015_object_state.sql`、`0017_data_mapping.sql`、`0016_application.sql` 都是）。删一行 `metaontoos_ontology.workspaces` 会把资产、集成运行、映射运行、应用提案全部级联清掉，但 `metaontoos_ai.resources`、`metaontoos_identity.sessions`、`metaontoos_personal_ai.configs` 毫发无损——它们挂在另一个根上。也就是说"删除工作区"这个动作，数据库层面从来没有被完整定义过。

**决定：`metaontoos_shared.workspaces` 作为唯一权威根**（身份与授权状态在那里），`metaontoos_ontology.workspaces` 降为从属——要么改成投影表并加指向 shared 的外键，要么整体并入后删除。所有 RLS 策略的 `EXISTS` 子查询统一指向同一个根。

这是整份方案里最贵、也最值得现在做的一项。现在只有 43 张表、单环境；等数据侧表都挂满数据再改，就是全库搬行。

### 2.2 迁移系统换成带账本的版本化迁移

账本已经存在，问题在分散。云端 `infra/tencent/migrate.mjs` 有完整的 `metaontoos_deployment.migrations(name, sha256, applied_at)`，会比对校验和、拒绝"库比发布新"、整体单事务、按 `763521491` 加锁。但本地 `backend/scripts/migrate-*.mjs` 各拿一个 advisory lock，按**硬编码数组**依次 `unsafe()` 执行 SQL，靠 `IF NOT EXISTS` 反复重跑，从不写账本。

由此产生三个后果：

1. **无法安全执行破坏性变更。** `ALTER`、删列、数据回填没有"只执行一次"的保证，重跑会失败或重复执行。
2. **无法判断库的版本。** 没有任何地方记录"这个库应用到了第几个迁移"，排障和回滚只能靠人工翻。
3. **顺序不可信。** 重复的 `0005`、`0007`、`0015` 前缀说明顺序不由文件名决定，而由 `migrate-data.mjs` 里的数组决定；`0016_application.sql` 甚至是由 data 脚本代跑的。加文件时漏改数组，迁移就静默跳过。

**决定：不新建账本，把已有跑器变成唯一跑器。** 迁移文件清单收敛成一份 `manifest.json`，云端 `applyMigrations` 读它，本地 `migrate-*.mjs` 内部转调同一函数。advisory lock 仍按入口分配以避免与云端 `763521491` 冲突（现在 `migrate-shared` 与 `migrate-identity` 共用 `672493012`，`migrate-data` 与 `migrate-personal-ai` 共用 `672493014`）。

已经发生的漂移就是这条的证据：云端 `files` 数组和 `configure-ci.mjs` 的清单都停在 `0017`，`0018`、`0019` 从未在云端应用过——四份清单各写各的，漏掉一个就静默跳过。

迁移账本本身也要现在建：等有生产数据再补，就得为存量环境人工构造历史。

### 2.3 平台对象身份统一

目前两种标识并存：本体侧用 `workspace_id + id`（另加 `key` 唯一），识别索引侧用 `sha256 key_hash`，数据集侧用内容摘要 `sha256` 当 id。

GraphRAG 的核心动作是"从文档里抽出实体，挂到已有对象上"。如果抽取侧和本体侧的身份生成规则不一致，反哺就永远对不上号，而且这种不一致会以"大量重复对象"的形式暴露，事后合并的成本极高。

**决定：** 现在把"平台对象身份"的生成规则固化成一处（分区键 + 类型 + 稳定业务键 → 确定性 hash），本体、识别索引、知识库抽取三处共用同一实现，并写进契约测试。身份规则改动要视为破坏性变更。

### 2.4 时间语义统一为 `timestamptz`

`identity` 用 `timestamptz`，`ai` 和 `shared.history` 用 `text` 存 ISO 字符串。混用的代价是：范围查询无法走索引（`text` 排序不等于时间排序，时区偏移混入字符串）、跨表 join 需要应用层转换、保留策略无法用 SQL 表达。

**决定：** 新增列一律 `timestamptz`；存量 `text` 时间列在 P0 内一次性转换并加 `CHECK`。现在 43 张表还改得动，之后每加一张表就多一笔债。

### 2.5 大对象移出主库

`recognition_attachments.original` 把原始文件当 `bytea` 存在主库，单行上限 8 MiB。这会同时恶化三件事：备份体积、WAL 增量、以及整库恢复时间——而恢复时间恰恰是数据层最不该被文件拖累的指标。另外也不支持断点续传和直接下载。

**决定：** 原件进 **Supabase Storage**（私有 bucket，按工作区分目录），主库只保留 `sha256`、大小、内容类型和对象引用。`recognition_attachments` 改成元数据表。不另选对象存储方案——`technology-stack.md:32` 已把 Supabase Storage 定为基线。

这一条越晚越贵，因为它随文件数量线性增长。

### 2.6 向量列型与维度一次定死

`pgvector` 的 `vector(N)` 里维度是**列类型的一部分**。改维度的操作是：加新列、重算全部嵌入、切索引、删旧列——数据量越大越不可能做。

**决定：** 启用 `vector` 扩展时就把嵌入模型、维度、距离度量固定下来，并让每张向量表都带 `model`、`dimension`、`chunking_version`、`index_version` 四个字段。目标架构 §6 已经要求"向量检索需记录嵌入模型、维度、距离度量、切分、来源和索引版本"，现在是把要求落成列。

## 3 可逆决策：留缝，不锁死

| 决策 | 为什么不现在定 | 缝留在哪 |
| --- | --- | --- |
| 图引擎（Neo4j / AGE / 纯 PG） | 已由 ADR 0017 定为 Neo4j，但生产验收未过 | `KernelStore` 接口已存在，换实现不动领域代码 |
| 向量引擎 | 定为 **Supabase PostgreSQL + pgvector**；只有实测证明召回或规模不足才另议 | 检索走独立适配器；向量属可重建派生数据，可随时重算 |
| 分区策略细节 | 分区分表可以后加，需要一次重写与锁表窗口 | 先把"哪些表无界增长"列清楚，表结构上预留 `workspace_id` 作分区键 |
| 保留策略与归档 | 需要真实增长数据才能定阈值 | `run_events`、`model_calls`、`audit` 加 `at` 索引，先保证能按时间删 |

## 4 为知识库与 GraphRAG 预留的契约

**决定：新建独立 schema `metaontoos_knowledge`，不塞进 `metaontoos_ai`。** 理由是知识库是跨域能力（数据中心的资产也要能被索引），放进 `ai` 会让 AI 中心变成数据侧的依赖。

即使功能还没做，这几张表现在就建，空着不花钱，但契约定下来之后不用改表：

| 表 | 作用 | 关键列 |
| --- | --- | --- |
| `documents` | 知识来源文档 | `source_kind`（upload / data_asset / external）、`source_ref`、`sha256`、`storage_ref` |
| `chunks` | 切分单元 | `document_id`、`ordinal`、`text`、`text_hash`、`chunking_version` |
| `embeddings` | 向量 | `chunk_id`、`vector(N)`、`model`、`dimension`、`metric`、`index_version` |
| `citations` | 引用定位 | `chunk_id`、目标对象或资产、偏移量 |
| `extraction_runs` | 抽取批次 | `pipeline`、`prompt_version`、`model`、`cost`、`status` |
| `candidates` | 实体／关系候选 | `kind`、`payload`、`confidence`、`status`（pending / confirmed / rejected） |
| `promotions` | 晋升回执 | `candidate_id`、晋升后的权威标识、`receipt` |

最后三张是"反哺语义层"的全部机制。LLM 抽取的结果**不能直写本体权威**——ADR 0017 第 1 条要求所有写入入口实施平台语义校验，而抽取是概率性的。所以链路必须是：抽取进 `candidates` → 同号检测 → 人工或规则确认 → `promotions` 留下回执 → 才写图权威。这条链路现在定，比以后补容易得多。

## 5 隔离模型的统一

平台现在的隔离质量很高：RLS 强制、逐表最小权限、`migrate-local.mjs` 还会真的插一行、换个 workspace 读、断言读不到。这套做法要推广到新增的三类存储，不能只在 PG 上成立：

- **派生 schema** 同样启用 RLS，且额外禁止应用角色 `UPDATE`/`DELETE`（派生数据只能整批重建，不能手改）。
- **知识库表**同样挂在 workspace 根下，向量索引必须在 RLS 之下，避免"索引把无权内容编码后提供给受限用户"（目标架构 §6 的明确要求）。
- **Neo4j** 没有 RLS。授权只能靠查询构造器强制注入 workspace 谓词，不能靠"记得加"。这条要作为 GraphRAG 上线的前置门槛，和 ADR 0017 第 5 条一致。

## 5.5 Supabase 使用边界

用户口径（2026-10-29）：**能用 Supabase 的，就用 Supabase，不另起一套。**

准确的执行方式：需要某项能力时，默认采用 Supabase 的实现；只有实测证明它不满足，才换别的。**不是现在把所有服务都打开**——没有真实用例的保持关闭，但一旦需要，装的就是它，不自研替代。

| 能力 | 需求状态 | 结论 | 依据 |
| --- | --- | --- | --- |
| PostgreSQL | 已用 | Supabase PostgreSQL 17.6 | 主存储，43 张表 |
| Auth / 会话 | 已用 | Supabase Auth（GoTrue） | `identity/provider.ts` 直连 `/auth/v1/` |
| 行级隔离 | 已用 | RLS + `set_config` 工作区上下文 | 全部表 `ENABLE`+`FORCE` |
| 文件对象 | 有需求，未落实 | **Supabase Storage**（私有 bucket） | `technology-stack.md:32` 基线采用 |
| 向量检索 | 有需求，未启用的 | **pgvector**（Supabase 自带） | `technology-stack.md:34` |
| 定时任务 | 有需求，未落实 | **pg_cron** | 替代自建归档任务 |
| 实时通知 | 需求弱 | 用到时用 Supabase Realtime | 长任务进度是合适场景 |
| 迁移机制 | 有需求 | 优先 **Supabase CLI migrations**；前置是 `config.toml` 入仓 | 见 §2.2 |
| PostgREST | **无适用需求** | **不用作业务入口** | 见下 |
| Edge Functions | 无需求 | 不用 | 业务后端在 NestJS |
| Studio / imgproxy / postgres-meta | 技术工具 | 仅本地，不进业务路径 | `data-center-database-design.md:134` |

**为什么 PostgREST 是唯一明确的例外。** 它假设浏览器拿 JWT 直连按表取数，而本平台的隔离靠服务端在事务内 `set_config('metaontoos.workspace_id')`，权限判定靠 `evaluateAccess` 读已发布的 Shared 状态（成员、角色、会话时效、主体类型），写路径还需要工作区行锁 + revision CAS + 历史快照同一事务完成。这四件事 PostgREST 都做不到；硬要支持，等于把领域逻辑翻译成 PL/pgSQL 并在两份代码里维护，风险大于收益。它将来可能以"只读视图 + 独立 RLS 策略"的形式出现，但不作为业务写入口。

**与旧表述的关系。** 目标架构 §T4 写的是"不因 Supabase 已存在就默认 pgvector"，`2026-10-21-ontology-first-database-design.md` 又写"Supabase 只是可选封装"。那两处是在"不以兼容现状为前提"的阶段写的，用于防止沿用现状代替选型。本次口径不同：**能力选型已经定了用 Supabase，防的是重复造轮子，不是防沿用。** 两者可以并存——T4 仍然约束"不要因为装了就用"，本段约束"要用就用它的"。发生冲突时，数据层决策以本节为准。

## 6 分期与验收

### P0（建议 1–2 周）不可逆项一次清零

1. workspace 根收敛到 `metaontoos_shared.workspaces`，统一 RLS 策略的 `EXISTS` 子查询。
2. 把迁移清单收敛成一份 manifest，本地脚本转调云端已有的跑器（账本、校验和、"库比发布新就拒绝"都已具备）。
3. `text` 时间列统一转换为 `timestamptz`。
4. `recognition_attachments` 原件外置到对象存储。
5. `CREATE EXTENSION vector`，建 `metaontoos_knowledge` 与第 4 节的七张表（空表）。
6. 固化平台对象身份生成规则，加契约测试。

**验收：** 迁移可从空库一次重建到当前结构；workspace 隔离在数据侧与 AI 侧用同一套测试通过；原件不再进入主库；`\d+` 里不存在 `text` 时间列；身份规则有单测固定。

### P1（建议 3–4 周）增长面

7. `recognition_data_rows`、`run_events`、`model_calls` 按月分区（以 `workspace_id` 为分区键之一）。
8. 保留策略与归档任务。
9. 候选／晋升链路打通 API 与前端。

**验收：** 单表千万行下分页与计数不退化为全表扫描；归档可演练；候选晋升有回执可查。

### P2（按需）派生与图

10. 派生实例索引投影到 Neo4j 独立 namespace。
11. GraphRAG 轻量版：实体关系抽取 + 向量召回 + 图扩展。

**验收：** 见迁移评估文档的五条门槛；另加"图检索结果的授权与 PG 侧一致"。

## 7 现在明确不建议做

- **不整体迁图数据库。** 理由与三条硬阻塞见 `docs/discussions/2026-10-29-neo4j-full-migration-feasibility.md`。
- **不把 JSONB 聚合快照拆成宽表。** `shared.workspaces.state`、`objects.definition`、`ai.runs.record` 这类"一聚合一文档"的写法有 `revision` + `FOR UPDATE` 保证并发正确，领域代码整体依赖这个形状，拆开的收益不明确、风险很大。需要按成员查询时加投影表，不动主形状。
- **不现在引入第二套向量库。** pgvector 未启用时就讨论 Qdrant 是过早优化。
- **不为了"一次到位"提前锁死图引擎、向量引擎。** 这两项是可逆的。

## 8 未验证事项

- 分区分表在真实数据量下的收益没有实测。
- 原件外置后，解析管线的读路径改造量未评估（`file-store.ts`、`recognition/data-store.ts` 都读 `metadata`，需确认是否触碰原始字节）。
- workspace 根收敛对现有 RLS 策略的改动面需要逐条核对，本稿只做了抽样确认（0014、0016、0005_ai、0017）。

## 9 参考

- [目标架构：本体优先的数据库设计](../superpowers/specs/2026-10-21-ontology-first-database-design.md)
- [ADR 0017：采用 Neo4j 承载本体权威存储](../adr/0017-neo4j-ontology-authority.md)
- [Neo4j 整体迁移可行性评估](../discussions/2026-10-29-neo4j-full-migration-feasibility.md)
- [技术栈](../architecture/technology-stack.md)
