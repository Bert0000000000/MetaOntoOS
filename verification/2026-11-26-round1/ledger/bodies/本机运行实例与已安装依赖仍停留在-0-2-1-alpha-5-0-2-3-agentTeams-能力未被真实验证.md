## 严重级 P1 · platform · feature policy / native sync / 个人运行时版本一致性

### 期望
声明 0.2.3-alpha.2 的宿主在 npm ci 后以 0.2.3 依赖启动，并在该实例上验证 agentTeams 能力与 native sync。

### 实际
package.json/package-lock.json 目标为 0.2.3-alpha.2，但 integrations/dsh-workbench/node_modules/@deepseek-ai/dsh 实际为 0.2.1-alpha.5，缺少 dsh-agent-team/dsh-tool-agent-team/dsh-client-ui-agent-team；仅 .local/node_modules 是 0.2.3（测试用，2026-11-23 安装）。dev:status 显示 runningRevision=860e6ed3（HEAD fe794d58 的父提交，HEAD 仅文档），实例 startedAt 2026-11-25T15:17:29Z；容器内也未声明 0.2.3 依赖。因此运行中的 3103/3104 既不是 WIP 源码，也不是 0.2.3 依赖，不能据此宣称 0.2.3 的 agentTeams/feature policy 可用。

### 复现
npm run dev:status; node -e "console.log(require('./integrations/dsh-workbench/node_modules/@deepseek-ai/dsh/package.json').version)"; node -e "console.log(require('./integrations/dsh-workbench/.local/node_modules/@deepseek-ai/dsh/package.json').version)"

### 证据
- integrations/dsh-workbench/package.json（0.2.3-alpha.2）; integrations/dsh-workbench/node_modules/@deepseek-ai/dsh/package.json（0.2.1-alpha.5）; integrations/dsh-workbench/.local/node_modules/@deepseek-ai/dsh/package.json（0.2.3-alpha.2）; D:/Hermes/Runtime/MetaOntoOS/development/instance.json（revision 860e6ed3, startedAt 2026-11-25T15:17:29Z）; verification/2026-11-26-round1/v3-dsh-platform/env-status.txt

### 疑似文件
- 待定位

### 建议 lint / 回归
- 待补
- 置信度：0.95

---
来源：R1-010（audit-dsh/aud-dsh-03）· 2026-11-26 Round 1 只读审核。
修复时必须补测试；合并前必须通过本地质量门禁。