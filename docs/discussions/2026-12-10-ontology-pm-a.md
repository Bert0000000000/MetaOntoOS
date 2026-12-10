# 本体平台再审视：管理的对象、五层模型与「非本体版本」

日期：2026-12-10  
作者：PM-A（独立评审，不与其它 PM 共享结论）  
对象：MetaOntoOS 固定实例 `http://127.0.0.1:3103/workbench`（本体中心 / 数据中心，只读走查）  
状态标记：**【已实现】**＝代码与实例行为均可验证；**【文档声称】**＝文档有定义但本次未验证；**【未实现】**＝代码/UI 中不存在或明确为占位；**【仅观察】**＝本次实测现象。  
写作用域：仅本文件。未改代码、未改其它文档、未写数据库、未重启服务。

---

## 1 结论摘要

1. **用户说的「非本体版本」确实存在，而且不止一种。** 平台把「承载整域模型的容器版本」当成了「本体版本」：当前实例里的 `版本 1.0`、`版本 1.1` 是同一个 `local-ontology` 载体的两次整模型快照，不是某一个本体对象的版本；版本页却以「本体的版本记录」呈现（`ReleasesPage.tsx:54`、`ModelVersionDirectory.tsx:41`）。
2. **产品意义上的本体单位应是「本体对象（object type）」，不是 `local-ontology` 这个域容器。** 首页 310 行「本体对象」、每行 8 属性/1 关系、对象页签里的语义/关系/动作/数据，都是以对象为单位的；`local-ontology` 只是把这些对象装在一起发布给数据中心/AI 的**载体（carrier）**。把载体叫本体，才会出现「本体版本」和「对象版本」两套版本打架。
3. **因此，真正的本体版本 = 对象级正式版本**（`OntologyRelease.version`，如 `1.2`）。载体版本（`ModelRecord.version`，如 `1.1`）、对象发布派生出的快照号（如 `24`）、`auto-*` 内部草稿、语义定义版本、内核 `revision`、`dataRevision`/批次，全都**不是本体版本**。
4. **现状至少有 6 类「版本」被混在一起**：① 载体版本 `1.0/1.1`；② 每次对象发布自动生成的整模型快照号 `23/24/25…`；③ 识别采纳/数据登记生成的 `auto-*` 草稿；④ 语义条目的 `versions[]`；⑤ 内核修订 `revision`；⑥ 数据侧 `dataRevision`/`batchId`。前 3 类被 UI 当作「本体版本」暴露，是本轮问题的核心。
5. **两套发布语义并存**：实例已发布 `1.1`（页头「已发布 · 只读」），但对象列表 310 行仍逐行显示「未发布草稿」（截图 11）。原因是对象状态只看 `sections.releases` 的对象级正式发布，而当前模型只有整模型发布，没有对象级 release——同一个「发布」在两层各说各话（`object-publication.ts:86-91`、`ObjectDirectoryPage.tsx:124`）。
6. **本体引擎能看到数据中心数据，不是前端注入，也不是偷读。** 数据中心映射运行通过内核 `putObject` 把实例写进 Neo4j（`platform-records.ts:72-75`、`neo4j/store.ts:173-181`），本体工作台「数据预览」通过 `/api/data/semantic/objects` 只读读取；实测 `ot-mfg-0001` 显示「已读取 5 / 共 100 条实例」（`.local/pm-a/44-data-tab-debug.png`）。
7. **该行为定性：权威实例 + 合规只读消费，不是方向性越界；但架构边界偏弱。** 允许跨中心只读是目标架构的不变量（`ontology-center-target-architecture.md:75,125-131`），ADR 0008 也确认本体中心提供业务对象查询。真正的问题是**本体内核同时是模型库和实例库**，跨中心边界只靠 API 与权限，不靠存储/权威隔离；且 `overlayObjects` 还把 PG `object_state`（应用动作写入的平台值）叠进语义读（`platform-service.ts:50-62`、`platform-state-read.ts:16-24`）。
8. **五层应落在「对象工作台」内，而不是再开一套中心。** 本体（对象类型/属性/身份）→ 语义（概念/术语/单位/枚举/口径）→ 关系（关系类型 + 关系实例）→ 动作（动作契约/编排/规则约束）→ 数据（绑定定义 + 数据中心实例）。现有 9 个对象页签已经覆盖 80%，缺的是把「关系类型/关系实例」「定义/实例」「本体版本/发布批次」分开命名。
9. **正确口径**：对象版本是唯一可编辑发布的「本体版本」；整模型快照降级为**发布批次/发布快照（publication batch）**，只读、只给消费方 pin；`auto-*` 永不进入用户版本目录；语义版本必须叫「语义版本」；`revision` 只作为技术修订显示。
10. **若只能做三件事**：① 版本入口收敛到「发布对象版本」，隐藏整模型「新建版本/发布版本」；② 对象状态以当前发布批次为基线，消灭「已发布版本里全是未发布草稿」；③ 数据预览标注「数据中心实例 · 只读 + 来源/批次/模型摘要」。长期（P2）再把实例存储从内核模型 store 分出。

---

## 2 平台管理的对象与作用

> 依据：代码与实例走查；「权威存储」以 ADR 0017/0018/0021 和 `backend/src` 实现为准。消费者只列实际存在的读取方。

