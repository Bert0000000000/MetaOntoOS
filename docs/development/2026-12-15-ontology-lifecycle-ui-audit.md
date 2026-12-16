# 本体全生命周期管理与 UI 深度审视（本地固定实例，2026-12-15）

## 0. 结论摘要

- 这次不是再拿线上 9 个类型或单测代替真实使用。我们在本地固定实例 `http://127.0.0.1:3103` 上用真实 Chrome 打开实际页面，并用独立审视 Agent 交叉检查代码、组件和窄屏。
- **上一轮“核心生命周期可用、条件放行”的结论说得过满。** 创建→编辑→校验→发布的 happy path 是通的，但“版本历史、数据摘要、草稿恢复/丢弃、退役、回滚、并发发布、跨类型关系”等生命周期闭环仍有多处缺失或风险，**全生命周期还不具备生产放行条件**。
- 初轮先修了 6 处已实证问题（3 处生命周期/数据可见性、3 处 UI 样式与遮挡）；随后在目标续做轮又追加 3 项 P0 防线（F-07~F-09，见 §1.1），并完成三项 P1 可靠性/一致性修复（F-10 见 §1.2；F-11 发布基线见 §1.3；F-12 识别提升重试/标记持久化见 §1.4），修复了窄屏工作台页签/导航的可用性（F-13，见 §1.5），统一了关系端点/影响摘要/草稿入口的业务语言（F-14，见 §1.6），让已保存内核草稿在类型列表可见可直达（F-15，见 §1.7），封堵对象/关系跨类型 ID 静默改写（F-16，见 §1.8），为类型发布加数据兼容前置守卫（F-17，见 §1.9），补齐直发发布端点的基线检查（F-18，见 §1.10），修复本体图谱节点名截断/计数口径（F-19，见 §1.11），并对 U-05 做单对象桌面侧栏收敛（F-20，见 §1.12），补齐直发端点对 `auto-*` 的拒绝（F-21，见 §1.13），放行角色允许的跨类型/跨版本关系实例写入（F-22，见 §1.14），并补齐类型归属冲突的业务提示（F-23，见 §1.15），均只在本地固定实例验证，**没有发布到线上**。随后完成工作台跨类型关系端点与角色合同无损往返（L-02 工作台切片，提交 `41d09749`，见 §1.17），并在真实页面首次保存新版本时发现、修复了一个前端读回误判——它把服务端写入的 `publishBase` 当成内容被替换（F-24，提交 `4606fcb6`，见 §1.18）。类型发布前的消费者影响守卫也已接入，并在本地真实应用上验证了破坏性发布被阻断、纯展示变更可通过（L-06 切片，提交 `1606f1ac`、RLS 作用域修复 `d14ee7cc`，见 §1.19）。最后完成对象/关系类型键命名空间与历史迁移的后端切片（L-01 见 §1.20）：实例改按 `(workspace, ownerTypeId, id[, revision])` 存储与读取，补齐来源导入、平台查询、数据服务与类型化详情 API 适配，并在本地固定实例真实迁移 10,012 个 Neo4j 节点后经真实语义 API 按类型读回。随后工作台对象详情/历史、关系详情/参与者与路径预检均携带从已发布目录解析出的类型/所有者作用域（§1.21），本地真实浏览器证明两个类型复用同一对象 ID 可分别读取正确修订，关系及参与者也能按类型读回。最后把待应用的映射运行也纳入发布前消费者守卫，并在本地真实 CSV 映射上验证：存在 ready 运行时发布被拒，应用完成后才放行（§1.22）。**L-01 的本地产品闭环完成**；L-06 已覆盖活跃发布应用与待应用映射运行，生产不兼容切换、回滚演练与其他固定版本消费者仍按边界保留，**没有发布到线上**。
- 仍然需要修改的功能按优先级分三组：**P0 数据完整性与发布权威（6 项）**、**P1 生命周期闭环（8 项）**、**UI 剩余问题（5 项）**。详见 §3–§5。

### 本地实测规模与环境

- 本地内核目录：**331 个 active 已发布类型 + 1 个用户草稿类型 = 332 个可见类型**；639 个模型版本、5 个草稿（4 个内部 `auto-reg-*` + 1 个用户草稿）。
- 例如 `ot-mfg-0001`（制造·设备台账 0001）位于类型列表**第 20 页**，有 `1.0` 与 `1.1` 两个已发布版本（当前生效 1.1），并有 100 条对象实例；`ot-agr-0010`（农业·农场 0010）有 8 个属性、1 个关系定义，但对象实例 0 条。
- 桌面视口实测 1584×949（另有 1500×950 的独立审查证据），窄屏 390×844；Docker Desktop 在会话重启后重新启动，`npm run dev:restart` 两次成功恢复/重建本地实例。

---

## 1. 已修复并实拍验证（提交 `3ef8f90d`、`12c557d9`）

| 编号 | 原问题（修复前） | 修复 | 修复后本地实证 |
| --- | --- | --- | --- |
| F-01 | **版本历史只过滤全局目录第 1 页**：从落地页第 20 页打开 `ot-mfg-0001`，版本记录显示「共 0 个版本 · 本页 0 个」，明明有 1.0/1.1 两个已发布版本；分页永远锁 1/1。根因是 `ReleasesPage` 对 `session.snapshot.directory` 只做客户端 `ownModelDirectory` 过滤。 | `GET /api/ontology/kernel/models` 支持可选精确 `modelId` 过滤；内核 store/服务、宿主白名单、HTTP 客户端、`ModelWorkspaceSession.loadModelVersions` 贯通；版本页按当前类型独立读取并分页，返回其他类型时拒绝显示。 | 真实浏览器打开 `ot-mfg-0001` 版本页：**共 2 个版本 · 本页 2 个**；`版本 1.0 已发布`、`版本 1.1 已发布 · 当前版本`，翻页/刷新走类型限定查询。截图 [after/02](<../../verification/ontology-lifecycle-ui-audit-20261215/screens/02-mfg-version-directory-after.png>)，修复前 [before/03](<../../verification/ontology-lifecycle-ui-audit-20261215/before/03-mfg-versions-empty.png>)。 |
| F-02 | **已发布类型的“数据摘要”误报无生效版本**：`ot-mfg-0001@1.1` 是 active/published，数据页却说「当前工作区还没有生效本体版本，无法读取对象发布数据。」根因是默认走旧对象发布数据面 `ReleaseObjectDataPreview`，它依赖 ADR 0024 已取消的工作区级 `activeModel()`。 | 宿主向预览组件传入当前会话的 semantic service；`OntologyObjectDataPreview` 在提供 semantic 时优先用**类型作用域** `objects({modelId,version,typeId})` 摘要，仅在无 semantic 时保留旧 release plane 兼容入口。 | 真实浏览器打开 `ot-mfg-0001` 数据摘要：**本体版本 v1.1（已发布）、实例总数 100 条、数据修订 1687**，并显示首条样本来源。截图 [after/03](<../../verification/ontology-lifecycle-ui-audit-20261215/screens/03-mfg-data-summary-after-ready.png>)，修复前 [before/04](<../../verification/ontology-lifecycle-ui-audit-20261215/before/04-mfg-data-summary-false-error.png>)，文本 [verified-after.json](<../../verification/ontology-lifecycle-ui-audit-20261215/verified-after.json>)。 |
| F-03 | **读取“历史修订”输入当前已打开修订号，会错误切到只读历史**，并且不提供直接返回当前修订的入口。 | `readHistory` 比较输入与当前 `saved.revision`，相同则只提示“该编号是当前打开的修订，不是历史版本；无需切换为只读”，不调用 `open(revision)`；已在本地状态为历史时只提示无需重复读取。 | 新增组件回归“reading the already-open revision number never turns the editor into read-only history”通过；`frontend` 全量 839/839。 |
| F-04 | **类型列表分页是浏览器原生灰按钮**：新 `.model-type-pager` 没有 CSS，默认系统外观，与整套深色主题割裂。 | 为 `.model-type-pager` 增加完整按钮、hover、focus-visible、disabled 和等宽数字样式。 | 真实浏览器计算样式：`appearance:none`、深色背景 `rgb(23,22,20)`、描边 `rgb(113,102,80)`、圆角 8px、高 32px、`cursor:pointer`。截图 [after/01](<../../verification/ontology-lifecycle-ui-audit-20261215/screens/01-landing-pager-after.png>)，修复前 [before/01](<../../verification/ontology-lifecycle-ui-audit-20261215/before/01-landing-pager-native.png>)。 |
| F-05 | **版本目录列表按钮也是原生灰块**：`.model-directory li button` 在内核工作台只有布局没有外观，版本卡片与分页控件显示成默认控件。 | 在内核工作台作用域内补 `.model-directory` 的卡片按钮、当前版本描边、hover/focus/disabled、分页按钮与内部副本 `summary` 样式。 | 真实浏览器：版本按钮为深色卡片、圆角 10px、描边与正文一致；版本页截图 [after/02](<../../verification/ontology-lifecycle-ui-audit-20261215/screens/02-mfg-version-directory-after.png>)。 |
| F-06 | **底部浮动对话输入区遮挡业务内容**：独立 UI 审查在 1500×950 实测 9–14 个可读/可点元素被固定对话卡压住（概览的语义/动作说明、属性表头、编辑/删除按钮）；用户从首屏看不到被压住的表格行。 | 让 `.ontology-center-page` 使用宿主已经发布的 `--metaontoos-composer-clearance` 预留底部空间（border-box），不改动宿主 DOM、不移动对话卡；仅作用于本体中心。 | 实测桌面 1584×949：`.moo-kernel-workbench` 底边 771px，对话卡顶边 795px；窄屏 390×844：工作台底边 690px，对话卡顶边 702px；裁剪后可见交互元素与对话卡交集 **0**。证据 [composer-clearance-verified.json](<../../verification/ontology-lifecycle-ui-audit-20261215/composer-clearance-verified.json>)，截图 [after/04](<../../verification/ontology-lifecycle-ui-audit-20261215/screens/04-landing-with-composer-clearance.png>)、[after/05](<../../verification/ontology-lifecycle-ui-audit-20261215/screens/05-properties-with-composer-clearance.png>)、[after/06](<../../verification/ontology-lifecycle-ui-audit-20261215/screens/06-mobile-properties-with-composer-clearance.png>)，修复前 [before/02](<../../verification/ontology-lifecycle-ui-audit-20261215/before/02-published-properties-occluded.png>)。 |

> 范围说明：F-06 只修正本体中心页面。其他中心/官方原生面板是否也被 compact composer 遮挡，未在本轮统一改动；宿主对原生面板已有自己的 spacer 机制，需要另行验证。

### 1.1 续做：P0 防线第一组（提交 `a29ff3e9`，本地验证）

第一轮报告形成后，继续对 L-04/L-05 的公开入口做了分层加固，仍未发布生产：

- **F-07 类型模型唯一对象删除锁定**：`ObjectDirectoryPage` 的「删除对象」在 `typeLocked` 时禁用，并给出 title「一个本体只包含一个对象类型，不能删除唯一对象；如需下架类型，请通过类型退役流程。」；`OntologyWorkbenchEditor` 的 `requestDeleteObject` 与 `commitDelete` 都拒绝 `typeModel` 删除，不再先改脏本地草稿再保存失败。前端组件回归验证按钮 disabled、拒绝回调不改变 dirty/对象列表、不弹确认框、保留解释。本地真实浏览器打开已保存规范类型草稿 `ot-acpt-202612101752`：唯一「删除对象」按钮 **disabled=true**、title 文案正确，见 [screens/07](<../../verification/ontology-lifecycle-ui-audit-20261215/screens/07-saved-draft-delete-locked.png>)、[p0-delete-lock-local-ui.json](<../../verification/ontology-lifecycle-ui-audit-20261215/p0-delete-lock-local-ui.json>)。
- **F-08 公开命令封堵 `auto-*` 保留版本标识**：新增 `backend/src/ontology-kernel/public-model-guard.ts`，在 `PlatformKernelService.command` 下发内核前拒绝公开账号对 `saveModel / publishModel / activateModel` 使用 `auto-*` 版本，返回 `{state:'rejected',code:'RESERVED_INTERNAL_VERSION'}`；内部 `InternalModelWriter` 仍直连 `OntologyKernelService`，识别采纳/数据登记的 `auto-kf-*`/`auto-reg-*` 写入路径不被破坏（内核平台 138/138 含内部 writer 测试继续通过）。前端 `createVersion / copyVersion / setKey` 提前拒绝同样的保留前缀，`model-messages` 补 `RESERVED_INTERNAL_VERSION` 与 `TYPE_MODEL_IDENTITY_LOCKED` 的中文文案。**注意**：这是公开入口边界，不是内部提升状态机；L-11 的幂等提升仍待做。
- **F-09 既有规范类型不能在公开保存中被换成非自身对象形状**：`public-model-guard.ts` 在公开 `saveModel` 发现该 `(modelId,version)` 既有定义是规范类型模型（唯一对象 `id===modelId`）而新定义不是时，返回 `TYPE_MODEL_IDENTITY_LOCKED`，阻断“删除唯一对象后换成 `object-*` 再保存”的链路。旧多对象 legacy library 与旧单对象工作区（如 `publishObjectRelease` 数据守卫夹具）仍保持兼容，内核平台 138/138 无回归。**边界**：该守卫不替代全局 validation/service 层彻底根治；直接受信的内部内核写入、历史异常草稿迁移、内部副本只读 UI 仍需后续处理。普通前端路径与公开命令路径已阻断。
- **本地真实 API 探针**（[p0-guards-local-api.json](<../../verification/ontology-lifecycle-ui-audit-20261215/p0-guards-local-api.json>)；基于 `4c5a8de1` + 已提交为 `a29ff3e9` 的工作树重建本地实例）：真实本地账号 POST 公开 commands：`saveModel(auto-kf-probe)`、`publishModel(auto-kf-probe)`、`activateModel(auto-probe)` 均返回 `state:'rejected', code:'RESERVED_INTERNAL_VERSION'`；对已发布 `ot-agr-0010@1.1` 发送非自身对象形状 `saveModel`（expectedRevision=0）返回 `rejected + TYPE_MODEL_IDENTITY_LOCKED`；探针后 `ot-agr-0010@1.1` 的 revision=2、digest `20383d…`、status=published 完全不变，探针 auto 版本 GET 404。**四个探针均无写库副作用**，不构成破坏性测试。
- **追加回归**：前端全量 **841/841**（新增 delete-lock、reserved-prefix 两条组件/会话回归）；后端新增 `ontology-lifecycle-public-guard.test.ts` **4/4**（3 条纯策略边界 + 1 条 PlatformKernelService 内存内核集成：规范保存/发布成功、外部对象保存被拒且 revision 不增加、auto 的 save/publish/activate 被拒且无记录/active 不动）；`npm run test:ontology-kernel-platform` **138/138**；backend/workbench/host typecheck 通过；frontend 构建通过。

