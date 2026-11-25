## 严重级 P2 · platform · feature policy 测试 / 依赖声明

### 期望
测试需要直接 import 的包必须在 package.json 显式声明，或从 .local 安装根解析。

### 实际
dsh-feature-policy.test.mjs:91 createRequire(new URL('../package.json', import.meta.url)) 后 :96 require.resolve('@deepseek-ai/dsh-agent-team')，但 integrations/dsh-workbench/package.json 只声明 @deepseek-ai/dsh，agent-team 是 0.2.3 的传递依赖；本地 stale 0.2.1 安装下直接失败，CI 下依赖 hoist 才可能成功，属脆弱假设。

### 复现
node --test integrations/dsh-workbench/test/dsh-feature-policy.test.mjs（本地 0.2.1 安装：Cannot find module '@deepseek-ai/dsh-agent-team'）

### 证据
- integrations/dsh-workbench/test/dsh-feature-policy.test.mjs:91,96; integrations/dsh-workbench/package.json; dsh-tests.log 堆栈; integrations/dsh-workbench/.local/node_modules/@deepseek-ai/dsh-agent-team/package.json（0.2.3-alpha.2 存在）

### 疑似文件
- 待定位

### 建议 lint / 回归
- 待补
- 置信度：0.9

---
来源：R1-017（audit-dsh/aud-dsh-10）· 2026-11-26 Round 1 只读审核。
修复时必须补测试；合并前必须通过本地质量门禁。