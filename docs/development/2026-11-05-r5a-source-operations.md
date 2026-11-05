# R5a · 受控源操作注册表（T5.3，payload 版，无迁移）

**日期：** 2026-11-05
**分支：** `feat/r5a-source-operations`（基线 `main` = `cd2afb3b`，含 R4e 合并 `126a785f` 与其后文档）
**范围：** T5.3 源操作注册表——操作声明（输入/输出/幂等/限制）、受控 HTTP 调用、有界回执、未知结果核对、按 requestId 读回；工作台最小入口；宿主白名单。
**迁移：** **无。** 操作声明与回执保存在 `metaontoos_data.http_sources.payload`（与 `check`/`schedule`/`incremental` 同模式）。独立 `source_operation`/`source_operation_run` 表留到 CI 恢复后的 R5b。

## 1 设计边界

- 每个来源最多声明 20 条操作；每条操作只有**固定的 origin + path + method**。调用方只能填写声明内的扁平输入键，不能选择 URL、方法、请求头、查询参数或请求体结构。
- `path` 必须相对来源 origin、以 `/` 开头，禁止协议/主机、`?`、`#`、`\`、空白、`%`、空段、`.`、`..`；长度 ≤512。`origin + path` 仍在来源 origin 内。
- 输入只支持扁平键（≤20）：`string`/`number`/`boolean`，字符串 ≤1024 字节（可声明更小的 `maxLength`），可声明 `required` 与封闭 `enum`；未知键、嵌套值、类型不符、超长、控制字符一律拒绝。
- `idempotency=requestId` 时发送固定请求头 `Idempotency-Key: <requestId>`；`none` 时请求头不发送，但 requestId 仍用于本地回执核对。
- `maxResponseBytes` 为 1024–262144，缺省 262144（256 KiB）。超限回执为 `unknown`，不截断成成功。
- 客户端的 URL/method/header 不进入调用；来源凭据只经共享凭据引用解析，**不写入回执、日志或响应**。回执正文若包含认证值，按 `DATA_OPERATION_SECRET_ECHO` 记为 `unknown` 且不保存正文。
- 没有真实来源/真实数据/真实消费方时，本轮的“受控 HTTP 源”是本地 fixture 与本机来源；不写成生产就绪。

## 2 操作声明（源 payload）

```json
{
  "id": "op_query",
  "name": "查询库存",
  "method": "GET|POST",
  "path": "/inventory",
  "input": {
    "sku": {"type": "string", "required": true, "maxLength": 64},
    "verbose": {"type": "boolean", "required": false},
    "channel": {"type": "string", "enum": ["web", "store"]}
  },
  "idempotency": "requestId|none",
  "maxResponseBytes": 4096,
  "description": "只读查询"
}
```

- 未知键、重复 `id`、>20 条、`id` 不是 `op_[a-z0-9]{4,32}`、`name` 为空/超 120 字、`method` 不是 GET/POST、`idempotency` 非法、`maxResponseBytes` 越界 → `422 INVALID_DATA_SOURCE_OPERATIONS`。
- 声明随 `PUT /api/data/integration/sources/:id`（等价路径）保存；保存后 `sourceView` 返回 `operations` 与有界 `operationSummary`，但**不返回回执正文**。
- 旧来源没有 `operations` 时完全跳过；传空数组会清空声明。回执是运行证据，普通保存会保留，直到容量淘汰。
- 前端来源编辑器可新增/编辑/移除操作；提供名称、方法、固定路径、幂等、响应上限、说明与扁平输入声明（JSON）。不提供任意 URL/方法/请求头编辑。

### 声明校验示例

| 输入 | 结果 |
| --- | --- |
| `GET /inventory` + `sku` 字符串 | 接受 |
| `GET //evil.example/x`、`/a?x=1`、`/../secret`、`http://evil/x`、`/a%2f` | `422 INVALID_DATA_SOURCE_OPERATIONS` |
| `DELETE`、`idempotency=always`、重复 `id`、21 条操作 | `422 INVALID_DATA_SOURCE_OPERATIONS` |
| 输入 21 个键、键名含 `-`、`type=object`、`maxLength` 用在 number | `422 INVALID_DATA_SOURCE_OPERATIONS` |

## 3 调用、回执与未知结果

### API

