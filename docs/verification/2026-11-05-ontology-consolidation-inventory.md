# 本体中心收敛 Phase 0 盘点：旧数据 / 语义内核 / 深链接（2026-11-05）

> 性质：**只读盘点**，不含任何写入、迁移或代码修改。上游任务书：
> `docs/superpowers/plans/2026-11-05-ontology-center-consolidation.md`（下称“交接计划”）。
> 决策答案见交接计划 §2 的 2026-11-05 决策记录；Phase 1–4 详细计划与迁移 dry-run 设计见
> `docs/superpowers/plans/2026-11-05-ontology-consolidation-phase1-4.md`。

## 0 环境、口径与只读证明

| 项 | 值 / 证据 |
| --- | --- |
| 仓库基线 | `main@e73603e7`（含既有建模空白热修 #39）；Phase 0 工作在分支 `docs/ontology-consolidation-phase0` |
| 固定实例运行版本 | `4189d2b8`（`npm run dev:status`：source e73603e7 / running 4189d2b8，API/平台 running=true） |
| PostgreSQL | 运行配置 `databaseUrl` 指向的固定实例（`127.0.0.1:<运行配置端口>/postgres`）；只读盘点使用 `backend/.local/migration-admin.json` 的管理角色，仅执行 SELECT |
| Neo4j 语义内核 | 运行配置 `D:/Hermes/Runtime/MetaOntoOS/development/backend-config.json → ontologyKernel`（origin/namespace/workspaceId 均由此读取，**本文不固化端口**）；namespace `metaontoos_local`，workspace `local-ontology` |
| 只读证明（PG） | 连接 `connection:{default_transaction_read_only:'on'}`，会话 `transaction_read_only=on`；盘点脚本全部 71 条语句为 SELECT/WITH；未执行 INSERT/UPDATE/DELETE/DDL、未运行 migrate/`.local/scratch-db2.mjs` |
| 只读证明（内核） | Query API v2：`POST /tx`（202）→ 仅 MATCH/RETURN → `DELETE /tx/{id}` 回滚（200）→ 同 tx 再探测 404；**未 commit**；回滚后独立快照（lockVersion/修订数/对象数/对象修订数/操作数）与盘点快照逐项一致 |
| 复跑脚本（本机 `.local/`，已被 `.gitignore` 忽略） | `.local/phase0/pg/inventory.mjs`、`.local/phase0/kernel/inventory.mjs`、`.local/phase0/links/inventory.md`、`.local/phase0/mapping/analysis.md`；复跑命令均在本文各节给出 |
| 时间 | 2026-11-05 22:24–23:05（Asia/Shanghai） |

工作树备注：发现非本任务产出的未跟踪文件 `backend/scripts/rehearse-g5-models.ts`；本轮所有盘点均未触碰、未提交。

## 1 结论摘要

### 1.1 三份盘点合计

| 对象 | 结果 |
| --- | --- |
| 旧建模 PostgreSQL | schema `metaontoos_ontology`：**15 表 / 97 列 / 14,432 行**；43 个 workspace（local-ontology 1 + test-* 34 + probe-* 7 + 空 shared-development 1） |
| 当前旧模型工作区 `local-ontology` | `revision 22`（快照内 revision 22，updatedAt `2026-10-26T02:39:14.803Z`，43,823 B）：对象 **33**、关系 **38**、语义 **10**、release **3**；草稿 **13**、`model_history` **23** 修订 |
| 语义内核 | `local-ontology@22`：draft revision 22、**published revision 23 且为 active**，digest `d4c5652b82eb8286…`；活动定义含对象类型 **33**、关系类型 **38**、角色 **76**、属性 **211**；对象实例 **2**（全部属于另一个验收模型，不属于 local-ontology） |
| 旧模型→内核桥 | `model_sync_intents` 41 行；**local-ontology revision 22 已 `applied`**（attempts=4，digest `d4c5652b82eb8286…`，2026-11-01T15:31:44Z）；其余 39 条 pending 全为 test-*/probe-* 残留 |
| 深链接 / 退役影响面 | 深链接与导航入口 **11**；旧页入口 **9**；旧页子页/页签 **15** + 抽屉/模态 **7**；后端旧路由 **33**（写 21 / 读 12）；宿主白名单 **16** pattern（覆盖 30/33，缺 3 条识别写路由）；受影响测试文件 **33**（必改 11 node:test + 9 浏览器脚本 + 13 后端 HTTP），另 17 个待复核 |
| 字段映射 | 旧模型显式声明字段 167：可直接映射 **58** / 需转换 **8** / 不可映射 **101**（扩展键随 `sections.source` 原文保留） |

