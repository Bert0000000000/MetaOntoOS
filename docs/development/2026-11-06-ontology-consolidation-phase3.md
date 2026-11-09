# 本体中心收敛 Phase 3 开发记录（2026-11-06，进行中）

**分支：** `feat/ontology-consolidation-p1`
**依据：** [Phase 1–4 计划](../superpowers/plans/2026-11-05-ontology-consolidation-phase1-4.md) §5 · [Phase 1 记录](2026-11-05-ontology-consolidation-phase1.md) · [Phase 2 记录](2026-11-06-ontology-consolidation-phase2.md)

本记录覆盖 Phase 3 已完成的前几批：**入口/深链接收敛、工作台内识别只读审核与采纳、数据中心只读对象预览、单一入口**；数据中心影响摘要契约、`link-existing`、图表实例数据契约、采纳写路径浏览器走查仍未完成（见 §3）。

## 1 已完成

### 1.1 图表对象深链接进入唯一内核工作台（commit `90b51767`）

- `#ontology-object=<objectId>` 不再路由到旧建模页：`OntologyCenterPage` 解析哈希并作为 `initialObjectId` 传给 `OntologyModelWorkspace` → `OntologyWorkbenchEditor`（对象类型目录选中该对象）；哈希变化时用 `key` 安全重挂载，会话由 `session` 保持。
- `#ontology-archive=<...>` 仍只读归档；无 archive 元素时不会出现空白中心。
- `#ontology-recognition=` 在识别面板落地前**保留 legacy 回退**（Phase 3 后续替换为工作台识别面板）。
- 图表工具改读内核后 `bound-data.test.ts` 伪内核服务更新为真实内核目录/版本响应，回归修复（13/13，与 object-query 合并 21/21）。
- 测试：`model-workspace-components.test.mjs` 17/17；workbench 686/686；host/workbench typecheck 0。

### 1.2 数据中心业务对象深链接（commit `b54f4ffe`）

- 新增精确哈希契约 `#data-object=<objectId>`（`businessObjectHash/FromHash`，仅 `[A-Za-z0-9_-]{1,160}`，拒绝 query/多余片段/路径注入）；`agent-chart-navigation.mjs` 将其导航到 DATA 面板，`#ontology-object=` 仍导航到 ONTO 面板，点击拦截规则不变。
- `PlatformData` 监听 hashchange → `DataCenterPage initialObject` → 打开“业务对象”页签 → `SemanticDataExplorer initialObject`：
  - 只在内核**已发布模型目录**（含 active 标记）中解析；优先匹配指定 modelId/version，否则 active，再否则首个已发布模型；
  - 先用 `model:read` 读对象，校验对象 model（id/version/digest）与目录一致后才切到该类型列表并打开只读详情；模型不一致/对象不可读显示明确错误，不猜测、不回退旧 PG；
  - 深层链接只触发一次（identity/owner 隔离），切换账号不会串数据。
- 测试：新增 semantic 深链接用例（命中 + 模型不一致报错）→ `semantic-components.test.mjs` **19/19**；agent-chart 契约/导航用例 7/7；workbench **688/688**；host **585 pass / 1 skip**；host/workbench typecheck 0。

### 1.3 工作台内只读识别候选审核（commit `39758a1d`）

- 新增 `features/ontology/kernel/workbench/RecognitionToolPanel.tsx`：只经 `RecognitionService.list/get` 读取，呈现任务状态、文件（格式/解析器/工作表/警告）、三类候选（对象/关系/语义口径）、推断依据、待确认问题、来源证据（表格/文本位置、证据类型、引用原文）；支持指定 taskId 详情与任务列表选择、错误提示+重试、无服务/无任务明确空态；**零写控件**，页脚明确“采纳写路径待内核命令接入”。
- `#ontology-recognition=<taskId>` → 唯一本体工作台内打开面板（不再回退 legacy）；`#ontology-recognition`（无 id）→ 列表态；关闭清 hash 回到工作台。面板状态由 `OntologyModelWorkspace` 持有，**未打开模型版本时深链接也可用**；落地页与编辑器“上传文档识别”入口均接到面板；`client.tsx` 传入 `currentServices.recognition`。
- 关键边界（如实标注，非实现缺陷）：现有 `RecognitionService.adopt` 返回 legacy `OntologySnapshot` 并直写 PG 建模草稿，属 D7 过渡偏差；正确采纳路径需新增内核 adoption-plan/`adoptRecognitionCandidates` 命令（candidateId+decision+expectedRevision/modelRevision → 内部模型变更意图 → 内核 draft → 显式发布），本轮未做。
- 测试：新增 `recognition-tool-panel.test.mjs` 7 例（真实契约形状渲染、只读边界、列表选择、无服务空态、读取失败重试、入口开关、深链接未开模型也可用、center 路由不再 legacy）；workbench 全量 **695/695**（688+7），host/workbench typecheck 0，host 586 pass/1 skip。

### 1.4 数据中心只读对象预览接入工作台（commit `ec47ba1f`）

- 新增 `features/data/OntologyObjectDataPreview.tsx`：对象“数据预览”页签从“未接入占位”升级为真实只读视图——定义来自本体中心当前打开的内核版本（`modelId/version` 由编辑器 key 提供），实例/来源来自数据中心语义契约 `SemanticDataService.objects`（已发布模型+对象类型，pageSize 5 有界）；明确空态（暂无实例/尚未发布/服务未接入/读取失败），**不显示伪造 0**、没有任何写入口。
- 工作台/对象目录接线：`dataPreview` 支持 `ReactNode | (context:{modelId,version,objectId})=>ReactNode`；`ObjectDirectoryPage` 在数据页签用当前选中对象生成上下文；`client.tsx` 用 `currentServices.semantic` 注入真实预览并保留“打开数据中心 · 业务对象”跳转。
- 测试：新增 `ontology-data-preview.test.mjs` 5 例（有界字段/只读、空实例不伪造、未发布/无权限明确、无服务/无对象上下文的边界、账号切换丢弃迟到响应）；workbench 全量 **700/700**。

### 1.5 识别候选采纳内核命令契约（commit `ea2f58bb`）

- 后端新增单条命令 `adoptRecognitionCandidates`（不做两段式 adoption-plan：跨存储仅 PG outbox→内核 draft 一步，D7 边界无法放进内核事务，多加只读往返不消除边界）：payload `{modelId,taskId,expectedModelRevision,candidates[{candidateId,decision:'adopt'|'skip',mode?:'create'|'link-existing'}]}`；权限 **model:write**（发布仍 model:publish）；幂等由执行器按 operationId 负责；未配置执行器 → `RECOGNITION_ADOPTION_UNAVAILABLE`（不回退 legacy）。
- 执行器接口 `RecognitionAdoptionExecutor` 保留为注入点：服务端读取识别候选、生成模型变更、写 PG outbox/auto-* 意图，不写内核图、不直接发布；回执 `{kind,entityId:taskId,revision:<internal outbox revision>}`。
- 前端只做契约类型与命令预检/回执校验（`contracts/ontology-kernel.ts`、`model-contract-validation.ts`）；宿主 `semantic-api-host.mjs` 白名单 + 回执规则（entityId=taskId、内部 revision，不走 expectedRevision+1）。
- 测试：`ontology-kernel-adoption.test.ts` **8/8**（model:write-only、不 publish、未接线拒绝、非法 payload 不触达执行器、同 operationId 同回执、FORBIDDEN、controller envelope、前端预检/回执、PlatformKernelService 注入）；内核回归 39/39、宿主 semantic-api 21/21、前端 kernel 契约 15/15。
- **未完成**：生产执行器（task-14 进行中）与前端采纳确认流（task-12，依赖 task-14 契约/UI）；后端命令目前明确拒绝 `RECOGNITION_ADOPTION_UNAVAILABLE` 直到执行器接线。