### 1.2 续做：P1 命令已知拒绝解除 pending 死锁（提交 `91f1ffbc`，本地验证）

- **F-10 明确 4xx 不再被吞成 unknown**：`http-ontology-kernel-service.command` 之前对所有 `request()` 异常一律返回 `unknown`，连宿主/后端结构化 JSON 的 401/403/422 等也变成“提交结果尚未确认”，导致 `ModelWorkspaceSession` 的 pending 永远无法核对解除。现在带数字 `status` + 合法 `code` 的确定客户端拒绝（状态码 400/401/403/404/405/409/411/413/414/415/422/429）返回 `{state:'rejected',operationId,code}`；无 code 的结构化 4xx 使用 `MODEL_API_UNAVAILABLE`。 
- **仍保持未知的情况**：网络异常、非 JSON/损坏的 2xx、非结构化 HTML 网关拒绝、`408/425`、5xx（500/502/503/504）继续返回 `unknown`，避免把“可能已提交但回执丢失”的情况误报为失败。
- **会话行为**：确定 rejected 走既有 `acceptResult` 分支清除 `pending`、显示具体错误并保留未保存输入，`保存草稿` 恢复可继续操作，不再出现永久“提交结果尚未确认”。新增组件回归验证 HTTP 403 → 解除 pending、未保存对象名保留、按钮恢复 enabled、提示“服务已明确拒绝此操作，输入已保留”。 
- **真实本地探针**（[p1-definite-rejection-local-probe.json](<../../verification/ontology-lifecycle-ui-audit-20261215/p1-definite-rejection-local-probe.json>)，通过真实前端 HTTP 客户端模块访问本地固定实例）：未带会话调用公开 `/commands` 真实收到 **HTTP 401**，客户端结果 **`rejected / UNAUTHORIZED`**；把 fetch 模拟为 `ECONNREFUSED` 时客户端保持 **`unknown / reconciliationRequired:true`**。两次探针均未写入数据。 
- **测试**：前端全量 **843/843**；新增/更新 HTTP 客户端测试覆盖 12 个确定 4xx 状态码、6 个不确定状态码、非 JSON 403 保持 unknown、无 code 403 映射 `MODEL_API_UNAVAILABLE`；`frontend/packages/workbench` typecheck 与前端构建通过。

### 1.3 续做：发布基线持久化与旧草稿防回退（提交 `33ef65ed`，本地真机验证）

- **F-11 旧草稿/并发草稿不能再覆盖更新的生效版本**：原先 `publishModel` 只 CAS 目标草稿自身修订，不检查当前 active 是谁；两个标签页分别从 1.0 创建 1.1、1.2，后发布的旧 1.1 会把 active 从 1.2 回退。现在：
  - 公开 `saveModel` 对规范类型草稿**首次保存**时，自动在内部 `sections.publishBase` 记录当时生效版本的 `{version, revision, digest}`；同一草稿后续编辑服务端保留原记录，覆盖客户端可能带入的旧/伪造基线。新类型首次发布（尚无 active）不记录也不限制。
  - 公开 `publishModel` 对已有 active 的规范类型草稿校验基线；不匹配返回 `rejected / PUBLISH_BASE_CONFLICT`，对功能上线前保存的、无基线的规范类型草稿返回 `rejected / PUBLISH_BASE_REQUIRED`（提示从当前生效版本重新创建下一版本）。
  - `OntologyKernelService.publishModel` 事务内再次以草稿记录的 `publishBase` 对比当前 active 指针（版本/修订/摘要），因此即使绕过 Platform 预检或并发两笔发布，旧基线也不会移动 active。旧工作区/多对象 legacy 发布路径保持兼容；新范围只针对规范类型草稿。
  - 前端 `model-messages` 增加两个错误码的可行动中文说明；发布请求格式不变，基线由服务端自动注入并随草稿持久化，不依赖浏览器内存。
- **测试**：新增 `backend/tests/ontology-publish-baseline.test.ts` **2/2**（辅助函数读取/覆盖/不突变；内存内核全链路：首次发布无基线→1.1/1.2 草稿都记录 1.0 基线→编辑保留原基线→1.2 先发布后旧 1.1 被公开路径拒绝且草稿不变→直接调内核原子守卫也拒绝→无基线旧草稿返回 PUBLISH_BASE_REQUIRED）。`npm run test:ontology-kernel-platform` **138/138** 无回归，`ontology-lifecycle-public-guard.test.ts` 4/4。
- **本地固定实例真实 API 全链路探针**（[p1-publish-baseline-local-api.json](<../../verification/ontology-lifecycle-ui-audit-20261215/p1-publish-baseline-local-api.json>)，提交 `33ef65ed`）：在本地新建一次性探针类型 `ot-p3-baseline-probe-20261215`，1.0 首次发布无基线；随后保存 1.1/1.2 草稿，读取两者 `definition.sections.publishBase` 均为 `{version:'1.0', revision:2, digest:'5982b43d…f10b1f7'}`；先发布 1.2（active=1.2、revision=2、digest `e704aeda…c305`），再发布旧草稿 1.1 → **HTTP 200 / rejected / PUBLISH_BASE_CONFLICT**；随后 active 仍为 1.2 且 digest 不变，1.1 仍是 draft/revision1；类型目录返回 1.0、1.1、1.2 三个版本。探针断言 **9/9 通过**。
- **本地测试残留**：该探针类型是本地真机写入，保留 active 1.2 与未发布草稿 1.1（内核无删除命令）；仅存在于本地固定实例，**不在生产**。

### 1.4 续做：识别采纳提升的幂等重试与未确认标记持久化（提交 `b4eed462`，前端全量验证）

- **F-12 发布响应丢失后的重试不再重复产生版本**：原先 `RecognitionToolPanel.publishAdoptionNow` 每次重试都新建 `operationId`，在已提交但响应未知时重新读取目标版本，因已发布版本不等于“draft 同内容”而继续找下一个版本号：已有类型会把 2.1 成功发布后再发布重复的 2.2，新类型则报“已存在用户版本 1.0”。现在：
  - 重试读取目标版本时，对“draft 且内容相同 → 继续发布该草稿”“published 且内容相同 → 认定发布已成功，仅补做旧内部草稿 promoted 标记”分别处理；不再分配下一个版本号。
  - 内容比较用 `promotion-state.ts` 的 `promotedDefinitionMatches`，忽略服务端保存时注入的 `sections.publishBase` 以及目标版本号，其余对象类型/关系/动作/绑定/规则/来源快照/内部标记必须完全一致。该比较也修复了 F-11 基线注入后“已保存目标草稿被误判为不同内容而跳过版本号”的隐患。
  - 新类型首个版本固定 `baseVersion`（1.0），已存在同内容 published 1.0 时只补标记，绝不回退/跳到 1.1；内容真正不同的已存在 1.0 仍明确拒绝并提示核对。
- **未确认的 promoted 标记跨面板卸载/切换任务保留**：标记命令失败/未知时，把 `{command（冻结的 saveModel）, draftVersion, targetVersion, warning}` 按账号键持久化到浏览器 tab 的 `sessionStorage`；重新打开识别面板或切换任务后恢复告警、“重试标记旧内部草稿”按钮与原始 expectedRevision，继续禁用新的采纳/登记，避免旧 auto-* 草稿被当作 live head 复用。取得成功（或 fresh read 已看到同目标版本 promoted 标记）后清除持久化并恢复采纳入口。持久化不可用或被 deny 时仍保留内存告警，不放宽阻塞。
- **与 P0-05 的边界修复**：F-08 封堵公开账号编辑/发布/激活 `auto-*` 后，合法的“发布成功后仅写 promoted 标记”也需保留。`public-model-guard.ts` 现在只允许公开 `saveModel` 在既有 auto-* draft 上做**内容完全不变、仅把 sections.internalDraft 标为 promoted(promotedVersion,promotedAt)** 的消费标记；修改任何定义内容、创建新 auto 草稿、发布或激活 auto-* 仍一律 `RESERVED_INTERNAL_VERSION`。受信 `InternalModelWriter` 写入内部草稿的路径不变。
- **回归**：前端识别相关 `recognition-new-type-adoption.test.mjs` **16/16**；前端全量 **847/847**（新增4条：发布基线元数据比较、已有类型响应丢失幂等重试、新类型响应丢失幂等完成标记、未确认标记按账号跨卸载恢复且成功后清除）；backend/public guard 加测试覆盖 promoted 内容不变标记可写、promoted+内容改动拒绝、创建 auto draft/发布/激活仍拒绝；后端内核平台 138/138、public guard 6/6（含 baseline）通过；backend/workbench/host typecheck 通过；本地固定实例已重新构建启动。
- **本地真实 UI 烟雾**（[p1-recognition-retry-local-ui-smoke.json](<../../verification/ontology-lifecycle-ui-audit-20261215/p1-recognition-retry-local-ui-smoke.json>)，提交 `b4eed462`）：本地浏览器打开识别候选审核面板成功，识别任务/候选文本正常，未出现发布块——表明新构建的识别面板在无待发布草稿时正常展示且未误触发发布。
- **仍待补的边界**：幂等重试依赖读取目标版本/草稿完整内容来判定“已成功”；若目录被截断或同名版本被手工改成完全不同内容，会明确失败而不是猜测覆盖；未确认标记持久化仅在当前浏览器 tab 的 `sessionStorage` 内，关闭 tab/换浏览器后仍需在服务端目录审计（建议后续做服务端 `promoteDraft` 持久状态机，把发布+消耗合并为单事务命令）。

### 1.5 续做：窄屏工作台导航与 9 个对象页签重排（提交 `370a4f0a`，本地真实浏览器 390×844）

- **F-13 修复 U-01 中已验证的窄屏溢出/重叠**：`model-workspace.css` 在 ≤700px 视口下——(.1) 顶部面包屑占满一行、操作按钮换到下一行，避免「本体中心 / 本体目录 / 农业·农场 0010」与返回/刷新按钮互相挤压；(2) 业务导航按钮允许换行，6 项全部落在 390px 内而不是进入无提示横向滚动；(3) 9 个对象页签 `.moo-object-tabs` 由横向滚动改为换行布局，实测两行全部可见、最后一个「版本」可直接点击切换；(4) 单对象类型模型（`ObjectDirectoryPage` 根节点 `data-single-object="true"`）在窄屏隐藏冗余的对象树侧栏，让当前对象定义更早出现。桌面布局与原有 ≥701px 规则不变；多对象 legacy 目录仍保留对象树。
- **本地 390×844 真实浏览器实测**（[p1-mobile-responsive-local-ui.json](<../../verification/ontology-lifecycle-ui-audit-20261215/p1-mobile-responsive-local-ui.json>)）：
  - 顶部面包屑 y=58–76、操作按钮 y=84–114，**不再重叠**；业务导航 6 项均在 x=10–369 内，分两行（第二行仅本体版本）；单对象侧栏 `display:none`。
  - 9 个页签全部在 x=29–339 内（修复前最后 3 个延伸到 x=514 的视口外），分 2 行：第一行 6 个、第二行 3 个（y=935/974 相对初始视口；滚动 scrollTop=716 后全部位于可见的 `.moo-object-content` y=205–690 范围内）。点击「版本」后 `aria-selected=true`，面板正常进入版本页。
  - 首屏仍需向下滚动才能看到页签（tabs 相对内容区顶部偏移 730px；相比修复前页签绝对 y≈1217 与隐藏滚动已有明显改善），说明**短屏首屏信息密度仍有继续压缩空间**（可后续考虑移动端折叠工作台副标题/发布操作或摘要卡），但不再有不可发现的对象页签或顶部/导航重叠。
- **回归**：新增组件断言单对象目录带 `data-single-object="true"`（`model-workspace-components.test.mjs`）；本地重建后真实浏览器实拍 [screens/09](<../../verification/ontology-lifecycle-ui-audit-20261215/screens/09-mobile-workbench-after-responsive-fix.png>)、[screens/10](<../../verification/ontology-lifecycle-ui-audit-20261215/screens/10-mobile-tabs-all-visible-after-fix.png>)、[screens/11](<../../verification/ontology-lifecycle-ui-audit-20261215/screens/11-mobile-version-tab-selected-after-fix.png>)。
- **对照**：修复前 390px 的隐藏页签/首屏拥挤证据保存在 `agent-evidence/mobile-10-published-editor-initial.json`、`before/05-mobile-workbench-occluded.png`。

### 1.6 续做：关系端点业务名、影响摘要业务语言与草稿入口澄清（提交 `4f7691ec`，本地真实浏览器桌面验证）

- **U-02（关系端点部分已修）外部关系端点显示业务名称**：原先本体图谱右栏和关系页签把外部目标显示成 `ot-anchor-agr`；现在 `OntologyModelWorkspace` 将已加载的全量类型目录 `objectTypeName` 映射传给编辑工作台，`DefinitionsPage`（本体图谱）与 `ObjectDirectoryPage`（关系卡片）统一解析 `from/to`：当前对象优先，其次已发布类型业务名，未知 ID 才回退原技术标识。本地真实浏览器打开 `ot-agr-0010`（农业·农场 0010）：「农业·领域归属」关系在关系页签与本体图谱中都显示 **农业·农场 0010 → 农业·领域锚点 · 1:1**，页面正文不再出现 `ot-anchor-agr`。
  - **仍保留**：图谱 SVG 节点标签仍会按节点宽度截断为「农业·农场 00…」；`<title>` 与 aria-label 保留完整名称，但画布内视觉截断属于后续图谱标签换行/宽度算法优化，不等同于端点技术 ID 修复。