### 1.2 三个必须先知道的结论

1. **旧模型已经在内核里了，但旧 UI 打不开它。** `local-ontology@22` 的完整定义（185,203 字符 JSON）已镜像并发布为 active；后端 `saveModel`/`readModel` 接受并原样保留 `sections`，但**前端内核工作区的响应校验只接受 4 个顶层键**（`model-contract-validation.ts:19-24` 的精确 `shape`），带 `sections` 的定义会被判为无效；保存预检还有 64 KiB 上限（`model-contract-validation.ts:52-55`），而当前定义约 185 KiB。→ Phase 1 第一优先级。
2. **两套 UI 的版本口径不同，且已经不共享“当前版本”语义。** 旧建模镜像把内核 `version` 固定为 `String(PG revision)`（`backend/src/ontology/repository.ts:69,245`）；内核工作区让用户自由输入模型标识/版本标识并“复制到新版本”（`workspace-state.ts:9,49`）。旧页按 `version=String(当前 revision)` 读，内核工作区发布另一个版本后旧页/图表工具会读到旧版本。→ 单一入口必须同时收敛版本口径。
3. **数据中心/应用中心/AI 工具仍有旧读依赖，不能先关读接口。** 图表与对象查询 AI 工具、首页星图、应用中心提案、数据中心血缘分别读 `GET /api/ontology/model`、`POST /api/ontology/modeling/preview`、`POST /api/ontology/objects/query`、`POST /api/ontology/lineage`；应用中心还直接读 PG `workspaces.snapshot`（内核模式下该列在 I1c 后已冻结）。→ Phase 1 先迁移读源，Phase 3 才拆页面/关写。

## 2 旧建模 PostgreSQL 盘点（只读）

### 2.1 schema 表 / 列 / 行数

```sql
select t.table_name,
       (select count(*)::int from information_schema.columns c
         where c.table_schema='metaontoos_ontology' and c.table_name=t.table_name) as column_count
  from information_schema.tables t
 where t.table_schema='metaontoos_ontology' and t.table_type='BASE TABLE'
 order by t.table_name;
```

| 表 | 行数 | 列数 | 说明 |
| --- | ---: | ---: | --- |
| `workspaces` | 43 | 4 | 主键 id / operator_id / revision（CAS 锚点）/ snapshot(jsonb) |
| `drafts` | 41 | 6 | 对象创建草稿（4 步流程） |
| `draft_history` | 168 | 4 | 草稿修订历史 |
| `model_history` | 103 | 3 | 整模型修订快照（0..22） |
| `objects` | 57 | 8 | 旧对象目录表；local-ontology 33 行，id 集合与快照一致 |
| `model_sync_intents` | 41 | 9 | 旧模型→内核发件箱（status/attempts/payload/digest/applied_at） |
| `recognition_tasks` | 14 | 6 | 文档识别任务 |
| `recognition_adoptions` | 11 | 5 | 采纳结果（含快照） |
| `recognition_attachments` | 14 | 5 | 附件元数据（sha256/storage_key） |
| `recognition_data_sets` | 111 | 5 | 解析数据集 |
| `recognition_data_rows` | 13,719 | 6 | 解析数据行 |
| `recognition_data_aliases` | 110 | 3 | 数据集别名 |
| `recognition_index_builds` / `recognition_object_instances` / `recognition_instance_links` | 0 | 11 | 识别实例/索引三表全库 0 行（未启用） |