### 1.6 Phase 3 隔离环境浏览器补证（task-13，2026-11-06）

- 复用隔离 E2E harness（一次性 PG + 隔离 Neo4j namespace + 隔离后端/官方 dsh + loopback GoTrue fixture；固定实例零写零重启；构建快照含当时工作树并行未提交改动，报告已标注）。
- **8/8 PASS**：①隔离平台 fixture 登录；②工作台内识别候选审核面板出现（只读声明、**0 个写控件**、legacy tab/工作区不可见、真实后端空态“暂无可审核的识别任务”）；③`#ontology-recognition` 无 taskId → 工作台内列表态、本体模型页保持激活、不落 legacy；④`#ontology-recognition=<id>` → 详情读取态/明确错误态（预期 404 空任务），不落 legacy；⑤`#data-object=partner` → 数据中心业务对象页（明确 `OBJECT_NOT_READABLE` 空态 + 已发布模型/对象类型，不是空白/旧页）；⑥`#ontology-object=partner` → 唯一本体工作台；⑦`#ontology-archive` → 只读归档（冻结说明 + 归档摘要/导出说明，无写入口）；⑧`pageErrors=[]`，仅 1 条预期内 404。
- 证据：[phase3-browser-report.md](../verification/2026-11-06-ontology-consolidation-e2e/phase3-browser-report.md)、`phase3-report.json`、`phase3-e2e-summary.json`、截图 `phase3-01..07`。
- 未验证边界：识别任务为空（真实候选/证据详情 UI 未跑）；`#data-object=` 用不存在对象验证空态（真实对象加载未跑）；采纳写路径按设计未提供（依赖内核 adoption 命令，task-11 契约/执行器进行中）；认证为 loopback fixture（本机等价，不代表企业 SSO）。

### 1.7 识别候选采纳前端显式确认流（commit `1eedf810`）

- `RecognitionToolPanel` 在只读展示上新增受控采纳：候选逐个勾选（未选=skip）→ “核对采纳变更”仅在 有识别服务+内核服务+active published 模型+非 pending/非 FORBIDDEN 且 N>0 时可用 → Modal 展示目标模型/当前已发布修订/将写入内部 `auto-*` draft（不发布）/逐条 decision/skip 数 → 确认后发 `adoptRecognitionCandidates` 内核命令（expectedRevision=active revision、expectedModelRevision=active revision、本地 `prepareModelCommand` 预检、operationId 幂等）。
- 回执：committed → “已写入内核 draft（内部修订 N），需在对象目录保存/发布路径确认”；unknown → 冻结原命令 + `kernel.operation` 核对（绝不重发）；rejected/conflict → 中文提示并保留选择；FORBIDDEN 禁用后续写入并说明无 model:write。**从不调用 legacy `RecognitionService.adopt`**；无服务/无内核/无 active 模型均明确禁用原因。
- 测试：新增 `recognition-adoption.test.mjs` 8 例（未选/未确认前 0 写、payload 精确断言且 legacy adopt 未调用、取消保留、unknown 同 operationId 核对不重发、marker 缺失保留 pending、FORBIDDEN/conflict 保留、无内核/无 active 禁用），workbench **708/708**。
- 未验证边界：真实写库依赖后端 executor 装配（task-14 进行中）；未提供 `mode:'link-existing'` 关联已有对象 UI（建议后续单列）；内部 auto-* draft 需用户在保存/发布路径确认（提示已给）。

### 1.8 识别采纳生产执行器（commit `1165b2f3`）

- `backend/src/recognition/kernel-adoption.ts`（新增）`RecognitionKernelAdoption implements RecognitionAdoptionExecutor`：先用**只读**内核权威判定（`getActiveModel`→`getModel`）：无 active/published → `MODEL_NOT_ACTIVE`；`expectedModelRevision` 不是 active 记录修订 → `REVISION_CONFLICT`（带 actualRevision）；跨工作区/未配置内核 → `MODEL_NOT_ACTIVE`；识别侧 DomainError 映射 `CANDIDATE_NOT_FOUND`/`INVALID_CANDIDATE`/`TASK_STATE`/`OPERATION_CONFLICT`。整个执行器不写图、不 publish。
- `backend/src/recognition/repository.ts` 新增 `adoptForKernel(operationId,payload)`：服务端按 `FOR UPDATE` 读任务、服务端读取候选定义（不信任客户端内容）；`adopt` decision 转为 legacy `RecognitionAdoptionInput` 选择（skip 跳过），复用纯函数 `adoptRecognitionCandidates`+`captureLocalSources`+`ensureFileBindings`，经 `persistRecognitionModel` 写 PG outbox → `auto-*` 内部 draft；operationId 作为 `recognition_adoptions.request_id`（INSERT-only 唯一键）实现幂等，重放先命中 marker 返回同一 snapshot revision；任务 workflow 推进到 completed（legacy 语义）。
- `backend/src/app.ts`：`createApp` 构造真实 executor（独立系统级 `OntologyRepository` + `Neo4jKernelStore`，非浏览器授权路径）注入 `PlatformKernelService` 第 5 参并在 shutdown 关闭；权限仍 `model:write`，既有命令语义不变。
- 证据：单元 `recognition-kernel-adoption.test.ts` **5/5**（成功只调一次 outbox、图写标记全 false；无 active/draft-only/跨工作区→MODEL_NOT_ACTIVE；过期 revision→REVISION_CONFLICT；错误码翻译；命令回执只要求 model:write）；隔离 `recognition-kernel-adoption-channel.test.ts` **4/4**（scratch-db2 + 隔离 namespace：种子 active v22 含 sections → adopt → PG outbox applied、reconcile inSync、**唯一 `auto-1` draft rev1**、`sections.source.working.objects` 含采纳对象、active 仍 v22（未发布）→ 同 operationId 重放同回执/intent 数仍 1/draft 修订不变 → 显式 `publishModel` 后 active 切 auto-1，`PlatformKernelService.catalog` active=true/objectTypes=2（digest `92cab39b…`））；`api.test` 2/2、backend typecheck 0。
- 未完成/边界：`link-existing` decision 在 v1 被拒绝（`INVALID_CANDIDATE`，payload 未携带已核对目标/来源绑定，待契约扩展与前端目标选择器）；legacy `POST /api/ontology/recognition/tasks/:id/adopt` 保留待 Phase 4 移除（新路径不调用）；采纳写路径**浏览器**端到端未跑（隔离服务层证据已覆盖 outbox→draft→显式发布）。

### 1.9 单一入口：移除 legacy tab（commit `a004b5f4`）

