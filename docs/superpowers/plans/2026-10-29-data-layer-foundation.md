# 数据层地基 Implementation Plan

> **For agentic workers:** 按阶段顺序执行。阶段 A 不改业务数据、可单独验收；阶段 B 需要停写窗口；阶段 C 按真实增长数据触发。

## 当前状态（2026-10-29 交接）

**A2 已实现并在本地环境验证通过（2026-10-29 复核）。**

| 验证项 | 结果 |
| --- | --- |
| `npx tsc --noEmit` | 通过（exit 0） |
| `npm run migrate:local` | 通过，RLS 与被限角色读写探针均正常 |
| `npm run migrate:shared` | 通过 |
| 约束状态 | `workspaces_shared_root_fk`，`convalidated = true`（本地无孤儿，0021 当场提升） |
| 删除语义 | 插入无根的 ontology 行 → `23503`；删除被引用根 → `23503` |
| 仓库测试 | `tests/repository.test.ts` + `tests/shared-repository.test.ts` 共 17 项全通过 |
| 空库重建 | 独立库按云端 `files` 顺序应用 24 个文件全部成功，43 张表，约束为 validated |
| 本地顺序 | 模拟 `0001 → 0020/0021 → 0002 → 0020/0021`：修复前空库**不会**建出外键，修复后建出且 validated；重放 `migrate:local` 无副作用 |

修复的缺口：`migrate-local.mjs` 在空库上先于 `metaontoos_shared` 存在，0020 的 `to_regclass` 守卫会静默跳过，外键此后不会被任何入口创建。已在 `migrate-shared.mjs` 中补上 0020/0021（紧接 `0002_shared.sql`），两个入口都幂等。这暴露的正是 A1 要解决的清单漂移问题。

尚未验证：真实 3103/3104 实例仍运行在 `148895b4`，未以 A2 代码重启；`ensureWorkspaceRoot` 的运行时路径仅由仓库测试覆盖，未做浏览器端验收。

**A3 已实现并在本地环境验证通过（2026-10-29）。** 12 个时间列由 `text` 转 `timestamptz`；`tsc` 通过，`migrate:shared` / `migrate:ai` 重复执行为幂等，`metaontoos_*` 下已无 `text` 类型的时间列。读路径 6 处按 `data/repository.ts` 既有约定归一为 ISO。详见下方 A3 的实施记录。

**A4 已实现并在本地环境验证通过（2026-10-29）。** 三张派生表的应用角色权限收敛为 `SELECT`/`INSERT`，`UPDATE`/`DELETE` 实测均报 `42501`，重建路径 14 项测试全通过。过程中发现本地库所有 recognition 表的授权都是空的（`migrate:recognition` 从未在该库跑过），0023 一并修复。详见下方 A4 的实施记录。

**阶段 A 四项（A1–A4）全部完成，均在本地环境验证（2026-10-30）。**

本轮改动：

| 文件 | 变更 |
| --- | --- |
| `backend/migrations/manifest.json` | 新增。唯一迁移清单：26 个文件按全局顺序排列，每项带 `groups` |
| `backend/scripts/migration-manifest.mjs` | 新增。`files` / `filesFor(...groups)` / `applyFiles` |
| `backend/scripts/migrate-{local,shared,identity,ai,recognition,data,personal-ai}.mjs` | 七个入口改为读清单，各自硬编码数组删除 |
| `backend/scripts/configure-ci.mjs` | 26 条 `unsafe(readFile(...))` 收敛为一行 `applyFiles(admin,files)` |
| `infra/tencent/migrate.mjs` | `files` 改为 manifest 再导出，不再是本文件字面量 |
| `infra/tencent/tests/test_migrations.py` | 改为比对 manifest 与目录，并断言云端跑器不得再持有自己的列表 |
| `backend/src/shared/workspace-root.ts` | 新增。`ensureWorkspaceRoot(execute, config)` 在调用方事务内创建共享根，返回是否本次创建 |
| `backend/src/ontology/repository.ts` | `ensureOntologyWorkspace` 改为先调 `ensureWorkspaceRoot`，再插 ontology 行 |
| `backend/migrations/0020_workspace_root_fk.sql` | 新增。`NOT VALID` 外键 + 缺失根计数 |
| `backend/migrations/0021_workspace_root_validate.sql` | 新增。无孤儿时才 `VALIDATE`，可重复执行 |
| `backend/migrations/0022_timestamps.sql` | 新增。12 个时间列 `text` → `timestamptz`，带 ISO 校验守卫 |
| `backend/migrations/0023_derived_tables_readonly.sql` | 新增。派生表收敛为 `SELECT`/`INSERT` |
| `backend/src/ai/schema.ts`、`backend/src/shared/schema.ts` | 时间列改为 `timestamp(...,{withTimezone:true,mode:'string'})` |
| `backend/src/ai/repository.ts`、`backend/src/shared/repository.ts` | 6 处读点按 `data/repository.ts` 约定归一为 ISO |

