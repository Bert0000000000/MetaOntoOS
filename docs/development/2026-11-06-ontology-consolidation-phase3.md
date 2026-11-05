# 本体中心收敛 Phase 3 开发记录（2026-11-06，进行中）

**分支：** `feat/ontology-consolidation-p1`
**依据：** [Phase 1–4 计划](../superpowers/plans/2026-11-05-ontology-consolidation-phase1-4.md) §5 · [Phase 1 记录](2026-11-05-ontology-consolidation-phase1.md) · [Phase 2 记录](2026-11-06-ontology-consolidation-phase2.md)

本记录只覆盖 Phase 3 已完成的第一批：**入口/深链接收敛**；legacy tab 移除、识别面板、dataPreview/影响摘要接线与浏览器走查仍未完成（见 §3）。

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

## 2 门禁（本轮）

| 门禁 | 结果 |
| --- | --- |
| `node --test frontend/packages/workbench/tests/*.test.mjs` | **688/688 pass** |
| `node --test integrations/dsh-workbench/test/*.test.mjs` | **585 pass / 1 skip / 0 fail**（586） |
| `npm run typecheck --prefix frontend --workspace @metaontoos/workbench` | 0 error |
| `npm run typecheck --prefix integrations/dsh-workbench` | 0 error |

## 3 未完成与边界

1. **legacy tab 移除**：计划决策 3A 要求迁移验收后再移除；当前 `既有建模` tab 仍存在（只读归档已具备），等 Phase 1 浏览器隔离走查与迁移验收后移除。
2. **识别面板**：`#ontology-recognition=` 仍回退 legacy；工作台识别工具面板（候选审核/采纳）未实现，需要 Phase 3 单独任务（接识别 API + 数据接入归属）。
3. **dataPreview / 数据中心影响摘要**：工作台已留注入点（`dataPreview`、`dataCenterImpact`、`onOpenDataCenter`）；`onOpenDataCenter` 已接到 DATA 面板，dataPreview/影响摘要仍需按数据中心契约接线（不能伪造数字）。
4. **浏览器走查**：Phase 1 退出的隔离环境真实浏览器 E2E 已完成（2026-11-06，任务 `task-9`）：唯一工作台目录→v22→编辑保存→校验→发布 v23→星图消费方读 v23→activateModel 回退 v22 全链路 9/9 PASS；期间发现并修复宿主代理 64 KiB 命令体上限缺陷（commit `dcb2be41`）。认证为 loopback fixture（本机等价，非企业 SSO），固定实例零写。详见 [端到端验证报告](../verification/2026-11-06-ontology-consolidation-e2e/report.md) 与 Phase 1 记录 §12。`#ontology-object=` 在未打开模型版本时的自动选中行为仍记录为 Phase 3 深链接待办（截图 `11-object-deep-link-landing.png`）。
5. 图表“对象数据实例”仍过渡使用旧 `/modeling/preview`（已标注数据中心提供）；Phase 3 数据中心对象数据契约落地后切换。

## 4 下一步

- 集成 browser E2E 结果；若打通则补 Phase 1 退出证据并开始移除 legacy tab。
- 实现工作台识别面板（或明确把该入口延后到 Phase 4 并给出理由/替代路径）。
- 按数据中心契约接 dataPreview/影响摘要；补深链接浏览器走查。
