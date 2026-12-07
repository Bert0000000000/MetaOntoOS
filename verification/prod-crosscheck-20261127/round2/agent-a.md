# Round 2 · Agent A — MetaOntoOS 全功能契约验证（独立测试）

- 日期：2026-11-30
- 被测环境：本地 `http://127.0.0.1:3104`（API，Bearer 宿主令牌 + 会话 cookie）、本地网关 `http://127.0.0.1:3103/metaontoos-platform/*`、生产 `https://192.144.136.178`（**仅匿名只读**）
- 角色：独立契约测试（不与其它 tester 共享结论）
- 约束遵守：未改代码、未发布/激活/删除/导入、未写生产、未猜密码。所有写路径只做「拒绝侧」验证。

## 0. 结论（按真实契约分级）

| 分级 | 数量 | 含义 |
| --- | --- | --- |
| **fail** | 12 | 可复现的契约/一致性缺陷（全部 P3，无 P0/P1） |
| **blocked** | 10 | 被数据状态/只读约束/会话约束阻塞，**未验证**（不当作缺陷） |
| **down** | 1 | 本地环境不具备的能力（个人运行容器未起），已标注非缺陷 |
| **pass** | 1 组 | 只读契约主体 219/246 通过；对象 draft 读路径 15/28 通过 |

核心判断：**没有发现 P0/P1，没有 5xx，没有鉴权绕过，没有匿名数据泄露**。12 条 fail 全部是「错误语义 / 网关与后端契约漂移 / 消息一致性」，影响排障与前端体验，不影响数据正确性。真正的验收风险是 **blocked**：正式（published）对象读路径在本环境 0/28 可用、写路径与生产登录后全部功能未验证。

## 1. 覆盖统计

### 1.1 请求组合总量

| 批次 | 组合数 | PASS | FAIL（经判读） | 证据文件 |
| --- | ---: | ---: | ---: | --- |
| batch1 认证/资产/CRUD | 55 | 51 | 4 → 1 真发现（A-F-04） | `evidence-a/results-batch1.json` |
| batch2 本体/内核/对象查询/映射 | 44 | 39 | 5 → 3 真发现（A-F-05/08/10） | `evidence-a/results-batch2.json` |
| batch3 集成/调度/事件/应用/AI/知识/shared | 68 | 63 | 5 → 0（全为我的期望错误） | `evidence-a/results-batch3.json` |
| batch4 对象查询/内核补充 | 16 | 13 | 3 → 1 复证（A-F-10）+ 2 数据状态 | `evidence-a/results-batch4.json` |
| batch5 网关注入/应用链/内核冲突 | 30 | 27 | 3 → 1 真发现（A-F-11） | `evidence-a/results-batch5.json` |
| batch6 网关白名单/Content-Type/未知前缀 | 14 | 11 | 3 → 2 真发现（A-F-01/02） | `evidence-a/results-batch6.json` |
| gateway 3103 会话/信任/前缀 | 19 | 15 | 4 → 0（303 跳转与路径拼接属期望错误） | `evidence-a/results-gateway.json` |
| **矩阵小计** | **246** | **219** | **27** | — |
| 对象扫查（28 类型 × draft/published + 8 边界） | 64 | — | 见 §1.3 | `results-object-sweep.json` |
| 生产匿名探测 | 14 | 13 | 1（HSTS 缺失，A-F-12） | `evidence-a/prod-anon/` |
| **合计** | **324 次请求** | — | — | — |

> 验收线为 ≥80 个不同请求组合，实际 324 次／约 150 个不同端点组合。

### 1.2 按功能域（矩阵 246 组合）

| 域 | PASS | FAIL | 说明 |
| --- | ---: | ---: | --- |
| core（health/metrics/根路径） | 4 | 0 | `/health` 200 免鉴权；`/metrics` 401 |
| auth / 会话 | 11 | 3 | 见 §2（a08/a10/a52） |
| data-assets | 18 | 1 | 列表/详情/行/版本/影响/列式/查询/收藏 |
| data-runs / governance / compute / metrics / columnar | 12 | 0 | 列表与详情通过，空态返回 `{"items":[]}` |
| data-services | 12 | 0 | 9 条服务、50 条调用记录、invoke 校验链 |
| data-integration | 31 | 4 | connectors/sources/datasets/backfills/events/runs/schedules |
| metadata-changes / notifications | 10 | 0 | 提案空集 200、log 1 条、通知 read 拒绝路径 |
| ontology（drafts/recognition/archive/modeling） | 13 | 1 | legacy `/api/ontology/model` 410 正确 |
| ontology-kernel | 18 | 2 | models/active/version/projection/commands/check |
| semantic（status/catalog/objects/relations/paths） | 7 | 1 | paths 缺 from/to（A-F-05） |
| object-query | 14 | 3 | draft 通过、published 阻塞（A-B-01） |
| data-mapping | 6 | 1 | coverage 严格校验、runs 分页 |
| application | 10 | 2 | ingress 403、列表空体 422、应用详情 404 英文（A-F-09） |
| ai / knowledge | 16 | 0 | resources 空、employees 4、documents 4、检索 200 |
| gateway（3103） | 28 | 8 | 信任/前缀/ACCOUNT_CHANGED/415/路径漂移 |

