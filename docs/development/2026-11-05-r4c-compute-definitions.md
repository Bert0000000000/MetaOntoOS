# R4c · 计算定义（T4.1，迁移 0037）

**日期：** 2026-11-05  
**分支：** `feat/r4c-compute-definitions`（基线 `main` = `730c59c2`，含 R4b 合并 `98f5e2dd`）  
**范围：** T4.1 保存的查询/join 定义、服务端编译与有界执行、结果列式快照、血缘与执行证据；工作台最小创建/执行/运行证据入口；宿主白名单。  
**迁移：** `backend/migrations/0037_compute_definitions.sql`（manifest `data` 组，排在 0036 之后）。

## 1 迁移 0037

两张新表；定义只保存声明式 JSON，运行只保存证据与结果引用，事实行仍只在来源表/对象存储。

| 表 | 关键列与约束 |
| --- | --- |
| `metaontoos_data.compute_definitions` | `workspace_id`、`id uuid`、`name`（1–120）、`revision`（≥1）、`definition jsonb`（对象）、`digest`（64 hex）、`status`（`active`/`disabled`）、`created_by`、`created_at`/`updated_at`；PK `(workspace_id,id)`；`(workspace, created_at desc, id)` 索引 |
| `metaontoos_data.compute_runs` | `workspace_id`、`id uuid`、`definition_id`、`definition_revision`、`definition_digest`、`status`（`pending`/`running`/`succeeded`/`failed`）、`request_digest`、`result_snapshot_id`、`result_row_count`、`error_code`、`evidence jsonb`、`created_at`/`finished_at`；PK `(workspace_id,id)`；FK `(workspace_id,definition_id)` → 定义（`ON DELETE RESTRICT`）；`(workspace, definition, created_at desc, id)` 索引；唯一 `(workspace, definition, request_digest)` 实现 requestId 幂等 |

- 两表均 `ENABLE/FORCE ROW LEVEL SECURITY`，`workspace_scope` 策略按 `metaontoos.workspace_id` 隔离；应用角色只获得定义 `SELECT/INSERT/UPDATE/DELETE` 与运行 `SELECT/INSERT/UPDATE`。
- 列式清单 `source_kind` CHECK 再放宽，加入 `compute-result`（沿用 0036 的 drop/add 命名约束模式）；`compute-result` 只由服务端运行写入，创建 API 不接受该来源。
- 回滚注释完整：撤销授权 → 删运行表 → 删定义表 → 恢复 `('asset','dataset','mapping-result')` CHECK（`NOT VALID`，避免已产生的计算结果阻塞回滚）。Parquet 对象不参与回滚。
- `tests/compute-definitions.test.ts` 在一次性库事务内真实执行回滚语句并抛错回滚，核对两表消失、回滚后应用态两表存在且 CHECK 仍含 `compute-result`。

## 2 定义模型（M2）

```json
{"kind":"query|join","sources":[{"kind":"asset|dataset","id":"..."}],
 "fields":["columnId"],"filters":[{"columnId":"...","op":"eq|ne|gt|gte|lt|lte|contains|in","value":...}],
 "sort":[{"columnId":"...","direction":"asc|desc"}],
 "aggregation":{"type":"count|sum|avg|min|max","columnId":"...","groupBy":["columnId"]}?,
 "joins":[{"left":"s0.column-1","right":"s1.column-1"}]?,"limit":1..50000}
```

- 键集合严格校验：未知键、错误类型、错误来源形态一律 `422 INVALID_COMPUTE_DEFINITION`；`query` 仅 1 个来源且不接受 `joins`，`join` 2–4 个来源且连接数恰为 `来源数 − 1`。
- 字段/过滤/排序/分组/连接都只引用**列标识**，不接收表达式或 SQL；列必须在当前来源结构中存在。单来源可直接写 `column-1`；连接中重名时用 `s<来源序号>.column-1` 限定，未限定且重名 → `COMPUTE_AMBIGUOUS_COLUMN`，不存在 → `UNKNOWN_COMPUTE_COLUMN`。
- 上限：字段 50、过滤 20、排序 5、分组 10、连接 3、`in` 取值 100、来源行 20,000、结果行 50,000；超限时返回 `COMPUTE_LIMIT_EXCEEDED`/`COMPUTE_SOURCE_TOO_LARGE`/`COMPUTE_RESULT_TOO_LARGE`。
- 值类型按列类型校验：数值列只接受数值，布尔列只接受 `true`/`false`；大小比较只支持数值列，`contains` 只支持文本列，`sum`/`avg` 只支持数值列；类型不符 → `COMPUTE_TYPE_MISMATCH`。
- 定义摘要 `digest = sha256(规范化 JSON)`，键顺序不影响摘要；`revision` 从 1 开始，PUT 必须携带当前 `revision` 做 CAS，冲突返回 `409 REVISION_CONFLICT`。
- 删除：没有运行记录的定义可删除；已有运行记录只能停用（`409 COMPUTE_DEFINITION_IN_USE`），保留血缘与结果引用。

