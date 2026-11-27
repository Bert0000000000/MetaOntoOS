## 严重级 P1 · platform · personal-runtime 镜像可复现性门禁

### 期望
personal-runtime/Dockerfile:1 更新为新 digest 时，personal-runtime-build-mirror.test.mjs 同步更新断言。

### 实际
Dockerfile:1 为 node:24-bookworm-slim@sha256:dc26ae92c9fb15cf6b1d63e20f0944b2efe0f115b20e00be48fb23fceb061c54；测试仍断言 sha256:a5f4366e834695d5f363b920c104953a535d3a9864d1bdf74566a0ebe01daee5，实测 AssertionError（expected /^FROM node:24-bookworm-slim@sha256:a5f4366e.../）。

### 复现
cd D:\Hermes\Workspace\10_Projects\MetaPlatform-Ontology; node --test integrations/dsh-workbench/test/personal-runtime-build-mirror.test.mjs; echo EXIT=$LASTEXITCODE

### 证据
- integrations/dsh-workbench/personal-runtime/Dockerfile:1; integrations/dsh-workbench/test/personal-runtime-build-mirror.test.mjs:22; verification/2026-11-26-round1/v3-dsh-platform/dsh-tests.log

### 疑似文件
- 待定位

### 建议 lint / 回归
- 待补
- 置信度：1

---
来源：R1-009（audit-dsh/aud-dsh-02）· 2026-11-26 Round 1 只读审核。
修复时必须补测试；合并前必须通过本地质量门禁。