| 对象 | 身份 | 生命周期 | 权威存储 | 消费者 | 边界 |
| --- | --- | --- | --- | --- | --- |
| 域载体（workspace ontology carrier） | `modelId = workspaceId`（如 `local-ontology`） | 创建 → 整模型草稿 → 发布 → active 指针切换；可复制新载体版本 | Neo4j `OntoKernelModelRevision` + `OntoKernelActiveModel`（`neo4j/store.ts:97-146`） | 本体工作台、数据中心、AI/图表、应用中心 | **不是产品意义上的本体**；只是发布容器，不应有用户可理解的「本体版本」 |
| 本体对象类型（object type） | `objectTypes[].id`（如 `ot-mfg-0001`）+ `key/name` | 对象草稿 → 发布对象版本 → 修改（新草稿）→ 再发布；历史不可变 | Neo4j 模型定义 `definition.objectTypes` + `sections.source.working.objects` | 本体工作台、数据中心业务对象、关系/动作/绑定、AI 查询 | **本体单位**；对象版本是唯一「本体版本」候选 |
| 属性（property） | `properties[].id`（如 `ot-mfg-0001-code`） | 随对象草稿编辑；随对象版本冻结 | 同上，`definition.objectTypes[].properties` | 对象页、数据绑定、数据中心语义表 | 不独立发布；属于对象 |
| 关系类型（relation type） | `relationTypes[].id` + roles | 随所属起点对象草稿编辑、随对象版本冻结 | `definition.relationTypes` + `sections.source.working.relations` | 本体图谱、数据中心路径/关系查询 | 归起点对象拥有（`object-release.ts:11-18`）；传入关系不属于本对象 |
| 关系实例（relation instance） | `relationId` + revision + participants | 写入 → 不可变修订；由平台/应用写入 | Neo4j `OntoKernelRelationRevision`（`store.ts:187-205`） | 数据中心、AI 路径、应用动作 | **事实数据**，不是定义；不应出现在本体版本里 |
| 语义定义 + 语义版本 | `semantics.items[].id` + `versions[].version` | 草稿 → 固定版本（`versions[]`）→ 被对象/属性 pin；随本体发布冻结副本 | `sections.source.semantics`（对象定义内） | 语义与口径页、对象关联语义、属性语义引用 | 语义版本是**语义定义的版本**，不是本体版本（`contracts/ontology.ts:22-27`） |
| 动作契约（action） | `actions[].id` + `objectId` | 草稿 → 随对象版本发布 | `sections.source.working.actions` | 应用中心流程、本体动作页 | 不含运行时执行；执行在应用中心 |
| 编排（flow） | `flows[].id` + objectId | 同上 | `sections.source.working.flows` | 应用中心、AI 工具 | 只描述步骤拓扑，不是流程实例 |
| 规则 / 识别规则 / 取值规则 | `rules/identityRules/valueRules[].id` | 草稿 → 随对象版本发布 | `sections.source.working.*` | 对象页、数据中心识别/取值 | 规则是定义；识别结果/异常是数据 |
| 数据源绑定（binding） | `bindings[].id` + objectId + sourceId | 草稿 → 随本体发布 → 被映射运行消费 | `sections.source.working.bindings` | 数据中心映射准备、血缘推导 | **只保存定义**；不保存连接凭据/数据行 |
| 对象正式发布记录 | `objectId + version` | 追加写、不可变；回退=用历史内容发新版本 | `sections.releases` / `sections.source.releases`（ADR 0021:24-29） | 对象版本页、版本对比、数据中心消费 | 对象版本的权威记录；整模型快照由它派生 |
| 整模型发布快照 / 批次 | `ModelRecord.version/revision/digest` | 发布/对象发布时生成；只读 | Neo4j `OntoKernelModelRevision`（status=published） | 数据中心、应用中心、AI、图表 | **派生快照**，不是可编辑版本；不应被叫「本体版本」 |
| 内核修订 / 操作回执 | `(modelId,version,revision)` / `operationId` | 每次写入递增；不可变；幂等重放 | Neo4j `OntoKernelModelRevision` + `OntoKernelOperation`（`model-reader.ts:42-87`） | 内核 CAS、工作台 pending、审计 | 技术并发控制；不是版本 |
| 对象/关系实例（业务记录） | `objectId` + `revision` + `SourceRef` | 追加修订；来源可追溯 | Neo4j `OntoKernelObjectRevision`（`store.ts:173-181`） | 数据中心语义目录/业务对象/预览、AI 查询、数据服务 | **数据事实**，归数据中心；本体只读消费 |
| 数据资产 / 数据集 / 来源 / 映射运行 / 批次 | assetId / datasetId / sourceId / runId / batchId | 接入 → 解析 → 登记 → 映射运行 → 物化实例 | PostgreSQL 资产/运行记录 + 对象存储 + Neo4j 实例 | 数据中心、本体预览、血缘 | 数据中心的写入权威；本体不编辑 |
| 平台记录状态（平台值） | `object_state.object_id` + 业务身份元组 | 应用动作写入 | PostgreSQL `metaontoos_data.object_state` | 语义读叠加、数据预览 | 应用/平台值，**不是来源事实**；读写时叠加会造成双源 |
| 授权 / 审计 / 操作 | principalId / workspaceId / action / revision | 请求级 | PG + 内核授权修订 | 所有中心 | 横切；不由模型版本替代 |

**作用判断（一句话）**：本体中心管「对象是什么、叫什么、有什么关系、能做什么动作、数据对应到哪」，数据中心管「数据从哪来、怎么解析、跑出的记录是什么」，应用中心管「动作怎么组织、由谁确认」，AI 中心管「怎么用这些定义与数据做推理/生成」。当前实现把「对象是什么」和「对象实例是什么」都放进了同一个 Neo4j 内核，所以边界看起来最模糊。

---

## 3 五层模型：本体 / 语义 / 关系 / 动作 / 数据

### 3.1 分层定义

| 层 | 是什么 | 包含 | 不包含 | 层间依赖 | 现有落点（已实现/缺口） |
| --- | --- | --- | --- | --- | --- |
| **本体** | 一个稳定的业务对象身份及其结构 | 对象类型 id/key/name、组织父子、生命周期、属性定义、对象引用、识别键（identity rule） | 实例记录、关系实例、动作执行、数据值 | 最底层；其它四层都挂在对象上 | 首页对象列表、对象概览/属性页签 **【已实现】**；身份字段仍多为空，识别规则未形成强约束 **【部分实现】** |
| **语义** | 对对象/属性/关系/动作含义的共享解释 | 概念、术语、定义、单位、枚举、时间口径、指标口径；语义版本与固定引用；对象/属性 semanticRefs | 业务记录取值；不负责数据映射 | 依赖本体对象/属性作为挂载点；可先独立定义再引用 | 语义与口径页、关联语义页签、`OntologySemanticVersion` **【已实现】**；当前实例语义库为空，只有 UI 与契约 **【未验证】** |
| **关系** | 对象之间的业务关联 | 关系类型（角色、基数、方向、条件、两端对象）；关系实例（participants、relation revision、authority） | 对象自身属性；跨对象的属性取值（关系属性除外） | 依赖两个及以上对象类型；关系类型归起点对象；关系实例依赖已发布模型与对象实例 | 本体图谱（310 类/10 关系）、对象「关系」页签 **【已实现类型层】**；类型与实例未在 UI/契约上分开，`working.relations` 混放 **【缺口】** |
| **动作** | 对象可被业务执行的动作与编排 | 动作契约（参数、provider、objectId）、编排步骤（start/condition/action/end）、规则/识别/取值约束 | 流程实例、任务、审批、执行结果；这些在应用中心 | 依赖对象、属性、语义（参数类型/口径）；动作可被应用中心流程引用 | 动作与编排页、对象页签 **【已实现定义】**；本实例无动作/编排 **【空】**；执行不在本体 **【边界正确】** |
| **数据** | 定义如何对应来源，以及来源产生的实例 | 数据源绑定（objectId→sourceId/sourceEntity/property 映射）；数据中心的资产、数据集、来源、映射运行、批次、实例记录、血缘、质量 | 业务语义编辑、动作组织、模型发布；原始凭据/文件字节（对象存储） | 依赖已发布本体+语义+关系+动作；绑定先生效，映射运行才物化实例；实例带 `modelRef`（modelId/version/digest） | 数据源绑定页 **【已实现定义】**；数据预览走数据中心语义 API **【已实现只读】**；本实例 5,000 条实例来自 demo 映射运行 **【仅观察】** |