所有 15 张表启用了 `FORCE ROW LEVEL SECURITY` 与 `workspace_scope` policy；管理角色因 `bypassrls` 可读全量，这是本次允许的只读口径。其余 1,4 万行中 34 个 test-* / 7 个 probe-* workspace 为真库测试残留，迁移范围只认 `local-ontology`。

### 2.2 local-ontology 快照（revision 22）

```sql
select w.id, w.revision, w.snapshot->>'revision' as snap_revision,
       jsonb_array_length(w.snapshot->'model'->'working'->'objects') as objects,
       jsonb_array_length(w.snapshot->'model'->'working'->'relations') as relations,
       jsonb_array_length(w.snapshot->'model'->'releases') as releases,
       jsonb_array_length(w.snapshot->'model'->'semantics'->'items') as semantics
  from metaontoos_ontology.workspaces w where w.id='local-ontology';
```

| 分区 | 数量 | 备注 |
| --- | ---: | --- |
| `working.objects` | 33 | 属性合计 211；含语义引用对象 4；有父对象 5；悬空关系端点 0、悬空语义引用 0 |
| `working.relations` | 38 | from/to 均指向已存在对象；cardinality 均为 `1:n`/`n:1`/`n:n` 一类旧枚举 |
| `working.actions` | 1 | 旧动作定义 |
| `working.flows` | 1 | 旧编排定义 |
| `working.bindings` | 35 | 旧来源绑定（含 local-file 资产绑定） |
| `working.rules` / `identityRules` / `valueRules` | 3 / 3 / 9 | 旧规则分区 |
| `working.measures` | **键不存在** | 旧快照 schema 早于 measures；迁移按空数组处理 |
| `semantics.items` | 10 | 已发布 6 项（各 1 个 1.0 版本）+ 仅草稿 4 项 |
| `releases` | 3 | 对象级 2（`v1.0`→`poc_material`、`1.0.0`→`demo_equipment_6e899ccb`）+ 旧整模型 simulated 历史 1（`1.0`，无 objectId） |
| `sources` | 5 | 旧来源目录（迁移随 `sections.source` 原样保留） |

### 2.3 草稿 / 历史修订

| 项 | 数量 | 说明 |
| --- | ---: | --- |
| `drafts` | 13 | draft=8、completed=4、removed=1；均为 4 步对象创建草稿，**不是**模型 `working.objects` 的一部分 |
| `draft_history` | 56 行 / 13 个草稿 id | 每草稿 revision 0..8 |
| `model_history` | 23 个修订（0..22） | rev13 对象 9→33（一次性导入 POC 对象）；rev18→19 relations 34→38、semantics 9→10；rev22 releases 2→3 |

### 2.4 识别数据（local-ontology）

| 表 | 数量 | 说明 |
| --- | ---: | --- |
| `recognition_tasks` | 6 | 4 个已完成任务（3 ready + 1 failed），2 个 parsed（2026-11-01） |
| `recognition_attachments` | 6 | 原始附件 sha256：`88bf88f0…`×5、`27daa3d5…`×1；storage_key 均存在 |
| `recognition_data_sets` / `data_rows` / `data_aliases` | 103 / 13,571 / 102 | 120 个 dataset-sheet 组；最大 sheet 9,980 行 |
| `recognition_adoptions` | 4 | 采纳结果携带完整旧模型 snapshot（rev 12/13/18/19），candidateIds 合计 65 个 |
| 识别→模型引用 | `task.targetModelRevision`（12/13/18/19/22/22）+ 采纳时 snapshot | candidateIds **不是** `objects` 表外键（65 个直接命中 0），迁移/归档只能按 candidate-id 规则或快照对齐 |

### 2.5 旧模型→内核发布桥现状

