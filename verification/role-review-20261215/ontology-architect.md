# MetaOntoOS 多角色审视 · 本体架构师报告

- 角色：本体架构师（只读审计）
- 共享计划：Timeline tree=`tree-a535831ebf1b7c5d`，支持任务 `multi-role-review`
- 代码基线：`HEAD=ce0ef4cc`；`3fffd750..HEAD` 在 `backend/src`、`frontend/packages/workbench/src`、`integrations/dsh-workbench/src`、`docs/api`、`docs/adr`、`docs/superpowers/plans` 无差异，故代码事实与线上验收版本 `3fffd750` 一致。
- 依据：ADR 0024、2026-12-10 实施计划、语义服务契约、线上验收记录与归档、`backend/src/ontology-kernel`、`backend/src/ontology`、`backend/src/recognition`、`backend/src/data`、`frontend/packages/workbench/src`、宿主 `semantic-api-host.mjs`。
- 边界：未修改 backend/frontend/docs；未访问或写入生产；线上事实只引用归档与验收记录；本报告仅写本文件。
- 结论口径：严重度 **P0（阻断/必须先修）> P1（高）> P2（中）> P3（低）**。

## 0. 结论摘要

1. **`models/active?typeId=<文件采纳创建的类型>` 的 502 不是 active 指针指错，也不是后端读不到版本。** 后端 `activeModel(typeId)` 返回的是 `ot-acc-retest1212@1.2`（published，目录标记 `active:true`）。直接原因是宿主 `readActiveModel` 要求类型记录必须是「恰好一个 objectType 且 id===modelId」，而该记录有 3 个 objectTypes，于是宿主在 `semantic-api-host.mjs:261` 返回 502。**更深层根因是采纳写路径把候选对象类型追加进目标类型模型的 `objectTypes`，违反 ADR 0024「一个对象类型 = 一个独立版本化模型」；内核校验、发布、目录又默认放行这种 legacy-library 形状，坏数据因此进入 active。** 不能在宿主简单放宽 261 行——那会把多类型记录当单类型服务，后续读/写语义仍是错的。
2. **ADR 0024 的核心不变量没有在内核写边界成立**：
   - 文件采纳后：单类型模型变成多 objectType 模型（P0-1）；
   - 跨类型关系：发布校验允许定义引用外部类型，但实例校验 `MODEL_MISMATCH` 使两个独立类型模型之间的真实关系实例无法写入（P0-2）；
   - 对象/关系主键只按 workspace 建键，不含 typeId，不同类型写同一个 `objectId` 会覆盖（P0-3）；
   - 内部 `auto-*` 草稿发布为用户版本后从不回收，后续采纳/登记仍以旧草稿为 head，下一次发布可能静默丢掉已发布修改（P1-1）。
3. **真正可用的管理动作**：新建对象类型草稿、保存草稿、从已保存版本复制新版本草稿、发布前结构校验、发布单类型版本、按 typeId 读取（仅单类型形状）、通过内核命令 `activateModel` 回退（仅 API/命令层）。**不可用或未闭环**：UI 回滚、真正的版本对比（组件未挂载）、退役/删除类型或版本、元数据重命名、发布审批、草稿丢弃；发布保护只覆盖旧对象发布路径且实际已成 no-op。
4. **状态模型自相矛盾（问题 b）**：`ModelRecord.status`（draft/published）是版本文档状态；每 `modelId` 一个 active 指针；`activateModel` 可把指针移回任意已发布版本。注释/契约却把 active 称为「该类型最新正式版本」。回退后「active」不再等于「最新发布」，且对已发布但非 active 的版本再次 `publishModel` 只返回 `already:true`、不移动指针；要向前恢复只能再次调用 `activateModel`。前端左侧「未发布草稿」还来自旧对象级 release 日志，与页头读内核状态同屏矛盾。PG 工作区快照/`workspaceRevision`、`publishObjectRelease`、`/api/ontology/model/publish` 等整库批次遗产仍部分存在。
5. **对象实例维护（问题 d）**：后端 `PlatformRecordService.write(typeId, …)` 已能对「任意声明了该 typeId 的 active 已发布模型」写入，且最终经内核 `putObject` 命令；问题在前端 `PlatformRecordsPanel` 仍调用退役的 `workspaceActiveModel(catalog.models)`，目录不再发 `workspaceActive` 后回退到排序第一个 `active` 模型，因此下拉只列那一个类型的 `objectTypes`。同时内核没有 type→active 的统一解析 API，平台记录/数据映射/登记采纳/宿主各自扫描或解析——写入权威仍归内核事务，但「类型解析权威」分散在四个调用方。多类型复合模型会让这些解析语义进一步分叉，对象 ID 冲突也会让「类型内稳定」失真。
6. **发布校验、失败隔离与上一可用版本保护（问题 e）**：内核 `publishModel` 在单个 Neo4j 写事务内校验后再置 published 并移动 active 指针，校验/CAS/授权失败前置回滚，这一点是成立的。但 `publishModel` 没有数据兼容/类型删除/消费者影响守卫；原 `ReleaseDataGuard` 只挂在 `publishObjectRelease`，且依赖已退役的 workspace 级 active 指针，ADR 0024 后 `verifyReleaseData` 在 `platform-service.ts:292` 直接 `return`。因此类型版本发布没有自动「上一可用版本保护」，只能事后人工 `activateModel`；`checkModel` 也只会返回第一条校验错误码且仅作建议，服务端发布不要求先 check。

---

## 1. 判断基准：ADR 0024 的五条不变量

| 编号 | 不变量（来自 ADR 0024 / 实施计划） | 当前实现 |
| --- | --- | --- |
| I1 | 对象类型是唯一可发布、可版本化单位；`modelId` = 类型 id，`version` = 类型版本；一个模型只含这个对象类型 | 新建类型/复制版本遵守；识别采纳 create 对象候选破坏（P0-1）；内核写边界未拒绝 |
| I2 | 关系类型归起点类型；角色可引用库内其他类型；关系实例归起点类型命名空间，参与者引用稳定 objectId | 定义层角色允许外部类型（`validation.ts:331`），但实例层 `MODEL_MISMATCH` 不允许（P0-2） |
| I3 | 实例跟随类型；不因发布新版本隐藏旧实例；按请求类型版本解析字段，不存在字段读为空；保留写入时类型版本用于追溯 | 单类型模型对象列表/表格跨版本；`paths()` 与关系基数仍按版本过滤（P2-2）；字段未按版本投影、写入时类型版本在列表中丢失（P2-3） |
| I4 | 默认读各类型最新已发布版本；复现按类型显式 pin `typeVersion`；不承诺跨类型同一时点快照 | active 指针 = 当前生效而非最新已发布；`typeVersion` pin 仅宿主转发；回退后语义冲突（P1-4） |
| I5 | 内核是唯一模型权威；所有写经命令；无工作区整库版本、无发布批次、`publishObjectRelease` 与整库 `publishModel` 退役 | 对象/关系写入经内核；仍有 `publishObjectRelease`、`/api/ontology/model/publish`、workspace 级 active 指针/旧读取路径（P1-3） |

---

## 2. 状态模型与自相矛盾（问题 b）

### 2.1 实际存在的状态轴

| 状态/计数 | 载体 | 语义 | 证据 |
| --- | --- | --- | --- |
| `ModelRecord.status` | 每个内核模型修订 | `draft` / `published`，是**修订记录**状态；未发布版本可反复保存，一旦版本发布 `saveModel` 报 `MODEL_IMMUTABLE`；`publishModel` 把当前修订再追加一个新的 `published` 修订 | `contracts.ts:26`；`service.ts:74-83`；`store.ts:103-117` |
| `ModelRecord.revision` | 每个 `(modelId,version)` | 该版本自己的内核修订号；发布后修订号 +1（状态切换也占修订），不等于类型版本号 | `service.ts:77,83`；`contracts.ts:26` |
| 每 `modelId` active 指针 | `OntoKernelActiveModel` | 当前生效版本；`publishModel` 发布后移向新版本；`activateModel` 可移向任意已发布版本 | `store.ts:148-154`；`service.ts:83,84-95` |
| 内部 `auto-*` 草稿 | `onto_kernel` 中同模型下的 draft 版本 | 不进入用户版本列表，但它是采纳/登记的 head，且优先于 active 发布版本 | `store.ts:93-98`；`internal-model-writer.ts:192-217`；`repository.ts:494-497` |
| 工作区整库 active（legacy） | `activeModel(config.workspaceId)` / `activePublication` | ADR 0024 清退旧库后应为空；但旧字段、旧路由、promotion 仍引用 | `platform-service.ts:219-221,272-312`；`app.ts:321-333`；`repository.ts:305-335` |
| PG `workspace.revision` / 冻结快照 | `metaontoos_ontology.workspaces` | 业务元数据/旧归档；`kernel-first` 登记、adoption、镜像状态仍读取它；验收 §2 的 503 即来自快照 revision 与 head bootstrap 规则 | `repository.ts:62,72-92,485-499`；`docs/development/2026-12-14-prod-lifecycle-user-acceptance.md:23` |

### 2.2 矛盾点

