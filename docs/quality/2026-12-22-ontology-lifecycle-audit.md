# 正式本体工作室全生命周期只读审计报告

- 日期：2026-12-22（状态快照取 08:31，Asia/Shanghai；工作树有多 Agent 并行修改，行号与"当前通过/失败"以快照时刻为准）
- 审计者：`lifecycle-audit`（独立审计子 Agent）
- 范围：`frontend/packages/workbench/src/features/ontology/kernel/`（正式入口 `OntologyCenterPage.tsx`、`OntologyLifecycleStudio.tsx`、`workspace-state.ts`、`ontology-kernel-service.ts`/HTTP 契约相关文件），以及 `docs/quality/recurrence-register.md` 与现有本体测试
- 方式：只读代码审计 + 可执行的前端单测/类型检查；未写固定实例数据、未重启/停止固定实例、未做生产操作。此前按 Lead 指派修复的两个 P0 修复与回归结果一并记录在第 4 节（修复仅涉及 `workspace-state.ts`、`OntologyLifecycleStudio.tsx` 与新建 `ontology-lifecycle-authoring.test.mjs`）。

## 0. 结论摘要

1. **正式入口已切换到真实内核驱动的 `OntologyLifecycleStudio`**：`OntologyCenterPage.tsx:9,43,55-56` 仅在非遗留深链路由（`legacyRoute`）时挂载 `OntologyLifecycleStudio`；`integrations/dsh-workbench/src/client.tsx:41,423` 渲染该页面。旧的 iframe 原型 `OntologyKernelStudio` + `studio/demo-*` 不再被正式入口 import（仅自引用与原型自身测试引用）。此前"打开正式本体中心即由 iframe 原型向用户内核写入演示本体 / 校验发布只改浏览器本地状态"的发现属于**历史原型审计发现**，现退出正式路径，见第 3 节。
2. **两个 P0 已在工作树修复并验证（修复前失败 → 修复后通过）**：
   - `UI-ONTO-DRAFT-REOPEN-READONLY`：目录行点开带草稿的本体不再被钉成历史只读，草稿可编辑并以实际读回的 revision 保存；版本历史查看旧版本仍显式钉住 revision 且只读。
   - `UI-ONTO-CONTAINER-VERSION-IDENTITY`：`ontology-*` 本体容器"创建新版本/复制版本"保留容器身份，多对象容器可保存且不丢对象，单对象容器不把对象类型 id 改写成 modelId；非容器 canonical 模型的收养行为不变。
3. **当前仍成立的主要缺口**：
   - `C-01 (P1)` 版本历史只读第一页 20 条，且 `auto-*` 内部副本也占名额；超过 20 个版本的模型旧版本在版本页不可达、不可见。
   - `C-02 (P1，需验收口径确认)` 全生命周期清单中的"回滚 / 删除本体或版本 / 导入 / 导出"在正式工作室没有 UI/命令入口；`publishObjectRelease` 仅存在于 `ModelWorkspaceSession`（`workspace-state.ts:344`），组件未调用，对象级发布闭环缺失。
   - `C-03 (P2)` 原型死代码（约 524 KB，含 402 KB 单行生成的 `demo-document.ts`）仍留在 `src/`；8 个原型测试继续通过，`recurrence-register.md:99-102` 的 4 条"已修复"登记只保护原型代码，不保护正式路径，防复发资产错配。
   - `C-04 (在途阻塞)` 快照 08:31 `ontology-lifecycle-regressions.test.mjs` 3/3 失败（R1 弹窗取消、R2/R3 属性键碰撞），Lead 已说明由 `lifecycle-e2e` 并行修复；合并前必须转绿并登记。
4. **已验证正常**：正式挂载切换、草稿打开/编辑/保存/历史只读、容器版本创建/复制/保存、单对象非容器收养、版本号单 `v` 展示、工作台 typecheck 通过（`exit 0`）。生产/真浏览器边界见第 6 节。

## 0.1 后续复核更新（2026-12-22 09:02，晚于 08:31 审计快照）