- **U-03（影响摘要业务语言）原始错误码与长技术内容不再占据主阅读层**：`ModelImpactSummary` 将 breaking 项、新增定义与消费者类型映射成业务语言（属性被移除/新增属性/应用动作/映射运行/数据服务等），原始 `kind`/`item.reason`/`warning` 全文移入可展开「技术详情」；已知提示 `NO_MAPPING_RUNS`、`MAPPING_RUNS_TRUNCATED`、`APPLICATION_SCAN_UNAVAILABLE`、`BASELINE_UNAVAILABLE`、`KERNEL_UNAVAILABLE` 等显示为中文业务说明。原始码仍完整保留并可通过技术详情展开/复制，满足可审计性。
  - 本地真实浏览器 `ot-agr-0010` 版本页实测：可见提示区仅显示业务中文说明（`warningVisibleHasRawCodes=false`），DOM 技术详情折叠仍含 `NO_MAPPING_RUNS` / `APPLICATION_SCAN_UNAVAILABLE` 原文（`rawTextKeepsCodes=true`），页面存在可展开详情的 `details`（含折叠的 breaking/新增/消费者技术原文）。截图 [screens/13](<../../verification/ontology-lifecycle-ui-audit-20261215/screens/13-impact-human-summary-after.png>)。
- **U-04 草稿入口措辞澄清**：对象目录工具栏按钮由「查看草稿箱 0」改为 **「查看草稿箱·未保存创建 0」**，并补 title：「只包含当前浏览器尚未保存的本体创建草稿；已保存到内核的版本草稿请到「本体版本」页查看。」仍以「查看草稿箱」开头，兼容现有持久化浏览器脚本定位；打开后的入口仍是创建草稿箱。已保存内核版本草稿仍需 L-07 的可见/丢弃闭环（尚未实现）。
- **回归**：新增关系端点业务名/未知回退组件回归，以及影响摘要可读标签/技术详情回归；前端全量 **850/850** 通过，工作台 typecheck、质量门禁 29/29 通过。本地真实浏览器证据：[p1-ui-readability-local.json](<../../verification/ontology-lifecycle-ui-audit-20261215/p1-ui-readability-local.json>)、[screens/12](<../../verification/ontology-lifecycle-ui-audit-20261215/screens/12-relations-business-names-after.png>)、[screens/12b](<../../verification/ontology-lifecycle-ui-audit-20261215/screens/12b-graph-relations-business-names-after.png>)、[screens/13](<../../verification/ontology-lifecycle-ui-audit-20261215/screens/13-impact-human-summary-after.png>)。桌面布局/窄屏修复保留不变；本地固定实例已重启到该构建，未发布生产。

### 1.7 续做：已保存内核草稿在类型列表可见并可直达（提交 `c605ff70`，本地真实浏览器验证）

- **L-07 前半段修复（草稿发现/恢复）**：此前 `typeDirectoryRows` 对每个 `modelId` 只保留 rank 最高的版本（active published），同类型已保存的 user draft 被完全隐藏，用户只能从「已知版本」入口重进，实际上无法从本体列表发现草稿。
  - 现在每个类型行保留 `draftVersion` / `draftRevision`（同类型最新 revision 的用户草稿），active 卡片下方显示「已保存草稿 1.1 · 修订 1」和 **打开草稿 1.1** 按钮；主卡片仍打开当前生效版本。
  - 列表摘要把重叠草稿计入「含草稿」：本地实测 `共 333 个（生效 332 个 · 含草稿 2 个）`，不再像旧版只统计 draft-only 行而漏掉 active+draft 类型。
  - 本地真实浏览器第 22 页定位 `ot-p3-baseline-probe-20261215`（active 1.2 + draft 1.1）：卡片显示当前生效 1.2 与「已保存草稿 1.1 · 修订 1」，点击「打开草稿 1.1」进入 **本体版本 1.1 · 草稿 · 已保存 · 内核修订 1** 的编辑器；[screens/14](<../../verification/ontology-lifecycle-ui-audit-20261215/screens/14-landing-saved-draft-visible-after.png>)、[screens/15](<../../verification/ontology-lifecycle-ui-audit-20261215/screens/15-opened-saved-draft-after.png>)、[p1-saved-draft-visibility-local.json](<../../verification/ontology-lifecycle-ui-audit-20261215/p1-saved-draft-visibility-local.json>)。
  - 组件回归覆盖 active+draft 混合卡片、草稿摘要与直接打开；前端全量 **851/851**、工作台 typecheck 通过，本地实例已重建到该构建。
- **仍未闭环**：草稿的**丢弃/删除/归档**仍无 UI 或命令入口（当前只能打开并继续编辑/发布）；历史多个非最新草稿也仍只保留最新一个展示。需要服务端草稿状态机（草稿列表、删除/归档、并发/审计）后再补齐，不能把“能看见”当成 L-07 完整闭环。
- **回归登记**：`docs/quality/recurrence-register.md` LIFE-07，执行命令 `node --test frontend/packages/workbench/tests/model-workspace-components.test.mjs`。

### 1.8 续做：对象/关系 ID 跨类型静默改写防线（提交 `fbb794b4`，内核单测验证）

- **L-01 的破坏路径已封堵（完整命名空间迁移仍未做）**：当前 Neo4j 键仍是 workspace 级 `object:<objectId>` / `relation:<relationId>`，不同对象类型复用同一 ID 时，`putObject/putRelation` 过去会把旧记录追加成新 revision，并 **静默把 typeId 改成后写类型**，造成对象类型/ACL/数据归属漂移。
  - `OntologyKernelService.execute` 现在在同一事务内先读取既有记录：若已有对象的 `typeId` 与写入 payload 不同，返回 `OBJECT_TYPE_CONFLICT`；关系同理返回 `RELATION_TYPE_CONFLICT`，不追加 revision、不写 operation marker。相同 typeId 的正常升版不受影响。
  - 关系冲突检查放在 `validateRelation` 之后，保留既有“非法关系属性/未知类型先返回更具体校验错误”的行为；对象冲突在字段级授权前拒绝，避免为非法改写继续做字段权限检查。
  - 内核单测 **14/14 通过**（含新增回归：同一对象 ID 先以 `thing` 写入，再用另一已发布类型 `other` 写入 → `OBJECT_TYPE_CONFLICT` 且读回仍是原 revision/typeId；关系先 `optional` 后改为同模型另一合法类型 → `RELATION_TYPE_CONFLICT` 且原关系不变）。backend typecheck 通过。
- **仍然保留的根因**：这是“拒绝静默改写”，不是真正的类型命名空间。要支持两个类型合法使用同一 objectId，仍需把键升级为 `(workspaceId,typeId,objectId)` / `(workspaceId,ownerTypeId,relationId)`，并做碰撞检测、双写/迁移、历史存储格式和 ACL 作用域适配；`listEntityIds/getObject` 仍按 workspace 级 ID 读取。完整 L-01 仍不能关闭。
- **证据**：本次是内存事务内核单测与 backend typecheck，不涉及本地 UI 或生产数据；没有向本地 Neo4j 写入测试实例。回归登记见 `docs/quality/recurrence-register.md` KERNEL-01。

### 1.9 续做：类型发布的数据兼容前置守卫（提交 `7622b123`，内核/平台单测验证）

- **L-06 的主要破坏路径已封堵（消费者影响仍不阻断）**：此前 `publishModel` 只做模型结构校验；已有实例的属性被删除、甚至整个对象类型被删，只要草稿本身校验通过就能发布，旧对象里的值变成无法读取/无类型归属的数据。
  - 新增 `typePublishDataConflict`：对 canonical 类型模型比较“当前 active 定义”和“候选 draft 定义”，扫描该类型已有对象实例（`allVersions:true`）；删除**仍有实例的对象类型** → `PUBLISH_TYPE_IN_USE`；删除**仍被实例写入的属性** → `PUBLISH_PROPERTY_IN_USE`。实测优先返回具体字段与实例数，便于迁移。
  - 扫描超过 5,000 条实例上限时返回 `PUBLISH_DATA_SCAN_TRUNCATED`，不把“没扫完”当“没有数据”。
  - 两个入口都加守卫：公开 `command(publishModel)` 与 `publishModelVersion()` 直发端点；后者此前绕过所有命令 guard。非 canonical/legacy 模型保持旧行为，避免误伤历史容器。
  - 前端 `model-messages.ts` 为三个新码提供中文可操作说明（先迁移/退役、保留只读字段、缩小扫描范围）。
- **验证**：新增纯函数测试 4 条（属性删除、对象类型删除、关系类型删除、扫描截断）和平台服务直发端点回归 1 条；`ontology-kernel-platform-service.test.ts` + 纯函数测试 **21/21**，内核平台套件 **140/140**，backend/workbench typecheck 通过。
  - 回归命令：`npx tsx --test backend/tests/ontology-type-publish-guard.test.ts backend/tests/ontology-kernel-platform-service.test.ts`。
- **仍然保留的边界**：本守卫只覆盖**本类型已有对象实例的字段/类型删除**；对象/关系实例的删除已覆盖；映射运行、应用动作、数据服务 pin、breaking 消费方迁移仍未在发布事务中硬阻断，影响摘要仍只是提示性展示。不自动迁移数据，也没有“确认风险后发布”的审计确认流程；非 canonical/legacy 模型不扫描；扫描上限 5,000 实例。完整 L-06 仍需按类型接入数据中心影响分析与迁移确认。回归登记见 `docs/quality/recurrence-register.md` LIFE-06。

### 1.10 续做：直发发布端点补齐草稿基线（提交 `92b34d32`，平台服务单测验证）

- **L-03 的直发端点旁路已封堵**：`publishModelVersion()` 是宿主直接发布的入口，过去只检查目标是否存在/已发布，完全不核对草稿的 `publishBase`；旧草稿可通过该端点把 active 指针移回旧版本。现在 canonical 类型草稿必须：
  - 有持久化 `sections.publishBase`，否则返回 409 `PUBLISH_BASE_REQUIRED`；
  - 基线的 version/revision/digest 与当前 active 完全一致，否则返回 409 `PUBLISH_BASE_CONFLICT`。
- 把该检查抽成 `verifyTypePublishBaseline`，公开 `command(publishModel)` 与直发端点共用同一实现，避免两条路径再次漂移；无 active 的首个版本发布仍允许（没有可回退指针），非 canonical/legacy 容器保持旧行为。
- **验证**：平台服务新增直发端点“旧基线/无基线”两条回归；平台服务文件 **19/19**、定向（含纯函数守卫）**22/22**、内核平台套件 **141/141**、backend typecheck 通过。前端本轮无改动。
- **残留边界**：直发端点仍未对 `auto-*` 版本做保留前缀拒绝（该端点主要服务旧 workspace 直发；canonical 类型走公开命令）；基线只比较 active 指针，不重新计算消费者影响或迁移数据。L-03 的整体并发/标签页 UX 仍以“从当前生效版本重建”处理，未提供自动合并。

### 1.11 续做：本体图谱节点名完整显示与关系计数口径（提交 `f50c0b7c`，本地真实浏览器验证）

- **U-02 节点标签截断已修**：`OntologySchemaGraph` 原先把所有长度 >9 的名字硬切成 `slice(0,8)+…`，因此正常的十字业务名「农业·农场 0010」也显示成「农业·农场 00…」。新增 `schemaNodeTitle` 统一标签策略：≤13 个字符完整显示，只有真正过长的名称才截断；节点仍保留完整 `title`/aria-label 作为兜底。
  - 本地真实浏览器打开 `ot-agr-0010` 图谱：节点文字为 **农业·农场 0010**，不再有省略号；关系卡仍显示 **农业·农场 0010 → 农业·领域锚点 · 1:1**，无 `ot-anchor-agr`。
- **U-02 关系计数口径澄清**：图谱标题副文案由「1 / 1 类 · 0 关系」改为 **「显示 1 / 共 1 个对象类型 · 0 条关系」**，明确这是“对象类型数 / 关系实例数”，不再和右侧「关系定义 1」读成矛盾。
- **回归**：新增 `ontology-graph-labels.test.mjs` 2 条（10 字完整、14 字截断、计数文案）；真实浏览器证据 [p1-graph-label-local.json](<../../verification/ontology-lifecycle-ui-audit-20261215/p1-graph-label-local.json>)、[screens/16](<../../verification/ontology-lifecycle-ui-audit-20261215/screens/16-graph-full-label-after.png>)；前端全量 **853/853**，工作台 typecheck 通过。U-02 的节点名/端点/计数三项已完成，桌面三栏密度 U-05 仍未处理。

### 1.12 续做：单对象类型桌面侧栏收敛（提交 `032f007e`，本地真实浏览器实测完成）

- **U-05 部分改善**：canonical 类型模型只有 1 个对象，但桌面仍渲染 230px 宽的对象树/搜索侧栏。现在：
  - “查看草稿箱·未保存创建 N”从对象侧栏移到工作台 header 操作区，任何业务页面都可达；
  - `ObjectDirectoryPage` 不再接收 `draftCount/onOpenInbox`（inbox 由编辑器统一拥有）；
  - `@media(min-width:701px)` 下 `data-single-object="true"` 的 workspace 隐藏对象侧栏并改为单列 `grid-template-columns:minmax(0,1fr)`，定义区可吃回约 230px 宽度；
  - 多对象 legacy 模型仍显示对象树。
- **回归**：新增组件断言“draft inbox 位于 `moo-workbench-heading` 操作区”；全量前端 **854/854** 通过、workbench typecheck 通过。
- **本地桌面实拍已补齐**（[p1-desktop-density-local.json](<../../verification/ontology-lifecycle-ui-audit-20261215/p1-desktop-density-local.json>)、[screens/17](<../../verification/ontology-lifecycle-ui-audit-20261215/screens/17-desktop-single-object-reclaimed-after.png>)、[screens/18](<../../verification/ontology-lifecycle-ui-audit-20261215/screens/18-desktop-header-draft-inbox-after.png>)）：个人运行时随后就绪，1600×1100 视口实测 content x=504/w=1080，workspace 与 definition 均为 **x=530/w=1023**，对象侧栏 `display:none`；header 的「查看草稿箱·未保存创建 0」可见，点击打开“本体创建草稿箱”对话框。相比旧布局 230px 侧栏+14px gap，定义区实际吃回约 244px（旧定义宽度约 779px）。U-05 的单对象关键密度已改善；外层 HuntianOS 侧栏 + 内层业务导航仍占约 504px，多对象 legacy 三栏和更深层导航压缩仍属于后续结构优化，U-05 不写成完整关闭。

