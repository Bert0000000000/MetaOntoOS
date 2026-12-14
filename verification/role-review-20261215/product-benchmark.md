# MetaOntoOS 本体管理全生命周期 · 行业产品对标与产品逻辑审视

- **角色**：行业产品经理（`product-benchmark`，支持角色）
- **计划/任务**：Timeline tree=`tree-a535831ebf1b7c5d`；支持任务 `multi-role-review`
- **日期**：2026-12-15（证据截至 2026-12-14 线上验收）
- **代码基线**：HEAD `ce0ef4cc`；线上验收版本 `3fffd750`。本轮仅只读审计 `backend/src/ontology-kernel`、`backend/src/recognition`、`backend/src/data`、`frontend/packages/workbench/src/features/{ontology,data}`、`integrations/dsh-workbench/src`，未改任何 backend/frontend/docs，未发起生产写入；本文件是唯一写入产物。
- **证据标记**：`[线上已复现]`＝2026-12-14 验收文档/归档证据有实际界面或接口记录；`[代码推断]`＝当前代码路径/测试断言可确定，本轮未另行在线复测；`[行业]`＝公开官方资料。
- **并发修改说明**：本报告所有行号与判断基于我读取时的基线快照（HEAD `ce0ef4cc`，线上 `3fffd750`）。写作期间其他同事已开始在同一工作区修改 `validation.ts`、`kernel-first-adoption.ts`、`platform-service.ts`、`PlatformRecordsPanel.tsx`、`semantic-type-selection.ts` 等（未提交）；这些修复方向与 D1/D2 一致，但本报告不对其完成度/正确性背书，建议把 §4 的验收标准用作复验清单。

---

## 0. 结论摘要

**已跑通的**：新建本体→加属性→存草稿→校验→发布 1.0→再发 1.1；文件识别→采纳候选→发布新版本；link-existing→发布；平台记录新增/编辑/读回。内核的不可变已发布版本、按 `(modelId, version)` 的 CAS 修订核对、校验结果与 digest 绑定、`activateModel` 原子移动 active 指针，都是好底子，应保留并复用。

**但“全生命周期”目前只是“编辑→发布”这一段的 happy path：**

| 阶段 | 现状判断 |
| --- | --- |
| 建模 / 草稿 / 校验 / 发布 | 单类型路径可用；但“本体=单一对象类型”的服务端不变量不成立（D1），草稿与发布缺少基线/并发规则（D5） |
| 版本 / 比较 / 回滚 | 版本列表可看；**对比组件没有挂载到任何页面**（D3）；回滚只有内核命令与运维脚本，没有产品入口（D5）；版本 pin 语义不成立（D4） |
| 退役 / 删除 | 类型、版本、草稿、实例均无退役/删除/丢弃命令；错误创建只能手工清库（D5） |
| 来源绑定 / 对象实例 | 绑定可随版本发布；但实例维护只认“目录第一个 active 类型”（D2），其他类型没有界面入口 |
| 权限 / 审批 / 导入导出 / 变更影响 | 仅有 `model:read/write/publish` 粗粒度授权；无评审/审批、无发布者/时间/变更说明；影响摘要是自算的只读提示，不阻塞、不覆盖真实应用消费者；无类型级导入导出（D5、P1 清单） |

**五个最严重的产品逻辑缺陷**

| ID | 缺陷（一句话） | 证据级别 | 对用户/生产的影响 | 建议优先级 |
| --- | --- | --- | --- | --- |
| D1 | “本体=单一对象类型”未被服务端强制；识别采纳可把类型写成多对象混合模型，仍允许发布，类型读接口 502 | 线上已复现 + 代码根因 | 按官方引导完成“采纳→发布”后，对象类型对 Agent/图表/类型读接口不可用 | **P0** |
| D2 | 平台记录仍按旧“工作区唯一生效模型”选类型，实际退化为“目录第一个 active 类型” | 线上已复现 + 代码根因 | 绝大多数对象类型的实例没有维护入口，与同页多类型浏览器自相矛盾 | **P0** |
| D3 | 版本对比在产品界面不可达；且比较器只覆盖对象/属性/关系，漏掉绑定/动作/流程/规则/语义 | 代码推断（静态引用 + 测试断言） | 发布前无法回答“改了什么”，回滚前无法评估差异 | **P1** |
| D4 | 按类型 pin 版本只固定列定义，不固定实例集合；列表/单条读回把不同版本写入的行统一标成请求版本，`source.typeVersion` 未实现 | 代码推断（有 12-11 实测“1.0 读到 1.1 写入的 100 条”佐证） | “pin 可复现”给下游虚假安全感；审计与对账失真；删除字段仍可被 `/objects` 读出 | **P0**（契约） |
| D5 | 生命周期没有退出/撤回路径（草稿丢弃、类型退役、删除、废弃、回滚入口全缺），发布也无审批与可追责元数据；草稿可并行、可乱序发布把 active 静默切回旧版 | 代码推断 + 交付记录的手工清库说明 | 生产目录只增不减；误创建/误发布无法在系统内纠正；无法证明谁批准了什么 | **P0/P1** |

> 说明：12-14 验收结论“UI 全链路可用，可以放行；`models/active` 502 属 API 层缺陷，需单独排期修复”**低估了 D1/D2 的产品含义**。D1 是发布门禁放行了违反 ADR 0024 核心不变量的定义，D2 是多类型世界里实例维护入口失效；两者都不是“接口层的小瑕疵”，而是下一条正常用户路径就会撞上的产品逻辑错误。

---

## 1. 范围、基线与已确认的正向能力

必读材料已逐字核对：`docs/development/2026-12-14-prod-lifecycle-user-acceptance.md`、`docs/development/2026-12-11-ontology-lifecycle-acceptance.md`、`docs/adr/0024-object-type-only-versioning.md`、`docs/superpowers/plans/2026-12-10-object-type-only-versioning.md`；并核对了 `verification/prod-lifecycle-20261211/agent-b/k-retest-type-readback.json`、`evidence.json` 等归档。

**值得保留的正向设计（不要为了补生命周期而推翻）**

- 已发布版本不可再改：`saveModel` 对 `status==='published'` 返回 `MODEL_IMMUTABLE`（`backend/src/ontology-kernel/service.ts:74-78`）。
- 修订 CAS + 幂等操作记录：`expectedRevision` 不匹配即 `REVISION_CONFLICT`；同 `operationId` 重放返回原回执（`service.ts:54-72,146-149`）。
- 发布前校验结果与 `(modelId, version, revision, digest)` 绑定，任何编辑后必须重新校验（`frontend/.../workspace-state.ts:110,238-247,268`；`platform-service.ts:254-269`）。
- `checkModel` 只读校验、`publishModel` 在事务内再跑一次 `validateModel(...,true)`，不会因跳过 UI 校验而绕过结构校验。
- active 指针是独立于模型修订的原子指针，`activateModel` 已具备回滚原语（`service.ts:84-95`）。

---

## 2. 五个最严重的产品逻辑缺陷

### D1（P0）类型模型不变量失守：识别采纳把“对象类型本体”写成多对象混合容器，已发布却对类型读接口 502