1. **active 被同时定义成「最新正式版本」与「当前生效指针」**：ADR 0024 第 5 条写「每个类型有独立的 active 指针（= 最新正式版本）」；`service.ts:84-95` 的 `activateModel` 允许把 active 回退到旧版本；`contracts.ts:29-31` 与 `platform-service.ts:98-100` 注释仍称 active = latest published。回退后没有「最新已发布」的独立字段或计算，任何按 active 推断「最新」的消费方都会得到不同答案。UI `ModelVersionDirectory.tsx:36-49` 仅在无 active 时才用 revision 排序的「最近发布」，说明作者已意识到二者不同，但模型术语未统一。
2. **对已发布但非 active 的版本再次 publish 不会恢复生效**：`service.ts:82` 只返回 `already:true` 和原修订回执，不移动指针；`platform-service.ts:76` 的 `publishModelVersion` 同样提前返回。因此「回退后用发布按钮滚回」不可行，只能再发 `activateModel`。这既没有 UI 入口，也没有接口文档提示（API 契约只把 `activateModel` 当回退动作）。
3. **草稿版本是多分支、无父版本关系的**：`saveModel` 只 CAS 指定的 `(modelId,version)`；`previous.status==='published'` 才拒绝。两个不同版本号可各自 `expectedRevision:0` 创建、并行保存、先后发布，没有 base/successor 校验，也没有「一个类型一个工作草稿」。`workspace-state.ts:176-187,196` 的 `createVersion`/`copyVersion` 和 `RecognitionToolPanel.tsx:489-501` 的 `nextVersion` 都是客户端启发式。旧草稿与新 active 可长期并存，发布任意分支即成为生效版本——状态不是线性版本链。
4. **「已发布」有两套来源**：页头/摘要读内核 `editor.saved.status`（`OntologyWorkbenchEditor.tsx:96,106`），左侧对象树与对象标题用 `objectPublicationLabel(model,id)` 读旧 `model.working.releases`（`ObjectDirectoryPage.tsx:30-47`）；编辑页并未把 `published`/`modelVersion` 传给 `ObjectDirectoryPage`（`OntologyWorkbenchEditor.tsx:222-233`）。所以新内核类型模型已发布时，左树仍可能显示「未发布草稿」或对象「版本」页签仍读旧 release 日志。**统一事实源应是内核 `(modelId,version).status`，旧 `releases` 只能作为初始迁移数据。**
5. **整库模型状态残留**：`publishModelVersion` 以 `config.workspaceId` 为目标（`app.ts:332`），`publishObjectRelease` 仍以 workspace/模型级 active 快照工作（`service.ts:96-132`），`ObjectTypeDirectory.tsx:22-26` 仍注释「整库模型是本体库的发布批次」，`app.ts`/`repository.ts` 仍保留旧 `/api/ontology/objects/query`、`/measures/query` 等读路径。旧库清退后这些路由要么 503/404，要么在 workspace active 尚存的环境里盖住新的类型列表（`OntologyModelWorkspace.tsx:66-77,157-170` 以 `activeSnapshot.record` 是否存在切换整套落地页）。
6. **内部 `auto-*` 草稿是事实上的第二稿本**：同一类型的 `auto-kf-*` 采纳草稿、`auto-reg-*` 登记草稿与用户版本并存；`listInternalDrafts` 返回所有 `auto-` draft，多于一个就 `INTERNAL_DRAFT_AMBIGUOUS`（`internal-model-writer.ts:195-201`；`store.ts:93-98`）。版本目录把它们藏进「内部工作副本」区域（`ModelVersionDirectory.tsx:97-100`），但 head 解析优先选它（详见 P1-1）。

---

## 3. 全生命周期管理动作现状（问题 c）

| 管理动作 | 产品可用性 | 实际行为 / 证据 |
| --- | --- | --- |
| 新建对象类型（草稿） | ✅ 可用 | `workspace-state.ts:157-170` 生成单对象 `emptyTypeModel`，`save()` 走 `saveModel`；线上验收 29/29 断言通过 |
| 保存草稿 / 修改 | ✅（单类型模型） | `workspace-state.ts:249-267`；`service.ts:74-78`；已发布版本不可改（`MODEL_IMMUTABLE`，`service.ts:76`）。多类型坏模型仍能保存/发布（P0-1） |
| 发布前校验 | ⚠️ 部分 | `session.check` → `POST …/versions/:version/check` → `checkModel`；只做结构/引用校验，只返回**第一条**错误码（`platform-service.ts:254-270`、`validateModel` 每处 `fail` 首个错误）；不含实例数据、消费者影响、外部类型存在性；服务端发布不要求先 check |
| 发布类型版本 | ✅（单类型模型） | `session.publish()` → `publishModel`（`service.ts:79-83`）：校验后置 published、追加修订、移动 active；验收 1.0→1.1 通过；无数据/兼容守卫（P1-2） |
| 按类型读取 active | ⚠️ 单类型可用；多类型 502 | 后端 `platform-service.ts:219-222` 按 typeId 直接读 active；宿主 `semantic-api-host.mjs:243-262` 的形状检查会把多类型记录变成 502（P0-1） |
| 复制 / 另存新版本草稿 | ✅ 可用，但无约束 | `workspace-state.ts:176-187`（从任意已保存版本复制）、`:196`（从当前编辑器复制）、`ReleasesPage.tsx:46`「复制到新版本」；`RecognitionToolPanel.tsx:473-503` 把 `auto-*` 草稿提升为用户版本。**无**版本号递增/唯一性/基线字段校验；可产生并行草稿分支；`auto-` 前缀未被保留给内部通道 |
| 版本对比 | ❌ 产品不可达 | `ModelVersionCompare.tsx:119` 与 `version-compare.ts` 只有测试直接引用；生产组件无任何导入。测试反而断言不挂载：`frontend/packages/workbench/tests/model-workspace-components.test.mjs:491`、`version-compare-panel.test.mjs:180`。且只比 typed core 的对象类型/属性/关系（`version-compare.ts:10-11` 明说 actions/flows/bindings/rules 不在范围），没有动作/绑定/语义/数据影响与消费者差异 |
| 回滚到历史版本 | ⚠️ 仅内核命令层 | `activateModel` 在 `service.ts:84-95` 实现，`ontology-kernel-service.test.ts:161-194` 有单测，`ontology-rollback-drill.test.ts:78-105` 的演练对象是旧 workspace 整库模型；前端没有任何代码发送 `activateModel`，`ModelVersionCompare` 无回滚按钮（`version-compare-panel.test.mjs:46`）。宿主 `validCommand` 允许转发（`semantic-api-host.mjs:110`） |
| 回滚后再前进 | ⚠️ 仅 activateModel | 对已发布非 active 版本 `publishModel` 返回 `already:true` 且不动指针（`service.ts:82`）；`publishModelVersion` 提前返回（`platform-service.ts:76`）；只能再调 `activateModel`（单测 `ontology-kernel-service.test.ts:182-184` 明确如此） |
| 重命名对象类型 | ⚠️ 仅随新草稿版本改显示名 | 类型 `id` 保存后不可改（`workspace-state.ts:189-194`）；`name` 在 `working.objects[0].name`，只能改草稿并发布新版本生效；没有独立重命名/改 key 命令；`type-model.ts:10-11` 说明标识一次创建不变 |
| 退役 / 删除类型或版本 | ❌ 无 | 命令集合只有 saveModel/publishModel/activateModel/adopt/putObject/putRelation/publishObjectRelease（`contracts.ts:87-92`、`controller.ts:70`、`semantic-api-host.mjs:110`）；无模型删除/退役/弃用命令或状态。`validateModel` 要求 `objectTypes.length>=1`（`validation.ts:313`，`EMPTY_MODEL`）；已发布版本不可改（`MODEL_IMMUTABLE`）；平台记录删除也显式 501（`platform-records.ts:193-205`） |
| 发布审批 | ❌ 无 | 只有授权动作 `model:publish`（`service.ts:35`）+ 前端确认弹窗（`OntologyWorkbenchEditor.tsx:300-305`）；没有待审批/通过/驳回状态、审批人、双人复核、变更单号；`saveOperation` 只记录 principal/digest/result（`service.ts:147`、`contracts.ts:97`），可算发布审计但不是审批 |
| 对象实例维护（平台记录） | ⚠️ 后端任意类型；UI 只列一个 | 后端 `PlatformRecordService.write(typeId,…)` 扫描 active 已发布模型并 `putObject`（`platform-records.ts:96-110,144-163`）；前端 `PlatformRecordsPanel.tsx:26,54` 只用 `workspaceActiveModel` 返回的单个模型，故下拉只列那一个模型的 objectTypes（P1-5）；删除对象记录固定 501（`:199-204`） |
| 读取历史修订 | ✅ 可用 | `GET …/models/:modelId/versions/:version?revision=N`（`controller.ts:117`）与 `session.readVersion`/编辑页历史读取；但也会读出草稿/旧草稿修订，外部契约与实现不一致（P2-4） |

---

## 4. 缺陷清单（按严重度）

### P0-1（阻断）文件采纳 create 对象候选把多个 objectTypes 写入同一类型模型 → 违反 ADR 0024，并引发 `models/active?typeId` 502

**现象与证据**

- 线上验收记录直接写明：`models/active?typeId=<文件创建的类型>` 502「本体数据服务返回的不是对象类型版本」；「该类模型含 3 个 objectTypes（目标类型 + 2 个被采纳候选类型），而类型版本判定要求『单类型且 id === modelId』」（`docs/development/2026-12-14-prod-lifecycle-user-acceptance.md:17,19,49`；归档 `verification/prod-lifecycle-20261211/agent-b/k-retest-type-readback.json:4-14` 的宿主响应；`retest-4c.json` 的 `active-before`/`active-after` 均为 502，同时目录可见 `ot-acc-retest1212@1.2` 为 `published` 且 `active:true/activeInModel:true`）。`evidence.json:167` 中「active 指针指向工作区 cloud-platform/auto-*」的推断与目录数据矛盾，应废弃。
- **采纳写路径**：`adoptRecognitionCandidates` 把每个 `kind==='object'` 的候选直接 `next.working.objects.push(...)`（`backend/src/recognition/domain.ts:98-118`，关键是 `:114`；`:161-166` 返回单个合并模型）；`planKernelAdoption` 对 `base.definition` 调用它（`backend/src/recognition/repository.ts:277-297`，`:289`）；`KernelFirstRecognitionAdoption` 把整个 workbench model 用**目标 `modelId`** 投影成 `ModelDefinition` 并写入类型模型（`backend/src/recognition/kernel-first-adoption.ts:82-87,182-190`）；`projectAdoptionDefinition` 不裁剪/拆分多出的对象类型。
- **用户发布路径**：`RecognitionToolPanel.publishAdoptionNow` 搜索 `auto-*` 草稿，把 `{...draft.definition, version: targetVersion}` 直接 `saveModel` 后 `publishModel`（`frontend/packages/workbench/src/features/ontology/kernel/workbench/RecognitionToolPanel.tsx:473-503`，关键 `:482,499,501`）；不校验目标类型的对象类型数。
- **内核校验未拦截**：`validateModel` 只在 `:320` 用 `objectTypes.length===1 && objectTypes[0].id===modelId` 判定 `typeModel`；`saveModel`/`publishModel` 接受任何 objectTypes 非空且结构合法的定义（`backend/src/ontology-kernel/validation.ts:311-335`；`service.ts:74-83`）。`multi-object` 只是被当作 legacy library，不会报类型形状错误。`frontend/.../type-model.ts:83-91` 的 `newTypeIdentity` 只保护「从未保存过」的本地草稿；已保存的 `auto-*` 草稿/已发布模型完全绕过。
- **下游双形状判定**：`platform-service.ts:106`（page）、`:177`（semanticTable）用相同的 `length===1 && id===modelId` 判定 `typeModel`；多类型复合模型被判为 legacy → 不开 `allVersions` → 发布新版本后旧实例被 `r.modelVersion=$version` 隐藏（`neo4j/store.ts:59`）；`item.model` 不归一化为请求版本。宿主 `semantic-api-host.mjs:261` 则在 active 读取时直接 502。目录只取 `objectTypes[0]` 投影 `objectTypeId/objectTypeName`（`platform-service.ts:244-245`），被合并的候选类型没有独立模型/active/版本，无法作为对象类型列出或访问。
- **线上数据**：`k-models.json`/`retest-4c.json` 中同时存在 `cloud-platform/auto-kf-acceptance-20261211` 等内部草稿与组合模型；验收记录 §5 也标记了待清理项。