### 1.13 续做：直发发布端点拒绝内部工作副本（提交 `b4875928`，平台单测验证）

- **L-05 的直发端点残留旁路已关闭**：`publishModelVersion()` 此前不检查版本前缀，宿主/旧脚本可把 `auto-*` 内部工作副本当用户版本发布。现在在读取 store 前直接返回 409 **`RESERVED_INTERNAL_VERSION`**，与公开 `command(publishModel)` 的边界一致；普通用户版本、legacy workspace 版本不受影响。
- **验证**：平台服务新增直发端点 `auto-7` 回归；平台服务文件 **20/20**、内核平台套件 **142/142**、backend typecheck 通过。前端已有该错误码的中文说明。
- **边界**：这仍是入口级拒绝，不改变内部工作副本本身的存储模型；内部提升仍需受信通道，完整服务端 promoteDraft 状态机仍未实现。

### 1.14 续做：角色允许的跨类型/跨版本关系实例写入（提交 `5cea0fa3`，内核单测验证）

- **L-02 后端内核切片已打通**：`validateRelation` 原要求所有参与对象的 `model.digest` 与关系所属模型完全相同，导致角色 `objectTypeIds` 明确允许的其他 canonical 对象类型必然 `MODEL_MISMATCH`；同一类型升级后的对象也因版本不同被拒。
  - 现在参与对象的 `typeId` 只要在角色 `objectTypeIds` 内，**canonical 对象类型**（`object.modelId === object.typeId`）可来自其他类型或其他类型版本；关系仍由起点类型的关系定义/模型版本拥有。
  - 非 canonical 的 legacy 共享 library 对象仍要求完整 `model` digest 一致，避免仅凭巧合的 typeId 串接到其他库对象；角色不允许的类型仍返回 `PARTICIPANT_TYPE`。
  - `maxRelationsPerObject` 改为按关系类型的 `modelId + typeId` 统计，不再限制在同一 `model.version`，覆盖跨版本/跨类型的关系基数。
  - 新增内核回归：`alpha` 的 `owns` 关系连接 `alpha` 对象与 `beta` 对象成功并保留关系属性；目标类型不在角色允许范围时仍 `PARTICIPANT_TYPE`；`alpha@2` 的新关系可引用 `alpha@1` 写下的旧对象。内核服务 `ontology-kernel-service.test.ts` **15/15**、domain+service **25/25**、内核平台套件 **143/143**、backend typecheck 通过。
- **L-02 尚未闭环**：工作台关系表单的起点/终点选择仍来自当前 `model.working.objects`（单类型模型只有自身），没有加载其他已发布类型的对象实例；`ontology-workbench-projection.ts` 仍从 `from/to/cardinality` 重造简化 roles，保存带多角色/角色基数/关系属性的内核定义时会丢失原定义。页面读取/路径/数据服务投影在跨类型关系下的行为也尚未实测。不能把本次内核放行当作 L-02 完整完成。
- **回归登记**：`docs/quality/recurrence-register.md` LIFE-02-KERNEL。

### 1.15 续做：对象/关系类型归属冲突给出可操作提示（提交 `3e4817ff`，组件单测验证）

- **L-01 的 UI 错误体验切片**：后端 `5cea0fa3` 之前已有防线（`fbb794b4`），已有对象/关系再次保存若试图改成另一类型或另一模型会返回 `OBJECT_TYPE_CONFLICT` / `RELATION_TYPE_CONFLICT`。但 `model-messages.ts` 未收录，工作台统一落到“本体操作未完成，请核对输入或重新读取。（CODE）”，用户不知道如何恢复。
- 现在两条错误分别显示业务说明：该对象/关系已登记为另一种类型或属于另一个本体模型，不能通过保存改写类型或模型归属；请恢复原类型与原模型，或为新对象/关系换一个标识。保存/采纳的冲突仍由原有 pending 流程中止，不改变内核防线。
- 回归：`model-workspace-components.test.mjs` 增补两项 `modelIssue` 与 `modelError` 文案断言；该文件 **45/45**、workbench typecheck 通过；登记 `KERNEL-01-UI`。仅本地单测，尚未在本地页面实点此冲突，生产未验证。
- **L-01 仍未闭环**：标识仍是 workspace 级，完整类型键命名空间迁移、旧数据迁移与核对、以及运行期跨类型同 ID 的数据服务读取都不能算完成（台账 KERNEL-01 仍为待处理）。

### 1.16 本地固定实例重建与健康核对（提交 `daddb87a`）

- 本轮结束前执行 `npm run dev:restart`（构建输出显示前端 typecheck、website build、workbench、client 与运行时镜像构建通过，进程退出码 0）。`npm run dev:status` 显示 `currentRevision` 与 `runningRevision` 均为 `daddb87a4b0bf52f92b9b326ace7a5ff5b7f0940`，`platformRunning=true`、`apiRunning=true`。
- 本机实测：`GET http://127.0.0.1:3103/` → **200** `text/html`（工作台入口可访问）；`GET http://127.0.0.1:3104/health` → **200** JSON `{"ready":true,"scope":"local-development-workspace"}`；误测的 `/healthz` 返回 404，不是服务故障。
- 边界：本次只确认本地实例已用新提交重建并可访问；F-22 跨类型/跨版本关系写入由内核单测证明，F-23 文案由组件单测证明，**未**在浏览器里实际制造类型归属冲突或创建跨类型关系实例；未发布生产，也未重跑完整真库/宿主浏览器/CI。

### 1.17 续做：工作台跨类型关系端点与角色合同无损往返（L-02 工作台切片，提交 `41d09749`）

- **跨类型关系现在可在工作台创建。** `modeling-fields.ts` 的关系表单端点选项在单类型自身对象之外，加载已发布类型目录中的其他对象类型，标注“（其他类型）”；`OntologyWorkbenchEditor` 把类型目录传入表单。真实页面新建 `跨类型关系实测乙（其他类型）`，保存为“供应农场 / `suppliesFrom` / A → B / 1:n”。
- **角色合同不再被简化投影覆盖。** `ontology-workbench-projection.ts` 的 `synthesizeWorkbenchModel` 深拷贝 typed `roles` 并保存到客户端编辑用的 `roleContract`；保存前由 `preservedRelationRoles` 在 `from/to/cardinality` 仍一致时校验并恢复完整角色（唯一 id、非空允许类型、整数上下界、可选 `maxRelationsPerObject`），仅在端点被修改或合同非法时回退旧简化规则。`sections.source.working` 是内核归一化后的工作快照，不存这个客户端字段；权威角色合同在 typed `relationTypes[].roles`，重新打开时由投影恢复。
- **回归**：`node --test frontend/packages/workbench/tests/model-workspace-editor.test.mjs frontend/packages/workbench/tests/ontology-workbench-projection.test.mjs` → **24/24**，含跨类型端点表单/保存、修改端点清除旧合同、富角色投影与合成往返、非法合同忽略；前端全量 **861/861**、workbench typecheck、frontend build 通过。登记 `LIFE-02-WORKBENCH`。
- **本地真实浏览器与 API**：发布 1.1 后关系定义保留 `roles=[from→A(1..1), to→B(0..9007199254740991)]`、工作关系与 typed 关系同为 A→B；从已发布 1.1 创建 1.2，修改关系业务说明后保存，GET 1.2 revision=1/draft，`publishBase={version:'1.1',revision:4,digest:'abb4e075…'}`，说明为新值且角色仍为跨类型原定义；B 没有被修改。该旅程在首次保存时暴露了下方 F-24，修复后同一构建与干净重建都实测通过。截图：[跨类型关系表单](<../../verification/ontology-lifecycle-ui-audit-20261215/screens/19-l02-cross-type-relation-dialog.png>)、[1.1 发布只读](<../../verification/ontology-lifecycle-ui-audit-20261215/screens/20-l02-relation-published-readonly.png>)、[发布确认](<../../verification/ontology-lifecycle-ui-audit-20261215/screens/20b-l02-publish-confirm-modal.png>)、[新版本首次保存成功](<../../verification/ontology-lifecycle-ui-audit-20261215/screens/21-l02-first-save-new-version-confirmed.png>)、[干净重建后重新打开 1.2](<../../verification/ontology-lifecycle-ui-audit-20261215/screens/22-l02-reopen-saved-new-version.png>)；原始数据 [p1-l02-cross-type-workbench-local-ui.json](<../../verification/ontology-lifecycle-ui-audit-20261215/p1-l02-cross-type-workbench-local-ui.json>)，14 个检查字段（`publishedRevision=4`，其余 13 个布尔核对全部 true）。
- **L-02 边界**：这次打通的是关系**定义**的工作台编辑与无损往返；关系**实例**跨类型/跨版本写入的内核切片见 §1.14（`5cea0fa3`），但普通用户能否通过数据页/路径/数据服务在跨类型关系上稳定消费、以及历史库迁移后的实例核对仍未验证，不能标记 L-02 全部关闭。

### 1.18 续做：规范类型新版本首次保存的读回误判（F-24，提交 `4606fcb6`，本地真机验证）

- **现象与证据**：从已发布 1.1 新建 1.2，编辑跨类型关系并点保存后，内核实际已经落盘，页面却报“已提交修订的本体版本标识、状态或摘要不一致。”、保存按钮停留“读回待恢复”、页面冻结在提交已确认但读回待恢复。修复前截图：[remaining/l02-readback-error-before-fix.png](<../../verification/ontology-lifecycle-ui-audit-20261215/remaining/l02-readback-error-before-fix.png>)。
- **根因**：F-11 后服务端在规范类型下一版本首次保存时自动把 `sections.publishBase={version,revision,digest}` 写入已存定义；`workspace-state.ts` 的 `readCommitted` 仍用**原始提交 payload** 的 `canonicalModelDigest` 与服务端回读 digest 比较，服务端多出的基线元数据于是被误判为“内容被替换”。数据没有丢失，但 UI 将一个已提交成功保存锁成未确认，会诱导重试。
- **修复**：新增 `acknowledgedSaveDigest(incoming, stored)`。仅当提交是规范单对象类型（唯一对象 id=modelId）且服务端 `publishBase` 是严格闭合形状（非空字符串 version、非负安全整数 revision、64 位小写十六进制 digest）时，才把该三字段复制进提交副本再计算 canonical digest；其余一律按原始提交 digest 核对。`readCommitted` 先确认目标修订存在，再用该 helper 核对；旧/格式错误元数据、任何用户内容变化仍保留 committed pending 并显示摘要错误。
- **回归**：`model-workspace-state.test.mjs` **22/22**，新增 3 条——首次保存规范类型接受服务端基线并解锁且保留提交内容；用户内容被替换/畸形基线不得借基线豁免；多对象非规范模型不受该豁免影响。前端全量 **861/861**、workbench typecheck、frontend build、`node scripts/quality-gate.mjs` **29/29**、`git diff --check` 全部退出码 0。
- **修复后实测**：真实 Chrome 编辑关系说明并保存 1.2 → 页面显示“本体版本 1.2 · 草稿 · 已保存 · 内核修订 1”“定义草稿已保存到语义内核，尚未发布。”“提交已确认并读回修订 1。”，无读回待恢复；随后发布 1.1 的确认流程也实测成功（修订 4）。提交后在干净 HEAD `4606fcb6` 执行 `npm run dev:restart`（退出码 0），`npm run dev:status` 的 `currentRevision=runningRevision=4606fcb6d8498e6e2fa5f46592f76ae939399f66`、`platformRunning/apiRunning=true`。干净重建后重新打开已保存草稿 1.2，页面仍显示“已保存 · 内核修订 1”、关系行“供应农场”与新说明、端点仍为跨类型且无读回错误；GET revision=1、digest=`403df349…2eb82d3`、基线仍指向 1.1 修订 4。

### 1.19 续做：破坏性类型发布阻断仍生效的已发布应用（L-06 消费者影响守卫，提交 `1606f1ac`、`d14ee7cc`，本地真实应用验证）