复核命令：

```
cd backend && npx tsc --noEmit
for s in local shared identity ai recognition data personal-ai; do npm run migrate:$s; done
node --test ../infra/tencent/tests/migrations.test.mjs
```

```bash
python -m pytest infra/tencent/tests/test_migrations.py -q
```

```sql
select conname, convalidated from pg_constraint where conname = 'workspaces_shared_root_fk';
```

`convalidated = true` 表示存量已全部有根。若显示 `false`，说明仍有孤儿：跑 0020 末尾那条计数查询定位，随后重跑 0021。

已知代价：`ensureWorkspaceRoot` 每次事务都执行一次 `INSERT ... ON CONFLICT DO NOTHING`。原 `ensureOntologyWorkspace` 本来同理，不是新模式；若同工作区并发下降，第一步优化是先查存在性再决定是否插入。

**A1 已完成：** 账本仍只有云端那一本（`metaontoos_deployment.migrations`），没有新建。做的是把散在七个入口的硬编码清单收敛成 `backend/migrations/manifest.json`，所有入口从它取顺序。详见下方 A1 的实施记录。

## 接下来

阶段 A 已完成。接下来是阶段 B：B1（原件外置到 Supabase Storage）→ B2（对象身份规则固化）→ B3（pgvector 与知识库契约）。阶段 B 需要停写窗口，开工前必须先有可验证备份。阶段 C 等真实增长数据触发。


**Goal:** 把数据层从"能跑"变成"可长期演进"：单一工作区根、结构变更可追踪、权威与派生分离、检索与图存储可整批重建。

**Architecture:** PostgreSQL 是唯一权威存储（工作区、身份、本体定义、业务记录）。图、向量、索引一律是派生数据，必须能整批重建、永不人工修改。所有结构变更走带账本的版本化迁移，所有表挂在同一个工作区根下。

**Tech Stack:** 现有 TypeScript / NestJS / Fastify / Drizzle / PostgreSQL 17.6 / Supabase。不新增业务运行依赖；`vector` 为 PostgreSQL 扩展。

**Spec:** ../specs/2026-10-29-data-layer-architecture.md；../discussions/2026-10-29-neo4j-full-migration-feasibility.md；../../adr/0017-neo4j-ontology-authority.md。

## 全局约束

- 不整体迁图数据库。图只承载派生与本体内核，业务事实留在 PostgreSQL。
- 不改 `shared.workspaces.state`、`objects.definition`、`ai.runs.record` 这类聚合快照的形状；领域代码整体依赖它。
- 阶段 A 必须可从空库一次重建；阶段 B 前必须有可验证备份。
- 任何迁移不得 `down -v`、不得删数据卷、不得重置角色密码。
- 桌面端口 3103/3104 与云端 56420/56422/56643 保持不变；验收使用独立库和独立端口。

## 阶段 A：结构修正（不动业务数据）

### A1 迁移账本

> **现状更正（2026-10-29）：账本已经存在，不要新建。**
> `infra/tencent/migrate.mjs` 已有 `metaontoos_deployment.migrations(name, sha256, applied_at)`，带校验和比对、"库比发布新就拒绝"保护和 advisory lock，且整体在一个事务里执行。本节原先"自研账本"的写法作废。
>
> 真正要做的是**把这一个跑器变成唯一的跑器**：目前迁移文件清单散在四处——`infra/tencent/migrate.mjs` 的 `files` 数组、`backend/scripts/configure-ci.mjs`、`backend/scripts/migrate-local.mjs`、`backend/scripts/migrate-data.mjs`。已发现的实际漂移：云端 `files` 和 CI 清单都缺 `0018`、`0019`，云端发布从未应用过这两张表。
>
> 改造顺序：① 把清单收敛成一个 `backend/migrations/manifest.json`；② 云端的 `applyMigrations` 改为读清单；③ 本地 `migrate-*.mjs` 内部转调同一函数；④ 保留各自的 advisory lock 编号，避免与云端 `763521491` 冲突。