### 3.2 层间不变量（建议写入下一次架构评审）

1. **定义与实例分离**：本体层只写定义；数据层只写实例；任何一层都不得把另一层的对象当作自己的版本。
2. **对象是版本单位**：对象版本冻结该对象拥有的结构、起点关系、动作、编排、绑定、规则和语义引用（ADR 0021:17-20）；父对象不继承子对象属性/动作。
3. **语义版本独立**：语义定义有自己的版本线；对象只 pin 固定语义版本或 `__draft__`，本体发布时冻结副本，不把语义版本号合并进本体版本号。
4. **关系双身份**：关系类型是定义（随对象版本），关系实例是事实（随数据写入）；两者不得共用「版本」一词。
5. **数据只消费已发布模型**：绑定、映射、实例都必须引用已发布版本的 `(modelId, version, digest)`；草稿版本不得产生正式数据。
6. **动作不拥有执行**：本体只描述动作契约与编排；执行、审批、回执属于应用中心。
7. **跨中心只读**：本体可读数据中心的实例/来源/影响摘要，但不得写；数据中心可读已发布本体定义，但不得编辑语义。

### 3.3 与现有 UI 的对照

| 五层 | 现有入口 | 评价 |
| --- | --- | --- |
| 本体 | 首页「本体列表」、对象概览/属性 | 落地正确（对象即本体），但页头「生效版本 1.1」仍是载体版本，语义错位 |
| 语义 | 业务导航「语义与口径」+ 对象「关联语义」 | 结构正确；对象页只保存固定引用，语义库集中维护，符合分层 |
| 关系 | 业务导航「本体图谱」+ 对象「关系」 | 图谱把 310 个对象和 10 条领域归属关系画在一起，视觉上像「类型图」；但关系页把类型/实例都叫「关系」，且 `working.relations` 混存 |
| 动作 | 业务导航「动作与编排」+ 对象页签 | 文案明确「保存后随本体版本发布」，但「本体版本」指载体版本，应按对象版本表述 |
| 数据 | 对象「数据源绑定」+「数据预览」，数据中心 | 定义/实例分离的文案已经很好；但预览把「5/100」直接呈现，来源/批次/权限上下文不足 |

---

## 4 版本体系批判

### 4.1 实例现状（2026-12-09 只读走查）

- 首页：`生效版本 1.1 · 修订 2 · 共 310 个本体对象`（`.local/pm-a/10-ontology-landing.png`）。
- 打开任一对象：页头 `版本 1.1 · 已发布 · 只读 · 修订 2`；对象状态逐行显示 `未发布草稿`（`.local/pm-a/11-object-overview.png`）。
- 「版本与发布」页：`共 2 个版本`，条目为 `版本 1.0 · 修订 2 已发布`、`版本 1.1 · 修订 2 已发布 · 当前生效`；下方「对象级正式版本 · 只读归档」显示「暂无归档的对象级正式版本」（`.local/pm-a/12-page-%E7%89%88%E6%9C%AC%E4%B8%8E%E5%8F%91%E5%B8%83.png`）。
- 对象「版本」页签：标题 `本体版本`，但内容是对象级 release 的只读归档，且为空（`.local/pm-a/20-tab-%E7%89%88%E6%9C%AC.png`、`41-object-version-tab.png`）。
- 数据预览（`ot-mfg-0001`）：`数据来源：数据中心 · 已发布本体 v1.1。已读取 5 / 共 100 条实例`，列表展示来源记录、实例标识、属性值（`.local/pm-a/44-data-tab-debug.png`）。
- 数据中心：50 份可访问数据、50 个来源数据集、5,000 条已保存记录，全部「已关联」到 `ot-*` 对象类型（`.local/pm-a/30-data-center.png`）。

### 4.2 版本概念清单