- **C-01 已修复（本地，待生产验证）**：版本历史改为先按 `pagination.totalPages` 拉齐（最多 25 页 / 500 条），再过滤 `auto-*` 内部副本并按 `version@revision` 去重；失败或超过上限显式提示，不把半截结果当成完整历史。`ontology-lifecycle-studio.test.mjs` 已补充两页旧版本可见、第 2 页失败与 27 页截断三条回归；登记 `UI-ONTO-VERSION-HISTORY-PAGING`。
- **C-04 已修复（本地，待生产验证）**：`ontology-lifecycle-regressions.test.mjs` 从 0/3 转为 **6/6 通过**（exit 0）。除 R1 弹窗取消、R2/R3 属性与接口继承 key 碰撞外，本轮又发现并修复 R4 版本弹窗标题双 `v` 与默认下一版本号解析，以及关系/动作中文名删除中间项后再新增的 key 碰撞；分别登记 `UI-ONTO-MODAL-CANCEL`、`UI-ONTO-PROPERTY-KEY-COLLISION`、`UI-ONTO-RELATION-ACTION-KEY-COLLISION`、`UI-ONTO-VERSION-DOUBLE-PREFIX`。
- **C-02 仍未实现**：正式工作室没有回滚/激活历史版本、删除本体或版本、导入/导出定义、对象级发布的 UI/命令闭环。这是能力缺口，不是本轮回归；最终交付须如实列为未实现，不得宣称全生命周期全部覆盖。
- **C-03 仍未处理**：原型死代码与仅覆盖原型的 4 条登记仍在；正式路径由 `UI-ONTO-KERNEL-STUDIO-REAL-PATH` 与新的正式组件回归保护，但尚未归档或增加静态防误引用门禁。
- **真实浏览器 E2E**：08:56 中间构建跑出 22 PASS / 1 FAIL（S21），失败为脚本把 `expectedRevision` 误当过期值（恰好等于 current active revision），非产品缺陷；脚本已改为传 `currentActiveRevision+1` 并断言冲突 `actualRevision` 与生效指针仍为 1.1，等待最终构建重启后整跑。中间运行中 451 次请求出现 11 次 429，均为可恢复的读回退避或保留输入重试；限流与恢复边界见最终验收报告。

## 1. 正式挂载状态复核（旧原型 vs 当前正式组件）

| 项目 | 历史状态（本轮开始审计时） | 当前快照（08:31） | 证据 |
| --- | --- | --- | --- |
| 默认挂载 | `OntologyCenterPage` 默认渲染 `OntologyKernelStudio`（iframe 嵌入生成的 demo 文档） | 仅 `!legacyRoute` 时渲染 `OntologyLifecycleStudio`；否则仍保留隐藏的旧工作台深链兼容 | `OntologyCenterPage.tsx:8-9,43,55-56` |
| 真实内核直连 | 真正调用内核目录/命令的 `OntologyLifecycleStudio.tsx` 已存在但无 import（死代码） | 已成为默认入口；通过 `new ModelWorkspaceSession(service)` 走 `service.models/model/checkModel/command` | `OntologyCenterPage.tsx:9,55`；`OntologyLifecycleStudio.tsx:112,121-122`；`workspace-state.ts:125-162,309-375` |
| 宿主挂载 | 同一页面对象 | 未变，宿主 `client.tsx` 渲染 `OntologyCenterPage` | `integrations/dsh-workbench/src/client.tsx:41,423` |
| 原型文件引用 | 被 CenterPage import | 仅原型内部自引用 + `ontology-kernel-studio.test.mjs`；正式源码无引用 | `grep`：`studio/demo-bridge.ts:5-6`、`studio/studio-document.ts:1`、`OntologyKernelStudio.tsx:3-4`；无其它 import |
| 原型/演示数据在正式路径 | 打开页面即可能被动 provision/publish 演示本体 | 不再 import、不执行；但文件仍在 `src/features/ontology/kernel/` | 同上；文件体积见第 5 节 C-03 |

结论：正式路径的读写权威已收敛到内核命令；旧原型的"本地状态机"不再影响正式页面。遗留风险只剩死代码/登记错配与误引入（C-03），不存在于当前运行路径。

## 2. 正式 `OntologyLifecycleStudio` 当前能力清单（快照 08:31）