- `OntologyCenterPage` 删除「本体模型 / 既有建模」双 tab 与 legacy 懒挂载：唯一内核本体工作台是唯一创作入口；`legacy` prop 与 `OntologyPage` 在宿主中的挂载/import 同步移除。
- 旧数据只能通过显式 `#ontology-archive` 打开只读归档；归档区新增“返回本体工作台”按钮，返回时清除 archive hash（刷新不会重新进入归档）。深链接 `#ontology-object=`、`#ontology-recognition=`、`#data-object=` 全部落新入口（识别/对象进工作台、data-object 进数据中心）。
- 测试更新（`model-workspace-components.test.mjs` 17/17）：断言不存在「既有建模」tab/legacy 工作区、无 archive 元素时 hash 不产生空白中心、archive→返回→对象深链接链路；workbench 全量 **708/708**、host **587 pass / 1 skip / 0 fail**、host/workbench typecheck 0。
- 退役范围说明：`OntologyPage.tsx` 及旧 service/写 API 文件仍在仓库、未删（Phase 4 §6.1 的 33+17 清单清理），但已无产品入口/宿主挂载；旧写 API 仍由 `legacyModeling.mode` 控制（默认 writable，Phase 4 改 retired）。
- **隔离浏览器回归（task-15，7/7 PASS）**：默认唯一工作台（legacy tab 按钮/工作区/旧导航均为 0）；`#ontology-object=` 进工作台且对象可见；`#ontology-recognition` 进工作台识别面板（只读 0 写控件）；`#data-object=` 进数据中心业务对象页（明确空态）；`#ontology-archive` 只读归档 → “返回本体工作台”清 hash 回工作台，刷新不重开；pageErrors/consoleErrors/failedResponses 全空、legacy 文本违规 0。证据 [phase3-single-entry-report.md](../verification/2026-11-06-ontology-consolidation-e2e/phase3-single-entry-report.md) + `phase3-single-01..08`。
- **回归中发现并修复**：宿主 `agent-chart-navigation.mjs` 只把 `#ontology-object=`/`#data-object=` 路由到面板，未把 `#ontology-archive` 路由回 ONTO；在 DATA 面板后切 archive 不显示归档。已加 `legacyArchiveHash`（含 `?`/`#` 后缀）→ ONTO 面板并补 host 测试（commit `63154e51`）。

### 1.10 深链接指向已归档对象类型的提示（commit `25a87a62`）

- `#ontology-object=<id>` 的目标对象类型不在当前打开模型版本时，工作台显示明确提示（“深层链接对象「…」不在当前模型版本（modelId / version）中，可能已归档或版本已切换；请从左下对象树选择当前对象”），不再静默回退到第一个对象/空目录；用户选择当前对象后提示清除。
- 测试：`model-workspace-editor.test.mjs` 新增 case（缺失对象提示 + 选择后清除），13/13 pass。

### 1.11 图表实例工具切数据中心语义契约（commit `384424c9`）

- `metaontoos_object_instances` 从 legacy `POST /api/ontology/modeling/preview` 改读 `GET /api/data/semantic/objects?modelId=<active>&version=<active>&typeId=<objectId>&page=1&pageSize=1`（直连后端，沿用宿主令牌+同源+会话 cookie，无身份头）：输出 `objectId/name/key/status/message/bindings/data` 兼容，`data.totalRows` 为契约可读实例总数（空态 0、失败 null，不伪造），新增 `instances` 分页/数据修订与 `filesAvailable:false` 明确“文件明细不在该契约”；`provenance.instances='data-center:semantic-object-contract'`；错误分类覆盖未配置/权限/模型不匹配/响应非法，**测试显式断言 legacy preview 请求数=0，绝不回退**。
- 测试：`metaontoos-chart-host.test.mjs` 20/20；宿主全量 **554 pass / 1 skip / 0 fail**（拆分/重写后测试数减少）；host/backend typecheck 0。
- 剩余：浏览器图表抽屉“数据实例”区仍走 legacy `preview`（依赖 sources/localData/文件行证据，语义契约不含这些；需 UI+契约二次设计），`/api/ontology/modeling/preview` 现仅剩该抽屉消费，保留在 Phase 4 关停清单。
- `dataCenterImpact` 评估：现有 `GET /api/data/assets/:id/impact` 严格 per-asset（强制 asset/dataset id，只扫该资产 mapping_runs≤201 + otherRuns≤50），**无法低成本从内核模型版本推导 BREAKING 清单**；需新只读契约（建议 `POST /api/data/impact/model` body `{modelId,version,candidateDefinition?}`，扫描 workspace 内 plan.model=目标的 mapping_runs、输出 breaking/additive/consumers/incomplete，有界+truncated）。候选定义来源、跨资产扫描上限、应用消费者扫描、权限口径待 Lead/用户决策；本轮**未实现、不伪造数字**。

### 1.12 采纳写路径浏览器端到端 + 两处真实缺陷修复（2026-11-06）

- **浏览器链路（task-17，隔离环境真实 Playwright，4/4 PASS）**：种子识别任务/候选 → 工作台识别面板列出任务与候选 → 勾选 → 核对采纳变更 Modal → 确认 → 命令 200 committed → 成功提示“已写入内核 draft（内部修订 1）”；截图 `phase3-adoption-01..04`。
- **缺陷 1（面板找 active 模型）**：`RecognitionToolPanel` 用 `kernel.models({page:1,pageSize:100})`，而契约 pageSize 上限 50 → “模型目录参数无效”、候选勾选框不渲染。修复（`4a091f0e`）：有界分页 pageSize=50、最多 10 页查找 active；回归测试覆盖第 2 页 active 与请求参数。
- **缺陷 2（命令先于镜像完成）**：命令 committed 时只写了 PG outbox intent，未同步 flush 到内核 `auto-*` draft；`model_sync_intents` 仍 pending、kernel draftCount=0，UI“已写入内核 draft”与事实不符。修复（`897224bd`）：executor 在返回 receipt 前等待 `flushModelSync()`；flush 失败拒绝 `SEMANTIC_UNAVAILABLE`（同 operationId 可重试，intent 不丢）；单测 6/6。
- **修复后内核证据（`phase3-adoption-kernel.json`）**：outbox intent `status=applied`+`applied_at`；隔离 namespace 唯一 `auto-1` draft rev1（34 objectTypes、sections `[source,snapshot]`、候选在 typed core 与 sections 中）；active 仍 v22（不发布）；同 operationId 重放同 receipt、draft 不变；显式 `publishModel` 后 active=auto-1、catalog active=true。
- 未验证边界：认证为 loopback fixture（本机等价）；种子候选为单对象候选（关系/语义候选采纳未跑）；`link-existing` 仍拒绝（待契约扩展）。

### 1.13 模型级只读影响摘要（commit `35469dc8`）

- **契约**：`POST /api/data/impact/model`，body `{modelId,version,candidateDefinition}`（候选定义仅内存分析、不落库，≤256 KiB，标识强校验）；响应 `{model:{fromDigest,candidateDigest}, scope:{assets,runs,truncated}, breaking[], additive[], consumers{applicationActions,applicationFlows,semanticQueries,mappings}, incomplete{warnings}, generatedAt}`。
- 后端：`impact-analysis.ts` 新增纯函数 `buildModelImpactAnalysis` + 严格 envelope；`DataImpactService.modelAnalyze` 读内核 active 基线、扫 workspace 内映射运行（每 asset/type 最近一次，≤200 + truncated），breaking 覆盖对象类型/属性删除、属性类型变化、关系删除；错误码 422/413/503；路由 `POST impact/model` + 宿主 `data-api-host` 固定白名单（无 query、512 KiB）。
- 前端：`DataModelImpact` 契约 + `DataService.modelImpact` + HTTP 校验；`DataCenterModelImpact` 只读组件（计数/breaking/additive/消费者/截断提示，未接入/缺草稿/错误明确空态，**不显示 0**）；经 `ModelImpactRender` 注入 `OntologyWorkbenchEditor` 发布确认弹窗与 `ReleasesPage` 摘要区，`client.tsx` 用 `currentServices.data` 注入。
- 测试：backend 纯函数 7/7、typecheck 0；前端组件 5/5、受影响 workbench 51/51、workbench 全量 **715/715**；宿主 **555 pass / 1 skip / 0 fail**（含新白名单用例）+ typecheck 0。
- 未完成/边界：HTTP API 级用例因 createApp+身份 fixture 装配成本高未做（路由已由宿主白名单测试 + controller 注册覆盖）；**真实一次性库 + 隔离 namespace service 级证据已补齐**（`model-impact-http.test.ts`：4 条 mapping_runs / 每 asset/type 取最近、breaking=4 含 property/object/relation removed、additive=2、consumers、fromDigest/candidateDigest、不变候选 breaking=0 保留 scope、前后计数证明零写入；**4/4 pass 跑两次一致**）；consumers 暂不含 AI 工具/外部消费者（需另立契约）；扫描上限/真实数据量性能未验证。

