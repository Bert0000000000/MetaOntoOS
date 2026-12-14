# MetaOntoOS 多角色审视 · 后端修复复核 + 真库回归用例

- 角色：本体架构师（实施复核 / 回归测试）
- Timeline：tree=`tree-a535831ebf1b7c5d`，task=`verify-lifecycle`（支撑 `fix-product-logic`）
- 写入范围：`backend/tests/recognition-kernel-first-adoption-channel.test.ts` 及本文件；未修改 `backend/src`、`tools`、`frontend`、`docs`，未 git add/commit，未访问或写入生产。
- 复核对象：主线程未提交 diff（`backend/src/recognition/kernel-first-adoption.ts`、`backend/src/ontology-kernel/{validation,platform-service,internal-model-writer}.ts`、`backend/src/ontology/{repository,write-model-channel}.ts`、`tools/ontology-migration/{split-adopted-types,repair-mixed-active-types}.mjs`）。
- 说明：复核期间主线程仍在并发修改（新增 `RecognitionToolPanel.tsx` 的 promoted 标记写入、`recognition/adoption-target.ts` 的新建独立本体去向、工具的关系/覆盖/实例/材料摘要校验等）。以下结论按**收尾时工作树**编写；已修复项列为“已核对通过”，剩余问题按严重度单列。

## 0. 结论

- 后端三项目标已基本落地并通过 fake/内存单测：
  1. 新对象候选在无 active 时以自身 `modelId`/`expectedModelRevision=0` 写 canonical `auto-kf-*` draft，不创建 active 指针（`kernel-first-adoption.ts:192-236`；`syntheticNewTypeHead:97-100`）；
  2. 已有 canonical 类型再采纳 create 对象候选被 `NEW_OBJECT_REQUIRES_OWN_TYPE` 拒绝，不写草稿/active/operation/task（`:228-231`）；内核 `validateModel` 同时拒绝 `length>1 && modelId ∈ objectTypes` 的 mixed 模型（`validation.ts:314-318`；新错误码已加入 `platform-service.ts:27` 的可报告集合）；
  3. promoted 标记被 head 解析忽略：`InternalModelWriter.resolveHead`（`internal-model-writer.ts:195-222`）、`OntologyRepository.internalDraft`（`repository.ts:183-208`）、`selectInternalDraft`（`write-model-channel.ts:66`）均已过滤 `sections.internalDraft.status==='promoted'`。
- **仍有需要修的问题**（详见 §2）：
  - **R1（高）**：前端发布提升时仍从目录里取“第一个 `auto-*` draft”（`RecognitionToolPanel.tsx:511`），不识别 promoted 标记。第一次提升后旧草稿保留；下一次采纳会创建新的 live auto draft，目录里同时存在 promoted + live 两个 `auto-*`，前端可能选中旧的 promoted 草稿发布，导致新采纳内容丢失/重复版本。必须改为服务端返回 live draft、或目录项带 promoted 标记并过滤、或提供单一“提升内部草稿”命令。
  - **R2（中高）**：promoted 标记是发布成功后前端第二次 `saveModel`（`RecognitionToolPanel.tsx:525-547`），失败仅前端内存告警+重试，刷新页面/换客户端后丢失；服务端 head 解析不校验草稿基线。建议后续把“发布+标记+核验”收敛为服务端命令或在 head 解析校验 `baseDigest===active`。
  - **R3（中）**：工具已改为在拆分前统计 active mixed 版本各类型实例并在 >0 时 `SPLIT_TYPE_HAS_INSTANCES` 阻断（`repair-mixed-active-types.mjs:97-105,152-156`），但**没有 remap/迁移路径**，且统计只覆盖 active 版本的实例；旧 mixed 版本下的候选实例仍可能漏检。生产修复前需先出实例迁移方案/dump 全版本核对，不能把该工具当作“有数据也能无损拆分”的自动化工具。