已存在并有 UI 入口：
- 领域树/搜索/领域视图/本体卡片总览（`data-ols` 目录元素：`tree-*`、`catalog`、`ontology-card`、`ontology-chip` 等）；
- 新建本体容器（`new-ontology`，`createOntology`，`OntologyLifecycleStudio.tsx:521,530` 等）；
- 对象类型新增/改名/删除与属性增删改（对象页、`data-ols="add-object"` 等）；
- 接口新增/实现/删除与接口属性（继承中文命名属性、键碰撞与删除中间属性后新增的场景见 R1–R3 回归）；
- 关系类型新增/删除/端点与角色/基数编辑，跨本体外部终端的"本体外"显示与说明（`data-ols="graph-external-note"`）；
- 动作类型新增/编辑/删除（`OntologyLifecycleStudio.tsx:714` 等）；
- 草稿保存（`save` → `session.save()` → `saveModel` 命令 + 读回确认，`OntologyLifecycleStudio.tsx:324,609`；`workspace-state.ts:320-336`）；
- 服务端发布校验（`validate` → `session.check()` → `service.checkModel`，`OntologyLifecycleStudio.tsx:325,623`；`workspace-state.ts:309-318`）；
- 整模型发布（`publish` → `publishModel`，`OntologyLifecycleStudio.tsx:326,624`；`workspace-state.ts:339-342`）；
- 创建新版本对话框（`new-version` → `createVersion`，`OntologyLifecycleStudio.tsx:625,806` 附近；`workspace-state.ts:236-247`）；
- 版本历史页：读 `loadModelVersions(activeId)` 第一页并逐条"查看此版本"（`OntologyLifecycleStudio.tsx:277-283,721`；显式带 `item.revision` 钉住只读）；
- 只读/历史/未保存修改守卫：`session.readonly`/`historical` 控制 `writable`、`mutate`、保存/校验/发布按钮（`OntologyLifecycleStudio.tsx:260,286-292,609-625`；`workspace-state.ts` 导航冲突与 pending 核对）；
- 草稿未保存时切换/关闭的 `resolveNavigation('keep'|'discard')`，丢弃修改回到上次提交 revision（`workspace-state.ts:259-279,301-308`）。

未在正式工作室找到 UI/闭环（与本任务"全生命周期"清单的差距，见 C-02）：
- 回滚/恢复上一已发布版本（无 `rollback` / `activateModel` / 回退按钮）；
- 删除整个本体容器、删除某个版本；
- 导出/导入定义 JSON 或文件（原型里的"导出"只是浏览器本地下载，正式组件无此入口；全目录 grep `导出|import|exportOntology|deleteOntology` 无命中）；
- 对象级发布 `publishObjectRelease`：session 有实现（`workspace-state.ts:344-371`），但组件源码无调用（仅 `publish` 整模型与版本表查看）。

## 3. 历史原型审计发现（旧 `OntologyKernelStudio` iframe 阶段，现已退出正式路径）

以下均为审计开始时（CenterPage 仍挂载原型）确认的 P0 级问题；当前已不再影响正式入口，但相关死代码/测试仍在仓库中，记录以说明为何必须保持退出状态并作为 C-03 的背景。