### 1.14 图表抽屉数据实例切数据中心语义契约（commit `ea1fc2df`）

- 图表卡片点击打开的抽屉（`metaontoos-charts.tsx`/`chart-object-detail.mjs`/`client.tsx` 注入）不再调用 legacy `POST /api/ontology/modeling/preview`：对象类型定义来自内核 active 模型（`loadActiveKernelSnapshot` 附加 `modelRef{modelId,version,digest}`），实例摘要来自 `GET /api/data/semantic/objects?modelId&version&typeId&page=1&pageSize=1`（总数/分页/空态/错误态）；明确标注“数据中心语义对象契约不提供文件行证据”，无数据/未配置/无权限/模型已变给稳定中文空态，**绝不回退 legacy preview**。
- 注入契约改为 `readObjectInstances({objectTypeId,modelId,version},signal)`（同源 cookie、宿主代理、无身份头、无新后端路由）；删除 `chartObjectPreviewModes`/旧 preview 行计数逻辑与 PreviewRecords 依赖。
- 测试：host 全量 **557 pass / 1 skip / 0 fail**（558）、workbench **715/715**、host/workbench typecheck 0；全仓 `.preview(` 调用点=0，抽屉源码 legacy preview 引用=0。
- 剩余（Phase 4 关停清单）：`ontology-api-host.mjs` 旧白名单、`personal-runtime-broker.mjs` allowlist、`http-ontology-service.ts` legacy 方法定义与后端 `/modeling/preview` 路由本身（已无产品消费方，可退役删除）；浏览器抽屉 E2E 待收口。

### 1.15 `link-existing` 采纳后端支持（commit `e1854674`）

- **payload（向后兼容、严格 envelope）**：`candidates[]={candidateId,decision:'adopt'|'skip',mode?:'create'|'link-existing',targetObjectId?,sources?}`；link-existing（仅 adopt）必须带 `targetObjectId` + `sources:[{fileId,sheet,sourceKey,mappings:[{candidatePropertyId,targetPropertyId,sourceField}]}]`（1–10 来源、每源 1–50 映射、每源内唯一、目标+文件+工作表不可重复）；create/skip 不得携带 link 字段，旧 payload 完全不变。
- **实现**：`contracts.ts` 新增 link 类型；`validation.ts` 严格结构/边界/唯一性；`kernel-adoption-selection.ts` 服务端翻译为 legacy selections 并预检候选存在/对象候选/目标对象在当前模型/属性存在且 kind 匹配；`repository.adoptForKernel` link 模式走 `resolveLinkDataSets`→legacy `adoptRecognitionCandidates`→`validateLinkedData`→`persistRecognitionModel`（outbox→`auto-*` draft，不 publish，operationId 幂等不变）；`kernel-adoption.ts` 映射 LINK_*/SOURCE_REGISTRATION_REQUIRED 等稳定码。
- 测试：backend typecheck 0；新增 `recognition-kernel-adoption-link.test.ts` 5/5 + 既有 adoption/kernel-service **26/26**（create 回归、link 翻译/拒绝、命令单回执）；隔离证据 10/10（create 路径回归 + link 缺登记来源 `LINK_INVALID` 且无 outbox intent + 目标缺失早拒）。
- 缺口：link-existing **成功路径**隔离 E2E 未覆盖（需登记文件来源+持久化原始数据集 fixture）；前端 UI 尚未发送该 payload（只支持 create）；下一步前端选择器 + 数据登记夹具。

### 1.16 `link-existing` 前端选择器（commit `1718c607`）

- `contracts/ontology-kernel.ts` 新增 `AdoptionPropertyMapping`/`AdoptionLinkSource` 与 `targetObjectId?/sources?`；`model-contract-validation.ts` 的 `adoptionCommand` 严格镜像后端信封（create/skip 禁带 link 字段；link 需 target + 1–10 唯一 file/sheet 来源 + 每源 1–50 唯一映射 + 长度/控制字符）。
- `RecognitionToolPanel` 对象候选新增“采纳方式：新建对象 / 采纳并关联已有对象”：目标对象来自 active published 模型（优先含 `origin:'source'` 属性对象），来源仅限候选真实表格证据，`sourceKey`=该表对象标识列名且必须出现在映射 sourceField 中（已按后端/legacy planner 核实），映射编辑器按 discovery 证据限制字段、类型/必填/唯一性本地预检，问题列表禁用确认；提交沿用确认 Modal/幂等/unknown/FORBIDDEN，成功后仅提示 draft。
- 测试：新增 `recognition-adoption-link.test.mjs` 4 例（精确 payload、取消保留、LINK_BINDING_CONFLICT 拒绝保留、不完整计划禁用）；workbench **653/653**（后续并行迁移后全量 656/656）。
- 剩余：浏览器 E2E（需 rebuild/restart）、多来源 UI 未测、relation/semantic 候选仍仅 create/skip；link-existing 成功路径隔离 E2E 由 task-27 补。

### 1.17 `link-existing` 成功路径隔离 E2E（commit `7a0d9c9c`）

- 新增 `recognition-kernel-adoption-link-channel.test.ts`（opt-in：一次性库 + 隔离 namespace；拒绝固定 namespace/workspace）：经生产 `parseRecognitionFiles(persistRows)`+`persistParsedData` 生成真实解析数据集，按 file-bindings 规范登记文件来源（file-<dataSetId前24> + assetRef/provenance/range），发布 active v23（sections 保真），种 ready 对象候选，经生产 `OntologyKernelService.execute` 提交 link-existing payload。
- 断言：committed receipt、outbox 恰 1 intent + flush 后 `{pending:0,inSync:true}`、内核唯一 `auto-1` draft（sections.source 保真、**不新增对象类型**、target 获得 1 条文件 binding 且 mappings/sourceKey 正确、登记来源保留）、active v23 digest 前后不变（不发布）、adoption 回执 1 条、同 operationId 幂等同 receipt/intent 1/draft rev1；失败路径未登记来源/未知 candidate 稳定拒绝且不新增 intent/draft。
- 真实运行 **4/4 pass**（seed + success + failure + wrapper）；清理后 PG/内核残留 0、scratch DB 0、配置恢复。剩余：浏览器 UI 走查（需要真实识别任务+文件证据）、多来源 UI、relation/semantic 候选。

### 1.18 Phase 3/4 最终隔离浏览器验收（task-29，2026-11-06，8/8 PASS）

- HEAD `dfaf9d9a` 隔离环境（一次性 PG + 隔离 namespace + fixture 登录 + 官方 dsh/Playwright）重建后 **8/8 PASS**：
  1. fixture 登录；2. 单一入口（legacy tab/工作区/文案=0）；3. `#ontology-object=` 进工作台、`#ontology-recognition` 进工作台识别面板；4. `#data-object=` 进数据中心业务对象、`#ontology-archive` 只读归档 + 返回清 hash；5. 识别采纳 create 全链路（确认→200 committed→“已写入内核 draft”）；6. **link-existing UI** 目标对象/来源列/来源标识/候选→目标映射控件出现、合法计划后确认可点；7. **发布影响摘要** v23 发布确认渲染「分析范围 1 资产·1 映射运行 / Breaking 0 / 消费者 1」，非“未接入”占位；8. pageErrors/consoleErrors/failedResponses 全空。