- **证据级别**：`[线上已复现]` + 代码根因。
- **线上事实**：12-14 验收 §1、§4.1：`ot-acc-retest1212` 经“采纳文件候选→发布”到 1.2 后，`models?pageSize=50` 显示 1.2 published，但 `models/active?typeId=ot-acc-retest1212` 返回 **502「本体数据服务返回的不是对象类型版本」**。归档 `verification/prod-lifecycle-20261211/agent-b/k-retest-type-readback.json` 记录同一次 502；文档说明该模型含 **3 个 objectTypes（目标类型 + 2 个被采纳候选类型）**。
- **代码路径**：
  - ADR 0024 §1：本体=对象类型，是唯一可发布、可版本化单位；计划 P1 约定 `modelId === objectTypes[0].id`。
  - 内核只用 `objectTypes.length===1 && objectTypes[0].id===modelId` 来判定“这是 type model”，并据此放宽跨类型角色闭包（`backend/src/ontology-kernel/validation.ts:320,331`）；**但没有任何地方对“由类型入口创建的本体”拒绝额外 objectTypes**，`saveModel`/`publishModel` 走完 `validateModel` 即通过（`service.ts:75,81`）。
  - 防多对象的 `newTypeIdentity` 是浏览器端守卫，且只在 `!editor.saved`（还没保存过的新建草稿）时运行（`frontend/.../kernel/workspace-state.ts:83-91,258-265`）；**对象类型一旦保存过，就不再拦截第二个对象**。
  - 识别采纳在后端直接追加候选：`appendCandidates` 把 `kind==='object'` 的候选推进 `model.working.objects`（`backend/src/recognition/domain.ts:98,136-138,161-166`）；kernel-first 采纳把该 plan 投影成 `auto-*` 草稿（`backend/src/recognition/kernel-first-adoption.ts:186-189`）；投影器把全部 `working.objects` 映射成 `objectTypes`（`frontend/packages/workbench/src/services/ontology-workbench-projection.ts:99-107`）。
  - 类型读宿主按 `?typeId=` 拿到 active 记录后再要求 `objectTypes.length===1 && objectTypes[0].id===typeId`，否则 502（`integrations/dsh-workbench/src/semantic-api-host.mjs:259-261`）。
- **产品逻辑错误在哪**：同一个“本体”，从“新建本体”入口创建时是单对象类型；从“上传文件识别→采纳候选（新建对象）”入口创建时却可以把多个对象塞回同一个本体。**两条产品入口产出的数据形状不一致**，而发布门禁没有维护 ADR 0024 的核心不变量。用户看到“发布成功”，下游当作“不是对象类型版本”；这属于发布校验应当拦下的非法制品，不应等到消费端暴露。
- **用户影响**：文件和 AI 识别被产品当作主推入口；用户采纳 2 个新对象候选后，该类型在 Agent 工具（对象列表/图表/查询）、数据服务按类型读取中全部失败，且 UI 没有拆分/修复能力，只得到内部错误。任何依赖 `typeId` 的消费方都拿不到生效版本。
- **修正方向与验收标准**：
  1. 服务端强不变量：凡 `modelId` 等于自身某对象类型 id 的模型（或由 `createType` 通道创建的模型带 `origin:type` 标记），必须恒有 `objectTypes.length===1 && objectTypes[0].id===modelId`。`saveModel`/`publishModel`/识别采纳统一拒绝违反者，返回专用码（如 `TYPE_MODEL_SINGLE_OBJECT`）与可行处置文案。
  2. 识别面板在“目标对象类型”上下文里：`object` 候选只允许“创建为新本体”（新 modelId）；`link-existing` 只允许写目标类型内部的属性/绑定等，不允许再往该 model 增加 objectType。
  3. 存量修复：对 `ot-acc-retest1212` 这类混合模型做一次性拆分/重建（目标类型保留原 modelId，附带对象另建本体并各自发布），迁移脚本要幂等、可回滚、有前后对照。
  - **验收标准**：① 对任一已发布类型，`GET /models/active?typeId=<id>` 返回 200，且其 `definition.objectTypes` 只有一个、`objectTypes[0].id===typeId`；对目录全量类型做 Agent `metaontoos_list_object_types`/图表抽样，0 个 502。② 在类型上下文采纳“新建对象”候选时收到明确拒绝且模型/active 不变；link-existing 8 个采纳场景回归仍通过且类型仍为单对象。③ 回归测试覆盖“已保存过的类型再经采纳写入第二对象”必须被拒绝（当前测试只覆盖工作区模型/未保存草稿）。

### D2（P0）“当前生效”仍是旧单模型心智：平台记录只维护目录第一个 active 类型，其余类型的实例没有维护入口

- **证据级别**：`[线上已复现]` + 代码根因。
- **线上事实**：12-14 验收 §4.1 第 2 条：「平台记录」只能维护工作区生效的那一个类型：下拉只列当前生效类型，其他类型不可选；同页业务对象浏览器却能切换多个类型。归档 `agent-b/dump-data-objects.txt` 只出现 `ot-demo-0001`；而 `k-models.json` 中多个类型 active。
- **代码路径**：
  - `PlatformRecordsPanel` 取 `active = workspaceActiveModel(catalog.models)`，只加载该模型的 definition，再把 `currentDefinition.value.objectTypes` 作为下拉选项、默认 `types[0].id`（`frontend/packages/workbench/src/features/data/PlatformRecordsPanel.tsx:26-27,39-55,129`）。
  - `workspaceActiveModel`：先找 `workspaceActive===true`；**当目录里没有任何条目声明 `workspaceActive` 字段时，回退到 `models.find(item=>item.active)`**（`frontend/packages/workbench/src/services/semantic-model-selection.ts:18-22`）。
  - ADR 0024 之后，`PlatformKernelService.catalog` 的每个条目只有 per-model `active`，不再输出 `workspaceActive`（`backend/src/ontology-kernel/platform-service.ts:91-101`）；`listPublishedModels` 按 `ORDER BY modelId,version` 返回（`backend/src/ontology-kernel/neo4j/store.ts:35-38`）。于是回退逻辑选中的是**按 modelId 排序的第一个 active 类型**（演示数据里是 `ot-demo-0001`）。
  - 每个类型模型只有一个 objectType，下拉永远只有这一个；旧 `workspaceActive` 抽象没有被删除，只是静默退化，和业务对象浏览器的 `catalogTypes(catalog.models)` 多类型选择不是同一套逻辑（`frontend/packages/workbench/src/features/data/SemanticDataExplorer.tsx:7,94`；`services/semantic-type-selection.ts:21`）。
- **产品逻辑错误在哪**：ADR 0024 明确“多个对象类型各自 active，无工作区 active 模型”，但实例维护页仍问“工作区当前生效的是谁”。这不是后端只能写一个类型（`putObject` 本来就按 `payload.model` 的 modelId/version 工作），而是前端选择契约过期导致入口错误。多类型是本平台的常态，单模型心智残留在最关键的写路径上。
- **用户影响**：普通用户进入「数据中心→业务对象→平台记录」，只能维护一个“碰巧排第一”的类型；若首个 active 是演示类型，会误以为实例维护不可用；其他类型的实例只能通过业务对象浏览器看，不能编辑。降低可信度，也让“实例维护通过”的验收结论只对 `ot-demo-0001` 成立。
- **修正方向与验收标准**：
  1. 删除平台记录对 `workspaceActiveModel` 的依赖；与业务对象浏览器共用同一个“已发布对象类型”列表（一个 active 版本/类型）和选中态。选中类型后按 `{modelId: active.version, ...}` 读取该类型定义、写入 `putObject` 时带该类型 active `{modelId,version,digest}`。
  2. 三个空态分开：“尚无已发布类型”“所选类型读取失败（可重试）”“所选类型尚无实例”；顶部固定显示“所选类型 / active 版本 / 内核修订”。
  3. 对包含多个 active 类型、且“首个 active 不是目标类型”的数据集做组件/真库回归；覆盖新建、编辑、读回、历史。
  - **验收标准**：① 存在 ≥2 个 active 类型时，平台记录下拉列出所有可见已发布类型，并能对非首个类型 `ot-acc-*`/`ot-link-*` 完成新增→读回→编辑；② 页面不再依赖 `workspaceActive` 字段；将目录顺序改为任意排序不影响可选范围；③ 无可用类型、读取失败、空实例分别出现不同可行动文案；④ `PlatformRecordsPanel` 内不再出现 `workspaceActiveModel(` 调用。

