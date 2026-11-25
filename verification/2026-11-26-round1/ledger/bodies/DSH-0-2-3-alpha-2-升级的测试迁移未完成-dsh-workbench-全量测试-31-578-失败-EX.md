## 严重级 P1 · platform · 0.2.1-alpha.5 -> 0.2.3-alpha.2 升级 / 质量门禁

### 期望
升级后 integrations/dsh-workbench 测试在 0.2.3 环境全绿，或明确 skip 并说明前提；CI source 门可通过。

### 实际
node --test integrations/dsh-workbench/test/*.test.mjs 得到 578 tests / 546 pass / 31 fail / 1 skipped / EXIT=1。至少 4 项为确定性迁移缺口：personal-runtime-image.test.mjs:61/62 与 :93 仍构造 {overlays}，而 0.2.3 dsh-app-boot readProfilePatches 读取 context.overlayPaths（lib/index.js:8800 抛 undefined.flatMap）；:75 使用 0.2.3 已不再导出的 official.PROFILE_TEMPLATES（抛 reading 'web'）；personal-runtime-build-mirror.test.mjs:22 仍断言旧镜像 digest。另有 4 项 reading 'fiber'、metaontoos-agent-preset.test.mjs:93 'Official preset services are not ready.'、recognition-runtime 0!==2、YAMLException unknown tag !<tag:yaml.org,2002:js>（测试用 plain js-yaml 解析 0.2.3 bundle 的 !ctx.get 标签）。部分失败还叠加本地 integrations/dsh-workbench/node_modules 仍为 0.2.1 的陈旧安装。

### 复现
cd D:\Hermes\Workspace\10_Projects\MetaPlatform-Ontology; node --test integrations/dsh-workbench/test/*.test.mjs; echo EXIT=$LASTEXITCODE

### 证据
- verification/2026-11-26-round1/v3-dsh-platform/dsh-tests.log（失败清单与堆栈）; integrations/dsh-workbench/test/personal-runtime-image.test.mjs:61-62,75,93; integrations/dsh-workbench/test/personal-runtime-build-mirror.test.mjs:22; integrations/dsh-workbench/.local/node_modules/@deepseek-ai/dsh-app-boot/lib/index.js:8800; .github/workflows/ci.yml:70-110（npm ci 后执行 npm run setup，再跑全量测试，故 CI 会真实复现而非 skip）

### 疑似文件
- 待定位

### 建议 lint / 回归
- 待补
- 置信度：0.95

---
来源：R1-008（audit-dsh/aud-dsh-01）· 2026-11-26 Round 1 只读审核。
修复时必须补测试；合并前必须通过本地质量门禁。