# 数据中心可观测性与告警（2026-11-02）

本文件说明 MetaOntoOS API 暴露的指标、仓库内告警规则、抓取方式与响应步骤。

**状态边界：** 指标与规则已在本地代码实现并通过本地测试；**尚未接入生产 Prometheus，也没有生产告警实际触发的证据**。生产是否生效只能在部署抓取端并观察到 `up=1`、规则 `health=ok` 后才能写为已验证。规则文件路径：`ops/prometheus/metaontoos-alerts.yml`；抓取示例：`ops/prometheus/scrape.example.yml`。

## 1 抓取与规则加载

`/metrics` 仍受宿主令牌保护：无令牌返回 401，令牌与业务 API 相同（`apiToken`）。

1. 把宿主令牌写入 Prometheus 主机的私有文件（`root` 或 `prometheus` 属主、`0600`）：
   `/etc/prometheus/metaontoos-api-token`。
2. 把 `ops/prometheus/scrape.example.yml` 的 `scrape_configs` 合并进 Prometheus 配置。
   该示例使用 `authorization.credentials_file`，从磁盘读取 bearer token，仓库内没有令牌。
3. 在 Prometheus 配置中加入：

   ```yaml
   rule_files:
     - /etc/prometheus/metaontoos-alerts.yml
   ```

4. 重载后核对：
   - Target 页面 `metaontoos-api` 为 `UP`；
   - `/api/v1/rules` 中三组规则均为 `health=ok`；
   - `/metrics` 出现 `metaontoos_http_requests_total`、`metaontoos_http_request_duration_seconds_bucket`。

**未接入时不要**把本文的“规则已入仓”当成“生产已告警”。生产抓取端、告警路由（Alertmanager）与值班通道仍需部署验证。

## 2 指标清单

所有标签都是有限集合；没有对象 id、数据集 id、查询串、来源地址、身份、凭据或自由文本。

| 指标 | 类型 | 标签 | 含义 | 基数上限 |
| --- | --- | --- | --- | --- |
| `metaontoos_http_requests_total` | counter | `method`,`route`,`status` | HTTP 请求数 | method 8 种（未知归 `OTHER`）；route 为 Fastify 路由模板或 `unmatched`；status 为 100–599 或 `unknown`；HTTP 序列总上限 200 |
| `metaontoos_http_request_duration_seconds` | histogram | `method`,`route`,`status` | 请求耗时，桶 `.05/.1/.25/.5/1/2.5/5/10` 秒 | 同上 |
| `metaontoos_http_requests_in_flight` | gauge | 无 | 当前在途请求数 | 1 |
| `metaontoos_health_last_success_timestamp_seconds` | gauge | 无 | 最近一次 `/health` 成功的时间戳；进程启动时初始化为启动时刻 | 1 |
| `metaontoos_data_runs_total` | counter | `connector`,`status` | 数据运行终态计数 | connector `http`/`postgres`/`file`；status `succeeded`/`failed`/`cancelled`/`interrupted` |
| `metaontoos_data_run_duration_seconds` | histogram | `connector` | 数据运行墙钟耗时，桶 `1/5/10/30/60/120/300` 秒 | connector 3 种 |
| `metaontoos_data_rows_ingested_total` | counter | `connector` | 成功运行新提交的行数（增量运行不含基线行） | connector 3 种 |
| `metaontoos_data_schema_drift_total` | counter | `blocking` | 结构漂移报告数；只在实际发现变化时记录 | `true`/`false` |
| `metaontoos_data_slo_breaches_total` | counter | `kind` | 资产级 SLO 评估中未通过（fail）的指标数；每次显式评估按失败指标累加，`pass`/`unknown` 不计数 | `freshness`/`volume`/`schema`/`quality` |
| `metaontoos_data_incremental_lag_seconds` | histogram | 无 | 成功增量运行的检查点水位与完成时间差；桶 `60/300/900/3600/21600/86400/604800` 秒 | 1 |
| `metaontoos_auth_failures_total` | counter | `reason` | 401/403 失败计数 | `unauthenticated`/`forbidden`/`expired` |
| `metaontoos_metrics_series_dropped_total` | counter | 无 | HTTP 序列超过 200 上限后丢弃的组合数 | 1 |
| `metaontoos_process_uptime_seconds` | gauge | 无 | 进程运行秒数 | 1 |
| `metaontoos_process_resident_memory_bytes` | gauge | 无 | 进程常驻内存 | 1 |
| `metaontoos_nodejs_heap_used_bytes` | gauge | 无 | V8 已用堆 | 1 |

实现要点：