### API

| 方法/路径 | 合同 |
| --- | --- |
| `GET /api/data/compute/definitions` | 最近 100 条定义；不接受查询参数 |
| `POST /api/data/compute/definitions` | `{name, definition}`；创建即按当前来源结构编译校验，返回 revision 1 |
| `GET /api/data/compute/definitions/:id` | 定义详情 |
| `PUT /api/data/compute/definitions/:id` | `{revision, name?, definition?, status?}`；CAS 更新 |
| `DELETE /api/data/compute/definitions/:id` | 无运行时删除；返回 `{id,deleted:true}` |
| `POST /api/data/compute/definitions/:id/runs` | `{requestId}`；幂等执行 |
| `GET /api/data/compute/runs?definitionId=&limit=` | 最近运行（默认 50，最多 50） |
| `GET /api/data/compute/runs/:id` | 运行证据与结果快照 id |

权限沿用数据写权限：创建/更新/删除/执行要求 `dataPermission('write')`（完整数据范围、无隐藏字段）；列表/详情/运行记录要求数据读权限。所有读写仍在工作区 RLS 与共享授权事务内裁决。

## 3 执行与结果（M3）

1. **来源读取**：`asset` 只支持表资产，文件读 `recognition_data_rows`，HTTP 读当前成功运行的 `integration_run_rows`（`live` 模式同时校验来源与运行快照的凭据范围）；`dataset` 读 `integration_datasets` 当前成功运行，列取 checkpoint/snapshot，行按递归 `baseRunId` 链读取，行数必须与运行证据一致。两者都先按当前身份的隐藏字段过滤，单来源最多读 20,001 行用于检测超限。
2. **join**：2–4 个来源、最多 3 个等值连接，声明按“已加入来源 ← 新来源”的顺序左深合并；不生成交叉连接、不生成调用方 SQL。连接两侧类型必须一致；合并过程中结果超过 50,000 行立即失败。空值按空字符串等值匹配（与当前列式边界一致）。
3. **运算顺序**：连接 → 过滤 → 聚合（可选）→ 排序 → `limit`。非聚合时排序必须引用已选输出字段；聚合时排序只能引用分组列或聚合列。过滤使用字符串边界；数值比较仅在数值列上允许。
4. **结果**：成功执行把结果写为 `columnar_snapshots` 清单（`source_kind='compute-result'`、`source_id=runId`、列布局/行数/摘要）与内容寻址 Parquet 对象；`compute_runs` 写 `result_snapshot_id`、`result_row_count`、`evidence`（输入来源摘要、编译摘要、输出摘要、耗时）。结果可直接用既有 `POST /api/data/columnar/:id/query` 复用。
5. **失败**：来源不可读、类型/列变化、超限等失败写 `status='failed'`、`error_code` 与 `evidence.error`，**不产生结果快照**；重复 requestId 返回同一运行（含失败运行），新尝试需新的 requestId。
6. **血缘**：运行记录定义 id/revision/digest；创建运行时把当时的定义 JSON 冻结到 `evidence.definitionSnapshot`，因此之后修改定义不会改变已创建运行的可解释性。结果快照的来源名解析为“定义名 · 计算结果”。
7. **计算结果的校验**：`POST /api/data/columnar/:id/verify` 对 `compute-result` 只核对对象摘要与清单行数（冻结输出不可从来源重算），不伪装成“从源重算一致”。零行结果仍保留清单列布局；查询空 Parquet 时以清单为准，不报结构损坏。

## 4 前端（M4）