```sql
select status, count(*)::int, count(payload)::int as with_payload, count(digest)::int as with_digest
  from metaontoos_ontology.model_sync_intents group by status;
```

| 状态 | 行数 | 带 payload | 带 digest |
| --- | ---: | ---: | ---: |
| applied | 2 | 0 | 2 |
| pending | 39 | 1（probe-i3 残留） | 1 |

- `local-ontology` 只有 1 条：`revision=22, status=applied, attempts=4, digest=d4c5652b82eb8286…, applied_at=2026-11-01T15:31:44Z`。
- 代码依据：`backend/src/ontology/repository.ts:57-109`（`ensureModelMirror`/`flushModelSync`，outbox→内核 `saveModel(draft)`）、`:110-124`（`reconcileModelSync` 以 digest 对账）。
- 结论：**本地旧模型当前修订已镜像到内核 `local-ontology@22` 的 draft 修订 22**，随后被显式发布为修订 23（见 §3）。迁移工具在本地更多是“确认/补齐”，不是首次搬运。

### 2.6 图表是否有旧数据

- 全库（所有 schema）无 `chart` 命名表/列；`workspaces.snapshot` 文本中 `chart`/`图表` 命中 0。
- 代码证据：图表是 Agent 工具输出契约（`frontend/packages/workbench/src/contracts/agent-chart.mjs`），由 `ontologyChart()` 从一次已授权模型快照实时计算（`source.kind='ontology-model'`、记录 revision/readAt），不落库；`integrations/dsh-workbench/src/metaontoos-chart-host.mjs` 计算后交给聊天卡片渲染；`chart-object-detail.mjs` 按 `objectId` 从同一快照构建只读详情。
- 结论：**没有图表数据需要迁移**；需要处理的是图表工具的旧读源与 `#ontology-object=` 深链接。

## 3 语义内核（Neo4j）盘点

### 3.1 模型 / 修订 / active（namespace `metaontoos_local`，workspace `local-ontology`）

```cypher
MATCH (m:OntoKernelModel {namespace:$ns, workspaceId:$ws})
RETURN m.modelId, m.version, m.currentRevision;
MATCH (r:OntoKernelModelRevision {namespace:$ns, workspaceId:$ws})
RETURN r.modelId, r.version, r.revision, r.status, r.digest;
MATCH (a:OntoKernelActiveModel {namespace:$ns, workspaceId:$ws})
RETURN a.modelId, a.version, a.digest;
```

| modelId | version | 修订 | 状态 | digest(前 12) |
| --- | --- | --- | --- | --- |
| `local-ontology` | `22` | 22 | draft | `d4c5652b82eb` |
| `local-ontology` | `22` | **23** | **published（active）** | `d4c5652b82eb` |
| `本地初始化验收_20261026` | `1` | 1 / 2 | draft / published（独立 active） | `94089d0f51fe` |

- 工作区 `lockVersion`（即内核 dataRevision 口径）= **11**（`backend/src/ontology-kernel/neo4j/store.ts:31-34`）。
- 同一模型版本的 draft 与 published 修订 digest 相同：发布只改 status/revision，不改定义（`backend/src/ontology-kernel/service.ts:60-69`）。
- `canonicalDigest(definition)` = 键排序 canonical JSON 的 SHA-256（`backend/src/ontology-kernel/validation.ts:14-36`）；实测 local-ontology 两条修订 digest 复算一致（2/2）。

### 3.2 活动已发布定义内容（local-ontology v22 rev23）

| 项 | 数量 |
| --- | ---: |
| 对象类型 / 关系类型 / 角色 / 对象属性 / 关系属性 | 33 / 38 / 76 / 211 / 0 |
| 属性 kind 分布 | string 129、number 48、date 31、enum 3 |
| required 分布 | required 8 / optional 203 |
| `sections` 顶层键 | `source`、`snapshot` |
| `sections.source.working` | objects 33、relations 38、actions 1、flows 1、bindings 35、rules 3、identityRules 3、valueRules 9（无 measures 键） |
| `sections.source` 其他 | sources 5、semantics 10、releases 3、schemaVersion 2 |
| 定义↔图节点一致性 | 33/33 类型、38/38 关系、211/211 属性一致 |
| 实例 | 对象 2、对象修订 4、关系 0、关系修订 0、participant 0；**这 2 个对象属于验收模型，不属于 local-ontology** |
| 操作标记 | 5 条（saveModel 1、publishModel 2、materializeObjects 2），principal 均 `local-operator`；含 `publish-model:local-ontology:22` |

