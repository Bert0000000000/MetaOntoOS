# MetaOntoOS 多角色审视 · API / 契约专项报告

- 角色：API / 契约工程师
- 共享计划：Timeline tree=`tree-a535831ebf1b7c5d`，支持任务 `multi-role-review`
- 审视范围（只读）：`backend/src/ontology-kernel`、`backend/src/data/platform-records.ts`、`backend/src/recognition`、`integrations/dsh-workbench/src` 宿主代理与工具、`frontend/packages/workbench` 契约 / services / `features/data`，以及 ADR、API 契约与线上验收证据。
- 代码基线：当前 `HEAD=ce0ef4cc1213`。与线上验收版本 `3fffd750` 相比，本报告涉及路径的 `git diff` 为空；差异仅在验收证据与一次性脚本清理。本报告未修改 backend/frontend/docs，未访问或写入生产；线上事实全部来自 `verification/prod-lifecycle-20261211` 归档与验收记录，其余为代码路径静态追踪。
- 写入范围：仅本文件 `verification/role-review-20261215/api-contract.md`。

## 0. 结论摘要

1. **`models/active?typeId=<文件采纳类型>` 502 的直接原因不是 active 指针指错，也不是后端返回了别的东西。** 后端按 `modelId=ot-acc-retest1212` 读取到的就是 `1.2`（归档里 `active:true / activeInModel:true`）。宿主 `readActiveModel` 在拿到这个 200 记录后，额外要求 `definition.objectTypes.length===1 && objectTypes[0].id===typeId`，而识别「采纳新建对象候选」把候选对象类型追加进了目标类型模型的 `objectTypes`（验收记录记为 3 个 objectTypes），于是宿主 `semantic-api-host.mjs:261` 把一条合法上游记录改写成 502「本体数据服务返回的不是对象类型版本。」。`evidence.json:167` 中「指针指向工作区通道模型 cloud-platform/auto-*」的推断与代码、归档数据均不符，应纠正。
2. **识别采纳写入路径仍沿用 ADR 0024 之前的「工作台模型→单一容器」投影**：只把接收方 `modelId` 换成了目标对象类型 id，却仍把目标模型和采纳的候选对象投影到同一个 `definition.objectTypes`。这制造了 `modelId ∈ objectTypes 且 objectTypes.length>1` 的混合容器，违反 ADR 0024「一个对象类型一个版本化模型」的不变量；而校验、发布、目录仍把它当 legacy library 容忍，导致坏数据进入 active。已有后端测试甚至把「baseline + adopted candidate = 2 个 objectTypes」写成期望值（用 `rig.workspace` 当 modelId，没覆盖真实类型 id 目标）。
3. **「平台记录」只列一个类型是前端选择契约陈旧，不是后端 records 接口只能写一个类型。** `PlatformRecordsPanel` 仍调用已退役的 `workspaceActiveModel(catalog.models)`；新后端目录已不再发 `workspaceActive`，helper 于是回退到 `models.find(item=>item.active)`——按目录排序取**第一个** active 模型，再只加载该模型的 `definition.objectTypes`。同页业务对象浏览器用的是 `catalogTypes(published)`，会列出每个 `modelId` 的 active 版本，所以能切多个类型。服务端 `PlatformRecordService.resolveActiveModel` 本来就扫描全部 active 模型并按 `objectTypes.some(id===typeId)` 解析，前端按类型选择即可，无需改 records API。
4. **建议的最小修复方向**：
   - 缺陷一：**保持 ADR 0024 不变量，不在宿主简单放宽 261 行**；把识别采纳的「新建对象候选」写入改成各自独立的类型模型（目标类型版本只拥有自己的类型/关系/绑定），并对线上已有的混合容器做一次幂等拆分/重建版本修复；同时补类型模型形状守卫与跨层契约测试。若必须先出一个极小止血补丁，可在读侧做显式、限期、跨所有消费层一致的 legacy 兼容解析，但那是过渡方案，不能作为终态。
   - 缺陷二：**只改前端 `PlatformRecordsPanel`（并抽一个可测的纯选择器 helper）**：从已加载的 catalog 里取所有 `active===true` 条目的全部 `objectTypes`，按 `typeId` 生成下拉；选中后加载其声明模型的不可变定义，按该 `typeId` 找字段、读写/历史都传所选 `typeId`。顺带清理 `workspaceActive` 旧语义的文档、类型与 UI 文案。
5. 另发现 7 组同源契约不一致（详见 §3）：宿主 `active` 判定与 `table`/`objects`/`paths` 的 `resolveTypeVersion` 判定不一致；`semanticTable`/`page` 对多类型容器会关闭 `allVersions` 导致旧实例不可见；目录 `/models` 只用 `objectTypes[0]` 投影 `objectTypeId`，掩盖多类型；chart / object-query / client 工具对同一记录使用不同的形状校验；后端 records 按「声明该类型的 active 模型」解析，而 `models/active?typeId` 只按 `modelId` 精确指针解析；ADR 0024 后 API 文档、前端可选类型、旧 helper 与测试仍残留大量 `workspaceActive` 契约；个人运行时 broker 的 type-first 白名单与浏览器宿主不同步。

---

## 1. 缺陷一：`GET /api/ontology/kernel/models/active?typeId=<文件采纳创建的模型>` 502

### 1.1 线上证据（归档已足够定位）

- `docs/development/2026-12-14-prod-lifecycle-user-acceptance.md:17,19,49`：`ot-acc-retest1212` 的 active 查询 502；记录明确写明「该类模型含 3 个 objectTypes（目标类型 + 2 个被采纳候选类型），而类型版本判定要求『单类型且 id === modelId』」。
- `verification/prod-lifecycle-20261211/agent-b/k-retest-type-readback.json:4-14`：宿主路径 `/metaontoos-platform/ontology-kernel-api/models/active?typeId=ot-acc-retest1212` → 502，响应体正是「本体数据服务返回的不是对象类型版本。」同文件 16-47 行：`/models?typeId=…` 为 400「本体数据查询参数无效。」、`/models/{id}/{ver}` 为 400「本体数据接口路径无效。」——这两条是路径/参数形态不对，不是同一缺陷；正确的明细路径是 `/models/{modelId}/versions/{version}`。
- `k-retest-type-readback.json` 同时说明该响应来自**宿主代理**；`k-models.json`（12-14 15:16 抓取）显示：
  - `ot-acc-retest1212 / 1.2 / published / active:true / activeInModel:true / digest:7083253676dee06d…`；
  - 同批 `ot-demo-0001 / 1.2` 也是 active；`/models/active?typeId=ot-demo-0001` → 200。`k-demo-1.2-summary.json` 显示其 `objectCount:1`。
