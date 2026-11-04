# R1b 生产可观测性与告警（2026-11-05）

分支：`feat/observability-alerts`（基线 `feat/data-connector-r2c` = `13c8f509`，PR #22）
范围：迭代计划 T1.3——HTTP/数据中心/鉴权指标、Prometheus 抓取示例与告警规则、运行响应文档。
不做：生产 Prometheus/Alertmanager 部署、Grafana 面板、日志聚合、真实生产告警触发；**未新增迁移、未新增后端运行时依赖**。

提交：

| 里程碑 | 提交 | 内容 |
| --- | --- | --- |
| M1 | `f41408a2` | `feat(observability): add bounded HTTP and data-run Prometheus metrics` |
| M2 | `445141ff` | `feat(observability): add Prometheus alert rules and scrape example` |
| M3 | `b659ecf3` | `test(observability): validate metric exposition and alert rule structure` |
| M4 | 本文档所在提交 | runbook、交付状态与开发记录 |

评审中修正（同一分支）：`bca7b59c` 失败连接器无成功序列时仍告警；`5ce83b01` 无标签 histogram 的 `_sum/_count` 不输出空花括号；`648c7bce` 每个指标族只输出一次 HELP/TYPE；`8178cb2d` 未匹配请求不再回退原始路径；`781d483a` 真实 API 用例补断言。

## 1 结论

- `/metrics` 保持原有宿主令牌保护与 Prometheus 文本格式；原有 `recordRequest(method, route, status, durationMs)` 调用点不变。
- HTTP 指标从 summary 升级为 histogram，桶 `.05/.1/.25/.5/1/2.5/5/10` 秒；新增在途请求 gauge。
- 路由标签只取 Fastify 路由模板；查询串被丢弃，数字/UUID/32 位以上十六进制段折叠为 `:id`，未匹配路由统一为 `unmatched`。
- 数据中心接入 R2c 的运行终态、行数、结构漂移与增量滞后；连接器/状态/漂移/鉴权原因全部是关闭枚举。
- 告警规则 9 条，分 `metaontoos-availability` / `metaontoos-data` / `metaontoos-auth` 三组；表达式只引用本批次指标与 Prometheus 自带的 `up`。
- 抓取示例从私有文件读取 bearer token，仓库内没有令牌。
- **全部为本地代码验证；生产未接入抓取与告警，无实际触发证据。**

## 2 指标实现

实现：`backend/src/observability/metrics.ts`、`backend/src/app.ts`、`backend/src/data/integration-service.ts`

| 指标 | 类型 | 标签 | 埋点位置 |
| --- | --- | --- | --- |
| `metaontoos_http_requests_total` | counter | method/route/status | `onResponse` |
| `metaontoos_http_request_duration_seconds` | histogram | method/route/status | `onResponse`（`process.hrtime`） |
| `metaontoos_http_requests_in_flight` | gauge | — | `onRequest` +1 / `onResponse` -1 |
| `metaontoos_health_last_success_timestamp_seconds` | gauge | — | `/health` 成功后刷新；进程启动时初始化 |
| `metaontoos_data_runs_total` | counter | connector/status | `DataIntegrationServiceImpl.execute` 终态 |
| `metaontoos_data_run_duration_seconds` | histogram | connector | 同上，墙钟耗时 |
| `metaontoos_data_rows_ingested_total` | counter | connector | 成功运行 `row_count - baseRows` |
| `metaontoos_data_schema_drift_total` | counter | blocking | `checkDrift` 持久化后 |
| `metaontoos_data_incremental_lag_seconds` | histogram | — | 成功增量运行，日期型水位 |
| `metaontoos_auth_failures_total` | counter | reason | `ApiErrors` 过滤器 401/403 |
| `metaontoos_metrics_series_dropped_total` | counter | — | 既有 200 序列上限 |

### 2.1 标签边界

| 标签 | 取值 |
| --- | --- |
| `method` | GET/POST/PUT/PATCH/DELETE/HEAD/OPTIONS；其他归 `OTHER` |
| `route` | Fastify 路由模板、`:id` 折叠后的路径、`unmatched`；长度上限 200 |
| `status` | 100–599 的整数字符串；其他归 `unknown` |
| `connector` | `http` / `postgres` / `file` |
| `status`（数据运行） | `succeeded` / `failed` / `cancelled` / `interrupted` |
| `blocking` | `true` / `false` |
| `reason` | `unauthenticated` / `forbidden` / `expired` |