| # | 概念 | 字段/标识 | UI 位置 | 权威存储 | 是「本体版本」？ | 是否被错误暴露 |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | 载体版本（整模型快照） | `ModelRecord.version`（`1.0/1.1`） | 首页页头、对象页头、版本与发布「本体的版本记录」、版本对比 | Neo4j `OntoKernelModelRevision`（`contracts.ts:26`、`store.ts:97-110`） | **否**（载体版本） | **是**：被称为「本体版本」「版本 N」 |
| 2 | 对象发布派生的快照号 | `nextSnapshotVersion()` 生成 `23/24/25…`；写入 `definition.version` | 版本目录（对象发布后新增一条） | Neo4j（`object-release.ts:137-163`、`service.ts:96-131`） | **否**（发布快照号） | **是**：每次对象发布都长出一个「版本」，用户无法理解 |
| 3 | 对象正式版本 | `OntologyRelease.version`（`1.2`） | 对象「版本」页签、发布对象版本弹窗、`LegacyReleaseArchive` | `sections.releases` / `sections.source.releases`（ADR 0021:24-29） | **是**（真正的本体版本） | **否**：被降级成「只读归档」，当前为空 |
| 4 | `auto-*` 内部草稿 | `version` 前缀 `auto-`（如 `auto-kf-…`、`auto-reg-…`） | 内核版本目录可被列出；产品版本目录未过滤 | Neo4j；由识别采纳/数据登记写入（`write-model-channel.ts:18`、ADR 0019:44） | **否**（工作副本 ID） | **是**（一旦当前页包含草稿就会显示为「版本 auto-… 草稿」） |
| 5 | 语义定义版本 | `semantics.items[].versions[].version` | 语义与口径页、对象语义引用标签 | `sections.source.semantics`（`contracts/ontology.ts:22-27`） | **否**（语义版本） | 术语上未与「本体版本」区分，容易混淆 |
| 6 | 内核修订 | `ModelRecord.revision`（`2`） | 页头「修订 2」、版本条目「版本 x · 修订 y」 | Neo4j 修订节点（`store.ts:97-110`） | **否**（CAS 计数器） | 作为技术元数据可显示；与版本并排容易被读成「两个版本」 |
| 7 | 执行/运行时 schema version | `execution.version` / `runtime.version`（数字） | 不对外 | `sections.source` 内部 | **否** | 控制器显式跳过校验（`controller.ts:56-57`），暴露风险低 |
| 8 | `dataRevision` | 工作区 `lockVersion`（字符串数字） | 查询参数/分页一致性，不直接显示 | Neo4j workspace 节点（`store.ts:19-20`） | **否**（数据一致性 token） | 低 |
| 9 | 数据批次 / 运行 | `batchId`、`mappingRunId`、`datasetId` | 数据中心数据详情、来源 | PG 运行记录 + 实例 `SourceRef`（`contracts.ts:64`） | **否**（数据版本/批次） | 数据中心内正确；本体预览未展示 |
| 10 | 旧 PG 对象级 release | `model.releases[].version`（无 objectId 的整模型历史） | 旧建模归档、对象版本页「旧模型整体历史」 | PostgreSQL 只读归档（`legacy-archive.ts`） | **否**（历史归档） | 已标「只读归档」，可接受；不得回写成正式版本 |
| 11 | 应用/图表 pin 的版本 | `model.version`（整模型 pin） | 应用中心、AI 图表内部 | 应用中心 PG + 内核快照 | **否**（消费快照 pin） | 概念上应改为 pin「发布批次」 |

**结论：第 1、2、3、4 类在用户可见的「版本」语义里互相冲突，其中 1/2/4 是「非本体版本」，3 才是本体版本。**

### 4.3 「非本体版本」定名

建议用**承载版本（carrier version）**统称，不再叫版本：

| 现名 | 建议定名 | 定义 | 用户可见性 |
| --- | --- | --- | --- |
| `1.0/1.1` 整模型版本 | **载体快照号 / 发布批次号** | 一次整域发布或对象发布后合成的只读快照编号 | 管理视图可见；不作为「本体版本」 |
| 对象发布生成的 `23/24…` | **发布快照号（snapshotNo）** | 由对象版本组合出的整模型快照，单调递增 | 只在发布批次详情里显示 |
| `auto-*` 草稿 | **内部工作副本（internal draft）** | 识别采纳/数据登记等系统写入的临时工作区 | 默认不可见；审计视图可见 |
| 语义 `versions[]` | **语义版本（semantic version）** | 概念/术语/单位/口径定义自身的固定副本 | 语义页可见，明确不属于本体版本 |
| `revision` | **内核修订（kernel revision）** | 同一 `(modelId,version)` 的不可变写入序号 | 技术详情可见；不叫版本 |
| `dataRevision`/`batchId` | **数据修订 / 数据批次** | 数据侧一致性 token 与运行批次 | 数据中心可见 |

### 4.4 正确口径（建议成为下一版 ADR 的正文）

1. **本体（ontology）**：一个业务对象类型的稳定语义资产，标识为 `objectType.id`（如 `ot-mfg-0001`）；同一对象跨多个对象版本。
2. **本体版本（ontology version）**：一次对象级正式发布产生的不可变快照，标识为 `objectVersion`（`major.minor[.patch]`），由 `objectId + version` 唯一定位；这是用户唯一应看到的「版本」。
3. **发布批次（publication batch）**：一次对象发布（或显式批量发布）后，由若干对象版本 + 语义版本 + 绑定版本组合出的整域只读快照，标识为 `batchNo`/digest；供数据中心、应用中心、AI 消费，**不是可编辑版本，也不是本体版本**。
4. **工作副本（working copy）**：对象/载体的草稿，不是版本；`auto-*` 只是系统工作副本。
5. **内核修订（revision）**：同一版本内的写入序号，不是版本号。
6. **语义版本**：语义定义自身的版本线，不是本体版本；对象 pin 语义版本，发布时冻结副本。
7. **数据版本/批次**：数据中心自己的运行口径，不是本体版本；本体只读引用。

### 4.5 为什么会变成这样（根因，不是笔误）

- ADR 0017 把「模型内容及不可变发布版本」放进 Neo4j（`0017:19`），`modelId/version` 被实现为**整域模型**的键；ADR 0020 只把**文案**从「模型版本」改成「本体版本」，没有改「版本属于谁」（`0020:23-32`），于是把一个错误的抽象命名得更正式了。
- ADR 0021 已正确指出「对象级版本是唯一发布权威，整模型版本是派生快照」（`0021:11`），但第一阶段为了兼容，把对象 release 塞进 `sections.releases`，同时继续生成整模型快照并移动 active（`0021:45-57`）；UI 又保留整模型「发布版本」，结果两套发布都活着。
- 2026-11-24 的列表收敛明确说「版本是某个本体的修订，不是模型容器的同级列表」（`2026-11-24-ontology-center-list-landing.md:84-98`），但只删掉了「本体版本」入口，没有删掉**载体版本作为版本数据**的存在；版本页仍然读 `ModelDirectory`，所以 `1.0/1.1` 仍是「版本」。
- 对象列表的「未发布草稿」来自 `formalObjectReleases(model)` 为空（`object-publication.ts:13,86-91`），而当前模型从未做过对象级发布；这不是 bug 的偶然，而是「整模型发布」与「对象发布」两套语义并存的必然结果。

### 4.6 迁移影响（API / 存储 / UI）