- `retest-4c.json` 中发布前后的 `active-before`/`active-after` 读回都是 502，而目录 `models` 明确显示 1.2 active。说明这与指针是否指向 1.2 无关；如果指针指向 `cloud-platform/auto-*`，`active`/`activeInModel` 不会为 true。
- 归档里**没有** `ot-acc-retest1212@1.2` 的完整原始 definition dump（只有目录投影与摘要），所以「恰为 3 个」来自验收记录；但代码路径保证：任一 `mode:'create'` 对象候选被采纳就会让类型模型的 `objectTypes` 至少多出一个元素，足以触发同一 502。

### 1.2 端到端根因链（按代码执行顺序）

1. **识别面板把目标类型 id 作为采纳目标**
   `frontend/packages/workbench/src/features/ontology/kernel/workbench/RecognitionToolPanel.tsx:404-413`
   `buildCommand()` 生成 `adoptRecognitionCandidates`，`payload.modelId = selectedTarget.modelId`（`ot-acc-retest1212`）。
2. **kernel-first 采纳读取该类型自己的 active 模型并按整个工作台模型计算下一版**
   `backend/src/recognition/kernel-first-adoption.ts:174-193`
   - `writer.active({modelId: payload.modelId})` / `writer.head(...)`（175、179）读取目标类型模型头；
   - `this.reader.plan({... base: head})`（182）；
   - `projectAdoptionDefinition({model: plan.model, modelId: payload.modelId, ...})`（188）；
   - `writer.saveInternalDraft(...)`（189）把结果写成 `modelId=目标类型 id` 的 `auto-kf-*` 草稿。
3. **采纳纯函数把候选对象追加到同一个 `working.objects`**
   `backend/src/recognition/domain.ts:98-118` `appendCandidates()`：`next.working.objects.push(d)`（114）；`adoptRecognitionCandidates()` 在 141-166 行调用它并返回 `next`。
   `backend/src/recognition/repository.ts:277-297` `planKernelAdoption`：`restoreWorkbenchModelOrSynthesize(base.definition)`（283）把目标类型模型还原为整份工作台模型；`adoptRecognitionCandidates(..., model, ...)`（289）把候选加进去；返回 `model: nextModel`（296）。
4. **投影把整份 `working.objects` 映射为同一模型的 `objectTypes`**
   `backend/src/recognition/kernel-first-adoption.ts:82-87` → `backend/src/ontology-kernel/model-projection.ts:27-29` → `frontend/packages/workbench/src/services/ontology-workbench-projection.ts:99-119`：
   `objectTypes: objects.map(objectType)`（106）、`relationTypes: relations.map(relationType)`（107），`modelId` 仍是 `payload.modelId`（104）。这是旧的「一个工作台模型装整库对象」投影，不是 ADR 0024 的类型模型投影。
5. **发布链路把 draft 当普通模型发布并移动 active 指针**
   `RecognitionToolPanel.tsx:473-503` `publishAdoptionNow()` 找到 `auto-*` draft，复制 definition 改 `version` 后 `saveModel`（499），再 `publishModel`（501）。
   `backend/src/ontology-kernel/service.ts:74-83`：`saveModel`（74-78）只做 `validateModel(payload,false)`；`publishModel`（79-83）只 `validateModel(previous.definition,true)` 后 `saveModel` + `tx.setActiveModel({modelId: payload.modelId,...})`（83）。**没有任何单类型约束检查**。
   `backend/src/ontology-kernel/validation.ts:311-334` `validateModel`：`const typeModel = model.objectTypes.length===1 && model.objectTypes[0]!.id===model.modelId;`（320）只用于放宽关系角色对外部类型的闭包校验（331），并不拒绝混合模型；因此 `modelId=ot-acc-retest1212` 且 `objectTypes=[ot-acc-retest1212, 候选A, 候选B]` 被当作「legacy library」成功发布。
6. **后端 `models/active?typeId` 按类型 id 精确读 active 指针并原样返回记录**
   `backend/src/ontology-kernel/controller.ts:114` → `platform-service.ts:214-222` `activeModel(identity,typeId)`：
   `tx.getActiveModel(typeId ?? workspaceId)`（220）→ `kernel.readModel(...)`（221），返回 `ModelRecord`，**不检查 objectTypes 数量**。
   `backend/src/ontology-kernel/neo4j/store.ts:148-153`：active 指针 key 就是 `activeModel(modelId)`，每个 modelId 一条。`k-models.json` 的 active:true 证明这里读到的就是 `ot-acc-retest1212/1.2`，并非 `cloud-platform`。
7. **宿主在二次校验时把多类型模型拒为 502**
   `integrations/dsh-workbench/src/semantic-api-host.mjs:243-263` `readActiveModel(typeId)`：
   - 250：`readKernel('/api/ontology/kernel/models/active?typeId='+...)`；
   - 254-258：要求 200、非空、`definition.modelId===expected`、版本/修订/摘要一致（`activeModelRecord` 在 189-194 行）；
   - **261：`if(typeId!==undefined&&(definition.objectTypes.length!==1||definition.objectTypes[0]?.id!==expected))return finish(502,'本体数据服务返回的不是对象类型版本。');`**
   这是该错误文案的唯一源码出处；因为后端 1.2 记录有 3 个 objectTypes，261 行命中。

### 1.3 为什么不是「指针指向 workspace 通道模型」

- `platform-service.ts:220` 与 `neo4j/store.ts:148-153`：无任何 join 到 `workspaceId`/`cloud-platform`；`getActiveModel('ot-acc-retest1212')` 只读该 key。
- `k-models.json` 中 `ot-acc-retest1212/1.2` 的 `active:true, activeInModel:true` 由 `platform-service.ts:96` / `240` 与 `getActiveModel(d.modelId)` 计算；若指针在别处则必为 false。
- 归档里确实有 `cloud-platform / auto-kf-acceptance-20261211` 草案，但它的 `modelId` 是 `cloud-platform`，与 `ot-acc-retest1212` 的草案 `auto-kf-ff4b628f…` 是两条不同记录；不能因为目录都出现就推断指针串了。

### 1.4 影响面（同源单类型假设）

以下区分「线上已取证」与「按当前源码静态推导」：