### D3（P1）版本对比在产品界面不可达；即使挂上，也比不到绑定/动作/流程/规则这些最该确认的变化

- **证据级别**：`[代码推断]`（全仓静态引用 + 测试断言；本轮未另在生产界面复测）。
- **事实**：
  - `ModelVersionCompare` 只出现在自己的实现与测试驱动中；`ReleasesPage.tsx`、`OntologyWorkbenchEditor.tsx`、`OntologyCenterPage.tsx`、`integrations/dsh-workbench/src/client.tsx` 均未 import/渲染它。测试甚至锁定“对比不得出现在版本页”：`frontend/packages/workbench/tests/model-workspace-components.test.mjs:491` 断言 ReleasesPage 渲染树中 `ModelVersionCompare` 为 null；`version-compare-panel.test.mjs:174-180` 同样断言。**因此用户从产品 UI 完全无法发起版本比较**——不是“做得不完整”，而是“没有入口”。
  - 比较器自身范围过窄：`version-compare.ts:10-13` 注释写明 `sections`（actions、flows、bindings、rules、…）**deliberately out of scope**；`VersionDiff` 只有 `objectTypes / properties / relations`（`:28-37`）。两个版本若只改了数据绑定、动作、流程、规则、语义口径，`identical` 仍为 `true`，界面只能提示“digest 不同，差异可能在未覆盖分区，不能认定完全相同”（`ModelVersionCompare.tsx:98-104`）。对于“发布前确认我删了哪个绑定/改了哪个动作”，该结论不可用。
  - 对比的数据源是当前这份全局目录页里的 `items`（`ModelVersionCompare.tsx:10-13,129-134`）；目录按版本全局分页 `pageSize:20`（`workspace-state.ts:118`）；`ownModelDirectory` 只是把当前页过滤后把 `total` 改成 `items.length`、`totalPages:1`（`model-directory.ts:10-18`），所以同一类型跨页的版本在侧栏也翻不到，对比更选不到。
- **用户影响**：发布/回滚评审没有 before/after；版本号只有 `1.0/1.1` 标签，用户只能凭记忆或逐页签肉眼比对。这是“版本化本体”应提供的核心决策支持，目前只存在于单测里。
- **修正方向与验收标准**：
  1. 在「本体版本」页签正式挂载对比入口（不要另起孤岛页）：默认 `当前 active` 对比 `上一已发布`；草稿存在时提供 `草稿 vs 当前 active`；可切换任意两个同类型版本。
  2. 版本选择按 `modelId+version` 直接读核（后端可按版本 key 取两记录），不依赖目录分页；后端或共享纯函数计算 diff。对比必须覆盖 `objectTypes、properties、relations（含 roles/relation properties）、actions、flows、bindings、rules、identityRules、valueRules、measures、semantics（含口径版本）`；按稳定 id 对齐，输出 added/removed/modified 与字段级 before→after；无法结构化的字段退化为稳定文本/JSON diff，并明确“未覆盖”而不是宣称 identical。
  3. 对比结果只读、不保存、不切草稿、不移动 active；读取失败明确报错，不显示空差异。
  - **验收标准**：① 在真实工作台打开任一已有 ≥2 个版本的类型，能在版本页选基准/目标并点击“开始对比”，结果按分区展示新增/删除/修改计数与条目；② 删除一个 binding、改一个 action 参数、改一条 flow、停用一条语义后，diff 分别列出且 `identical=false`；③ 仅对象/属性/关系相同时若 sections 不同，摘要写明“以下分区有差异”，不得只展示 typed-core 相同；④ 类型有 25+ 版本时仍可选任意两版本；⑤ 不挂载/卸载再挂载不改变编辑器 dirty/pending/active 状态。

### D4（P0 契约）类型版本 pin 不是可复现保证：pin 只固定列定义，不固定实例集合；读回把别的版本写入的行标成请求版本；写入时的类型版本没有保留在 `source.typeVersion`

- **证据级别**：`[代码推断]`；12-11 计划第十二切片记录了实测“请求 `typeVersion=1.0` 仍返回 100 条（实例写入于 1.1），page.model 与 item.model 均规范化为 1.0”。
- **事实**：
  - ADR 0024 §4：需要可复现时消费方按类型显式 pin 版本，数据服务、应用动作、AI 工具必须记录所用类型版本；验收 #3：数据服务与应用动作可 pin 类型版本并复现同一结果。
  - 实现：`page()` 与 `semanticTable()` 对类型模型都传 `allVersions:true`（`backend/src/ontology-kernel/platform-service.ts:106,177-178`）；`listEntityIds` 在 `allVersions` 时删除 `r.modelVersion=$version` 过滤（`backend/src/ontology-kernel/neo4j/store.ts:50-59`）。于是 pinned `typeVersion=1.0` 会返回 1.0、1.1、1.2 所有版本写入的**当前**实例；之后新增/物化的实例也立刻进入这个 pin 的结果集。数据服务把 `source.modelVersion`/`typeId` 原样当 `version` 传给 semanticTable（`backend/src/data/repository.ts:1221-1226`），所以 pin 只能固定列，固定不了行集与结果。
  - 溯源丢失：`page()` 把每个 `item.model` 直接覆盖为请求版本（`platform-service.ts:110-113`）；单条 `GET /objects/:id` 却走 `readObject` 返回存储的写入版本（`service.ts:164-176`；`store.ts:155-160`）。同一条实例在列表里 `model.version=1.0`、在详情里 `model.version=1.1`。计划 P1 第 4 条要求“写入时的类型版本放 `source.typeVersion`”，但 `SourceRef` 没有 `typeVersion` 字段（`backend/src/ontology-kernel/contracts.ts:70`），`readObject` 也没补。写入版本只存在于 Neo4j 修订节点的 `r.modelVersion`，对外被覆盖或只零星可见。
  - 投影不一致：`readObject` 返回对象原始 `values`，只按字段权限过滤，不按请求 schema 裁剪（`service.ts:168-174`）；`/objects` 页只改 `item.model` 不改 values。1.1 删除的属性会继续出现在 `/objects?version=1.1` 的 `values` 中；而 `semanticTable` 按请求类型 `properties` 生成列（`platform-service.ts:186-203`），旧字段表现为空串。两个对外读取 API 对“按请求版本解析字段”给出不同答案。新版本新增必填属性时，旧实例缺该字段，既没有发布前迁移提示，也没有读取时的兼容/缺失标记。
- **产品逻辑错误在哪**：ADR 0024 为了取消整库快照，把“可复现”责任下放给消费方 pin 类型版本；但“类型版本=列定义”与“实例集合=类型级、横跨所有版本”是两件事，产品文案与验收却把它们混成“pin 可复现同一结果”。同时对外响应把请求版本与写入版本混为一个 `model.version`，让审计无法分辨真实来源。
- **修正方向与验收标准**：
  1. 在契约里明确二词并有区别地实现：**Schema pin**（`typeVersion`，决定字段集与类型校验）与 **Data pin**（`dataRevision`，或显式对象修订向量/快照时间，决定行集）。所有读取响应（`/objects`、`/objects/:id`、`/semantic/table`、数据服务调用证据、AI 图表 source）返回 `requestedTypeVersion`、`writtenTypeVersion`（`source.typeVersion`）与 `dataRevision`；`model` 字段永不丢原始写入版本。
  2. 统一按请求版本投影 values：`/objects`、单条对象、`/semantic/table` 共用一个投影函数。不在请求版本字段集的字段不出现（或统一 `null` 并在 `trace` 给写入值），不能一个 API 泄露旧值、另一个变空。
  3. 发布新版本前做数据兼容检查（新增必填、字段类型变更、删除仍被实例填充/被绑定引用的字段），至少给出计数与迁移/确认路径。
  4. 若产品决定只做 schema pin，则必须修改 ADR 0024 验收 #3 与全部“pin 可复现同一结果”的文案，数据服务卡片显式写“列定义固定，数据实时”，不能保留当前承诺。
  - **验收标准**：① 类型 v1.0 发布后写 2 条，v1.1 新增 P、删除 Q 后再写 1 条：`/objects` 与 `/semantic/table` 在 `version=1.0`、`1.1` 下返回的字段集分别等于对应定义；Q 在 1.1 的 `/objects` 不再出现；每行 `source.typeVersion` 依次为 1.0/1.1；同一行在列表与单条中 `model.version` 一致（等于请求版本）且 `writtenTypeVersion` 一致。② `typeVersion=1.0` 的结果可用 `dataRevision` 固定；新增 1.2 实例后同一 `dataRevision` 的结果不变；不传 dataRevision 时响应明确 `dataPinned:false`。③ 关联回归：数据服务 pin v1.0 的列名与行集在 1.1 发布后不变（若选择 dataRevision 方案）；AI 图表 `source.typeVersion` 展示的是实际写入版本分布而不只是请求版本。④ 旧字段删除在发布前被影响检查标出并计数。