- **问题与范围**：规范类型发布此前只检查结构、实例与草稿基线，不检查已发布应用。工作台应用跟随 active 模型快照；若新版本删除/改写应用正在使用的对象、动作或流程，应用仍留在“已发布”，但用户执行时会失效。本次在发布提交前接入 `PublishConsumerGuard`：仅当应用对**发布前 active** 可用、且对候选版本不可用时才阻断，返回业务错误 `PUBLISH_APPLICATION_IN_USE` 并列出前三个应用名称；原本已失效的应用不阻断修复性发布，首次发布没有旧消费者可比对；探针异常/超限/锁超时一律失败关闭为 `PUBLISH_CONSUMER_CHECK_UNAVAILABLE`，不静默放行。数据服务固定不可变版本，不随 active 切换，因此本守卫不阻断这类固定版本消费者。
- **实现**：`backend/src/ontology-kernel/publish-consumer-guard.ts` 复用应用供给的 `definitionScope` 指纹，只有真正进入可执行定义的字段才影响 pin；对象/属性展示文案等非执行字段变化不误伤。`object-release.ts` 抽出共享发布提交，平台服务的公开 `publishModel`/`activateModel` 及直发 `publishModelVersion` 共用守卫；`PostgresPublishConsumerProbe` 用独立保留会话持有与 `appPublish` 互斥的 PostgreSQL advisory lock，覆盖核对到内核提交，避免检查后到提交前插入新应用发布。前端错误文案已给出“先调整应用配置或退役，再发布”的可操作说明。
- **真实库首次暴露的盲区（已修）**：核心守卫在内存/单测通过后，第一次在本地真实应用上执行时，破坏性 `2.1` 仍被发布成功。原因不是兼容算法，而是探针的独立会话直接 `SELECT` 应用表时没有绑定行级安全作用域：`metaontoos_application.apps` 启用了 FORCE RLS，其策略中的工作区归属检查又受 operator 作用域的本体 RLS 约束；会话两个设置均为空，查询**静默返回 0 行**，守卫误以为没有消费者。修复提交 `d14ee7cc` 让探针必须接收 `operatorId`，并在同一保留会话的短事务里以 transaction-local 方式同时 `set_config('metaontoos.workspace_id', …, true)` 与 `metaontoos.operator_id`，读后提交/异常回滚，连接归还前不泄露作用域；fake 连接现在按真实可见性规则返回行，并新增缺 operator 启动即拒绝、前后顺序、事务结束后清空两项设置的回归。
- **本地真实浏览器/API 复验**：在本地固定实例切到含真实发布应用的本地工作区（`local-ontology`，临时授权策略只作用于本次探针），真实页面会话携带公开命令调用，最终 **14/14 项检查通过**：发布前应用 `已发布` 且可执行 → 保存仅改动作赋值（破坏性变更 `2.2`）后执行应用不再兼容 → 公开发布返回 HTTP 200 / `state: rejected` / `PUBLISH_APPLICATION_IN_USE`，`2.2` 仍是 draft revision 1，active 仍是 `2.0`，应用仍为已发布且可执行；随后保存并发布只改对象展示名称的 `2.3` → `committed`，`2.3` 已发布且 active，应用仍可执行；再 `activateModel` 回到兼容的 `2.0` 仍成功，应用最终保持已发布/可执行；临时共享授权策略和用户组已清理。证据：[l06-publish-consumer-guard-local-e2e.json](<../../verification/ontology-lifecycle-ui-audit-20261215/l06-publish-consumer-guard-local-e2e.json>)（原始状态、拒绝码、版本/active 回执与清理结果，不含全量模型正文）。
- **回归与边界**：修复后的定向回归 `publish-consumer-probe` / `publish-consumer-guard` / `ontology-kernel-publish-consumer` / `ontology-lifecycle-public-guard` / `application-lock-order` **23/23**，backend typecheck 退出码 0；`npm run build --prefix frontend`（含前端 typecheck）退出码 0，`node scripts/quality-gate.mjs` **29/29** 通过，`git diff --check` 退出码 0；前端源码在 L-06 未改，本轮先前全量 **870/870** 通过。默认 `npm test --prefix backend` 的整套 661 项未全绿（631 pass / 17 fail / 13 skip），失败均为该账号未开启的验收/一次性库/真库写入门控，不能写成全量通过；真实由人工 CI 一次性库环境验证仍待执行。**L-06 仅完成活跃发布应用的发布前阻断**：数据服务固定旧版本不受影响；映射运行、数据服务/其他非应用消费者未纳入首版阻断范围，不能写成 L-06 全部关闭。探针只在本地开发库执行：`local-ontology` 因此保留 `2.0` active、`2.1`（守卫盲区时误发布，已作为历史版本留存）、被拒的 `2.2` 草稿、兼容的 `2.3` 已发布版本，以及本地验证应用；生产未发布、未触碰。

### 1.20 续做：对象/关系类型键命名空间与历史迁移（L-01 后端切片，本地真库迁移和 API 验证）

- **根因与目标**：F-16（`fbb794b4`）只阻止了把已有对象/关系静默改成另一类型，Neo4j 容器键仍只有 `workspace + 业务 ID`，合法复用同一 ID 的两个类型仍会互撞。本次把类型归属放进持久键：对象容器按 `workspace + typeId + objectId`、对象版本再带 `revision`；关系容器按 `workspace + ownerTypeId + relationId`、关系版本再带 `revision`。`ownerTypeId` 对 canonical 关系取定义的角色所有者（第一角色允许的源类型），旧共享模型按既有 `relationOwner` 兼容解析，无法解析时写入失败关闭为 `RELATION_OWNER_REQUIRED`。
- **实现**：`backend/src/ontology-kernel/neo4j/store.ts` 的写入、当前/history 读取、批量读取均走类型化键；已知类型时只访问该类型键，不带类型的旧式查询只在唯一命中时返回，多类型命中抛 `OBJECT_ID_AMBIGUOUS` / `RELATION_ID_AMBIGUOUS`，类型/所有者不符为不存在。平台服务、`source-import.ts`、`data-mapping/service.ts`、`data/platform-records.ts` 把已知的 `typeId`/`ownerTypeId` 传到读、写、版本回放与批处理；平台语义读契约新增可选对象 `typeId`、关系 `ownerTypeId` 查询参数，宿主白名单只对对应详情端点放行并补充拒绝交叉/重复/注入参数回归。`type-keys.ts` 集中解析规范关系所有者；`validation.ts` 校验跨类型参与/owner 预设。
- **可审计迁移工具**：新增 `backend/scripts/migrate-ontology-type-keys.ts`（`backend/package.json` 入口 `migrate:ontology:type-keys`）与 `neo4j/type-key-migration.ts`。默认在只回滚的只读事务审计；`--apply --backup=<新文件>` 在同一 Neo4j 事务内先审计、拒绝 `KEY_COLLISION`/`UNSUPPORTED_KEY_SHAPE`/关系 owner 冲突等、以 `wx` 写回滚备份、重写容器与版本键并包含 `ownerTypeId` 属性，迁移后再次审计，任一遗留即整体回滚；`--rollback=<备份>` 在单事务恢复并复核。没有修改运行配置或把内核密码写入报告；备份只落在 `backend/.local/`（忽略区）。
- **本地真库实测**：首次 apply 在事务内复核时发现关系版本遗漏 `ownerTypeId` 属性（事务已完整回滚，无残留），修复并补单测后重新 `--dry-run`（10,012 个待迁移节点、0 问题），再 apply 提交成功：对象容器 5,005、对象版本 5,005、关系容器 1、关系版本 1，合计 **10,012 节点**；迁移后审计 0 待迁移、0 问题。备份为本地忽略文件 `backend/.local/l01-type-key-backup-20261217.json`，报告见 [l01-type-key-migration-local.json](<../../verification/ontology-lifecycle-ui-audit-20261215/l01-type-key-migration-local.json>)。随后 `npm run dev:restart` 退出码 0，重启固定实例。
- **真实 API 核对（迁移后的新键）**：[l01-type-key-runtime-check.json](<../../verification/ontology-lifecycle-ui-audit-20261215/l01-type-key-runtime-check.json>) 由真实登录会话同源请求 `/metaontoos-platform/semantic-data-api` 生成：对象 `src_d6d2…a666d` 带 `?typeId=ot-log-0005` 返回 200（该对象 revision 2、model/values/source 齐全），同 ID 换成 `?typeId=ot-log-0015` 返回 404 `NOT_FOUND`；关系 `demo-device-link-001` 带 `?ownerTypeId=ot-demo-0001` 返回 200，换错误 owner 返回 404；`/status`、`/catalog` 与内核 `/models/active` 均 200。此前 `?revision=1` 的 404 是探针用错样本修订，实际样本为 revision 2，不是产品缺陷。
- **验证与边界**：本轮复核的 8 个定向后端测试文件（内核服务、平台服务、类型键迁移、发布消费者内核/守卫/探针、应用锁顺序、生命周期公共守卫）**66/66 通过**（退出码 0），backend typecheck 退出码 0；合并质量门禁 **29/29 通过**（退出码 0）。宿主白名单新增用例通过（整文件本轮两次复跑均为 **36/37**，既有 `kernel command envelope keeps 256 KiB...` 用例在发送侧报 `ECONNRESET`，本轮未改该用例，不能写成宿主全量通过）；宿主 typecheck 退出码 0，前端源码本轮未改，先前全量 **870/870** 与 frontend build 通过保留。L-01 **只完成存储/ API/迁移的后端切片**：这是不兼容的键格式切换，没有在线双写或自动流量切换，本轮仅在本地空闲固定实例迁移后重启新构建验证，生产必须先停旧写者并按备份/切换/回读流程另行验收；回滚备份恢复的是旧键，需要重启旧构建。工作台业务对象详情 UI 仍以“仅 ID + 可选 revision”发起调用，未把已选类型/所有者传入详情以做跨类型同 ID 的消歧，也未在页面实测同 ID 碰撞场景，因此不把 L-01 写成完整产品闭环。

### 1.21 续做：工作台按类型读取详情、关系与参与者（L-01 本地产品闭环）

- **问题与修复**：后端已允许同工作区内两个类型复用同一个对象 ID，但工作台详情/历史只发 `?revision=`，关系详情只发 ID，路径预检也不带类型；因此按类型键迁移后，仅靠 ID 无法消歧，详情可能读错类型或 404。前端语义服务契约新增对象读取作用域 `typeId` 与关系读取作用域 `ownerTypeId`，查询串只在已知时携带；服务端详情的对象 `typeId` 与请求作用域不一致时按错误处理，绝不当成选中记录展示。工作台资产选择记录带上类型/所有者，打开行、切历史修订、路径预检、关系详情与点击参与者时复用；深链指定的 `initialObject.typeId` 只有在已发布目录中确实存在该类型/对象时才采用。
- **保守消歧，不猜类型**：`semantic-read-scope.ts` 从已发布目录解析类型身份。单对象类型可直接由 `modelId` 确定；关系所有者优先取单类型规范模型，其次取后端目录返回的 `from`，最后才采用唯一第一角色声明。参与者只有在关系类型对应角色恰好声明一个允许类型时才带上 `typeId`；多类型角色、旧共享模型或仅凭 ID 有歧义时宁可不传，由服务端按既有“唯一命中才返回”规则拒绝猜测。后端平台目录现在明确保留可选 `from`，并补了显式所有者优先的回归。
- **真实浏览器证据（均为本地固定实例）**：
  - [l01-workbench-same-id-local-ui.json](<../../verification/ontology-lifecycle-ui-audit-20261215/l01-workbench-same-id-local-ui.json>)：两个已发布对象类型复用 `shared-l01-20261217`。在类型 A 点击该对象，详情请求为 `objects/shared-l01-20261217?revision=1&typeId=ot-l01-ui-a-20261217`，显示甲类型；切换类型 B 后先清空旧详情，再打开同 ID 显示 B 修订二。历史修订 1 请求 `revision=1&typeId=…b…` 并显示 B 修订一，不再串成 A。已目视核对截图 [类型 A](<../../verification/ontology-lifecycle-ui-audit-20261215/after-l01-ui-same-id-type-a.png>)、[类型 B 历史修订 1](<../../verification/ontology-lifecycle-ui-audit-20261215/after-l01-ui-same-id-type-b-history-1.png>)。
  - [l01-workbench-relation-scope-local-ui.json](<../../verification/ontology-lifecycle-ui-audit-20261215/l01-workbench-relation-scope-local-ui.json>)：打开 `ot-demo-0001` 的关系 `demo-device-link-001`，详情请求携带 `ownerTypeId=ot-demo-0001`，显示关系类型/版本与起终点；点击参与者发出 `objects/demo-device-001?revision=1&typeId=ot-demo-0001`，右侧返回 `DEV-001 / 空压机 / 运行 / 4580 / L-01` 字段。已目视核对截图 [关系详情](<../../verification/ontology-lifecycle-ui-audit-20261215/after-l01-ui-relation-scoped.png>)、[参与者回到业务对象](<../../verification/ontology-lifecycle-ui-audit-20261215/after-l01-ui-relation-participant-typed.png>)。
- **回归与验证**：定向前端测试 `semantic-read-scope` / `semantic-http` / `semantic-components` / `ontology-workbench-projection` **53/53 通过**（退出码 0），覆盖类型作用域查询串、严格参数/回包校验、目录保守解析、选择与参与者作用域；前端全量 **880/880 通过**（退出码 0），前端 typecheck 与生产构建退出码 0。后端平台目录新增显式 `from` 用例，8 个定向后端测试文件 **67/67 通过**（退出码 0），backend 与宿主 typecheck 退出码 0；`git diff --check` 退出码 0，合并质量门禁 **29/29 通过**（退出码 0）。真实页面仅验证本地已发布目录、当前与所选历史修订；未验证多类型角色参与者自动消歧（按设计不猜）、生产切换与旧构建回滚。
- **边界**：本轮测试只在本地固定实例，本地探针类型 `ot-l01-ui-a-20261217`、`ot-l01-ui-b-20261217` 与同 ID 对象保留在本地开发库；生产未触碰、未迁移、未发布。L-01 这里是后端键迁移 + 前端类型化读取的本地闭环，生产不兼容切换需另按停写/备份/切换/回读/回滚剧本验收。

### 1.22 续做：发布前阻断存在待应用映射运行的模型（L-06 映射消费者切片，提交 `4e51dd71`）