| 入口 | 对混合容器的行为 | 依据 |
| --- | --- | --- |
| `GET /api/ontology/kernel/models/active?typeId=ot-acc-retest1212` | 后端 200 → 宿主 502（线上已取证） | `semantic-api-host.mjs:243-263,301-309` |
| `.../models/active?typeId=<被采纳候选类型>` | 候选类型没有自己的 modelId/active 指针 → 后端 null → 宿主 404「该对象类型没有可读取的已发布版本。」；虽在目标模型的 `objectTypes` 中存在也无法按类型身份读取 | `platform-service.ts:220`、`semantic-api-host.mjs:252-255` |
| `GET /api/data/semantic/table?typeId=ot-acc-retest1212` | 宿主 `resolveTypeVersion`（`semantic-api-host.mjs:272-282`）只校验 `definition.modelId===typeId`、version、published，**不要求单类型**，因此会放行并重写 `modelId=typeId&version=1.2&typeId=typeId`（311-333）；后端 `semanticTable`（`platform-service.ts:171-178`）按 `objectTypes.find(typeId)` 取类型，能返回 200。**同一 typeId，active=502、table=200，边界自相矛盾。** | 静态推导；后端 `semanticTable` 不要求单类型 |
| `GET /api/data/semantic/table?typeId=<候选类型>` | 宿主 `resolveTypeVersion` 调 active?typeId → 404；只有用 legacy 形态 `modelId=ot-acc-retest1212&version=1.2&typeId=<候选>` 才可能被后端 `semanticTable:173` 找到 | 同上 |
| `GET /api/data/semantic/objects`、`relations`、`paths` 的 type-first 读 | 容器主类型 `ot-acc-retest1212` 宿主解析可过（同 table）；但后端 `page`（`platform-service.ts:106`）与 `semanticTable`（177-178）用 `typeModel = objectTypes.length===1 && objectTypes[0].id===modelId` 决定 `allVersions`。混合容器 `typeModel=false`，不再传 `allVersions:true`，只读取 `r.modelVersion === 当前请求版本` 的实例；从 1.1 发布到 1.2 后，历史上 1.0/1.1 写入的实例不会出现在列表/表中，违反 ADR 0024「发布新类型版本不隐藏旧实例」。`paths` 只在该 `(modelId,version)` 的 relations 内搜索（126-127）同样只看见当前版本。 | 静态推导 |
| `GET /api/data/semantic/catalog` | 条目仍是 `modelId=ot-acc-retest1212` 的一个模型，带 3 个 `objectTypes` 与计数（`platform-service.ts:91-100`）；`active` 是该模型指针，不是每个类型各自的状态。业务对象浏览器通过 `catalogTypes`（`semantic-type-selection.ts:8-22`）把一个 modelId 折成一个选项，再在该模型内用 `objectTypes` 做类型页签（`SemanticDataExplorer.tsx:94-97,244-246,274`），所以能在容器内看到多个类型，但它们不是独立版本化实体。 | 代码 |
| `GET /api/ontology/kernel/models` 目录 | `platform-service.ts:236-245` 的 `objectTypeId`/`objectTypeName` 只取 `d.objectTypes[0]`（244-245），**把多类型模型伪装成单类型目录项**；被采纳候选类型不出现在目录，`active` 也只按模型唯一指针计算。这是为什么归档目录看起来一切正常、以及 `metaontoos_list_object_types` 等目录消费者漏掉候选类型的原因 | 代码 |
| 首页 / 图表 / 实体抽屉 | `integrations/dsh-workbench/src/client.tsx:97-116` 的首页快照在无 workspace active 时取目录中**第一个** active 模型并调 `models/active?typeId=first.modelId`。目录按 `modelId` 排序（`store.ts:36`），`ot-acc-retest1212` 会排在 `ot-demo-0001` 前面；取到它即触发宿主 261 行 502 → 首页星图/摘要快照加载失败。`loadTypeSnapshot`（138-145）对显式该 typeId 也会 502。`metaontoos-chart-host.mjs:143` 的 `typeRecord` 也要求 `objectTypes.length===1 && id===expected.typeId`，即便宿主放宽仍会 `MODEL_RESPONSE_INVALID`；`:170` 同样走 active?typeId。`metaontoos-object-query-host.mjs:270` 也用 active?typeId，且 `modelRecord`（130-136）要求 `definition.modelId===typeId`。 | 代码；线上首页影响未在归档单独取证 |
| `metaontoos_object_chart` / `metaontoos_list_object_types` | `list_object_types`（`metaontoos-chart-host.mjs:577-590`）过滤 `status=published && active===true`、每个 `modelId` 只取一次并映射 `typeId: entry.modelId`，目录不暴露候选类型所以列表永远漏掉它们；`object_chart` 读取 active?typeId 后再经 `typeRecord:143` 单类型检查，对 `ot-acc-retest1212` 会在 502 或 invalid 处失败。 | 代码 |
| `GET /api/data/records/:typeId/...`（平台记录） | 与 active 不同：`backend/src/data/platform-records.ts:96-111` 的 `resolveActiveModel` 遍历所有 published 模型的 active 指针，按 `record.definition.objectTypes.some(type => type.id===typeId)`（104）查找，混合容器的主类型和次类型都可找到（只要唯一）；`write` 用该 active 模型 ref 写（152-155）。这反过来说明：数据面的 type 身份解析和 kernel active 精确指针的语义并不统一。 | 代码 |
| 前端 `OntologyKernelService.activeModel`（旧工作区级接口） | 只请求不带 typeId 的 `/models/active`（`http-ontology-kernel-service.ts:33-39`），ADR 0024 后无 workspace active 时返回 null/404。部分旧工作台/预览仍调用它，属于 `workspaceActive` 退役未清理完的旁支 | 代码 |

### 1.5 修复设计（优先保持 ADR 0024 架构边界）

#### A. 推荐：写入侧保证单类型模型不变量 + 存量拆分修复

**不变量（建议写入 ADR 0024 的契约验收/校验实现）**：由对象类型创建的「类型模型」必须满足 `definition.modelId === T && definition.objectTypes.length === 1 && definition.objectTypes[0].id === T`；只有明确标注的旧库级/工作区级「library 模型」（如 `modelId` 不属于任何 objectType 的历史容器，例如 `cloud-platform`）可按旧形态保留兼容读取，不能通过 `typeId` 当作类型版本发布或消费。

最小实现要点：

1. **共享形状判定与写守卫**：在 `backend/src/ontology-kernel/validation.ts` 提取 `isTypeModel/shapeKind`；`validateModel` 或 `saveModel`/`publishModel` 对「`modelId` 等于其中一个 objectType id 却包含多个 objectTypes」的混合容器直接拒绝，返回稳定的 422 领域码（例如 `TYPE_MODEL_HAS_EXTRA_OBJECT_TYPES`），不要等到宿主读时 502。`publishModelVersion` 也共用同一守卫。legacy library 模型继续走旧兼容路径，避免影响历史 `local-ontology` 类测试夹具。
2. **识别采纳的 create-mode 拆分（真正架构根因）**：
   - `planKernelAdoption` / `projectAdoptionDefinition` 不再把一个目标类型模型投影成「目标类型 + 新候选对象类型」的单一 `ModelDefinition`；计划需返回按类型的所有权集合：目标类型自己的属性/关系/绑定变化留在目标类型的新版本；每个被采纳的新对象候选成为独立类型模型，`modelId=candidate.id`，拥有自己的 `auto-kf-*` 草稿与发布后的 active 指针；候选关系归其起点类型（ADR 0024 §2）。如果计划仍需要返回单个草案给 UI，可把多类型拆分作为 executor 内部的类型 fan-out，而不是塞进目标模型的 `objectTypes`。
   - `KernelFirstRecognitionAdoption.adopt`（`kernel-first-adoption.ts:135-200`）为每个受影响类型生成确定性子操作标识（由 `operationId + typeId` 派生，保证重放幂等），分别走 `InternalModelWriter`；PostgreSQL 回执需记录受影响类型版本集合，或保持顶层 receipt 兼容并增加独立的类型回执查询/列表。注意：**当前宿主 `semantic-api-host.mjs:137-153` 的 `validCommandResult` 对 committed 回执和 adopt receipt 用 `exact()` 严格限定字段**，前端 `model-contract-validation.ts` 也校验 `commandResult`；若扩命令回执字段，必须同步更新这两处与各自测试，否则重放会被判 invalid/unknown。若不想改命令契约，可把「采纳对象候选」拆成 UI 对每个新类型调用既有单类型创建/发布命令，目标类型只处理 link-existing/own edits；但产品上要保留「一次核对、一次发布」的体验，需要明确展示每个类型的结果，不能部分成功却显示整体成功。
   - 「发布采纳结果为新版本」目前只复制并发布 `selectedTarget.modelId` 的 draft（`RecognitionToolPanel.tsx:473-503`）；拆分后要同时处理新候选类型的发布/激活，并逐个展示版本与失败；不能只发布目标类型而让候选类型停留在 draft（否则目录/active 又会找不到它们）。