**影响**：任何使用 `models/active?typeId` 的消费方（宿主工具、图表、对象查询、数据服务、数据中心类型读取）对该类型不可用；type-first 对象/表格读丢失历史版本实例；候选类型无法独立版本化，违反 ADR 0024 验收 1/2/4；后续编辑会继续放大复合模型。

**不违背 ADR 0024 的最小修正（按顺序）**

1. **写路径止血（采纳侧）**：对目标为已发布单类型模型（或任何 type-shaped 模型）的 `adoptRecognitionCandidates`，在 `planKernelAdoption`/`kernelAdoptionSelections` 阶段拒绝会新增 objectType 的候选（`mode:'create'` 的 object 候选，以及依赖这些新类型的 relation 候选），返回专用内核错误码（如 `ADOPTION_OBJECT_TYPE_CREATE_UNSUPPORTED`），提示「该候选是新对象类型，须作为独立本体创建并发布，不能并入目标类型版本」。保留 `link-existing`（不新增对象类型）与不新增类型的属性/绑定候选。若要支持「一次采纳两个新对象类型」，须编排为各自独立类型模型（目标类型 + 候选类型各自 `modelId=typeId`）而不是合并进目标模型；最小修复可先只拒绝并给明确指引。
2. **内核不变量（防再次进入）**：在 `saveModel`/`publishModel` 的同一校验层加入类型模型形状不变量，例如 `assertTypeModelShape(previous, next)`：若某 `(modelId,version)` 的既有修订或新定义满足 `modelId` 是对象类型（如 `objectTypes.length===1 && objectTypes[0].id===modelId`，或显式 `modelKind:'type'`），则任何修订必须保持「恰好一个 objectType 且 id===modelId」，否则 `TYPE_MODEL_MULTIPLE_OBJECTS`/`TYPE_MODEL_SHAPE_INVALID`；对通过类型化入口（前端/采纳/登记）创建的新模型直接要求该形状。为兼容测试/迁移期的 legacy library，建议在定义上引入显式 `modelKind` 或仅允许既有 legacy 模型只读，而不是继续用「长度+id」猜类型。**注意**：此不变量必须在 `saveModel`（草稿进入时）就拦截，不能只在宿主读时拦截；否则错误仍会写进内核。
3. **统一判定**：抽取共享的 `isTypeModel(definition)` 规则供 `validation.ts`、`platform-service.ts` 的 page/semanticTable/paths、宿主 `semantic-api-host.mjs:189-193,261,280`、图表宿主和前端 `type-model.ts` 使用，并加跨层契约测试。宿主对不符合不变量的存量记录返回明确的域错误（如 409 `TYPE_MODEL_SHAPE_INVALID`，附修复指引），而不是泛化 502；**不要改 261 行去接受多类型记录**。
4. **存量修复（一次性、需备份）**：盘点所有 `objectTypes.length!==1 || objectTypes[0].id!==modelId` 的已发布模型。对每个复合模型：备份 Neo4j/PG；将非主对象类型拆成各自 `modelId=typeId` 的 `1.0` 类型模型（只带走属于该类型的属性/关系/绑定/动作/规则/语义），关系类型按 `relationOwner`（`object-release.ts:11-18`）归起点类型；主类型发布新版本（如 1.3）只保留自身及引用外部类型的角色，非主类型各自发布 `1.0` 并建 active；旧复合版本保留为历史只读，不原位改写已发布修订。修复脚本/工具必须走内核校验或与之等价的纯校验，不能直接拼 Cypher 作为第二权威；对仅用于验收的 `ot-acc-retest*` 可在确认后重建，不要在生产静默删除历史。修复后逐类型验证 `models/active?typeId`、`objects?typeId/typeVersion`、旧实例可见性。
5. **发布校验**：`validateModel` 的类型模型分支不要只跳过角色闭包，还应验证引用的外部对象类型存在且已发布（见 P3-1），并在内核写边界拒绝再产生多类型目标模型。

**测试点**：`ontology-kernel-domain.test.ts` 增加「type model save/publish 增加第二个 objectType → 拒绝」；`recognition-kernel-first-adoption.test.ts` 增加「目标为真实 typeId 的单类型模型，create 对象候选 → 拒绝并保留 task 状态、不产生 draft」；宿主 `semantic-api-host` 单测：合法单类型 200、多类型记录返回明确域错误而非被当单类型；`ontology-kernel-platform-service.test.ts` 增加多类型形态负例；迁移脚本干跑统计并验证拆分后类型数、实例数、关系数、active 指针与 `models/active?typeId`；线上验收用至少一个文件采纳产出重新走一遍「上传→采纳→发布→按类型读」。

---

### P0-2（阻断）跨类型关系实例被 `MODEL_MISMATCH` 拒绝，ADR 0024 的跨类型关系只实现了定义层

**证据**

- 发布校验允许类型模型的角色引用外部类型：`backend/src/ontology-kernel/validation.ts:320-331`（`typeModel` 为真时跳过 `role.objectTypeIds` 必须在本模型的检查；单测 `backend/tests/ontology-kernel-domain.test.ts:24-32` 明确断言可发布）。
- 实例校验却要求每个参与者对象的 `model` digest 与关系输入 `model` 完全相同：`validation.ts:355-357`：`if(canonicalDigest(o.model)!==canonicalDigest(input.model))fail('MODEL_MISMATCH');`。`putRelation` 的 `model` 是关系所属的起点类型模型（`contracts.ts:73`；`service.ts:138-145`）；两个独立类型模型的对象 `model.modelId` 分别是各自 typeId，digest 不同 → 永远 `MODEL_MISMATCH`。只有把两端对象都写在同一复合模型里（正是 P0-1 的坏形状）才能绕过，所以线上“跨类型关系”通过的是复合模型路径，不是 ADR 0024 的两独立类型模型路径。
- `validateRelation` 的 `maxRelationsPerObject` 计数只统计同一 `modelId` 且同一 `model.version` 的关系（`validation.ts:358-360`）；发布新类型版本后旧版本关系不再计入，基数限制可被版本升级绕过。
- 关系存储本身支持参与者指向不同模型的稳定对象：`appendRelation` 以 `objectRevision` 关联参与者（`store.ts:205-213`），关系记录带 `model`（起点类型写入时的模型引用），没有存储层障碍。

**影响**：ADR 0024 §2/§4 与验收 4「跨类型关系（起点类型 + 目标类型）可保存、发布、读取」在独立类型模型上不成立；数据映射中的关系目标对象也受同一校验（`data-mapping/service.ts:92` 生成关系后 `source-import.ts:42→validation.ts:356`）。

**最小修正**

1. 删除「参与者对象的 `model` 必须等于关系 `model`」的要求；保留并强化 `role.objectTypeIds.includes(o.typeId)`（`validation.ts:357`）和对象存在性检查；参与者仍用稳定 `objectId` + `objectRevision` 记录。参与者对象可来自任意已发布类型模型（其当前记录读到的 `model.typeId` 即写时类型版本，供追溯）。
2. 关系基数的 `maxRelationsPerObject` 按关系类型聚合该关系类型的当前有效关系（至少同 `modelId`+`typeId` 跨所有已发布版本；不要按 `model.version` 分段），并保证发布新版本不重置限制。
3. `validateModel` 对外部角色做「存在且为已发布对象类型」校验（可注入类型目录查询，或放在平台层发布预检中并在内核事务内复核）；不要回到要求同模型的旧闭包。
4. 关系实例和对象实例一样按起点类型跨版本读取；`readRelation`/page/paths 的模型归属校验按 `relation.model.modelId` + `typeId` 维度，而非写时 `model.version` 维度（与 P2-2 一起修）。

**测试点**：两个独立单类型模型 A、B 均发布 1.0；在 A 中定义角色指向 B 的关系并发布；写 A 对象和 B 对象；`putRelation` 在 A 关系类型下引用 B 对象 → committed；发布 A 1.1 后，A 的 `active` 关系分页/`paths` 仍返回该关系；删除 B 对应角色/类型不匹配 → `PARTICIPANT_TYPE`；`maxRelationsPerObject:1` 在 A 发布 1.1 后第二次写仍 `RELATION_LIMIT`；映射 `targetTypeId` 为外部 B 类型时可生成关系实例。

---

### P0-3（阻断）对象/关系主键只按 workspace 全局建键，不含 typeId；跨类型同 ID 写入会覆盖另一类型实例

**证据**

- `GraphTransaction.key(...parts)` 只用 `namespace + workspaceId + parts`（`backend/src/ontology-kernel/neo4j/store.ts:29`）。对象节点键为 `key('object', objectId)`（`store.ts:158,183`），关系节点键为 `key('relation', relationId)`（`store.ts:207-213`）；`getObject(objectId, revision)`（`:156-160`）、`getObjects`（`:161-165`）、`objectRevisionIds`（`:170-177`）都以 objectId 定位，不带类型。
- `appendObjects` 以 `MERGE (i:OntoKernelObject {key:$key})` 复用同一对象节点，并在 `CREATE (r:OntoKernelObjectRevision …) SET i.currentRevision=row.revision` 时使新修订成为当前版本（`store.ts:183-190`）；类型切换只改变新修订的 `typeId`/`modelId`（`:188`）。没有 `previous.typeId === record.typeId` 检查。
- `putObject` 只按 objectId 查 previous 后递增修订（`service.ts:133-137`）；没有禁止改变 `typeId` 或跨类型占用；`PlatformRecordService.write` 的 `resolveActiveModel(typeId)`（`platform-records.ts:96-110,152-155`）也不会检查对象是否已被另一类型占用。`PlatformRecordsPanel` 使用用户自由输入的 `objectId`（`PlatformRecordsPanel.tsx:130`）。
- 映射生成的对象 id 带 typeId 摘要（`data-mapping/validation.ts:8` `mappingObjectId`），所以映射数据不会撞；但平台记录、采纳/登记与自定义来源物化可以撞。
- ADR 0024 §3 明确「`objectId` 在类型内稳定」；当前实现实际是「workspace 内全局唯一且可被跨类型改写」。

