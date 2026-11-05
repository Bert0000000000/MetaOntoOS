# R6c OpenLineage 兼容事件出口（T6.3）

日期：2026-11-05。范围：把数据中心已提交的运行/数据集/回填状态变化写成 **OpenLineage 兼容事件**，落入事务性 outbox（迁移 0042），提供有界导出、显式重放与可选 relay。默认关闭 relay；不改变既有运行、分区、回填语义。

## 1 目标与边界

- **同一业务事务**：事件与业务写入同事务；业务回滚时事件不残留。
- **幂等**：事件 id 由业务标识与状态转换确定，重复调用是 `ON CONFLICT DO NOTHING`，不会重复发事件。
- **可导出**：列表/详情/导出接口；导出返回 OpenLineage JSON 数组。
- **可消费/重放**：relay 用 `Idempotency-Key: <event id>` 投递受控 HTTP sink；已投递事件可显式重放（每事件最多 3 次），attempts 不清零。
- **有界**：payload ≤ 64 KiB；超限截断 facets 并标记 `_truncated:true`，关键字段（run/job/dataset/eventType/eventTime）保留。

**不做（边界）：** 只映射现有 run 字段能表达的 facets（schema/dataSource/partition/计数）；没有 Kafka 或外部 OpenLineage 服务实测；relay 默认关闭；没有跨实例投递竞争压力测试；未在生产验证。

## 2 迁移 0042（add-only、可回滚）

`backend/migrations/0042_openlineage_event_outbox.sql`：

1. `metaontoos_data.event_outbox`
   - 列：`workspace_id, id, occurred_at, event_type(START/RUNNING/COMPLETE/FAIL/ABORT/DATASET), aggregate_kind(run/dataset/backfill), aggregate_id, payload jsonb, status(pending/delivered/failed), attempts, replays, last_error, available_at, claim_owner, claim_until, delivered_at, last_replayed_at, created_at`。
   - `PK(workspace_id,id)`；索引 `(workspace_id,status,available_at)`、`(workspace_id,occurred_at DESC,id)`。
   - 约束：payload 对象且 `octet_length(payload::text) <= 65536`；`replays <= 3`；lease 成对；`status='delivered'` 与 `delivered_at` 一致。
   - `claim_owner/claim_until` 是任务设计之外的**最小补充**：它让 relay 在跨进程/实例时用短租约避免同一事件被同时投递；sink 侧 `Idempotency-Key` 仍是最终去重保证。
2. `metaontoos_data.event_delivery_attempts`
   - 每次领取一条：`(workspace_id,outbox_id,attempt)` 主键、`status(delivered/failed)`、`error_code`、`at`；外键到 outbox；只追加。
3. RLS `ENABLE/FORCE` + `workspace_scope`；outbox `GRANT SELECT,INSERT,UPDATE`，attempts `GRANT SELECT,INSERT`。
4. 回滚：`REVOKE` → `DROP TABLE attempts` → `DROP TABLE outbox`。一次性库以事务探针验证两张表消失且回滚探针后 schema 仍在。

已登记 `backend/migrations/manifest.json`；未修改 0040/0041 及更早迁移。

## 3 OpenLineage 映射（纯函数 `lineage-events.ts`）

### 3.1 RunEvent

```json
{
  "eventTime": "...",
  "eventType": "START|RUNNING|COMPLETE|FAIL|ABORT",
  "run": {"runId": "<run id>", "facets": {"metaontoos_run": {...}, "dataQualityMetrics": {...}, "errorMessage": {...}}},
  "job": {"namespace": "metaontoos:<workspaceId>", "name": "dataset:<datasetId>"},
  "inputs": [{"namespace": "...", "name": "dataset:<datasetId>", "facets": {"schema": {...}, "dataSource": {...}}}],
  "outputs": [{"namespace": "...", "name": "dataset:<datasetId>", "facets": {"schema": {...}, "partition": {...}}}],
  "producer": "metaontoos/<version>",
  "schemaURL": "https://openlineage.io/spec/2-0-1/OpenLineage.json#/$defs/RunEvent"
}
```

- `schema` facet：字段只来自数据集声明的结构/运行列，类型取声明类型（PostgreSQL）或 `unknown`（HTTP JSON）；**不写原始行值**。
- `dataSource` facet：只写连接器类型与 `metaontoos://data-source/<sourceId>`，**不含 URL、凭据、查询参数**。
- `partition` facet（R6b）：`unit:'day'`、`key`、列 id 与 `[start,endExclusive)`；非分区运行不出现。
- `dataQualityMetrics`：仅当 run 有契约/漂移 evidence 时写 `rowCount`/`bytes` 计数；契约结果与变更数是自定义 `metaontoos_run` facet 的计数，不是原始业务值。
- `errorMessage`：只写错误码（`message`），不写可能含来源内容的用户错误文案。
- `producer` 默认 `metaontoos/0.1.0`，可用 `METAONTOOS_VERSION` 覆盖。

