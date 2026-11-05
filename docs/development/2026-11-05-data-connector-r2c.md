# R2c 数据集成纵深：增量同步 + 结构漂移（2026-11-05）

分支：`feat/data-connector-r2c`（基线 `main` = `a8614261`，即 `2bccbe49` 之后的文档提交）
范围：计划 R2 / T2.3（增量同步）+ T2.4（结构漂移与影响报告，DATA-02.04）。
不做：UI、定时调度、删除/upsert/写回、真实生产源 UAT；**未新增迁移**。

## 1 结论

- PostgreSQL 能力矩阵新增 `incremental: true`，模式显式声明为 `watermark`（`incrementalMode`），并声明 `deleteDetection: 'none'`；`delete/upsert/write` 仍为 `false`。
- 数据集 payload 支持可选 `incremental` 配置（`column/kind/initialValue/tieBreaker`），保存时按已发现结构校验并回显；同一数据集只有一个增量配置。
- 增量同步按 `(watermark, 其余主键列)` 有界分页，只读取上次检查点之后的新行；检查点与运行版本在同一事务提交，失败/取消不推进。
- 每次 PostgreSQL 同步先重新发现结构，与数据集保存时固定的结构基线做 diff；阻断项返回 `SCHEMA_DRIFT_BLOCKING`，仅新增可空列放行并记录，其他结构变化需 `acknowledgeDrift: true` 且写入运行证据。
- 增量运行只物化自己的新增行，通过 `baseRunId` 链读取已提交的历史行；源端删除不检测、不删除已物化行。

## 2 能力矩阵

实现：`backend/src/data/connector-capabilities.ts`

| 操作 | file | http-json | postgresql |
| --- | --- | --- | --- |
| `read` | true | true | true |
| `incremental` | false | false | **true（watermark）** |
| `delete` | false | false | **false** |
| `upsert` | false | false | **false** |
| `write` | false | false | **false** |

- `incrementalMode: 'watermark'`、`deleteDetection: 'none'` 只在 `incremental: true` 时声明。
- 来源持久化的能力快照仍是权威：R2a 期间创建的来源保存的是 `incremental: false`，必须重新保存来源（会刷新快照）后才能配置增量。
- 增量依赖单调递增/不减的水位列，不处理源端删除，也不做 upsert：同一源内主键再次出现会被拒绝（见 §6）。

## 3 增量配置（数据集 payload，无迁移）

`POST/PUT /api/data/integration/datasets` 的可选字段：

```json
{
  "incremental": {
    "column": "updated_at",
    "kind": "date",
    "initialValue": "2026-01-01T00:00:00Z",
    "tieBreaker": "id"
  }
}
```

校验（`backend/src/data/postgres-incremental.ts`）：

- `column` 必须存在于来源检查发现的表结构，必须是非空列、类型可排序；
- `kind ∈ number | date | string`，且必须与列的 `udt_name` 匹配（数值 / 日期时间 / 文本类）；
- `initialValue`：`number` 为有限数字；`date` 为可解析日期字符串；`string` 为非空字符串；
- `tieBreaker` 必须是该表主键列；排序键 = `watermark + tieBreaker + 其余主键列`（水位列不重复）；
- 只允许 PostgreSQL `copy` 数据集；HTTP 来源或 `live` 模式拒绝；
- 来源能力快照未声明 `incremental` 时拒绝（`DATA_CONNECTOR_CAPABILITY_UNSUPPORTED`），需要重新保存来源。

存储位置：`metaontoos_data.integration_datasets.payload` 的 `incremental`；同 payload 下服务端维护：

- `schema`：数据集保存时固定的结构基线（`schema/table/columns/primaryKey/capturedAt`）；
- `checkpoint`：最近一次**成功**增量运行的 `{lastValue,lastKey}`。

保存数据集时若读取范围、字段投影或增量声明变化，旧 `checkpoint` 会被丢弃；`schema` 在每次保存（启用状态）时按当前来源检查重新固定。

## 4 增量读取与检查点

