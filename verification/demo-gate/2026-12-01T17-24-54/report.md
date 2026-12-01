# 演示就绪门禁报告

| 项目 | 内容 |
| --- | --- |
| 目标 | `http://127.0.0.1:3103/metaontoos-platform` |
| 时间 | 2026-12-01T17:24:54.382Z |
| 会话 | dev-login 自动登录 |
| 判定 | **FAIL** |

## 清洁度（CLEAN）

| 检查 | 结果 | 说明 |
| --- | --- | --- |
| CLEAN-ontology-active | FAIL | 本体中心·当前生效模型 命中 10 处阻断标记：ZZ/ACCEPTANCE |
| CLEAN-registration-context | FAIL | 本体中心·注册上下文 命中 5 处阻断标记：ZZ/TEST |
| CLEAN-version-list | FAIL | 版本列表·内核模型目录（版本列表） 命中 1 处阻断标记：ACCEPTANCE |
| CLEAN-data-services | FAIL | 数据中心·数据服务列表 命中 18 处阻断标记：R8/R7BIG/ACCEPTANCE |
| CLEAN-data-assets | PASS | 数据中心·数据目录首屏 清洁 |
| CLEAN-semantic-catalog | FAIL | 数据中心·业务对象目录 命中 1 处阻断标记：ACCEPTANCE |
| CLEAN-apps | FAIL | 应用中心·应用编排列表 命中 1 处阻断标记：ACCEPTANCE |
| CLEAN-proposals | PASS | 应用中心·业务提案列表 清洁 |
| CLEAN-ai-employees | FAIL | AI 中心·数字员工 命中 12 处阻断标记：F4/ACCEPTANCE |
| CLEAN-knowledge-documents | FAIL | AI 中心·知识文档 命中 2 处阻断标记：ACCEPTANCE |
| CLEAN-shared-state | FAIL | 共享配置·成员/角色/执行策略 命中 140 处阻断标记：C8/ACCEPTANCE/ZZ/R8 |
| CLEAN-semantic-objects | FAIL | 数据中心·业务对象首屏（local-ontology@snapshot-5） 命中 20 处阻断标记：R7BIG |

命中明细（前 50 条）：