| 编号 | 严重度(当时) | 发现与证据 | 当前状态 |
| --- | --- | --- | --- |
| H1 打开即写入演示本体 | P0 | 旧默认挂载 `OntologyKernelStudio.tsx:39` → `studio/demo-bridge.ts:349 loadStudioSession` → `:232 provisionOntology` 自动向内核 seed 4 个演示本体；`demo-seed.ts` 约 62 KB，`demo-bridge.ts:380 loadStudioSessionOnce` 缓存会话。只读账号打开也会触发 provision 写路径，失败则整页不可用 | 正式入口切换后不再执行（`OntologyCenterPage.tsx:55`）；文件仍在 |
| H2 校验/发布/历史/导出只在浏览器本地 | P0 | 原型 iframe 文档（`studio/demo-document.ts:2` 单行内嵌 HTML）用 localStorage 保存与"校验/发布/历史/导出"；`demo-bridge.ts:162,172-181` 把整份原型状态塞进不透明 `sections.demoOntology`，typed core 与 `sections.source` 为空壳/未覆盖；内核校验不读取该字段。只读守卫也只拦 localStorage，内存里仍可改 | 正式组件改用内核 `saveModel/publishModel/checkModel`，原型仅作设计参考 |
| H3 发布记录残留 `-draft` 后缀 | P1 | 原型 `demo-bridge.ts:58 nextDraftVersion` 给草稿版本加 `-draft`，发布后内核版本名保留后缀，原型前端以 `stripDraft`/`nextDraftVersion` 注释（约 :33,:38）自行隐藏/归一 | 正式版本号展示已由 `UI-ONTO-VERSION-DOUBLE-PREFIX` 回归覆盖（单 `v` 归一，authoring 测试第 8 项通过）；历史后缀只属于原型自造数据，不再由正式路径生成 |
| H4 原型只读绕过与保存重载竞态等 | P1 | 原型阶段登记的 `UI-ONTO-STUDIO-READONLY-BYPASS`、`UI-ONTO-STUDIO-SAVE-RELOAD-RACE`、`UI-ONTO-STUDIO-BOOT-REPLACE`、`UI-ONTO-STUDIO-CSS-IMPORT`（`docs/quality/recurrence-register.md:99-102`）修复对象都是原型 iframe/桥接层 | 同类防护在正式组件由新的会话状态机/只读守卫承担；旧原型回归 8/8 仍通过但不代表正式路径回归，见 C-03 |

## 4. 已在工作树修复并由本轮验证的缺陷

### 4.1 `UI-ONTO-DRAFT-REOPEN-READONLY`（P0，已修复）

- **现象**：目录行点开"已发布 + 草稿"或"仅草稿"的本体后整页只读，保存/校验/发布/编辑全禁用；版本历史查看旧版本应只读但读取需要显式钉 revision。
- **根因**：`OntologyLifecycleStudio.openRow` 把目录行 `draftRevision` 作为 `session.open(key, revision)` 传入；`workspace-state` 将任何带 `revision` 的打开视为 historical 只读。`openVersion` 反过来只传 `{modelId,version}` 未钉 revision，历史视图反而可能读到最新修订、可编辑。
- **修复**：
  - `OntologyLifecycleStudio.tsx:294-303`（`openRow`）：改为 `await session.open(key)`，目录行作为 live 入口打开该版本最新修订；保存自动使用实际读回 revision。
  - `OntologyLifecycleStudio.tsx:328-331`（`openVersion(version, revision)`）：显式 `session.open({modelId:activeId!,version}, revision)`，历史页只读锚定。
  - `OntologyLifecycleStudio.tsx:721`：版本表按钮 `onClick={()=>void openVersion(item.version,item.revision)}`。
- **回归证据**：`frontend/packages/workbench/tests/ontology-lifecycle-authoring.test.mjs` 的 P0-1 三个用例（已发布+草稿目录行保存 `expectedRevision=3`、仅草稿行保存 `expectedRevision=3`、历史视图读取 `{version:'1.0',revision:1}` 且对象标签 `disabled=true`、不发起无 revision 读取）。

### 4.2 `UI-ONTO-CONTAINER-VERSION-IDENTITY`（P0，已修复）

- **现象**：本体容器（modelId 以 `ontology-` 开头，含一个或多个对象类型）点"创建新版本/复制版本"后首次保存必失败或对象 id 被改写：`createVersion`/`copyVersion` 生成的草案被 `newTypeIdentity` 当作"未保存的类型模型"，多对象直接拒绝，单对象把唯一对象 id 改写成 modelId。
- **根因**：`workspace-state.ts` 未保留容器草稿身份（`containerDraft`），且 `newTypeIdentity` 只排除 `editor.saved || editor.containerDraft`，不识别 `ontology-*` 容器 id。
- **修复**：
  - `workspace-state.ts:94-96`：新增 `ONTOLOGY_CONTAINER_PREFIX='ontology-'` 与 `isOntologyContainerModelId`（与内核 `ontology-*` 容器判定一致）。
  - `workspace-state.ts:105`：`newTypeIdentity` 对容器 id 直接返回 `{}`（不收养/不改写）；非容器 canonical 类型仍按 ADR 0024 收养单对象 id。
  - `workspace-state.ts:245`：`createVersion` 对容器目标带 `containerDraft:true`。
  - `workspace-state.ts:258`：`copyVersion` 保留 `e.containerDraft===true || isOntologyContainerModelId(e.key.modelId)` 的容器草稿身份。
