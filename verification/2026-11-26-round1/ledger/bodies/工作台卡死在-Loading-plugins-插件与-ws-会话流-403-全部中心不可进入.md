## 严重级 P1 · platform · 工作台可用性（数据中心/应用中心/AI 中心入口）

### 期望
dev-login 后 /workbench 应加载插件并渲染五个中心导航；个人运行时 ready 时应可恢复。

### 实际
01:14–01:26 连续 4 次（含全新浏览器上下文 + 新 dev-login）加载 25s 仍只剩 “HARNESS Loading plugins…”，root innerHTML 273B；控制台反复 ws://127.0.0.1:9230/ingest 403、插件资源 403、[session-status] “该会话流未获准访问”；同时 GET /metaontoos-platform/personal-runtime → 200 {"status":"ready","accountId":"0c70afbb-…"}。01:10 同一 Playwright 方式曾成功渲染并截图 11/12/13。

### 复现
playwright: goto http://127.0.0.1:3103/metaontoos-platform/auth/dev-login → 等待跳 /workbench → 等待 25s → body 文本仍为 Loading plugins…；脚本 scripts/blank-diag.mjs、scripts/fresh-session.mjs。

### 证据
- verification/2026-11-26-round1/v2-data-app/raw/blank-diag.json（console 403 序列 + at3000..at25000 全为 273B）；verification/2026-11-26-round1/v2-data-app/raw/fresh-session.json（新会话同样卡死，personal-runtime ready）；verification/2026-11-26-round1/v2-data-app/screenshots/50-blank-diag.png；verification/2026-11-26-round1/v2-data-app/screenshots/11-data-center.png、12-application-center.png、13-ai-center.png（此前正常）

### 疑似文件
- 待定位

### 建议 lint / 回归
- 待补
- 置信度：0

---
来源：R1-004（audit-data/UI-001）· 2026-11-26 Round 1 只读审核。
修复时必须补测试；合并前必须通过本地质量门禁。