**影响**：这是多类型实例模型的阻断性缺陷：类型 A 的对象 `DEV-001` 被类型 B 写入同名 objectId 后，A 的 `listEntityIds` 按当前修订的 `typeId` 过滤（`store.ts:59`）看不到它，`readObject` 返回 B 的值；A 的数据等于被静默窃取/丢失，历史修订虽在但当前指向 B。跨类型关系参与者也会因 id 相同指向错误对象。关系同理会互相覆盖。

**最小修正（不改变内核唯一权威）**

- 首选：把对象稳定键改为 `(typeId, objectId)`（关系改为 `(modelId, relationId)` 或起点类型 + relationId），并在 `ObjectInput`/读接口带 typeId；这是最符合 ADR「类型内稳定」的长期方案，迁移旧对象用其当前 `typeId` 补齐命名空间。
- 最小止血替代：保持全局键但**强制对象身份不跨类型**：`putObject` 若存在 previous 且 `previous.typeId!==payload.typeId` → `OBJECT_TYPE_MISMATCH`；`appendObjects` 对新对象检查同 key 已有节点且 `typeId` 不同 → `OBJECT_ID_CONFLICT`（需查询/约束），并同样处理 relationId；文档明确 objectId 在 workspace 内唯一，UI/映射生成建议带类型前缀。无论哪种，`PlatformRecordService`/`putObject` 都必须在**内核事务内**做冲突检查（不能只在调用方）。
- 增加测试：类型 A 写 `shared-1` 成功；类型 B 写 `shared-1` → 被拒绝/独立存储，A 读回仍为 A 值且 A 的分页仍含它；同类型更新仍可递增修订；关系 ID 同理。

---

### P1-1（高）内部 `auto-*` 草稿成功提升/发布后不回收；后续采纳/登记继续以旧草稿为 head，可静默丢已发布修改

**证据**

- `RecognitionToolPanel.publishAdoptionNow` 只做 `saveModel` 新版本 + `publishModel`（`RecognitionToolPanel.tsx:473-503`），没有删除/标记/退役原 `auto-*` 草稿；内核命令集合也没有删模型或弃草稿命令（`contracts.ts:87-92`、`controller.ts:70`）。`publishModel` 与 `saveModel` 均不清理 `auto-*`。
- `InternalModelWriter.resolveHead` 在同模型存在 `auto-*` draft 时优先返回它，而不是当前 active 已发布版本（`internal-model-writer.ts:192-217`；`listInternalDrafts` `store.ts:93-98`）；`OntologyRepository.registrationContext` 同样优先 `internalDraft(modelId)`（`repository.ts:494-497`）；`KernelFirstRecognitionAdoption` 用 `writer.head` 作为 base 并把新变更追加进同一 `auto-*`（`kernel-first-adoption.ts:179-189`）；`registrationContext` 也是同样 head。
- 因此时间线可为：采纳草稿 D（基于 v1.1）→ 提升发布为 v1.2（D 仍在，内容=v1.2）→ 用户在工作台发布 v1.3（D 仍是旧 v1.2 内容）→ 再次采纳/登记：head 返回 D（旧 v1.2 基础）并追加变更 → 再发布下一版本 v1.4：复制的是从 D 来的旧内容，**v1.3 的用户修改被静默丢掉**。这与「上一可用版本保护」和企业数据追溯直接冲突。
- 同源失败隔离问题：`publishAdoptionNow` 用 `crypto.randomUUID()` 分别为 save、publish 生成 operationId，不处理 `state:'unknown'`/不 reconcile；若 saveModel 已提交但响应未知，重试会换新 operationId，可能撞 `REVISION_CONFLICT` 或生成重复草稿（`RecognitionToolPanel.tsx:496-502`）。

**最小修正**

1. 新增内核命令（仍由内核权威）：`promoteInternalDraft`（或 `retireInternalDraft` + 现有 save/publish 的组合）在**同一个内核事务**内完成：校验 `auto-*` 草稿仍是当前 head、expectedRevision 匹配、生成/保存目标用户版本、发布并移动 active、随后把该 `auto-*` 草稿标记为已消费/退役（不再是 head）。operationId 幂等，返回 receipt；未知结果用同一 operationId reconcile。这样 `publishAdoptionNow` 不再用两个随机操作拼两步。
2. 如果不想新增命令，至少在 promotion 成功后由服务端内部删除/归档该 `auto-*` 草稿，并让 `InternalModelWriter.resolveHead`/`registrationContext` 在每次解析时校验草稿基线（存 `baseDigest`/`baseVersion`）：若 `base !== active published`，返回 `INTERNAL_DRAFT_STALE`，不得静默采用旧草稿；调用方必须从当前 active 重建草稿。
3. `listInternalDrafts` 至少不应把「已被用户发布过内容的旧草稿」继续当 head；同时防止 `auto-` 用户版本碰撞（见 P1-6）。
4. 测试：模拟 D→v1.2→v1.3→新采纳→发布 v1.4，断言 v1.4 含 v1.3 修改且不丢；promotion 后 `head` 回到 active；模拟提交成功但响应丢失后用同 operationId 恢复，不产生 v1.3 重复或丢失；两个并发登记/采纳只能有一个 head 或明确 `INTERNAL_DRAFT_AMBIGUOUS` 而不自行选旧草稿。

---

### P1-2（高）类型版本发布没有任何数据/兼容/消费者保护；`ReleaseDataGuard` 在 ADR 0024 后成 no-op（问题 e）

**证据**

- `OntologyKernelService.publishModel` 只做 `validateModel(previous.definition,true)` → `saveModel(status:published)` → `setActiveModel`（`service.ts:79-83`）。校验仅覆盖定义结构与 sections 引用（`validation.ts:311-335`），不检查：删除仍有实例的类型/属性、必填变更、关系基数、数据服务/应用 pin、平台状态迁移。
- `PlatformKernelService.command` 只有 `publishObjectRelease` 设 `guarded`（`platform-service.ts:306-311`，`:307`）；`publishModel` 完全不调用 `verifyReleaseData`。
- 即使是旧的 `publishObjectRelease` guard，其读取的 `activePublication` 是 `getActiveModel(this.config.workspaceId)`（`platform-service.ts:272-278`）；旧库清退后无 workspace 模型 → `before=null`，提交后 `verifyReleaseData` 调 `activePublication` 得 `null`，`if(!next)return`（`:291-292`）→ 守卫永不生效。且 `ReleaseDataGuard` 用旧 `repository.queryObject` 的发布对象数据（`release-data-guard.ts:49-74,84-92`）而不是内核类型实例。
- `checkModel` 只返回第一条错误码（`:264-268` 的 `issues` 最多一项；`validateModel` 一遇错就 `fail`），UI 无法一次看到全部问题；`check` 只是建议，服务端 `publishModel` 不校验是否做过 check，也无审批。
- 正面事实：`publishModel` 的校验/保存/active 移动都在同一 `store.transaction` 内（`service.ts:54-149`），写前拿 workspace 节点锁（`store.ts:16-23`），回调异常时 Neo4j client DELETE 回滚（`client.ts:30-53`），提交结果不明由 operation marker 对账；所以纯校验失败/CAS 冲突/授权复核失败**不会**移动上一 active 指针。问题在「类型发布的额外业务保护」缺位，而不是事务内校验失败会改指针。

**最小修正**

1. 删除/替换仅服务旧对象发布的 `ReleaseDataGuard` 接线；为 `publishModel` 增加**内核写事务内的发布守卫端口**（由平台层注入数据探针，或在 service 层事务内调用）：在 `tx.saveModel`/`setActiveModel` 前基于 `previous active definition` 与候选定义检查：
   - 类型/属性/关系删除是否仍有当前实例（按类型 id/属性存在值计数，跨版本）；有则拒绝并提示先迁移/退役；
   - 已发布类型引用（外部角色）是否存在且已发布；
   - 必填/平台状态/身份规则等 schema 变化是否需要迁移；
   - 消费者影响（数据映射 run 的 `plan.model` pin、数据服务来源 pin、应用动作、AI 工具）——至少返回 warning，强约束由产品确认后决定是否阻断。
2. 守卫失败必须在写任何模型修订/active 指针前返回 `rejected`（或 `conflict`），保留上一 active；不要采用「先发布、读后补偿」的非原子模式作为终态；如确需保留后置补偿，只能用于外部副作用，且补偿必须是确定 operationId 的 `activateModel`，并明确可能被并发读取看见短暂新版本的窗口。
3. 对 `checkModel` 改为返回全部可收集 issue（或提供 `issues[]` 批量校验函数），并在 `publishModel` 中做同样的完整校验；审批需求（若产品要）通过新 ADR 定义在应用/审批域，不放进内核模型定义。
4. 测试：有实例的属性/关系类型/必需状态被删除 → 发布 rejected，active 指针不变且无新 published 修订；外部角色引用不存在类型 → rejected；注入探针异常 → 发布失败并保持上一 active；`publishModel`（而非仅有 publishObjectRelease）也调用守卫的回归测试；`checkModel` 报告全部问题；旧 workspace active 为空时守卫仍生效（确保不再依赖 `config.workspaceId` 指针）。

---

### P1-3（高）旧 `publishObjectRelease` 与 `/api/ontology/model/publish` 仍暴露，可绕过类型版本流程；整库批次遗产未清理

**证据**

