# R6a 内置轻量调度执行器（T6.1）

日期：2026-11-05。范围：在既有外部调度契约之上增加**内置轻量 worker**（迁移 0040），不改已应用迁移，不改变 `POST /api/data/integration/schedules/run` 的语义。

## 1 目标与边界

- 到期数据集的槽位由内置 worker 自动领取并触发运行。
- 多实例竞争同一槽位时只有一个实例执行；重复轮询/租约回收不会创建第二个运行。
- 失败按指数退避重试，达到上限后保留失败证据；待执行项可取消，失败项可由操作员显式重新排队。
- worker **默认关闭**（`scheduler.enabled=false`）；未显式开启时运行中心明确提示，外部 cron 契约仍可用。
- 内置 worker 是新增执行模式，不是对 `schedules` 纯函数、槽位/`requestId` 语义或运行创建路径的替代。

**不做：** 分区/回填（T6.2）、事件出口（T6.3）、告警通知（T6.4）、运行中心分区视图（T6.5）；不自动重试已创建的失败数据运行（运行自身有恢复语义）；不在此接口中止运行中的调度。

## 2 迁移 0040（add-only，可回滚）

`backend/migrations/0040_schedule_dispatches.sql` 新增 `metaontoos_data.schedule_dispatches`：

- `PK(workspace_id,dataset_id,slot)`：一个数据集的一个到期槽位只有一行；重复轮询是 `INSERT ... ON CONFLICT DO NOTHING`。
- `UNIQUE(workspace_id,request_id)`：`requestId` 由既有 `scheduleRequestId(datasetId,slot)` 确定性生成，交给既有幂等 `startRun`。
- 状态：`pending / leased / running / succeeded / failed / cancelled`；`attempt`、`max_attempts`、`lease_owner`、`lease_expires_at`、`run_id`、`error_code`、`next_attempt_at`、时间戳。
- 部分索引 `schedule_dispatches_claim(workspace_id,state,next_attempt_at)` 支持领取；`schedule_dispatches_recent` 支持运行中心倒序/按数据集过滤；**部分唯一索引** `schedule_dispatches_one_active(workspace_id,dataset_id) WHERE state IN ('leased','running')` 让租约同时成为跨实例的每数据集锁。
- `ENABLE/FORCE ROW LEVEL SECURITY` + `workspace_scope` 策略；`GRANT SELECT,INSERT,UPDATE`（不授予 DELETE）。
- 回滚：`REVOKE ALL ...; DROP TABLE IF EXISTS metaontoos_data.schedule_dispatches;`（索引与策略随表删除），并在 `backend/tests/scheduler-dispatches.test.ts` 以事务回滚探针验证。

已登记 `backend/migrations/manifest.json`；未修改 0039 及更早迁移。

## 3 内置 worker

`backend/src/data/scheduler-worker.ts`：

- 每轮：读取既有 `repo.schedules()`（只含启用计划），取 `due && slot` 的前 500 项；`enqueue` 到 dispatch 表；`recover` 过期租约；在并发上限内循环 `claim`（排除本实例正在处理的数据集）并执行。
- 全局并发 ≤ `scheduler.concurrency`；同一实例内同一数据集 ≤1 个在途；数据库 `FOR UPDATE SKIP LOCKED` 保证多实例只领取同一行一次。
- 领取时 `attempt+1`，写租约；执行前 `markRunning` 续租；运行请求被接受/复用后 `succeeded` + `run_id`。
- 失败：`state=failed`、`error_code`；`attempt<max_attempts` 时 `next_attempt_at=now + backoffMs * 2^(attempt-1)`（上限 24 小时），否则保持 `failed` 终态并由操作员显式重试。
- 租约过期：`attempt<max_attempts` 时重新可领取（`attempt` 已计入，崩溃不免费重试）；`attempt>=max_attempts` 时 `recover` 直接落 `failed/SCHEDULE_LEASE_EXPIRED`，不再执行。
- `stop()` 清定时器并等待当前轮结束；`app.ts` 每个应用实例只构造一个 worker，并同时挂到 Nest `onApplicationShutdown` 与 Fastify `onClose`。

**成功语义（明确边界）：** dispatch 的 `succeeded` 表示“该槽位的运行请求已被接受或幂等复用”，`run_id` 指向运行中心里的真实运行。数据运行仍异步执行并保留自己的状态/恢复/取消语义；dispatch 不修改数据事实，运行失败时上一可用版本保持不变。失败重试针对运行请求的触发失败（来源停用、凭据/结构门禁、并发冲突等），不伪造第二个同槽运行。

## 4 配置