| 方法/路径 | 合同 |
| --- | --- |
| `POST /api/data/integration/sources/:id/operations/:opId/invoke` | `{revision, requestId, input?}`；返回 `{receipt, replayed, sourceRevision, evicted}` |
| `GET /api/data/integration/sources/:id/operations/:opId/receipts?page=&pageSize=` | 回执列表；`page` ≥1，`pageSize` 1–20；按结束时间倒序 |
| `GET /api/data/integration/sources/:id/operations/:opId/receipts/:requestId` | 单条回执 |
| `POST /api/data/integration/sources/:id/operations/:opId/reconcile` | `{requestId}`；只核对未知回执，不重发写操作 |

### 调用顺序（无新表）

1. **读取与重放**：读取来源、操作声明与既有回执。同一 `requestId` + 操作已存在回执时直接返回冻结结果（`replayed=true`），不检查 revision、不调用上游；若同时提供了不同输入，返回 `409 DATA_SOURCE_OPERATION_REQUEST_CONFLICT`。
2. **前置校验**：来源启用、revision CAS、输入符合声明、来源凭据可用、origin 在数据网络策略内。origin/DNS 预检在写回执前完成，未获准目标不会留下 pending 回执。
3. **预留**：在来源 payload 写入 `status=unknown`、`code=OPERATION_IN_FLIGHT` 的 pending 回执，来源 revision+1（CAS）。并发同 requestId 的第二个请求看到 pending 回执后直接返回，不再次发送。
4. **受控调用**：固定 origin+path，超时 ≤15 秒；不跟随重定向；响应按声明上限有界读取；`beforeSend` 重新校验会话/凭据版本；只有声明内的输入进入 GET 查询串或 POST JSON。
5. **落回执**：成功/上游失败/未知都写回执并 revision+1；若落回执失败，调用已经发生，接口返回 `503 DATA_SOURCE_OPERATION_RECEIPT_UNAVAILABLE`，pending 的 unknown 回执仍可按 requestId 读回。

### 回执

```json
{
  "operationId": "op_query", "requestId": "...", "inputDigest": "sha256",
  "status": "succeeded|failed|unknown",
  "code": "DATA_OPERATION_SUCCEEDED",
  "message": "...", "statusCode": 200,
  "responseBytes": 11, "responseDigest": "sha256", "responseTruncated": false,
  "previewType": "json|text|empty", "preview": "{\"ok\":true}",
  "idempotencyHeader": true,
  "startedAt": "...", "finishedAt": "...", "sourceRevision": 0
}
```

- 成功：2xx，`succeeded`；上游 3xx/4xx/5xx：`failed`，稳定 code（`DATA_OPERATION_REDIRECT`/`AUTH_REJECTED`/`RATE_LIMITED`/`UPSTREAM_UNAVAILABLE`/`UPSTREAM_REJECTED`）。
- **未知**：超时、响应中断、连接中断、响应超过上限、JSON/UTF-8 解析失败、响应回显认证值 → `unknown`，不记为失败、不自动重试。调用可能已产生副作用，必须在上游核对。
- 回执容量：来源 payload 最多 20 条；新回执写入后淘汰最旧条目，`operationSummary.receiptsEvicted` 与列表 `evicted` 明确记录淘汰数。单条预览 ≤32 KiB；摘要覆盖收到的完整正文（超限时为已收前缀）。
- 回执不是业务数据表：不参与数据集读取、不进入血缘/质量/SLO，也不支持跨来源查询。

### 未知结果核对

`POST .../reconcile` 输入 requestId：

- 已是 `succeeded`/`failed`：返回 `reconciled=false, reason=ALREADY_FINAL`。
- 仍是 `unknown`：当前 payload 版没有声明式上游回读，返回 `reconciled=false, reason=UPSTREAM_RECONCILE_UNAVAILABLE` 并说明“未重试写操作，请通过上游系统按 requestId 核对”。**禁止**通过重试写操作来“确认”结果。
- 回执保持 `unknown`，不会因为核对动作被改写为成功。

### 并发与 CAS

- 来源 revision CAS 保护预留与落回执；并发同 requestId 只产生一次外部调用（第二个请求等待/读取 pending）。
- 跨进程并发没有唯一索引兜底（无独立表）：本轮的保证来自来源行 `FOR UPDATE` + revision CAS + pending 回执。R5b 的独立表会用 `(workspace, source, operation, request_id)` 唯一约束补齐。
- 调用在请求内同步完成；没有后台重试队列。

## 4 工作台