| 中心/采集项 | 字段路径 | 值 | 规则 |
| --- | --- | --- | --- |
| 本体中心/ontology-active | `$.definition.objectTypes[33].properties[0].name` | ZZ-VERIFY-属性一 | ZZ |
| 本体中心/ontology-active | `$.definition.objectTypes[33].name` | ZZ-VERIFY-验证对象 | ZZ |
| 本体中心/ontology-active | `$.definition.relationTypes[38].name` | ZZ-VERIFY-关系一 | ZZ |
| 本体中心/ontology-active | `$.definition.sections.source.working.actions[0].description` | 验收演示专用：经授权维护业务伙伴状态；不改变产品动作语义。 | ACCEPTANCE |
| 本体中心/ontology-active | `$.definition.sections.source.working.objects[33].name` | ZZ-VERIFY-验证对象 | ZZ |
| 本体中心/ontology-active | `$.definition.sections.source.working.objects[33].identifier` | ZZ-VERIFY 临时身份说明：验证创建与发布链路。 | ZZ |
| 本体中心/ontology-active | `$.definition.sections.source.working.objects[33].properties[0].name` | ZZ-VERIFY-属性一 | ZZ |
| 本体中心/ontology-active | `$.definition.sections.source.working.relations[38].name` | ZZ-VERIFY-关系一 | ZZ |
| 本体中心/ontology-active | `$.definition.sections.source.releases[4].snapshot.actions[0].description` | 验收演示专用：经授权维护业务伙伴状态；不改变产品动作语义。 | ACCEPTANCE |
| 本体中心/ontology-active | `$.definition.sections.releases[4].snapshot.actions[0].description` | 验收演示专用：经授权维护业务伙伴状态；不改变产品动作语义。 | ACCEPTANCE |
| 本体中心/registration-context | `$.model.sources[6].name` | 文件：ZZ-BLACKBOX-设备台账.csv | ZZ |
| 本体中心/registration-context | `$.model.working.objects[38].discovery.semantics[4].constraints` | 样例日期均在未来（2026 年），可能是测试数据 | TEST |
| 本体中心/registration-context | `$.model.working.objects[39].description` | 「设备类别」为「加工设备」的设备，如示例中的黑盒测试机床。属于设备的一种（is-a）。 | TEST |
| 本体中心/registration-context | `$.model.working.objects[40].description` | 「设备类别」为「输送设备」的设备，如示例中的黑盒测试输送机。属于设备的一种（is-a）。 | TEST |
| 本体中心/registration-context | `$.model.working.bindings[39].name` | 文件来源：ZZ-BLACKBOX-设备台账.csv / CSV | ZZ |
| 版本列表/version-list | `$.items[16].modelId` | 本地初始化验收_20261026 | ACCEPTANCE |
| 数据中心/data-services | `$.items[0].name` | R8 验证服务 r8x-svc-mx2pl8ew | R8 |
| 数据中心/data-services | `$.items[1].name` | r7big-mx2it5ox-iz7sr-#85 多页过滤复测 | R7BIG |
| 数据中心/data-services | `$.items[2].name` | r5c-配额验收服务-mx2cdh5b | ACCEPTANCE |
| 数据中心/data-services | `$.items[2].definition.description` | 验收：按 active 语义模型 local-ontology@snapshot-5 的成品对象提供只读表格；数据来自真实物化运行。 | ACCEPTANCE |
| 数据中心/data-services | `$.items[3].name` | r5c-配额验收服务-mx2cct2z | ACCEPTANCE |
| 数据中心/data-services | `$.items[3].definition.description` | 验收：按 active 语义模型 local-ontology@snapshot-5 的成品对象提供只读表格；数据来自真实物化运行。 | ACCEPTANCE |
| 数据中心/data-services | `$.items[4].definition.description` | r4c 幂等/配额验收服务 | ACCEPTANCE |
| 数据中心/data-services | `$.items[5].definition.description` | r4c 端到端链路验收：资产导入→字段映射→语义对象只读服务，无 SQL、无直连 Cypher。 | ACCEPTANCE |
| 数据中心/data-services | `$.items[6].definition.description` | 验收：按已发布语义模型 local-ontology@23.1 的物料对象提供只读表格；无 SQL、无直连 Cypher，最多 20 行。 | ACCEPTANCE |
| 数据中心/data-services | `$.items[7].definition.description` | 验收：按已发布语义模型 local-ontology@23.1 的物料对象提供只读表格；无 SQL、无直连 Cypher，最多 20 行。 | ACCEPTANCE |
| 数据中心/data-services | `$.items[8].definition.description` | 验收：按已发布语义模型 local-ontology@23.1 的物料对象提供只读表格；无 SQL、无直连 Cypher，最多 20 行。 | ACCEPTANCE |
| 数据中心/data-services | `$.items[9].definition.description` | 验收：按已发布语义模型 local-ontology@23.1 的物料对象提供只读表格；无 SQL、无直连 Cypher，最多 20 行。 | ACCEPTANCE |
| 数据中心/data-services | `$.items[10].definition.description` | 验收：按 active 语义模型 local-ontology@snapshot-5 的成品对象提供只读表格；数据来自真实物化运行。 | ACCEPTANCE |
| 数据中心/data-services | `$.items[11].name` | A10 语义影响验收服务 | ACCEPTANCE |
| 数据中心/data-services | `$.items[11].definition.description` | 验收：用于 A10 模型级影响分析的语义数据服务，读取 local-ontology@23.1 物料对象。 | ACCEPTANCE |
| 数据中心/data-services | `$.items[12].name` | A10 资产影响验收服务 | ACCEPTANCE |
| 数据中心/data-services | `$.items[12].definition.description` | 验收：用于 A10 资产级影响分析的数据服务，读取演示设备台账前两列。 | ACCEPTANCE |
| 数据中心/data-services | `$.items[13].definition.description` | 验收：按已发布语义模型 local-ontology@23.1 的物料对象提供只读表格；无 SQL、无直连 Cypher，最多 20 行。 | ACCEPTANCE |
| 数据中心/semantic-catalog | `$.models[10].model.modelId` | 本地初始化验收_20261026 | ACCEPTANCE |
| 应用中心/apps | `$.items[0].name` | 验收应用-合作伙伴状态 | ACCEPTANCE |
| AI 中心/ai-employees | `$.employees[0].key` | f4-pin-ontology-23 | F4 |
| AI 中心/ai-employees | `$.employees[0].name` | F4 验收员工 23.1 | F4 |
| AI 中心/ai-employees | `$.employees[0].name` | F4 验收员工 23.1 | ACCEPTANCE |
| AI 中心/ai-employees | `$.employees[0].role` | 验收员工 | ACCEPTANCE |
| AI 中心/ai-employees | `$.employees[0].description` | F4 本体版本绑定运行态验收 | F4 |
| AI 中心/ai-employees | `$.employees[0].description` | F4 本体版本绑定运行态验收 | ACCEPTANCE |
| AI 中心/ai-employees | `$.employees[1].key` | f4-pin-ontology-snapshot | F4 |
| AI 中心/ai-employees | `$.employees[1].name` | F4 验收员工 snapshot-5 | F4 |
| AI 中心/ai-employees | `$.employees[1].name` | F4 验收员工 snapshot-5 | ACCEPTANCE |
| AI 中心/ai-employees | `$.employees[1].role` | 验收员工 | ACCEPTANCE |
| AI 中心/ai-employees | `$.employees[1].description` | F4 本体版本绑定运行态验收 | F4 |
| AI 中心/ai-employees | `$.employees[1].description` | F4 本体版本绑定运行态验收 | ACCEPTANCE |
| AI 中心/knowledge-documents | `$.items[0].title` | r4c-验收知识-1795983782905 | ACCEPTANCE |
| AI 中心/knowledge-documents | `$.items[1].title` | D3 资产来源验收 | ACCEPTANCE |

## 版本一致性/演示闭环（CONSIST）

| 检查 | 结果 | 说明 |
| --- | --- | --- |
| CONSIST-C1 | PASS | registration-context 200：local-ontology@auto-23（revision 28） |
| CONSIST-C2 | PASS | 生效模型 snapshot-5，34 个对象类型 |
| CONSIST-C3 | PASS | 生效版本业务对象实例共 1224 条 |
| CONSIST-C4 | FAIL | 语义服务绑定版本 ≠ 生效版本 snapshot-5：F5 恢复的语义物料只读服务→23.1；A10 语义影响验收服务→23.1；F3 语义物料只读服务→23.1 |
| CONSIST-C5 | FAIL | 已发布应用 1 个（演示需要 ≥3 个业务应用），共 1 个 |