| 层 | 现状 | 目标 | 兼容策略 | 影响面 |
| --- | --- | --- | --- | --- |
| API | `GET /models` 返回载体 `version`；`publishModel` 可发布整模型；`publishObjectRelease` 返回 `receipt.revision` | 增加 `releaseDirectory`（对象版本）与 `publicationBatches`；`publishModel` 仅内部/迁移；receipt 增加 `batch` | 字段加性；旧字段保留但文档标注「载体快照」；前端按 `status/version` 过滤 `auto-*` | 宿主白名单、前端契约、数据中心消费方 |
| 存储 | 载体版本与对象 release 都在 `ModelDefinition.sections`；每次对象发布复制整模型快照 | 短期：`sections.publicationBatches[]`；中期：`OntologyObjectRelease`/`PublicationBatch` 独立节点 | 无迁移的 P0 只做读过滤；P1 新增 section 不破坏 `sections` 保真；P2 专用节点 + 双写/回填 | Neo4j 修订体积（ADR 0021:82 已警告重复对象内容） |
| UI | 版本与发布页显示载体版本列表 + 整模型「新建版本/发布版本」；对象版本降级为「只读归档」 | 版本页分两栏：**对象版本（主）**、**发布批次（只读）**；隐藏/降级整模型发布；对象状态显示「随批次生效」 | 先改文案与入口，再改数据源；不一次性重做页面 | 本体工作台、列表页、对象版本页签、影响摘要 |

---

## 5 跨中心边界：数据为何出现在本体引擎

### 5.1 证据链（从写入到显示）

1. **数据中心写入实例**：两条路径都落到内核 —— ① 映射运行用 `SourceImportService.apply` 批量写对象/关系，实例自带 `mappingRunId/batchId`（`backend/src/data-mapping/service.ts:111,119-121`、`backend/src/ontology-kernel/source-import.ts:20-65`）；② 平台记录用 `PlatformRecordService.write` 调用内核 `putObject`，注释明确「every fact and revision is written through `OntologyKernelService.execute` — there is no direct object write」（`backend/src/data/platform-records.ts:72-75,144-162`）。
2. **内核把实例写成 Neo4j 节点**：`OntoKernelObject` + `OntoKernelObjectRevision`，带 `modelId/modelVersion/modelDigest` 与 `sourceJson`（`neo4j/store.ts:173-181`）；关系实例同理（`store.ts:187-205`）。
3. **语义数据路由由内核模块提供**：`@Controller('api/data/semantic')` 的 `objects/relations/paths/catalog` 在 `ontology-kernel/controller.ts:80-89` 实现，`PlatformKernelService.page()` 读内核对象（`platform-service.ts:110-119`）。
4. **本体工作台预览调用该路由**：`OntologyObjectDataPreview` 调 `service.objects({modelId,version,typeId,...})`（`OntologyObjectDataPreview.tsx:55`）；实测返回 5/100。
5. **读时还叠加了 PG 平台值**：`overlayObjects` 从 `metaontoos_data.object_state` 取应用动作写入的值覆盖语义读（`platform-service.ts:50-62`、`platform-state-read.ts:16-24,32-66`）。

### 5.2 定性

| 问题 | 判断 | 理由 |
| --- | --- | --- |
| 是前端 data preview 注入吗？ | **不是** | 数据来自 `/api/data/semantic/objects`，后端读 Neo4j 实例节点；前端只渲染 |
| 是 Neo4j 对象实例吗？ | **是** | `OntoKernelObjectRevision` 由 `appendObjects` 写入；预览的 `objectId`/`typeId`/`values` 即该节点 |
| 是权威数据吗？ | **是** | 映射运行物化后的实例是数据中心的事实记录，带来源/批次/digest；不是缓存/派生索引 |
| 是只读消费吗？ | **是（方向正确）** | 预览无写入口；调用 semantic-data-api；权限走 `object:read` 字段投影；架构允许跨中心只读（`ontology-center-target-architecture.md:75,125-131`；ADR 0008:11） |
| 是越界吗？ | **呈现层不越界；架构层有风险** | 物理上「本体内核」同时保存模型与实例，数据中心没有独立的实例权威；一旦本体侧绕过 semantic-data-api 直读内核，或把实例当定义展示，就越界。当前实现没有绕过，但 `overlayObjects` 把 PG 平台值混入语义读，是**双源叠加**的边界风险 |
| 正确呈现方式 | **「数据中心实例 · 只读」+ 来源/批次/运行/模型摘要 + 深链接** | 每条记录显示 `source.kind/datasetId/runId/batchId`、`modelRef`（modelId/version/digest）、最后更新时间；0 条显示「未接入/未映射」而非「无数据」；不提供写按钮；聚合数字必须标「有界读取」 |
| 真正该修的边界 | **实例存储从内核模型 store 分出** | 至少独立 Neo4j database/namespace + 数据中心专属写路径；长期 PG/列存/对象存储承载事实，内核只保留引用。否则「本体引擎看数据」永远像越界 |

### 5.3 其它越界/半越界现象

1. **`object_state` 叠加**：应用中心的平台值在语义读时覆盖来源值（`platform-state-read.ts` 注释自述「platform authority is separate from source facts」）。这等于在「来源事实」上叠了第二权威；预览用户看到的是混合值，却只标「数据中心实例」。建议预览分列「来源值 / 平台值」并标注写入方。
2. **本体页签直接调用数据中心契约**：`OntologyObjectDataPreview` 直接 `service.objects`，没有经过「数据中心业务对象」页面；方向是只读，但缺少「数据归属/权限/来源」上下文，容易让用户以为数据属于本体。
3. **对象实例 pin 整模型 digest**：`ObjectInput.model` 保存 `(modelId,version,digest)`（`contracts.ts:63`），对象发布生成新快照会让旧实例 pin 旧 digest；数据中心按新版本查询时可能查不到旧实例（`store.ts:60-63` 的 published 类型过滤）。这是「模型版本」与「数据批次」耦合过紧的隐患。
4. **数据服务/语义表直接暴露内核列**：`semanticTable()` 输出 `objectId/revision` + 属性列（`platform-service.ts:161-210`），是数据中心契约的一部分；但本体工作台若复用同一接口，容易把技术列当业务字段。建议在数据服务契约里显式标注技术列。
5. **影响摘要**：发布页显示「正在读取数据中心消费者影响摘要…」，但实例走查未看到完成态（`12-page-版本与发布.png`）；这是跨中心只读的另一个入口，需确认失败/未接入时不会显示 0。

---

## 6 目标方案

### 6.1 信息架构

