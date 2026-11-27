# Round 7：应用、AI 与数据消费能力补齐（2026-11-27）

本轮把 Round 6 验收剩余的 D1/D2/F4/D3/F5 从设计缺口补为可运行能力，并修复发布态设备实例明细。

## 1. 应用 authoring 与补偿（D1/D2）

- 迁移 `backend/migrations/0045_application_authoring.sql`，新增 `metaontoos_application.apps`（应用草稿、发布定义、状态与修订）。
- API：`POST /api/application/apps/list`、`GET /apps/:id`、`POST /apps/save`、`POST /apps/:id/publish`、`POST /apps/:id/retire`、`POST /proposals/:id/compensate`。
- 发布校验：active 本体版本、对象/动作/流程已发布、来源可用、身份规则、线性流程、表单字段为对象平台属性；通过后固化 `publishedDefinition` 与 provider。
- 补偿：仅 human、已成功且同一确认账号；校验 digest/revision、完整扫描后 CAS 回退 before，写 compensated 状态、审计与幂等回执；冲突 409 保持 succeeded。
- 前端应用中心新增“应用编排”tab；宿主 `application-api-host` 补齐白名单。

## 2. AI 员工本体版本绑定（F4）

- `EmployeeConfig` 新增 `ontology:{modelId,version}|null`；旧配置可解析为 `null`，但发布时必须绑定已发布版本。
- 发布与运行时校验：当前 active 可直接通过；历史已发布版本经 `PlatformKernelService.catalog()` 校验；绑定版本写入发布配置并在 runtime employees/version 详情返回，不随 active 漂移。
- 前端员工编辑器增加本体版本选择；宿主补齐 `employees/:id/versions/:version`。

## 3. 知识接入强制数据中心来源（D3）

- `POST /api/knowledge/documents` 必须携带 `source:{kind:'dataset'|'asset',id}`；拒绝缺失、结构错误、不存在或停用的来源，同一内容冲突返回 409。
- 来源解析只读数据中心表，不写 `asset_views`；文档记录 `source_id`、`source_digest`。
- 迁移 `0046_knowledge_data_source.sql`；前端知识接入改为选择数据中心来源；宿主增加只读来源转发测试。

## 4. 数据服务退役与旧消费方过渡（F5）

- 退役服务 invoke 返回 410 `SERVICE_RETIRED`，并保持幂等；更新 `409`、恢复路径通过“以旧定义重建”完成。
- 新增 `DataServiceCatalogPanel` 的重建入口；测试覆盖退役、更新冲突、恢复和同一消费者新旧服务并存。
- 发布态对象实例：`metaontoos_object_instances` 返回 semantic samples、去重 files 与 `filesAvailable`，不再把未知来源硬编码为空；`object_query` 的 `BOUND_SOURCE_UNAVAILABLE` 明确引导到 instance 证据。

## 5. 验证

- backend typecheck 0；一次性库定向测试 33/33；workbench 749/749；DSH 589/588/1 skip；frontend build；gate 28/28。
- 运行态：应用 `acb6ec56-66f2-461b-a041-498f579674f5` 发布、提案执行与补偿；员工 `18fa3696-…`/`97e7fdf0-…` 分别固定 23.1/snapshot-5；知识来源 asset 入库；F5 退役 410/新服务 200；发布态设备 DEMO-E001/E002/E003 可从 DSH Agent 查询。
- 证据：`verification/2026-11-26-round1/acceptance/{d1d2-app-flow.json,f4-ontology-binding.json,d3-knowledge-source.json,f5-retired-runtime.json,f5-transition/}`、`verification/2026-11-27-data-binding/`。

## 6. 边界

- 已发布应用不能直接编辑，需要退役后新建；表单/任务为内嵌最小定义，无独立任务分派 UI。
- 历史已发布员工若未重新保存发布，运行时 ontology 为 null。
- `object_query` 对旧发布态绑定仍返回 `BOUND_SOURCE_UNAVAILABLE`，精确聚合需继续修；当前明细走 instances。
- D4 的真实外部 provider/生产出网不在本轮本地环境内；本地网络策略与故障注入证据仍作为 D4 的运行态边界记录。