3. **线上存量修复（不可原地改已发布修订）**：
   - 只读盘点：`objectTypes.length>1 && objectTypes.some(t=>t.id===modelId)` 的 published/draft 模型（至少 `ot-acc-retest1212` 的 1.0/1.1/1.2 与 `auto-kf-*` 草稿；`ot-demo-0001` 仅 link-existing 是否仍单类型应以实际 definition 核实，不能只看目录投影）。
   - 写一次性、干跑可审计、可回滚的拆分脚本（与已有 `tools/`/迁移脚本同一边界，不放进运行时读路径）：为新候选对象建立独立类型模型（新类型 1.0 或按产品规则命名），为 `ot-acc-retest1212` 生成**新的修正版本**（如 1.3，只含自身对象类型与它拥有的关系/绑定，保留 `sections.source` 与来源；不改写 1.0–1.2 的不可变内容），再把 active 指针移到修正版本。旧混合版本作为历史仍只读；`models/active?typeId=ot-acc-retest1212` 读取新版本即 200，`models/active?typeId=<候选>` 读取独立类型模型的 active 版本即 200。
   - **实例来源迁移要先核对**：候选类型若已有实例（`r.modelId=旧容器, typeId=候选`），拆成新 `modelId=candidate.id` 后旧实例不会自动归到新类型模型名下；需按 ADR 0024 迁移/重挂当前修订（保留历史证据），或在切换前明确该候选类型无实例并记录。目标类型自己的实例在修正版本成为 canonical type model 后会重新按 `allVersions:true` 读取全部版本（`platform-service.ts:106`），但迁移脚本仍应核对计数与修订。
   - 回滚：保留旧 published 版本不可变；失败则把 active 指针切回旧的已发布版本，记录迁移回执；拆分本身按确定性 key 幂等，可重跑。
4. **契约与测试收口**：在 API 契约文档明确 `models/active?typeId` 的前提与错误语义（类型不存在/无 active 发布 → 404；已发布记录不符合类型模型形状 → 500 级契约违例或写侧已阻止，不应由宿主静默返回 502 让调用方猜）；让所有层共享同一个 `isTypeModel` 定义，禁止宿主、chart、object-query 各自发明长度校验。

#### B. 为什么不推荐「只放宽 261 行 / 让 active 接受任意声明该类型的模型」

- 只改 `semantic-api-host.mjs:261` 为「`objectTypes.some(t=>t.id===expected)`」可以让 `ot-acc-retest1212` 的 active 回 200，但：
  - `metaontoos-chart-host.mjs:143` 仍 `length!==1` → 502；`client.tsx:171` 的 `chartObjectTypeDetail` 也要求单类型/typeId 一致（`chart-object-detail.mjs:169-171`）；
  - 次类型仍无自己的 active 指针与目录项，`list_object_types` 仍漏、`typeId=<次类型>` 仍 404；
  - `semanticTable`/`page` 的 `typeModel=false` 使多版本实例不可见，路径只在当前版本内搜（`platform-service.ts:106,126-127,177-178`）；
  - 模型仍是「一份版本同时承载多个对象类型」，直接违背 ADR 0024 的独立版本化承诺，后续每次发布都会继续制造同类问题。
- 若发布窗口只允许短期止血，可在**所有读层一致**的前提下实现显式 legacy 解析：解析 typeId 时返回 `(containerModelId, containerVersion, typeId)` 三元组，宿主/后端 `active?typeId` 都按「声明该 typeId 的 active published 模型」返回，并让 `resolveTypeVersion` 重写时使用容器 modelId（不是假设 `modelId=typeId`），同步改 chart-host、object-query-host、client 首页与 `metaontoos_list_object_types`，并设退役期限。但这是多文件兼容层而非一行改动，且不能修好版本隔离；**仅建议作为迁移期可选过渡，不应作为本缺陷终态**。

#### C. 兼容性影响

- 纯单类型类型模型（`ot-demo-0001` 等）行为不变，200/404 语义不变。
- legacy library 模型（`modelId` 不是任何 objectType id）继续可读；把守卫限定在「modelId 命中自身 objectType」的混合形态，避免一上来禁止旧工作区模型。
- 拆分后旧 published 版本仍可通过显式 `modelId+version` 读取（如果保留兼容），但不再被 active 返回；依赖 `definition.objectTypes` 数量/顺序的调用方（chart、目录 `objectTypeId`）回到单类型契约。
- 若命令回执增加字段，所有对 receipt 做严格 `exact` 校验的宿主/前端校验器与 fixture 必须同步；否则会造成 `unknown` 回执与重复提交风险。

### 1.6 缺陷一回归测试清单

1. **内核校验层**（`backend/tests/ontology-kernel-domain.test.ts` / `ontology-kernel-platform-http.test.ts` 新增）：
   - 合法单类型模型 `modelId=T, objectTypes=[T]` 可保存/发布；
   - 混合模型 `modelId=T, objectTypes=[T, C]` 在 save/publish 被稳定拒绝（若采纳拆分则不存在该合法路径）；legacy library 多类型不误伤；
   - active 指针只在合法发布后移动，失败不移动。
