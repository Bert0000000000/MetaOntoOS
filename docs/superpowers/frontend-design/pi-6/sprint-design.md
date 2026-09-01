# PI-6 前端设计包

## 覆盖 Sprint

- Sprint 6.1：Bundle、离线信任包、Disconnected Cell 准入、市场插件最终准入。
- Sprint 6.2：四宿主 × 三拓扑证据矩阵、升级、回滚、Backup/Restore 和故障演练。
- Sprint 6.3：候选推广、观察、暂停、回退与 platform-ga 决策。

## 关键体验

12 个证据单元逐格显示 host/version、topology、target、policy/config/artifact Digest、Gate、恢复和有效期，禁止聚合掩盖缺失。发布控制台把“候选已部署”“观察通过”“已回退”和“GA PASSED”明确区分。

## 验收

覆盖完全断网、离线期限到期、受保护时钟、治理包冲突、签名/许可证撤销、独立故障域恢复、观察期回归和一键停止推广但非一键绕过 Gate。
