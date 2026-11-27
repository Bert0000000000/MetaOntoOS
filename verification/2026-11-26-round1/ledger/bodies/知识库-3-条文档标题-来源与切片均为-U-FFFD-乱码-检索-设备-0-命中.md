## 严重级 P1 · platform · 知识库：接入来源、检索、条目

### 期望
文档标题/sourceRef/切片应保留原始中文（如“设备维护说明”），检索“设备”应命中对应文档。

### 实际
GET /api/knowledge/documents 200 返回 3 条，title 与 sourceRef 全为 U+FFFD（如 0e4bac89-… “��Ӧ��׼…”）；POST /api/knowledge/search {"query":"设备"} → 200 {"items":[],"hiddenFields":[]}，3 篇文档 0 命中；POST /api/knowledge/similar 返回 3 个 chunk，title/text 同样乱码。

### 复现
1) 用 Bearer+Cookie+Origin 直连 GET http://127.0.0.1:3104/api/knowledge/documents?page=1&pageSize=20；2) POST /api/knowledge/search {"query":"设备"}；3) POST /api/knowledge/similar {"query":"设备"}。脚本 scripts/api-battery-direct.mjs。

### 证据
- verification/2026-11-26-round1/v2-data-app/raw/api-battery-direct.json（knowledge.documents / knowledge.search / knowledge.similar 探针）；verification/2026-11-26-round1/v2-data-app/raw/gateway-routes.json（3103 宿主代理返回同样乱码）

### 疑似文件
- 待定位

### 建议 lint / 回归
- 待补
- 置信度：0

---
来源：R1-003（audit-data/KB-001）· 2026-11-26 Round 1 只读审核。
修复时必须补测试；合并前必须通过本地质量门禁。