### D5（P0/P1）生命周期没有“退回/废弃/退役/删除/回滚”路径，发布也没有评审与可追责记录；并发草稿可乱序发布，active 指针可被静默倒回

- **证据级别**：`[代码推断]` + 交付记录中的手工清库说明。
- **事实**：
  - **没有终结类命令**：`Command` 封闭为 `saveModel | publishModel | activateModel | adoptRecognitionCandidates | putObject | putRelation | publishObjectRelease`（`backend/src/ontology-kernel/contracts.ts:87-92`；`backend/src/ontology-kernel/controller.ts:70`；`service.ts:29-158`）。全仓无 `deleteModel / retireModel / deprecateModel / discardDraft / deleteObject / deleteRelation`。实例删除也是死路：平台记录面板保留“尝试删除（将明确拒绝）”按钮并说明内核没有删除语义（`frontend/.../data/PlatformRecordsPanel.tsx:162-167`）。
  - **前端没有回滚/恢复入口**：`activateModel` 只被内部发布守卫与迁移脚本调用（`platform-service.ts:280-288`；`legacy-migration.ts:313-314`）；「本体版本」页只有历史修订号读取、复制到新版本（`ReleasesPage.tsx:44-49`），工作台只有保存草稿/发布校验/发布本体版本（`OntologyWorkbenchEditor.tsx:263-269`）。12-11 交付记录 §7 写“验收类型可按 modelId 删除其模型修订与 active 指针”作为运维清理；12-14 验收 §5 写内部草稿“后续可清理”。**产品没有提供这个能力。**
  - **草稿与发布无基线规则**：`saveModel` 以 `(modelId, version)` 为单位建/改草稿；`createVersion`/`copyVersion` 可把任意版本复制成任意不同版本标识的新草稿（`workspace-state.ts:176-196`）。没有“每个类型最多一个未完成草稿”的约束；`publishModel` 只校验草稿自身 revision（`service.ts:80-83`）不检查“草稿是否基于当前 active”；发布后无条件 `setActiveModel` 到该版本。**两个草稿 1.1/1.2 并存时，先发 1.2 再发 1.1 会把 active 指针从 1.2 静默移到 1.1**；两人各自新建版本也互不冲突（CAS 键不同）。另外对已发布版本再次 `publishModel` 会直接返回 `already` 成功，但不会恢复 active 指针（`service.ts:82`），只有 `activateModel` 能移动。
  - **发布无业务评审、无追责元数据**：`publishModel` 只做结构校验；`ModelRecord` 仅有 definition/revision/status/digest（`contracts.ts:26`），目录项也没有发布者/发布时间/变更说明（`contracts.ts:37-46`）。默认 administrator 对 `*` 拥有全部动作（`backend/src/shared/domain.ts:70`），`platform-authority` 只检查 `model:publish` 权限（`platform-authority.ts:30-33`），没有提交人≠批准人、没有审批状态、没有评审意见/驳回分支。发布弹窗的影响摘要只是展示：`session.publish()` 不读影响结果，`确认发布` 按钮不因 `breaking>0` 变化（`OntologyWorkbenchEditor.tsx:268,300-305`；`workspace-state.ts:268`）。`operation` 记录只供原提交者做幂等核对，不是审计查询。
  - **删除数据的技术护栏在类型发布路径上失效**：`release-data-guard` 的“删除仍有实例的对象类型需先迁移或退役”只包裹旧 `publishObjectRelease`（`platform-service.ts:306-311`）；且它用旧工作区 `getActiveModel(config.workspaceId)` 作为 before/next（`:272-278`），ADR 0024 清退 `local-ontology` 后返回 null，`verifyReleaseData` 在 `:291-292` 直接 return。真正的 `publishModel` 完全不调用它。因此删除仍有实例/映射/数据服务依赖的属性或类型，不会在类型发布时被拦。
- **用户影响**：类型标识填错、草稿被污染、试点/验收类型需要清理时，产品内无路可走；生产目录只增不减。误发布无法回滚到上一生效版本（内核有开关，但用户够不到、也无回滚说明）。多编辑者并行时 active 可能倒退且没人知道为什么。审计/业务方问“谁批准了这个变更、基于哪个版本、影响了谁”，系统答不出来。
- **与行业差距**：见 §3。Palantir 的 status（active/experimental/deprecated）+ cleanup（先弃用后删除）、TopQuadrant 的 working copy/workflow（冻结评审→批准/驳回→生产生效）、Stardog 的 revert=带消息的新 commit，均把“进入生产前评审”与“退出生产/恢复”做成一等公民。
- **修正方向与验收标准**：见 §4.1 状态机与 P0-4/P0-5/P1-2。核心可验收项：
  1. 草稿可废弃：仅 `draft` 可 `discardDraft`，不影响已发布；操作有回执/审计。
  2. 每个类型最多一个开放草稿 + 草稿记录 `baseVersion/baseDigest`；发布时 `baseVersion` 必须等于当前 active，否则 409 `BASE_VERSION_SUPERSEDED` 并给出“对比差异/基于最新版本重建”入口。两人同时“新建版本草稿”只有一个草稿创建成功，另一个收到该草稿链接。
  3. 类型级 `deprecate`（仍可读、UI 多显示已弃用、阻止新消费方 pin/新关系/新实例，可填替代类型）→ `retire`（清 active、保留历史只读、默认选择器隐藏、消费方拿明确 `TYPE_RETIRED`）→ `delete`（仅从未发布且无实例，或已 retire 且 0 实例/0 pin；带引用清单与输入确认；操作写审计并保留 tombstone）。发布属性删除/新增必填/类型变更时，若有实例填充或被映射/数据服务引用，默认阻断并列出计数。
  4. 回滚：常规路径是“从旧版本恢复到新草稿→对比→校验→发布为新版本”（active 版本号单调前进）；紧急指针回滚 `activateModel` 单独暴露为「回滚生效版本」，要求 `ontology:manage`（或独立 rollback 权限）+ 原因必填 + 写不可变审计事件（from/to/actor/time/operationId），不静默；已发布版本本身不改。UI 的版本列表显示回滚事件。
  5. 发布记录：每次发布/弃用/退役/回滚/回滚指针都写 `{entityId, version, digest, action, actor, at, note, baseVersion?, approval?}`；`ModelRecord` 或并行 version metadata 可读；UI 版本时间线显示。历史数据没有这些字段时展示“未知/历史迁移”，不得伪造。
  - **验收标准（最小集）**：① 建一个草稿后点「废弃草稿」，记录不再出现在版本列表且 `GET` 404/或显式 discarded；已发布版本不可被编辑/删除。② 先发 1.2 后尝试发旧的 1.1 草稿：返回 409 且 active 仍为 1.2；用“基于最新版本重建”后可正常发布。③ “回滚到 v1.0”：普通用户无权限被拒绝；有权限者填写原因后 active 指向 v1.0，v1.1 记录保持不可变，审计可见回滚事件，随后发布 v1.2 后指针正常向前。④ 删除一个仍有 10 条实例/被 1 个数据服务 pin 的属性或类型：发布前被阻断、返回消费者清单与计数；先退役/迁移后成功。⑤ 发布记录含 actor/time/note/digest，与操作记录、active 指针一致；不同用户看到同一时间线。⑥ 对 `ot-acc-*`/`ot-link-*` 等验收类型可在 UI 退役/清理，无需运维手删 Neo4j。

