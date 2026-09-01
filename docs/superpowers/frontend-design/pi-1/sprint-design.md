# PI-1 前端设计包

## 覆盖 Sprint

- Sprint 1.1：租户、组织身份权限、配置发布、职责分离和访问复核。
- Sprint 1.2：WorkItem、Run/SubRun 树、Lease、Checkpoint、暂停/继续/取消、DLQ。
- Sprint 1.3：Artifact/Evidence、ActionPlan、Approval、Decision、Receipt 与 MVP1。

## 关键体验

双主体授权解释不能泄密；Run 页面显示固定版本和恢复点；MVP1 明确区分建议、待审批 ActionPlan、已批准范围和真实 ExecutionReceipt。跨宿主继续只消费 Runtime 投影。

## 验收

覆盖撤销身份、过期策略、Lease 失效、重复提交、审批消费冲突、外部执行失败和补偿对账。