2. **识别采纳写路径**（真库 `backend/tests/recognition-kernel-first-adoption-channel.test.ts`，及 `recognition-kernel-adoption-channel.test.ts`）：
   - 新增生产形态用例：**目标 `payload.modelId=T`（真实对象类型 id，非 `rig.workspace`）**、active 模型 `objectTypes=[T]`；采纳 `mode:'create'` 对象候选后，目标类型 draft 的 `objectTypes` 仍严格为 `[T]`；候选成为独立类型模型/draft，拥有独立 `modelId=candidate.id`；
   - 发布后目标类型 active 指针指向新版本，候选类型 active 独立；`models/active?typeId=T` 与 `?typeId=candidate.id` 通过同一契约 fixture 都能返回单类型记录；
   - 重放同 operationId 不增第二修订/不重复创建候选类型；PG 失败回填只恢复原回执；并发两个 operationId 按类型锁串行且不留半成品；link-existing 仍只改绑定、目标仍单类型。
3. **宿主 semantic-api-host**（`integrations/dsh-workbench/test/semantic-api-host.test.mjs`）：
   - 保留/明确「非对象类型版本 → 502/明确错误」负向断言；新增从真实 `projectOntologyModel` / 采纳产物启动的契约测试，避免只用 `supplyRecord` 这种手工单类型 fixture 自证；
   - `active?typeId=T`、`table?typeId=T`、`objects?typeId=T`、`paths?typeId=T` 对同一 canonical 类型返回一致的成功/失败分类；混合容器在写侧已被阻止或显式拒绝，不允许 active 502 而 table 200；
   - 若采用过渡兼容层：`typeId` 解析到容器时，table/objects/paths 的重写必须使用容器 modelId 而非 typeId；旧 query 拒绝矩阵继续通过。
4. **数据面语义读**（`backend/tests/ontology-kernel-platform-service.test.ts`）：
   - canonical 类型模型发布 1.0→1.1→1.2 后，typeId 默认 active 读取仍返回各版本全部实例（`allVersions`），`page.model` 为请求版本；`semanticTable` 同样跨版本；
   - 迁移后的新候选类型模型可 `semanticTable`；
   - legacy library 的 modelId+version+typeId 兼容读仍工作（现有「library-model semantic table keeps version-scoped listing」不退化）。
5. **工具 / 前端消费**：
   - `metaontoos_list_object_types` 能发现采纳后的新类型；`metaontoos_object_chart` / `metaontoos_object_instances` / `metaontoos_object_query` 在其 active 版本上成功（`metaontoos-chart-host.test.mjs`、`object-query.test.mjs` 增加「采纳后」类型模型 fixture）；
   - `client.tsx` 首页快照的第一个 active 不再是坏模型；显式 `loadTypeSnapshot` 与实体抽屉对采纳后类型成功；
   - 单测/质量门禁：frontend typecheck/test、host typecheck/test、backend 相关单测/真库用例（按仓库门禁）。
6. **迁移/验收脚本（只读或隔离环境）**：
   - 干跑扫描并能列出 `ot-acc-retest1212` 等混合容器；
   - 迁移后只读读回：`models/active?typeId=ot-acc-retest1212` 200 且 `definition.objectTypes.length===1 && [0].id===modelId`；每个原候选 `models/active?typeId=<candidate>` 200；目录 active 标记与 active 读回一致；旧版本 id 内容/摘要不变；目标与各候选实例计数迁移前后对账一致。

---

## 2. 缺陷二：数据中心「平台记录」下拉只显示工作区当前生效的一个类型

### 2.1 线上证据

- `docs/development/2026-12-14-prod-lifecycle-user-acceptance.md:50`：「平台记录」只能维护工作区生效的那一个类型；同页业务对象浏览器能切换多个类型。
- `verification/prod-lifecycle-20261211/agent-b/evidence.json:179-180`：12-11 22:03 下拉只有 `ot-accept-20261211214052-a`，`ot-demo-0001` 不在其中。
- 更早 12-11 21:32 的 `dump-data-objects.txt:102-112` 显示平台记录下拉只有 `ot-demo-0001 · 演示设备台账`，且显示「活动模型 ot-demo-0001 · 1.0」；同文件 48-50 的浏览器对象类型也只显示当时唯一 active 类型。`08-verify-instance.mjs:1-2` 的注释直接把面板描述为「bound to the single workspace-active type」——这是按现状写的脚本假设，不是产品应然。
- 归档中 `k-models.json` 显示多个类型各自 `active:true`（`ot-acc-retest1212/1.2`、`ot-accept-20261211214052-a/1.1`、`ot-demo-0001/1.2` 等）。注意不同时间点的观测里下拉只有**一个**类型、且选中项随目录数据变化（21:32 是 `ot-demo-0001`，22:03 是 `ot-accept-...`），这正是「取第一个 active」而非「workspace 唯一生效」的特征。

### 2.2 代码因果链（前端选择器陈旧）

1. `SemanticDataExplorer.tsx:311` 把 `catalog`（`GET /api/data/semantic/catalog`，含全部 published 模型版本）传给 `PlatformRecordsPanel`。
2. `PlatformRecordsPanel.tsx:19-27`：
   - `const active=workspaceActiveModel(catalog.models);`（26）
   - `const modelKey=active?active.model.modelId+'@'+active.model.version:'';`（27）
3. `frontend/packages/workbench/src/services/semantic-model-selection.ts:7-22`：
   - `declaresWorkspaceActive(models)` 只在条目上看到 boolean `workspaceActive` 才 true；
   - **ADR 0024 后后端 `catalog()` 已不输出 `workspaceActive`**（`backend/src/ontology-kernel/platform-service.ts:91-100`；交付记录 `docs/development/2026-12-11-object-type-only-versioning.md:12,49,54` 也写「删除 workspaceActive」「0 个 workspaceActive」）；
   - 因此 `declaresWorkspaceActive` 为 false，`workspaceActiveModel` 走 `models.find(item=>item.active)`（21 行）——即**目录顺序里第一个 active 条目**。
4. 目录顺序来自 `backend/src/ontology-kernel/neo4j/store.ts:36`：`ORDER BY modelId,version`。`platform-service.ts:91` 的 `catalog()` 按此顺序 push，所以第一个 active 是字典序最小 modelId 的 active 版本。12-11 22:03 有 `ot-accept-...` 与 `ot-demo-0001` 时按字典序 `ot-accept...` 在前 → 下拉只出现 `ot-accept...`；更早只有 `ot-demo-0001` active 时就是它。这与归档观测吻合。
5. `PlatformRecordsPanel.tsx:39-50`：只调用 `kernel.model(active.model.modelId, active.model.version)` 读取**这一个**模型定义；`53-55`：
   `const types=currentDefinition?.value?.objectTypes??[];`
   `const typeId=...:(types[0]?.id??'')`
   下拉的 `types` 就是这个单模型的 `objectTypes`（129 行）。对 ADR 0024 的正常单类型模型，它永远只有 1 项。表单字段来自 `selectedType.properties`（143-145 行），读写/历史都只传这个 `typeId`（75、82、105、117 行）。即使当前模型来自旧混合容器，也只能看到该容器内类型，其他 active 类型仍不在列表。