---

## 3. 行业产品通常怎么处理（公开官方资料）

| 产品 / 机制 | 官方资料要点 `[行业]` | 对 MetaOntoOS 的启示 |
| --- | --- | --- |
| **Palantir Foundry · 分支与提案评审** | Branch 上的本体修改独立于 `main`；创建 proposal 时填写名称与说明，reviewer 可对全部或特定资源逐个批准/驳回，满足审批策略与检查后才能 merge；有审批权限者即使不在 reviewer 列表也可批准（[Branching the ontology](https://www.palantir.com/docs/foundry/ontologies/branching-ontology/)、[Review ontology proposals](https://www.palantir.com/docs/foundry/ontologies/review-ontology-proposals)） | “发布前评审”是一等公民：有独立提案、评审人、逐项批准/驳回、检查通过才合并；不是点一个确认框。MetaOntoOS 可保留按类型发布，不必照搬整库分支，但需 `in_review` 态与审批记录。 |
| **Palantir Foundry · 保存/恢复** | Ontology Manager 的编辑先存为本地 working-in-progress；Save 打开 Review edits 复核后才对他人与应用生效；把某 object type 恢复到历史版本会撤销其后变更、加入当前 working state，仍需再 Save 才生效（[Save changes to the Ontology](https://www.palantir.com/docs/foundry/ontology-manager/save-changes/)、[Review and restore changes](https://www.palantir.com/docs/foundry/ontology-manager/restore-changes/)） | 回滚是“从旧版本恢复为新草稿再发布”的前向动作，并经复核生效，不是悄悄移动 active；与建议的 restore-as-new-draft 一致。 |
| **Palantir Foundry · 状态与清理** | 对象类型/属性/链接/动作/接口有 status：active、experimental、deprecated、example；status 为 active 时**不能删除**，须先改为 experimental 或 deprecated；deprecated 表示即将删除、不应再被应用依赖。Ontology cleanup 工具识别可删除对象类型，提供 **Deprecate**（在所有上下文显示为 deprecated，通知使用者未来移除）与 **Delete**（并移除对象存储数据）等动作（[Statuses](https://www.palantir.com/docs/foundry/object-link-types/metadata-statuses/)、[Edit object types](https://www.palantir.com/docs/foundry/object-link-types/edit-object-type)、[Ontology cleanup](https://www.palantir.com/docs/foundry/ontology-manager/cleanup)） | 退役/删除不是直接 hard delete：先有 deprecated 过渡态与面向消费方的可见提示，再清理；删除要评估关联/依赖。MetaOntoOS 至少需要“已弃用→已退役”两级与依赖检查。 |
| **Palantir Foundry · 导出/导入** | 可把 Ontology working state 导出为 Ontology JSON，用编辑器修改后再导入；导出包含 working state 中的变更（[Export, edit, and import an Ontology](https://www.palantir.com/docs/foundry/ontology-manager/export-import/)） | 导入导出以“工作状态→校验/评审→保存”为路径，不是绕过审核直接写 active。MetaOntoOS 应导出带 schema 版本的 bundle、导入永远落草稿。 |
| **TopQuadrant TopBraid EDG · 工作流** | workflow 拥有隔离的 working copy，变更在授权用户评审、批准、commit 回 production 之前不属于资产集合；可有多个并行 workflow。Basic workflow：Uncommitted（可编辑）→ Freeze for review（冻结）→ Approved / Rejected → Complete；production editor 才能批准/应用到生产；可查看 working copy 与 production 的比较报告、以及会受此变更影响的其他 working copies；工作流模板可按治理角色/权限定义转换，并可用 SHACL shapes 作为 commit 前约束（[Understanding and Using Workflows](https://docs.topquadrant.com/7.1/user_guide/workflows/)） | 状态机、角色（工作副本编辑者 vs 生产审批者）、校验门、与生产对比、影响提示、并行工作副本隔离，六件套齐全；SHACL 思路可映射为 MetaOntoOS 的发布门禁不变量（D1）。 |
| **PoolParty · 审批与历史** | Approval Workflow 中，概念被创建、编辑或导入即进入 Draft，经 Suggested，由有权限的评审者批准/拒绝，拒绝可附说明供下一处理人参考；批准后状态 Approved。PoolParty History 记录所有概念变更及工作流状态变更，展示“谁在何时改了什么”，可在两个批准状态之间审计改动（[Approval Workflow](https://help.poolparty.biz/pp2025r1/en/user-guide-for-knowledge-engineers/expert-features/the-workflow-dashboard/approval-workflow.html)、[Workflow in Action](https://help.poolparty.biz/en/user-guide-for-knowledge-engineers/expert-features/the-workflow-dashboard/approval-workflow/workflow-in-action.html)、[PoolParty History on Concept Level](https://help.poolparty.biz/pp2025r1/en/user-guide-for-knowledge-engineers/advanced-features/poolparty-history/poolparty-history-on-concept-level.html)） | 每次编辑/导入自动进 Draft，不直接生效；驳回带意见可操作；状态变化本身也是历史的一部分（不仅是定义 diff）。MetaOntoOS 的采纳草稿/新版本草稿也应有清楚的状态与历史。 |
| **Stardog · 版本控制** | 开启后自动跟踪所有数据库变更，每次 commit 有作者/时间/提交说明；`vcs diff` 展示两版本差异；`vcs revert` 逆序应用差异，**重放本身创建一条带提交消息的新 commit**；官方建议 revert 前先用 diff 检查效果；历史可另行查询（[Stardog Versioning tutorial](https://github.com/stardog-union/stardog-examples/blob/master/examples/cli/versioning/README.md)） | 回滚可追溯且不抹掉历史；diff 先行。MetaOntoOS 的 `activateModel` 指针移动不产生新版本、无说明，应至少生成一条可查询的版本事件，并把 diff 作为回滚 UI 的前置步骤。 |
| **WebProtégé（开源）· 协作编辑** | 项目包含 OWL 本体、变更历史、issue/评论；所有本体变更被跟踪并归组为 revisions（以原子 UI 操作为单位），可以回滚单个 revision，revision 标签按变更自动生成（[protegeproject/webprotege](https://github.com/protegeproject/webprotege)、[CEUR Vol-2180 paper-26](https://ceur-ws.org/Vol-2180/paper-26.pdf)） | 开源协作编辑器也把“细粒度、可回滚的 revision 历史 + 评论/issue”作为核心，而不是只有整模型版本号。MetaOntoOS 至少要让用户看见并比较每个版本里具体改了什么。 |

**行业共识（对应到本平台）**

1. **草稿/工作副本与生产隔离**，且草稿不是“碰巧 status=draft 的版本记录”，而是有明确基线与归属的变更集。→ D5。
2. **进入生产前有显式评审/批准**，批准绑定到被审的 revision/digest；驳回可带意见并可继续编辑。→ D5、P1-2。
3. **版本历史不可变、可追责**：作者、时间、说明、状态变化都进入历史；恢复/回滚本身也是一条历史。→ D5、P0-5。
4. **差异先行**：对比覆盖所有受管定义，并能看到对消费者的影响（映射、服务、应用）；高风险变更需要确认或阻断。→ D3、P1-3。
5. **先弃用、后删除，删除有依赖门槛**。→ D5、P0-4。
6. **导入导出、批量采纳等旁路同样进草稿/审核**，不直接生效。→ D1、P2-1。

---

## 4. 可落地的产品规则、状态机与页面流程建议

### 4.1 目标状态机（不引入“发布批次”层级，符合 ADR 0024）

**版本（每个对象类型独立）**

```
（无）──新建本体──▶ draft ──校验通过──▶ draft(validated，派生非持久态)
                      │                        │
                      │ 提交评审（可选，按策略） ▼
                      │                   in_review ──批准──▶ approved
                      │                      │                 │
                      │                   驳回/退回 ─▶ draft   │
                      └────────── 发布（须 current）◀──────────┘
                                   │
                                   ▼
                             published / active ──新版本发布──▶ superseded（只读）
                                   │
                                   └─弃用类型(类型级)─▶ deprecated ─▶ retired ─▶ deleted(仅无实例/无引用)
```

- **类型级状态**（与版本状态分开）：`active`（至少一个 active 版本；可读、可维护）、`deprecated`（仍可读；目录/选择器标“已弃用”；禁止新增映射/数据服务 pin/跨类型关系/实例写入，可指定 `replacedBy`）、`retired`（清 active 指针；默认目录隐藏；历史版本、实例、审计保留只读；消费方错误码 `TYPE_RETIRED`）、`deleted`（仅从未发布且无实例，或 retired 且 0 实例/0 引用；保留 tombstone 审计）。
- **草稿规则**：每个类型同时最多 1 个开放草稿；草稿记录 `baseVersion && baseDigest`（新建类型为 null）；版本号可系统建议（active 为 1.1 → 建议 1.2），允许用户改但要校验格式与唯一性；同一版本的草稿永远不能与已发布版本同名。
- **发布规则**：`publish = (draft 且校验有效且 bound digest 未变) && draft.baseVersion===activeVersion && 影响门禁通过（或对 breaking 明确确认） && 有权 model:publish &&（若策略启用）已批准且批准 digest===当前 digest`。发布后把原 active 置 `superseded`，新版本置 `active`；写 `publishedBy/publishedAt/changeNote`。
- **回滚规则**：默认“恢复到新草稿 → 对比 → 校验 → 发布为新版本”（版本号前进，历史不改）；紧急“切换生效指针”只在有 `ontology:manage`（或独立 rollback 权限）、填写原因、生成不可变回滚事件后执行，UI 在版本时间线显示“由 vX 回滚至 vY（原因/操作人）”；再次发布旧的已发布版本不能偷偷重激活，必须显式回滚。
- **删除草稿**：`discardDraft(modelId, version, expectedRevision)`，仅 draft、不影响已发布；记录操作。`deleteType` 仅允许 `never-published && 0 实例`，其他一律走 `retire`。
- **状态转换权限**：model:write（编辑/保存/提交草稿）、model:publish（提交评审/批准/发布按策略）、model:manage/rollback（回滚指针、弃用、退役、删除）。提交人≠批准人（启用双人复核时）。

### 4.2 P0（阻断“生产可用”的闭环缺口；先在现网数据的影子/测试环境验收）

| # | 规则/改动 | 验收标准 |
| --- | --- | --- |
| **P0-1**（D1） | 强制类型模型单一对象类型不变量（服务端 + 识别采纳面板改造 + 存量混合模型迁移） | 见 D1 验收 ①②③；目录所有已发布类型 `models/active?typeId` 200；采纳“新建对象”在类型上下文不再产生多对象模型。 |
| **P0-2**（D2） | 平台记录改用与业务对象浏览器一致的“全部 active 类型”选择器，按所选类型 active 版本读写 | 存在 ≥2 active 类型时可对非首个类型完成新增/编辑/读回/历史；无 active、读取失败、空实例空态分离；不再使用 `workspaceActiveModel`。 |
| **P0-3**（D4） | 明确并实现 Schema pin 与 Data pin；统一按请求版本投影 values；写入版本进 `source.typeVersion`/响应；数据兼容性检查 | 见 D4 验收 ①-④：列表/单条/表字段一致；`source.typeVersion` 真实；`dataRevision`（或明确声明不做数据固定并改 ADR/文案）能固定行集；删除字段不在新版本 `/objects` 泄露。 |
| **P0-4**（D5） | 最小退出路径与并发/顺序规则：① `discardDraft`；② 每类型最多一个开放草稿 + `baseVersion` 校验，旧基线发布 409；③ `deprecate/retire/deleteType`；④ 紧急回滚入口受权+必填原因+审计；⑤ `publishModel` 也接数据/引用守卫（删除仍有实例的字段/类型、被映射/数据服务/关系引用的字段默认阻断，返回清单与计数） | ① 废弃草稿后版本消失且已发布不受影响；② 先发 1.2 再发旧 1.1 被 409 拒绝；按最新基线重建后可发；③ 弃用/退役/删除转换按状态机执行且 UI/选择器/接口状态一致；④ 回滚操作在时间线可见，含操作人/时间/原因；⑤ 删除仍有数据的属性/被消费的字段的发布被阻断并列清单；先迁移/退役后成功。 |
| **P0-5**（D5） | 发布/退役/回滚审计元数据与时间线：`publishedBy/publishedAt/changeNote`（+审批信息）、操作类型、from/to 版本；目录/版本页/接口可读；历史缺失显示未知 | 任一新发布事件在目录/版本页显示操作人、时间（Asia/Shanghai 可读）、版本号、说明、digest；操作记录可按类型/版本查询；不同身份读同一时间线；旧数据不伪造。 |

### 4.3 P1（生产级治理与决策支持）

| # | 规则/改动 | 验收标准 |
| --- | --- | --- |
| **P1-1**（D3） | 版本对比正式挂载 + 全分区覆盖 + 任意两版本可选（不依赖目录分页） | 见 D3 验收 ①-⑤；删binding/改action/改flow/停用语义均被列出；类型 25+ 版本可选任意两版本。 |
| **P1-2**（D5） | 评审/审批流（`in_review`、`approved/rejected`）：可绑定评审人/角色；驳回必填理由；批准 token 绑定 revision+digest；策略启用时提交人≠批准人；通知/待办；批准后草稿变更则批准失效 | ① 双人策略开启时同账号提交再批准返回 403 `SELF_APPROVAL_FORBIDDEN`；另一有权限账号批准成功；② 批准后改任一内容→批准失效，须重新批准；③ 驳回带意见退回草稿可继续编辑；④ 发布事件记录提交人/批准人/时间/意见/digest；⑤ 未启用策略的现有管理员流程不回归。 |
| **P1-3**（D5/影响） | 把发布影响从“只读展示”改为门禁：真实消费者扫描（映射运行、已发布数据服务的 pin、应用中心应用/动作/流程、AI 工具/数字员工、其他类型关系/绑定对该字段的引用）；不再把“候选自带的动作”与自动生成的 `semantic-query` 占位当作真实外部消费者；结果按破坏性/新增/警告分层并与发布阻断规则一致 | ① 删除被某已发布数据服务 pin 的字段→发布弹窗 Breaking 列出该服务名与 id，默认阻断/必须明确确认；② 删除被某映射运行写入的字段→列出 run、资产、typeId；③ 删除被其他类型关系角色引用的类型→列出引用类型与关系；④ 只有候选自带动作时“真实外部消费者=0”且明确显示扫描范围/局限，不虚构数量；⑤ 预览接口与真正发布执行同一判定（不能提示 breaking 却放行）。 |
| **P1-4**（目录） | 目录按“类型”分页：新增按类型聚合的目录接口/视图（一行一个类型：active 版本、是否有草稿、状态、最近发布人/时间、版本数量）；「本体版本记录」按类型 id 服务端取全部版本并支持翻页，不再对全局页做 `totalPages:1` 截断 | ① 310+ 类型、每类多版本时，首批加载 20 行＝20 个类型，无类型被拆成多行或漏掉；② 搜索/状态筛选服务端生效并覆盖全量而非当前页；③ 任一类型 30 个版本可从版本记录逐页到达并打开/对比；④ 无工作区模型时 landing 不再显示“共 N 个版本 · 本页 X 个类型”的错位统计。 |
| **P1-5**（权限） | 把管理动作从写入中拆开：`ontology:write`（编辑/草稿）、`ontology:publish`（发布/批准）、`ontology:manage`（弃用/退役/删除/紧急回滚/授权）；默认管理员自用可保留，但客户可配置只能写不能发/只能审不能写；所有拒绝回 403 且写审计尝试 | ① 仅有 write 的角色能保存/校验，发布/批准/退役均 403；② 具有 publish 但无 write 的角色不能改内容；③ 双人复核策略可配置并生效；④ UI 按权限禁用按钮的同时后端仍强制拒绝（防绕过）。 |
| **P1-6**（实例） | 实例删除/作废语义：要么提供 `deleteObject`（带来源/引用/修订审计，软删 tombstone），要么移除死按钮并明确只读；对来源物化实例保持只读并在响应标 `readOnlyReason`；编辑历史记录操作者 | ① 不再出现“点删除必失败”的入口；② 若实现删除：有权限用户删除后列表不返回、历史/审计仍可查、来源物化记录拒绝并可解释；③ 平台记录表单对来源记录只读且文案解释原因。 |

### 4.4 P2（体验一致、互操作与效率）

| # | 规则/改动 | 验收标准 |
| --- | --- | --- |
| **P2-1**（导入导出） | 类型/版本级导出导入：导出版本化 JSON bundle（schema 版本、类型 id、版本号、digest、定义、绑定/来源描述；**不含凭据/密钥/对象存储私有路径**），支持单个已发布版本或管理态整库；导入永远先落草稿，跑同一校验与对比，冲突/未知字段显式报错；可一键导出/复制给另一环境 | ① 导出一个已发布类型 v1.1→导入空环境生成同定义新草稿（不直接发布）；② 规范化定义/digest 往返一致；③ 修改 bundle 中 version 与 modelId 不一致时拒绝；④ 导出文件中无 secret；⑤ 导入后的草稿需经正常校验/发布才能 active。 |
| **P2-2**（版本标识） | 版本号规则产品化：自动建议下一个版本号；定义允许的格式（建议 `主.次`，最多三段）；禁止与已有版本重名（给 `VERSION_ALREADY_EXISTS` 与去打开入口）；创建草稿后显示“基于 v1.1”；变更说明在发布时必填（可预填模板） | ① 打开 1.1 类型新建版本默认填 1.2；② 填已存在的 1.1 时报“该版本已存在”并提供打开；③ 不合法格式即时校验；④ 发布弹窗不能跳过变更说明。 |
| **P2-3**（12-14 §4.2 线上轻微问题） | ① 页头状态与左侧对象树统一：拆成“类型状态：有生效版本 v1.1”和“当前打开的草稿 v1.2（未发布）”两块，不再同屏“已发布 vs 未发布草稿”自相矛盾；② 已发布只读视图顶栏「新建本体版本草稿」不再置灰，改为可点并直接进入同样的新建版本对话框（或在旁明确提示入口）；③ 列表行用 `objectTypeName` 中文名并保留技术 id 副标题；④ 业务对象空态区分“该条件下无实例”与“读取失败”，不暗示数据丢失；⑤ 上传解析任务读取失败与上传成功分别呈现，可重试任务列表；⑥ 本体中心提供“实例维护/平台记录”直达入口；⑦ 内部错误码（KERNEL_NOT_READY、镜像/修订等）翻译成“发生了什么+下一步操作”，技术码折叠在“技术详情” | 12-14 §4.2 七条逐条有 UI 回归：打开已发布版本页头与对象树不再同时出现相互矛盾的状态；已发布只读视图能一键发起新版本草稿；列表显示中文名；上传成功/任务读取失败可分辨；业务对象空态明确；本体中心可到实例维护；主要错误文案不直接裸露内部码或有“技术详情”折叠。 |
| **P2-4**（协作历史） | 类型级 Change History/时间线：按版本显示发布、草稿提交、评审、驳回、弃用、退役、回滚、对比入口；支持评论/issue 关联到类型或字段（借鉴 WebProtégé/PoolParty） | ① 一个类型的所有状态变化按时间倒序可见，条目含操作者与对象；② 评论可定位到类型/字段且不改变定义；③ 无历史时展示空态而非伪造。 |
| **P2-5**（数据快照可选） | 为高复现要求的数据服务/应用动作提供“固定 dataRevision 的语义读取”或“按物化批次的只读视图”，并在服务卡片显示固定的是 schema 还是数据快照 | ① 手工新增/重新物化后同一 pinned 调用的行集保持不变；② 解除固定需显式操作并记录；③ UI 清楚区分“Schema 固定/数据快照固定/均未固定”。 |

### 4.5 页面流程建议（按用户任务串起来）

1. **本体列表（landing）**：一行一个类型（非版本）；每行显示中文名 + 类型 id、状态徽标（生效/已弃用/已退役/草稿中/评审中）、当前 active 版本、最近发布人+时间、版本数、操作（打开 / 新建版本草稿 / 更多：对比、历史、弃用、退役、删除）。默认只展示 active+deprecated，归档/已退役可切换查看；分页按类型。搜索/筛选由后端全量执行。
2. **类型工作台（打开具体版本后）**：顶部固定身份条「类型 {name}（{id}） · 生效版本 v1.1 · 当前查看 v1.2 草稿（基于 v1.1）」；状态 `已发布只读` 时主按钮为「新建下一版本草稿」；草稿态依次「保存草稿 / 发布校验 / 提交评审（若启用）/ 发布本体版本」；校验面板显示绑定 revision/digest，任何编辑自动失效。
3. **版本页（「本体版本」页签）**：上半区＝当前类型全部版本时间线（服务端按类型取，不受目录分页影响）：版本号、状态（草稿/评审中/已批准/生效/历史/已弃用）、发布人/时间/说明、操作（对比、查看、恢复为新草稿、废弃草稿、回滚生效版本[受权+]）；下半区＝版本对比面板与差异结果（对象、属性、关系、动作、流程、绑定、规则、语义分区 tab）。对比默认选「当前生效」vs「上一版本」；草稿存在时默认「草稿」vs「当前生效」。
4. **发布确认弹窗**：三段式：①发布校验（valid、绑定 digest）；②变更摘要（全分区 added/removed/modified 计数，可展开关键破坏项）；③消费者影响（真实外部消费者清单、Breaking 清单、扫描范围与不完整提示）。有 Breaking 时按钮文案变「确认破坏性变更并发布」，要求勾选/输入原因；策略要求审批时显示「提交评审」而非直接发布。确认后展示回执：版本、digest、发布时间、发布人、active 指针已切换、operationId。
5. **数据中心 → 平台记录**：顶部类型选择器（全部可见已发布类型，可搜索），选中后显示「类型 / active 版本 / 是否来自来源物化（只读）」；表单由所选类型 active 定义生成；无类型、加载失败、无实例三种空态；来源物化记录只读但有原因说明；「读取历史」按修订展示并含操作者/时间（若后端提供）。

---

## 5. 其余已确认的问题（12-14 验收 §4.2 线上轻微项，快速修正清单）

这些不进入 Top 5，但都直接影响用户对“生命周期是否闭环”的信任，建议与 P2-3 一并处理：

| 线上已复现问题 | 验收标准 |
| --- | --- |
| 同屏状态自相矛盾：页头“已发布”vs 左侧对象树“未发布草稿”；未说明是两层 | 状态条明确区分“生效版本”与“当前打开的草稿”；同一屏不再对同一对象给出相反状态词；已发布只读时对象树不显示“未发布草稿”。 |
| 发布后顶栏「新建本体版本草稿」整块置灰且无提示；真正入口在版本页 | 已发布只读时该按钮可点击并打开与版本页一致的新建版本对话框；或替换为带解释的显式入口；不能用无解释的 disabled 控件。 |
| 本体列表只显示技术标识 `ot-*`，后端已返回的中文名 `objectTypeName` 未展示 | 列表主标题显示中文名（缺失时回退 id），id 作为副标题/title；搜索同时匹配两者。 |
| 业务对象页默认切最新发布类型，空态文案易被误读为数据丢失 | 空态文案先说明“类型 {name} 已发布，但此筛选条件下无对象”，提供切换类型/清筛选；读取失败另用错误态。 |
| 上传后同时出现“正在上传并解析…”与“任务列表读取失败” | 上传解析与任务列表请求分别呈现状态；列表失败不否定上传结果，提供重试且不重复上传。 |
| 实例维护入口在数据中心页面底部，本体中心无入口 | 本体工作台/对象数据页签提供直达“到数据中心维护实例”的深链并带上 typeId；平台记录接受 typeId 深链预选。 |
| 错误提示暴露内部概念（KERNEL_NOT_READY、修订/镜像）且无处置路径 | 用户区只显示可行动文案（例：“发布服务暂不可用，请稍后重试；你的草稿已保留”）；原始码放“技术详情”；每种错误至少一个下一步（重试/刷新/重读/联系管理员）。 |
| （代码补充，未在线上单独复测）`publishObjectRelease` 旧命令仍可被 API 调用，但其数据守卫用旧工作区指针、清退后直接 early-return | 明确该命令为退役/不接受（返回 `COMMAND_RETIRED`），或补同等守卫与测试；不让未受保护的旧写路径继续开放。 |
| （代码补充）`models/active` 不带 typeId 时返回 null/404，旧接口语义仍留在前端/宿主；`OntologyModelWorkspace` 仍保留 `workspaceActive` 回退 | 清掉页面级单模型回退；对外文档与契约只保留“按类型 active”（兼容层标注移除期限）；打包检查无 `workspaceActive` 写入目录。 |

---

## 6. 局限与未验证

- 本轮未登录生产、未发起任何 API 写入或删除；线上事实仅来自 12-14 验收记录与归档 `verification/prod-lifecycle-20261211`。D1/D2 的线上复现来自该归档；D3/D4/D5 的代码判断依据当前 main 与线上验收版本在相关路径无差异（由同轮审查的 API 报告 `git diff 3fffd750..HEAD -- frontend integrations backend` 为空佐证）。
- 写作期间工作区出现其他同事的未提交修复（D1/D2 相关文件）；本报告基于 HEAD/线上版本快照，不代表这些修复已合入或已验证。合并后请按 §4.2 的 P0-1/P0-2 验收标准重新走一遍（尤其“非首个类型实例维护”和“采纳新建对象候选被拒绝/另建本体”）。
- 未运行浏览器 E2E 或真库测试；未对性能/规模做压测；“310 类型、612 版本、13 页目录”的规模影响仅引用既有记录与代码分页逻辑。
- 行业资料为 2026-12-15 公开官方文档/官方示例的检索摘要（Palantir Foundry、TopQuadrant TopBraid EDG 7.1、PoolParty 2025 R1、Stardog 官方示例、WebProtégé GitHub/CEUR 论文）；产品版本更新可能改变细节，引用链接均在本报告内可溯。
- 各缺陷的修复优先级默认以“是否阻断生产级全生命周期”排序；若管理层近期只关心试点演示，P0-1/P0-2 仍建议先修（它们是普通用户下一次点击就会遇到的失败），其余可作为上市前 gates。

---

## 7. 参考来源

**项目内证据**

- `docs/development/2026-12-14-prod-lifecycle-user-acceptance.md` §1–§5
- `docs/development/2026-12-11-ontology-lifecycle-acceptance.md` §1–§9
- `docs/adr/0024-object-type-only-versioning.md` §1–§6
- `docs/superpowers/plans/2026-12-10-object-type-only-versioning.md`（含第十二切片实测）
- `verification/prod-lifecycle-20261211/agent-b/k-retest-type-readback.json`、`agent-b/evidence.json`、`agent-b/dump-data-objects.txt`、`agent-b/k-models.json`
- 代码：`backend/src/ontology-kernel/{contracts.ts,service.ts,validation.ts,platform-service.ts,controller.ts,platform-authority.ts,release-data-guard.ts}`、`backend/src/ontology-kernel/neo4j/store.ts`、`backend/src/recognition/{domain.ts,kernel-first-adoption.ts}`、`backend/src/data/{impact-analysis.ts,repository.ts}`、`frontend/packages/workbench/src/features/ontology/kernel/{workspace-state.ts,ModelVersionCompare.tsx,version-compare.ts,model-directory.ts,OntologyModelWorkspace.tsx,ObjectTypeDirectory.tsx}`、`.../workbench/{OntologyWorkbenchEditor.tsx,sections/ReleasesPage.tsx,ObjectDirectoryPage.tsx}`、`.../features/data/{PlatformRecordsPanel.tsx,ModelImpactSummary.tsx}`、`.../services/{semantic-model-selection.ts,ontology-workbench-projection.ts}`、`integrations/dsh-workbench/src/{semantic-api-host.mjs,client.tsx}`

**行业资料（检索于 2026-12-15）**

- Palantir Foundry：[Branching the ontology](https://www.palantir.com/docs/foundry/ontologies/branching-ontology/)、[Review ontology proposals](https://www.palantir.com/docs/foundry/ontologies/review-ontology-proposals)、[Save changes to the Ontology](https://www.palantir.com/docs/foundry/ontology-manager/save-changes/)、[Review and restore changes](https://www.palantir.com/docs/foundry/ontology-manager/restore-changes/)、[Statuses](https://www.palantir.com/docs/foundry/object-link-types/metadata-statuses/)、[Edit object types](https://www.palantir.com/docs/foundry/object-link-types/edit-object-type)、[Ontology cleanup](https://www.palantir.com/docs/foundry/ontology-manager/cleanup)、[Export, edit, and import an Ontology](https://www.palantir.com/docs/foundry/ontology-manager/export-import/)
- TopQuadrant TopBraid EDG：[Understanding and Using Workflows](https://docs.topquadrant.com/7.1/user_guide/workflows/)
- PoolParty：[Approval Workflow](https://help.poolparty.biz/pp2025r1/en/user-guide-for-knowledge-engineers/expert-features/the-workflow-dashboard/approval-workflow.html)、[Workflow in Action](https://help.poolparty.biz/en/user-guide-for-knowledge-engineers/expert-features/the-workflow-dashboard/approval-workflow/workflow-in-action.html)、[PoolParty History on Concept Level](https://help.poolparty.biz/pp2025r1/en/user-guide-for-knowledge-engineers/advanced-features/poolparty-history/poolparty-history-on-concept-level.html)
- Stardog：[Stardog Versioning tutorial（stardog-examples）](https://github.com/stardog-union/stardog-examples/blob/master/examples/cli/versioning/README.md)
- WebProtégé：[protegeproject/webprotege](https://github.com/protegeproject/webprotege)、[WebProtégé paper（CEUR Vol-2180, paper-26）](https://ceur-ws.org/Vol-2180/paper-26.pdf)
