## P1 产品设计缺口 · 发布可观测与失败恢复 UI

> 来源：PM 全链路本体管理设计评估。此项尚未实现，不代表当前代码已有该能力。

### 用户故事
作为发布经理，我希望看到每次发布的检查、影响、审批、耗时、失败原因和重试入口，而不是只有一个成功/失败提示。

### 当前缺口
无发布证据中心/时间线；unknown 只能靠代码 reconcile，无 UI；失败无重试入口；无发布耗时/告警；空态与错误态未区分。

### 期望能力
发布详情页（步骤时间线、证据展开、失败原因、重试、取消）；unknown 显示核对中并轮询 operation marker；失败保留证据且可安全重试；发布耗时/成功率指标与告警。

### 验收标准
- 发布详情可看到每一步状态、证据摘要与耗时
- 发布失败展示可理解原因与重试按钮，重试幂等
- unknown 状态有核对中提示，最终给出 committed/rejected/conflict 结论
- 无实例/无权限/未发布/内核不可用四类空错态文案与操作不同

### 行业参考
Palantir Foundry 发布/运行历史；企业 CI/CD 发布流水线可观测；OpenTelemetry 运行证据

### 建议落点
- `frontend/packages/workbench/src/features/ontology/kernel/workbench/sections/ReleasesPage.tsx`
- `frontend/packages/workbench/src/features/ontology/kernel/workbench/sections/ReleaseDetailPage.tsx`
- `frontend/packages/workbench/src/features/ontology/kernel/workspace-state.ts`
- `backend/src/ontology-kernel/platform-service.ts`

---
来源：P1-06 · verification/2026-11-26-round1/pm/ontology-fullchain-design.md。