> **实施记录（2026-10-30，已在本机验证）：**
> - 新增 `backend/migrations/manifest.json`：26 个文件按全局执行顺序排列，每项带 `groups`（`ontology` / `shared` / `identity` / `ai` / `recognition` / `data` / `application` / `personal_ai`）。跨 schema 的文件（`0020`/`0021`/`0022`）列在多个组里，由多个入口各跑一次，文件本身写成幂等。
> - 新增 `backend/scripts/migration-manifest.mjs`：`files`、`filesFor(...groups)`（保持全局顺序）、`applyFiles(runner,names)`。`runner` 只要有 `unsafe`，事务或客户端都行。
> - 六个本地入口 + CI 引导 + 云端跑器全部改为读清单，各自的清单数组删除。`ai-migration.mjs` 的两份重复列表合并为一份，`aiMigrationPlan` 直接过滤 `filesFor('ai')`。
> - `infra/tencent/migrate.mjs` 仍导出 `files`（供既有测试与发布脚本使用），但它现在是 manifest 的再导出，不再是本文件里的字面量。
> - advisory lock 编号按 ④ 原样保留，没有重排。`migrate-shared` 与 `migrate-identity` 仍共用 `672493012`，`migrate-data` 与 `migrate-personal-ai` 仍共用 `672493014`——共用只导致串行等待，不影响正确性，改动它需要同步本地与云端所有入口，不在本轮范围。
>
> **为什么不新增账本：** 云端 `applyMigrations` 已有 `metaontoos_deployment.migrations(name, sha256, applied_at)`，带校验和比对、"库比发布新就拒绝"、单事务、`763521491` advisory lock。缺的从来不是账本，是清单。本地入口不写账本这一点保持原样。

原自研账本方案作废，仅作历史保留：`metaontoos_schema.migrations` + `scripts/migrate.mjs` + 以 `version` 去重。它要解决的问题（版本可追踪）云端已经解决；剩下的清单漂移问题用 manifest 解决，不需要第二本账。

**验收：**

| 项 | 结果 |
| --- | --- |
| 清单覆盖 | `manifest.json` 与 `backend/migrations/*.sql` 全集一致，无重复、无缺项、每项都有 group |
| 无第二份清单 | 云端跑器源码里已无 `'NNNN_*.sql'` 字面量（`test_migrations.py` 断言） |
| 云端跑器行为 | `migrations.test.mjs` 两项通过：只补未登记项、历史校验和不符即拒绝 |
| 七个本地入口 | `local`/`shared`/`identity`/`ai`/`recognition`/`data`/`personal-ai` 全部通过，幂等重跑无副作用 |
| 分组等价性 | 各组文件集与原硬编码数组逐项一致（含 `data`+`application` 合并后的 `0014→0019` 顺序） |
| 空库重建 | 26 个文件从空库一次应用成功，43 张表，外键 validated，派生表 `SELECT` 有 / `UPDATE` 无 |
| `tsc` | 通过 |

**漂移防线：** `infra/tencent/tests/test_migrations.py` 从"比对云端源码里的字面量列表"改为"比对 manifest 与目录"，并新增两条断言：云端跑器不得再持有自己的列表、每个文件必须属于至少一个组。这类检查放在测试里而不是运行时，是因为清单是手工维护的边界数据，回归成本全部在新增迁移那一刻。

### A2 收敛工作区根

> **实施记录（2026-10-29，已在本机验证，见"当前状态"）：**
> - 新增 `backend/src/shared/workspace-root.ts`：`ensureWorkspaceRoot(execute, config)` 在调用方事务内创建共享根，返回是否由本次调用创建（用于决定是否写 bootstrap 历史）。
> - `ontology/repository.ts` 的 `ensureOntologyWorkspace` 先调它，再插 ontology 行，使启动顺序无关。
> - 新增 `0020_workspace_root_fk.sql`（`NOT VALID`，不扫存量、只约束新写）、`0021_workspace_root_validate.sql`（可重复执行、无孤儿时才真正 VALIDATE）。
> - `migrate-local.mjs` 的 RLS 探针改为先建共享根、清理时按外键顺序删除，否则加了外键后探针会失败。
> - `migrate-shared.mjs` 同样应用 0020/0021：空库上 shared 晚于 ontology 才创建，只有这里能把外键补上。
> - **原计划里"重写三套 RLS 策略的 EXISTS 子查询"取消**：外键一旦存在，ontology 行不可能脱离 shared 行存在，两个子查询等价，改策略只增风险。

