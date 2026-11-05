# R6d 告警通知与运行中心扩展（T6.4 / T6.5）

日期：2026-11-05
分支：`feat-data-center-r6d`（基线 `main` = `e73603e7`）
迁移：`0043_notifications.sql`（唯一新增迁移，add-only、可回滚）

## 1 范围

- **T6.4 告警与通知**：运行失败、数据过期、质量失败三类事件接入现有“应用内通知”通道（共享配置 `settings.notification: 'in-app' | 'none'`）。
- **T6.5 运行中心视图扩展**：在既有“运行记录”工作区中补充运行证据详情、跨数据集回填、事件关联跳转与通知收件箱，不新建平行目录。

本轮**只实现应用内通知**：不发送邮件、Webhook、短信或外部 IM。`notification='none'` 时服务端不写入任何通知行，界面显示空收件箱。

## 2 迁移 0043（notifications）

新增 `metaontoos_data.notifications`：

| 列 | 语义 |
| --- | --- |
| `workspace_id`, `id` | 主键 `(workspace_id, id)` |
| `kind` | `run-failed` / `dataset-stale` / `quality-failed` |
| `severity` | `warning` / `critical` |
| `title` | 1–200 字符 |
| `detail` | 有界 JSON 对象，`octet_length <= 8192`；只含标识、计数、时间与已截断错误摘要 |
| `dataset_id` | 可空，64 位十六进制数据集 id（无外键，避免通知阻碍数据集删除） |
| `run_id` | 可空运行 id（无外键） |
| `dedupe_key` | 去重键，`UNIQUE(workspace_id, dedupe_key)` |
| `status` | `unread` / `read` / `dismissed`；`read_at` 与终态一致 |
| `created_at`, `read_at` | 首次创建时间与确认时间 |

索引：`(workspace_id, status, created_at DESC, id)`（收件箱）与 `(workspace_id, dataset_id, kind, created_at DESC)`（运行失败合并窗口）。RLS `ENABLE + FORCE`，workspace 策略；仅授予 `SELECT/INSERT/UPDATE`，运行时不删除通知证据。

回滚：

```sql
REVOKE ALL ON metaontoos_data.notifications FROM metaontoos_ontology_app;
DROP TABLE IF EXISTS metaontoos_data.notifications;
```

一次性库用例在事务内执行 `REVOKE` → `DROP TABLE` → 校验 `to_regclass` 为空 → 回滚，证明迁移可回滚且探针不残留。

## 3 写入路径与去重规则

写入在业务事务内完成：业务回滚则通知不落地；业务提交则通知不丢失。

| 类型 | 触发点 | 去重键 | 合并/再触发规则 |
| --- | --- | --- | --- |
| `run-failed` | `DataIntegrationRunStore.fail()`（失败/中断，排除操作员取消）与 `recoverExpiredRuns()`（租约恢复为中断） | `run-failed:<dataset>:<runId>` | 同一运行只通知一次。同一数据集 30 分钟内反复失败合并到最近一条未忽略通知：`detail.failures + 1`，更新 `lastRunId` / `lastFailedAt` / `code` / `message`，状态回到 `unread`；超过窗口创建新通知。首次运行证据 `detail.runId` 保留。 |
| `quality-failed` | `DataIntegrationRepository.runQualityCheck()` 写入评估结果后，同一事务 | `quality-failed:<dataset>:<rulesVersion>:<structureVersion>` | 同一规则/结构版本的失败只通知一次。**复检通过不会删除或重新武装该通知**；只有规则版本或结构版本变化才产生新的通知（明确规则并测试）。 |
| `dataset-stale` | 默认关闭的 `StaleNotificationWorker` 扫描 | `dataset-stale:<dataset>:<UTC 日期>` | 每个数据集每个 UTC 日最多一条。 |

严重级别：运行失败 `critical`；质量失败与数据过期 `warning`。标题按类型生成（如“运行失败：<数据集名>”），并截断到 200 字符。

`detail` 不含源行值、凭据或完整响应体；错误消息截断到 240 字符。写入前还有一次 8 KiB 检查，超限时退化为最小标识集合。

### 3.1 数据过期判定

优先级：

1. `payload.slo.freshness.maxAgeMinutes`；
2. 否则 `payload.schedule.intervalMinutes * 2`，且 `schedule.enabled !== false`；
3. 两者都没有（或配置非法）时跳过，不猜测阈值。

扫描只考虑 `status='active'` 且存在最近一次 `succeeded + complete` 运行的数据集；年龄按该运行 `finished_at` 与当前 UTC 时间计算。每轮最多 200 个数据集，worker 持有 `afterId` keyset 游标并在末尾回绕，避免长期只扫描同一页。

配置（私有运行配置，默认关闭）：

```json
{"notifications":{"staleCheck":{"enabled":false,"intervalMs":3600000,"batchSize":200}}}
```

`intervalMs` 范围 60,000–86,400,000；`batchSize` 范围 1–200。未知键或越界值使启动配置校验失败。