- 迁移 planner 的此前提到的关系归属（改用 `relationOwner`）、对象/关系覆盖一致性、未知 sections fail-closed、已有版本 `materialDigest` 比较均已由主线程补上（见 §1）。仍需注意 R4 的运维/部分失败风险。

## 1. 已核对通过的实现点（收尾工作树）

| 项 | 证据 | 结论 |
| --- | --- | --- |
| 新类型采纳自举 | `kernel-first-adoption.ts:192-219`：`active` 为空且 `expectedModelRevision===0`，`writer.head` 抛 `MODEL_HEAD_UNAVAILABLE` 后用 `syntheticNewTypeHead(payload.modelId)`；规划后要求仅 1 个 adopt、非 link-existing、`plan.adopted[0].kind==='object' && id===payload.modelId`；复核 active/head 仍为空，再 `saveInternalDraft(...expectedRevision:0)` | 正确；单测 `recognition-kernel-first-adoption.test.ts` 新增用例通过；新增真库用例覆盖同路径 |
| canonical 类型禁止第二对象 | `kernel-first-adoption.ts:230-231`；`validation.ts:318` `TYPE_MODEL_HAS_EXTRA_OBJECT_TYPES`；`platform-service.ts:27` 加入 checkModel 可报告错误码 | 正确；两份单测通过；新增真库用例覆盖拒绝与无副作用 |
| promoted draft 读路径 | `internal-model-writer.ts:197-208`（exact 分支跳过 marker，live.length===0 回落 active）、`:209-217`（目录扫描分支同样过滤）；`repository.ts:187,198` 缓存/精确查询过滤并回退 active；`write-model-channel.ts:41-43,66` | 读逻辑正确；单测通过；新增真库用例在真实 Neo4j 写法下验证 head 回落 active（环境允许时执行） |
| promoted draft 写路径（前端） | `RecognitionToolPanel.tsx:525-547`：发布成功后以原草稿 revision 为 `expectedRevision` 发 `saveModel` 写 `sections.internalDraft={status:'promoted',...}`；失败不把 publish 变失败，保留冻结命令供重试；重试 `:592-609` | 正常路径已写 marker；失败/刷新残留见 R2 |
| 新建独立本体 UI 去向 | `adoption-target.ts:17,38-45,91-127` 构造 `payload.modelId=candidate.definition.id`、`expectedModelRevision=0`、仅 1 个 adopt 其余 skip；`RecognitionToolPanel.tsx` 新增 destination 选择、目标冲突/可读错误文案、发布新类型固定首个用户版本 1.0；`recognition-new-type-adoption.test.mjs` 覆盖 | 基本闭环；目标列表无 active 时仍可选“新建为独立本体”，错误文案已补 `NEW_TYPE_REQUIRES_SINGLE_OBJECT`/`NEW_OBJECT_REQUIRES_OWN_TYPE` |
| planner 关系/覆盖/内容 fail-closed | `split-adopted-types.mjs` 当前版：`relationOwner` 判定归属（不再仅 `relation.from`）；`typeIds` 与 `working.objects` 排序集合必须完全一致；typed `relationTypes` 与 `working.relations` id 集合一致；每个 relation 必须有归属且 typed/working 归属一致；未知顶层 `sections` 抛 `MIXED_MODEL_UNSUPPORTED_SECTIONS`；非空 actions/flows/rules/measures/semantics/releases fail-closed | 已修复此前 F3 的静默丢弃；输出仍逐个 `validateModel(projected,true)` |
| repair 已有版本与旧 canonical 草稿 | `repair-mixed-active-types.mjs` 的 `materialDigest`（去除 version/snapshot/internalDraft/updatedAt 的 canonical 摘要）用于比较已有版本，报告实际 `record.digest`；扫描 active canonical 类型下与 active `materialDigest` 相同的旧 `auto-*` draft 并标记 promoted；不同的 pending draft 列为 `reviewedPendingDrafts` 留人工 | 已修复此前 coreDigest 仅比 typed core 的问题；仍见 R4 |
| 迁移实例保护 | `repair-mixed-active-types.mjs:97-105,152-156`：对 active mixed 版本每个 objectType 调 `/semantic-data-api/objects?...pageSize=1` 取 total，任一 >0 抛 `SPLIT_TYPE_HAS_INSTANCES` | 避免 silent orphan；无 remap，仍见 R3 |