### 3.2 DatasetEvent

数据集保存且 **结构或 contract 版本变化** 时发出：

```json
{
  "eventTime": "...", "eventType": "DATASET",
  "producer": "metaontoos/<version>",
  "schemaURL": ".../OpenLineage.json#/$defs/DatasetEvent",
  "dataset": {"namespace": "metaontoos:<workspaceId>", "name": "dataset:<datasetId>",
    "facets": {"schema": {...}, "dataSource": {...}, "metaontoos_contract": {"version": 2, "compatPolicy": "strict", ...}}}
}
```

仅改名称/描述不会推进 contract 版本，因此**不产生**数据集事件。创建数据集视为首次建立结构/契约，产生 v1 事件。

### 3.3 Backfill 事件

回填是编排任务，不是数据运行：

- job：`metaontoos:<workspaceId>` / `backfill:<datasetId>`；
- run id：确定性的回填 `requestId`；
- 创建 `START`，完成 `COMPLETE`/`FAIL`，取消 `ABORT`；
- `metaontoos_backfill` facet 写日期范围与分区计数。

分区运行自身发 RunEvent；**不**挂 backfill parent facet（运行创建路径不知道编排器），回填事件是独立编排记录。调度 dispatch 的成功/失败**不**映射为 RunEvent：它只是触发账本，真正的运行已发事件。

### 3.4 有界与截断

按顺序尝试 1000 → 200 → 50 → 10 → 0 列，并在需要时去掉 `dataQualityMetrics`；一旦截断，payload 顶层与 `schema` facet 都带 `_truncated:true`。run id、job、dataset 名、eventType、eventTime、dataSource 始终保留。

## 4 发射点（同一事务）

`lineage-outbox.ts` 的 `appendLineageEvent` 只接收当前事务的 `tx`：事务回滚时事件不残留；同一事务重复调用由确定性 id 去重。

| 业务动作 | 事件 | 代码路径 |
| --- | --- | --- |
| 创建运行（pending） | START | `DataIntegrationRunStore.createRun` |
| 开始执行 | RUNNING | `DataIntegrationRunStore.execution` |
| 成功提交可用版本 | COMPLETE | `DataIntegrationRunStore.succeed` |
| 执行失败/中断 | FAIL | `DataIntegrationRunStore.fail`、`IntegrationStore.recoverExpiredRuns` |
| 取消（含 cancel_requested 终止） | ABORT | `DataIntegrationRunStore.cancel`、`fail` 的 cancelled 分支 |
| 创建数据集 | DATASET | `DataIntegrationRepository.createDataset` |
| 结构/契约变化保存 | DATASET | `DataIntegrationRepository.saveDataset` |
| 回填创建/终结/取消 | START/COMPLETE/FAIL/ABORT | `BackfillStore.create/finish/fail/cancel` |

事件 id：
- run：`sha256(workspace, requestId, attempt, eventType)` 的 UUID 形状；
- dataset：`sha256(workspace, datasetId, revision, contractVersion)`；
- backfill：`sha256(workspace, requestId, eventType)`。

同一 run 的 resume 会递增 attempt，因此新执行尝试的 RUNNING/终态是新事件；同一 attempt 的重复状态写入被去重。

## 5 API、导出与重放

| 接口 | 行为 |
| --- | --- |
| `GET /api/data/events` | `limit≤100`、`type`、`aggregateKind`、`status`、`cursor`；返回 `{items,nextCursor,relay}`，**不含 payload** |
| `GET /api/data/events/:id` | 完整事件（含 OpenLineage payload） |
| `GET /api/data/events/export` | `limit≤500`、过滤与 cursor；返回 `{events:[payload...],nextCursor}`；内部 1.5 MiB 字节预算，超预算提前停止并保留游标 |
| `POST /api/data/events/:id/replay` | 仅 `delivered`/`failed`；`replays+1`、attempts 不清零、重新 pending；每次最多 3 次，超过返回 `409 EVENT_REPLAY_LIMIT` |

游标为 `base64url([occurredAt,id])`，按 `(occurred_at DESC,id DESC)` 稳定分页；列表与导出均严格校验参数（服务端 + 宿主白名单双重）。

## 6 Relay（默认关闭）

配置：

```json
{"events":{"relay":{"enabled":false,"intervalMs":15000,"concurrency":2,"maxAttempts":5,"backoffMs":30000,"sinkUrl":"https://sink.example/events"}}}
```