实现：`backend/src/data/postgres-incremental.ts`、`backend/src/data/postgres-transport.ts`、`backend/src/data/integration-runs.ts`、`backend/src/data/integration-service.ts`

- SQL 只由连接器生成：`SELECT ... WHERE (watermark, key...) > (...) ORDER BY watermark, key... LIMIT n`；
- 水位列与排序键额外以 `::text` 别名读出，参数以 `$n::text::<udt>` 回投，避免 `timestamp`/`date` 经 Node 时区往返产生偏移；
- 首页：无检查点时 `watermark >= initialValue`；有检查点时严格大于 `(lastValue, lastKey)`；
- 分页游标内嵌完整水位元组；页/行/字节/时间上限沿用既有运行上限（新增行计数，不含历史基数）；
- 运行证据 `run.incremental = {from, to, rows, checkpoint}`；`rows` 只统计本次新增行；
- 成功事务同时写 `current_run_id`、`current_count` 与数据集 `checkpoint`；失败/取消/中断不写检查点，上一可用版本不变；
- 同一 `requestId` 重复提交返回同一运行；`acknowledgeDrift` 参与幂等指纹；同一数据集仍只允许一个未完成运行（既有 advisory lock + 运行状态约束）。

历史行不复制：增量运行在 checkpoint 记录 `baseRunId/baseRows/createdAgainstRunId`，`GET /datasets/:id/rows` 用递归 CTE 沿 `baseRunId` 读取已提交历史行 + 本次增量行，按全局 `row_index` 排序。数据集可用版本在运行期间变化时拒绝提交（`DATA_RUN_SNAPSHOT_CHANGED`）。

## 5 结构漂移

每次 PostgreSQL 同步在读取首页前重新 `discover`，与 `snapshot.postgresSchema`（数据集保存时固定的基线）比较：

```json
{
  "added": ["extra"],
  "removed": ["note"],
  "typeChanged": [{"column": "name", "from": "text", "to": "varchar"}],
  "keyChanged": null,
  "blocking": false,
  "reasons": ["removed-column:note", "acknowledged-structure-change"],
  "checkedAt": "2026-11-05T...",
  "acknowledged": true,
  "observed": { "schema": "...", "table": "items", "columns": [], "primaryKey": [] },
  "deleteDetection": "none"
}
```

判定：

| 变化 | 行为 |
| --- | --- |
| 仅新增可空列 | 继续同步，报告 `added` |
| 新增非空列 | 阻断，除非 `acknowledgeDrift: true` |
| 删除 / 类型变化非主键、非增量、非选中列 | 阻断，除非 `acknowledgeDrift: true` |
| 删除 / 类型变化选中列 | **始终阻断**（读取本身已不可能；需重新检查来源并保存数据集） |
| 主键变化、主键/增量列删除或类型变化、表消失 | **始终阻断**（确认也不能放行） |

- 阻断返回 `SCHEMA_DRIFT_BLOCKING`，运行 `checkpoint.drift` 保留报告与受影响列；`GET /runs/:id` 与 `GET /datasets/:id`（其 `runs`）回显。
- 成功运行会把本次 `observed` 结构写成新的基线；因此同类漂移只报告一次。
- 数据集保存会重新固定基线，因此在保存前的漂移证据只保留在历史运行中。

## 6 已验证（本机真实运行）

真实 PostgreSQL：`127.0.0.1:56422`，临时 schema/角色，结束 drop；管理连接取 `backend/.local/migration-admin.json`；未写业务表。

```
METAONTOOS_ACCEPTANCE_MUTATIONS=true npx tsx --test tests/data-postgres-incremental.test.ts
▶ 10 tests / 10 pass
  ✔ 首次运行按 initialValue 读取并提交检查点（3 行 / 2 页）
  ✔ 第二次只读新增行（2 行），第三次 0 行；重复 requestId 返回同一运行、不重复累计
  ✔ 更新已有行被 DATA_SOURCE_KEY_DUPLICATE 拒绝，检查点与可用版本不变
  ✔ 新增可空列放行并更新基线
  ✔ 新增非空列阻断，acknowledgeDrift:true 后放行
  ✔ 删除非选中列阻断，确认后放行
  ✔ 选中列类型变化阻断，确认后放行
  ✔ 源端删除不检测，物化行仍为 5 行
  ✔ 水位列类型变化 / 主键变化即使确认也阻断
```