结论：内核活动定义已**逐字携带整个旧模型快照**（`sections.source`，`backend/src/ontology-kernel/model-projection.ts:85-103`），包括 actions/flows/bindings/rules/semantics/releases 原文；typed core 只是供图查询的派生视图。迁移不需要“重建”这些分区，而是保证它们随定义往返、可被单一工作区编辑与发布。

### 3.3 与交接计划 §1 的差异（更正）

| 交接计划 §1 声明 | 实测 | 结论 |
| --- | --- | --- |
| `local-ontology v22` 已发布/当前生效 | v22 修订 23 published 且 active，digest `d4c5652b82eb…` | ✅ 一致 |
| `OntoKernelObject` **19 个** | 当前 workspace **2 个**（全图所有 namespace/workspace 合计才是 19，含 conformance/dual-write 等测试残留） | ❌ 更正：本 workspace 2 个，且不属于 local-ontology |
| PG 快照含 33 对象 / semantics 10 | 确认；但 semantics = 已发布 6 + 仅草稿 4 | ⚠️ 细化 |
| 对象级 release（v1.0.0 等） | 3 条 release = 2 对象级 + 1 旧整模型 simulated | ⚠️ 细化 |
| 旧页草稿不发布则下游不可见 | 仍成立；旧模型→内核桥已把当前修订镜像并发布 | ⚠️ 补充：当前修订已发布，草稿箱（13 条对象创建草稿）仍独立 |

## 4 深链接 / 旧页入口 / 旧写入路径盘点

> 全量证据：`.local/phase0/links/inventory.md`（335 行，逐条 file:line + grep 命令清单）。本节给结论与 Phase 3 需要的映射面。

### 4.1 深链接与导航入口（11 条）

| ID | 入口 | 生产者 | 当前落点 | Phase 3 归属建议 |
| --- | --- | --- | --- | --- |
| DL-01 | `#ontology-recognition=<taskId>` | `integrations/dsh-workbench/src/recognition-native.mjs:6`（工具结果 :51-56）；Agent 预设要求原样复制 | 宿主 `selectPanel('metaontoos-center-ONTO')`（`recognition-navigation.mjs:5`）→ 旧页识别审核 | 数据中心「数据接入/识别」新 hash（如 `#data-recognition=`），宿主改选 DATA；新页就绪前先落旧页只读归档，禁止死链 |
| DL-02 | `#ontology-object=<objectId>` | `frontend/.../contracts/agent-chart.mjs:73`（**当前无生产调用方**） | 宿主 `agent-chart-navigation.mjs:4` → ONTO 面板 → 旧页对象概览 | 取消旧页消费；重定向本体模型对象类型详情或数据中心「业务对象」；旧 objectId→内核 typeId 需映射，找不到显示“已归档” |
| DL-03 | `#application-proposal=<uuid>` | 应用中心 | APP 面板 | 不属本体，重构 observer 时勿误伤 |
| DL-04 | `#shared-policies` | 应用中心引导 | SHARED 面板 | 同上 |
| DL-05 | postMessage `metaontoos:orbit-manage` → ONTO | 首页星图 `docs/prototypes/orbit/orbit.js:198` | 本体中心默认 model tab | 保留；默认 tab 变为唯一模型工作区 |
| DL-06 | `metaontoos-center-ONTO` | `client.mjs:123,126,133`；实现 `client.tsx:272` | 本体中心唯一主入口 | 保留；内部不再有 “本体模型/既有建模” 双 tab |
| DL-07..10 | `metaontoos-center-DATA/-AI/-APP/-SHARED` | `client.mjs:120-157` | 其他中心 | 识别迁移目标在 DATA |
| DL-11 | `metaontoos-home` / `-website` / `selectPanel(null)` | `client.tsx:74-75` | 复位/官网 | 不属旧建模，删除 tab 后首页跳转仍要落模型工作区 |

