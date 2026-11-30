# Round 8 · 跨中心独立复测（agent-cross）

- 仓库：`D:\Hermes\Workspace\10_Projects\MetaPlatform-Ontology`
- 源码 HEAD：`1299f5da`；运行版本：`c33a3314`（未重启）
- 入口：`http://127.0.0.1:3103`，账号 `0c70afbb-ec57-4b6e-ae1a-ad77a12aec4e`
- 方式：只读探针 + 唯一前缀 `r8x-*` 本地测试数据；未改代码、未重启、未写远端生产
- 结果文件：`agent-cross.json`；原始证据：`evidence-cross8/`

## 汇总

| total | pass | fail | blocked | p0 | p1 | p2 | p3 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 16 | 14 | 1 | 1 | 0 | 10 | 6 | 0 |

判定口径：`fail` 仅 1 项（x08 伪造身份头状态码不符）；`blocked` 1 项（x14 度量无已发布 fixture）。其余跨中心链路均以实测响应与断言通过。

## 失败与阻塞

### x08 认证/权限 — FAIL（p1）

- 无会话：`GET /semantic-data-api/catalog`、对象查询 → `401 UNAUTHORIZED`（符合）。
- 伪造 `x-metaontoos-account-match: 11111111-1111-4111-8111-111111111111`（携带真实会话 cookie，rawFetch 绕过调用层覆盖）：
  - `GET /data-api/assets` → **409** `ACCOUNT_CHANGED`
  - `POST /ontology-api/objects/query` → **409** `ACCOUNT_CHANGED`
  - `POST /ontology-api/measures/query` → **409** `ACCOUNT_CHANGED`
- `docs/development/2026-11-30-round5-full-function-remediation.md:12` 记录 #101 为“对象/度量查询伪造 account-match 422”，实测为 409，契约/文档不一致；拒绝语义本身成立。
- 复现：`node evidence-cross8/discover8i2.mjs`，查看 `forged.assets/obj/measure.status`；或：

```bash
curl -s -o /dev/null -w '%{http_code}' \
  -b "metaontoos_session=<SESSION>" \
  -H 'x-metaontoos-account-match: 11111111-1111-4111-8111-111111111111' \
  -H 'content-type: application/json' \
  -d '{"request":{"objectId":"partner","mode":"published"}}' \
  http://127.0.0.1:3103/metaontoos-platform/ontology-api/objects/query
# → 409
```

### x14 对象/度量 metadata — BLOCKED（p2）

- 对象侧 PASS：伙伴 published `pageSize=2` → `complete=true, rows=2, totalRows=3, matchingCount=3, fields=3, limits.maxPageSize=100`。
- 度量侧无法验证：`POST /ontology-api/measures/query {"request":{"measureId":"partner-count","mode":"published"}}` → `404 MEASURE_NOT_FOUND`；`GET /ontology-api/archive/model` 的 `working` 无 `measures`，`semantics.items` 中 `active-count` 仅为 draft（无 version）。
- 结论：环境没有已发布度量 fixture，不能验证度量 metadata 与 total；按“不伪造”标记 blocked。

## 全部检查