- **问题与范围**：上一节的应用守卫只核对已发布应用；已经通过检查、尚未应用的映射运行（`ready`）把目标类型固定到检查时的 active `modelId/version/digest`，应用时要求该模型仍为 active 且定义摘要一致。若此时发布/激活离开该快照，运行会失败或数据写不进去。本次在 `PublishConsumerGuard` 中增加 `readyMappingRuns` 核对：发布有旧 active 的模型时，查询同工作区的 ready 运行，若其固定引用的 `modelId/version/digest` 精确等于发布前 active，则拒绝并返回 `PUBLISH_MAPPING_RUN_IN_USE`；无旧 active 的首次发布、其他模型的运行、以及已经应用（`committed`）或不再 ready 的运行不阻断。该判断保守地覆盖所有会让 pending 运行失效的发布/激活，不尝试猜测候选是否“仍兼容”；数据服务固定不可变版本，不受 active 切换影响，仍不在此处阻断。
- **真实载荷缺陷与修复**：首版单测把 `ReadyMappingRun.model` 当作完整 `ModelDefinition` 调用 `canonicalDigest`，但真实 PostgreSQL 探针只从运行计划里返回轻量固定引用 `{modelId, version, digest}`（完整摘要已在检查时算好），两者永不相等，导致真实 ready 运行没有阻断发布。现在守卫以 `PinnedMappingRef` 读取并校验运行自带的 `version/digest`，仅与发布前 active 定义的 `version + canonicalDigest` 比较；引用缺字段/形状损坏时失败关闭为 `PUBLISH_CONSUMER_CHECK_UNAVAILABLE`。探针 SQL 与 fake 均回归为轻量引用，新增损坏引用回归，防止再次把运行载荷当完整定义。该检查与 `appPublish`、映射检查/应用共用工作区资产的测查锁（发布持排他锁覆盖核对→提交），避免核对后插入新的 ready 运行。
- **本地真实浏览器/API 复验**：重启本地固定实例加载新构建后，在真实登录会话中创建仅用于本地验收的独立模型 `ot-l06-mapguard-mxqk91bk`（不切走 `local-ontology` 的 active），通过公开内核命令与真实宿主映射 API 完成 **8/8 项检查**：真实 CSV 的 4 个字段检查得到 `ready` 映射运行 `eba97219-e845-4095-bd50-0d75fdb22efc`（100/100 行有效）→ 保存展示文案变化的 `1.1` 草稿后发布 → HTTP 200 / `state: rejected` / `PUBLISH_MAPPING_RUN_IN_USE`，`1.1` 仍为 draft revision 1、active 仍是 `1.0`、ready 运行仍保留 → 应用该运行得到 `state: committed`、运行转 `committed` → 用新操作号重试发布 `1.1` 成功 `committed`，`1.1` 为 published、active 已切到 `1.1`，该探针模型不再有 ready 运行。证据：[l06-mapping-consumer-guard-local-e2e.json](<../../verification/ontology-lifecycle-ui-audit-20261215/l06-mapping-consumer-guard-local-e2e.json>)。小插曲：首次验收脚本先建 ready 运行再保存草稿，保存的图写入使运行乐观 `graphRevision` 过期，应用返回 `REVISION_CONFLICT`；调整为“先保存草稿、再冻结映射检查、再应用”后通过，这是正常的数据写入版本约束，不是守卫绕过，也说明校验到应用之间不应有新的图写入。
- **回归与边界**：修复后定向后端回归 `publish-consumer-guard` / `publish-consumer-probe` / `ontology-kernel-publish-consumer` / `data-mapping-service` **38/38 通过**（`node backend/node_modules/tsx/dist/cli.mjs --tsconfig backend/tsconfig.json --test --test-concurrency=1 backend/tests/publish-consumer-guard.test.ts backend/tests/publish-consumer-probe.test.ts backend/tests/ontology-kernel-publish-consumer.test.ts backend/tests/data-mapping-service.test.ts`），backend typecheck 退出码 0。完整门禁结果见 §8 本轮交付记录。本轮只在本地固定实例执行，**未触碰生产**；本地探针留下 `ot-l06-mapguard-mxqk91bk`（1.1 published/active、1.0 发布历史、100 条 `mapped-order` 验收对象）以及前一次在 ready 后保存草稿导致应用冲突的 `ot-l06-mapguard-mxqk7bvd`（1.0 active、1.1 draft、一条 conflict 运行），均仅在本地开发库。此前为 `local-ontology` 创建的 ready 运行 `dc32fc36-f510-428e-b251-0e011c9e2f03` 保留为待处理本地数据，未应用。边界：守卫只覆盖“待应用的 ready 映射运行”和活跃发布应用；数据服务以不可变版本固定，不因新版本发布失效；其他消费者/长期运行作业、跨工作区模型与生产并发压测尚未验证，因此不把 L-06 写成全部消费者已闭环。

### 初轮测试结果（历史基线）

- `npm run typecheck --prefix backend`、`npm run typecheck --prefix integrations/dsh-workbench`、`npm run typecheck --prefix frontend/packages/workbench`：均通过。
- 内核平台后端测试：`npm run test:ontology-kernel-platform`（backend）**138/138 通过**。
- 前端工作台测试：`node --test frontend/packages/workbench/tests/*.test.mjs` **839/839 通过**（本轮新增类型限定版本目录、数据摘要优先级、当前修订 guard、HTTP `modelId` 序列化回归）。
- 宿主：`ontology-model-host.test.mjs`、`ontology-orbit-model.test.mjs` 共 14/14 通过；`semantic-api-host.test.mjs` 中新增 `modelId` 转发/拒绝非法查询用例通过，整文件仍有**基线已有的** 256 KiB command `ECONNRESET` 失败（不是本轮引入）。
- `npm run build --prefix frontend`：通过；`node scripts/quality-gate.mjs`：**29/29 通过**。
- 本轮没有向本地内核写入新的测试模型/发布数据；验证路径以打开现有已发布类型、读取和浏览器内未保存草稿为主。

---

## 2. 为什么还不能说“全生命周期已经打通”

当前能稳定完成的是：**打开已发布类型 → 查看定义/数据摘要/版本 → 创建下一版本草稿 → 编辑并保存 → 校验 → 发布**。但生命周期管理还包括“草稿的去向、多个版本间的并发冲突、退役、回滚、影响保护、类型间关系实例、内部草稿治理、审计”，这些环节仍有下表问题。以下为独立 `lifecycle-auditor` 对当前代码/内存内核的审查结论，**标注为待修，不代表已在本轮修复**。

---

## 3. 仍需修改——P0：数据完整性、类型独立性与发布权威

| 编号 | 问题与代码证据 | 影响 / 建议 |
| --- | --- | --- |
| L-01 | **对象/关系主键没有类型命名空间**。`backend/src/ontology-kernel/neo4j/store.ts` 中对象以 `this.key('object', objectId)` 为工作区级唯一键（`getObject`、`appendObject`、`listEntityIds` 均只按 workspaceId + objectId），关系以 `this.key('relation', relationId)` 为键；写入只按 `objectId` 找旧记录，不核对旧 `typeId/modelId`。 | 两个类型使用相同 `objectId` 时，后写会覆盖先写对象并改变其 `typeId`；对象级 ACL 可能串用。这是全生命周期最底层的数据隔离缺口。建议键改为 `(workspaceId, typeId, objectId)` / `(workspaceId, ownerTypeId, relationId)`，先做碰撞检测与迁移，再上多类型数据。 |
| L-02 | **跨类型关系、升级后的关系实例会被 `MODEL_MISMATCH` 拒绝；工作台 UI 根本不能选其他类型作为关系端点**。`backend/src/ontology-kernel/validation.ts` 的 `validateRelation` 要求所有参与对象 `model.digest` 与关系写入时携带的单个 `model` 完全相同；跨类型目标必然不在同一模型。`ObjectDirectoryPage`/`modeling-fields.ts` 关系表单端点只来自当前 `working.objects`（单类型模型只有自己）；`ontology-workbench-projection.ts` 又把完整角色/关系属性投影重写成简化 `from/to`，保存时丢失多允许类型、角色基数与关系属性。 | ADR 0024 只打通了“关系定义保存”，**关系实例传递、跨类型关系维护和知识图谱可用性并未打通**。建议关系表单从已发布类型目录加载库内所有类型；关系实例校验按参与对象的 `typeId` 对照角色 `objectTypeIds`，按 `typeId` 跨版本统计 `maxRelationsPerObject`；投影无损保留完整 `RelationType.roles/properties`。 |
| L-03 | **发布不校验“基于当前生效版本”，旧草稿或旧已发布版本可把 active 指针静默回退**。`backend/src/ontology-kernel/service.ts` 的 `publishModel` 只对目标自身 `expectedRevision` 做 CAS，然后直接 `setActiveModel`；没有 `basedOn`/当前 active 版本前置条件。`workspace-state.ts` 创建下一版本也不记录基线；`OntologyWorkbenchEditor` 对非 active 的旧已发布版本仍开放“创建下一版本”。独立内存内核复现：1.0 active → 保存 1.1 草稿 → 发布 1.2 → 再发布旧 1.1 草稿成功，active 回退 1.1。 | 两个标签页并行编辑、或从旧版分叉，即可静默盖掉新版本全部修改。建议 `publishModel` 增加 `expectedActiveVersion/expectedActiveBaseRevision`（与草稿 `basedOn` 对应），不满足返回 409 并让用户明确基于当前生效版本重放/合并；UI 区分 active 与被取代历史版本。 |
| L-04 | **已保存类型草稿可删除唯一对象；后端对“单对象但 id≠modelId”仍放行**。`ObjectDirectoryPage.tsx` 的“删除对象”只按 `readonly` 禁用，没有 `typeLocked`；`OntologyWorkbenchEditor.tsx` 直接 `withoutObject`；`workspace-state.ts` 的 `newTypeIdentity` 修正只在 `!editor.saved` 时进行；`validation.ts` 仅拒绝“多个对象且某对象 id=modelId”，放行 `{modelId:'A', objectTypes:[{id:'object-x'}]}`。 | 打开已保存草稿删唯一对象 → 保存失败 `EMPTY_MODEL`，但本地编辑器已清空并转成 `object-*` 创建入口，最终可保存/发布成 `modelId≠objectTypeId` 的畸形类型，数据面不再按类型跨版本读取。建议后端强制类型模型 `objectTypes.length===1 && objectTypes[0].id===modelId`；前端对唯一对象禁用“删除对象”并解释请走“退役类型”，不要先允许破坏再保存失败。 |
| L-05 | **`auto-*` 内部草稿能走普通编辑/发布；用户又可自建 `auto-*` 版本从落地页隐身**。`ModelVersionDirectory.tsx` 把内部副本渲染为可点击按钮，点击走普通 `session.open`；`workspace-state.ts` 的 `check/publish` 不拒绝保留前缀；后端 `service.ts` 发布也不拒绝。反向：新版本标识仅 `identifier` 校验，可命名为 `auto-9`，保存/发布后 `model-directory.ts` 按 `auto-*` 把它当内部副本隐藏，落地页只显示旧 active。 | 识别采纳草稿可被直接发布成 active，内部版本与用户版本边界消失；用户版本可自隐身。建议把内部/用户版本判定与服务端权限绑定：普通 `saveModel/publishModel` 禁用 `auto-*` 版本（仅受信内部通道可写），通过显式 `promoteDraft` 生成用户版本号；内部副本只读展示，不允许进入普通发布通道。 |
| L-06 | **类型发布绕过数据兼容/消费者影响守卫**。`platform-service.ts` 的命令守卫只对旧 `publishObjectRelease` 生效；`release-data-guard.ts` 的数据可用性、删除类型、状态 schema 检查服务旧对象发布。`publishModel` 只做 `validateModel`，不检查已有实例/跨类型引用/映射运行/应用动作/数据服务 pin。UI 仅提示性展示影响摘要，确认发布不校验 breaking。 | 已有实例的类型删除属性并同步改绑定/规则后可校验通过并发布；旧对象仍保留被删属性值，新数据页仍返回该值（另见 L-13），消费方无迁移阻断。建议把兼容检查抽成按 `typeId` 的 `publishModel` 前置守卫，返回可审阅 breaking 清单并要求显式确认/迁移。 |

---

> **状态更新（`33ef65ed`，详见 §1.3）**：L-03 已修——规范类型下一版本草稿首次保存持久化 active 基线，公开发布与内核发布事务都检查基线，旧草稿被拒为 `PUBLISH_BASE_CONFLICT`/`PUBLISH_BASE_REQUIRED`，不再静默回退 active。历史草稿需从当前生效版本重建。
>
> **状态更新（`a29ff3e9`，详见 §1.1）**：L-04 已加前端唯一对象删除锁定与公开 `saveModel` 的规范类型身份守卫；L-05 已在公开命令路径和前端版本入口封堵 `auto-*`。这不等于 L-04/L-05 全局后端根治——受信内部写路径、历史异常草稿/版本迁移、内部草稿只读 UI 与 L-11 幂等提升仍需继续。
>
> **状态更新（`5cea0fa3`、`41d09749`、`4606fcb6`，详见 §1.14、§1.17–§1.18）**：L-02 已完成角色允许的关系实例写入内核切片、工作台跨类型关系端点与角色合同无损往返，并修复新版本首次保存读回误判。**L-02 作为完整产品闭环仍未关闭**：页面/路径/数据服务对跨类型关系实例的消费与历史数据核对尚未实测；L-01 的完整类型键命名空间迁移仍在后续范围。
>
> **状态更新（`1606f1ac`、`d14ee7cc`，详见 §1.19）**：L-06 已接入类型发布前活跃应用消费者影响守卫，并修复真实库保留会话的 RLS 双作用域；本地真实应用实测破坏性发布被拒、纯展示变化可通过。固定版本的数据服务不因此阻断，映射运行/其他消费者尚未纳入，**L-06 仍未完整关闭**。
>
> **状态更新（L-01 后端切片，详见 §1.20）**：对象/关系实例键已升级为带类型/所有者的命名空间，历史 Neo4j 数据已在本地固定实例原子迁移并核对，平台语义 API 可按类型读回，宿主详情白名单已放行对应参数。旧键构建不兼容、无在线双写；生产流量切换及工作台同 ID 详情消歧仍未完成，**L-01 的存储/迁移/API 后端切片完成，完整产品闭环未宣称关闭**。
>
> **状态更新（L-01 工作台切片，详见 §1.21）**：对象详情/历史/路径预检、关系详情/参与者均从已发布目录解析并携带类型/所有者作用域，目录显式所有者可透传；本地真实页面已证明同对象 ID 跨类型分读、同 ID 历史修订属于所选类型、关系与参与者按类型读回。**L-01 本地后端与工作台闭环完成**；生产不兼容键切换与回滚演练仍未执行，未发布生产。
>
> **状态更新（L-06 映射消费者切片，详见 §1.22）**：发布/激活会离开旧 active 时，若存在仍为 `ready`、固定引用该旧版本的映射运行，则发布前阻断并返回 `PUBLISH_MAPPING_RUN_IN_USE`；排除真实探针轻量引用误当完整模型比对的缺陷后，本地真实 CSV 映射验证 ready 时阻断、应用后再发布成功。**L-06 已覆盖已发布活跃应用与待应用映射运行**；数据服务固定不可变版本，不因新版本发布失效，其他消费者与生产并发仍保留边界，未发布生产。

---

## 4. 仍需修改——P1：生命周期闭环缺口

