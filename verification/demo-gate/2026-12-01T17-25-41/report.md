# 演示就绪门禁报告

| 项目 | 内容 |
| --- | --- |
| 目标 | `http://127.0.0.1:3103/metaontoos-platform` |
| 时间 | 2026-12-01T17:25:41.184Z |
| 会话 | dev-login 自动登录 |
| 判定 | **FAIL** |

## 版本一致性/演示闭环（CONSIST）

| 检查 | 结果 | 说明 |
| --- | --- | --- |
| CONSIST-C1 | PASS | registration-context 200：local-ontology@auto-23（revision 28） |
| CONSIST-C2 | PASS | 生效模型 snapshot-5，34 个对象类型 |
| CONSIST-C3 | PASS | 生效版本业务对象实例共 1224 条 |
| CONSIST-C4 | FAIL | 语义服务绑定版本 ≠ 生效版本 snapshot-5：F5 恢复的语义物料只读服务→23.1；A10 语义影响验收服务→23.1；F3 语义物料只读服务→23.1 |
| CONSIST-C6 | FAIL | 演示主线对象实例不足：演示对象 物料（物料）=0，演示对象 库存（库存情况）=0，演示对象 供应商（供应商）=0 |
| CONSIST-C5 | FAIL | 已发布应用 1 个（演示需要 ≥3 个业务应用），共 1 个 |