- `Command` 仍包含 `publishObjectRelease`（`contracts.ts:87-92`），`controller.semanticCommand` 白名单包含它（`controller.ts:70`），`OntologyKernelService.execute` 完整实现（`service.ts:96-132`），宿主 `validCommand` 也允许它（`semantic-api-host.mjs:110`），前端 `workspace-state.ts:273-291` 仍保留调用方法（`readOnly` 时因 `activeModel()` 读 workspace 指针 404 失败，但其他调用方可直接发）。
- 若调用方把 `publishObjectRelease.payload.modelId` 指向单类型模型（有 active published 1.x + `auto-*`/用户草稿含 `sections.source`），代码会从 active 快照合并目标对象投影，调用 `nextSnapshotVersion` 生成新版本（数字 activeVersion → +1；否则 `snapshot-N`），保存为 published 并移动该类型 active（`service.ts:104-132`；`object-release.ts:137-163`）。这跳过了 `publishModel` 的常规版本流程/校验前检查，仍在 `sections.releases` 维护旧对象 release 日志；`PlatformKernelService.command` 对它调用 `verifyReleaseData`，但因 workspace 级 `activePublication` 为 null 而 no-op（见 P1-2）。
- `/api/ontology/model/publish` 仍通过 `semantic.publishModelVersion(identity, config.workspaceId, version)` 发布「工作区模型」（`app.ts:321-333`）；清退旧库后 workspace 模型不存在，`publishModelVersion` 会 503 `KERNEL_NOT_READY`/`MODEL_NOT_FOUND` 类似错误，不是类型发布入口。`publishModelVersion` 早返回 `already:true`（`platform-service.ts:76`）也不移动指针。
- 旧读路径 `repository.kernelModel` 仍按 `config.workspaceId` 查 workspace 模型（`repository.ts:305-335`），`app.ts:334-350` 的 `/objects/query`、`/measures/query` 仍走该路径；`ObjectTypeDirectory.tsx:22-26` 还把「整库模型」当发布批次。验收 §2 的 demo reset 503 也是这条旧 head/snapshot 规则触发（`docs/development/2026-12-14-prod-lifecycle-user-acceptance.md:23`；`repository.ts:72-92`）。

**最小修正**

1. ADR 0024 下将 `publishObjectRelease` 从「可执行命令」降级为明确拒绝：控制器/宿主/front-end 类型/服务都不再接受，或保留解析但返回 `LEGACY_PUBLICATION_DISABLED`（参考 `modeling.ts:168` 对 legacy publish 的处理），并从命令类型与回执校验中移除。删除 `publishObjectRelease` 前端旧方法/旧回执分支。
2. 将 `/api/ontology/model/publish` 标记退役（410 `LEGACY_MODEL_RETIRED`）或改为显式调用类型版 `publishModel`；移除 `publishModelVersion(workspace)` 的旧语义、`activePublication`/`rollbackPublication` 的 workspace 指针依赖（随 P1-2 新守卫替换）。
3. 旧 `/api/ontology/objects/query`、`/measures/query` 与 `ObjectTypeDirectory` 落地分支、`workspaceActiveModel` 回退：要么迁到 type-first 内核读取，要么统一返回 410/不在产品入口暴露；不要让其依赖已不存在的 workspace active 模型或盖住类型列表（`OntologyModelWorkspace.tsx:66-77,157-170`）。
4. 测试：命令白名单不含/拒绝 publishObjectRelease；`/api/ontology/model/publish` 返回退役错误；`models/active` 无 typeId 返回 404/null（不复活 workspace 指针）；旧对象查询路由不再被前端调用（契约/浏览器回归）。

---

### P1-4（高/中）`active` 与「最新已发布」语义冲突；回退只能走内核命令、无 UI；发布已发布非 active 版本不移动指针

**证据**

- ADR 0024 §5：「每个类型有独立的 active 指针（= 最新正式版本）」（`docs/adr/0024-object-type-only-versioning.md:43-44`）；但 `activateModel` 可把指针移回任意已发布版本（`service.ts:84-95`；单测 `backend/tests/ontology-kernel-service.test.ts:161-194`）；`contracts.ts:29-31` 注释与 `platform-service.ts:98-100` 仍写 latest。
- `publishModel` 对 `previous.status==='published'` 返回 `already:true` 而不 `setActiveModel`（`service.ts:80-83`）；`publishModelVersion` 对 published 也提前返回（`platform-service.ts:74-76`）。
- 前端无 `activateModel` 调用（全仓搜索仅契约/测试）；`ModelVersionDirectory.tsx:36-49` 当前版本/最近发布的文案混用；`ModelVersionCompare.tsx:97,191` 明确说对比及页面「不提供回滚」；测试 `version-compare-panel.test.mjs:46` 断言没有回滚按钮；`frontend/packages/workbench/tests/ontology-kernel-http.test.mjs:77-84` 只测命令转发。
- 回滚演练 `ontology-rollback-drill.test.ts:78-105` 的对象是 `workspace` 整库模型，未覆盖 ADR 0024 类型版本回退后的 type-first 消费、数据服务 pin、active 标注一致性。

**最小修正**

1. 语义定型：`active` 只表示「当前生效版本指针」，不承诺等于最新已发布；删除/改写 contracts、platform-service、ADR/契约里的「= 最新正式版本」表述（若产品仍要「最新发布」，另设计版本排序/时间字段，不能从 active 反推）。`catalog`/`models` 继续暴露 `active:boolean`；文档给出「回退后 active ≠ 最新发布」的状态表。
2. 明确对已发布非 active 版本的 `publishModel` 行为（二选一并写入契约）：(a) 视为幂等激活，移动 active（推荐与产品「发布即生效」一致，但需要显式语义/审计）；或 (b) 返回 `MODEL_ALREADY_PUBLISHED_USE_ACTIVATE` 409/422，要求 `activateModel`。两种都比现在「already:true 但什么也不变」清楚。
3. 前端版本页接入「设为当前生效」/「回退到已发布版本」操作：调用 `activateModel`，传当前 active 的 expectedRevision（需先读 active 记录或由 UI 目录的 active item 取得），确认弹窗说明只移指针不改历史/实例；成功后重新读取 active 标记；无权限/冲突时明确提示。若需要一键回滚上一 active，在服务端记录激活历史或让用户选已发布版本；不要伪造「上一版本」。
4. 测试：发布 1.0/1.1 → `activateModel` 回 1.0 → `models/active?typeId`、catalog、data explorer 默认、平台记录表单都显示 1.0；`publishModel` 对 1.1（非 active）按选定语义移动或明确拒绝；重复回执幂等；expectedRevision 过期冲突；UI/浏览器验收覆盖回滚后写入（写对象时用 1.0 的 model 定义）及再激活 1.1。

---

### P1-5（高/中）平台记录 UI 仍按退役的 `workspaceActiveModel` 选第一个 active 类型；类型→active 解析分散在四个调用方（问题 d）

**证据**

- 前端 `PlatformRecordsPanel.tsx:6` 导入 `workspaceActiveModel`；`:23-27` `const active=workspaceActiveModel(catalog.models)`；`:44` 载入 `active.model.modelId` 的模型；`:53-55` `types=currentDefinition.value.objectTypes`（仅该模型）；`:129` 下拉只渲染 `types`。`workspaceActiveModel` 在目录没有 `workspaceActive` 时回退 `models.find(item=>item.active)`（`services/semantic-model-selection.ts:18-22`；`declaresWorkspaceActive` 判据 `:7-9`）。ADR 0024 后 `catalog()` 不再发该字段（`platform-service.ts:98-100`），故总是回退到目录排序（`store.listPublishedModels` `ORDER BY modelId,version`，`store.ts:35-38`）的第一个 active 模型。验收 §4.1 已记录「下拉只列当前生效类型，其他不可选」。
- 同页业务对象浏览器已用 `catalogTypes(published)` 折叠为每 modelId 的 active 类型（`SemanticDataExplorer.tsx:7,94`；`semantic-type-selection.ts:8-23`），所以能切多个类型；两处选择规则不一致。
- 后端已经支持任意 typeId：`PlatformRecordService.resolveActiveModel` 遍历 `listPublishedModels()`，对每个 modelId 取 active record，匹配 `record.definition.objectTypes.some(type=>type.id===typeId)`，0 个 → 404 `PLATFORM_OBJECT_TYPE_NOT_FOUND`，多个 → 409 `PLATFORM_OBJECT_TYPE_AMBIGUOUS`；写时以 `{modelId:active.modelId,version:active.version,digest}` 作为 `putObject.model`（`platform-records.ts:96-110,152-155`），最终由 `service.ts:133-137` 的 `published()` 校验 active digest 并写入。
- 但内核没有 type→active 的解析 API；`ObjectInput` 要求调用方传完整 `model`（`contracts.ts:69`）。各调用方各写一套：
  - `PlatformRecordService.resolveActiveModel`：扫描全部已发布模型 + active 指针（`platform-records.ts:96-110`），含 1000 条 `listPublishedModels` 上限（见 P3-1）。
  - `DataMappingService.context`：`tx.listPublishedModels()` 中按 active 指针构建 targets（`backend/src/data-mapping/service.ts:48`）；`check`/`apply` 要求 `plan.model` 仍为 active（`service.ts:61`；`source-import.ts:53`）。
  - 登记/采纳：`registrationContext`/`InternalModelWriter.head` 按 `modelId=typeId` 优先内部 `auto-*` 草稿（`repository.ts:485-499`；`internal-model-writer.ts:192-217`）；`kernel-first-registration.ts:159-161` 直接 `modelId=input.typeId??workspaceId`。
  - 宿主：`models/active?typeId` 只按 modelId 精确指针（`platform-service.ts:219-222`）；typeId 读 page/paths 时由宿主 `resolveTypeVersion` 查 active 再改写为 modelId/version（`semantic-api-host.mjs:272-282,314-332`）。
- `PlatformRecordService.readRecord` 只校验 `record.typeId===typeId`（`platform-records.ts:112-115`），不校验类型 active/已退役；若 objectId 全局键碰撞，读到错误类型对象由 typeId 判断返回 404。历史读取 `history()` 同样只按 objectId+typeId 读。

**最小修正**

