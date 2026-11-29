# R4e · 数据服务发布面（T4.4，迁移 0039）

**日期：** 2026-11-05
**分支：** `feat/r4e-data-services`（基线 `main` = `bd4403a4`，含 R4d 合并 `e5712401`）
**范围：** T4.4 数据服务发布面——只读契约草稿/发布/停用、不可变发布版本、消费方注册与批准、每小时配额、幂等调用与调用证据、工作台服务目录页；宿主白名单。
**迁移：** `backend/migrations/0039_data_services.sql`（manifest `data` 组，排在 0038 之后）。

## 1 迁移 0039

| 表 | 关键列与约束 |
| --- | --- |
| `metaontoos_data.data_services` | `workspace_id`、`id uuid`、`name`（1–120）、`revision`（≥1）、`definition jsonb`（对象）、`digest`（64 hex）、`status`（`draft`/`published`/`retired`）、`created_by`、`created_at`/`updated_at`、`published_at`；PK `(workspace_id,id)`；`(workspace, updated_at desc, id)` 索引 |
| `metaontoos_data.data_service_versions` | `workspace_id`、`service_id`、`revision`、`definition jsonb`、`digest`、`created_by`、`created_at`；PK `(workspace_id,service_id,revision)`；FK → 服务（`ON DELETE RESTRICT`）；`(workspace, service, revision desc)` 索引 |
| `metaontoos_data.data_service_consumers` | `workspace_id`、`service_id`、`consumer_id`（1–200）、`label`（≤120）、`status`（`pending`/`active`/`revoked`）、`quota_per_hour`（0–1,000,000）、`created_by`、`created_at`、`approved_by`、`approved_at`；PK `(workspace,service,consumer)`；FK → 服务（`ON DELETE RESTRICT`）；`(workspace, service, status)` 索引 |
| `metaontoos_data.data_service_invocations` | `workspace_id`、`id uuid`、`service_id`、`service_revision`、`consumer_id`、`request_id`（1–200）、`at`、`status`（`succeeded`/`failed`/`denied`/`quota_exceeded`）、`row_count`、`duration_ms`、`error_code`、`evidence jsonb`；PK `(workspace,id)`；FK → 服务（`ON DELETE RESTRICT`）；唯一索引 `(workspace,service_id,consumer_id,request_id)`；`(workspace, service, at desc)` 索引 |

- 四表均 `ENABLE/FORCE ROW LEVEL SECURITY`，`workspace_scope` 策略按 `metaontoos.workspace_id` 隔离。
- 应用角色：服务/消费方/调用表 `SELECT/INSERT/UPDATE`；发布版本表仅 `SELECT/INSERT`，并加 `BEFORE UPDATE OR DELETE` 触发器 `reject_data_service_version_mutation()`，即使拥有表也不能改写已发布契约（测试用 admin 直接 UPDATE/DELETE 验证被拒绝）。
- 回滚注释完整：撤销授权 → 删触发器/函数 → 按调用、消费方、版本、服务顺序删表。`tests/data-services.test.ts` 在一次性库事务内真实执行回滚并抛错回滚，核对四表与函数消失、应用态四表与触发器仍在。
- 配额语义：`quota_per_hour = 0` 表示不限；正整数是最近 60 分钟内成功调用数的**含上限**（达到即拒绝）。

## 2 契约定义与发布（M2）

```json
{"source":{"kind":"asset|dataset|metric|compute","id":"...","version":1?},
 "columns":["..."],
 "filters":[{"columnId":"...","op":"eq|ne|gt|gte|lt|lte|contains|in","value":...}],
 "maxRows":1,
 "description":"..."?}
```

- 键集合严格校验（未知键/类型/来源形态 → `422 INVALID_DATA_SERVICE`）；输出列 1–50、过滤 0–20、`in` 取值 1–100、`maxRows` 1–1000、说明 ≤500 字。
- 来源：
  - `asset` / `dataset`：沿用 R4c 的有界来源读取（资产 20,000 行上限、数据集读取当前完整成功运行），列解析在**当前身份剔除掩码字段之后**的结构上进行。
  - `metric`：引用 `status='active'` 的指标定义；`version` 固定历史修订（缺省当前修订）。契约列是指标声明的**度量/维度标识**（grain 存在时允许保留 `time`）；过滤引用指标已声明的来源列。
  - `compute`：引用 `status='active'` 的计算定义；只能固定当前修订（无历史版本），契约列是编译后的输出列标识。
