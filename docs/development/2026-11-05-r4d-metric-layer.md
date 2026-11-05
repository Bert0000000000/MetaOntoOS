# R4d · 指标语义层（T4.3，迁移 0038）

**日期：** 2026-11-05  
**分支：** `feat/r4d-metric-layer`（基线 `main` = `40251892`，含 R4c 合并 `07131f6a`）  
**范围：** T4.3 指标语义层——声明式 measure/dimension/filter/grain 定义、不可变版本历史、服务端编译聚合、版本 diff、同输入一致性对比；工作台指标定义入口；宿主白名单。  
**迁移：** `backend/migrations/0038_metric_definitions.sql`（manifest `data` 组，排在 0037 之后）。

## 1 迁移 0038

| 表 | 关键列与约束 |
| --- | --- |
| `metaontoos_data.metric_definitions` | `workspace_id`、`id uuid`、`name`（1–120）、`revision`（≥1）、`definition jsonb`（对象）、`digest`（64 hex）、`status`（`active`/`disabled`）、`created_by`、`created_at`/`updated_at`；PK `(workspace_id,id)`；`(workspace, updated_at desc, id)` 索引 |
| `metaontoos_data.metric_definition_versions` | `workspace_id`、`definition_id`、`revision`、`definition jsonb`、`digest`、`created_by`、`created_at`；PK `(workspace_id,definition_id,revision)`；FK `(workspace_id,definition_id)` → 定义（`ON DELETE RESTRICT`）；`(workspace, definition, revision desc)` 索引 |

- 两表均 `ENABLE/FORCE ROW LEVEL SECURITY`，`workspace_scope` 策略按 `metaontoos.workspace_id` 隔离。
- 应用角色：定义表 `SELECT/INSERT/UPDATE`；版本表仅 `SELECT/INSERT`。另加 `BEFORE UPDATE OR DELETE` 触发器 `reject_metric_version_mutation()`，即使拥有表也不能改写历史（测试用 admin 直接 UPDATE/DELETE 验证被拒绝）。
- 回滚注释完整：撤销授权 → 删触发器 → 删版本表 → 删定义表 → 删触发器函数。迁移只在事务内建表，不改已应用迁移。
- `tests/metric-layer.test.ts` 在一次性库事务内真实执行回滚语句并抛错回滚，核对两表与函数消失、回滚后应用态两表与触发器仍在。

## 2 定义模型（M2）

```json
{"source":{"kind":"asset|dataset","id":"..."},
 "measures":[{"id":"m1","name":"...","type":"count|sum|avg|min|max","columnId":"..."}],
 "dimensions":[{"id":"d1","name":"...","columnId":"..."}],
 "filters":[{"columnId":"...","op":"eq|ne|gt|gte|lt|lte|contains|in","value":...}],
 "grain":{"columnId":"...","unit":"day|week|month"}?}
```

- 键集合严格校验：未知键、错误类型、错误来源形态一律 `422 INVALID_METRIC_DEFINITION`。
- 度量 1–10、维度 0–20、过滤 0–20、`in` 取值 1–100；度量/维度标识须以字母开头、最多 64 位且不能重复；`time` 是保留的时间维度标识。
- 不支持表达式 DSL，调用方只提交列标识；列必须在当前来源结构中存在（资产与数据集来源沿用 R4c 的读取路径，先按当前身份剔除隐藏字段）。
- 类型约束：`count` 不接受列；`sum/avg` 仅数值列；`min/max` 只支持文本或数值列；大小比较（`gt/gte/lt/lte`）仅数值列；`contains` 仅文本列；grain 列必须是文本日期列。
- `digest = sha256(规范化 JSON)`；PUT 必须携带当前 `revision` 做 CAS，冲突返回 `409 REVISION_CONFLICT`。
- 每次创建/更新都向 `metric_definition_versions` 追加一条（revision +1），名称/状态单独变化也追加版本，保证历史连续；不提供物理删除，停用通过 `status='disabled'`。

### API