`RuntimeConfig.scheduler?: Partial<SchedulerConfig>`，`resolveSchedulerConfig` 合并默认值并逐项校验：

| 字段 | 默认 | 范围 |
| --- | --- | --- |
| `enabled` | `false` | boolean |
| `intervalMs` | 15000 | 1000–86400000 |
| `concurrency` | 2 | 1–8 |
| `maxAttempts` | 3 | 1–10 |
| `leaseMs` | 60000 | 5000–600000 |
| `backoffMs` | 30000 | 1000–86400000 |

生产需在私有运行配置中显式写 `scheduler.enabled=true`；未配置时 worker 不启动。

## 5 接口与工作台

- `GET /api/data/integration/schedules/dispatches?page&pageSize&datasetId&state`：分页、按状态/数据集过滤，返回 `{items,page,pageSize,total,worker:{enabled,intervalMs,concurrency,maxAttempts}}`；不含租约所有者等运行细节。
- `POST /api/data/integration/schedules/:datasetId/cancel`：body 可选 `{slot?,requestId?}`。无参数取消该数据集当前 `pending` 与可重试 `failed` 项；显式目标不存在 404，运行中/已终态/已达上限 409 `SCHEDULE_DISPATCH_NOT_CANCELLABLE`。批量返回 `{cancelled,skipped,items}`，`skipped` 统计运行中无法中止的项。
- `POST /api/data/integration/schedules/dispatches/retry`：`{datasetId,slot}`；只允许 `failed`，重置 `attempt=0` 并回到 `pending`。运行中/已完成/已取消 409 `SCHEDULE_DISPATCH_NOT_RETRYABLE`。
- 宿主 `data-api-host.mjs` 放行三条路由，查询仅允许 `page/pageSize/datasetId/state`（pageSize ≤50），POST 体仍走身份字段拒绝与同源校验。
- 工作台运行中心新增「调度执行」区块：列表（数据集/槽位/状态/尝试/下次重试/错误码/运行链接）、取消、重新排队、分页、空/错误态；`worker.enabled=false` 时明确提示“不会自动运行，仍可由外部 cron 调用”。

外部契约 `GET /schedules` 与 `POST /schedules/run` 完全不变，可继续由外部 cron 使用。

## 6 验证（真实运行，2026-11-05）

- `npm run typecheck --prefix backend`：0 error。
- `npm test --prefix backend`：**461 tests / 444 pass / 17 fail**（17 项均为既有 `METAONTOOS_ACCEPTANCE_MUTATIONS` / 专用验收库环境守卫，与本轮无关；新增 `scheduler-worker.test.ts` 已纳入该脚本）。
- `node --test frontend/packages/workbench/tests/*.test.mjs`：**643/643**。
- `npm run typecheck --prefix frontend`：0 error；`npm run build --prefix frontend`：通过。
- `node --test integrations/dsh-workbench/test/data-api-host.test.mjs`：**34/34**（新增 1 条调度执行路由测试）。
- `node --test integrations/dsh-workbench/test/*.test.mjs`：**577 tests / 576 pass / 0 fail / 1 skip**。
- `node .local/scratch-db2.mjs "cd backend && npx tsx --test tests/scheduler-worker.test.ts tests/data-integration-schedule.test.ts"`：**9/9**（worker 8 + 既有槽位幂等 1）。
- `node .local/scratch-db2.mjs "cd backend && npx tsx --test tests/scheduler-dispatches.test.ts"`：**6/6**，覆盖：到期入队→同槽幂等触发、两 worker 竞争只执行一次、跨实例每数据集只允许一个在途（部分唯一索引）、失败退避/取消/显式重试、租约回收复用同一 requestId、终态过期租约失败关闭、0040 回滚探针。
- `npm run typecheck --prefix integrations/dsh-workbench`：0 error。

未执行 `dev:restart`/`migrate:*`，未对固定实例直播验证；未做浏览器走查；CI 因 GitHub Actions 账单停摆未运行；未做生产发布。

## 7 遗留与边界

- worker 默认关闭，需显式配置；生产未启用/未验证真实外部 cron 与多实例部署。
- 调度成功以“运行请求被接受”为准；数据运行结果仍以运行中心为准，失败重试不自动恢复已失败的数据运行（用运行自身的恢复/重新运行）。
- 运行中的 dispatch 不能在此中止；需要中止数据运行时使用既有运行取消接口，结论如实反映在 `skipped`/409 中。
- 入队上限每轮 500 个到期项；dispatch 表按工作区持续保留，未做历史清理策略。
- 重试会重置尝试预算，属于显式操作；未做操作审计表（由既有接口鉴权与更新记录承载）。