- **路由归一化。** 标签取 Fastify 的路由模板（如 `/api/ontology/drafts/:id`），不取原始 URL；查询串被丢弃，数字段、32 位以上十六进制段与 UUID 段折叠为 `:id`，未匹配路由统一为 `unmatched`。
- **鉴权原因。** 401 记为 `unauthenticated`，其中 `SESSION_EXPIRED` 记为 `expired`；403 记为 `forbidden`。422 的调用方身份违规不计入鉴权失败。
- **数据运行。** 只记录终态，避免 `pending`/`running` 造成重复计数；失败、取消、中断都不累计行数，也不更新可用版本。
- **增量滞后。** 只有 `kind=date` 且检查点水位可被 `Date.parse` 解析时才记录。数值型（口径可能是 epoch 秒或毫秒）与字符串型水位不猜测时区/单位，因此不产生滞后样本。
- **漂移。** 每次 PostgreSQL 同步都会比较结构与基线；只有出现新增/删除/类型变化/主键或水位变化时才增加计数，`blocking` 表示本次是否阻断。无漂移的常规运行不计数。
- **资产级 SLO。** 只有显式评估成功保存后，`status=fail` 的配置项才累加；`unknown`（无成功运行、无上一成功运行、无结构比较、从未质量评估或评估过期）不计数。SLO 是告警与衡量信号，不阻断同步（阻断仍由质量策略与契约门禁负责）。
- **健康时间戳。** 健康检查成功后才刷新；抓取目标消失由 `up` 覆盖，进程存活但就绪失败由该 gauge 的停滞覆盖。

## 3 告警清单

规则文件：`ops/prometheus/metaontoos-alerts.yml`。表达式只引用上表指标与 Prometheus 自带的 `up`。

| 告警 | 组 | 严重度 | 条件（`for`） | 阈值依据 |
| --- | --- | --- | --- | --- |
| `MetaOntoOSApiDown` | availability | critical | `up{job="metaontoos-api"} == 0`，2 分钟 | 单实例 API；一次抓取失败多为抖动，连续 2 分钟视为不可用 |
| `MetaOntoOSHealthStale` | availability | critical | 最近成功 `/health` 超过 300 秒，持续 5 分钟 | 就绪失败通常伴随数据库/授权/内核故障；5 分钟给重启与冷启动留出余量 |
| `MetaOntoOSHigh5xxRate` | availability | critical | 5 分钟 5xx 比例 > 5%，持续 10 分钟 | 内部平台正常 5xx 接近 0；5% 已代表用户可见故障 |
| `MetaOntoOSHighLatencyP95` | availability | warning | 全局 p95 > 2 秒，持续 10 分钟 | 本地基线普通请求 p50–p95 约 0.6–1.1 秒（见运行手册容量表）；语义路径已知偏慢，故先 warning |
| `MetaOntoOSDataSyncFailing` | data | warning | 1 小时内失败 ≥ 3 次且成功为 0（无成功序列时同样触发） | 单次网络失败不应打扰；3 次且完全没有成功提交说明连接器/凭据/来源持续异常 |
| `MetaOntoOSIncrementalLagHigh` | data | warning | 成功增量运行水位 p95 滞后 > 1 小时，持续 15 分钟 | 调度粒度未知，1 小时允许短时补跑；持续滞后说明源停止更新或调度未触发 |
| `MetaOntoOSSchemaDriftBlocking` | data | critical | 15 分钟内 `blocking="true"` 增加，0 分钟 | 阻断漂移意味着本次没有读取数据且不会替换可用版本，必须人工核对 |
| `MetaOntoOSDataSloBreach` | data | warning | 1 小时内按 `kind` 的 SLO 违约计数增加，0 分钟 | 评估是人工显式触发；违约不代表同步失败，但需要核对阈值或来源，不应直接放宽阈值消除告警 |
| `MetaOntoOSAuthFailureSpike` | auth | warning | 按原因聚合的失败率 > 0.5 次/秒，持续 10 分钟 | 内部平台正常鉴权失败远低于此；持续突增可能是暴力尝试或凭据失效 |
| `MetaOntoOSCredentialLikelyInvalid` | auth | warning | 30 分钟内 `unauthenticated` > 50 次，持续 5 分钟 | 低流量内部平台 30 分钟 50 次未认证请求已明显异常，常见于令牌轮换未同步 |

## 4 告警响应

### MetaOntoOSApiDown

1. 确认进程/容器：`systemctl status metaontoos-api`（或 Compose 服务状态）与 `journalctl -u metaontoos-api`。
2. 直接访问 `GET /health`；若 200 但抓取失败，检查网络、抓取目标与 `metaontoos-api-token` 文件权限。
3. 若 `/metrics` 返回 401，说明令牌文件与当前 `apiToken` 不一致；按运行手册“凭据与轮换”同步，不要改仓库。

### MetaOntoOSHealthStale

