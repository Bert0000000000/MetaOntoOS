# 本体中心收敛 Phase 3 开发记录（2026-11-06，进行中）

**分支：** `feat/ontology-consolidation-p1`
**依据：** [Phase 1–4 计划](../superpowers/plans/2026-11-05-ontology-consolidation-phase1-4.md) §5 · [Phase 1 记录](2026-11-05-ontology-consolidation-phase1.md) · [Phase 2 记录](2026-11-06-ontology-consolidation-phase2.md)

本记录覆盖 Phase 3 已完成的前两批：**入口/深链接收敛**与**工作台内只读识别审核**；legacy tab 移除、识别采纳写路径、dataPreview/影响摘要接线与浏览器走查仍未完成（见 §3）。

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

## 2 门禁（本轮）

| 门禁 | 结果 |
| --- | --- |
| `node --test frontend/packages/workbench/tests/*.test.mjs` | **700/700 pass**（695 + 数据预览 5） |
| `node --test integrations/dsh-workbench/test/*.test.mjs` | **586 pass / 1 skip / 0 fail**（587） |
| `npm run typecheck --prefix frontend --workspace @metaontoos/workbench` | 0 error |
| `npm run typecheck --prefix integrations/dsh-workbench` | 0 error |

## 3 未完成与边界

1. **legacy tab 移除**：计划决策 3A 要求迁移验收后再移除；当前 `既有建模` tab 仍存在（只读归档已具备），等 Phase 1 浏览器隔离走查与迁移验收后移除。
2. **识别面板**：只读审核已落在工作台内（§1.3）；**采纳写路径**仍需新增内核 adoption 命令，现有 legacy `adopt` 直写 PG 草稿不应从工作台调用 → 需要单独任务设计命令契约（含 candidateId/decision/expectedRevision、内部 outbox→内核 draft、审核后显式发布）与浏览器走查。
3. **dataPreview / 数据中心影响摘要**：对象数据预览已接数据中心只读契约（§1.4）；**数据中心消费者影响摘要**仍只有占位（需把内核模型版本映射到数据中心映射/应用动作消费者的影响分析契约，不能伪造数字）。
4. **浏览器走查**：Phase 1 退出的隔离环境真实浏览器 E2E 已完成（2026-11-06，任务 `task-9`）：唯一工作台目录→v22→编辑保存→校验→发布 v23→星图消费方读 v23→activateModel 回退 v22 全链路 9/9 PASS；期间发现并修复宿主代理 64 KiB 命令体上限缺陷（commit `dcb2be41`）。认证为 loopback fixture（本机等价，非企业 SSO），固定实例零写。详见 [端到端验证报告](../verification/2026-11-06-ontology-consolidation-e2e/report.md) 与 Phase 1 记录 §12。`#ontology-object=` 在未打开模型版本时的自动选中行为仍记录为 Phase 3 深链接待办（截图 `11-object-deep-link-landing.png`）。
5. 图表“对象数据实例”仍过渡使用旧 `/modeling/preview`（已标注数据中心提供）；Phase 3 数据中心对象数据契约落地后切换。

## 4 下一步

- 集成 browser E2E 结果；若打通则补 Phase 1 退出证据并开始移除 legacy tab。
- 实现工作台识别面板（或明确把该入口延后到 Phase 4 并给出理由/替代路径）。
- 按数据中心契约接 dataPreview/影响摘要；补深链接浏览器走查。