- 只读：没有写动作、没有调用方 SQL/表达式；所有执行都经底层来源的授权与字段掩码。
- `digest = sha256(规范化 JSON)`。POST 创建 `revision=1` 草稿；PUT 必须携带当前 `revision` 做 CAS，草稿更新 `revision+1`；已发布契约的 PUT 会生成 `revision+1` 的**新草稿**并把 `published_at` 置空，必须重新发布；已停用契约不能再修改。
- `POST :id/publish`：校验来源仍存在/可用、契约列与过滤仍可解析，然后向 `data_service_versions` 追加不可变版本并置为 `published`。重复发布同一修订返回 `409 SERVICE_ALREADY_PUBLISHED`。
- `POST :id/retire`：置为 `retired`（幂等）；历史契约版本与调用记录保留，调用返回 `409 SERVICE_NOT_PUBLISHED`。

### API

| 方法/路径 | 合同 |
| --- | --- |
| `GET /api/data/services` | 最近 100 条服务（含 `invocationCount`）；不接受查询参数 |
| `POST /api/data/services` | `{name, definition}`；创建草稿 revision 1 |
| `GET /api/data/services/:id` | 详情 + 最近 50 条发布版本摘要 |
| `PUT /api/data/services/:id` | `{revision, name?, definition?}`；CAS；已发布 → 新草稿修订 |
| `POST /api/data/services/:id/publish` | 发布当前修订；写不可变版本 |
| `POST /api/data/services/:id/retire` | 停用；历史保留 |

## 3 消费方、配额与调用（M3）

| 方法/路径 | 合同 |
| --- | --- |
| `GET /api/data/services/:id/consumers` | 创建者看全部；消费方只看到自己；含最近 60 分钟成功调用数 |
| `POST /api/data/services/:id/consumers` | `{consumerId?, label?, quotaPerHour?}`；默认当前身份；初始 `pending`；非创建者只能注册自己 |
| `POST /api/data/services/:id/consumers/:consumer/approve` | 仅创建者；`pending → active`（已批准幂等） |
| `POST /api/data/services/:id/consumers/:consumer/revoke` | 仅创建者；`pending/active → revoked`（幂等） |
| `POST /api/data/services/:id/invoke` | `{requestId, consumerId?, filters?, limit?}`；发布且消费方已批准才执行 |
| `GET /api/data/services/:id/invocations` | `page/pageSize/from/to/consumerId/status`；创建者看全部，消费方只看自己 |

- 消费方 `revoked` 后再注册会回到 `pending`，必须重新批准；批准不会重置历史配额用量。
- 调用输入只包含 `requestId`、消费方、附加过滤与行数上限；`limit` 受契约 `maxRows` 进一步夹紧。过滤只能引用当前可读来源/契约输出列，未知列 `422 SERVICE_UNKNOWN_COLUMN`、类型不符 `422 SERVICE_TYPE_MISMATCH`。
- 幂等：唯一索引 `(workspace, service, consumer, requestId)`。重复请求先查已有调用，成功记录返回冻结结果（`replayed=true`），失败/超配额记录返回同一错误；**不重复计数**。并发冲突用 `ON CONFLICT DO NOTHING` 后读回赢家。
- 配额：调用事务使用 `READ COMMITTED`，消费方行 `FOR UPDATE` 锁后统计最近 60 分钟 `status='succeeded'` 的行数；超限时先写入 `status='quota_exceeded'` 的调用记录再返回 `429 QUOTA_EXCEEDED`，不返回数据。
- 调用证据 `evidence`：`requestId`、服务 `{id,revision,digest}`、来源 `{kind,id,version,digest}`、`rowCount`、契约列、`maskedColumns`（当前身份字段掩码列表）、`durationMs`、成功时的有界结果快照或失败时的 `{code,message,status}`。结果快照上限 1 MiB，超过则记录 `SERVICE_RESULT_TOO_LARGE` 失败，不伪装成功。
- 未发布/未批准在写入调用记录之前拒绝（`409 SERVICE_NOT_PUBLISHED` / `403 CONSUMER_NOT_APPROVED`）；执行期失败（来源停用、未知列、权限拒绝）写入 `failed`/`denied` 记录。
- 与 `service_calls` 的关系：`data_service_invocations` 是**服务级**业务调用证据（含契约/来源/行数与结果），不替换既有的语义/内核路由调用日志 `service_calls`，两者并存。

