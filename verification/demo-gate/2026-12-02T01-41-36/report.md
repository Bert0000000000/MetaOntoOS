# 演示就绪门禁报告

| 项目 | 内容 |
| --- | --- |
| 目标 | `http://127.0.0.1:3107/metaontoos-platform` |
| 时间 | 2026-12-02T01:41:36.261Z |
| 会话 | dev-login 自动登录 |
| 判定 | **FAIL** |

## 清洁度（CLEAN）

| 检查 | 结果 | 说明 |
| --- | --- | --- |
| CLEAN-ontology-active | PASS | 本体中心·当前生效模型 清洁 |
| CLEAN-registration-context | PASS | 本体中心·注册上下文 清洁 |
| CLEAN-version-list | PASS | 版本列表·内核模型目录（版本列表） 清洁 |
| CLEAN-data-services | PASS | 数据中心·数据服务列表 清洁 |
| CLEAN-data-assets | PASS | 数据中心·数据目录首屏 清洁 |
| CLEAN-semantic-catalog | PASS | 数据中心·业务对象目录 清洁 |
| CLEAN-apps | PASS | 应用中心·应用编排列表 清洁 |
| CLEAN-proposals | PASS | 应用中心·业务提案列表 清洁 |
| CLEAN-ai-employees | PASS | AI 中心·数字员工 清洁 |
| CLEAN-knowledge-documents | PASS | AI 中心·知识文档 清洁 |
| CLEAN-shared-state | PASS | 共享配置·成员/角色/执行策略 清洁 |
| CLEAN-semantic-objects | PASS | 数据中心·业务对象首屏（demo-ontology@snapshot-9） 清洁 |
| CLEAN-demo-object-物料 | PASS | 数据中心·演示对象 物料（物料） 清洁 |
| CLEAN-demo-object-库存 | PASS | 数据中心·演示对象 库存（库存情况） 清洁 |
| CLEAN-demo-object-供应商 | PASS | 数据中心·演示对象 供应商（供应商） 清洁 |

## 版本一致性/演示闭环（CONSIST）

| 检查 | 结果 | 说明 |
| --- | --- | --- |
| CONSIST-C1 | PASS | registration-context 200：demo-ontology@snapshot-9（revision 0） |
| CONSIST-C2 | PASS | 生效模型 snapshot-9，7 个对象类型 |
| CONSIST-C3 | FAIL | 生效版本业务对象实例为 0 条：数据绑在别的版本上，演示第二幕会点开是空的 |
| CONSIST-C4 | FAIL | 语义服务绑定版本 ≠ 生效版本 snapshot-9：演示·供应商评分→1.0；演示·库存健康→1.0；演示·物料主数据→1.0 |
| CONSIST-C6 | FAIL | 演示主线对象实例不足：演示对象 物料（物料）=0，演示对象 库存（库存情况）=0，演示对象 供应商（供应商）=0 |
| CONSIST-C5 | PASS | 已发布应用 3 个（演示需要 ≥3 个业务应用），共 3 个 |