1. 前端最小修：`PlatformRecordsPanel` 改为 `catalogTypes(catalog.models)` 得到每个类型的 active 条目，类型下拉列全部 active 类型（名称用 `objectTypeName`/definition），选中后加载对应 `(modelId,version)` 的不可变定义；所有 `read`/`history`/`write` 仍传 `typeId`。加纯函数选择器与组件测试（构造 3 个 active 类型的 catalog，断言下拉 3 项、写第二个类型调用 `service.write(secondTypeId,…)`）。
2. 服务端统一：在内核读层/服务层提供 `resolveActiveType(typeId)`（或让 `putObject`/`putRelation` 的 payload 直接以 `typeId` 指定并内核内解析 active 模型），所有调用方复用同一逻辑；在 I1 不变量成立后它就是 `modelId===typeId` 的精确查找（O(1)），不再扫描全目录。`PlatformRecordService`、数据映射、登记、宿主均改用该入口，并移除 `config.workspaceId` 默认兜底。
3. 明确跨类型实例写入权威：**内核命令是唯一写入口**；`PlatformRecordService`/映射/登记不得直接写图（当前它们确实经 `kernel.execute`/`tx.appendObjects` 在内核事务内，符合；需把「解析 active 模型」和「写入」也收进同一个内核事务，避免预解析后 active 指针变化的竞态，`published()`/`source-import.ts:53` 的二次校验已部分覆盖）。若存在多个 active 模型声明同一 typeId（复合模型/遗留数据），在修复前应明确拒绝写入并返回 `PLATFORM_OBJECT_TYPE_AMBIGUOUS`（当前已是），不要猜测。
4. `readRecord`/`history` 补类型 active/生命周期校验；删除类型后再读应 404/410；记录删除需按 P1-6 生命周期设计决定，不要返回 501 以外静默。
5. 测试：3 个 active 模型 catalog → 平台记录下拉 3 个类型；选第二个类型写 `putObject` 携带第二个模型 ref；对复合模型里非法类型写入在修复前被拒绝或迁移后进入正确独立模型；active 指针在两类型间独立切换互不影响；同名 objectId 跨类型按 P0-3 处理。

---

### P1-6（中/高）生命周期闭环缺失：退役/删除/重命名/审批/草稿丢弃；版本号/分支/`auto-` 前缀无约束

**证据**

- 命令/状态只有 draft/published + active；`ObjectType`/`ModelDefinition` 无生命周期字段（`contracts.ts:5,25`），无 delete/retire/deprecate/rename 命令（`controller.ts:70`、`service.ts:35,74-145`、`semantic-api-host.mjs:110`）。`validateModel` 至少要求一个 objectType（`validation.ts:313`），用户无法删除类型最后一个对象；`saveModel` 对已发布版本 `MODEL_IMMUTABLE`（`service.ts:76`）。平台记录删除也 501（`platform-records.ts:199-204`）。
- 无发布审批状态机，仅 `model:publish` 权限与前端确认；`saveOperation` 只留 principal/digest/result（`service.ts:146-148`）。
- 版本标识只走 `identifier`/`publicSemanticId`（`validation.ts:7-10`；`controller.ts:24-27`）：允许任意非空字符串版本（如 `abc`、`1.0 beta`），未在 `saveModel`/`publishModel` 禁止用户版本以 `auto-` 开头；`InternalModelWriter.saveInternalDraft` 只要求 `version.startsWith('auto-')`（`internal-model-writer.ts:104-105`），反过来未阻止用户占用 `auto-*`。前端 `createVersion`/`copyVersion` 只检查 `version!==base.version`（`workspace-state.ts:176-187,196`），无递增/不重复/基线规则；`RecognitionToolPanel.nextVersion` 仅按 `x.y` 增 minor（`RecognitionToolPanel.tsx:430-434,489-501`），其他命名则 `base+'.1'`，不是内核规则。
- 多个草稿可并行：`saveModel` 只按 `(modelId,version)` CAS，不检查该类型是否已有其他 draft；发布任意一个即切换 active。没有 baseVersion/baseDigest/变更说明/审批人字段；无法从数据模型判断分支线。
- 前端「删除对象」「删除属性」只改当前草稿（`OntologyWorkbenchEditor.tsx:172-184,295-298`），不是类型退役/删除。

**影响**：无法安全下线类型或旧版本、无法处理只有草稿的错误版本、无法做职责分离发布；任意版本命名/分支让「最新」「回退」「消费方 pin」都缺少可判定语义；用户版本若取名 `auto-*` 会被内部通道 `listInternalDrafts` 当作 head 并隐藏（`ModelVersionDirectory.tsx:97-100`），可能被采纳/登记流程利用。

**最小修正（建议新 ADR 明确生命周期语义，不改 ADR 0024 的类型唯一版本单位）**

1. **草稿与版本命名**：`saveModel` 在类型模型上保留 `auto-` 前缀；用户版本禁止 `auto-`（或改用不可与用户版本冲突的内部命名空间）。可先要求版本形如数字版本（`^\d+(\.\d+){0,2}$`）或至少禁止空/任意字符；增加 `baseVersion`/`baseDigest` 字段用于 lineage 展示；或明确规定「同时只允许一个用户草稿版本」并让创建新草稿时 CAS 拒绝/接管旧草稿。
2. **草稿弃用**：新增内核命令 `discardDraft`（仅 status=draft 且从未 published；校验 expectedRevision；记录 operation；不动历史），用于清理自动草稿/误建草稿。注意不能删除已发布/有实例引用的版本。
3. **类型退役**：新增对象类型级生命周期（`active`/`retired`/`sunset`）或 `retireType` 命令；退役后默认 type-first 读写拒绝并给出 410/409 码，历史/显式归档仍可按权限只读；有数据、有消费者 pin 或仍被其他类型关系引用的类型退役需先迁移或显式确认。该状态可由内核模型元数据承载，但所有变更必须走命令并被审计；不要直接改 `ModelRecord.status` 的 draft/published 二元语义。
4. **删除**：已发布版本永久保留（可标记 `deprecated` 不允许新 pin，但历史可读）；只允许删除未发布草稿；类型删除视为退役 + 归档，不物理删图（保留历史修订/审计）；若产品坚持物理删除，需明确保留对象实例/关系/映射 run 的处理与备份回滚演练，不建议作为最小方案。
5. **重命名**：`typeId`、对象类型 `id`、`key` 创建后不可改（当前已如此）；显示名 `name` 可在草稿中改并随新版本发布（现有行为）；若产品要求不改版本即可重命名，新增 `renameType` 元数据命令并保留审计（不改变定义版本内容；需与内核摘要/版本摘要解耦）。
6. **发布审批**：若产品要求审批，属应用/审批域，新增发布申请/审批记录（PG 可存审批/审计），内核 `publishModel` 命令在服务端校验审批通过且请求 digest 与候选版本一致，再执行发布；审批不是内核模型定义字段，符合「模型权威在内核、审批/审计在 PG」。当前无此流程，先按「授权 + 确认」口径明确，不要宣称已有。
7. **测试**：草稿 discard 仅草稿可删、已发布拒绝；用户保存 `auto-x` 被拒；退役后 type-first `models/active`/objects 返回明确 410/404，历史版本显式读仍可；发布审批未通过时 `publishModel` rejected 且 active 不变；创建第二个并行草稿的行为按新规则断言；从旧版本创建新版本要求 base 存在/未发布等。

---

### P2-1（中）版本对比组件未挂载且只比 typed core，无影响分析

**证据**

- `frontend/packages/workbench/src/features/ontology/kernel/ModelVersionCompare.tsx:119` 导出 `ModelVersionCompare`，`version-compare.ts:154` 导出 `compareModelVersions`；全仓生产文件无其它 import，仅 `version-compare-panel.test.mjs` 挂载测试。测试明确断言版本页不挂载（`frontend/packages/workbench/tests/model-workspace-components.test.mjs:491`）及旧批次页不挂载（`version-compare-panel.test.mjs:180`）。
- `version-compare.ts:10-11` 注释：仅对象类型/属性/关系，「sections (actions, flows, bindings, rules, ...)」不在范围；`compareModelVersions`（`:154-161`）只统计 `objectTypes`、`properties`、`relations`。当 digest 不同但 typed core 相同，UI 只显示「差异可能位于未覆盖分区」警告（`ModelVersionCompare.tsx:99-105`）。`ModelVersionCompare.tsx:9-11` 的 `items` 来自当前目录页，跨页版本不可选（`:129-133,198-199`）。
- 前端 `ModelVersionCompare.tsx:97,191` 自己写明「对比只读，不保存、不发布、不回滚」；验收 §4.2 只提「发布后新建草稿置灰」等，无对比验收。

**最小修正**

- 在版本页/对象类型版本页正式挂载对比入口，并加载该类型**全部**版本（给目录 API 加 `modelId` 过滤或按 `modelId` 分页加载，避免只能比当前页）；增加差异范围至 `sections.source.working` 的 actions/flows/bindings/rules/identityRules/valueRules/measures/semantics（至少以 digest/分项 diff 展示），并显示实例数/受影响映射 run/数据服务 pin 的只读影响摘要（可由 `dataCenterImpact` 注入，缺省明确「未接入」）。
- 测试：浏览器/组件测试从版本页打开对比并选两个跨页版本；两版本只在 actions/rules 有差异时也能指出；无回滚/保存按钮；读取失败显示错误不显示为空差异。

---

### P2-2（中）`paths()` 对类型模型仍按写时 model.version 过滤关系；发布新版本后旧关系路径消失；基数按版本重置

**证据**

- `PlatformKernelService.paths`：`const relations=(await tx.listRelations()).filter(relation=>relation.model.modelId===q.modelId&&relation.model.version===q.version);`（`backend/src/ontology-kernel/platform-service.ts:123-129`，关键 `:127`）。没有使用 P1 已有的 type-model `allVersions` 逻辑；而对象/关系分页已对单类型模型用 `listEntityIds(...allVersions:true)`（`:106`、`store.ts:56-60`）。因此类型模型 1.0 时写入的关系，在发布 1.1 后查询 `paths?typeId=T`（宿主重写为 modelId=T,version=1.1）不会返回。
- `validateRelation` 的 `maxRelationsPerObject` 对关系按 `r.model.version===input.model.version` 过滤（`validation.ts:358-360`），新版本发布后计数归零，可重复越过上限。
- `DataMappingService.context`/`check` 用 `plan.model` pin 当前 active（`data-mapping/service.ts:48,61`），`source-import.ts:53` 要求 batch.model 必须等于 active；发布新类型版本后旧的 pin 映射 run 再次 apply/reconcile 会 `MODEL_NOT_ACTIVE`。这与 ADR 0024「pin 版本复现」的消费契约需要对齐（要么明确 apply 只能作用于 active 并给 re-pin 流程，要么允许已发布 pinned 版本的应用并保留授权/一致读）。

**最小修正**