6. 同页「业务对象」选择器为什么能切换多个类型：`SemanticDataExplorer.tsx:94-97` 用 `catalogTypes(published)`；`semantic-type-selection.ts:8-22` 按 `modelId` 归并并选 active 版本，排序后列出所有 active 模型。因此同一份 catalog，两个组件用了两套选择逻辑，产生页面内矛盾。

### 2.3 后端 / 宿主能力核对（说明不需要改 API 即可修 UI）

- `backend/src/data/platform-records.ts:96-111` `resolveActiveModel`：`listPublishedModels()` → 各 modelId 的 active 指针 → 校验 active 指向的 record 是 published 且 digest 与 active 一致 → `record.definition.objectTypes.some(type=>type.id===typeId)`（104）。它支持：
  - 多个 active 单类型模型（ADR 0024 常态）；
  - legacy 多类型容器的主类型和次类型（只要唯一）；
  - 找不到 → 404 `PLATFORM_OBJECT_TYPE_NOT_FOUND`；多个 active 模型都声明该 typeId → 409 `PLATFORM_OBJECT_TYPE_AMBIGUOUS`（108-109）。
- `write`（144-162）用解析出的 `active.model`（`{modelId,version,digest}`）与请求 `typeId` 构成 `ObjectInput`，经 `validateObject`（`validation.ts:336-341` 在 definition 的 `objectTypes` 里按 `typeId` 找定义）与内核 `putObject` 写入；`read`/`history`（164-190）按 `objectId` 读并按 `record.typeId===typeId` 过滤。**后端 records API 完全能按任意 active 类型维护，不存在「只能一个类型」的服务端限制。**
- 宿主白名单 `integrations/dsh-workbench/src/data-api-host.mjs:79-86`：`/records/:typeId`、`/records/:typeId/:objectId`、`.../history` 只接受合法 typeId/objectId，不绑定具体类型或 modelId；`validQuery:153` 禁止 records 的查询串；`data-api-host.mjs:401` 统一转发到 `/api/data` + suffix。宿主层不需要为多类型增加路由；现有 `data-api-host.test.mjs:372-393` 覆盖固定 type/object 身份与转发，可在修复后补一个「两个 active 类型」的宿主级 fixture（或直接由前端组件测试覆盖）。
- 后端 controller 路由：`backend/src/data/controller.ts:173-187`，与宿主一致，按 `:typeId` 无单类型假设。

### 2.4 最小修复设计（推荐：仅前端 + 纯 helper）

不新增 API、不改内核、不改宿主白名单。只调整 `PlatformRecordsPanel` 的数据来源与状态 key：

1. **新增纯函数（可单测）**：在 `semantic-type-selection.ts`（或同目录新 helper，如 `platform-record-types.ts`）增加
   `platformRecordTypes(models)`：
   - 只取 `entry.active === true`（兼容旧后端可用 `activeInModel === true || active === true`，但不得用已退役 `workspaceActive` 语义筛选）；
   - 对每个 active 条目，展开 `entry.objectTypes[]`，每项生成 `{typeId: type.id, modelId: entry.model.modelId, version: entry.model.version, digest: entry.model.digest, propertyCount: type.propertyCount}`；
   - 稳定排序（可复用 `catalogTypes` 的领域排序/typeId/显示名字典序），按 `typeId` 去重/或对跨 active 模型重复声明标记歧义（后端会 409，UI 最好显式提示而不是静默选第一个）；
   - 注意：正常 ADR 0024 单类型模型 `typeId===modelId`；legacy 混合容器也应把所有 `objectTypes` 展开为选项，源模型仍是其容器 `modelId@version`，这样现有后端 records 的 `some(type.id===typeId)` 语义正好匹配。
2. **组件状态改造（`PlatformRecordsPanel.tsx`）**：
   - 删除 `workspaceActiveModel` 导入与 `active` 变量；以 `options = platformRecordTypes(catalog.models)` 驱动下拉 `platform-record-type`；
   - 默认选中第一个 option（或保持当前选择若仍在 options 中），状态 key 使用 `selected.modelId + '@' + selected.version + '#' + selected.typeId`；catalog/owner 改变时按新 options 迁移或重置表单、记录、历史、回执（现有 owner/key 机制可扩展）；
   - `useEffect` 依赖改为所选 option 的 `modelId/version`（不是全局 active），`kernel.model(modelId, version, undefined, signal)` 取得 definition 后 `const selectedType = definition.objectTypes.find(t=>t.id===selected.typeId)`；若找不到要显示明确「所选类型不在该模型版本中，请刷新」而不是让 `types[0]` 顶替；
   - 表单字段只用 `selectedType.properties`（143-145 行已按 `selectedType`）；`service.read/history/write(typeId,...)` 继续传 `selected.typeId`（75/82/105/117 行）。对多类型 legacy 容器，`selected.typeId` 是次类型时也能由后端 `resolveActiveModel` 正确解析；
   - 展示文案：133 行「活动模型」改为「当前类型 `typeId` · 所在模型 `modelId / version`」；回执/当前记录的模型以服务端返回的 `record.model` / `result.model` 为准（后端 write 返回 `active.model`，`platform-records-components.test` 现有 fixture 的 `result` 固定为 `model` 变量，需改为随输入/所选模型变化）；不再显示「工作区生效本体」这种单模型口径（124 行空态文案也需改为「没有可维护的已发布对象类型」）。
3. **加载策略**：catalog 只提供 `objectTypes[].id/propertyCount`，不提供类型名；不要在首屏为所有选项拉取全部 `kernel.model`（线上目录可能很大）。可按需只拉当前选中定义，并用 friendly name 显示选项已加载的名字/缓存。初始选项标签可先用 `typeId` 或既有 `friendlyTypeName`；用户选中后加载 definition 再用 `type.name`。不要因一次定义读取失败清空所有 options。
4. **不要改后端以迁就旧 helper**：不要给 catalog 重新加 `workspaceActive`、也不要让后端只返回「默认类型」；ADR 0024 明确多类型各自 active，消费方选类型是正解。`workspaceActiveModel/Index/isWorkspaceActive` 应标为 legacy-only，逐步从 `DataServiceWorkspace` 等其余调用点移除（见 §3）。

### 2.5 兼容性与回归测试

- 单类型旧模型（1 个 active）：选项与现有行为等价，仍默认选中它，读写字段不变。
- 多 active 单类型模型（ADR 0024 常态）：两个/多个类型均列出，默认顺序稳定；切换类型会加载各自 definition、各自字段、各自 `typeId`，互不清空错配（现有 owner/key 需覆盖选中 typeId，避免 modelKey 相同但 typeId 不同时复用旧 record/form）。
- legacy 多类型容器：列出其全部 `objectTypes`，选中次类型时用容器模型定义中的该类型字段，`service.*` 传次类型 `typeId`（后端 records 支持）；不要以 `modelId===typeId` 为前提过滤掉它。
- 历史 active 版本/非 active published 版本：不应出现在可选类型里（否则 write 会 404/被解析到别的 active 版本）。测试 fixture 应包含 `1.0 active:false / 1.1 active:true` 的旧版本条目，断言只出现 active 版本。
- 目录变化/身份切换：`owner` 含 service/kernel/catalog/identityKey，catalog 刷新后选项移除当前类型应回退或提示，不保留旧 definition 继续写错类型。
- 目录/读取失败：`kernel` 不可用、`kernel.model` 失败、`objectTypes` 为空、重复 typeId（歧义）各有明确空态/错误；不渲染可提交表单。