## 2. 剩余问题（按严重度）

### R1（高）前端提升仍可能选到已 promoted 的旧 auto 草稿发布

- `RecognitionToolPanel.tsx:504-516`（当前行号约 511）：`publishAdoptionNow` 扫描 `kernel.models({page,pageSize:50})` 找到的第一个 `item.modelId===destination.modelId && item.status==='draft' && item.version.startsWith('auto-')`，直接 `kernel.model(destination.modelId, draftVersion)`。`ModelDirectoryItem` 没有 promoted 标记，目录 `models()` 仍返回所有 draft（含旧 promoted 草稿），且 `InternalModelWriter.resolveHead` 会跳过 promoted 草稿而让第二次采纳新建另一个 `auto-kf-<新hash>` 草稿。因此：
  1. 第一次采纳→发布 1.0→旧 auto draft 写 marker；
  2. 第二次采纳（同一类型或新类型继续）→ `writer.head` 跳过旧草稿，`saveInternalDraft` 以 `expectedRevision=0` 新建 `auto-kf-<hash2>`；
  3. 目录同时有旧 promoted `auto-kf-<hash1>` 与新 live `auto-kf-<hash2>`，两者都 `status:'draft'`、`version.startsWith('auto-')`，`listModels` 按 `ORDER BY modelId,version`（`store.ts:45`），前端取第一个 → 可能取旧 promoted 草稿；`finishPublish` 后续发布 targetVersion `{...draft.definition,version:targetVersion}` 或命中 equals 分支，发布的是旧内容/旧版本的复制，**第二次采纳内容静默丢失或产生错误版本**；同时旧草稿 `expectedRevision` 再被改，marker 重复保存。
- 这一条在既有 fake/组件测试中未覆盖（新测试 `recognition-new-type-adoption.test.mjs` 的 memoryKernel 只会产生/查找一个 auto draft；没有“promoted 旧草稿 + 新 live 草稿并存”的用例）。
- 最小修正（建议主线程在集成前处理）：目录项投影不要暴露内部草稿给该扫描，或新增内核只读接口/命令返回“当前 live internal draft（head）”；`publishAdoptionNow` 用服务端返回的 live draft 版本而不是按目录排序取第一个；或者把 promotion 收进一个内核命令，服务端按 `InternalModelWriter.resolveHead` 同规则选 head 并原子发布+标记。至少应让 `listModels`/`ModelDirectoryItem` 带 `internalDraftPromoted` 标志并在前端过滤（但服务端命令更稳）。
- 测试点：真实 memory/Neo4j 两个 auto draft（旧 promoted + 新 live）并存，`publishAdoptionNow` 必须选择新 live、发布内容包含新采纳的 bindings/source，旧 promoted 不变；目录顺序反转也不影响。

### R2（中高）promoted 标记仍是前端后置、非原子的 best-effort，服务端无基线校验