现状（本阶段之前）：`metaontoos_ontology.workspaces` 与 `metaontoos_shared.workspaces` 互不相干，各自在 `ontology/repository.ts:30` 和 `shared/repository.ts:24` 首次使用时独立 bootstrap，靠应用层用同一个 `config.workspaceId` 写两行。

新增 `migrations/0020_workspace_root.sql`：

```sql
-- 1. 补齐缺失的 shared 行（只补 id/operator_id/revision/state 最小字段）
INSERT INTO metaontoos_shared.workspaces(id, operator_id, revision, state)
SELECT o.id, o.operator_id, o.revision, '{}'::jsonb
FROM metaontoos_ontology.workspaces o
ON CONFLICT (id) DO NOTHING;

-- 2. 单向外键：ontology 不得引用不存在的 shared 行
ALTER TABLE metaontoos_ontology.workspaces
  ADD CONSTRAINT workspaces_shared_root_fk
  FOREIGN KEY (id) REFERENCES metaontoos_shared.workspaces(id) ON DELETE RESTRICT;

-- 3. 统一 RLS 的 EXISTS 子查询指向 shared 根
--    （重建 metaontoos_ontology / metaontoos_data / metaontoos_application 的 workspace_scope 策略）
```

代码侧：`ontology/repository.ts` 的 bootstrap 改为先确认 shared 行存在，缺失时返回明确错误（`WORKSPACE_ROOT_MISSING`），不再静默创建孤立的 ontology 行。`shared/repository.ts` 的 bootstrap 顺序保持在最前。

删除语义明确写进文档：`ON DELETE RESTRICT` —— 有业务数据的工作区不允许删除；确需删除时先归档业务数据，再删 ontology 行，最后删 shared 行。

**验收：** 删除 shared 行被外键拒绝；插入指向不存在根的行被拒绝；跨工作区读写仍被 RLS 拦（复用 `migrate-local.mjs:28-36` 的探针方式）；AI 侧与数据侧用同一套隔离测试通过。

### A3 时间列统一为 timestamptz

> **实施记录（2026-10-29，已在本机验证）：**
> - 迁移文件是 `0022_timestamps.sql`——计划里写的 `0021` 已被 A2 的 `0021_workspace_root_validate.sql` 占用。
> - 实际转换 12 列，比计划多两个：`metaontoos_ai.employee_native_bindings.created_at/updated_at`。这张表不在任何迁移文件里，是本地库的孤立表（0 行），迁移里靠 `to_regclass` 守卫跳过不存在的库。
> - 迁移是循环 + 动态 SQL：只转换当前仍是 `text` 的列，所以可重复执行，也能在任何入口顺序下安全运行。转换前逐列校验存量值都带显式偏移，否则 `RAISE EXCEPTION 'timestamps_not_iso'` 整体回滚——`text::timestamptz` 对无偏移的墙上时间会静默当成 UTC，那比迁移失败更糟。
> - **读路径需要归一，这是计划里没写的成本。** drizzle 的 postgres-js 驱动把 OID 1184/1114/1082 等解析器替换成透传（`driver.js` 里的 `transparentParser`），所以 `timestamptz` 读回来是 PostgreSQL 文本格式 `2026-10-15 05:48:35.959614+00`，不是原来的 `2026-10-15T05:48:35.959614Z`。这会影响对外值：`AiResource.createdAt/updatedAt`、`AiVersion.at`、`runtimeEmployees().publishedAt`、运行事件 `at`、`SharedChange.at`。
> - 处理方式是沿用 `data/repository.ts` 的既有约定：列声明为 `timestamp(...,{withTimezone:true,mode:'string'})`，在视图边界用 `iso()` 归一成 ISO-8601 UTC。6 处读点各加一次，对外契约逐字节不变。写入仍传 ISO 字符串，PostgreSQL 直接解析。
> - 测试夹具里往这些列插字面量 `'test'`/`'fixture'` 的 5 处改为 `now()`，故意失败的意图不变。

