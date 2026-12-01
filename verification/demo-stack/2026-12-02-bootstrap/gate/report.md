# 演示就绪门禁报告

| 项目 | 内容 |
| --- | --- |
| 目标 | `http://127.0.0.1:3107/metaontoos-platform` |
| 时间 | 2026-12-01T18:07:13.874Z |
| 会话 | dev-login 自动登录 |
| 判定 | **FAIL** |

## 清洁度（CLEAN）

| 检查 | 结果 | 说明 |
| --- | --- | --- |
| CLEAN-ontology-active | UNVERIFIED | 本体中心·当前生效模型 不可读（HTTP 404），该项未覆盖 |
| CLEAN-registration-context | UNVERIFIED | 本体中心·注册上下文 不可读（HTTP 503），该项未覆盖 |
| CLEAN-version-list | PASS | 版本列表·内核模型目录（版本列表） 清洁 |
| CLEAN-data-services | PASS | 数据中心·数据服务列表 清洁 |
| CLEAN-data-assets | PASS | 数据中心·数据目录首屏 清洁 |
| CLEAN-semantic-catalog | PASS | 数据中心·业务对象目录 清洁 |
| CLEAN-apps | UNVERIFIED | 应用中心·应用编排列表 不可读（HTTP 404），该项未覆盖 |
| CLEAN-proposals | UNVERIFIED | 应用中心·业务提案列表 不可读（HTTP 403），该项未覆盖 |
| CLEAN-ai-employees | PASS | AI 中心·数字员工 清洁 |
| CLEAN-knowledge-documents | PASS | AI 中心·知识文档 清洁 |
| CLEAN-shared-state | PASS | 共享配置·成员/角色/执行策略 清洁 |
| CLEAN-COVERAGE-本体中心 | UNVERIFIED | 本体中心 没有可读采集项，清洁度未覆盖 |
| CLEAN-COVERAGE-应用中心 | UNVERIFIED | 应用中心 没有可读采集项，清洁度未覆盖 |

## 版本一致性/演示闭环（CONSIST）

| 检查 | 结果 | 说明 |
| --- | --- | --- |
| CONSIST-C1 | UNVERIFIED | registration-context 不可读（HTTP 503） |
| CONSIST-C2 | FAIL | 没有可读的生效模型（HTTP 404）——五中心业务面不可演示 |
| CONSIST-C3 | UNVERIFIED | 业务对象首屏不可读（HTTP ERR），无法核对实例数 |
| CONSIST-C4 | UNVERIFIED | 没有启用中的语义数据服务（共 0 个语义服务），无法核对版本绑定 |
| CONSIST-C6 | UNVERIFIED | 生效模型里没找到物料/库存/供应商对象，无法核对演示主线实例数 |
| CONSIST-C5 | UNVERIFIED | 应用列表不可读（HTTP 404） |