- `RecognitionToolPanel.tsx:504-547`：发布成功后第二次 `saveModel` 写 marker；若返回 conflict/unknown/rejected，仅 `setPendingDraftMark`/`setDraftMarkWarning`，并且只禁用本组件本次挂载期间的采纳/登记按钮（`:394,467,720`）。刷新页面/新会话/其他客户端/API 不携带此内存状态：旧 auto 草稿没有 marker，`InternalModelWriter.resolveHead` 仍优先把它当 head；随后的采纳/登记会基于旧草稿追加，可能再次丢修改（原 P1-1）。
- `RecognitionToolPanel.tsx:511-534` 的 publish 是前一次命令，mark 是第二次命令；内核没有原子 `promoteInternalDraft`，也没有在 head 解析时校验 `draft baseDigest === active published digest`。`repair-mixed-active-types.mjs` 已处理旧 canonical auto draft，但只在工具运行时且仅 materialDigest 相同的旧草稿；运行中/未来客户端竞态仍依赖前端。
- 最小修正：在服务端把 publish + mark 合成一个内核命令（输入原 draft revision + targetVersion；服务端按 resolveHead 选 live draft、校验 head、保存/发布用户版本、给原 auto 草稿写 promoted marker，返回 receipt）；或至少在 `InternalModelWriter.resolveHead` 读取未标记 auto 草稿时，比较其 materialDigest/base 与当前 active published（不同则 `INTERNAL_DRAFT_STALE` 拒绝，不静默采用）。同时给 marker 写入一个服务端可重放 operationId，前端不再以内存状态作为唯一 gate。
- 测试点：模拟 publish 提交成功、mark 冲突/unknown；换一个组件实例/调用方继续采纳时必须被服务端拒绝或自动回到 active，不得读取未标记旧草稿；并发 publish 后旧草稿 revision 变化不导致第二次采纳改写失败。

### R3（中）修复工具以“拒绝拆分”替代实例迁移，且实例统计只覆盖 active mixed 版本

- `repair-mixed-active-types.mjs:97-105` 的 `typeInstanceTotal` 只请求 `modelId=item.modelId&version=item.version`（active mixed 版本）的 `/objects`；`:152-156` 任一类型 total>0 直接抛 `SPLIT_TYPE_HAS_INSTANCES`。这避免了静默丢失，但：
  - 没有任何迁移/remap 步骤或 `--allow-orphans` 之类的明确选项；对真实有实例的 adopted 类型修复直接不可执行，需要人工先 remap；
  - 旧版本（在较早 target version 下用相同 mixed 模型写入）的候选对象不会被 `version=activeVersion` 统计到；拆分后新类型 `allVersions` 按 `r.modelId=新typeId` 过滤，这些旧版本实例仍被孤儿化，工具可能误判为 0 并继续；
  - 只统计对象，不统计关系实例，关系归属拆到新类型后旧关系仍挂在旧 modelId，可能残留不可见。
- 建议：在 apply 前对**所有包含该 typeId 的已发布/草稿版本**统计对象与关系（或用内核按 `typeId` 跨版本查询）；提供显式 remap 计划或要求运维执行 `dump → remap → 再运行`，报告必须列出每类型计数、遗漏风险与不迁移原因。测试点：active 版本 0 实例但旧版本有候选实例 → 阻断/列入报告；有实例时 dry-run 报告计数并返回非零提示；remap 后拆分成功且新类型读到实例。

### R4（中/低）repair 工具运维/部分失败风险；planner 仍复制 library-level sources 到每个新类型

- `repair-mixed-active-types.mjs` 是多条独立内核命令（draft repairs → mark stale canonical drafts → publish new types → publish target），没有跨命令事务；中途冲突会在已写入部分新类型/草稿后停止。虽有 backup（只备份 active mixed 模型、mixed/待标记 drafts）且基本可按幂等路径重跑，但没有 apply 前全量预检（所有 newType 1.0 是否已存在且 material 不同、所有 targetVersion 是否冲突、实例数全零），也没有 apply 后逐类型读回核验/失败回滚脚本。
- Repair 工具默认 `origin='https://192.144.136.178'`（`:30`）且默认读 `.local/prod-admin.json`；dry-run 需登录，`--apply` 即对生产写。操作规范上建议强制 `--origin`/`--apply-confirm` 或默认 localhost，至少文档醒目标注；本次未运行该工具。
- planner `split-adopted-types.mjs` 用 `next=structuredClone(working)` 后只替换 objects/relations/bindings，所以 `working.sources`/其他对象无归属列表被完整复制到每个新类型（不算数据丢失，但每个拆出类型都携带全库 file sources）；若 `working.objects` 有额外字段差异/无归属 bindings（`binding.objectId` 缺失）会被过滤掉且不报错。建议核对并保留/归属 sources（或至少报告复制数），对无 objectId 的 binding fail closed。
- 测试点：已有 newType@1.0 材料不同/已有 targetVersion 冲突时，apply 必须在任何写入前失败；旧版本/关系实例计数；sources 复制后的来源数与验证绑定可读；无 objectId binding 被拒绝。