### 1.3 对象正式读路径扫查（12+ 组对象全覆盖）

28 个对象类型（partner、work-item、resource、object-create-*、object-excel-demo-device/workshop、object-poc-material 及其 BOM/成品/设备/仓库/库位/工艺路线/工序/供应商/MPS 头/计划行/变更/生产订单/生产任务/任务明细/采购订单/采购订单行/到货单/到货单行/入库单/入库单行/库存/发货明细/MRP 运算结果）：

- `mode=draft`：**15 个 200**（有草稿数据），13 个 422 `BOUND_SOURCE_UNAVAILABLE`（该对象无绑定来源）
- `mode=published`：**0 个 200** —— 27 个 `BOUND_SOURCE_UNAVAILABLE`，`object-poc-material` 为 `BOUND_OBJECT_UNBOUND`
- 边界 8 项：`page=50000` → 200；`page=50001`/`page=0` → 422「对象查询请求格式无效。」；10 filters 与 aggregates 在属性不存在时 → 422 `QUERY_PROPERTY_INVALID`；`sort`（不在契约内）→ 422；控制字符 filter → 422

## 2. 27 个 FAIL 的最终处置（不把「无数据」当缺陷）

| # | 用例 | 实际 | 判定 |
| ---: | --- | --- | --- |
| 1 | a08-session-legacycookie | 200，会话有效（expiresAt 2026-11-30T16:48:47Z） | 期望修正（给定 cookie 未过期） |
| 2 | a10-auth-config | 401「请通过已授权宿主访问本地工作区。」 | 期望修正（宿主令牌边界，登录页经网关注入） |
| 3 | a26-assets-query-empty-body | 200 默认空查询 | 期望修正（body 可选） |
| 4 | a52-identity-header-forbidden | 200，头被忽略 | **真发现 A-F-04** |
| 5 | b11-kernel-operation-missing | 200 裸 `null` | **真发现 A-F-10**（既定前端协议，P3 文档问题） |
| 6 | b28-semantic-paths-ok | 422 泛化消息 | **真发现 A-F-05** |
| 7 | b29-object-query-published | 422 BOUND_SOURCE_UNAVAILABLE | 数据状态 → **A-B-01** |
| 8 | b38-modeling-check | 422「核对目标格式无效。」 | 期望修正（需 `target:{kind:'model'}`，补后 200） |
| 9 | b44-mapping-run-missing | 422 标识格式无效 | 期望修正（uuid 版本位，v4 后 404 正确） |
| 10 | c06-source-detail | 404 | 期望修正（后端无 `GET sources/:id`，前端也不用） |
| 11 | c22-events-export | 422 | 期望修正（参数白名单无 `format`；`limit=5` 导出 200） |
| 12 | c28-receipts | 404 | 期望修正（真实路由是嵌套 `sources/:id/operations/:oid/receipts`） |
| 13 | c44-apps-list | 422 | 期望修正（体必须恰为 `{limit}`） |
| 14 | c49-proposals-list | 422 | 期望修正（同上） |
| 15 | d03-kernel-operation-real | 200 null | 复证 A-F-10 |
| 16 | d06-object-query-published-released | 422 BOUND_OBJECT_UNBOUND | 数据状态 → A-B-01 |
| 17 | d07-object-query-published-latest | 422 BOUND_OBJECT_UNBOUND | 数据状态 → A-B-01 |
| 18 | e03-receipts-nested-realop | 422 操作标识格式无效 | 数据状态（该 source 无 operations） |
| 19 | e22-gateway-ontology | 400「请求路径无效。」 | 期望修正（kernel 前缀应为 `ontology-kernel-api`，复测 200） |
| 20 | e25-gateway-app-query-string | 400 INVALID_PATH + 提案/授权消息 | **真发现 A-F-11** |
| 21 | f09-local-415-content-type | 200（text/plain） | **真发现 A-F-01** |
| 22 | f12-gateway-website-api | 400 CALLER_IDENTITY_FORBIDDEN | **真发现 A-F-02** |
| 23 | f13-gateway-private-prefix | 400 CALLER_IDENTITY_FORBIDDEN | **真发现 A-F-02** |
| 24 | g05-gw-data-services-match | 404「数据接口不存在。」 | 期望修正（路径拼接错：应为 `/metaontoos-platform/data-api/services`） |
| 25 | g13-gw-native-rpc-get | 409 ACCOUNT_CHANGED | 期望修正（原生 RPC 必须 POST envelope） |
| 26 | g18-gw-workbench-html | 303 → /login | 期望修正（未登录跳转合法） |
| 27 | g19-gw-session-logout-check | 404「数据接口不存在。」 | 期望修正（同 g05 路径） |

