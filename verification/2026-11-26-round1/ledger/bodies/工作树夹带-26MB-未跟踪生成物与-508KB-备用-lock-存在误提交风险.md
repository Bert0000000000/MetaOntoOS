## 严重级 P2 · platform · 提交边界 / 质量门禁

### 期望
生成物（.archify/.rsi/graphify-out、备用 package-lock.npmmirror.json、临时脚本）不入库或在 .gitignore 中显式排除。

### 实际
未跟踪：.archify/（58 文件 7.7MB）、graphify-out/（57 文件 18.7MB）、.rsi/（26 文件 54KB）、integrations/dsh-workbench/package-lock.npmmirror.json（508KB）、backend/scripts/rehearse-g5-models.ts、scripts/verify-phase5-local.ps1。与 0.2.3 升级混在同一工作树，git add -A 会一并提交。

### 复现
git status --porcelain; (Get-ChildItem .archify,graphify-out -Recurse -File | Measure-Object Length -Sum).Sum

### 证据
- git status --porcelain 输出; verification/2026-11-26-round1/v3-dsh-platform/wip-status.txt

### 疑似文件
- 待定位

### 建议 lint / 回归
- 待补
- 置信度：1

---
来源：R1-011（audit-dsh/aud-dsh-04）· 2026-11-26 Round 1 只读审核。
修复时必须补测试；合并前必须通过本地质量门禁。