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

## 2 门禁（本轮）

| 门禁 | 结果 |
| --- | --- |
| `node --test frontend/packages/workbench/tests/*.test.mjs` | **695/695 pass**（688 + 识别面板 7） |
| `node --test integrations/dsh-workbench/test/*.test.mjs` | **586 pass / 1 skip / 0 fail**（587） |
| `npm run typecheck --prefix frontend --workspace @metaontoos/workbench` | 0 error |
| `npm run typecheck --prefix integrations/dsh-workbench` | 0 error |

## 3 未完成与边界

1. **legacy tab 移除**：计划决策 3A 要求迁移验收后再移除；当前 `既有建模` tab 仍存在（只读归档已具备），等 Phase 1 浏览器隔离走查与迁移验收后移除。
2. **识别面板**：只读审核已落在工作台内（§1.3）；**采纳写路径**仍需新增内核 adoption 命令，现有 legacy `adopt` 直写 PG 草稿不应从工作台调用 → 需要单独任务设计命令契约（含 candidateId/decision/expectedRevision、内部 outbox→内核 draft、审核后显式发布）与浏览器走查。
3. **dataPreview / 数据中心影响摘要**：工作台已留注入点（`dataPreview`、`dataCenterImpact`、`onOpenDataCenter`）；`onOpenDataCenter` 已接到 DATA 面板，dataPreview/影响摘要仍需按数据中心契约接线（不能伪造数字）。
4. **浏览器走查**：Phase 1 退出的隔离环境真实浏览器 E2E 已完成（2026-11-06，任务 `task-9`）：唯一工作台目录→v22→编辑保存→校验→发布 v23→星图消费方读 v23→activateModel 回退 v22 全链路 9/9 PASS；期间发现并修复宿主代理 64 KiB 命令体上限缺陷（commit `dcb2be41`）。认证为 loopback fixture（本机等价，非企业 SSO），固定实例零写。详见 [端到端验证报告](../verification/2026-11-06-ontology-consolidation-e2e/report.md) 与 Phase 1 记录 §12。`#ontology-object=` 在未打开模型版本时的自动选中行为仍记录为 Phase 3 深链接待办（截图 `11-object-deep-link-landing.png`）。
5. 图表“对象数据实例”仍过渡使用旧 `/modeling/preview`（已标注数据中心提供）；Phase 3 数据中心对象数据契约落地后切换。

## 4 下一步

- 集成 browser E2E 结果；若打通则补 Phase 1 退出证据并开始移除 legacy tab。
- 实现工作台识别面板（或明确把该入口延后到 Phase 4 并给出理由/替代路径）。
- 按数据中心契约接 dataPreview/影响摘要；补深链接浏览器走查。