- **回归证据**：`ontology-lifecycle-authoring.test.mjs` 的 P0-2 四个用例（多对象容器 `createVersion` 保存且对象 ids `['obj-1','obj-2']` 不变；单对象容器 `ontology-single` 保存后对象 id 仍为 `obj-original`；多对象容器 `copyVersion` 保存两对象；非容器模型 `equipment-type` 仍把对象 id 收养为 modelId）。

### 4.3 修复前/后命令结果（同一回归文件）

| 阶段 | 命令 | 结果 |
| --- | --- | --- |
| 修复前（07:56 快照，7 用例） | `node --test frontend/packages/workbench/tests/ontology-lifecycle-authoring.test.mjs` | `exit 1`；pass 1 / fail 6：`a listed draft must be editable, not pinned-readonly`、`a draft-only listed row must be editable`、`current draft opens editable`（历史用例前置）、`multi-object container version must save`、`container object id must not be rewritten to the model id`（实际 `ontology-single`）、`copied multi-object container version must save` |
| 修复后（08:31 快照，8 用例，含他人追加的 `v` 前缀用例） | 同一命令 | `exit 0`；tests 8 / pass 8 / fail 0 |

## 5. 当前仍成立的问题（按严重度）

### C-01（P1）版本历史只取第一页 20 条，`auto-*` 内部副本还占用名额，旧版本不可见/不可达

- **位置**：`OntologyLifecycleStudio.tsx:277-283`（版本页 effect 只调 `session.loadModelVersions(activeId)` 无 page 参数）、`:721`（表体 `versions.items.filter(item=>!item.version.startsWith('auto-'))`）；`workspace-state.ts:159-162`（`loadModelVersions` 固定 `pageSize:20`，`page=1` 默认）。
- **复现/反例**：某容器已有 21 个或更多版本（例如通过 `createVersion` 建 21 个草稿/发布版本，或内核自动维护的 `auto-*` 内部副本累积超过 20 条）。打开该本体"版本"页：`service.models({modelId,page:1,pageSize:20})` 只返回内核排序的前 20 条；`versions.pagination.totalPages`/`total` 未在组件中使用，页面没有分页或"加载更多"，`auto-*` 行被过滤后可见行更少。第 21 条及以后版本（可能是已发布历史或需要回看的旧草稿）在 UI 中不存在，既不能查看也不能作为版本历史依据。现有 `ontology-lifecycle-studio.test.mjs` 未覆盖分页。
- **根因**：版本读取把"按 model 过滤的服务端分页列表"当全量使用；组件过滤内部版本发生在分页之后。
- **建议修复**：在组件按 `pagination.totalPages` 拉齐（或提供"加载更多/页码"并显示 `总数`），并在加载循环中处理 `auto-*` 占位时不要把隐藏行算作可见条数；或后端提供已排除内部副本的版本列表查询。不要把截断结果显示成完整历史。
- **建议回归**：在 `ontology-lifecycle-authoring.test.mjs` 或 `ontology-lifecycle-studio.test.mjs` 增加组件用例：mock `service.models` 返回 `totalPages:2`、`pagination:{page:1,pageSize:20,total:21,totalPages:2}`，断言第 2 页旧版本可见（或"加载更多"可加载出第 21 条）；再补 session 层测试确认 `loadModelVersions` 走到第 2 页或透传分页参数。命令：`node --test frontend/packages/workbench/tests/ontology-lifecycle-studio.test.mjs frontend/packages/workbench/tests/ontology-lifecycle-authoring.test.mjs`。

### C-02（P1，需验收口径确认）全生命周期清单中的回滚/删除/导入导出未闭环；对象级发布无 UI