- `resolveEventRelayConfig` 严格校验键与边界；`sinkUrl` 必须是绝对 http(s)、无凭据/查询/片段；明文 HTTP 仅允许 loopback。配置了 sink 时，`readConfig` 要求其 origin 已被 `dataNetwork.allowedOrigins` 批准。
- `EventRelay`（`event-relay.ts`）按 scheduler worker 范式：`start/stop/tick`、并发上限、可注入 clock/onError；`EventOutboxStore.claim` 用 `FOR UPDATE SKIP LOCKED` + 短租约原子领取，领取即 `attempts+1`（崩溃消耗预算）。
- 投递：`event-sink.ts` 经 `resolveDataDestination` 固定解析地址，拒绝重定向，POST payload，`Idempotency-Key: <event id>`；2xx 成功，其余状态/网络错误为失败。
- 成功：`delivered` + `delivered_at` + attempt 行；失败：`last_error`、指数退避、超过 `maxAttempts` 终态 `failed`；不重复投递（租约 + 幂等键）。
- **无 sink**：relay 仅标记 delivered，明确是**内部事件总线**边界，不声称外部投递。
- 每个 replay 额外授予一个 `maxAttempts` 投递窗口（`attempts < maxAttempts*(replays+1)`），因此保留 attempts 也不会因重放而无法投递。
- relay 失败不影响业务运行：业务事务早已提交，relay 只改 outbox。

## 7 宿主与工作台

- 宿主 `data-api-host.mjs` 固定路由：`GET /integration/events`、`GET /integration/events/export`、`GET /integration/events/<uuid>`、`POST /integration/events/<uuid>/replay`；查询仅 `limit/type/aggregateKind/status/cursor`，POST 仍要求 JSON 体、同源与身份字段拒绝。
- 工作台服务严格校验响应结构、分页/游标、replay 后必为 `pending` 且 `replays≥1`；请求端校验 limit/type/status/cursor/UUID。
- 运行中心新增「事件出口」区块：最近 20 条（类型/聚合/时间/状态/尝试/重放次数）、详情（只读 OpenLineage JSON，超过 4000 字符默认折叠）、重放按钮（上限内）、relay 未启用/未配置 sink 提示、空/错误/无权限态；窄屏沿用既有单列布局。

## 8 验证（真实运行，2026-11-05）

| 命令 | 结果 |
| --- | --- |
| `npm run typecheck --prefix backend` | 0 error |
| `npx tsx --test tests/lineage-events.test.ts tests/lineage-relay.test.ts` | **13/13**（映射 6 + relay 7） |
| `node .local/scratch-db2.mjs "cd backend && npx tsx --test tests/openlineage-outbox.test.ts"` | **9/9**（一次性库） |
| `node --test integrations/dsh-workbench/test/data-api-host.test.mjs` | **36/36** |
| `node --test frontend/packages/workbench/tests/*.test.mjs` | **653/653**（新增事件面板 3 + 事件服务 1） |
| `npm run typecheck --prefix frontend` / `npm run build --prefix frontend` | 0 error / 通过 |
| `npm run typecheck --prefix integrations/dsh-workbench` | 0 error |

一次性库覆盖：
- 数据集创建写 DATASET（同事务），成功运行发 START/RUNNING/COMPLETE，来源失败发 FAIL，取消 pending 运行发 ABORT；
- 同一状态重复写入不新增事件；
- 名称/描述不变保存不产生数据集事件，新增字段推进 contract v2 并产生事件；
- 列表游标/详情/导出分页与上限；列表不含 payload；
- **事务回滚**同时移除业务行与 outbox 事件；提交事务两者都在；
- relay：首投 `Idempotency-Key` 正确、失败退避与 attempts 证据、超限终态、replay 后再次投递且 attempts 保留、第 4 次 replay 被拒绝、并发 claim 只成功一次；
- 0042 回滚探针。

## 9 遗留与边界

- 只映射目前运行/数据集/回填字段能表达的 facets；没有原始行值、列级质量指标或外部 OpenLineage 服务校验。
- `metadata`/`nominalTime`/`parent` 等 OpenLineage 可选字段未全部实现；DatasetEvent 使用 `eventType:'DATASET'` 扩展与标准 `dataset` 结构，未接官方客户端。
- relay 默认关闭；sink 为受控 HTTP，未测 Kafka/HTTP 批量/外部服务；无跨实例投递压力测试（租约与幂等键已实现，但未做多实例压测）。
- 导出为单页 JSON 数组（非 NDJSON），受响应大小与 1.5 MiB 预算限制。
- 回填事件与分区运行之间没有 parent facet 链；调度 dispatch 不映射事件。
- outbox 没有自动保留期/清理策略；投递证据只追加，后续需要独立的归档/清理迭代。
- 未在真实来源/生产实例验证；CI 因 GitHub Actions 账单停摆未运行。