图表两段链路（补充）：

- **渲染段**：`agent-chart.mjs:8,16-34,61-72` 解析 `meta.metaontoosChart`；工具在 `metaontoos-chart-host.mjs:49,63-68` 注册；聊天卡片由 `metaontoos-charts.tsx:244-247` 注入。
- **点击段**：当前产品已改为 `openChartObject()` → `shell.overlay` 抽屉（`metaontoos-charts.tsx:80,97-152,244-247`），**不再写 hash、不切主面板**；抽屉数据来自 `client.tsx:172` 注入的旧 `loadSnapshot`（`GET /api/ontology/model`）与 `preview`（`POST /api/ontology/modeling/preview`），并强依赖旧 `OntologySnapshot` 形状（`chart-object-detail.mjs:41-111`）。
- 旧 `#ontology-object=` 仍被 `OntologyCenterPage.tsx:8` 与 `OntologyPage.tsx:72` **双消费**，但当前已无生产写入方；风险只在历史聊天记录/书签/文档链接。

### 4.2 旧页入口与内部结构

- `OntologyCenterPage`（`OntologyCenterPage.tsx:10-14`）是唯一挂载点：两 tab「本体模型 / 既有建模」；`legacyLink()`（`:8`）命中两种旧 hash 时默认 legacy tab；`legacyOpened` 懒挂载旧页。无 hash → model tab。
- legacy 子树唯一产品挂载：`integrations/dsh-workbench/src/client.tsx:264`（`ApplicationCapabilityContext.Provider` 只包 ONTO 页）。
- 旧页内部：6 个业务导航页（对象目录、本体图谱、语义与口径、动作与编排、数据源绑定、版本与发布）+ 9 个对象页签 + 7 类抽屉/模态（新建对象 4 步、草稿箱、对象/属性编辑、编辑恢复、删除核对、文档识别审核、发布核对）。
- 旧页已有 `readonly` prop（`OntologyPage.tsx:48`）与编辑态标记（`:236`），可直接作为归档模式基础。

### 4.3 后端旧路由（33 条：写 21 / 读 12）

- 旧建模控制器 `@Controller('api/ontology')`：`backend/src/app.ts:197-244`（20 条）。
- 旧识别控制器 `@Controller('api/ontology/recognition')`：`app.ts:245-260`（13 条）。
- 写入口（21 条）包括：`POST /api/ontology/model/publish`、`POST /api/ontology/modeling/command`、`PUT /api/ontology/model`、`POST /api/ontology/import`、全部 drafts 写、识别 create/remove-file/indexes/index-suggestions/draft/prepare/analyze/start/candidates/cancel/adopt。
- 宿主白名单（`integrations/dsh-workbench/src/ontology-api-host.mjs:8-21`）：16 pattern，覆盖 30/33；**缺 3 条识别写路由**（`remove file`、`indexes`、`index-suggestions`），即 UI 的“移除识别文件/构建关系索引/建议索引”当前经宿主必 404——退役前需明确补齐或确认有意关闭。
- 前端旧 service 4 个：`http-ontology-service.ts`、`http-recognition-service.ts`、`http-object-query-service.ts`、`browser-ontology-service.ts`（后者已无产品调用方）。

### 4.4 必须先迁移的旧读依赖（关闭写/删页前）