1. 访问 `/health` 确认返回码；失败时按运行手册故障表依次检查 PostgreSQL、共享授权、Neo4j 与对象存储。
2. 看 `metaontoos_http_requests_total{route="/health"}` 是否有请求；完全没有请求说明抓取端没有探测 `/health`。
3. 重启前先保留日志；重启 API 会重置内存计数。

### MetaOntoOSHigh5xxRate

1. 在 API 日志定位 5xx 的 route 与时间窗；指标标签可直接对应路由模板。
2. 检查最近一次发布、数据库连接、对象存储与 Neo4j 可用性。
3. 若为发布引入，按运行手册回滚应用（保留数据库）；否则先修依赖再观察。

### MetaOntoOSHighLatencyP95

1. 用 `sum by (route,le) (rate(metaontoos_http_request_duration_seconds_bucket[5m]))` 找出慢路由。
2. 语义对象读取已知偏慢，优先看是否叠加了数据量或并发；不要仅凭全局 p95 回滚。
3. 按运行手册容量章节记录复测数据，避免把本地基线当生产承诺。

### MetaOntoOSDataSyncFailing

1. 在运行中心按连接器查看失败运行与 `error.code`；失败运行不会替换上一可用版本。
2. 核对来源可达性、凭据版本（`credentialVersion`）与来源检查是否过期。
3. `DATA_SOURCE_CHECK_REQUIRED` 需重新检查来源；网络类错误可按运行记录重试。

### MetaOntoOSIncrementalLagHigh

1. 确认调度是否按时触发（外部调度调用幂等 `startRun`）。
2. 检查源表水位列是否仍有新数据；源停止写入时滞后会持续增长但并不代表同步故障。
3. 核对最近成功运行的检查点水位与行数，不要手工改检查点。

### MetaOntoOSSchemaDriftBlocking

1. 打开该次运行的漂移报告（`reasons`、`added`/`removed`/`typeChanged`/`keyChanged`）。
2. 主键或水位列变化、选中列删除、表丢失属于不可确认的阻断项；修正来源或重新保存数据集基线。
3. 其他变化只有在确认影响后才允许带 `acknowledgeDrift` 重跑；不要为了消除告警直接忽略。

### MetaOntoOSDataSloBreach

1. 打开对应数据集的「资产级 SLO」，逐项阅读 `pass`/`fail`/`unknown` 与依据、来源运行；`unknown` 不等于通过，也不是违约。
2. 按 `kind` 分流：`freshness` 看调度与最近成功运行；`volume` 看来源行数与阈值；`schema` 看最近运行的契约 BREAKING/漂移证据；`quality` 看最近质量评估与是否过期。
3. 先修来源或触发重评；只有确认业务口径变化后才调整阈值。SLO 不阻断同步，不要为消除告警而关闭质量策略或契约门禁。

### MetaOntoOSAuthFailureSpike

1. 按 `reason` 区分：`unauthenticated` 看宿主令牌/抓取端，`expired` 看会话批量过期，`forbidden` 看跨域或权限策略变更。
2. 从反向代理日志按来源地址与 User-Agent 定位；不要在日志或标签中记录令牌。
3. 确认是攻击时按运行手册在边界限流/封禁，不修改业务授权数据。

### MetaOntoOSCredentialLikelyInvalid

1. 核对宿主令牌与 Prometheus 凭据文件是否为当前值；轮换后必须同步抓取端。
2. 排除抓取端后，检查是否有外部扫描；必要时在反向代理层限制来源。
3. 不要为消除告警而放宽 `/metrics` 的令牌校验。

## 5 与运行手册的对应

- 拓扑、发布、回滚、备份：[生产运行手册](2026-11-02-production-runbook.md)。
- 发布后冒烟与 `/metrics` 探针：运行手册“冒烟检查”。
- API、登录、语义服务、上传故障的分流：运行手册“故障处理”。
- 宿主令牌轮换与抓取端同步：运行手册“凭据与轮换”。
- 容量基线与已知延迟：[生产运行手册](2026-11-02-production-runbook.md) 容量章节。

## 6 边界

- 本地只验证了指标文本格式、规则结构、标签归一化与阈值表达式；**没有启动 Prometheus 实际计算告警，也没有生产告警触发记录**。
- 指标是单进程内存态：重启清零，多实例部署时每个实例各自计数；跨实例聚合依赖 Prometheus。
- 未接入 Alertmanager 路由与值班通道；告警是否送达未验证。
- GitHub Actions 因私有仓库账单停摆，本轮 PR 的 CI 无法运行；合并前需在账单恢复后重跑。
- `metaontoos_health_last_success_timestamp_seconds` 在进程启动时初始化为启动时刻，因此首次探测前也会有值；这不是“已经成功”的证据。