- **位置**：`OntologyLifecycleStudio.tsx:609-625`（工作区顶栏动作只有 保存/校验/发布/创建新版本）；`:721`（版本行唯一按钮是"查看此版本/已打开"，历史只读）；`workspace-state.ts:344-371`（`publishObjectRelease` 存在但组件无调用；全 kernel 目录无 `rollback`/`activateModel`/`deleteOntology`/导出/导入实现）。
- **复现/反例**：
  1. 打开一个已发布本体 → 进入"版本"页 → 旧版本只能"查看此版本"且为只读，界面没有回滚/重新激活按钮；顶栏 `publish` 绑定当前编辑版本，只读历史视图无发布入口。用户无法仅靠 UI 把生效版本回退到上一发布版本。
  2. 本体卡片/工作区没有删除本体容器或删除版本的动作；没有导出定义（原型有本地导出但已退出正式路径，正式组件无替代）与导入入口。
  3. `publishObjectRelease`（按对象版本发布并派生整模型快照）未被任何 UI 调用，若产品要求对象级发布，这是一条死会话能力。
- **根因**：正式工作室当前实现聚焦"建模型 → 存草稿 → 校验 → 发布 → 看历史"，尚未补齐生命周期后半段操作；对象级发布只落在 session 层。
- **建议修复/回归**：与产品确认本迭代验收清单是否需要回滚/删除/导入导出；若需要：
  - 回滚必须通过内核受守卫命令（复用基线校验/消费者守卫，不可直改 active 指针），UI 加二次确认与结果读回；回归断言旧版本发布/激活后的 active、版本状态与只读视图。
  - 导出走内核已发布定义读取后下载，导入走 `saveModel` 同契约校验；删除本体/版本需在服务端实现带引用检查的命令并加回归。
  - 若本迭代不做，应在验收报告明确列为"未实现能力"而不是宣称全生命周期完整。

### C-03（P2）原型死代码、原型测试与登记条目继续存在，防复发资产错配

- **位置**：`frontend/packages/workbench/src/features/ontology/kernel/OntologyKernelStudio.tsx`（8,869 B）、`studio/demo-bridge.ts`（24,148 B）、`studio/demo-document.ts`（402,545 B，单行生成 HTML）、`studio/demo-seed.ts`（61,817 B）、`studio/studio-document.ts`（20,977 B）、`ontology-kernel-studio.css`（3,348 B）；`frontend/packages/workbench/tests/ontology-kernel-studio.test.mjs`；`docs/quality/recurrence-register.md:99-102`（4 条 `UI-ONTO-STUDIO-*`）。
- **证据**：正式源码对原型文件零 import（仅原型内部互引与 `ontology-kernel-studio.test.mjs`）；`node --test frontend/packages/workbench/tests/ontology-kernel-studio.test.mjs` 仍 8/8 通过。`docs/development/2026-12-21-ontology-lifecycle-studio.md:27,36-38` 声明正式实现以源码为准、原型数据不进入正式路径，但原型生成物仍在 `src/` 下。
- **风险**：① 登记表 4 条"已修复"实际只验证死代码，给出正式路径已被防护的错觉；② 约 524 KB 生成物留在 `src/`，类型检查会扫描（当前通过）、但无防误 import 门禁；③ 维护者可能误把原型当参考实现继续修（本轮已出现两套工作室并存）。
- **建议修复**：将原型源码/样式/测试归档到 `docs/prototypes/`（或删除，仅保留生成的 `docs/prototypes/ontology-modeling-demo.html` 作为设计记录），从 `src/` 与正式测试目录移出；`recurrence-register.md:99-102` 更新为"随原型退役（不再修复）"，保留 `UI-ONTO-KERNEL-STUDIO-REAL-PATH` 作为正式挂载守卫；增加静态门禁（grep/质量门禁）断言 `OntologyCenterPage`/宿主不得 import `OntologyKernelStudio`/`studio/demo-*`。若暂不移动，至少在文件头标注"非生产，仅设计参考"并在 register 注明其测试不是正式路径回归。

### C-04（在途，快照失败）`ontology-lifecycle-regressions.test.mjs` 3/3 失败，由 `lifecycle-e2e` 并行修复