→ 真发现 8 条（A-F-01/02/04/05/10/11 + 由 b29/d06/d07 汇入的 A-B-01 + a26 无）＋ A-F-03（f05/f07 网关白名单漂移）＋ A-F-06（e14/c41）＋ A-F-07（e29）＋ A-F-08（b35/b08）＋ A-F-09（c47）＋ A-F-12（生产 HSTS）＝ **12 条 fail**。

## 3. Top 10（按风险排序）

1. **A-B-01（P2 blocked）** 正式（published）对象查询本地 0/28 可用：27 个无正式发布版本、1 个有版本但无绑定来源。应用中心查询（`AppPage.tsx:124`，mode=published）因此必然 422。「发布对象版本 + 绑定来源」闭环从未在本环境走通，验收应标「未验证」。
2. **A-B-02（P2 blocked）** 生产登录后功能未验证：匿名仅 3 条公开路径（`/website/`、`/login`、`/metaontoos-platform/config`），其余 401；带真实 account-match 头仍 401，伪造 cookie 仍 401（无绕过）。
3. **A-B-03（P2 blocked）** 全部写路径与状态机未执行：approve/apply/replay、publish/retire、PUT/DELETE、records 写、imports、retry/cancel、notifications read/dismiss、AI publish、application execute/compensate —— 仅验证了拒绝侧 422/403。
4. **A-F-01（P3 fail）** 后端 `POST /api/ontology/objects/query` 不校验 Content-Type，`text/plain` 仍 200；网关侧却 415 → 纵深防御缺口（f09）。
5. **A-F-03（P3 fail）** 3103 网关白名单与后端路由漂移：`/ontology-api/drafts?status=draft` → 400（后端 200 忽略参数）、`/ontology-api/model` → 404（后端 410 LEGACY_MODEL_READ_RETIRED）（f05/f07）。
6. **A-F-02（P3 fail）** 未知业务前缀 → 400 `CALLER_IDENTITY_FORBIDDEN`「当前个人工作台请求无法完成，请重试。」而非 404，排障会误判为身份问题（f12/f13）。
7. **A-F-04（P3 fail）** 身份头拦截面不一致：`x-metaontoos-account-match` 被语义/对象查询/应用拒绝（422），被 `/api/data/*`、`/api/shared/*` 接受并忽略（app.ts:405 正则缺 `metaontoos-` 段）。
8. **A-F-05（P3 fail）** `GET /api/data/semantic/paths` 缺 from/to 时 422 泛化消息，不点明必填；controller 未校验、service 强制。
9. **A-F-06（P3 fail）** `GET /api/shared/history` 静默忽略 `limit`，恒 100 条（app.ts:268 + repository.ts:125 硬编码），与 data/ontology 的严格 422 风格相反。
10. **A-F-12（P3 fail）** 生产 HTTPS 响应无 HSTS（有 nosniff/no-referrer/X-Frame-Options/CSP，缺 Strict-Transport-Security）。

其余：A-F-07（409 `REVISION_CONFLICT` 消息却是「语义服务暂不可用。」）、A-F-08（未知对象/错误版本统一报 BOUND_SOURCE_UNAVAILABLE，掩盖真因）、A-F-09（应用 404 消息为英文 `APPLICATION_APP_NOT_FOUND`）、A-F-10（kernel 不存在操作 200 裸 null）、A-F-11（网关应用带 query → 400 INVALID_PATH + 提案/授权消息）。

## 4. 生产匿名只读结果（单独标注，不外推）