**代价：** 读回时微秒被截断到毫秒（`new Date()` 精度）。现有写入全部是毫秒精度的 ISO 字符串，所以当前没有任何数据受影响；将来若有 `now()` 直写并依赖微秒，需要另设 `mode:'date'`。

**验收：** `information_schema.columns` 里 `metaontoos_*` 不存在 `text` 类型且列名以 `_at` 结尾的列——本地库复查为空集（12 列全部转换）。索引侧：`runs_updated (workspace_id,updated_at,id)` 与 `model_calls_resource_created (workspace_id,resource_id,created_at,id)` 原本就存在，转换后成为真正的 timestamptz btree；`explain` 显示范围条件落在 `Index Cond` 上（`Index Only Scan using runs_updated`）。

**顺带发现的库漂移：** 本地库有 45 张基表，迁移文件只创建 43 张。多出来的是 `metaontoos_ai.employee_native_bindings` 与 `metaontoos_ai.employee_native_events`，两者没有任何迁移或代码引用，是本地库的遗留表。A3 只转换了前者存在的时间列，没有删除它们——是否清理需要单独确认。

### A4 派生表禁写

```sql
REVOKE UPDATE, DELETE ON
  metaontoos_ontology.recognition_object_instances,
  metaontoos_ontology.recognition_instance_links,
  metaontoos_ontology.recognition_index_builds
FROM metaontoos_ontology_app;
```

派生数据只能整批重建：插入一个新 generation，读方取 `max(generation)`，旧 generation 保留。**删除旧 generation 是维护操作，由表属主执行**——这正是连 `DELETE` 一起收回的原因，应用自己不能抹掉一条投影。

> **实施记录（2026-10-29，已在本机验证）：**
> - 迁移文件 `0023_derived_tables_readonly.sql`。只写 `REVOKE UPDATE, DELETE` 是不够的：本地库实测这三张表连 `SELECT` 都没有，应用根本读不了。
> - 原因不在 0013 本身——`0013_recognition_instance_indexes.sql:60-61` 早就写了 `REVOKE ALL` + `GRANT SELECT,INSERT`。实测整个 `metaontoos_ontology` schema 里**所有 recognition 表的应用角色授权都是空的**（`recognition_adoptions`、`recognition_attachments`、`recognition_tasks` 等同样为 0），说明 `npm run migrate:recognition` 从未在这个本地库上跑过。`readLocalSources` 要读 `recognition_adoptions`，按当时的授权状态本地预览路径应当直接 42501。
> - 所以 0023 收敛到完整终态：`REVOKE UPDATE, DELETE` + `GRANT SELECT, INSERT`。在 0013 授权完好的库上，只有 `REVOKE` 产生变化；在漂移的库上它同时修复授权。文件可重复执行，`to_regclass` 守卫保留，表不存在时跳过。
> - 代码侧确认无需改动：`recognition/instance-index.ts` 全程只有 `insert ... on conflict do nothing` 和 `select max(generation)`，没有任何 `UPDATE`/`DELETE`。`tests/recognition-index.test.ts:50` 的清理用的是属主连接，不受影响。
> - 注册到 `migrate-recognition.mjs`（紧接 0013）、`configure-ci.mjs`、`infra/tencent/migrate.mjs`。

**验收：** 应用角色对三张表 `SELECT`/`INSERT` 允许，`UPDATE`/`DELETE` 均报 `42501`——本地实测三种语句逐个确认。重建流程仍可完成：`recognition-index.test.ts` + 两个 link 数据库测试共 14 项全通过。

**遗留：** 本地库的 recognition 授权漂移已由本次 `migrate:recognition` 修复，但云端是否同样漂移无法从本地判断，需在下次发布时确认。

## 阶段 B：数据搬迁（需要停写窗口）

### B1 原件外置到 Supabase Storage

存储层用 **Supabase Storage**（不另选方案）：私有 bucket，路径按 `{workspace_id}/{sha256}` 组织，配合 Storage 自身的访问策略。数据库侧新增 `metaontoos_storage.objects(sha256 text PRIMARY KEY, size bigint, content_type text, storage_key text, created_at timestamptz)`。

三步切换，不停业务：

1. 加列 `recognition_attachments.storage_key`，写入时双写（原件进 Storage，同时保留 `original`）。
2. 读路径优先读 Storage，回退读 `original`；观察一轮。
3. 全量搬迁完成并核对 sha256 后，`ALTER TABLE ... DROP COLUMN original`。

