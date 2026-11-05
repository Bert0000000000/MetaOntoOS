# R6b 分区与回填（T6.2）

日期：2026-11-05。范围：给数据集成运行增加**可选日分区**（迁移 0041），并提供有界、串行、可重试/取消的回填。不改已应用迁移，不改变非分区数据集与非分区运行的既有语义。

## 1 目标与边界

- `partition_key` 进入运行模型：同一天一个运行；分区之间独立成功/失败，单分区重跑不覆盖其他天的历史。
- 确定性的分区请求 id：同一 `(dataset, day, attempt)` 重放返回同一运行；不同 requestId 的同分区运行是新的修订，历史保留。
- 回填 `[startDate, endDate)` 的逐日计划，单次最多 31 天；串行执行，重复请求不重复累计。
- 分区读取只返回该分区最新成功运行的行；运行列表/详情返回分区键。
- 失败分区显式重试；待执行分区取消；运行中分区走既有运行取消语义并如实记录。

**不做：** 分区并集默认视图（R6b2）、按小时/月分区（仅 `day`）、PostgreSQL 谓词下推（当前在投影后过滤，见 §5 性能边界）、跨实例回填租约（进程内按 backfill 串行，确定性 requestId 仍防重复运行）、事件/告警（T6.3/T6.4）。

**HTTP JSON 数据集不能启用分区**：其结构列类型恒为 `unknown`，无法证明是日期列；服务端返回 `PARTITION_COLUMN_TYPE_UNSUPPORTED`。分区当前适用于 PostgreSQL `date / timestamp / timestamptz` 列。

## 2 迁移 0041（add-only、可回滚）

`backend/migrations/0041_run_partitions_backfills.sql`：

1. `metaontoos_data.integration_runs`
   - 新增 `partition_key text NULL`，约束 `integration_runs_partition_key_format`（`^\d{4}-\d{2}-\d{2}$`）；`NULL` 完全保持旧运行语义。
   - 索引 `integration_runs_partition_recent(workspace_id, dataset_id, partition_key, started_at DESC)`。任务设计原写 `created_at`，该表实际只有 `started_at`，因此使用现有排序列（最小偏差）。
   - 既有 `UNIQUE(workspace_id, request_id)` 不变；`partition_key` 通过确定性 requestId 与索引进入运行唯一性，而不新增会阻止同分区修订历史的唯一约束。
2. `metaontoos_data.backfill_requests`
   - 列：`workspace_id, id, dataset_id, request_id, unit('day'), start_date, end_date(exclusive), state(queued/running/succeeded/failed/cancelled), plan jsonb, summary jsonb, created_by, created_at, updated_at`。
   - `PK(workspace_id, id)`、`UNIQUE(workspace_id, request_id)`、`(workspace_id, dataset_id, created_at DESC, id)` 索引；外键到 `integration_datasets`。
   - 约束：`start_date < end_date`、`end_date - start_date <= 31`、`plan/summary` 数组长度 ≤31。
   - RLS `ENABLE/FORCE` + `workspace_scope`；仅 `GRANT SELECT, INSERT, UPDATE`。
3. 回滚注释完整：`REVOKE` → `DROP TABLE` → `DROP INDEX IF EXISTS` → `DROP COLUMN IF EXISTS`；`backend/tests/partition-backfill.test.ts` 在事务内执行回滚并断言表/列/索引消失，再回滚探针事务，验证应用后的 schema 仍在。

已登记 `backend/migrations/manifest.json`；未修改 0040 及更早迁移。

## 3 dataset 分区配置

`DataDatasetInput.partitioning?: {columnId: 'column-N', unit:'day'}`：

- 形状校验（`http-domain.ts`）：只接受 `columnId/unit` 两键、`unit='day'`、`column-N` 且 `N` 在字段投影范围内；非法列返回 `PARTITION_COLUMN_UNKNOWN`。
- 结构校验（`dataset-partition.ts` + `integration-repository.ts`）：
  - PostgreSQL：字段路径映射到已发现列，`udtName` 必须是 `date/timestamp/timestamptz`，否则 `PARTITION_COLUMN_TYPE_UNSUPPORTED`；
  - HTTP：结构类型为 `unknown`，直接拒绝；
  - 分区与增量同步不能同时启用：`PARTITION_INCREMENTAL_UNSUPPORTED`。