### R5（低）新类型路径未识别“已有用户草稿但无 active”的同 modelId

- `kernel-first-adoption.ts:200-206` 以 `writer.active(scope)` 为空作为新建类型入口；`InternalModelWriter.resolveHead` 在 exact 分支只列 `auto-*` 草稿，之后若无 active 抛 `MODEL_HEAD_UNAVAILABLE`，**不检查同模型名下的非 auto 用户草稿版本**（`InternalModelWriter.head` 的 exact/directory 分支均只看 `auto-` 与 active）。若某类型已有一条未发布的用户草稿（saveModel 1.0，非 auto）而没有 active，新对象候选会被当作全新类型路径创建 auto-kf 草稿，导致同一 modelId 同时存在用户草稿与自动草稿；随后发布/提升产生分支，可能重复版本或冲突。低概率但应在 head 解析/新类型入口检测任意已有 modelId 版本（或内核禁止新类型 id 已有任何模型版本）。测试点：已有用户草稿无 active 时 adopt 新类型 → 明确 `MODEL_NOT_ACTIVE`/`MODEL_ALREADY_EXISTS`，不创建 auto 草稿。

### R6（低）验证不变量只覆盖 mixed 形状；前次报告未修项（本轮范围外提醒）

- `validation.ts:318` 条件为 `length>1 && objectTypes.some(id===modelId)`；一个单对象 legacy 模型（`objectTypes[0].id!==modelId`）仍允许加入 id 恰等于 modelId 的候选，会被产品层 guard 漏放后被内核以 `TYPE_MODEL_HAS_EXTRA_OBJECT_TYPES` 拒绝（仍安全，只是错误码/文案不统一）。
- 本轮 diff 未涉及前次报告中的 P0-2 跨类型关系 `MODEL_MISMATCH`、P0-3 workspace 全局对象/关系键、P1-2 类型发布数据守卫 no-op、P2-2 paths 版本过滤等；若不在本轮上线范围，建议在集成记录中明确列为后续项，不要误认为已修复。

## 3. 新增真库 / Neo4j 回归用例

文件：`backend/tests/recognition-kernel-first-adoption-channel.test.ts`（仅新增 helpers + 2 个 test，保留原有 6 个；未改已有断言）。

新增内容：

1. `a new object candidate is adopted as its own canonical type draft, and a marked promoted draft stops shadowing the published head`（`:464`）
   - 用独立临时 workspace + 真实链路的 `insertReadyTaskForObject` 构造候选对象 `id = typeId`（真实对象类型 id，不是 `object-*`），无 active 模型，`expectedModelRevision=0`，`payload.modelId=typeId`；
   - 断言 commit、receipt revision=1；只产生一个 `auto-kf-*` draft；`definition.objectTypes === [typeId]`；`sections.source.working.objects === [typeId]`；`getActiveModel(typeId)` 与 `getActiveModel(workspace)` 均为 null；operation marker=saveModel rev1；PG adoption receipt 指向该 kernel version/rev1/digest；
   - 然后通过普通类型路径 `saveModel` 新用户版本 `1.0` → `publishModel` → 写入 promoted marker 的 `saveModel`（模拟当前修复路径），断言 marker 记录在 draft revision 2；再调真实 `InternalModelWriter.head` 断言 `source==='active-published'`、version `1.0`、revision=发布后修订、digest 与 active 一致。