- **位置**：`frontend/packages/workbench/tests/ontology-lifecycle-regressions.test.mjs:101,153,230`（R1 弹窗取消走 Escape 路径、R2 实现接口继承中文属性时 fallback key 与已有属性碰撞、R3 删除中间属性后新增不同名属性被误报 key 碰撞）。
- **快照结果**：`node --test frontend/packages/workbench/tests/ontology-lifecycle-regressions.test.mjs` → `exit 1`，0/3 通过（08:31）。
- **说明**：Lead 已说明 `lifecycle-e2e` 正在修复"弹窗取消与 key 碰撞"；这三项属于当前未完成项而非我复现的新缺陷。它们对应正式组件的真实交互（`OntologyLifecycleStudio.tsx:776-828` 取消按钮派发 `document` 的 Escape 事件等），合并前必须转绿；截止 08:31 `recurrence-register.md` 尚无对应登记条目，修复后应补登记及修复前失败/修复后通过证据。

## 6. 回归与防复发检查（`docs/quality/recurrence-register.md`）

- 快照中本体相关新登记：`UI-ONTO-ACTIVE-SUMMARY-N+1`、`:95 UI-ONTO-HOME-DUPLICATE-TYPE`、`:96 UI-ONTO-EXTERNAL-RELATION-HIDDEN`、`:97 UI-ONTO-ACTIVE-OVERVIEW-N+1`、`:98 UI-ONTO-MODEL-DIRECTORY-N+1`、`:99-102 UI-ONTO-STUDIO-*`（原型）、`:104 UI-ONTO-KERNEL-STUDIO-REAL-PATH`、`:105 UI-ONTO-DRAFT-REOPEN-READONLY`、`:106 UI-ONTO-CONTAINER-VERSION-IDENTITY`、`:107 UI-ONTO-VERSION-DOUBLE-PREFIX`，以及更早的 `LIFE-*`/`KERNEL-*` 行。
- **已验证有效**：
  - `UI-ONTO-DRAFT-REOPEN-READONLY`、`UI-ONTO-CONTAINER-VERSION-IDENTITY`：命令 `node --test frontend/packages/workbench/tests/ontology-lifecycle-authoring.test.mjs`；本轮实测修复前失败（1/7 通过）、修复后通过（8/8），满足 QA-01"修复前失败/修复后通过"。
  - `UI-ONTO-VERSION-DOUBLE-PREFIX`：同文件第 8 个用例通过，断言 `v1.0` 在目录/树/工作区仅显示单 `v`。
  - `UI-ONTO-KERNEL-STUDIO-REAL-PATH`：`node --test frontend/packages/workbench/tests/ontology-lifecycle-studio.test.mjs` 通过（8/8），含"中心挂载真实 lifecycle studio 而非 demo iframe"断言。
- **缺口**：
  1. `:99-102` 原型 4 条登记的回归命令只跑 `ontology-kernel-studio.test.mjs`（死代码），不保护正式 `OntologyLifecycleStudio`；见 C-03。
  2. C-01（版本分页）、C-02（回滚/删除/导入导出）无对应登记与回归。
  3. `ontology-lifecycle-regressions.test.mjs` 的 R1–R3 尚未见登记（且当前失败，见 C-04）。
  4. 两个 P0 的回归目前只在组件级内存 fake service 上验证；未覆盖真实 HTTP/Neo4j 持久化、刷新后重载与真实权限账号，见第 7 节。

## 7. 验证命令与退出码（2026-12-22 08:31 快照，均只读）

| 命令 | 退出码 | 结果摘要 |
| --- | --- | --- |
| `node --test frontend/packages/workbench/tests/ontology-lifecycle-authoring.test.mjs` | 0 | tests 8 / pass 8 / fail 0（P0-1 ×3、P0-2 ×4、版本号单 `v` ×1） |
| `node --test frontend/packages/workbench/tests/ontology-lifecycle-studio.test.mjs` | 0 | tests 8 / pass 8 / fail 0（含中心挂载断言、overview 防 N+1、外链关系可见、主题样式断言） |
| `node --test frontend/packages/workbench/tests/ontology-studio-theme.test.mjs` | 0 | tests 8 / pass 8 / fail 0 |
| `node --test frontend/packages/workbench/tests/ontology-kernel-studio.test.mjs` | 0 | tests 8 / pass 8 / fail 0（原型死代码测试） |
| `node --test frontend/packages/workbench/tests/ontology-lifecycle-regressions.test.mjs` | 1 | tests 3 / pass 0 / fail 3（R1–R3，在途，见 C-04） |
| `npm run typecheck --prefix frontend/packages/workbench` | 0 | `tsc --noEmit` 无错误 |