| 方法/路径 | 合同 |
| --- | --- |
| `GET /api/data/metrics` | 最近 100 条定义；不接受查询参数 |
| `POST /api/data/metrics` | `{name, definition}`；按当前来源结构编译校验，返回 revision 1 |
| `GET /api/data/metrics/:id` | 定义详情 + 最近 50 条版本摘要（`recentVersions`） |
| `PUT /api/data/metrics/:id` | `{revision, name?, definition?, status?}`；CAS 更新并追加版本 |
| `GET /api/data/metrics/:id/versions` | 最近 50 条版本摘要 |
| `GET /api/data/metrics/:id/versions/:revision` | 指定版本的完整定义与摘要 |
| `GET /api/data/metrics/:id/versions/:a/diff/:b` | 口径版本 diff（新增/删除/修改 + `BREAKING`/`COMPATIBLE`） |
| `POST /api/data/metrics/:id/query` | `{revision?, filters?, groupBy?, limit?, timeRange?}`；服务端编译并执行 |
| `POST /api/data/metrics/:id/consistency` | `{a?, b?, filters?, groupBy?, limit?, timeRange?}`；同输入双版本对比 |

权限沿用数据写权限：创建/更新要求 `dataPermission('write')`（完整数据范围、无隐藏字段）；列表/详情/版本/diff/查询/一致性要求读权限。所有读写都在工作区 RLS 与共享授权事务内裁决。

## 3 查询编译与执行（M3）

1. **输入白名单**：只允许 `revision`（缺省当前）、`filters`（只能引用已声明的 dimension/measure 列或 grain 列）、`groupBy`（已声明 dimension id 子集；有 grain 时可含保留 `time`）、`limit`（1–1000，缺省 1000）、`timeRange`（仅 grain 存在，`YYYY-MM-DD`，起点含、终点不含）。未知列 → `METRIC_UNDECLARED_COLUMN`，未知维度 → `METRIC_UNKNOWN_DIMENSION`，类型不符 → `METRIC_TYPE_MISMATCH`；不接受任何 SQL/表达式字段。
2. **来源读取**：复用 R4c `loadComputeSource`——资产读 `recognition_data_rows`，数据集读当前成功运行的 `integration_run_rows`（增量链），单来源最多 20,000 行，按当前身份的隐藏字段过滤；来源停用/不可用/超限均明确报错。
3. **执行顺序**：定义基础过滤 → 查询过滤 → 时间范围 → 分组（含可选时间桶）→ 度量聚合 → 稳定排序（分组键）→ `limit`。
4. **结果**：`{rows:[{dimensions,measures}], totals:{measures,rowCount}, evidence:{definitionRevision,digest,sourceDigest,rowCount,matchedRowCount,groupCount,truncated,generatedAt}}`。分组数超过 `limit` 时只返回前 `limit` 组并置 `truncated=true`，不显示为完整结果。无 `groupBy` 时返回一行空维度合计。
5. **时间桶**：`day` = `YYYY-MM-DD`，`month` = `YYYY-MM`，`week` = ISO `YYYY-Www`；无法解析的日期不计入时间桶/时间范围。
6. **版本钉住**：`revision` 指向历史版本时从不可变版本表读取定义；停用定义拒绝所有查询与一致性对比，但版本、diff 仍可读。

## 4 版本 diff 与一致性（M3）

- **diff**：按 source / measure / dimension / filter / grain 输出 `added`/`removed`/`modified`。
  - `COMPATIBLE`：新增度量、新增维度、仅修改显示名称。
  - `BREAKING`：删除度量/维度、修改度量类型或列、修改维度列、任何过滤增删改、来源变化、grain 增删改。
- **一致性**：同一 `filters/groupBy/limit/timeRange` 分别对 a/b 版本执行，比较行数、维度分组集合、逐组度量值与合计；返回 `consistent` 与 `onlyInA/onlyInB/rows/totals` 差异样本。默认 `a = max(1, current-1)`、`b = current`；不做“假装一致”。

## 5 前端（M4）