- 旧数据集没有 `partitioning` 时，创建、保存、运行与读取行为完全不变。工作台数据库数据集编辑器新增「按天分区列」（只列日期/时间列，可关闭）。

## 4 分区运行与执行

`POST /api/data/integration/datasets/:id/runs` 新增可选 `partitionKey`（严格 `YYYY-MM-DD`）：

- 数据集未配置分区 → `422 PARTITION_NOT_CONFIGURED`；
- 运行快照写入 `snapshot.partition={key,columnId,start,endExclusive}`，运行表写 `partition_key`；
- 幂等键仍是请求 `requestId`；`partitionRequestId(datasetId,key,attempt=0)` 生成确定性 UUID（sha256），重放同一天返回同一运行；不同 requestId 是同一分区的新修订，不覆盖历史。
- 执行在 `appendPage` 落库前按投影后的分区列过滤：值解析为 UTC 瞬时，落在 `[start,endExclusive)` 才保留；无法解析或为空的行**失败关闭**（`DATA_PARTITION_VALUE_INVALID`，含行号），不静默丢弃。
- 证据写入 `checkpoint.partition={...,kept,dropped,emptyPartition}`；分区内 0 行仍成功并记录 `emptyPartition=true`，与失败严格区分。
- 增量链不受影响：开启分区时增量已被拒绝，因此分区运行没有 base run。

**默认视图边界：** 分区运行成功仍会更新 `current_run_id`，所以不带分区参数的默认数据集视图是**最近一次分区运行**；分区的并集视图留 R6b2。

## 5 读取接口

- `GET /api/data/integration/datasets/:id/rows?partition=YYYY-MM-DD`：返回该分区最新完整成功运行的行；没有成功运行 → `409 PARTITION_RUN_REQUIRED`；未配置分区 → `422 PARTITION_NOT_CONFIGURED`；与 `runId` 同时出现 → `422`。不传 `partition` 完全沿用原来的 `runId`/当前可用版本/增量链逻辑。
- `GET /api/data/integration/datasets/:id/partitions?page&pageSize`：每分区最新成功运行（`runId/rowCount/completedAt/status`）+ 最新尝试（`latestRunId/status/emptyPartition/updatedAt`），按分区键倒序分页（pageSize ≤100）；未配置分区时返回 `partitioning:null` 与空列表。
- 运行列表/详情返回 `partitionKey`（`runView`）。
- **性能边界：** PostgreSQL 读取仍按整表分页，分区谓词在投影后过滤；大表回填会重复读取来源，未做谓词下推。

## 6 回填 API 与执行

- `POST /api/data/integration/datasets/:id/backfills`：`{requestId, revision, startDate, endDate, unit?}`。
  - 校验 dataset 分区配置、修订 CAS、`start < end`、≤31 天、日期合法；
  - `requestId` 重复返回既有回填且不创建新运行；同一 requestId 指向不同数据集 → `409`；
  - 生成逐日计划并写 `queued`。服务随后在进程内以 `workspace:backfill:<id>` 为键串行执行。
- 执行：每个分区调用既有幂等 `startRun`（`partitionRequestId(datasetId,key,attempt)`），轮询运行直到终态，再进入下一天；失败分区记录 `errorCode` 后继续后面的分区；任一失败 → 回填最终 `failed`（成功分区保留）。
- `GET /api/data/integration/backfills/:id`、`GET /api/data/integration/datasets/:id/backfills?page&pageSize`：返回计划、每分区证据与计数。
- `POST /api/data/integration/backfills/:id/retry`：仅 `failed`；失败分区 `attempt+1`、清空 runId/error、回到 `queued` 并重新串行执行。重试使用新的确定性 attempt requestId，因此不会复用失败的旧运行。
- `POST /api/data/integration/backfills/:id/cancel`：`queued` 分区全部取消；`running` 分区调用既有 `runStore.cancel` 并记录 `DATA_RUN_CANCELLED`；回填保持 `cancelled`，执行器在下一轮检查时停止，不会被后续结果覆盖。已完成 → `409 BACKFILL_NOT_CANCELLABLE`。
- 能力边界：回填执行是单实例进程内串行（无跨实例租约）；单分区运行仍受既有 20 页/2000 行/60 秒上限；每分区等待上限 6000×50ms（约 5 分钟）后记 `BACKFILL_RUN_TIMEOUT`。