## 4 工作台（M4）

- `DataServiceWorkspace` 在原有语义状态/已发布模型/调用证据之上新增 `DataServiceCatalogPanel`：
  - 服务列表：名称、状态、修订、来源类型、输出列数、行数上限、摘要、调用次数、更新时间；
  - 创建/编辑草稿：来源类型与来源（资产/数据集/指标/计算定义）、输出列复选（计算来源为编译输出标识文本）、基础过滤、`maxRows`、说明；保存后提示“已创建草稿”；
  - 详情：发布/停用、来源与摘要、已发布版本信息；
  - 消费方：注册（可选标识/名称/配额）、批准、撤销、配额与最近 60 分钟用量；
  - 调用测试：消费方选择、附加过滤、行数上限、自动生成 `requestId`，展示结果表、replay 提示与证据（服务修订/契约摘要/来源摘要/掩码字段）；
  - 调用记录：分页列表（状态/请求 id/行数/耗时/错误码）。
- 错误态齐全：401/403、未发布、未批准、超配额、未知列、来源停用、已发布、已停用、结果过大、空列表；窄屏沿用 `moo-dc-*` 单列布局；不提供任意 SQL/表达式输入。

## 5 验证（真实运行，2026-11-05）

- `npm run typecheck --prefix backend` **0 error**。
- `backend/tests/service-catalog.test.ts`（单元）**6/6**：定义/输入严格校验、规范化摘要、过滤解析与类型校验、列选择与行数截断、配额 0/含上限语义、幂等键稳定性。
- 一次性库 `node .local/scratch-db2.mjs "cd backend && npx tsx --test tests/data-services.test.ts"` **2/2**：迁移应用/回滚探针；草稿 CAS、发布写入不可变版本、已发布修改生成新草稿、版本触发器拒绝 admin 改写；消费方 pending/active/revoked、仅创建者可批准/修改/发布；调用成功/过滤/幂等重放（不重复计数）/未发布/未批准/超配额/失败证据；并发同 requestId 只落一条、配额竞争不超上限；指标与计算来源；调用记录分页与时间过滤；只读消费方历史隔离。
- `integrations/dsh-workbench/test/data-api-host.test.mjs` **31/31**：新增数据服务 CRUD/发布/停用/消费方/批准/撤销/调用/记录路由、固定方法与查询校验、身份字段与非法路径拒绝。
- `frontend/packages/workbench/tests/http-data-service.test.mjs` **13/13**（新增 2）：请求路径/方法/请求体、响应形状与证据一致性校验。
- `frontend/packages/workbench/tests/data-service-catalog.test.mjs` **4/4**：创建草稿字段、发布/审批/撤销/注册、调用与 replay/证据、权限/未发布/配额/空态。
- `node --test frontend/packages/workbench/tests/*.test.mjs` **621/621**。
- `npm test --prefix backend` **453 tests / 436 pass / 17 fail**（17 个均为既有验收库 / `METAONTOOS_ACCEPTANCE_MUTATIONS` 环境守卫，无新增失败）。
- `npm run typecheck --prefix frontend` 0 error；`npm run build --prefix frontend` 通过；`npm run typecheck --prefix integrations/dsh-workbench` 0 error。
- 未执行 `dev:restart` / `migrate:*`；未做浏览器走查；CI 未运行（GitHub Actions 账单停摆）。

## 6 边界