- `DataOperationsWorkspace` 新增“指标定义”面板（`DataMetricPanel.tsx`）：列表、创建/编辑（度量/维度/基础过滤/可选时间粒度）、版本历史、版本 diff、按版本查询（查询过滤/分组/limit）、一致性对比。
- 创建/编辑只提供列下拉与有界输入，不提供任意表达式/SQL；查询过滤的列下拉只包含定义声明的列，分组只包含声明的维度（有 grain 时含 `time`）。
- 停用、无权限、读取失败、未知列、类型不符、超限、版本缺失均为显式状态；`truncated` 显示为“仅显示前 N 组”。
- `http-data-service.ts` 新增指标 CRUD/版本/diff/查询/一致性方法，严格校验 UUID、revision、定义结构、查询输入、查询/一致性响应与摘要。

## 6 宿主白名单

`integrations/dsh-workbench/src/data-api-host.mjs`：

- `/metrics` 允许 `GET`/`POST`；`/metrics/:uuid` 允许 `GET`/`PUT`；`/metrics/:uuid/versions`、`/metrics/:uuid/versions/:n`、`/metrics/:uuid/versions/:a/diff/:b` 只允许 `GET`；`/metrics/:uuid/query`、`/metrics/:uuid/consistency` 只允许 `POST`。
- revision 路径段必须为正整数（1–999999）；所有指标 GET 不接受查询参数；其余同源/身份头/体积/JSON 规则不变。宿主测试覆盖新路由、非法 revision、查询参数、身份字段注入与方法不允许。

## 7 验证（真实运行，2026-11-05）

| 命令 | 结果 |
| --- | --- |
| `npm run typecheck --prefix backend` | 0 error |
| `npx tsx --test tests/metric.test.ts` | **6/6** |
| `node .local/scratch-db2.mjs "cd backend && npx tsx --test tests/metric-layer.test.ts"` | **2/2**（一次性库，含 0038 回滚探针） |
| `node --test integrations/dsh-workbench/test/data-api-host.test.mjs` | **30/30** |
| `npm run typecheck --prefix frontend` | 0 error |
| `node --test frontend/packages/workbench/tests/*.test.mjs` | **615/615** |
| `npm run build --prefix frontend` | 通过 |
| `npm run typecheck --prefix integrations/dsh-workbench` | 0 error |
| `npm test --prefix backend` | **447 tests / 430 pass / 17 fail**（全部为既有 `METAONTOOS_ACCEPTANCE_MUTATIONS` 环境守卫） |

真库用例覆盖：定义 CRUD 与 CAS；版本历史连续且触发器拒绝 UPDATE/DELETE；当前/历史版本查询；基础过滤、分组、按日/周/月时间桶、时间范围、截断；未声明列/未知维度/超限拒绝；版本 diff；一致性同/异结果；停用后查询/一致性被拒但历史与 diff 可读；0038 回滚探针。

未执行：`dev:restart`、`migrate:*`、浏览器走查、生产发布；CI 未运行（GitHub Actions 账单停摆）；完整 `test:db` 未在本地运行（scratch harness 只覆盖迁移与定向用例）。

## 8 边界与后续

- 来源只支持表资产与 `integration_datasets`；单来源、无 join（跨来源指标留后续）。
- grain 只支持 day/week/month 且列必须为文本日期；时间范围按 UTC 日粒度，起点含、终点不含；无法解析的日期被排除。
- `count` 计分组行数（含空值行）；`sum/avg` 跳过空值并统计非数值单元格（当前响应不单列 `invalidRows`）；文本 `min/max` 按字典序。
- `time` 是保留维度标识；指标查询不持久化运行记录，只返回本次证据（后续可接运行/配额）。
- 版本 diff 只比较定义 JSON，不比较名称/状态；名称单独变化会产生一个定义无差异的新 revision。
- 停用后所有查询/一致性被拒绝；如需逐版本停用需后续引入版本状态。
- 10 万级数据量耗时未实测；harness 与固定实例环境存在差异。