建议测试落点：

1. `frontend/packages/workbench/tests/platform-records-components.test.mjs`
   - 现有 `platform records target the workspaceActive model...`（40-51 行）语义已过时，应改为「列出所有 active 类型并可选非第一个类型」；不能只改 assertion 保留旧行为。
   - 新增：catalog 含多个模型/多版本，其中仅部分 active → 下拉 options 精确等于预期 active 类型；切到第二个类型 → `kernel.model` 被以第二个类型的声明 modelId/version 调用、表单显示该类型字段、`service.write/read/history` 收到第二个 typeId；切回第一个类型状态/记录不串。
   - 新增：legacy 多类型容器候选（一个 entry 两个 objectTypes）→ 下拉两个类型、次类型用容器 definition 的字段且写入 typeId 为次类型；重复 typeId 歧义提示。
   - 调整 `mount` fixture：`result` / `record.model` 应随所选 option 的 `modelId/version/digest` 变化，否则多模型用例会被旧固定 model 假通过。
2. `frontend/packages/workbench/tests/semantic-type-selection.test.mjs`：为新 `platformRecordTypes` 添加纯函数单测（多 active、只取 active、排序、多类型展开、空目录、重复 typeId）。
3. `integrations/dsh-workbench/test/data-api-host.test.mjs`（可选但推荐）：两个 active 类型 `/records/<typeA>` 与 `/records/<typeB>` 均能经同一宿主白名单转发（现测试 372 行只测一个 `device`）。
4. 真实浏览器/验收回归：先让 `ot-demo-0001` 与另一个类型都 active，再打开数据中心 → 业务对象 → 平台记录；确认下拉同时列出两者；选非当前/非字典序第一个的类型能读取、创建、更新、历史读回一致；另一类型成为新 active 后原类型仍可维护（这是验收缺陷的最小复现）。

---

## 3. 同源契约不一致清单（额外发现）

以下为本次追踪中发现、与上述两缺陷同源或会放大其影响的契约不一致。按优先级分组；均未在本次只读任务中改代码或访问生产验证。

| # | 位置 | 不一致 / 单类型假设 | 影响与建议 |
| --- | --- | --- | --- |
| 3.1 | `integrations/dsh-workbench/src/semantic-api-host.mjs:243-263` vs `272-282,311-333`；`backend/src/ontology-kernel/platform-service.ts:214-222` | 同一 `models/active?typeId=T`：`readActiveModel` 严格要求单类型且 `objectTypes[0].id===T`（261）；`resolveTypeVersion`（table/page/path 用）只要求 `definition.modelId===T`、version、published，不要求单类型。`semanticTable`（173-178）按 `some` 找类型。 | 已由缺陷一体现：`ot-acc-retest1212` 的 active 502，但 table/objects/paths 的 type-first 解析会放行并可能 200；同一 typeId 在不同 API 结果不一致。建议抽共享类型模型校验；在写侧阻止混合模型后，让两者一致接受 canonical 记录、一致拒绝非法形状并统一错误码/状态。 |
| 3.2 | `backend/src/ontology-kernel/platform-service.ts:106,177-178`（`typeModel` 定义）与 `platform-service.ts:110-113,175-176,207-209` | `page` 与 `semanticTable` 用 `typeModel=objectTypes.length===1 && objectTypes[0].id===modelId` 才启用 `allVersions:true`；混合容器被当 legacy library，只读当前请求版本。 | 多类型容器一旦发布新版本，旧版本实例在业务对象列表/语义表消失（读单条对象仍可能读到）；「发布新版本不隐藏旧实例」仅对 canonical 单类型成立。类型拆分迁移后恢复；迁移前应在契约/验收中明确此例外，并增加「混合容器多版本实例」回归用例。 |
| 3.3 | `backend/src/ontology-kernel/platform-service.ts:236-245` | `/models` 目录每个模型只给单一 `objectTypeId`/`objectTypeName`，取 `d.objectTypes[0]`；没有输出 `objectTypes` 数组。`catalog` 才输出所有 `objectTypes`。 | 混合容器的次类型在目录/`metaontoos_list_object_types`（`chart-host.mjs:577-590` 按 modelId 去重）中不可见，目录看起来「正常单类型」，掩盖缺陷一；客户端可能把首个 candidate 当唯一类型。建议在强制不变量后保留该字段语义，并在契约中写明「一条目录项=一个对象类型版本」；迁移前可在目录加 additive `objectTypes`/`legacyLibrary` 标记以免下游误判（需同步校验器与测试）。 |
| 3.4 | `metaontoos-chart-host.mjs:139-151`（`typeRecord` 143）与 `metaontoos-object-query-host.mjs:129-142`（`modelRecord` 135）与 `semantic-api-host.mjs:261` 与 `chart-object-detail.mjs:169-171` | 同一项「对象类型版本」记录存在 4 套不同形状校验：host active 要求 `objectTypes.length===1 && [0].id===typeId`；chart-host `typeRecord` 也要求 `length===1 && id===expected.typeId`；object-query-host 只要求 `definition.modelId===typeId` 且 `objectTypes.some(id===typeId)`；`chart-object-detail` 要求 `definition.modelId===expectedTypeId` 并只查找 `item.id===definition.modelId` 的类型。 | 导致缺陷一对不同消费方表现不同：object-query 可能比 chart 更宽松；即使修 host 261，chart-host 仍 502；次类型永远过不了 `definition.modelId===typeId`。建议统一一个服务端/共享解析规则；宿主层只转发已验证身份，不在每个工具各自重定义「对象类型记录」。 |
| 3.5 | `backend/src/data/platform-records.ts:96-111` vs `backend/src/ontology-kernel/platform-service.ts:214-222`、`semantic-api-host.mjs:243-263` | 平台记录按「任一 active published 模型声明了该 `typeId`」解析（扫全部 active 模型，`some(type.id===typeId)`）；kernel `models/active?typeId` 只按 `getActiveModel(typeId)` 精确读 `modelId===typeId`。 | 对混合容器：records 能读写次类型，但 active?typeId=<次类型> 404；records 的写入目标 `result.model.modelId` 可能是容器 id，不等于所选 `typeId`。最小修复二按 catalog 展开源模型可正确配合现有 records；长期应统一成「类型模型 modelId=typeId」后两处自然对齐。若两处都保留扫描/精确不同策略，需写进契约并测试。 |
| 3.6 | `frontend/packages/workbench/src/services/semantic-model-selection.ts:7-34`、`ontology-kernel-active.ts:32-39`、`features/data/DataServiceWorkspace.tsx:8,31,42-44`、`DataAddWizard.tsx:45-48`、`features/application/AppPage.tsx:186`、`client.tsx:97-116`、`contracts/semantic-data.ts:8-16`、`http-semantic-data-service.ts:23-35`、`docs/api/2026-10-30-semantic-service-contract.md:63,70,80,82,86` | **ADR 0024 已退役 `workspaceActive`，但类型、校验器、helper、UI 文案和测试仍在消费旧语义。** 典型表现：`workspaceActiveModel` 在「后端不发 workspaceActive」时回退 `find(active)`；`DataServiceWorkspace` 把第一个 active 模型标为「当前工作区生效本体版本」，同时在表格 row 用 `isWorkspaceActive`（legacy 回退 `item.active`）会把每个 active 行都标「当前生效」；`loadActiveKernelModel` 回退首个 active，供 AppPage/DataAddWizard 读取；`loadActiveKernelSnapshot` 取第一个 active 调 active?typeId；API 文档 70/80/86 行仍描述 workspaceActive 规则，和 82 行、246-259 行及 ADR 0024 冲突。 | 这是缺陷二的根因类别，也会在其他页面复制「任意选第一个类型」：数据服务状态/口径误报、首页在混合容器成为首个 active 时直接受缺陷一影响、旧 preview/App 依赖任意类型。建议：更新契约文档删去过时段落/统一说明；把 `workspaceActive` 字段从新契约类型和校验器中移除或标 legacy-only；删除 `workspaceActiveModel/Index/isWorkspaceActive` 或仅保留给明确的旧后端兼容测试；`DataServiceWorkspace` 改为展示 active 类型集合/数量（或「已发布 N 个对象类型」），不再声称单一当前生效；首页/App 的默认读取需有明确类型选择器或固定策略（dev 记录 line 68 已承认数据服务/应用/AI 中心当前按目录第一个 active，属已知债务，应在新一轮排期）；`workspace-model-selection-consistency.test.mjs` 更新为 ADR 0024 契约。 |
| 3.7 | `integrations/dsh-workbench/src/personal-runtime-broker.mjs:15-45` vs `semantic-api-host.mjs:78-92,311-333` | 个人运行时 broker 对 `/api/data/semantic/table` 仍只允许旧三元 `modelId+version+typeId+limit/offset/dataRevision`，不接受浏览器宿主允许的 type-first `typeId(+typeVersion)`；`/models/active` 则允许仅 `typeId`（26-30）。`metaontoos-object-query-host.mjs:257-261` 对 `viaHost=false` 走旧三元、`viaHost=true` 走 type-first，说明是有意分流。 | 目前对象查询工具按两套路径适配，未证实线上故障；但它是「新增/修改 type-first 契约必须同步的第二套白名单」。若缺陷一修复改为 type-first 重写或扩大工具查询形态，必须同步 broker `toolReadQuery` 与 `personal-runtime-broker.test.mjs:171-184`，否则 AI 运行时路径会被 400 拒。建议在契约测试中把「浏览器宿主 type-first 参数集」与「broker 允许集」差异显式登记，避免一方升级另一方漏改。 |