未知连接器、非终态状态与非枚举鉴权原因直接丢弃，不生成新序列。没有对象 id、数据集 id、来源地址、身份、令牌、错误消息或自由文本。

### 2.2 语义细节

- **鉴权失败**：`DomainError` 的 401 记 `unauthenticated`，其中 `SESSION_EXPIRED` 记 `expired`；403 记 `forbidden`。422 的调用方身份违规不计数。
- **数据运行**：只记录终态，`pending`/`running` 不产生计数，避免同一运行在多页更新中重复累计。
- **行数**：只统计成功提交的新行；增量运行不含 `baseRows`，失败/取消/中断不累计。
- **漂移**：只有 `detectPostgresDrift` 报告了实际变化（新增/删除/类型/键变化或表丢失）才计数；无漂移的常规运行不计数。
- **增量滞后**：仅当增量配置 `kind=date` 且检查点水位可被 `Date.parse` 解析时记录。数值型水位的 epoch 单位（秒/毫秒）与字符串型水位无法无歧义换算，因此不猜测、不产生样本。
- **健康时间戳**：进程启动即初始化，因此不能证明“首次健康检查已成功”；它用于发现“进程还在但就绪长期失败”。进程完全不可达由 `up` 覆盖。

## 3 告警规则

文件：`ops/prometheus/metaontoos-alerts.yml`

| 告警 | 严重度 | `for` | 依据 |
| --- | --- | --- | --- |
| `MetaOntoOSApiDown` | critical | 2m | `up==0`：抓取目标连续不可达 |
| `MetaOntoOSHealthStale` | critical | 5m | 最近成功 `/health` 超过 300 秒 |
| `MetaOntoOSHigh5xxRate` | critical | 10m | 5 分钟 5xx 比例 > 5% |
| `MetaOntoOSHighLatencyP95` | warning | 10m | 全局 p95 > 2 秒（本地普通请求基线约 0.6–1.1 秒） |
| `MetaOntoOSDataSyncFailing` | warning | 10m | 1 小时失败 ≥ 3 且无成功 |
| `MetaOntoOSIncrementalLagHigh` | warning | 15m | 成功增量水位 p95 滞后 > 1 小时 |
| `MetaOntoOSSchemaDriftBlocking` | critical | 0m | 15 分钟内出现阻断漂移 |
| `MetaOntoOSAuthFailureSpike` | warning | 10m | 按原因聚合失败率 > 0.5 次/秒 |
| `MetaOntoOSCredentialLikelyInvalid` | warning | 5m | 30 分钟 `unauthenticated` > 50 |

每条规则都有 `severity`、`summary`、`description` 与 runbook 锚点。逐条响应步骤见
[可观测性与告警](../operations/2026-11-02-observability-alerts.md)。

抓取示例：`ops/prometheus/scrape.example.yml`，`authorization.credentials_file` 指向
`/etc/prometheus/metaontoos-api-token`（0600，独立于仓库）。

## 4 真实本地验证

### 4.1 指标与规则测试

```
$ npx tsx --test --test-concurrency=1 tests/metrics.test.ts tests/observability-alerts.test.ts
✔ metrics text is parseable and HTTP durations are cumulative histograms
✔ repeated scrapes do not duplicate metric registration
✔ route labels normalize identifiers and never carry query strings
✔ unknown methods and statuses stay in a closed label set
✔ concurrent recordings do not lose increments
✔ in-flight gauge and readiness timestamp are exported
✔ data run metrics use only bounded connector and terminal status labels
✔ drift and authentication labels are closed enums
✔ labels are escaped and the series table is capped
✔ alert rules parse and satisfy the required structure
✔ scrape example reads the bearer token from an owner-private file
ℹ tests 11
ℹ pass 11
ℹ fail 0
```

测试覆盖：

- 严格解析 Prometheus 文本（每条样本行可解析）；histogram 桶累积、`+Inf`、`_sum`、`_count`；
- 重复 `renderMetrics` 不重复 `# TYPE`；
- 查询串、数字/UUID/十六进制路径段不进入标签，且原文不出现在输出；
- 未知 method/status/connector/鉴权原因被丢弃；
- 500 次并发记录不丢计数；
- 在途 gauge 增删与健康时间戳；
- 数据运行终态、行数、漂移、滞后、鉴权计数；
- 告警 YAML 可解析、组/名称唯一、必填字段、severity 白名单、`for` 格式、`expr` 引用的指标在 M1 清单内；
- 抓取示例只从文件读取令牌，不内联凭据。