- 内核证据（`phase4-final-adoption-kernel.json`）：outbox rev1 **applied**、隔离 namespace 唯一 `auto-1` draft（34 objectTypes、sections `[source,snapshot]` 保留、候选在 typed core 与 sections）、active 仍 v22、幂等重放不新增 draft/rev；可选 publish 后 active=auto-1。
- 测试侧修复（非产品缺陷）：识别面板内部滚动使关闭按钮在 viewport 外 → scrollIntoView/force click；发布弹窗两个“取消发布”strict-mode 冲突 → `.first()`。
- **追加 link-existing 浏览器实际提交（task-31，UI 3/3 + 内核 PASS）**：经真实 `POST /api/data/registrations` 登记解析 CSV 来源（entity CSV fields id/name/status），面板完成“采纳并关联已有对象”→目标对象/来源标识/映射→确认提交 HTTP 200 committed（rev2，payload 含 mode=link-existing/target/sources/sourceKey/mappings）→“已写入内核 draft（内部修订 2）”。内核/DB：intents rev1（登记）+rev2（采纳）均 applied；唯一 `auto-1` draft rev2，sections 保留、**objectTypes 仍 33（不新增对象）**、候选不在 typed core、**bindings 35→36**（目标对象获 binding-file-…，sourceEntity CSV/sourceKey id/mappings 正确）、active 仍 v22。截图 `phase4-final-13..16`，证据 `phase4-final-link-submit-kernel.json`。Playwright 因内部滚动用 DOM click 触发（非 mock、命令/后端真实）。
- 未验证边界（更新）：link-existing 浏览器提交已 PASS（UI 3/3 + 内核 auto draft/bindings）；仍缺多来源/绑定冲突/身份重复/必填空值拒绝分支、relation/semantic 候选、真实上传解析链路、breaking>0/多 run 影响场景；`#data-object=` 用不可读对象验证空态；认证为 loopback fixture（本机等价）。
- 证据：[phase4-final-report.md](../verification/2026-11-06-ontology-consolidation-e2e/phase4-final-report.md) + 截图 `phase4-final-01..12`。

### 1.19 link-existing UI 多来源与拒绝分支覆盖（commit `782fdbe2`）

- `RecognitionToolPanel`：每张候选证据工作表独立来源 fieldset；添加来源（仅候选证据，≤10）/移除（≥1）；跨候选唯一性校验（同 target+file+sheet 重复中文 issue+禁用）；`LINK_INVALID` 中文映射补齐。
- 测试：新增 `recognition-adoption-link-coverage.test.mjs` 5 例（2 来源精确 payload、移除到 1 可提交、重新添加后未配置禁用、跨候选重复拦截、5 个拒绝码文案+配置保留+可重试、relation/semantic create/skip payload 无 link 字段）；识别相关 20/20、workbench **663/663**、typecheck 0。
- 未覆盖：多来源 UI 测到 2 个（上限 10 未逐一）；relation/semantic 后端真实实例采纳未验证（后端 create 分支 kind-agnostic、前端 envelope 已测）；未做浏览器多来源 E2E。

### 1.20 发布影响摘要 Breaking>0 + 多 mapping_run 浏览器验收（commit `8667664b`）

- 一次性库+隔离 namespace：active v22；候选 v24 删除被映射对象/属性/关系并新增类型；3 条 mapping_runs（asset-alpha 旧/新同 type 验证取最近、asset-beta 另一 type，另 1 条 phase4-final）。
- 浏览器发布确认弹窗真实渲染：分析范围 **3 资产 · 3 映射运行 / Breaking 3 项 / 新增定义 200 项**；Breaking 3 条 collection/item/kind/reason 齐全（object-type-removed、property-removed、relation-removed）；additive 200 + `ADDITIVE_TRUNCATED` 截断提示；consumers.mappings=3 + semantic-query；fromDigest=active v22/candidateDigest=v24；非“未接入”占位；页面健康全空。
- 证据：`phase4-impact-breaking-report.md` + 截图 01..04；未验证：mapping_runs 为一次性库种子、200 runs 截断（MAPPING_RUNS_TRUNCATED）、property-kind-changed/APPLICATION_SCAN_UNAVAILABLE/隐藏字段分支、候选经 typed 定义复制构造。

### 1.21 影响摘要 AI 工具消费者范围决策（2026-11-06）

- 现状：`buildModelImpactAnalysis` 的 consumers 覆盖数据中心映射运行/映射、应用中心 actions/flows、语义查询；`backend/src/ai` 无持久化 `modelId/modelVersion` 引用（AI 中心工具/数字员工在运行时读取 active 模型，不绑定版本）。
- 决策：**本阶段 AI 工具/数字员工不计入模型级 BREAKING 扫描**——没有可版本化的引用就无法判断候选版本是否破坏；强行按 active 读入会伪造“无影响”。已在发布确认中保留 mapping/application/semantic 消费者计数，AI 侧明确为范围外。
- 后续：若 AI 中心落地“绑定模型版本/对象类型”的持久引用，必须在同一 `consumers` 契约中新增 `kind:'ai-tool'` 并纳入 breaking/additive 判定；在此之前不新增占位消费者/不伪造 0 风险。
- 边界：该决策已写入 Phase 4 §6.4 验收清单的未完成项，生产发布前需产品确认。

### 1.22 relation / semantic 候选采纳真实实例验证（commit `01e9f21d`）

- 结论：legacy planner 支持 relation/semantic 的 create+skip（link-existing 仅 object，设计如此）；relation→`working.relations`、semantic→`semantics.items[].draft`，skip 不入模型，receipt 记录 kind。
- 测试：纯 planner 证明（selection 翻译、追加位置、skip、重复 relation key→CANDIDATE_CONFLICT、重复 semantic id→INVALID_CANDIDATE、端点缺失拒绝）+ opt-in 隔离 E2E；真实运行 **5/5 pass**：经生产 `OntologyKernelService.execute` committed、outbox applied、唯一 auto-* draft（objectTypes 不变、relationTypes 含新关系、semantics draft 落 sections、skip 不落）、active 不变、同 operationId 幂等；失败路径稳定拒绝且不增 intent/draft。
- 缺口：semantic 形状错误未映射稳定码（会退化为 KERNEL_UNAVAILABLE）、metric inputConcepts 引用完整性无 planner 级校验、relation 端点缺失拒绝码非单一稳定码；建议后续统一 planner 前置校验。

### 1.23 link-existing 多来源浏览器验收（commit `02df4f8e`）

- 任务种子扩展 2 个已解析文件/工作表（phase4-orders.csv/CSV、phase4-orders-q2.csv/Q2，各含 id/name/status+表头证据），一次真实 `POST /api/data/registrations` 登记双来源（sourceId file-bbbb…/file-cccc…），active v22。
- 浏览器：link 模式选择 2 个来源各自来源标识+映射 → 预检 0 issue → 确认提交 **HTTP 200 committed rev2**（payload sources.length=2）→ 成功提示；pageErrors/consoleErrors/failedResponses 全空。
- 内核/DB：intents rev1（双来源登记）/rev2（多来源采纳）均 applied；唯一 `auto-1` draft rev2，sections 保留、**objectTypes 仍 33（不新增）**、target 获 **2 条 binding**（CSV/Q2 各自 sourceKey id+mapping）、active 仍 v22、**同 operationId 幂等**（receipt/draft/绑定/PG revision/adoption 记录数均不变）。
- 迭代发现（非产品缺陷）：首轮两来源 id 值重复导致产品按 `LINK_IDENTITY_INVALID` 正确拒绝；第二个来源 id 改 3/4 后成功——正向保护有效。
- 未验证：3+ 来源、多候选同时 link、link-existing 失败分支浏览器端、真实上传解析链路；未发布 draft。