- `paths` 对类型模型按 `relation.model.modelId===q.modelId`（或起点模型 id）取当前关系，不按写时 `version` 过滤；对 legacy library 模型保持原文。最好使用与 page/semanticTable 相同的 `isTypeModel` helper。补充跨版本关系路径测试。
- 基数计数按 `typeId` 的当前关系聚合跨版本（见 P0-2）。
- 数据映射：在 UI/契约明确 pin 的语义；若保留「apply 必须 active」则提供升级/re-pin 操作与差异提示，并测试旧 run 的报错码与可恢复路径。

---

### P2-3（中）读取未按请求 typeVersion 解析字段；写入时类型版本在分页/表格中被覆盖且未存 `source.typeVersion`

**证据**

- ADR 0024 §3：读取某类型时「按请求的类型版本解析字段，类型版本中不存在的字段读为空」，「实例保留…写入时的类型版本，用于追溯」（`docs/adr/0024-object-type-only-versioning.md:30-33`）；实施计划 P1.4 要求 `item.model` 归一化为请求版本、写入时类型版本放 `source.typeVersion`（`docs/superpowers/plans/2026-12-10-object-type-only-versioning.md:37,91`）。
- `OntologyKernelService.readObject` 返回 `object.values` 全部字段（`service.ts:164-175`），`PlatformKernelService.page` 仅对 type-model `item.model=start.model`（`platform-service.ts:109-113`），**不按请求版本过滤 values**；`semanticTable` 生成的列按请求版本定义（`:181-193`），但对象分页/单对象/关系读取仍返回旧属性值。单对象读取 `GET /objects/:id` 不带 typeVersion，返回写时 `model`；分页却把 `item.model` 改成请求版本（`item.model` 读请求版本、单对象读写时版本，二者不一致）。
- `SourceRef`/`ObjectInput` 中没有 `typeVersion` 字段（`contracts.ts:69-74`），全仓 `grep typeVersion` 仅见于宿主/图表前端，不在 backend。图上写时 `modelVersion` 仍在修订里（`store.ts:188`），但公开响应对象读取时被覆盖，追溯字段未按计划落 `source.typeVersion`。
- `page()` 对 type model 的判断仍是 P0-1 的 `length===1 && id===modelId`（`platform-service.ts:106`），复合模型下历史对象按版本隐藏。

**最小修正**

- 读投影：在 `readObject`/`page`/关系/路径读取中，对 `typeId` 找到请求版本声明的属性集合，输出只保留声明字段（缺失字段按约定为空/不出现；注意区分 `null` 与缺省，并在契约写明）；或新增 `storedValues` 字段保留原值但默认字段解析按当前版本。单对象接口补 `typeId`/`typeVersion` 可选上下文，与分页一致。
- 在 `ObjectRecord`/`SourceRef` 增加写时 `typeVersion`/`model` 的独立 provenance 字段（计划命名 `source.typeVersion`），`page()` 归一化 `model` 时不要抹掉写时版本；历史接口返回写时版本；测试发布 1.1 删除属性后：请求 1.1 的 values 不出现该属性，`source.typeVersion` 仍指向写时版本 1.0。
- 与 P0-1 共用 helper 判断 typeModel。

---

### P2-4（中）内核详情/目录暴露草稿与 `auto-*`，与契约「读接口只暴露已发布版本」矛盾

**证据**

- `controller.ts:117` 的模型详情 `GET /api/ontology/kernel/models/:modelId/versions/:version` 调 `service.model` → `kernel.readModel` → `tx.getModel`（`service.ts:159-163`），不检查 `status`；`PlatformKernelService.models()` 列出 `listModels` 全部当前修订（含 draft，`platform-service.ts:227-253`；`store.ts:40-49` 不加 status 过滤）；目录项带 `status` 字段（`contracts.ts:37-46`）。
- 契约 `docs/api/2026-10-30-semantic-service-contract.md:68-70` 写「读接口只暴露已发布的本体版本；已发布但未 active 的历史版本可显式读，草稿、未发布版本不在对外范围内」，且 `:246-259` 的 ADR 0024 规则也未说明草稿例外。外部服务账号只需 `model:read` 即可读到编辑中的草稿/内部草稿/旧修订。
- 工作台确实依赖读草稿/历史（`workspace-state.ts:204-210`），因此不能简单把内核读全改成 404；需要分层契约。

**最小修正**

- 若对外语义是「只发布可见」：对 `/api/data/semantic/*` 继续只发布；将草稿读取限定在内部工作台通道（如 kernel 路由要求 `model:write` 或单列内部路由），或给 `GET kernel models`/detail 增加 `publishedOnly`/`includeDrafts` 默认值与权限；更新契约与宿主白名单/测试。
- 若选择暴露草稿：修改契约明确「已认证且具 model:read 的调用方可读 draft，status 字段标明」，并确保 `models/active`/catalog 仍只指 published；补契约测试与外部演示。无论哪种，`auto-*` 内部草稿不应作为普通对外模型版本被读/列；宜从外部目录隐藏或单列不透明内部引用。

---

### P3-1（低/中）发布校验完整性、唯一错误码、外部角色引用校验与 1000 条目录上限

**证据**

- `checkModel` 只 `try validateModel` 捕获一个 `KernelError` 放入 `issues`（`platform-service.ts:264-268`），`validateModel` 在第一个错误处 `fail`（`validation.ts:311-335` 各处），用户一次只能看到一个码；无「全部问题」收集版本。
- `validateModel` 对类型模型的角色仅检查 `role.objectTypeIds.length`，不检查外部类型存在/已发布（`validation.ts:326-332`；单测只测空角色被拒）；发布后可能留下指向不存在类型的关系定义（读取/写入时才暴露）。`validateSections` 中的动作/流程/绑定/规则 `requireObject` 只认本模型 `objectTypes`（`validation.ts:174-177`），跨类型动作/绑定若应允许需另行定义，当前不支持。
- 规模：`GraphTransaction.listPublishedModels()` 超过 1000 条直接抛 `SEMANTIC_RESPONSE_TOO_LARGE`（`store.ts:35-38`）；`catalog()` 无分页返回全部已发布版本（`platform-service.ts:89-103`），每个类型每个属性还逐项授权（`:97`）。现网 610 个已发布版本，310 类型 × 3 版本即 930，加上验收类型/新版本很快越界；`PlatformRecordService.resolveActiveModel`、`DataMappingService.context`、`InternalModelWriter.directory` 等依赖全目录扫描的调用会随之 413/变慢（`internal-model-writer.ts:226-238` 自设 20000 上限）。`catalog` 的 `listPublishedModels` 每次加载全部完整定义，数百类型×版本已显著耗内存/时间。

**最小修正**

- `checkModel` 提供 collect-all 校验函数（保持 `validateModel` 严格抛错给发布用），一次返回所有 `issues[].code`（及可选 message/path）；UI 展示全部。
- 发布/保存时对外部角色引用的对象类型存在性做校验（注入类型目录查询或内核查询），可先只校验发布态、草稿允许未解析并在 check 中列 warning；写测试。
- 用按 typeId 的精确索引/游标查询替代全目录 `listPublishedModels`：`activeType(typeId)` 直接 `getActiveModel(typeId)` + `getModel`（I1 成立后）；catalog 分页或按需加载；`listPublishedModels` 上限改为分页/流式，检查存储层 `listModels` 支持分页；给 `Resolution` 与 `catalog` 测试 1000+ 记录回归。
- 发布审批/校验分开：P1-2 负责数据保护，P3 负责校验完整性和规模。

---

## 5. 对五个问题的直接回答索引

### (a) `models/active?typeId=` 返回 502 的根因

- 直接触发点：`integrations/dsh-workbench/src/semantic-api-host.mjs:261`：
  `if(typeId!==undefined&&(definition.objectTypes.length!==1||definition.objectTypes[0]?.id!==expected))return finish(502,'本体数据服务返回的不是对象类型版本。');`
  `activeModelRecord()` 已先通过（`:189-193`，record.definition.modelId===typeId、version/digest/revision 自洽），后端返回的是 `ot-acc-retest1212@1.2`（`retest-4c.json` 目录显示 active；`k-retest-type-readback.json` 502 来自宿主），故**不是**「active 指针指到了 workspace/cloud-platform 模型」；`evidence.json:167` 的该推断不成立，应更正。
- 根因链：`adoptRecognitionCandidates` 将所有 create 类型候选 `push` 进同一 `working.objects`（`recognition/domain.ts:114,161`）→ `planKernelAdoption`（`recognition/repository.ts:289`）→ `KernelFirstRecognitionAdoption` 以目标 `modelId` 投影并保存内部 draft（`kernel-first-adoption.ts:82-87,179-189`）→ `publishAdoptionNow` 把整个 draft 复制为用户版本并发布（`RecognitionToolPanel.tsx:482,499,501`）→ 内核 `validateModel`/`publishModel` 未要求单类型形状（`validation.ts:320` 只是分支；`service.ts:79-83`）→ active 记录成为 3-objectType 复合模型 → 宿主 502。
- 不能只放宽宿主：否则 page/semanticTable 的 `typeModel`（`platform-service.ts:106,177`）仍把它当 legacy，实例只查同写时版本、历史实例丢失、`item.model` 不归一，且类型/关系/绑定/目录只把第一 objectType 当类型标识（`platform-service.ts:244-245`）。
- 修复见 P0-1（采纳拒绝/拆分 + 内核单类型不变量 + 存量拆分 + 统一判定）；验收 `ot-acc-retest1212` 是测试资产也要按同样规则修复或重建。

### (b) 草稿/已发布/生效/工作区整库版本多个状态是否矛盾

- 有矛盾：`status` 与 active 指针正交（见 §2）；已发布非 active 版本再次 publish 不移动指针（`service.ts:82`），回退后 active≠「最新已发布」；前端状态标签混用旧 release 日志与内核状态（`ObjectDirectoryPage.tsx:30-47` vs `OntologyWorkbenchEditor.tsx:96,106`）；并行草稿无基线；`auto-*` 草稿是第二稿本；整库 workspace active 遗产与旧路由仍在（§P1-3）。建议按 P1-3/P1-4/P1-6 统一：内核 `status/active` 唯一事实源，删除「active=最新」表述，补回退 UI，清理 legacy。

### (c) 各闭环是否有/缺哪些