## 8. 未验证边界

- 本报告为只读静态审计 + 组件级单测；**未**对固定实例执行真实 HTTP/Neo4j 写探针、未做真实浏览器 E2E、未运行全量工作台单测（含其它包）、未运行 `npm run build` 与 `node scripts/quality-gate.mjs`。`lifecycle-e2e` 等并行任务可能补充或改变这些结果。
- C-01（版本 >20 截断）与 C-02（回滚/删除/导入导出缺失）来自源码与控制流核对，未在浏览器用 21 个真实版本复现；已给出可直接落地的组件回归构造。
- 快照时刻工作树有多个未提交修改（CentPage、workspace-state、测试驱动、register、client.tsx 及新增测试等）且 `ontology-lifecycle-regressions.test.mjs` 仍在并行编辑；行号可能随合并移动，结论应在合并后按第 7 节命令复跑。
- 原型死代码未被正式入口 import 已由 grep 确认；但未对打包产物做逐文件审计（只读环境下未重建 bundle）。
- 主题、真实 E2E 弹窗/键碰撞修复细节由对应并行任务负责，不在本报告结论范围内。

## 9. 09:56 最终收敛补记（Lead）

本节更新第 5、7、8 节的快照状态；前文保留为 08:31/09:02 审计快照，不覆盖原始发现。

- **C-01（版本分页）已修复**：`OntologyLifecycleStudio.tsx:116-148` 的 `loadVersionHistory` 按 `totalPages` 拉齐（`VERSION_PAGE_LIMIT=25`，每页 20 条，上限 25 页 / 500 条），页面显示已读页数/总数，`auto-*` 隐藏不挤占真实版本，超出上限显示“不完整”告警。回归在 `frontend/packages/workbench/tests/ontology-lifecycle-studio.test.mjs` 的 3 项 C-01 用例（跨页隐藏副本仍可见、后页失败不冒充完整、页数上限告警）与真实 E2E S20（3 个真实版本）中验证。
- **C-04（在途回归）已关闭**：`ontology-lifecycle-regressions.test.mjs` 最终 7/7 通过（R1–R7），含弹窗取消、接口继承属性、删除中间项后新增、版本号双前缀、待恢复按钮。`node scripts/quality-gate.mjs` 最终 29/29 通过、0 警告；新条目已登记到 `docs/quality/recurrence-register.md`。
- **C-02 仍成立（未实现能力）**：UI 没有回滚/删除版本/删除本体/导入导出/属性值编辑/对象级发布入口；仅 API `activateModel` 在 E2E 中验证。最终交付必须如实标注，不能称“全生命周期完整”。
- **C-03 仍成立（P2）**：原型已退出正式挂载路径，但原型源码/测试仍留在 `src/`，尚未归档或加静态防误 import 门禁。
- **真实浏览器最终轮**：23/23 PASS，exit 0，cleanup.ok=true，pageErrors=0，consoleErrors=0；前后工作区节点 38255 → 38255，移除 87 个测试节点与 9 个测试 operation 标记，UI/API 清理后均返回 0。证据：`verification/ontology-lifecycle-e2e-20261222/final-report.md` 与 `run-final/report.json`。
- **最终门禁**：backend `test:ontology-kernel-platform` 186/186 exit 0；workbench 全量 914/914 exit 0；frontend build exit 0；host build exit 0；backend/workbench/host typecheck 均 exit 0。host 全量 `npm test --prefix integrations/dsh-workbench` exit 1：690 项中 688 通过、1 既有 `semantic-api-host.test.mjs:140` ECONNRESET 失败、1 跳过，未修改断言掩盖。
- **限流边界**：最终 E2E 观测 464 次内核请求，其中 429×20（两次突发读取历史版本，各 10 次），按 Retry-After 恢复；`maxRequestsInAny60sWindow=157` 为浏览器观测窗口口径，后端会话限流未放宽。全站限流与静态资源 429 MIME 风险仍在平台侧，最终轮未触发。