### 1.24 relation/semantic 采纳稳定错误码统一（commit `fb04fcc5`）

- `domain.ts`：`definition()` 形状错误统一重抛 `INVALID_CANDIDATE`（422，保留 message）；新增 `candidateIntegrity(candidates, model)` 在 `appendCandidates` 前置执行——metric semantic 必须有非空 `settings.inputConcepts` 且每个 `{semanticId,version}` 经 `resolveSemanticDefinition` 或同批次 semantic 候选草稿可解析；relation `from/to` 必须在当前模型对象或同批次 object 候选；否则 `INVALID_CANDIDATE`。
- 错误码选择：三类统一 `INVALID_CANDIDATE`（客户端可修正）；`CANDIDATE_CONFLICT` 仍用于重复 key，`ENGINE_RESULT_INVALID` 用于引擎协议/证据；无需改 kernel-adoption 映射，成功路径/幂等/outbox 不变。
- 测试：扩展 relation-semantic 测试（端点缺失精确码、semantic 形状非法、metric inputConcepts 缺失/空/悬空/格式错、引用现有/同批次草稿成功）；backend typecheck 0、相关无 DB 31/31；一次性库复跑 `recognition-api` **4/4 pass**、relation-semantic **7/7 pass**（含隔离 E2E）。

### 1.25 link-existing 多候选同时关联浏览器验收（commit `03abd82a`）

- 任务含 2 个对象候选（证据分别 CSV/Q2），2 个已解析文件/工作表经真实 registration 登记；浏览器同时勾选 2 候选、各自 link 目标/来源/标识/映射 → 预检 0 issue → 提交 **HTTP 200 committed rev2**（payload 2 candidates 均 link-existing）→ 成功提示；pageErrors/consoleErrors/failedResponses 全空。
- 内核/DB：intents rev1/rev2 applied；唯一 auto-1 draft rev2，sections 保留、objectTypes 仍 33、**两个目标各获自己来源的 binding**（bindings 35→37）、active 仍 v22、同 operationId 幂等 unchanged。
- 迭代发现：候选①原带双证据时 UI 生成 2 来源、未填 Q2 时预检正确报“请选择来源标识/需要映射”（不完整计划拦截正确）。
- 未验证：3+ 候选、同目标多来源（已由 task-35 单候选双来源覆盖）、候选间依赖/冲突、浏览器失败分支、真实上传解析链路。

### 1.26 link-existing 失败分支浏览器验收（commit `773020b2`）

- 构造确定性失败：第三来源 DUP（身份值 1/2 与 CSV 重复）+ 失败任务/候选（两来源证据 CSV+DUP，结构合法），经真实 registration API 单独登记。
- 浏览器：link 模式填合法结构 → 预检 0 issue → 确认提交 → 内核命令返回 **HTTP 200 + state='rejected' + code=`LINK_IDENTITY_INVALID`** → UI 显示具体中文“来源标识有重复或缺失，请核对来源文件的对象标识列”（非通用 KERNEL_UNAVAILABLE）；**保留 mode/目标/来源标识/映射**，确认按钮可用；1.5s 静默窗口请求数仍 1（无自动重发），显式重试请求数 2 且两次均同一 reject；pageErrors/consoleErrors/failedResponses 全空（业务拒绝非 HTTP 错误）。
- 测试语义：内核命令业务拒绝是 HTTP 200 + command result `state/code`，UI 按 command result 呈现。
- 未验证：其余失败码（LINK_BINDING_CONFLICT/LINK_REQUIRED_MAPPING/LINK_SOURCE_CHANGED）浏览器端、失败后修正重试成功闭环；失败种子为构造数据集（非真实上传解析）。

### 1.27 真实上传解析浏览器链路（commit `30a73dba`，修复 `88385f93`）

- **发现并修复产品回归**：默认 `retired` 下 `RecognitionController` 守卫的 blanket `assertLegacyWritable()` 把识别上传/创建也 410，真实浏览器 CSV 上传复现；修复为仅 legacy 直写模型路径 `RecognitionController.prototype.adopt` 保留 410，create/upload/analyze/draft/prepare 等在 retired 下恢复（仍走 shared/data 授权）；api.test 真库 3/3（含 retired/readonly 上传 200、legacy adopt 410、无模型写副作用；并修复测试清理 FK 顺序）。
- **真实链路证据（5/5 PASS）**：在隔离环境经产品宿主边界真实上传 79B CSV（`phase4-devices.csv`，合成数据 2 行）→ 任务 `status:'parsed'`、sha256 `c45f39dd…`、真实 parser `ooxml-fxp-5.11.2/csv-7.0.3/pdfjs-6.4.299-v1`、持久化 `dataSetId` 与 2 data rows/3 columns、原始 bytes 入 storage；识别面板真实列出该任务的文件/工作表/解析表计数。截图 `phase4-real-upload-01..04`。
- **边界**：真实调用 `/recognition/tasks/<id>/start` 返回 503 `INFERENCE_UNAVAILABLE`（隔离 API 无 `recognitionBridge`/模型推理连接；Python runner 存在但 concepts/mapping/refine 需模型 completion 回调），未生成候选/未采纳/无 auto draft/未发布，未 mock；本链路未闭环，采纳链路由 task-31/35/38 的真实 seed 数据验证；认证/存储为 loopback fixture（协议替身）。
- **发现产品入口缺口（task-42 已修复，commit `bb73c4dc`/`283cb05a`）**：单工作台后“上传文档识别”只开面板、面板无 file input；task-42 补最小上传入口（多文件/类型/大小校验/成功刷新选中/失败保留重试），真实 Playwright `setInputFiles` 复核 **6/6 PASS**（见 §1.28）。

### 1.28 真实 UI 文件选择器上传浏览器验收（commit `283cb05a`）

- task-42 补入口后真实 Playwright `setInputFiles` 验收 **6/6 PASS**：本体工作台→识别面板「上传文档识别」→选 85B CSV→「上传并解析」→ create **200**、任务 `parsed`、面板列表出现且 `aria-pressed=true` 自动选中、成功提示；未选文件按钮禁用、选后启用。
- 真实解析/持久化：sha256、dataSetId、1 解析表、列 `设备编号/名称/地点`、**dataRowCount=2**；PG tasks.files/data_sets(scope original, sha 一致)/data_rows 一致；原文件 85B 按内容寻址写入 loopback Storage；内核未被隐式写入（draftCount=0、active v22）。
- 校验分支（中文错误 + **不发 create**，全程 create=1）：`.txt`→“支持 .xlsx、.csv、.docx 和可提取文字的 .pdf。”；9MiB→“每个文件应非空且不超过 8 MiB。”；5 文件→“请选择 1 至 4 个文件。”；pageErrors/consoleErrors/failedResponses 全空；截图 `phase4-ui-upload-01..06`。
- 未验证：xlsx/docx/pdf 合法上传、合计>16MiB、上传中瞬时禁用抓取；候选生成/采纳仍受服务端识别 Agent/模型推理配置限制（503 INFERENCE_UNAVAILABLE）；认证/存储为 loopback fixture。