| 读路径 | 消费方 | 证据 |
| --- | --- | --- |
| `GET /api/ontology/model` | 图表抽屉、图表/路径/实例/对象查询 AI 工具、首页星图、应用中心提案定义、旧页只读归档 | `client.tsx:167,172`；`metaontoos-chart-host.mjs:56,81,100`；`metaontoos-object-query-host.mjs:46`；`AppPage.tsx:97`；`use-ontology-orbit.ts:11-29` |
| `POST /api/ontology/modeling/preview` | 图表抽屉“数据实例”、`metaontoos_object_instances`、旧数据预览 | `client.tsx:172`；`metaontoos-chart-host.mjs:106`；`http-ontology-service.ts:74` |
| `POST /api/ontology/objects/query` | 应用中心提案查询与 `metaontoos_object_query` | `http-object-query-service.ts:7`；`metaontoos-object-query-host.mjs:46` |
| `POST /api/ontology/lineage` | 数据中心「业务对象」属性级来源映射 | `SemanticDataExplorer.tsx:96,130` |
| `GET /api/ontology/modeling/local-sources(/:id)` | 来源摘要/数据预览/归档页 | `http-ontology-service.ts:58` |
| `GET /api/ontology/recognition/tasks`、`.../tasks/:id`、`POST .../prepare` | 数据中心「上传与登记」（`DataRegistrationPanel.tsx:32,41,53`） | `app.ts:247-259` |

另外两处**跨存储直接读**（不是 HTTP 旧路由，但同属旧读面）：

- 应用中心 `backend/src/application/repository.ts:38` 直接 `select snapshot from metaontoos_ontology.workspaces`；内核模式 I1c 后该快照冻结（`backend/src/ontology/repository.ts:236-252`），应用中心会读到旧模型。退役前必须改读内核模型（`restoreOntologyModel(definition)`）。
- 应用中心 `provider.ts:13-19` 用**对象级 release**（`formalObjectReleases`）解析 actions/flows/identityRules/sources；对象级 release 不迁入内核（决策 1A），应用中心需要改为“整模型已发布版本 + typed/sections 定义”的解析口径。

## 5 迁移映射与内核能力缺口（Phase 1 输入）

> 全量证据：`.local/phase0/mapping/analysis.md`（990 行）+ `.local/phase0/mapping/field-map.json`（167 字段结构化映射）。

### 5.1 映射计数

| 分区 | 字段 | 可直映射 | 需转换 | 不可映射（随 sections 原文保留） |
| --- | ---: | ---: | ---: | ---: |
| objects | 10 | 6 | 0 | 4 |
| properties | 16 | 6 | 1 | 9 |
| relations | 9 | 7 | 1 | 1 |
| actions / flows | 20 / 20 | 7 / 8 | 1 / 0 | 12 / 12 |
| bindings | 12 | 8 | 0 | 4 |
| rules + identityRules + valueRules + measures | 41 | 16 | 3 | 22 |
| semantics | 25 | 0 | 2 | 23 |
| 对象级 release | 14 | 0 | 0 | 14 |
| **合计** | **167** | **58** | **8** | **101** |

扩展键（`[key:string]:unknown`）不单独计数，全部随 `sections.source` 原文保留。

### 5.2 内核当前不支持项（G1–G7）

1. **对象级 release**：无类型、无命令、无节点、无列表/恢复 API（`contracts.ts:25,36-42`）；旧 release 语义（可删除发布、reviewToken、对象级不可变）无法与整模型版本对齐。
2. **actions/flows/bindings/rules 不是 typed 核心**：只在 `sections.source` 中并由 `validateSections` 做引用校验（`validation.ts:60-217`），无独立读写/查询/发布 API。
3. **semantics 无一等类型/发布 API**：仅引用存在性校验（`validation.ts:95-102,191-199`）。
4. **对象历史不可枚举**：模型历史只能按已知修订号读（`store.ts:61-63`），没有“列某版本全部修订”的 API。
5. **typed core 缺保真字段**：`identifier`（统一对象标识说明）、`lifecycle`、`example`、对象级 `semanticRefs`、属性示例/表达式/defaultRule、关系 `key`、reference 目标等。
6. **旧不变量未迁移**：object `key` 全局唯一、`parentId` 存在性/无环、`origin` 三值枚举、enum 引用 enum 语义、reference 目标存在、对象级 semantics pin 等内核不校验（迁移脚本需自检并在报告中列出）。
7. **charts/recognition 不是模型分区**：无 `ModelDefinition` 字段，不应迁入。