```
本体中心
├─ 本体对象列表（首页，310 行 = 310 个本体）
│   ├─ 筛选 / 新建对象 / 上传识别
│   └─ 行状态：生效批次 #N / 有未发布变更 / 仅草稿
├─ 对象工作台（点开一行）
│   ├─ 概览（身份、属性数、关系数、动作数、绑定数）
│   ├─ 本体：属性、身份规则、组织父子
│   ├─ 语义：关联语义、属性语义引用
│   ├─ 关系：关系类型（出边）+ 关系实例（只读，来自数据中心）
│   ├─ 动作：动作契约、编排、规则约束
│   ├─ 数据：数据源绑定（定义）+ 数据预览（只读实例）
│   └─ 版本：对象正式版本（主）、发布批次（只读）、对比/回退
└─ 发布批次（管理视图，非本体版本）
    ├─ 批次号、时间、发布人、包含的对象版本/语义版本
    └─ 消费者影响摘要、回滚（新建批次）
```

**关键改动**：把「版本与发布」从「载体版本目录」改成「对象版本目录 + 发布批次只读列表」；删除整模型「新建版本/发布版本」的用户入口（保留内部 API 与迁移脚本）。

### 6.2 版本与发布流程

1. 编辑对象 → 保存工作副本（不产生版本）。
2. 发布校验（对象作用域：目标对象之外的内容必须与当前发布批次一致；服务端已实现 `OBJECT_SCOPE_VIOLATION`，`object-release.ts:42-57`、`service.ts:96-131`）。
3. 发布对象版本（`objectVersion`，如 `1.2`）→ 追加 `sections.releases` → 组合生成发布批次（`batchNo`/digest）→ active 指针指向新载体快照。
4. 消费方（数据中心/AI/应用）pin **批次号**，而不是载体 `version`；批次包含对象版本清单与语义版本清单，可解释、可审计。
5. 回退：以历史对象版本内容创建新对象版本，再发布新批次；不移动 active 指针到旧版本（ADR 0021:60-62）。
6. 语义/绑定变更：随对象版本冻结；语义自身版本线独立，批次记录其固定版本。
7. 内部工作副本（`auto-*`）永不发布、不进入用户版本目录；只作为系统写入的中间态。

### 6.3 数据层呈现

- 本体对象页「数据」= 只读视图：标题「数据中心实例（只读）」；首行「模型 local-ontology v1.1 · 批次 #N · 数据来源：数据中心」；每条记录显示来源数据集/运行/批次/行号；分页显示「有界读取 5 / 100」；0 条显示「尚未接入/未映射」，并给「打开数据中心 · 业务对象」深链接。
- 数据源绑定页只维护定义（objectId→sourceId/sourceEntity/property），显示「绑定版本随对象版本冻结」；不显示连接凭据、不预览文件内容。
- 数据中心仍是唯一写入/运行入口；本体只读，且只经 semantic-data-api。
- 若必须展示平台值，分列「来源值 / 平台值（应用动作写入）」并标注来源；不得混成一个 values 对象。

### 6.4 契约/存储调整（分阶段）

**P0（不改 schema，1–3 天）**
- 前端版本目录过滤 `auto-*`；标题改「发布批次（只读）」；对象版本页签改「对象正式版本」并升为主入口。
- 隐藏整模型「新建版本/发布版本」按钮；`发布对象版本` 保留并作为唯一发布入口。
- 对象状态以「当前 active 快照是否包含该对象」为基线：包含→「随批次生效」；对象在 snapshot 中被改过→「有未发布变更」；只有真正无 release 且未进入任何批次才显示「仅草稿」。
- 数据预览加来源/批次/模型摘要与只读标识。

**P1（加性字段/section，1–2 周）**
- 新增只读 API：`GET /api/ontology/kernel/object-releases?objectId=`、`GET /api/ontology/kernel/publication-batches`；`models/active` 返回 `batch` 元数据。
- `sections.publicationBatches[]`：`{batchNo, digest, publishedAt, publishedBy, objectVersions[], semanticVersions[], carrier:{version,revision,digest}}`；对象发布时追加。
- `publishObjectRelease` receipt 增加 `batchNo`；宿主白名单与前端契约同步。
- `GET /models` 增加 `entryKind: 'carrier-snapshot' | 'internal-draft'`，前端按 kind 过滤；保留 `version` 兼容字段。
- 消费方（应用 pin、图表、AI 工具）逐步从 `model.version` 改 pin `batchNo`；过渡期两者都返回。

**P2（存储/契约迁移，3–6 周）**
- Neo4j 增加 `OntologyObject`/`ObjectRelease`/`PublicationBatch` 节点与索引；`sections.releases` 保留为兼容镜像。
- 实例存储独立：`OntoKernelObject` 迁到数据中心所属 database/namespace（或 PG/列存），内核只保留 `modelRef` 与来源引用；`semantic-data-api` 成为唯一读入口。
- 内部重命名：`ModelRecord` → `OntologyCarrierRecord`（契约迁移，ADR 0020:61-63 要求单独做）。
- 旧 PG release 归档继续只读；迁移基线不伪造对象历史（ADR 0021:60-62）。

**验收口径（P0/P1）**
- 用户版本页不再出现 `1.0/1.1`、`auto-*`、`snapshot-*` 作为「本体版本」。
- 一次对象发布只新增一条对象版本记录和一个发布批次，不产生第二个用户可理解的「版本」。
- 已发布批次内对象不再全部显示「未发布草稿」；计数与批次清单一致。
- 数据预览的每条记录可追溯到来源数据集/运行/批次；无来源时显示「未接入」。
- 旧 API 消费方（数据中心/AI/图表）在 P1 期间不失败。

---

## 7 优化事项清单

> 工作量按 1 人日 ≈ 1 天估算；证据优先 file:line，截图在 `.local/pm-a/`。

### P0（本轮必须做）