---

## 4. 建议排期顺序

1. **P0（先止新增坏模型）**：给类型模型写路径加形状守卫；识别 adopt create-mode 改为按类型拆分（或极短期先禁止把 create-mode 对象候选写入已存在的类型模型，同时明示错误与替代流程，但这会回退文件辅助建模能力，需产品确认）。同步修正会失败的旧后端测试期望，新增真实 `payload.modelId=typeId` 用例。
2. **P1（修线上存量 + 恢复契约）**：用只读盘点 → 干跑 → 可回滚幂等脚本拆分 `ot-acc-retest1212` 等混合容器并重建/移动 active；修复后做只读线上读回（`models/active?typeId` 主类型与候选类型、目录/active 标记、历史旧版本摘要不变、实例计数对账）。这一步完成后缺陷一自然消失，无需放宽宿主 261 行。
3. **P1（缺陷二）**：只改前端 `PlatformRecordsPanel` + 新纯 helper + 组件/fixture/浏览器回归；后端 records 与宿主 data-api 不改。上线后复跑平台记录多类型切换/维护与验收脚本 `08-verify-instance.mjs` 的旧注释假设一并更新。
4. **P2（契约清理）**：§3 的文档/`workspaceActive`/`DataServiceWorkspace`/`loadActiveKernelModel`/首页 fallback、各层形状校验统一、broker 白名单差异、目录 `objectTypeId` 单类型假设。其中 3.1/3.4 的共享校验器建议与 P0 同批做，避免修一个入口漏另一个。

## 5. 关键证据与文件索引

- 验收记录：`docs/development/2026-12-14-prod-lifecycle-user-acceptance.md:17,19,49-50`
- 归档：
  - `verification/prod-lifecycle-20261211/agent-b/k-retest-type-readback.json:4-14`
  - `verification/prod-lifecycle-20261211/agent-b/k-models.json`（`ot-acc-retest1212/1.2 active:true`）
  - `verification/prod-lifecycle-20261211/agent-b/retest-4c.json`（active-before/after 502；models 1.2 active）
  - `verification/prod-lifecycle-20261211/agent-b/k-demo-1.2-summary.json`（对照：ot-demo-0001 1.2 objectCount=1，active 200）
  - `verification/prod-lifecycle-20261211/agent-b/evidence.json:158,167,179-180`（含错误的通道模型推断与平台记录观测）
  - `verification/prod-lifecycle-20261211/agent-b/dump-data-objects.txt:102-112`、`08-verify-instance.mjs:1-2`
- ADR 与交付记录：`docs/adr/0024-object-type-only-versioning.md:15-46,50,58-60`；`docs/development/2026-12-11-object-type-only-versioning.md:12-14,49-54,68-70`；`docs/superpowers/plans/2026-12-10-object-type-only-versioning.md:53,202-205`；`verification/browser-smoke-20261211/`。
- 根因源码：见 §1.2 与 §2.2 中逐条 `文件:行号`。

## 6. 审视边界与置信说明

- 未在本次任务中向线上发 HTTP 请求、未读写生产 Neo4j/PostgreSQL、未运行变更；所有线上事实来自已有归档。带「静态推导」标记的影响面是代码路径推理，需在修复排期时按 §1.6/§2.5 回归验证。
- `ot-acc-retest1212@1.2` 的原始 `definition.objectTypes` 全量内容未归档；数量 3 来自验收记录 §4.1，机制已由 `appendCandidates` → `projectWorkbenchModel` → `publishModel` 代码链确定。
- 本报告只提交 API/契约视角；识别候选重复采纳的报错文案、实例内容可见性（如未物化/字段映射）不属于本报告结论范围。