### 5.3 阻塞迁移的 Top 3（按严重度）

1. **前端内核工作区对 `sections` 不兼容**（详见 §1.2）：`model-contract-validation.ts:19-20` 精确 shape 拒绝 5 键定义；`:52-55` 64 KiB 预检拒绝 185 KiB 定义；`workspace-state.ts:60,77` 打开/保存也会失败。→ Phase 1 必须先修。
2. **应用中心读 PG 冻结快照 + 对象级 release**：`application/repository.ts:38`、`provider.ts:13-19`。→ Phase 1 迁移读源，否则退役旧建模后应用中心执行链断裂。
3. **版本语义冲突**：旧 `version=String(PG revision)` vs 内核工作区用户自由版本标识；对象级 release 版本（`1.0`/`v1.0`）无内核载体。→ 需要在 Phase 1 固定版本口径（`modelId=workspaceId`，版本标识为人类可读语义版本；迁移基线沿用已发布 `v22`，不伪造对象级版本）。

## 6 真实证据索引

| 证据 | 位置（本机，gitignored） | 复跑 |
| --- | --- | --- |
| PG 盘点脚本 + JSON + 报告 | `.local/phase0/pg/inventory.mjs` / `inventory.json` / `inventory.md`（90.8 KB，含 71 条 SELECT 全文与 16 项断言） | `node .local/phase0/pg/inventory.mjs` |
| 内核盘点脚本 + JSON + 报告 + 活动定义全文 | `.local/phase0/kernel/inventory.mjs` / `inventory.json` / `inventory.md` / `active-definition.json`（42 条 Cypher，回滚证据） | `node .local/phase0/kernel/inventory.mjs` |
| 深链接/路由/测试影响盘点 | `.local/phase0/links/inventory.md` + `inventory.json`（335 行，file:line + grep 清单） | 只读代码检索，命令见其 §9 |
| 契约映射分析 | `.local/phase0/mapping/analysis.md`（990 行）+ `field-map.json`（167 字段） | 只读代码分析 |
| 运行实例状态 | `npm run dev:status`：source e73603e7 / running 4189d2b8；website/workbench 3103、api 3104 均 running | 同左 |

真实的只读边界：PG 会话 `transaction_read_only=on` + 只 SELECT；内核事务只 MATCH/RETURN 并 `DELETE` 回滚（未 commit）。本轮**没有**执行任何 migrate、`dev:restart`、数据库写、生产操作。

## 7 未解决项（留给 Phase 1–4）

1. 内核 API 目录视图未能核对：`GET /api/ontology/kernel/models` 带 apiToken 仍 401（需要身份会话 cookie；`backend/src/app.ts:310-332` 的宿主令牌 + 身份 guard），本地未登录会话。→ Phase 1 用已登录宿主会话只读重试。
2. `#ontology-object=` 是否仍有外部生产者（历史聊天记录/书签/文档）无法从代码判定；`ontologyObjectHash()` 已无生产调用方。
3. 宿主白名单缺的 3 条识别写路由是否有意关闭，需要产品确认。
4. 新增识别归属页若需要独立 panel/hash，需要确认 dsh 官方 `MainPanelId` 是否允许新增（本轮未读官方类型定义）。
5. 旧不变量在迁移脚本中的自检清单（§5.2 第 6 项）需在 Phase 2 dry-run 报告中逐项列“内核不校验 → 脚本自检”。
6. `working.measures` 键缺失、对象创建草稿 13 条、识别 candidateIds 无外键：迁移脚本按“空数组 / 归档不迁移 / candidate-id 规则或快照对齐”处理，需在 dry-run 报告中显式确认。