读路径涉及 `recognition/data-store.ts` 与 `data/file-store.ts`，两处都只读 `metadata`，需确认不触碰原始字节——这条尚未逐行核对，是本阶段第一个待办。

**验收：** 随机抽 100 个附件，对象存储取回的 sha256 与数据库记录一致；备份体积显著下降；`recognition_attachments` 不再有 `bytea` 列。

### B2 对象身份规则固化

现状：`createHash('sha256')` 分散在 `identity/service.ts`、`application/provider.ts`、`ontology-kernel/validation.ts`、`recognition/engine-adapter.ts`、`ontology/local-data-preview.ts`、`data/file-store.ts` 六处，`canonical()` 在 `application/provider.ts` 与 `ontology-kernel/validation.ts` 各有一份。

新增 `backend/src/shared/identity.ts`：

```ts
export const canonical = (value: unknown): string => /* 唯一实现 */;
export const objectKey = (workspace: string, typeId: string, businessKey: string): string =>
  createHash('sha256').update(canonical([workspace, typeId, businessKey])).digest('hex');
export const contentKey = (bytes: Buffer): string => createHash('sha256').update(bytes).digest('hex');
```

六处改为调用该模块。`canonical()` 的排序规则必须与现有实现逐字节一致，否则存量 `key_hash` 全部失配——先用现有数据做一轮回归比对再替换。

**验收：** 契约测试固定输入输出；用生产数据抽样重算 `key_hash`，与库中值 100% 一致；同一对象在本体侧与识别索引侧得到同一个 key。

### B3 向量与知识库契约（pgvector）

用 Supabase PostgreSQL 自带的 pgvector，不引入第二套向量库：

```sql
CREATE EXTENSION IF NOT EXISTS vector;
CREATE SCHEMA IF NOT EXISTS metaontoos_knowledge;
```

建七张空表（`documents`、`chunks`、`embeddings`、`citations`、`extraction_runs`、`candidates`、`promotions`），全部挂 `metaontoos_shared.workspaces` 并启用 RLS。`embeddings.vector(N)` 的 N 在启用前定死，列上同时带 `model`、`dimension`、`metric`、`chunking_version`、`index_version`。

**验收：** 空表不影响现有启动与健康检查；RLS 探针通过；插入一条测试向量并按余弦距离查询成功。

## 阶段 C：按真实增长触发

- `recognition_data_rows`、`ai.run_events`、`ai.model_calls` 按月 + `workspace_id` 分区。
- 保留策略用 **Supabase pg_cron** 调度，不自建定时任务进程：`run_events`、`model_calls`、`audit` 按 `at` 归档。
- 派生实例索引投影到 Neo4j 独立 namespace；GraphRAG 轻量版。

阶段 C 不在本批实施，触发条件是单表超过阈值或图查询成为主负载。

## 回滚

| 阶段 | 回滚方式 |
| --- | --- |
| A1 | 旧 `migrate-*.mjs` 保留可用；账本表独立，不影响业务表 |
| A2 | `DROP CONSTRAINT workspaces_shared_root_fk`；RLS 策略可整段重放旧文件 |
| A3 | 反向转换为 `text` 无损（ISO 字符串），但需重放旧 schema |
| A4 | 重新 `GRANT UPDATE, DELETE` |
| B1 | 双写期间原列仍在，删除前均可回退 |
| B2 | 代码可回退，但已写入的新 key 不可逆——故必须先做回归比对 |
| B3 | 空表，直接 `DROP SCHEMA` |

## 风险

1. **A2 改变锁序。** `ontology/repository.ts` 用 `for('update')` 锁 ontology 行；引入外键后写入要先校验 shared 行，可能产生新的等待关系。需在 A2 前跑一次并发写压测。
2. **B2 的 canonical 兼容性。** 排序规则差一个字段，存量身份就全错。必须先比对后替换，不能一次性切换。
3. **A3 的存量脏数据。** 不带时区偏移的字符串会在转换时报错或偏移错位，必须先巡检。
4. **阶段 B 需要停写窗口。** 原件搬迁期间上传必须暂停，需与使用方约定时间。

## 未验证

- `recognition/data-store.ts`、`data/file-store.ts` 的读路径是否触及原始字节（B1 前置）。
- A2 对现有 43 张表 RLS 策略的完整改动面，本稿只抽样核对 0014/0016/0005_ai/0017。
- 分区在真实数据量下的收益。