- 版本比较：**未产品化**（组件死代码，仅 typed core；P2-1）。
- 回滚到历史版本：**内核有 `activateModel`，API/命令可用；UI/宿主便利入口无；回滚后仅能再次 `activateModel` 向前**（P1-4）。
- 退役/删除：**缺**（无命令/状态；`EMPTY_MODEL` 阻止删最后一个类型；平台记录删除 501；P1-6）。
- 重命名：**仅随新草稿版本改显示名；标识/key 不可改；无独立重命名**（P1-6）。
- 复制/另存草稿：**有**（`workspace-state.ts`、`ReleasesPage.tsx`、`RecognitionToolPanel.tsx`），但无版本规则/基线且提升后不回收内部草稿（P1-1、P1-6）。
- 发布审批：**无**；仅 `model:publish` 权限 + 前端确认（P1-6）。
- 另：丢弃草稿、版本弃用、一键回滚上一版本也没有；发布后的数据保护与上一可用版本自动保护未闭环（P1-2）。

### (d) 为何平台记录只限工作区生效的那一个类型；跨类型实例写入权威

- 前端根因：`PlatformRecordsPanel.tsx:6,24-26,44,53-55,129` 仍走 `workspaceActiveModel`；目录不发 `workspaceActive` 后回退 `models.find(active)`（`semantic-model-selection.ts:18-22`）→ 排序第一个 active 模型；只加载它的 `objectTypes`。同页 `SemanticDataExplorer.tsx:94` 用 `catalogTypes` 能列所有类型。修法：P1-5。
- 写入权威：**内核 `putObject`/`putRelation` 是唯一写入口**（`service.ts:54-149`、`store.ts:14-23` 单事务）；但内核要求调用方传完整 `model:{modelId,version,digest}`（`contracts.ts:69`）并在 `published()` 校验该 model 是 active 且 digest 匹配（`service.ts:23-28,133-145`）；没有内核级 `typeId→active model` 解析 API。平台记录自己扫全目录（`platform-records.ts:96-110`）、数据映射自己扫目录并 pin（`data-mapping/service.ts:48,61`）、登记/采纳用 modelId 优先内部草稿（`repository.ts:485-499`、`internal-model-writer.ts:192-217`）、宿主用 active 指针（`semantic-api-host.mjs:243-262,272-282`）。所以「解析权威」分散；建议统一为内核 `resolveActiveType(typeId)`（I1 成立后等价于直接查 `modelId===typeId` 的 active 指针），所有类型写都在同一内核事务内解析+校验，消除扫描和竞态。另外对象/关系键按 workspace 全局（P0-3），跨类型同 ID 会互相覆盖，应改按类型命名空间或拒绝冲突。

### (e) 发布校验的完整性、失败隔离与上一可用版本保护

- 已有完整性：发布前 `validateModel(...,true)` 覆盖对象/关系核心、角色基数、sections 的 actions/flows/bindings/rules/measures 引用（`validation.ts:166-335`）；`checkModel` 使用同一校验（`platform-service.ts:264-268`）。
- 不足：只返回首错、无批量校验；类型模型的外部角色存在性不校验；不校验数据兼容/实例/消费者；`publishModel` 无数据 guard（P1-2、P3-1）。
- 失败隔离：**内核事务内校验+写操作+操作标记+授权复核**，校验/CAS 失败回滚且不动指针（正面）；`Neo4jClient.transaction` 断连错误转 `StoreOutcomeUnknown`，命令返回 `state:'unknown'` 用 operationId 重放（`client.ts:30-53`、`service.ts:150-157`）。但 `publishAdoptionNow` 两段式+随机 operationId 没有用这一机制（P1-1）。
- 上一可用版本保护：`publishModel` 没有自动保护；旧 `ReleaseDataGuard` 仅 publishObjectRelease 且 workspace active 清退后直接 return（`platform-service.ts:292,307`；`release-data-guard.ts:49-74`）；回退 `activateModel` 只有命令可用、无 UI。建议把数据/兼容守卫前置到内核发布事务，失败保持上一 active 不变，并补回退 UI/语义（P1-2、P1-4）。

---

## 6. 建议施工顺序（只做最小闭环，不违背 ADR 0024 / 内核唯一模型权威）

1. **P0-1/P0-2/P0-3 内核不变量与数据模型修复（最高优先）**：类型形状不变量 + 采纳拒绝多类型 create + `validateRelation` 去 `MODEL_MISMATCH` + 对象/关系类型内键或冲突拒绝；存量复合模型备份后拆分修复。先补领域/内核服务/宿主/平台服务单测，再做一次性脚本与线上验收。
2. **P1-1 内部草稿生命周期**：新增内核 `promoteInternalDraft`/草稿消费语义，修 `publishAdoptionNow` 单 operationId 与 unknown 对账；测试 v1.2→v1.3→v1.4 不丢修改。
3. **P1-2/P1-3 发布保护与 legacy 清理**：类型发布数据/兼容守卫入内核发布事务；`publishObjectRelease` 拒绝、`/api/ontology/model/publish` 退役、workspace active 清理。补 `checkModel` 全部 issue。
4. **P1-4/P1-5 状态与入口一致性**：统一 active/最新语义，版本页接回滚/激活；平台记录改 `catalogTypes`；内核 `resolveActiveType` 供记录/映射/登记/宿主复用。
5. **P1-6/P2-1 生命周期补齐与对比**：草稿 discard、退役、版本命名/基线/`auto-` 前缀约束、审批（如需要）；挂载版本对比并扩展到 sections/影响；不阻塞前 4 步可作为下一迭代。
6. **P2-2/P2-3/P2-4/P3-1**：paths 跨版本、字段投影/写时版本保留、草稿契约、分页/扫描规模；与上述同批测试回归。

每一批都要求：backend typecheck + kernel unit tests + Neo4j conformance tests + platform-http + host semantic-api tests + frontend typecheck/component tests；线上验收不得只以 UI 成功为准，需读回 `models/active?typeId`、`objects?typeId&typeVersion`、目录/目录项形状、发布前后 active 指针与历史修订。

---

## 7. 关键测试点汇总（便于补测试）

| 编号 | 测试点 | 期望 |
| --- | --- | --- |
| T-01 | 单类型 active 模型采纳 create 对象候选 | 内核拒绝或拆分，不产生多 objectType 类型版本；`models/active?typeId` 200 且 objectTypes=[typeId] |
| T-02 | 类型 A(1.0)/B(1.0) 发布，A 定义外部角色指向 B；写 A/B 对象并用 A 关系写实例 | `putRelation` committed；发布 A 1.1 后关系分页/paths 仍可见；角色类型不匹配拒绝 |
| T-03 | A 写 `o-1`，B 写同一 `o-1` | 不允许覆盖（冲突）或类型命名空间隔离；A 读回不受影响；关系 ID 同理 |
| T-04 | 采纳草稿提升 v1.2 → 用户发布 v1.3 → 新的采纳/登记 | 新 head 基于 v1.3；v1.4 含 v1.3 修改；旧 `auto-*` 不再可作 head/不可直接发布 |
| T-05 | 发布删除有实例的属性/类型/schema；注入 guard 异常 | rejected，active 仍为上一版本、无新 published 修订；无 workspace active 时 guard 仍运行 |
| T-06 | 发布 1.0/1.1 → `activateModel(1.0)` → `active?typeId`、catalog、对象/平台记录默认读 | 均为 1.0；`expectedRevision` 过期冲突；重复 operationId 幂等；1.1 再激活（如采用）或明确错误；UI 有入口 |
| T-07 | catalog 含 3 个 active 类型的平台记录 UI；选第 2 类型写记录 | 下拉 3 项、写入携带第二个模型 ref 的 `putObject`，读回 typeId/model 正确；多 active 声明同 typeId 时 409 不猜 |
| T-08 | 版本页跨页选 1.0/1.1 对比；仅 actions/rules 差异 | 对比可达、指出 sections 差异、只读且无回滚按钮；读取失败不显示空差异 |
| T-09 | 用户保存 `auto-x`；discardDraft 已发布/草稿；retireType；审批未通过发布 | 按新规则拒绝/成功且审计；退役后默认读 410/404、历史仍可读；审批未过 active 不变 |
| T-10 | 发布 1.1 删除属性；实例写于 1.0；按 typeVersion=1.1 读分页/单对象/表格 | 不存在字段不出现/为空（按契约）；`source.typeVersion`=1.0 保留；page 与 object 返回一致 |
| T-11 | 类型 A 1.0 写关系，发布 A 1.1 后查 paths | 历史关系路径仍返回（P2-2） |
| T-12 | >1000 条 published 版本；catalog 分页/按类型查询；外部账号读草稿 | 不再因 1000 上限 413；草稿是否可读与契约一致；checkModel 返回全部 issues |
| T-13 | `publishObjectRelease`/`/api/ontology/model/publish` 调用 | 返回明确退役错误/不生效；不产生类型新版本，不动 active |

---

## 8. 验证边界与未验证项

- 本报告引用的行号与行为均以提交基线 `ce0ef4cc` 为准。审计收尾时工作区出现其他角色的并发修改（`backend/src/ontology-kernel/platform-service.ts`、`validation.ts`、`recognition/kernel-first-adoption.ts`、`PlatformRecordsPanel.tsx`、`semantic-type-selection.ts` 及相关测试等的未提交 diff，非本报告作者所改）；合并修复时请按新代码复核对应条目的状态与行号，本报告未改写或回滚这些并发改动。
- 以上为静态代码审计 + 已归档线上验收证据交叉核对，未在本次访问生产、未运行发布/迁移/重置脚本；存量复合模型的精确 objectTypes 数量来自验收记录（归档无完整 definition dump；任意一个 create 对象候选即可使 `objectTypes.length>1`，故根因链不依赖恰为 3 的数）。
- 已核对单测覆盖的正面点：`activateModel` 单测（`backend/tests/ontology-kernel-service.test.ts:161-194`）、type-model 跨版本分页/表格测试（`backend/tests/ontology-kernel-platform-service.test.ts:39,107`）、跨类型角色发布仅定义层测试（`ontology-kernel-domain.test.ts:24-32`）。未见跨类型关系实例、对象 ID 跨类型冲突、旧 auto 草稿回收、类型发布数据守卫的测试。
- 建议修复后以真实 Neo4j + PG 的一次性/本地环境跑完整 conformance 与浏览器验收；生产迁移必须按 ADR 0024 的备份/回滚要求执行（先备份 PG/Neo4j、演练恢复、记录对照数），验收资产与非资产分开处理。
