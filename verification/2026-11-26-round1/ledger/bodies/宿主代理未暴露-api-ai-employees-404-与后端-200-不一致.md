## 严重级 P3 · platform · 数字员工列表/团队与子代理入口

### 期望
AI 中心数字员工目录经 3103 宿主代理可读，或契约明确该端点仅供内部。

### 实际
GET http://127.0.0.1:3103/metaontoos-platform/ai-api/employees → 404 {"message":"本体接口不存在。"}；直连 GET http://127.0.0.1:3104/api/ai/employees → 200（2 名已发布员工）。ai-api-host 白名单无 /employees（ai-api-host.mjs:7）。

### 复现
Playwright dev-login 后同源 fetch /metaontoos-platform/ai-api/employees（无手加头）→ 404；直连 3104 同路径 → 200。

### 证据
- verification/2026-11-26-round1/v2-data-app/raw/clean-routes.json（employees 404）；verification/2026-11-26-round1/v2-data-app/raw/api-battery-direct.json（/api/ai/employees 200）；integrations/dsh-workbench/src/ai-api-host.mjs:7

### 疑似文件
- 待定位

### 建议 lint / 回归
- 待补
- 置信度：0

---
来源：R1-007（audit-data/AI-001）· 2026-11-26 Round 1 只读审核。
修复时必须补测试；合并前必须通过本地质量门禁。