2. `an existing canonical type refuses a second create-mode object candidate and leaves active unchanged`（`:521`）
   - `seedCanonicalType` 写入真实 published+active 单类型模型（`modelId=typeId`、单 objectType）；task 候选为另一对象 id；`payload.modelId=typeId`、`expectedModelRevision=1`；
   - 断言 `service.execute` 返回 `state:'rejected'`、`code:'NEW_OBJECT_REQUIRES_OWN_TYPE'`；模型版本仍只有 1 个、published、revision=1；active 仍为原 digest；无 kernel operation marker、无 `recognition_adoptions` 行；task payload 无 `workflow`；workspace snapshot/revision 未变。

辅助函数：`typeObject`、`seedCanonicalType`、`insertReadyTaskForObject`、`adoptTypeCommand`、`allKernelModels`。

## 4. 实际运行结果

| 命令 | 结果 |
| --- | --- |
| `npm run typecheck --prefix backend` | **通过，0 error**（在新增测试后运行） |
| `cd backend && npx tsx --test --test-concurrency=1 tests/ontology-kernel-domain.test.ts tests/ontology-kernel-model-workspace.test.ts tests/ontology-kernel-platform-internal-writer.test.ts tests/recognition-kernel-first-adoption.test.ts tests/ontology-kernel-platform-model-save.test.ts tests/ontology-mixed-model-migration.test.ts` | **66 tests / 66 pass / 0 fail**（在新增通道测试之前跑的主要单测；随后只改测试文件与主线程并发改前端/工具） |
| `cd backend && npx tsx --test --test-concurrency=1 tests/recognition-kernel-first-adoption-channel.test.ts`（未设置真库 env） | **8 tests / 8 skipped**（6 旧 + 2 新；skip 原因 `METAONTOOS_NEO4J_ORIGIN not set`）；文件正常加载、TypeScript/tsx 编译通过 |
| 真库/Neo4j 实跑尝试 | **未能执行**：本机 `127.0.0.1:56643`（Neo4j）与 `127.0.0.1:56422`（PG）TCP 均不可达；Docker daemon 管道 `npipe:////./pipe/dockerDesktopLinuxEngine` 不存在（`docker ps` 失败）；按 lead 指示未安装/启动环境。用例保留既有 `skip` 条件，环境可用时自动运行。 |
| 全量 `npm test --prefix backend` | 启动后因 lead 要求尽快收尾且未在时限内结束，已取消，不计入结果；以上静态/定向测试与类型检查为准。 |

## 5. 建议

1. 集成前至少处理 **R1**（否则真实“发布一次后再采纳”路径会出现两个 auto draft 时选错）与 **R2**（marker 非原子/刷新即失忆）；最稳的是加一个内核 `promoteInternalDraft` 命令承担“选 live head → 校验 → 保存/发布 → 标记 promoted”，前端只发一个命令并用同一 operationId 对账。
2. 若本轮必须带旧数据上线，**不要**把 `repair-mixed-active-types.mjs` 当作有实例数据的自动无损迁移工具；先跑 dry-run 获取 `instances`/`staleCanonicalDrafts`/`reviewedPendingDrafts`，对 active 版本实例做显式 remap 并核对旧版本/关系实例，再 apply；apply 前再跑一次 dry-run 确认所有预检通过。
3. 真库通道用例待本地/CI 环境有 Neo4j+一次性 PG 时复跑；若环境仍不可用，本次新增用例的正确性只能由已通过的同构 fake 单测和真实 store API 的单测（`ontology-kernel-platform-internal-writer.test.ts` 的 promoted head 用例、`ontology-mixed-model-migration.test.ts`）间接支撑，应在发布验收记录中明确标注为 skip。

---

*完成时间：2026-12-15；本文件只读复核与测试编写，未执行生产操作，未 commit/add。*