| 编号 | 问题与代码证据 | 影响 / 建议 |
| --- | --- | --- |
| L-07 | **已保存草稿被 active 版本遮蔽，且内核没有“丢弃/删除草稿”命令**。`model-directory.ts` 的 `typeDirectoryRows` 每个 modelId 只保留 `published+active` 优先级最高的一行；`OntologyModelWorkspace` 行点击只打开这一行版本。`service.ts`/`controller.ts` 命令白名单无删除或丢弃草稿；`internal-model-writer.ts` 只处理内部草稿消耗。 | 对 active 1.0 保存 1.1 草稿后返回列表，只见“当前生效 1.0”，找不到 1.1，也没有“丢弃草稿”；草稿永久残留。建议类型行同时返回 `active` 与 `draft` 并可分别打开，界面显示“有草稿”徽标；新增受 CAS 与审计保护的软删除 `discardDraft`（只允许 draft、同步计数/列表/发布约束）。 |
| L-08 | **无类型级退役/弃用/归档状态机**。模型只有 `draft|published`，`lifecycle` 只是对象上自由文本标签且不进 typed core；现有“归档”是旧建模快照只读页，不是类型退役。 | 多个已发布类型无法下架；唯一可点的“删除对象”是 L-04 死路。建议类型状态 `active/deprecated/retired/archived`，退役前影响检查与迁移指引，退役后从默认 active/识别去向过滤、保留历史只读、对新实例/发布 fail-closed；术语上区分“旧建模归档”与“类型退役”。 |
| L-09 | **无产品化回滚入口与审计信息**。后端有 `activateModel`，但前端没有任何按钮/ `session` 方法调用；操作日志仅有 `operationId/principalId/digest/result`，无原因/时间/前后 active 指针；发布与回滚共用 `model:publish`。 | 用户无法从 UI 把历史版本恢复为当前生效；脚本可裸调命令却没有解释/审计。建议提供“从历史版本创建新草稿并重新发布”或显式的回滚流程，显示当前→目标差异与消费者影响、要求原因、记录操作者/时间/前后版本/operationId，并与发布权限分离或 maker-checker。 |
| L-10 | **版本对比组件未挂载且只比较 typed core**。`ModelVersionCompare.tsx` 全仓无 import/挂载，`version-compare.ts` 忽略 `sections`；已发布 type 的版本页没有任何“对比”入口。 | 用户只能看版本列表，无法审阅变更；即使挂载，只改动作/流程/绑定/规则的版本也显示无差异。建议版本页提供“对比当前/选择版本”，diff 覆盖 actions/flows/bindings/rules/identityRules/valueRules/semantics；对暂不支持的分区明确标注“仅核心相同，非完整相同”。 |
| L-11 | **识别采纳的“提升为正式版本”不是持久幂等事务**。`RecognitionToolPanel.tsx` 的 `publishDraft` 每次重试生成新 `operationId`，仅识别同内容 draft，不识别已发布成功的目标；响应丢失重试会递增发布重复版本（新类型路径则报版本已存在）。`pendingDraftMark` 仅组件内存，关闭面板即丢，promoted 标记失败警告消失，旧 `auto-*` 会再次成为 head。 | 网络抖动会造成重复版本或后续发布覆盖人工修改。建议服务端单一 `promoteDraft` 命令/持久状态机：稳定幂等键、发布后按内容 digest 认已成功、持久化 promotionPending 并在完成前阻塞同类型后续内部写入；不要靠组件内存维持警告/重试。 |
| L-12 | **前端把明确 HTTP 4xx 拒绝一律吞成 `unknown`，pending 可能永久锁死**。`http-ontology-kernel-service.ts` 的 `command()` 用 `catch { return unknown(...) }`，连 `request()` 已解析的 401/403/422/413 都变成 unknown；`workspace-state.send` 随即进入 pending 并冻结编辑/提交；`reconcile()` 查不到 marker 时只提示“操作标记尚未确认”，无解除入口。 | 在会话过期、权限被收回、请求被入口拒绝时，用户看到“提交结果尚未确认”并锁死，刷新会丢失未保存输入。建议仅网络/超时/未知 5xx 视为 unknown；带可靠 JSON `code/status` 的 4xx 必须 rejected 并显示具体原因；`reconcile` 确认无 marker 且可读模型未生效时允许解除 pending；补 401/403/422 回归。 |
| L-13 | **类型版本读取口径不统一**。`platform-service.ts` 的 `page` 对类型模型跨版本列实例后仅把 `item.model` 改成请求版本，不按请求类型版本裁剪 `values`（1.0 删除字段后 1.1 页仍返回旧字段）；`paths` 只筛 `relation.model.version===q.version`，1.0 创建关系在 1.1 路径查询丢失；`ObjectRecord/SourceRef` 无 `typeVersion` 写时溯源；`maxRelationsPerObject` 只统计相同写时模型版本。 | 升版后数据面/表/路径对同一事实的字段、关系与基数口径不一致，且无法判断对象按哪版类型写入。建议统一“按 typeId 读取 + 按请求类型版本投影”，保留不可覆盖的 `writtenTypeVersion` 溯源，page/table/detail/paths/基数统一按类型跨版本计算。 |
| L-14 | **ADR 0024 旧层级仍可从产品 API 使用**。`publishObjectRelease` 仍在宿主白名单与内核命令集中执行，会合成 `snapshot-*` 整模型版本并移动 active；`OntologyModelWorkspace` 仍读工作区 `activeModel()`，若非空就渲染旧整库 `ObjectTypeDirectory` 与旧“整库发布批次”视图、创建入口也回到旧模型。旧 `ObjectTypeDirectory`/整库发布批次模型视图与单类型叙述冲突。 | 旧客户端或脚本仍可能制造整库 snapshot 版本；遗留 workspace active 指针出现时落地页绕过新类型列表。建议在宿主/内核命令层关闭或限制旧 `publishObjectRelease` 为仅迁移运维工具，移除 workspace-active 落地分支与旧视图，统一只读类型目录，并补普通用户命令无法再生成整库 snapshot 的契约测试。 |

> **状态更新（`91f1ffbc`，详见 §1.2）**：L-12 已修——带 status/code 的确定 4xx 命令拒绝返回 rejected 并解除 pending，保留未保存输入；网络/超时/网关非结构化失败与 5xx 仍保持 unknown。

> **状态更新（`b4eed462`，详见 §1.4）**：L-11 已加幂等重试与未确认 promoted 标记的按账号持久化——发布响应丢失后重试识别已保存/已发布的同内容用户版本，只补标记不重复分配版本；未确认标记跨面板卸载/切换任务仍告警并阻塞新采纳，成功后清除。F-08 的保留前缀边界同时允许“内容不变、仅 promoted 标记”的合法消费写入，仍拒绝编辑/创建/发布/激活 auto-*。完整服务端提升状态机仍作为后续建议。

> **状态更新（`370a4f0a`，详见 §1.5）**：U-01 的关键窄屏问题已修——顶部栏换行不重叠、业务导航换行在 390px 内、9 个页签两行全部可见可点、单对象类型隐藏冗余对象树；桌面不变。首屏仍需向下滚动才看到页签，深度压缩属于后续版式优化。

> **状态更新（`032f007e`，详见 §1.12）**：U-05 单对象桌面侧栏收敛已落地（header 草稿箱、隐藏单对象树、定义区单列）；本地真实浏览器实测定义区宽 1023px、侧栏隐藏、header 草稿箱可打开。U-05 关键密度已改善，外层导航与多对象 legacy 深层压缩仍待优化。
>
> **状态更新（`f50c0b7c`，详见 §1.11）**：U-02 的节点名截断、外部端点技术 ID、关系计数口径三项已修；U-05 桌面三栏密度仍未处理。
>
> **状态更新（`c605ff70`，详见 §1.7）**：L-07 前半段已修——类型列表显示已保存内核草稿并提供「打开草稿」直达；摘要覆盖 active+draft；草稿丢弃/删除/多草稿审计仍未实现。
>
> **状态更新（`4f7691ec`，详见 §1.6）**：U-02 的关系端点/图谱右栏已改用业务名（未知 ID 才回退；节点文字截断仍在）；U-03 影响摘要主层已业务化并将原始码移入可展开技术详情；U-04 草稿按钮改为「查看草稿箱·未保存创建」并说明已保存草稿去「本体版本」页查看。
>
> **状态更新（`370a4f0a`，详见 §1.5）**：U-01 的关键窄屏问题已修——顶部栏换行不重叠、业务导航换行在 390px 内、9 个页签两行全部可见可点、单对象类型隐藏冗余对象树；桌面不变。首屏仍需向下滚动才看到页签，深度压缩属于后续版式优化。

## 5. 仍存在的 UI 问题（本轮未改动或只做部分缓解）

| 编号 | 真实页面现象与证据 | 建议 |
| --- | --- | --- |
| U-01 | **窄屏导航层级太深、对象页签被挤出可视区**。390×844 实测：`.moo-object-tabs` 的 9 个 tab 中最后 3 个「规则与取值 / 数据摘要 / 版本」矩形延伸到 x=514（视口仅 390），依赖无提示的横向滑动；底层业务导航 6 项也只在横向滚动容器里部分可见；外层侧栏（280px）+ 内层业务导航 + 对象侧栏（320px 高）使对象属性 tab 到页面 y≈1217 才出现，首屏几乎只能看到标题、按钮与对象树。证据：[mobile-10](<../../verification/ontology-lifecycle-ui-audit-20261215/agent-evidence/mobile-10-published-editor-initial.json>)、[mobile-11](<../../verification/ontology-lifecycle-ui-audit-20261215/agent-evidence/mobile-11-published-editor-tabs-visible.json>)、窄屏修复后截图 [after/06](<../../verification/ontology-lifecycle-ui-audit-20261215/screens/06-mobile-properties-with-composer-clearance.png>)。 | 移动端不应把三层导航都纵向堆叠：外层侧栏收抽屉；内层业务导航改下拉或可换行分段；对象树可折叠为“当前对象”卡片；对象页签改两行换行或下拉，并给出滚动提示；移动端默认直接显示主内容/页签。此项需要版式设计，不是一个小 CSS 补丁。 |
| U-02 | **本体图谱节点名截断且关系端点显示技术 ID**。真实页面中唯一节点标签显示「农业·农场 00…」，右侧“关系定义”写「农业·农场 0010 → ot-anchor-agr · 1:1」；关系计数区「本体关系 1 / 1 类 · 0 关系」而右侧关系定义 1，业务上容易被读成矛盾。证据截图 [remaining/01](<../../verification/ontology-lifecycle-ui-audit-20261215/remaining/01-graph-truncated-node-and-raw-target-id.png>)。 | 节点按可用宽度自适应/悬浮完整名，图谱右栏将目标解析成业务名/类型名（技术 ID 放次级或浮层）；把“关系类型 1 / 已发布关系实例 0”口径写清楚。 |
| U-03 | **版本页的“数据中心消费者影响摘要”直接把内部错误码、映射运行 UUID 和文件资产长散列铺在主阅读区**；例如 `NO_MAPPING_RUNS`、`APPLICATION_SCAN_UNAVAILABLE`、`38ba1b5a-…`、`a787cec…t.Q1NW`，在虚线大框里连续换行，重要结论（Breaking 0 项、分析范围）被淹没。证据截图 [remaining/02](<../../verification/ontology-lifecycle-ui-audit-20261215/remaining/02-version-impact-raw-codes-and-dense-layout.png>)，本地 `ot-mfg-0001` 版本页还展示大量影响消费者详情。 | 首要位置只显示业务结论与动作建议（是否可发布、需迁移/确认项），将错误码/UUID/散列收进可展开“技术详情”；长标识用省略号 + 复制/悬浮全文；空消费者状态用统一空态而不是多段免责声明。 |
| U-04 | **“查看草稿箱 0”在已保存内核草稿页面也显示 0，实际它只统计浏览器本地未保存的“本体创建草稿箱”**（`ObjectDraftInbox` 的标题是“本体创建草稿箱”，为 `MemoryObjectDraftStore` 的创建草稿），不是服务端已保存草稿。打开 `ot-acpt-202612101752` 已保存草稿时，按钮仍为「查看草稿箱 0」，而用户正处在已保存草稿上，语言上暗示“草稿丢了”。独立 UI 审查截图 `.local/ui-audit-agent/screens/desktop-41-draft-inbox-inspect.png` 与 `agent-evidence/desktop-41-draft-inbox-inspect.json` 记录该弹层为空创建草稿箱。 | 改名为「未保存的创建草稿（N）」或放次级入口；在对象树/工具栏单独展示服务器 `草稿 1.1` 计数/草稿入口；不要用一个“草稿箱 0”同时暗示两种不同存储。与 L-07 一并做。 |
| U-05 | **桌面端也偏拥挤**：1584px 视口中外层 HuntianOS 侧栏 280px + 内层业务导航 224px + 对象列表 230px + gap 后，定义面板正文实际约 658–780px；9 个页签需要一行排开，属性表与影响摘要大量信息被压缩换行。独立资深 UI 审查的 `desktop-all-tabs-summary.json` 显示概览/属性等 tab 下每屏多个内容块被对话卡遮挡（对话框遮挡已在 F-06 缓解）；多版本目录卡、统计数据和正文标题层级也偏弱。证据：[desktop-all-tabs-summary.json](<../../verification/ontology-lifecycle-ui-audit-20261215/agent-evidence/desktop-all-tabs-summary.json>)。 | 评估把“内层业务导航”折叠为图标/上下文菜单或合并入外层侧栏，对象树在已选中单类型时可收起；统一卡片、区块标题、标签和表格行高；宽屏优先给定义/版本页面更多横向空间。属于版式重构，建议出原型后统一做，不要继续零散加 padding。 |

---

## 6. 建议的下阶段顺序（先功能、后版式）