### 1.29 真实 UI 上传多文件类型（commit `0795b2a3`）

- 合成夹具（xlsx 1633B / docx 1118B / pdf 719B，均非真实业务数据）经真实 UI `setInputFiles` 一次 3 文件上传 → create **200**、任务 `parsed`、files.length=3 全 parsed（parser ooxml-fxp/csv/pdfjs）、UI 列表出现并自动选中；pageErrors/consoleErrors/failedResponses 全空。
- 逐类型解析：xlsx 工作表 `设备表`/headerRow=1/列 `设备编码,设备名称,位置编码`/**dataRowCount=2**；docx **11 个正文文本块**（表格不解析，产品既定行为，tables=0）；pdf **1 个文本块**含 ASCII 文本层（真实 pdfjs 提取）；各自 sha256/dataSetId/PG data_sets(scope original, sha 一致)/data_rows 校验通过；原文件按内容寻址写入 loopback Storage；内核 draftCount=0/active v22。
- 未验证：docx 表格解析（既定不解析）、扫描件/无文本层/加密/损坏 PDF、中文文本层 PDF（本次 ASCII）、逐文件独立任务；候选/采纳仍受 503 `INFERENCE_UNAVAILABLE` 模型配置限制；认证/存储为 loopback fixture。

### 1.30 真实 UI 上传边界与上传中状态（commit 待提交，证据 `phase4-ui-upload-boundary-*`）

- 真实 Playwright UI 验收 **5/5 PASS**：
  1. 合计 >16MiB：3×6MiB（单文件≤8、数量≤4）→ 同步中文错误“文件合计不能超过 16 MiB。”、已选清空、按钮回禁用、**create=0**；
  2. 4 文件合法上限：create 200、任务 parsed、files.length=4 全 parsed、UI 列表自动选中；
  3. 上传中状态：route 延迟 create 1500ms → 按钮 disabled +“正在上传并解析…” + 文件输入 disabled，完成后恢复；延迟 POST=1、完成后无自动重发；
  4. 任务/PG/Storage 校验：文件 sha/dataSetId、data_sets scope=original、data_rows 计数、原文件入 Storage；内核 draftCount=0/active v22；pageErrors/consoleErrors/failedResponses 全空。
- 未验证：真实慢网络/取消/失败恢复、非 CSV 边界文件；候选/采纳仍受 503 模型配置限制。
- **服务端合计上限补证**：新增 parser 层测试（3×6MiB，单文件<8MiB）→ `413 FILE_LIMIT` 且消息含“合计”；`recognition-parser.test.ts` **11/11 pass**，证明服务端独立聚合 16MiB 校验（非仅 UI 拦截）。

### 1.31 link-existing 3 候选同时关联浏览器验收（证据 `phase4-link-triple-candidate-*`）

- 3 个对象候选 + 3 个真实登记来源（CSV/Q2/Q3，来源 id 值不重复）+ 3 个不同 active 目标对象；浏览器勾选 3 候选、各自 link 目标/来源/映射 → 预检 0 issue → **HTTP 200 committed rev2**（payload 3 candidates 均 link-existing）→ 成功提示；pageErrors/consoleErrors/failedResponses 全空。
- 内核/DB：intents rev1（三来源登记）/rev2（三候选采纳）均 applied；唯一 `auto-1` draft rev2，sections 保留、**objectTypes 仍 33**、bindings **35→38**、**3 个目标各 1 条 binding**（CSV/Q2/Q3，sourceKey id+sourceField id）、active 仍 v22、同 operationId 幂等不变。
- 未验证：4+ 候选、候选间同目标/同来源冲突、目标已有绑定/冲突分支（单候选多来源已由 §1.23 覆盖）；来源为真实 registration API 数据集（非真实上传解析）；未发布 draft。

### 1.32 link-existing 绑定冲突失败分支浏览器验收（证据 `phase4-link-binding-conflict-*`）

- 读 planner 确认 `LINK_BINDING_CONFLICT` 触发条件：同目标对象+同来源工作表、既有 binding 签名（`[sourceKey, propertyId/sourceField]`）≠ 本计划签名；同提交内重复 [目标,文件,工作表] 由面板预检拦截。
- 两阶段真实提交：阶段1 候选A link 目标+CSV（id）→ 200 committed（auto-1 draft rev2、bindings 35→36 建立既有绑定）；阶段2 候选B 同目标/同来源但改为 `sourceKey=name`/映射 name → **HTTP 200 `state=rejected`、code=`LINK_BINDING_CONFLICT`**。
- UI：具体中文“该对象对同一来源已有不同映射，请先在数据源绑定中核对冲突。”；保留 mode/目标/sourceKey/sourceField，可重试；1.5s 内命令数 2（无自动重发），显式重试第 3 次同码拒绝；pageErrors/consoleErrors/failedResponses 全空。
- 内核/DB：intents rev1/rev2 applied；adoptions=1（阶段2未落）；唯一 auto-1 draft rev2 未推进、objectTypes 33、bindings 36、active v22 —— 冲突为 planner 级拒绝且未写内核/PG。
- 未验证：冲突修正后重试成功闭环、其它 LINK_* 形态；来源为构造数据集（非真实上传解析）；未发布 draft。私有 harness 的 `seed-phase4-extras.ts` 在本次被文本改写损坏（未跟踪 `.local` 文件，不影响已提交证据/产品代码）；重跑多来源旧 harness 前需重建。

### 1.33 绑定冲突修正后重试成功闭环（证据 `phase4-link-conflict-retry-*`）

- 真实浏览器三阶段：阶段1 建立既有绑定（committed，bindings 35→36）→ 阶段2 同目标/来源不同签名被 `LINK_BINDING_CONFLICT` 拒绝（配置保留）→ **UI 内修正回既有签名**（sourceKey/sourceField=id）→ 重新核对提交 **200 committed**（幂等 no-op，receipt 仍 rev2、`receiptAdvances=false`），成功提示并清空选择；页面健康全空。
- 内核/DB：intents rev1/rev2 applied；adoptions=2；唯一 auto-1 draft rev2、sections 保留、objectTypes 33、**bindings 36（未重复）**、目标仍 1 条既有 binding、active v22；修正命令同 operationId 重放返回同一 receipt，intents/adoptions/workspace revision/draft 全不变。
- 真实行为：改回既有签名 → planner 判定签名一致 → 复用既有 binding，模型无变化 → 幂等成功（无新 intent、无 revision 前进）；“换另一已登记来源”路径（+1 binding/revision 前进）未构造。
- 未验证：换来源修正路径、真实上传解析链、未发布 draft。

### 1.34 本体工作台 UI 视觉打磨（用户反馈，commit 待提交）

- 用户反馈新本体中心 UI 效果差；按截图定位并修复：landing 大面积空白/层级弱、对象目录“上传文档识别”像禁用小灰框、识别面板裸露原生 file input 与顶部空隙。
- 改动（4 文件，功能/文案/aria/data-testid 不变）：
  - landing：米色 hero + 金色主 CTA/outlined 刷新；模型版本卡片网格（版本/修订/状态徽标、分页保留）；右侧“从文件识别开始（上传文档识别直接可见）/识别候选审核/新建模型版本”三张快速入口卡，移除 dashed 空框；
  - 对象目录：侧栏操作组标准 outlined 按钮（查看草稿箱 N + 上传文档识别，38px/图标/金色强调）；
  - 识别面板：`moo-recognition-overlay` 全视口覆盖，header 独立滚动；上传区样式化 dropzone（隐藏原生 input、保留 aria-label；拖拽/格式/大小提示/已选文件/金色 primary 按钮）；任务卡片化+选中态；统一 alert/空态；≤1080/900/700px 响应式。
- 验证：workbench **679/679**、typecheck 0、frontend build ✓；隔离 Playwright 最终 8/8 PASS + adoption 内核校验 PASS（新截图 `phase4-final-01..12`）；待用户本地/线上视觉确认。
- **追加暴露入口**（用户要求“上传文档识别功能开放出来”）：landing hero 主按钮直接为「上传文档识别」，editor 顶栏也新增 primary「上传文档识别」按钮（更明显于对象目录侧栏）；workbench 679/679、隔离浏览器 8/8 复跑通过。

### 1.35 修复生产上传 503“本体业务服务暂不可用”（commit 待提交）

- 用户线上上传报 `本体业务服务暂不可用，请重试；当前输入仍保留。`；定位为宿主 `ontology-api-host` 对所有 POST 使用 **15s** 上游超时，而 `POST /recognition/tasks`（真实解析）和 `/prepare`（重新解析原件）可能超过 15s → abort → 通用 503。
- 修复：宿主新增 `uploadTimeoutMs=120000`，仅用于 `POST /recognition/tasks` 与 `/recognition/tasks/:id/prepare`；`/analyze` 仍用既有分析超时；其余请求保持 15s。
- 测试：新增慢上游（300ms；timeout 40ms/upload 1500ms）断言 tasks/prepare 成功；更新 deadline 测试显式传 `uploadTimeoutMs:25`；host 全量 **553 tests / 552 pass / 1 skip**、typecheck 0。

### 1.36 修复识别面板缺少 AI 分析动作（用户反馈“Excel 已解析但无法继续”，commit 待提交）

- 根因：新单工作台识别面板只做了任务/候选审核，**没有暴露旧版“AI 分析”步骤**；上传成功后任务停在 `parsed`（已解析），不会产生候选，用户看起来像“解析有问题”。
- 修复：识别任务详情新增 **AI 分析** 卡片——展示文件已解析状态，提供「开始 AI 分析」/「重新分析」与「刷新任务」；点击调用 `service.analyze(id,{revision})` 并轮询任务到 `ready/failed`，成功提示候选数，失败展示服务端错误码/消息；存在未解析文件时禁用并提示。上传成功提示也改为引导下一步分析。
- 测试：新增 `tests/recognition-analysis.test.mjs`（parsed 任务可启动分析并显示完成候选；parse-failed 文件禁用）；workbench **681/681**、typecheck 0、build ✓；隔离浏览器最终 8/8 + adoption 内核校验 PASS。

### 1.37 本体中心对象优先首屏（用户反馈，commit 待提交）

- 用户反馈“本体中心为什么首屏是模型版本，不直接是本体对象页面”。原因：单工作台必须区分已发布只读版本/草稿/指定修订，且编辑前需确认版本，所以原实现先展示版本目录。
- 改为**对象优先**：进入本体中心且目录里存在 `active` 模型时，自动打开该模型的对象目录首屏；版本目录仍可从工作台顶栏「模型版本」一键返回，用于切换/新建/复制版本；无 active 模型时保留版本目录 + 快速入口页。
- 组件门禁：workbench 681/681、typecheck 0、frontend build ✓。本地固定实例首屏复验通过（进入本体中心直接显示“对象目录 / 业务伙伴”，顶栏「模型版本」可返回版本目录）；复验前修复了本地身份 TLS CA/服务证书过期（本地环境，非仓库代码）。

### 1.38 修复首页/本体中心/对象目录数据不一致（用户反馈，commit 待提交）

- 现象：平台首页星图、本体中心首屏、对象目录可能对应不同模型，版本目录还同时把多个模型标成“当前生效”。
- 根因：内核 `active` 指针是**按 modelId** 维护的，一个工作区可同时存在多个 active 模型；首页星图走宿主 `models/active` 适配器，只认 `modelId === workspaceId` 的工作区模型；对象优先首屏当时取目录里**第一个 active**，可能打开另一个模型，后续对象/数据预览自然与首页不同。
- 修复：内核客户端新增 `activeModel()`（严格校验已发布记录，404 视为无 active）；本体中心自动首屏改用该工作区模型；版本目录收到 `workspaceModel` 后只给它显示“当前生效”，其余模型仅显示“已发布”。
- 验证：新增 activeModel 客户端测试；workbench **682/682**、typecheck 0、build ✓；本地实测平台首页星图 **33 对象**、本体中心首屏 **33 对象**，版本目录仅 `local-ontology / 22` 标“当前生效”。

## 2 门禁（本轮）

| 门禁 | 结果 |
| --- | --- |
| `node --test frontend/packages/workbench/tests/*.test.mjs` | **708/708 pass**（700 + 采纳确认流 8） |
| `node --test integrations/dsh-workbench/test/*.test.mjs` | **586 pass / 1 skip / 0 fail**（587） |
| `npm run typecheck --prefix frontend --workspace @metaontoos/workbench` | 0 error |
| `npm run typecheck --prefix integrations/dsh-workbench` | 0 error |

## 3 未完成与边界

1. **legacy tab 移除**：已完成（§1.9）；旧页面/service/写 API 的代码删除与 `legacyModeling.mode='retired'` 默认化属 Phase 4 §6.1，不在 Phase 3 内删除，避免过早失能。
2. **识别面板**：只读审核（§1.3）、采纳前端确认流（§1.7）与后端生产执行器（§1.8）已落地；写库路径为 PG outbox→`auto-*` draft，发布仍需显式 `publishModel`。剩余：`link-existing` 关联已有对象（v1 拒绝，待契约扩展+目标选择器）、采纳写路径浏览器端到端、legacy adopt 路由 Phase 4 移除。
3. **dataPreview / 数据中心影响摘要**：对象数据预览（§1.4）、图表实例（§1.11）、模型级发布影响摘要（§1.13）均已接入；剩余：影响摘要真实 DB/HTTP 端到端证据、AI 工具消费者范围决策。
4. **图表抽屉“数据实例”区**：仍走 legacy `preview`（文件来源/行证据），语义契约不含这些；`/api/ontology/modeling/preview` 仅剩此消费，Phase 4 关停前需 UI+契约二次设计。
4. **浏览器走查**：Phase 1 退出的隔离环境真实浏览器 E2E 已完成（2026-11-06，任务 `task-9`）：唯一工作台目录→v22→编辑保存→校验→发布 v23→星图消费方读 v23→activateModel 回退 v22 全链路 9/9 PASS；期间发现并修复宿主代理 64 KiB 命令体上限缺陷（commit `dcb2be41`）。认证为 loopback fixture（本机等价，非企业 SSO），固定实例零写。详见 [端到端验证报告](../verification/2026-11-06-ontology-consolidation-e2e/report.md) 与 Phase 1 记录 §12。`#ontology-object=` 在未打开模型版本时的自动选中行为仍记录为 Phase 3 深链接待办（截图 `11-object-deep-link-landing.png`）。
5. 图表“对象数据实例”仍过渡使用旧 `/modeling/preview`（已标注数据中心提供）；Phase 3 数据中心对象数据契约落地后切换。

## 4 下一步

- 集成 browser E2E 结果；若打通则补 Phase 1 退出证据并开始移除 legacy tab。
- 实现工作台识别面板（或明确把该入口延后到 Phase 4 并给出理由/替代路径）。
- 按数据中心契约接 dataPreview/影响摘要；补深链接浏览器走查。