- 入口：`https://192.144.136.178`（nginx/1.28.3）。**不带 `-k` 也返回 401（非证书错误）**，TLS 校验在本机通过；未提供真实证书链细节。
- 匿名可访问：`/website/` 200（934B HTML）、`/login` 200（934B）、`/metaontoos-platform/config` 200 `{"authMode":"account","allowPreview":false,"supabaseUrl":null,"supabasePublishableKey":null,"personalRuntime":true}`。
- 其余全部 401 `{"code":"UNAUTHORIZED","message":"请登录后访问个人工作台。"}`：`/health`、`/api/auth/session`、`/api/shared/state`、`/api/data/assets`、`/metaontoos-platform/data-api/services`、未知路径 `/no-such-path`。
- 无绕过：携带真实 account-match 头 → 401；伪造 cookie → 401。
- 响应头：`Cache-Control: no-store`、`X-Content-Type-Options: nosniff`、`Referrer-Policy: no-referrer`；HTML 加 `X-Frame-Options: SAMEORIGIN`、`CSP frame-ancestors 'self'`；**缺 HSTS**（A-F-12）。
- 观测：`/login` 首请求 15.04s，之后 0.046s / 0.041s（冷启动单样本，不足以定级）。
- 边界说明：生产会话已过期，按指令**不做登录后验证、不做任何写操作**；生产功能一致性以本地 3104 结果为准，不能外推。生产容器探活走容器内 `http://127.0.0.1:9999/health`（`infra/tencent/compose.yml:46-47`），故边缘 `/health` 需会话是一致设计，外部探活不可用它——运维文档值得补一句。

## 5. 未覆盖 / 阻塞边界（明确「未验证」）

| 面 | 状态 | 原因 |
| --- | --- | --- |
| published 对象读（全类型） | blocked | 无正式对象版本或未绑定来源（A-B-01） |
| 生产登录后全功能 | blocked | 生产会话过期，匿名只读约束（A-B-02） |
| 全部写操作与状态机 | blocked | 只读约束（A-B-03） |
| AI 资源 CRUD / 模型调用 / 取消 | blocked | resources 空、无凭证（A-B-04） |
| 知识文档写入/索引 | blocked | 只读 + 无写样本（A-B-05） |
| 指标定义/版本/查询/一致性 | blocked | metrics 空（A-B-06） |
| 应用 confirm/execute/compensate 成功链 | blocked | 需真实 digest/revision + 可写流程（A-B-07） |
| 识别任务 prepare/analyze/start/adopt | blocked | 状态机写操作（A-B-08） |
| 调度执行/派发重试/取消 | blocked | schedules/dispatches 空，worker enabled:false（A-B-09） |
| 列式数据集上传/验证/查询 | blocked | 无样本（A-B-10） |
| 本地个人运行时 / 个人 AI | down | `/personal-ai-api` 410，个人工作台页面不可用（A-D-01，设计使然） |
| 超时/限流/并发（503 DATA_BUSY） | 未触发 | 只读压测未执行；错误过滤器映射已从源码确认（500→503） |
| CORS 预检 | 部分 | 已验证缺 Origin 的 POST → 403；未构造跨域 preflight 全矩阵 |
| 生产 TLS 证书链细节 | 未取 | `curl -v` 输出未能抓到 subject/issuer；严格校验可过，未断言 CA 类型 |

## 6. 复现方法

认证（本地）：`Authorization: Bearer <apiToken>`（`D:/Hermes/Runtime/MetaOntoOS/development/backend-config.json:apiToken`）+ `Cookie: metaontoos_session=<cookie>`；写类请求需 `Origin: http://127.0.0.1:3103` 与 `Content-Type: application/json`；3103 网关另需 `x-metaontoos-account-match: <accountId>`。会话过期时重签：`POST /api/auth/dev-session`（Bearer + Origin，body `{}`）。

```powershell
cd verification/prod-crosscheck-20261127/round2/evidence-a
node .\matrix.mjs --cases .\cases-batch6.json --out .\results-batch6.json   # 单批重跑
node .\object-sweep.mjs                                                      # 对象扫查
node .\matrix.mjs --cases .\cases-gateway.json --out .\results-gateway.json --base http://127.0.0.1:3103
```

每条用例的请求/响应证据：`evidence-a/<case>.body.json`、`evidence-a/<case>.headers.txt`；生产证据：`evidence-a/prod-anon/_*.body|headers`。

## 7. 交付物清单

- `round2/agent-a.json` — 24 条结构化记录（12 fail / 10 blocked / 1 down / 1 pass 汇总），字段齐全
- `round2/agent-a.md` — 本文件
- `round2/evidence-a/` — 324 次请求的原始响应、8 份 `results-*.json`、`matrix.mjs`、`object-sweep.mjs`、6 份 `cases-*.json`、`prod-anon/`
- 未改动任何代码/配置；未发布、未激活、未删除、未导入；未写生产。
