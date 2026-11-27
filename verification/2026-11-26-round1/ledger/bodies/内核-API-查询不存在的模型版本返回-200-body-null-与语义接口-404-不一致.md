## 严重级 P2 · platform · 本体发布→数据对象目录→数据服务交叉验证

### 期望
未发布/不存在的版本应返回 404（语义接口 GET /api/data/semantic/objects?version=999 已是 404）。

### 实际
GET http://127.0.0.1:3104/api/ontology/kernel/models/local-ontology/versions/999 → 200，Content-Type JSON，body 为 null；同版本经语义接口 objects → 404。

### 复现
直连 3104：GET /api/ontology/kernel/models/local-ontology/versions/999（Bearer+Cookie+Origin），脚本 scripts/api-battery-direct.mjs。

### 证据
- verification/2026-11-26-round1/v2-data-app/raw/api-battery-direct.json（kernel.version.unknown 探针 200 null；semantic.objects.version.999 探针 404）

### 疑似文件
- 待定位

### 建议 lint / 回归
- 待补
- 置信度：0

---
来源：R1-005（audit-data/ONT-001）· 2026-11-26 Round 1 只读审核。
修复时必须补测试；合并前必须通过本地质量门禁。