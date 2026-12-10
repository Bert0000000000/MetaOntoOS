# 演示就绪门禁报告

| 项目 | 内容 |
| --- | --- |
| 目标 | `http://127.0.0.1:3107/metaontoos-platform` |
| 时间 | 2026-12-02T05:17:47.751Z |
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
| CLEAN-demo-object-物料 | PASS | 数据中心·release 数据面 · 物料 v1.1 清洁 |
| CLEAN-demo-object-库存 | PASS | 数据中心·release 数据面 · 库存 v1.0 清洁 |
| CLEAN-demo-object-供应商 | PASS | 数据中心·release 数据面 · 供应商 v1.0 清洁 |

## 版本一致性/演示闭环（CONSIST）

| 检查 | 结果 | 说明 |
| --- | --- | --- |
| CONSIST-C1 | PASS | registration-context 200：demo-ontology@snapshot-9（revision 0） |
| CONSIST-C2 | PASS | 生效模型 snapshot-9，7 个对象类型 |
| CONSIST-C3 | PASS | 物料@1.1=24，库存@1.0=48，供应商@1.0=8；全量 146 对象 / 216 关系（7 个类型，1 个语义回退计数） |
| CONSIST-C4 | PASS | 3 个服务显式 pin 1.0，pin 版本数据仍为 物料@1.0=24，库存@1.0=48，供应商@1.0=8 |
| CONSIST-C6 | PASS | 演示主线 release 数据：物料@1.1=24，库存@1.0=48，供应商@1.0=8 |
| CONSIST-C7 | FAIL | 平台状态基线异常：库存 INV-0003=25（期望 22） |
| CONSIST-C8 | PASS | 权限矩阵：admin allow；planner/warehouse shared:manage deny；buyer application:write deny；viewer data:read 掩码含安全库存；两个演示组无角色、无 * 授权 |
| CONSIST-C5 | PASS | 已发布应用 3 个（演示需要 ≥3 个业务应用），共 3 个 |

## 发布后数据可用性（PUBLISH）

| 检查 | 结果 | 说明 |
| --- | --- | --- |
| PUBLISH-01 | PASS | 发布后 active 数据面正常：物料=24，库存=48，供应商=8（未提供期望计数，仅校验非空） |
| PUBLISH-02 | PASS | pin 版本数据面仍可读，显式版本契约成立：物料@1.0=24，库存@1.0=48，供应商@1.0=8 |