- `DataOperationsWorkspace` 新增“计算定义”面板（`DataComputePanel.tsx`）：定义列表、创建表单、执行、运行记录、执行证据、结果前 20 行、启用/停用、删除（行内确认）。
- 创建支持单来源查询与 2–4 来源等值连接；来源可选表资产或已接入数据集，选择后读取列结构并只提供列下拉，**不提供任意表达式/SQL 输入**。连接按来源顺序并入，左右列从已加入/新来源列中选择。
- 过滤支持 `eq/ne/contains/gt/gte/lt/lte/in`（`in` 逗号分隔）、排序、`count/sum/avg/min/max` 与分组列、1–50000 行上限；保存/执行错误直接显示服务端消息与错误码，超限错误给出可操作提示。
- 禁用定义的“执行”按钮禁用；空列表、无权限、读取失败、来源不可用、运行失败均为显式状态；窄屏沿用既有 `moo-dc-filters`/`moo-data-query-row` 折行布局。
- 结果快照在“列式快照”列表中以“计算结果”来源类型显示，可继续查询；资产详情列式面板同步识别 `compute-result`。
- `http-data-service.ts` 新增定义 CRUD、执行、运行列表/详情方法，严格校验 UUID、digest、定义结构、运行状态与结果引用；`computeRuns` 只发送 `definitionId`/`limit`。

## 5 宿主白名单

`integrations/dsh-workbench/src/data-api-host.mjs`：

- `/compute/definitions` 允许 `GET`/`POST`；`/compute/definitions/:uuid` 允许 `GET`/`PUT`/`DELETE`；`/compute/definitions/:uuid/runs` 只允许 `POST`；`/compute/runs` 只允许 `GET`（唯一 `definitionId`/`limit`，limit 1–50）；`/compute/runs/:uuid` 只允许 `GET`。
- 其余路径/方法/同源/身份头/体积上限规则不变；宿主测试覆盖新路由、非法 UUID、越界 limit、方法不允许与身份字段注入。

## 6 验证（真实运行，2026-11-05）

| 检查 | 结果 |
| --- | --- |
| `npm run typecheck --prefix backend` | 0 error |
| `cd backend && npx tsx --test tests/compute.test.ts` | **7/7**（解析/上限/摘要稳定/编译/类型校验/双源 join/聚合/5 万行拒绝） |
| `node .local/scratch-db2.mjs "cd backend && npx tsx --test tests/compute-definitions.test.ts"` | **2/2**（迁移应用；定义 CRUD + CAS；单源执行→结果快照/证据/列式复用；requestId 幂等与并发重复；双源 join；数据集来源；失败无结果快照；停用/删除约束；250×250 连接超限拒绝；0037 回滚探针） |
| `node --test integrations/dsh-workbench/test/data-api-host.test.mjs` | **29/29** |
| `npm run typecheck --prefix frontend` | 0 error |
| `node --test frontend/packages/workbench/tests/*.test.mjs` | **611/611**（新增 4 项：创建 payload、join payload、执行与结果展示、超限/停用/无权限） |
| `npm run build --prefix frontend` | 通过 |
| `npm run typecheck --prefix integrations/dsh-workbench` | 0 error |
| `npm test --prefix backend` | 441 tests / 424 pass / **17 fail**，全部为既有“Dedicated acceptance database / Disposable-workspace mutation opt-in”环境守卫；新增 `compute.test.ts` 7/7 通过 |

**未执行/边界：**

- CI 仍因 GitHub Actions 账单停摆，未运行；本轮只做本地验证与 push/PR，不修/不重跑 CI。完整 `test:db` 的 CI 权威门禁待恢复。
- 未执行 `dev:restart` / `migrate:*`，固定实例未更新；未做浏览器走查；不把本地等价验收写成生产就绪。
- 来源只支持表资产与 `integration_datasets`；文档/映射结果不作为计算来源。
- join 固定为左深等值连接（来源顺序即并入顺序），不支持非等值、交叉或多键连接；连接列为空字符串时按空值匹配。
- 定义 revision 覆盖同一行 JSON，旧 revision 不单独可查；运行通过 `evidence.definitionSnapshot` 冻结当时定义。结果校验只核对对象摘要/行数，缺对象为 `COLUMNAR_OBJECT_MISSING`。
- 来源/结果上限由代码与单元用例覆盖，未做万行级耗时/内存实测；执行在请求内同步完成，未接入后台任务/重试队列。
- `.local/scratch-db2.mjs` 只覆盖“迁移按 manifest 应用到一次性库 + 定向用例”；harness 与固定实例/端口存在环境差异。
- 未提交工作区中他人遗留的 `backend/scripts/rehearse-g5-models.ts`。