1. **P0 数据与发布安全（先阻断不可逆损坏）**：L-01 的后端类型键命名空间/历史迁移与工作台按类型读取已在本地完成闭环，后续补生产停写切换与回滚剧本；L-04 单类型后端不变量与删除锁定；L-05 保留 `auto-*` 前缀/内部草稿提升隔离；L-03 发布基线 CAS；L-06 消费者守卫已覆盖活跃应用与待应用映射运行，其余固定版本/长期运行消费者仍需按范围评估。
2. **P0 关系闭环**：L-02 跨类型关系编辑、实例校验、完整角色/关系属性投影与版本跨读。
3. **P1 生命周期闭环**：L-07 草稿可见/丢弃；L-08 退役/弃用；L-09 回滚/审计；L-10 版本对比入口；L-11 识别提升持久幂等；L-12 HTTP 已知 4xx 不进入 unknown 死锁；L-13 跨版本读取口径；L-14 关闭旧 snapshot/workspace fallback。
4. **UI**：U-01 移动端导航与 9 个页签重排（最影响窄屏可用性）；U-04 草稿术语和入口统一；U-02 图谱标签/端点名；U-03 影响摘要分层展示；U-05 桌面三栏信息架构与组件统一。本轮已修的 F-04~F-06 可先保留，不建议用更多 CSS 局部补丁掩盖结构性拥挤。

---

## 7. 交付证据索引

- 目录：`verification/ontology-lifecycle-ui-audit-20261215/`
  - `verified-after.json`：类型限定版本历史（2 个版本、分页属该类型）、本地真实浏览器样式/数据摘要（v1.1 已发布、100 条、数据修订 1687）。
  - `composer-clearance-verified.json`：1584×949 与 390×844 下工作台底边与对话卡顶边、裁剪后交互遮挡计数 0。
  - `before/`：修复前实际截图（原生分页按钮、属性表被遮挡、远页类型版本为空、误报数据摘要、窄屏工作台）。
  - `screens/`：修复后本地实际截图（分页、版本目录、数据摘要、清晰无遮挡的桌面/窄屏布局）。
  - `remaining/`：仍待修的图谱截断/原始 endpoint ID、影响摘要原始错误码/密集版式截图。
  - `agent-evidence/`：独立 UI 审查保存的 DOM 度量 JSON（desktop-all-tabs-summary、mobile-10/11、desktop-pagination、desktop-41 草稿箱）。
  - `p1-l02-cross-type-workbench-local-ui.json`、`screens/19`–`22` 及 `remaining/l02-readback-error-before-fix.png`：跨类型关系工作台表单、发布只读、1.2 首次保存确认/读回误判对照、干净重建后重开已保存草稿；README 末尾记修复提交与边界。
- 交付代码：
  - `3ef8f90d` `fix(ontology): make version history and data summary type-scoped`
  - `12c557d9` `fix(workbench): style ontology directory controls and reserve composer space`
- 相关旧记录：`docs/development/2026-12-15-ontology-lifecycle-review-remediation.md`、`docs/adr/` ADR 0024、`docs/api/2026-10-30-semantic-service-contract.md`。

## 8. 边界声明

- 以上“已修”结论只来自本地固定实例真实浏览器 + 本地测试，**尚未发布生产**；线上版本仍是 `c1c616da`（发布补丁前需按正常发布流程与生产浏览器复核再确认）。
- L-01~L-14 多数先由独立代码审查与纯函数/内存内核验证得出；此后 L-01 类型键迁移与工作台读取、L-02 工作台跨类型关系、L-06 活跃应用与待应用映射运行守卫已补本地真库/真实页面验证（见 §1.17–§1.22），其余项目仍按各自章节的边界理解，不应把本地验证写成“线上已发生事故”或“生产已放行”。
- UI 问题 U-01~U-05 来自真实页面与独立 UI 审查；F-06 采用的预留视角机制依赖宿主 CSS 变量 `--metaontoos-composer-clearance`，升级官方 DSH 后需要回归该变量仍存在且语义一致。
- 本地固定实例当前仍运行在 `http://127.0.0.1:3103`（Docker Desktop 于本次复验启动）；本轮仅改代码、文档与验证证据，未修改生产数据。P0 探针均为应被拒绝的公开命令，已核对类型修订/digest 未变、探针自动版本不存在。发布基线 E2E 探针在**本地**创建了一次性类型 `ot-p3-baseline-probe-20261215`（active 1.2 + 草稿 1.1 留存；生产无此数据）。
- 追加提交：`33ef65ed` `fix(ontology): protect publication with persisted draft baseline`；[p1-publish-baseline-local-api.json](<../../verification/ontology-lifecycle-ui-audit-20261215/p1-publish-baseline-local-api.json>)。
- 追加提交与证据：`5cea0fa3` `feat(kernel): allow cross-type and cross-version relation participants`；`3e4817ff` `feat(workbench): explain object and relation type conflicts in business language`；回归 `node --test frontend/packages/workbench/tests/model-workspace-components.test.mjs`。
- 追加提交与证据：`5cea0fa3` `feat(kernel): allow cross-type and cross-version relation participants`；回归 `npx tsx --test backend/tests/ontology-kernel-service.test.ts`。
- 追加提交与证据：`b4875928` `fix(kernel): reject auto-* versions at the direct publish endpoint`；回归 `npx tsx --test backend/tests/ontology-kernel-platform-service.test.ts`。
- 追加提交与证据：`032f007e` `fix(workbench): reclaim the redundant sidebar for single-object type models`；组件回归 `node --test frontend/packages/workbench/tests/model-workspace-editor.test.mjs`（真实浏览器实拍待运行时启动完成）。
- 追加提交与证据：`f50c0b7c` `fix(workbench): show ordinary object names in full on the ontology graph`；[p1-graph-label-local.json](<../../verification/ontology-lifecycle-ui-audit-20261215/p1-graph-label-local.json>)、[screens/16](<../../verification/ontology-lifecycle-ui-audit-20261215/screens/16-graph-full-label-after.png>)。
- 追加提交与证据：`e3963d1a` `fix(kernel): block relation type removal while instances still exist`；回归 `npx tsx --test backend/tests/ontology-type-publish-guard.test.ts backend/tests/ontology-kernel-platform-service.test.ts`（23/23）。
- 追加提交与证据：`92b34d32` `fix(kernel): enforce type publish baseline on direct publish endpoint`；回归 `npx tsx --test backend/tests/ontology-kernel-platform-service.test.ts`。
- 追加提交与证据：`7622b123` `fix(kernel): block type publication that would orphan existing instance data`；回归 `npx tsx --test backend/tests/ontology-type-publish-guard.test.ts backend/tests/ontology-kernel-platform-service.test.ts`。
- 追加提交与证据：`fbb794b4` `fix(kernel): reject silent object and relation type switches on id reuse`；回归 `npx tsx --test backend/tests/ontology-kernel-service.test.ts`。
- 追加提交与证据：`c605ff70` `fix(workbench): surface saved kernel drafts on the object type landing`；[p1-saved-draft-visibility-local.json](<../../verification/ontology-lifecycle-ui-audit-20261215/p1-saved-draft-visibility-local.json>)、[screens/14](<../../verification/ontology-lifecycle-ui-audit-20261215/screens/14-landing-saved-draft-visible-after.png>)、[screens/15](<../../verification/ontology-lifecycle-ui-audit-20261215/screens/15-opened-saved-draft-after.png>)。
- 追加提交与证据：`4f7691ec` `fix(workbench): present relation endpoints, impact findings and draft inbox in business language`；[p1-ui-readability-local.json](<../../verification/ontology-lifecycle-ui-audit-20261215/p1-ui-readability-local.json>)、[screens/12](<../../verification/ontology-lifecycle-ui-audit-20261215/screens/12-relations-business-names-after.png>)、[screens/12b](<../../verification/ontology-lifecycle-ui-audit-20261215/screens/12b-graph-relations-business-names-after.png>)、[screens/13](<../../verification/ontology-lifecycle-ui-audit-20261215/screens/13-impact-human-summary-after.png>)。
- 追加提交与证据：`370a4f0a` `fix(workbench): wrap narrow ontology tabs and compact single-object layout`；[p1-mobile-responsive-local-ui.json](<../../verification/ontology-lifecycle-ui-audit-20261215/p1-mobile-responsive-local-ui.json>)、[screens/09](<../../verification/ontology-lifecycle-ui-audit-20261215/screens/09-mobile-workbench-after-responsive-fix.png>)、[screens/10](<../../verification/ontology-lifecycle-ui-audit-20261215/screens/10-mobile-tabs-all-visible-after-fix.png>)、[screens/11](<../../verification/ontology-lifecycle-ui-audit-20261215/screens/11-mobile-version-tab-selected-after-fix.png>)。
- 追加提交与证据：`b4eed462` `fix(recognition): make adoption promotion retries idempotent and recoverable`；[p1-recognition-retry-local-ui-smoke.json](<../../verification/ontology-lifecycle-ui-audit-20261215/p1-recognition-retry-local-ui-smoke.json>)、[screens/08](<../../verification/ontology-lifecycle-ui-audit-20261215/screens/08-recognition-panel-after-retry-fix.png>)。
- 追加提交与证据：`91f1ffbc` `fix(workbench): unlock editor on definitive HTTP command refusals`；[p1-definite-rejection-local-probe.json](<../../verification/ontology-lifecycle-ui-audit-20261215/p1-definite-rejection-local-probe.json>)。
- 追加提交与证据：`a29ff3e9` `fix(ontology): lock sole type object and reserve internal version channel`；[p0-guards-local-api.json](<../../verification/ontology-lifecycle-ui-audit-20261215/p0-guards-local-api.json>)、[p0-delete-lock-local-ui.json](<../../verification/ontology-lifecycle-ui-audit-20261215/p0-delete-lock-local-ui.json>)、[screens/07](<../../verification/ontology-lifecycle-ui-audit-20261215/screens/07-saved-draft-delete-locked.png>)。
- 追加提交与证据：`41d09749` `feat(workbench): preserve cross-type relation contracts in editor`；工作台跨类型关系定义、角色合同无损往返，回归 `node --test frontend/packages/workbench/tests/model-workspace-editor.test.mjs frontend/packages/workbench/tests/ontology-workbench-projection.test.mjs`（24/24）。
- 追加提交与证据：`4606fcb6` `fix(workbench): acknowledge server publication baseline on saved draft readback`；修复 F-24 新版本首次保存读回误判，回归 `node --test frontend/packages/workbench/tests/model-workspace-state.test.mjs`（22/22）；[p1-l02-cross-type-workbench-local-ui.json](<../../verification/ontology-lifecycle-ui-audit-20261215/p1-l02-cross-type-workbench-local-ui.json>)、`screens/19`–`22` 与 `remaining/l02-readback-error-before-fix.png`，README 末尾注明真实页面与干净重建验证边界。
- 本地探针留存：本轮真实页面验证在**本地固定实例**创建了 `ot-l02-ui-a-20261216`（已发布 active 1.1 + 已保存草稿 1.2）与 `ot-l02-ui-b-20261216`（1.0），与更早的 `ot-p3-baseline-probe-20261215` 一样只存在本地开发库；生产未触碰、未发布。L-02 的登记范围仍是内核/工作台定义切片（跨类型实例消费与历史核对未全量实测），不把关系定义与详情验证写成关系全链路闭环。
- 追加提交与证据：`1606f1ac` `fix(ontology): guard publication against breaking live applications`、`d14ee7cc` `fix(application): scope publication consumer probe with operator RLS`；修复并实拍本地活跃应用守卫，回归定向 **23/23**；证据 [l06-publish-consumer-guard-local-e2e.json](<../../verification/ontology-lifecycle-ui-audit-20261215/l06-publish-consumer-guard-local-e2e.json>)。本地验证同时改写了本地工作区的 `local-ontology`（保留 2.0 active、2.1 历史已发布、2.2 被拒草稿、2.3 兼容已发布）和本地应用的绑定/修订，仅为本地开发数据，不代表生产状态；L-06 仅关闭活跃应用这一切片，不代表完整消费者守卫已闭环。
- L-01 证据：[l01-type-key-migration-local.json](<../../verification/ontology-lifecycle-ui-audit-20261215/l01-type-key-migration-local.json>)、[l01-type-key-runtime-check.json](<../../verification/ontology-lifecycle-ui-audit-20261215/l01-type-key-runtime-check.json>)、[l01-workbench-same-id-local-ui.json](<../../verification/ontology-lifecycle-ui-audit-20261215/l01-workbench-same-id-local-ui.json>)、[l01-workbench-relation-scope-local-ui.json](<../../verification/ontology-lifecycle-ui-audit-20261215/l01-workbench-relation-scope-local-ui.json>)；迁移工具 `npm run migrate:ontology:type-keys --prefix backend -- --dry-run --api-config=<config> --report=<report>`，apply/rollback 需显式备份参数；本地迁移 10,012 个节点，语义 API 按类型读回 200、错误类型/所有者 404；真实工作台同 ID 分读与关系/参与者类型化读取见 §1.21。生产停写切换与回滚演练未验证。
- L-01 本地开发库留存：已完成不兼容类型键迁移；仍运行在本地固定实例，迁移备份仅保存在被忽略的本地目录。生产库未读取、未迁移、未发布；本机未验证在线切换、旧写者并发或回滚演练。
- L-06 映射消费者切片证据：[l06-mapping-consumer-guard-local-e2e.json](<../../verification/ontology-lifecycle-ui-audit-20261215/l06-mapping-consumer-guard-local-e2e.json>)；修复非法载荷误当完整模型比对及新增就绪运行守卫，真实本地 CSV 映射 8/8 项通过。本地探针 `ot-l06-mapguard-mxqk91bk`（1.1 active/published 与 100 条验收对象）、`ot-l06-mapguard-mxqk7bvd`（1.0 active、1.1 draft、一次正常版本冲突运行）与为 `local-ontology` 保留的待应用运行仅存在于本地开发库；未发布生产。数据服务固定不可变版本不阻断，其他消费者仍未纳入此切片。
- L-06 映射消费者切片最终本地门禁（提交 `4e51dd71`）：`npm run typecheck --prefix backend` 退出码 0；定向后端回归 **38/38**（命令见 §1.22）；`npm test --prefix frontend` **871/871** 通过；`npm run build --prefix frontend` 退出码 0；`npm run typecheck --prefix integrations/dsh-workbench` 退出码 0；`node scripts/quality-gate.mjs` **29/29** 通过。未运行生产发布，真实一次性库 CI 与生产并发验证仍未执行。