## 4 API

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/data/notifications` | `limit`（1–100，默认 20）、`status`、`kind`、`cursor`；返回 `items`、`nextCursor`、`unreadCount`、`staleCheck{enabled,intervalMs}` |
| POST | `/api/data/notifications/:id/read` | 标记已读，幂等；`dismissed` 保持不变 |
| POST | `/api/data/notifications/read-all` | 将当前工作区所有 `unread` 标记为已读，返回 `{read}` |
| POST | `/api/data/notifications/:id/dismiss` | 忽略，幂等 |

列表/详情使用数据读取权限；确认动作要求数据写权限（沿用 `dataPermission` 与宿主令牌边界）。游标为 `(created_at,id)` keyset，与事件出口一致。

运行中心补充两个只读接口：

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/data/integration/runs/:id/evidence` | 聚合运行、数据集状态、检查点、质量/SLO 摘要、关联事件 id 与回填 id；不重新评估、不写任何记录 |
| GET | `/api/data/integration/backfills?page=&pageSize=` | 跨数据集回填列表（分页 ≤50） |

宿主 `data-api-host.mjs` 新增固定路由与有界查询白名单：

- `GET /notifications`（4 个受限参数）
- `POST /notifications/read-all`
- `POST /notifications/:uuid/read`
- `POST /notifications/:uuid/dismiss`
- `GET /integration/backfills`
- `GET /integration/runs/:uuid/evidence`

## 5 运行中心（工作台）

在既有 `MappingRunPanel`（运行记录工作区）内扩展，不新建平行目录：

- **通知收件箱**：未读数、未读/全部筛选、标记已读、全部已读、忽略；可跳转数据集或运行；明确显示过期扫描 worker 是否启用；空/错误/无权限/接口缺失状态齐全。
- **运行证据详情**：点击数据获取运行或事件面板的“查看运行”打开；展示状态、起止时间、行数、分区、检查点（页数/增量行数/契约结果/结构漂移）、当前可用版本、质量与 SLO 摘要、关联事件与回填链接。只读。
- **跨数据集回填**：起止日期、状态、每分区摘要、运行链接、取消与失败分区重试；复用 R6b 的既有 API 与语义。
- **事件出口**：保留 R6c 面板，新增“查看运行/查看数据集”跳转。
- 运行列表新增结束时间、错误码与“查看证据/打开数据集”显式动作；状态/数据集过滤继续走服务端有界查询。

不提供任意 SQL、表达式或前端直接拼接查询。

## 6 验证（真实运行，2026-11-05）

| 命令 | 结果 |
| --- | --- |
| `npm run typecheck --prefix backend` | 0 error |
| `npx tsx --test tests/notifications.test.ts` | 7/7 pass |
| `node .local/scratch-db2.mjs "cd backend && npx tsx --test tests/notifications-db.test.ts"` | 9/9 pass（0043 回滚探针、失败一次/合并/窗口、质量去重与版本再触发、SLO 优先的过期判定与每日一条、`none` 三类全抑制、列表过滤/游标/read/read-all/dismiss、事务原子性） |
| `node --test integrations/dsh-workbench/test/data-api-host.test.mjs` | 37/37 pass |
| `npm run typecheck --prefix frontend` | 0 error |
| `node --test frontend/packages/workbench/tests/*.test.mjs` | 662/662 pass |
| `npm run build --prefix frontend` | exit 0 |
| `npm run typecheck --prefix integrations/dsh-workbench` | 0 error |
| 相关后端单元（notifications / lineage / scheduler） | 21/21 pass |

未执行：`dev:restart`、`migrate:*`、固定实例库写入、生产发布、浏览器走查。CI 因 GitHub Actions 账单停摆未运行。

全量宿主测试 `node --test integrations/dsh-workbench/test/*.test.mjs` 为 572 pass / 5 fail / 3 skip；5 个失败均为**本 worktree 环境既有问题**，与本轮改动无关：3 个缺少 `integrations/dsh-workbench/.local/prototypes/active.json`，2 个“byte-identical build”在临时目录中无法解析 junction `node_modules`。`data-api-host.test.mjs` 全绿。

## 7 边界与未解决

- 仅应用内通知；**未实现邮件/Webhook/SMS/IM**，`none` 即完全静默。
- 过期扫描 worker 默认关闭，本轮未在生产/多实例环境实测；单进程内 keyset 游标，多实例会各自扫描（通知唯一键保证不重复，但扫描量叠加）。
- `dataset-stale` 只使用最近一次成功完成运行；没有成功运行的数据集不会提示过期。
- 质量失败按“规则/结构版本”去重，通过复检不会重新武装；需要新提醒时必须改变规则或结构版本。这是本轮明确选择，已由真库用例覆盖。
- 运行失败合并窗口为进程无关的数据库时间 30 分钟；窗口内被忽略（dismissed）的通知不参与合并，下一条失败会新建通知。
- 运行中心为只读聚合；证据详情不包含完整行值、完整 outbox payload 或凭据，只给事件 id 与摘要。
- 未做通知保留期清理/归档；表只增不减。
- 未做浏览器走查；组件测试为确定性 React 事件测试，不等于浏览器验收。
- CI 仍因账单停摆；本轮只完成本地验证与提交，未合并、未发布。