其余本地门禁：

```
npm run typecheck --prefix backend                      # 0 error
npm test --prefix backend                               # 380 tests / 363 pass / 17 fail（全部为既有环境守卫）
METAONTOOS_ACCEPTANCE_MUTATIONS=true npx tsx --test tests/data-postgres-transport.test.ts tests/data-connector-capabilities.test.ts   # 10/10
METAONTOOS_ACCEPTANCE_MUTATIONS=true npx tsx --test tests/data-postgres-integration.test.ts                                        # 4/4
METAONTOOS_ACCEPTANCE_MUTATIONS=true npx tsx --test tests/data-integration-repository.test.ts                                       # 17/17（首次组合运行出现一次既有的租约恢复时序抖动，单跑两次与复跑均 17/17）
npm run typecheck --prefix frontend                     # 0 error
node --test frontend/packages/workbench/tests/*.test.mjs # 567/567
npm run build --prefix frontend                         # 通过
npm run typecheck --prefix integrations/dsh-workbench   # 0 error
node --test integrations/dsh-workbench/test/*.test.mjs   # 569 tests / 568 pass / 1 skip / 0 fail
```

`npm test` 的 17 个失败与 R2a 记录一致：`Dedicated acceptance database required`、`UUID-scope DB mutations require explicit opt-in`、`Disposable-workspace mutation opt-in required` 等环境守卫，不是本轮回归。

**CI 未运行**：GitHub Actions 因私有仓库账单/支出上限停摆，所有新 job 0 步失败。本轮只做本地验证，PR 门禁待账单恢复。

## 7 边界与未验证

- **删除未检测**：`delete: false`、`deleteDetection: 'none'`；源端删除的行继续留在已物化版本中。
- **不做 upsert**：已物化行以新水位再次出现时，运行以 `DATA_SOURCE_KEY_DUPLICATE` 失败；更新场景当前不可用。后续需专门设计（upsert 能力、版本覆盖、幂等回执）。
- **晚到行**：水位相同但 `tieBreaker` 小于已提交边界的行不会被重读；要求水位列单调。
- **空水位行**：增量列必须非空，否则拒绝配置。
- **启用增量会从 `initialValue` 重新建立基线**：在已有全量数据集上启用时，`initialValue` 必须不晚于需要保留的最早行，否则旧行不会进入新的可用版本。
- **无定时调度**（T2.6 后续）、无 UI 入口（仅契约/服务层）、未在真实生产源或客户库验证；本地验收不等同生产就绪。
- 结构基线在数据集保存时刷新；来源检查本身不产出跨数据集的漂移报告。
- 未新增迁移；未改变既有 HTTP/文件数据集行为；旧数据集无 `schema` 时跳过漂移检测，旧来源需重新保存才能获得 `incremental` 能力。

## 8 关键文件

- `backend/src/data/connector-capabilities.ts`：能力矩阵（watermark / deleteDetection）。
- `backend/src/data/postgres-incremental.ts`：增量配置校验、排序键、查询生成、结构基线、漂移判定。
- `backend/src/data/postgres-transport.ts`：`readPostgresIncrementalPage`。
- `backend/src/data/integration-{repository,runs,service,records}.ts`：数据集 payload、检查点、运行证据、漂移阻断、base 链读取。
- `backend/src/data/http-domain.ts`：数据集输入的 `incremental` 形状校验。
- `frontend/packages/workbench/src/contracts/data-integration.ts`、`services/http-data-integration-service.ts`：类型与服务层最小改动。
- 测试：`backend/tests/data-postgres-incremental-domain.test.ts`、`data-postgres-incremental.test.ts`。