### 4.2 类型检查

```
$ npm run typecheck --prefix backend
> tsc --noEmit
（0 error）
```

### 4.3 M1 提交前的既有测试

```
$ npx tsx --test --test-concurrency=1 tests/metrics.test.ts
ℹ tests 2
ℹ pass 2
ℹ fail 0
```

### 4.3 真实 API 接线（本地数据库）

```
$ npx tsx --test --test-concurrency=1 tests/api.test.ts
ℹ tests 1
ℹ pass 1
ℹ fail 0
```

该用例对真实 `createApp` 注入请求，验证：

- `/metrics` 无令牌 401、有令牌 200 且 `Content-Type` 为 `text/plain`；
- 响应包含 `metaontoos_http_requests_total`、`metaontoos_http_request_duration_seconds_bucket`、
  `metaontoos_http_requests_in_flight`；
- 前一步未授权抓取使 `metaontoos_auth_failures_total{reason="unauthenticated"}` ≥ 1。

`infra/tencent/verify.mjs` 仍只依赖 `metaontoos_http_requests_total` 与
`metaontoos_process_uptime_seconds`，探针契约不变。

### 4.4 全量单测

```
$ npm test --prefix backend
ℹ tests 391
ℹ pass 374
ℹ fail 17
```

17 个失败与 R2c 记录一致：`Dedicated acceptance database required`、
`UUID-scope DB mutations require explicit opt-in`、`Disposable-workspace mutation opt-in required`
以及环境变量断言，均为既有环境守卫，不是本批次回归。本批次新增的 11 个用例全部通过。

## 5 边界与未验证

- **没有运行 Prometheus。** 告警 YAML 只做了结构与指标名校验，没有在 Prometheus 中加载计算，也没有 Alertmanager 路由、值班通道或真实告警触发记录。
- **生产未接入。** 没有部署抓取端、令牌文件或规则文件；不得把本地测试写成“生产已告警”。
- **指标是单进程内存态。** 重启清零；多实例各自计数，跨实例聚合依赖 Prometheus。
- **检索失败没有专用指标。** 只能通过检索路由的 HTTP 状态/延迟与日志观察；无法区分“检索内部失败但返回 200”的情况。
- **增量滞后只覆盖日期型水位。** 数值型和字符串型水位不产生样本，因此 `MetaOntoOSIncrementalLagHigh` 对这些数据集不会触发。
- **告警阈值未经生产流量校准。** 5xx 5%、p95 2 秒、鉴权 0.5 次/秒等依据本地基线与内部平台低流量假设，生产接入后需按真实流量复核。
- **`metaontoos_health_last_success_timestamp_seconds` 在首次探测前也有值**（进程启动时刻），不能作为“已成功”的独立证据。
- **未新增后端运行时依赖**；YAML 校验器是测试辅助 `backend/tests/helpers/mini-yaml.ts`，只支持本仓库规则文件用到的 YAML 子集。
- **CI 待账单恢复。** GitHub Actions 因私有仓库账单/支出上限停摆，所有 PR job 0 步失败；本批次只做本地验证，push + 开 PR 即止，合并前需在账单恢复后重跑。
- 未提交 `backend/scripts/rehearse-g5-models.ts`（会话开始前已存在的未跟踪文件，不属于本批次）。

## 6 关键文件

- `backend/src/observability/metrics.ts`：有界注册表、histogram、数据运行/漂移/鉴权/健康指标、路由归一化。
- `backend/src/app.ts`：在途 gauge、鉴权失败计数、健康成功时间戳、`unmatched` 路由兜底。
- `backend/src/data/integration-service.ts`：运行终态、行数、漂移阻断、日期水位滞后。
- `ops/prometheus/metaontoos-alerts.yml`：9 条告警规则。
- `ops/prometheus/scrape.example.yml`：bearer token 文件读取示例。
- `docs/operations/2026-11-02-observability-alerts.md`：指标/阈值/响应手册。
- `docs/operations/2026-11-02-production-runbook.md`：新增“告警响应”小节与限制更新。
- `docs/operations/2026-11-02-delivery-status.md`：D4/D5 与遗留风险的本地/生产边界。
- 测试：`backend/tests/metrics.test.ts`、`backend/tests/observability-alerts.test.ts`、`backend/tests/helpers/mini-yaml.ts`。