| id | 优先级 | 结果 | 检查项 | 关键观测 |
| --- | --- | --- | --- | --- |
| x01 | p1 | PASS | 资产/数据集 → 语义对象 → 来源字段 | 148 资产；ZZ total 1203；assetId/row/mappingRunId 可见；source.datasetId 为派生映射 ID（非资产 datasetId，已复算） |
| x02 | p1 | PASS | #85 1200 行过滤 300 | total=300、scanned=1203、page 1–50/51–100、complete=true、重放同 invocation |
| x03 | p1 | PASS | 对象发布 → 回滚 | snapshot-1 rev3 生成；active 0.9↔snapshot-1；release 2.0 保留；workspace 指针未动 |
| x04 | p1 | PASS | 数据服务全生命周期 | 创建/发布/审批/调用/幂等/retire；retire 后 invoke 410 `SERVICE_RETIRED` |
| x05 | p1 | PASS | 应用提案 confirm/execute/compensate | rev0→1→2→3；重放 sameExecution=true；伙伴 A rev 6→7→8 |
| x06 | p1 | PASS | 共享策略 draft/发布/回滚 | publish 后 write evaluate=confirm，disable 后=deny，effective 保留 |
| x07 | p2 | PASS | 知识 ingest/search/combined | 5 篇文档；search 5 条；combined 5 条 |
| x08 | p1 | **FAIL** | 认证/权限 | 401 通过；伪造头 409 而非 422（见上） |
| x09 | p1 | PASS | 业务关联/待处理/运行记录 | coverage committed/issue0；operations 20（8 committed/5 succeeded/1 blocked/2 failed/2 conflict/2 cancelled）；runs 3 succeeded |
| x10 | p2 | PASS | catalog total/workspaceActive | catalog 11 个 published；kernel total 17（6 draft）；唯一 workspaceActive 与 active rev6 同 digest；无 total（F2） |
| x11 | p1 | PASS | 应用 stale（#98） | app published rev1 snapshot-5；capability executable，无 stale |
| x12 | p2 | PASS | 安全头/Retry-After | CSP/HSTS/XFO/nosniff；130 次状态请求→120×200+10×429，Retry-After 60 |
| x13 | p2 | PASS | 深链 303→panel | ONTO/DATA/APP/SHARED/AI 均 303 落 panel；unknown→/workbench |
| x14 | p2 | **BLOCKED** | 对象/度量 metadata | 对象侧 200/3/2/3 一致；度量无 fixture 404 |
| x15 | p2 | PASS | 平台记录读取 | 记录 200（rev1/values/source）；history 无 query 200；limit 被宿主拒（F3） |
| x16 | p1 | PASS | 生产只读匿名端点 | config 200；session 401；未尝试登录（限本机固定实例） |

## Findings

### F1（p3）伪造 account-match 返回 409 而非 422

- 详见 x08；三处端点（assets/objects/measures）一致返回 `409 ACCOUNT_CHANGED`。
- 安全结果正确（拒绝），但状态码与 #101 文档的 422 不一致。
- 证据：`evidence-cross8/discover8i2.json`；文档 `docs/development/2026-11-30-round5-full-function-remediation.md:12`。

### F2（p3）语义 catalog 无 total 字段

- `SemanticCatalog` 仅 `engine/dataRevision/authorizationRevision/models`；实测 11 个 published 条目，kernel `pagination.total=17`（含 6 draft）。
- 影响：调用方无法区分“已取完”与“被截断”，只能数数组。
- 证据：`evidence-cross8/probe9b.json`；`frontend/packages/workbench/src/contracts/semantic-data.ts:15-16`。

### F3（p3）平台记录 history 的 limit 被宿主代理拒绝

- 后端支持 `limit 1..20`，但 `integrations/dsh-workbench/src/data-api-host.mjs:153` 对 `platformRecord`/`platformRecordHistory` 直接 `return !raw`，任何 query 判非法。
- 实测：无 query 200；`?limit=1/5/20/abc` 全部 400 `{"message":"查询参数无效。"}`。
- 证据：`evidence-cross8/probe9b.json`。

## 本轮新增测试数据（唯一前缀，未清理）

- 模型 `r8x-objrelease-mx2piedz`：0.9/1.0/1.1/snapshot-1（snapshot-1 保留 release 2.0）
- 数据服务 `49011535-473c-407f-9c26-2ddcb1e4c239` + 消费者 `r8x-svc-mx2pl8ew-operator`（已 retire）
- 共享资源/策略 `r8x-p9-mx2q032r-g6qwn-resource` / `-policy`（已 disabled）
- 应用提案 `3d0cba67-8fbb-4b3b-a0a1-ad01b8300b74`（已 compensated）
- 复用的既有 fixture：app `acb6ec56…`、伙伴对象 `partner-d6d0199e…`（execute/compensate 后 revision 8，值仍 active）、服务 `39f890e0…`、ZZ 类型与 1203 行数据

## 边界

- 未连接远端生产集群；x16 仅对本机固定实例（3103）验证匿名只读行为。
- 未改变 workspace active 指针（保持 `local-ontology@snapshot-5`），因此 x03 的回滚验证在隔离模型内完成；x11 未人为制造 stale。
- 未执行生产写入、迁移、重启或代码修改。
