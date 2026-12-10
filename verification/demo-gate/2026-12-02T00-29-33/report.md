# 演示就绪门禁报告

| 项目 | 内容 |
| --- | --- |
| 目标 | `http://127.0.0.1:3107/metaontoos-platform` |
| 时间 | 2026-12-02T00:29:33.801Z |
| 会话 | dev-login 自动登录 |
| 判定 | **PASS** |

## 版本一致性/演示闭环（CONSIST）

| 检查 | 结果 | 说明 |
| --- | --- | --- |
| CONSIST-C1 | PASS | registration-context 200：demo-ontology@1.0（revision 0） |
| CONSIST-C2 | PASS | 生效模型 1.0，7 个对象类型 |
| CONSIST-C3 | PASS | 生效版本业务对象实例共 146 条 |
| CONSIST-C4 | PASS | 3 个启用语义服务均绑定生效版本 1.0 |
| CONSIST-C6 | PASS | 演示主线对象均有实例：演示对象 物料（物料）=24，演示对象 库存（库存情况）=48，演示对象 供应商（供应商）=8 |
| CONSIST-C5 | PASS | 已发布应用 3 个（演示需要 ≥3 个业务应用），共 3 个 |