- 来源沿用 R4c 的 `asset`/`integration_datasets`、指标与计算定义；文件上传仍走 asset，数据集仅连接器物化。真实 Neo4j/HTTP 来源未在运行实例上直播验证。
- 契约过滤与列解析在每次调用时重新对照当前来源结构；来源结构变化/字段掩码变化会使调用失败并记录证据，不会静默返回旧结构。
- 配额窗口是滑动 60 分钟（按调用时间倒推），不是自然小时；计数只含 `succeeded`，失败/拒绝/超配额请求不占配额。
- `denied` 状态用于执行期 403（如来源字段完全不可读）；未发布/未批准在写入记录前拒绝，不产生调用记录。
- 调用结果冻结在 `evidence.result`（≤1 MiB），因此重放不需要重新读取来源；这也意味着结果正文会随调用记录保留在数据库中，列表接口不返回该正文。
- 指标来源的契约列以度量/维度标识表示，过滤仍引用指标声明的来源列；计算来源只能固定当前修订（计算定义没有历史版本）。
- 一次调用在请求内同步执行，受来源 20,000 行上限约束；10 万级数据量耗时未实测；harness 与固定实例环境存在差异。

## 7 语义对象来源（F3，2026-11-26）

- 新增 `semantic` 来源：`{"kind":"semantic","id":"<modelId>","modelVersion":"23.1","typeId":"object-poc-material"}`。`modelVersion` 是已发布本体版本字符串，`typeId` 是该版本的对象类型；不复用 metric/compute 的数值 `version`，避免改变既有契约语义。
- 解析严格拒绝 `semantic` 携带 `version`（包括 `null`），也拒绝非 semantic 来源携带 `modelVersion`/`typeId`；未知键仍为 `422 INVALID_DATA_SERVICE`。
- 执行经 `PlatformKernelService.semanticTable`：单次 authorization lease 内读取已发布模型；每个属性单独经 `object:read` 字段授权，hidden 属性**整列省略**，不返回空值占位；固定 `objectId`、`revision` 两列。
- 有界：行数 1–1000，结果 2 MiB 上限（`413 SEMANTIC_RESPONSE_TOO_LARGE`），读取期间 dataRevision 变化返回 `409 SEMANTIC_REVISION_CHANGED`；不提供任意 Cypher/SQL。
- 调用证据 `source` 增加可选 `modelVersion`/`typeId`；来源 digest 绑定 `model.digest`、`typeId` 与 `dataRevision`，同一服务不会把不同数据修订的响应混为同一来源。
- 工作台来源类型增加“语义对象”，版本选项来自 semantic catalog（如 `local-ontology · 23.1`），对象类型来自所选版本的 `objectTypes`，输出列从该类型首个对象推导；空对象类型不会伪造列。
- 调用分页：`POST /api/data/services/:id/invoke` 支持 `page/pageSize`（`pageSize` 1–1000 且不得超过服务契约 `maxRows`，`page` 1–1,000,000），与 `limit` 任一互斥；不传 `pageSize` 时取 `limit` 或契约 `maxRows`，显式 `pageSize` 超过服务上限返回 `422 SERVICE_PAGE_SIZE_EXCEEDED`，不静默截断。结果与证据都带 `{page,pageSize,total,totalPages}`，行窗口不重不漏；越界返回 `422 SERVICE_PAGE_OUT_OF_RANGE`。语义来源无过滤深页通过已发布 page API 读取；有过滤时按固定 `dataRevision` 扫描全部分页并只保留目标匹配窗口，因此 1000 行之后的匹配也能返回，分页期间版本/结构变化返回 `409 SEMANTIC_REVISION_CHANGED`。工作台对语义来源显示页码/每页行数并展示当前页与总行数，默认每页不超过服务上限。
- 已验证：`local-ontology@23.1` 的 `object-poc-material` 返回 2 行，`pageSize=1` 返回 1 行，缺失模型 404、数字版本 422；字段权限由 `semanticTable` 单测覆盖，但尚未用带 masked principal 的运行态账号演示。分页契约由 `service-catalog` 与一次性库 `data-services` 用例覆盖，运行态探针见 `verification/2026-11-26-round1/acceptance/f3-semantic/`。