| # | 事项 | 证据 | 验收 | 工作量 |
| --- | --- | --- | --- | --- |
| P0-1 | 版本目录过滤 `auto-*`/派生快照，标题从「本体版本」改为「发布批次（只读）」；对象版本成为主入口 | `ModelVersionDirectory.tsx:41,49,71,85-86`；`ReleasesPage.tsx:36,54,58-60`；截图 `12-page-版本与发布.png` | 页面无 `auto-*`；`1.0/1.1` 不再标「本体版本」；同一对象只出现正式对象版本 | 1–2d |
| P0-2 | 隐藏整模型「新建版本/发布版本」，只保留「发布对象版本」；内部 API 保留 | `OntologyWorkbenchEditor.tsx:277-281`；截图 `11-object-overview.png` | 已发布/草稿状态均无整模型发布按钮；对象发布仍可用 | 1–2d |
| P0-3 | 对象发布状态以发布批次为基线，修复「已发布 1.1 但 310 行全显示未发布草稿」 | `object-publication.ts:86-91`；`ObjectDirectoryPage.tsx:106,124`；截图 `11-object-overview.png` | 批次内对象显示「随批次生效」；仅改动对象显示「有未发布变更」；计数与批次清单一致 | 2d |
| P0-4 | 数据预览标注「数据中心实例 · 只读」+ 来源/批次/模型摘要；0 条不显示「无数据」结论 | `OntologyObjectDataPreview.tsx:55,66,70-76`；截图 `44-data-tab-debug.png`；`30-data-center.png` | 每条记录有来源（dataset/run/batch）或明确「未接入」；无写入口；5/100 标「有界读取」 | 2d |
| P0-5 | 页头/版本条取消「版本 x · 修订 y」并列，改为「对象版本 x · 内核修订 y（技术）」；`revision` 只在技术详情 | `OntologyWorkbenchEditor.tsx:284`；`ModelVersionDirectory.tsx:41,86` | 用户不再把 revision 读成版本；技术详情仍可查 | 1d |

### P1（下一迭代）

| # | 事项 | 证据 | 验收 | 工作量 |
| --- | --- | --- | --- | --- |
| P1-1 | 新增对象 release 只读 API + 分页/过滤/摘要，服务端过滤 `auto-*` | `platform-service.ts:221-243`；`contracts.ts:38-41` | 版本页只读 `object-releases`；不返回内部草稿；宿主白名单通过 | 3–5d |
| P1-2 | `publicationBatches` 模型 + 对象发布写入 + `activeModel` 返回 batch | `object-release.ts:149-163`；`service.ts:117-131` | 每批次可列出对象版本/语义版本/digest；回退生成新批次 | 5–8d |
| P1-3 | 语义版本命名与 UI 分组：语义页显示「语义版本」，对象页显示「固定引用」，不进入本体版本目录 | `contracts/ontology.ts:22-27`；`object-publication.ts:15-29` | 语义版本不出现在版本目录；引用标签写「语义 vX」 | 2–3d |
| P1-4 | 关系类型/关系实例分离：UI 分组、契约字段 `relationKind`、数据中心关系读走实例 | `ObjectDirectoryPage.tsx:42-46,78-81`；`contracts.ts:7,63-68`；截图 `12-page-本体图谱.png` | 本体图谱只画类型；关系页分「类型/实例」；数据中心路径仍可用 | 3–5d |
| P1-5 | 数据绑定版本与来源运行 pin 展示；绑定时校验 source/dataset 存在 | `contracts.ts:18-19`；`SemanticDataExplorer.tsx:80-92` | 绑定页显示来源/批次/最后运行；无来源时禁止绑定并给引导 | 3d |

### P2（架构/长期）

| # | 事项 | 证据 | 验收 | 工作量 |
| --- | --- | --- | --- | --- |
| P2-1 | 实例存储从内核模型 store 分出（独立 DB/namespace/列存），`semantic-data-api` 唯一读入口 | `platform-records.ts:72-75`；`store.ts:173-181`；`platform-service.ts:110-119` | 本体读数据必须经 data API；内核模型节点不含实例；性能/权限回归 | 3–6w |
| P2-2 | 对象 release/批次改专用 Neo4j 节点与索引，`sections` 保留镜像 | ADR 0021:82；`object-release.ts:149-163` | 版本目录 O(log n)；大模型不因快照复制膨胀 | 2–4w |
| P2-3 | 消费方 pin 批次（应用/图表/AI），影响摘要按批次计算 | `model-reader.ts:24-28`；`ReleasesPage.tsx:41-48` | pin 可解析到对象版本集合；回滚前显示影响 | 2–4w |
| P2-4 | 内部重命名 `ModelRecord` → `OntologyCarrierRecord`，契约迁移单独发布 | ADR 0020:61-63 | 新契约与旧字段并存一个版本；前端/宿主同步 | 1w |

---

## 8 风险、非目标、最具争议的 3 个判断

### 风险

1. **消费方 pin 失效**：数据中心图表/应用中心目前 pin `model.version`；一旦隐藏/停用整模型发布，旧 pin 必须映射到批次或继续只读，否则历史图表打不开。
2. **对象发布体积膨胀**：每条 release 内嵌对象快照，`sections` 随发布线性增长（ADR 0021:82 已警告）；P1 需限制快照大小/去重，P2 独立节点。
3. **对象历史缺失**：当前 310 个对象没有任何对象级 release，迁移基线不能伪造历史（ADR 0021:60-62）；只能标「随批次 N 生效」，不能生成假 1.0。
4. **用户预期落差**：现在用户看到「版本 1.1」以为这是本体版本；改成「发布批次」需要一次清晰的产品说明，否则会被认为功能倒退。
5. **语义/规则空实现**：本实例语义库、动作、绑定、规则全为空；五层方案不能只靠 UI 文案，必须有真实数据验收。
6. **双源叠加**：`object_state` 覆盖来源值若不在 UI 标注，会造成「数据被应用静默改写」的审计风险。

### 非目标

- 不重写内核存储；不在本轮迁移历史数据；不删除旧 PG 归档；不做生产发布/生产库操作。
- 不把数据中心改成「只读」；数据中心的资产/运行/服务能力不在本次批判范围。
- 不引入新的「本体版本」编号体系去替代 `objectVersion`；不把语义版本合并进对象版本。
- 不重构应用中心流程/AI 工具，只调整它们 pin 的对象。

### 我认为最具争议的 3 个判断

1. **本体单位是对象类型，不是整域模型。** 这与 ADR 0017/0020 把 `modelId` 当本体身份的隐含前提冲突；但只有这个判断能解释「310 行对象」和用户「本体和本体对象是一个层次」的原话。整域 `local-ontology` 应降为载波/批次。
2. **对象级发布是唯一权威，整模型发布必须退出用户入口。** ADR 0020 把「本体版本」定义在整模型上，ADR 0021 又把对象级发布定为权威；两者不能同时成立。我选择 ADR 0021，并认为 ADR 0020 需要修订（保留术语，但把版本主体改为对象）。
3. **本体引擎显示数据中心数据本身不算越界，内核同时充当实例库才是越界。** 这与「两个中心、两个权威」的直觉相反：数据显示是合规只读，真正的边界问题是存储没有分开。若只修 UI 不修存储，下一次还会以「数据预览/图表/影响摘要」的形式复发。