- 数据接入来源详情新增「源操作（N）」入口：操作列表、声明摘要、按声明生成的扁平输入表单、请求 id、来源修订、调用按钮、新请求、回执列表、按 requestId 读回、未知结果核对。
- 回执展示状态、code、上游状态码、响应字节/截断、幂等头、起止时间、摘要与有界预览；未知态明确“可能已产生副作用，不会自动重试”。
- 只读用户可查看声明与历史回执，但调用按钮禁用并提示需要完整数据读写权限；来源停用时只能查看历史回执。
- 不提供任意 URL/方法/请求头编辑；窄屏下操作列表与详情上下排列。

## 5 验证（真实运行，2026-11-05）

```text
npm run typecheck --prefix backend                         # 0 error
npx tsx --test tests/source-operations.test.ts tests/data-http-domain.test.ts tests/data-http-transport.test.ts
                                                            # 49/49 pass
METAONTOOS_ACCEPTANCE_MUTATIONS=true npx tsx --test tests/data-integration-source-operations.test.ts
                                                            # 1/1 pass
npm run typecheck --prefix frontend                         # 0 error
node --test frontend/packages/workbench/tests/*.test.mjs    # 628/628 pass
npm run build --prefix frontend                            # 通过
npm run typecheck --prefix integrations/dsh-workbench       # 0 error
node --test integrations/dsh-workbench/test/data-api-host.test.mjs  # 32/32 pass
npm test --prefix backend                                  # 453 tests / 436 pass / 17 fail（全部为既有 METAONTOOS_ACCEPTANCE_MUTATIONS 环境守卫）
```

真库用例 `tests/data-integration-source-operations.test.ts` 覆盖：声明保存与读回 → 调用成功回执 → 同 requestId 重放不重复请求 → 不同输入冲突 → 新 requestId 新调用 → 陈旧 revision 拒绝 → 回执列表/单条读回 → 断连 unknown → reconcile 不重试 → 同 requestId 重放 unknown → 302 failed → 超大响应 unknown → 未获准 origin 无 pending 回执 → 停用拒绝 → 非法声明拒绝 → 普通保存保留回执 → 21 次调用淘汰到 20 条。

## 6 边界与后续

- **无迁移**：回执在 `http_sources.payload`，容量 20 条、单条预览 ≤32 KiB；不支持跨来源查询、独立回执表、后台重试、上游声明式核对。R5b 在 CI 恢复后增加 `source_operation` / `source_operation_run` 表与唯一约束。
- **未知结果**：只有本地回执证据；没有真实上游核对接口时保持 `unknown`，不会把“重新调用”当作核对。
- **网络与凭据**：受控 HTTP 调用沿用现有数据网络策略（origin 批准、DNS pin、禁止重定向、凭据引用）；POST 操作是声明内的业务动作，不复用只读 POST 模板指纹。
- **未做**：真实外部系统 UAT、跨进程并发压力、浏览器走查（固定实例未重启）、生产发布；T5.1 平台记录命令、T5.2 应用中心动作对接、T5.4 完整记录维护入口留后续。
- **CI**：GitHub Actions 仍因私有仓库账单/支出上限停摆；本轮只做本地验证、push + 开 PR，不修/不重跑 CI。

## 7 文件

- `backend/src/data/source-operations.ts` — 声明/输入校验、固定路径请求、回执边界与淘汰。
- `backend/src/data/source-operation-transport.ts` — 受控 HTTP 调用、超时、重定向、响应上限、未知状态。
- `backend/src/data/source-operation-store.ts` — 预留/落回执、重放、列表/读回/核对。
- `backend/src/data/integration-records.ts`、`http-domain.ts`、`integration-repository.ts`、`integration-service.ts`、`integration-controller.ts` — payload、保存、服务与路由。
- `frontend/packages/workbench/src/contracts/data-integration.ts`、`services/http-data-integration-service.ts`、`features/data/DataSourceEditor.tsx`、`DataSourceOperations.tsx`、`DataSourceManager.tsx`、`data.css` — 契约、传输、声明编辑与调用面板。
- `integrations/dsh-workbench/src/data-api-host.mjs` — 四条操作路由、回执分页与 64 KiB 调用体上限。
- 测试：`backend/tests/source-operations.test.ts`、`backend/tests/data-integration-source-operations.test.ts`、工作台组件/HTTP 服务测试、宿主测试。