## 7 宿主与工作台

- 宿主 `data-api-host.mjs` 新增固定路由：`GET /integration/datasets/<64>/partitions`、`GET|POST /integration/datasets/<64>/backfills`、`GET /integration/backfills/<uuid>`、`POST /integration/backfills/<uuid>/(retry|cancel)`；查询仅 `page/pageSize`（分区 ≤100、回填 ≤50），行读取新增 `partition=YYYY-MM-DD`；POST 体仍走身份字段拒绝与同源校验。
- 工作台服务 `http-data-integration-service.ts` 严格校验响应（分区/回填结构、计数一致性、分页长度）与请求（日期、UUID、pageSize 上限、`partition` 与 `runId` 互斥）。
- 数据集详情新增「分区与回填」：当前分区（状态/行数/空分区/更新中/查看记录）、创建回填（起止日期 + 31 天提示）、回填列表与详情（每分区状态/尝试/错误码/运行链接）、取消/重试、未配置分区/空/错误/无权限态；运行记录显示分区键。窄屏沿用既有单列布局。

## 8 验证（真实运行，2026-11-05）

- `npm run typecheck --prefix backend`：0 error。
- `npx tsx --test tests/dataset-partition.test.ts`：**6/6**（日期键/区间/31 天上限/确定性 requestId/过滤与失败关闭/列类型与配置组合）。
- 一次性库 `node .local/scratch-db2.mjs "cd backend && npx tsx --test tests/partition-backfill.test.ts"`：**6/6**，覆盖：
  - 单分区真实 PostgreSQL 运行只保存当天、读取只返回当天、同 requestId 重放同一运行、不同 requestId 是新修订；
  - 3 天回填串行成功、空分区成功且 `emptyPartition=true`、重复回填不新增运行、失败分区重试使用新 attempt 且旧运行保留；
  - queued 回填取消后计划分区全部 cancelled 且不创建运行；
  - 非分区数据集运行/读取不变，分区参数与回填被明确拒绝；
  - 0041 回滚探针。
- `node --test integrations/dsh-workbench/test/data-api-host.test.mjs`：**35/35**（新增分区/回填路由与查询边界）。
- `node --test integrations/dsh-workbench/test/*.test.mjs`：**578 tests / 577 pass / 0 fail / 1 skip**。
- `npm run typecheck --prefix frontend`：0 error；`node --test frontend/packages/workbench/tests/*.test.mjs`：**649/649**；`npm run build --prefix frontend`：通过；`npm run typecheck --prefix integrations/dsh-workbench`：0 error。

未执行 `dev:restart`/`migrate:*`，未写固定实例库；CI 因 GitHub Actions 账单停摆未运行；未做浏览器走查与生产发布。

## 9 遗留与边界

- 默认 dataset 视图仍是「最新一次运行」；分区并集视图（R6b2）未做。
- 分区仅支持日粒度与 PostgreSQL 日期/时间列；HTTP JSON 数据集不能启用。
- 回填区间上限 31 天（API + DB 双重约束）；串行执行、单实例进程内推进，未做跨实例租约/恢复。
- 来源读取可能大于分区过滤（整表分页后过滤），是明确的性能边界；谓词下推未做。
- `timestamp`（无时区）按 UTC 解释分区归属；本地午夜时间戳可能落到相邻 UTC 日（DATE 列精确）。
- 运行中分区的取消依赖既有运行取消路径；真实来源长时间运行下的取消时序未做端到端走查。
- 未在真实来源/生产实例验证；CI 待账单恢复后重跑。