---

## 9 若只能做 3 件事

1. **把「版本」还给对象**：版本页只列对象正式版本；载体 1.0/1.1、对象发布快照号、`auto-*` 全部退出用户版本目录；整模型「新建版本/发布版本」隐藏（P0-1 + P0-2）。
2. **修正对象发布状态**：以当前发布批次为基线，批次内对象显示「随批次生效」，不再出现「已发布版本里 310 行全是未发布草稿」（P0-3）。
3. **给数据预览正名**：标注「数据中心实例 · 只读」，展示来源/运行/批次/模型摘要，0 条不写「无数据」；同时冻结「本体不得写实例」的入口（P0-4）。

> 三件事都不改 schema、不动历史数据、不需要重启服务即可验收；做完再启动 P1 的批次模型与 P2 的实例存储分离。

---

## 附录 A 本次证据索引

**只读走查（2026-12-09 夜）**
- 登录 `127.0.0.1:3103`，进入本体中心；未执行任何保存/发布/创建。
- `.local/pm-a/10-ontology-landing.png`：首页「本体列表」，`生效版本 1.1 · 修订 2 · 共 310 个本体对象`，310 行对象。
- `.local/pm-a/11-object-overview.png`：对象页头 `版本 1.1 · 已发布 · 只读 · 修订 2`；左栏对象逐行 `未发布草稿`；9 个页签。
- `.local/pm-a/12-page-版本与发布.png`：`共 2 个版本`（1.0/1.1，均「已发布」）；「本体的版本记录」；`对象级正式版本 · 只读归档` 为空。
- `.local/pm-a/12-page-本体图谱.png`：310/310 类 · 10 关系；领域归属关系。
- `.local/pm-a/12-page-语义与口径.png`：语义库为空。
- `.local/pm-a/12-page-动作与编排.png` / `12-page-数据源绑定.png`：动作/绑定均为空，文案说随本体版本发布。
- `.local/pm-a/20-tab-*.png`：九个对象页签。
- `.local/pm-a/40-data-preview.png` / `44-data-tab-debug.png`：`ot-mfg-0001` 数据预览 `已读取 5 / 共 100 条实例`。
- `.local/pm-a/30-data-center.png`：数据中心 50 份数据、50 个来源数据集、5,000 条已保存记录。

**代码证据（本次阅读）**
- `backend/src/ontology-kernel/contracts.ts:25-26,38-41,63-86`：`ModelDefinition/ModelRecord/ObjectRelease/Command`。
- `backend/src/ontology-kernel/object-release.ts:42-57,102-123,137-163`：对象作用域投影、合并、快照号、release 日志。
- `backend/src/ontology-kernel/service.ts:96-131`：`publishObjectRelease` 事务内生成新快照并移动 active。
- `backend/src/ontology-kernel/internal-model-writer.ts:193`；`backend/src/ontology/write-model-channel.ts:18`：`auto-*` 内部草稿。
- `backend/src/ontology-kernel/platform-service.ts:50-62,110-119,221-243`：语义读、实例页、版本目录。
- `backend/src/ontology-kernel/controller.ts:56-57,80-89`：执行/运行时 version 跳过、semantic 路由。
- `backend/src/data/platform-records.ts:72-75,144-162`：数据中心经内核 `putObject` 写实例。
- `backend/src/ontology-kernel/neo4j/store.ts:19-20,97-110,173-205`：workspace lockVersion、模型修订、对象/关系实例。
- `backend/src/ontology-kernel/platform-state-read.ts:16-24,32-66`：PG `object_state` 叠加。
- `frontend/packages/workbench/src/features/ontology/kernel/ModelVersionDirectory.tsx:41,49,71,85-86`。
- `frontend/packages/workbench/src/features/ontology/kernel/workbench/sections/ReleasesPage.tsx:36,54,58-60`。
- `frontend/packages/workbench/src/features/ontology/kernel/workbench/OntologyWorkbenchEditor.tsx:277-284`。
- `frontend/packages/workbench/src/features/ontology/kernel/workbench/ObjectDirectoryPage.tsx:42-49,78-81,99-108,124`。
- `frontend/packages/workbench/src/features/data/OntologyObjectDataPreview.tsx:44-76`。
- `frontend/packages/workbench/src/services/object-publication.ts:13,45-91`。

**文档证据**
- `docs/adr/0017-neo4j-ontology-authority.md:19-24`。
- `docs/adr/0018-workspace-active-model-contract.md:23-32`。
- `docs/adr/0019-kernel-first-internal-model-changes.md:44,91-95`。
- `docs/adr/0020-ontology-version-terminology.md:23-32,52-63`。
- `docs/adr/0021-object-release-log.md:11,17-29,45-62,82`。
- `docs/architecture/ontology-center-target-architecture.md:13,75,125-131`。
- `docs/superpowers/plans/2026-11-16-ontology-object-release.md:9-14,29-31,40-51`。
- `docs/development/2026-11-24-ontology-center-list-landing.md:84-98`。

## 附录 B 未完成/待验证（TODO）

- 未验证对象发布命令的真实 HTTP 往返（需写入，本次禁止）；依据代码与计划文档判断「已实现」。
- 未打开「发布对象版本」弹窗（当前版本为 published，按钮 disabled）；文案依据 `OntologyWorkbenchEditor.tsx:311-320`。
- 未确认 `auto-*` 在当前实例中是否存在（版本页只显示 1.0/1.1）；「曾经存在」依据 `2026-11-24` 文档 §5 的真实数据与 ADR 0019。
- 未验证语义版本/动作/绑定的真实数据（本实例为空）；五层方案中的语义/动作部分是【文档声称】＋【代码存在】，不是生产数据验证。
- 未做数据中心 50 个资产与 5,000 条实例的全量对账；只抽样 `ot-mfg-0001` 的 100 条。
- 未评估发布批次对现有应用中心/图表 pin 的具体数量与兼容成本（P2 输入）。
