# round6 agent-api (read-only HTTP crosscheck)

- runId `r6-api-mx2e4ewn`, agent `verify6-api`, started `2026-11-29T22:08:00.118Z`, finished `2026-11-29T22:08:03.787Z`
- 环境：3103 `http://127.0.0.1:3103`（官网/工作台宿主）、3104 `http://127.0.0.1:3104`（业务 API）；业务请求全部走 3103 宿主代理 `/metaontoos-platform/{ontology-api|semantic-data-api|data-api}`（产品边界）。
- 版本：HEAD `f50a5af6` — feat(workbench): restore center deep links（任务声明运行于 f50a5af6；实测 HEAD 一致）。
- 会话：`GET /metaontoos-platform/auth/dev-login` → 303，HttpOnly 会话 Cookie（值不回显）。account-match `0c70afbb-ec57-4b6e-ae1a-ad77a12aec4e`。
- 只读：未改代码/配置，未重启，未写业务数据，未接触生产。

## 结论

**19 pass / 0 fail**（共 19 个用例）。本轮增量与关键回归全部通过，未发现回归。

## 覆盖对照（任务要求的 7 组 + 回归）

| 任务要求 | 对应用例 | 结果 |
| --- | --- | --- |
| 会话建立（dev-login + 业务 account-match） | session.dev-login, session.workbench | pass |
| 1) 5 个深链 → ONTO/DATA/AI/APP/SHARED + 原 query | deeplink.onto, deeplink.data, deeplink.ai, deeplink.app, deeplink.shared（附 deeplink.panel-dedupe） | pass |
| 2) /workbench?panel=DATA 返回 200 HTML（非聊天壳） | workbench.panel-data | pass |
| 3) auth/config 200 且无 bootstrapEmail | auth.config | pass |
| 4) dsh-runtime / dsh-version 仅 Cookie 均 200 | dsh.runtime, dsh.version | pass |
| 5) registration-context 带 account-match 200 | ontology.registration-context | pass |
| 6) mapping/coverage 返回 {items:[...]} | setup.assets, data.mapping-coverage | pass |
| 7) 2 个对象查询/目录端点无 5xx | objects.query, data.semantic-catalog | pass |
| 关键回归：匿名深链不泄露面板 | regression.anonymous-deeplink | pass |

| 关键回归：匿名工作台守卫不变 | regression.anonymous-workbench-401 | pass |

## 用例矩阵（每个 case 的 method / path / status / 断言）

| 用例 | method | path | status | 断言（pass/fail） | verdict |
| --- | --- | --- | --- | --- | --- |
| session.dev-login | GET | `/metaontoos-platform/auth/dev-login` | 303 | ✓ dev-login returns 303；✓ Set-Cookie issues metaontoos_session；✓ redirect stays in workbench | pass |
| session.workbench | GET | `/workbench` | 200 | ✓ status 200 | pass |
| deeplink.onto | GET | `/workbench/ontology/model?scope=all` | 303 | ✓ status 303；✓ Location points at /workbench；✓ panel=metaontoos-center-ONTO；✓ original query scope=all preserved | pass |
| deeplink.data | GET | `/workbench/data/catalog?scope=all` | 303 | ✓ status 303；✓ Location points at /workbench；✓ panel=metaontoos-center-DATA；✓ original query scope=all preserved | pass |
| deeplink.ai | GET | `/workbench/ai/knowledge?scope=all` | 303 | ✓ status 303；✓ Location points at /workbench；✓ panel=metaontoos-center-AI；✓ original query scope=all preserved | pass |
| deeplink.app | GET | `/workbench/application/proposals?scope=all` | 303 | ✓ status 303；✓ Location points at /workbench；✓ panel=metaontoos-center-APP；✓ original query scope=all preserved | pass |
| deeplink.shared | GET | `/workbench/shared/policies?scope=all` | 303 | ✓ status 303；✓ Location points at /workbench；✓ panel=metaontoos-center-SHARED；✓ original query scope=all preserved | pass |
| deeplink.panel-dedupe | GET | `/workbench/ontology/model?panel=bogus&scope=all` | 303 | ✓ status 303；✓ exactly one panel param；✓ panel is ONTO；✓ scope=all preserved | pass |
| workbench.panel-data | GET | `/workbench?panel=metaontoos-center-DATA` | 200 | ✓ status 200；✓ content-type text/html；✓ body is the DSH platform shell (__DSH_BOOT__)；✓ boot payload mounts @metaontoos/platform-frontend；✓ browser account boundary bound to operator account；✓ html body is non-trivial (>10 KiB) | pass |
| auth.config | GET | `/metaontoos-platform/auth/config` | 200 | ✓ status 200；✓ valid JSON object；✓ no bootstrapEmail key；✓ raw body does not contain bootstrapEmail | pass |
| dsh.runtime | GET | `/metaontoos-platform/dsh-runtime` | 200 | ✓ status 200；✓ valid JSON object；✓ contains status | pass |
| dsh.version | GET | `/metaontoos-platform/dsh-version` | 200 | ✓ status 200；✓ valid JSON object；✓ contains current | pass |
| ontology.registration-context | GET | `/metaontoos-platform/ontology-api/modeling/registration-context` | 200 | ✓ status 200；✓ valid JSON object；✓ numeric revision；✓ modelId present；✓ 64-hex digest | pass |
| setup.assets | GET | `/metaontoos-platform/data-api/assets` | 200 | ✓ status 200；✓ items is an array；✓ found a valid assetId | pass |
| data.mapping-coverage | GET | `/metaontoos-platform/semantic-data-api/mapping/coverage?assetIds=9cf9aed86f8ddfcf4c817ca1f2ff7bc193b3dca5cd4580ae8a4977cdb96ad5ad.t.5ryU56S66K6-5aSH5Y-w6LSm` | 200 | ✓ status 200；✓ body has items array；✓ coverage item carries the requested assetId | pass |
| objects.query | POST | `/metaontoos-platform/ontology-api/objects/query` | 200 | ✓ status is 200；✓ status is not 5xx；✓ rows array present；✓ complete=true and modelVersion=1.1 | pass |
| data.semantic-catalog | GET | `/metaontoos-platform/semantic-data-api/catalog` | 200 | ✓ status is 200；✓ status is not 5xx；✓ models array present；✓ engine reported | pass |
| regression.anonymous-deeplink | GET | `/workbench/data/catalog?scope=all` | 303 | ✓ anonymous deep link redirects (303)；✓ redirect goes to login；✓ anonymous redirect does not select a panel | pass |
| regression.anonymous-workbench-401 | GET | `/workbench` | 401 | ✓ anonymous /workbench without Accept: text/html is 401 (unchanged) | pass |

## 关键结果

| 用例 | 关键证据 |
| --- | --- |
| session.dev-login | 303 → http://127.0.0.1:3103/workbench |
| session.workbench | 200 text/html（会话 Cookie 生效） |
| deeplink.onto | /workbench?panel=metaontoos-center-ONTO&scope=all |
| deeplink.data | /workbench?panel=metaontoos-center-DATA&scope=all |
| deeplink.ai | /workbench?panel=metaontoos-center-AI&scope=all |
| deeplink.app | /workbench?panel=metaontoos-center-APP&scope=all |
| deeplink.shared | /workbench?panel=metaontoos-center-SHARED&scope=all |
| deeplink.panel-dedupe | /workbench?panel=metaontoos-center-ONTO&scope=all |
| workbench.panel-data | 200 text/html; charset=utf-8, 49316 bytes, __DSH_BOOT__ + @metaontoos/platform-frontend |
| auth.config | {"mode":"account","bootstrapRequired":false,"bootstrapAuthorized":false,"personalRuntime":true} |
| dsh.runtime | status=applied, appliedVersion=44, publishedVersion=44 |
| dsh.version | current=0.2.3-alpha.2 |
| ontology.registration-context | revision=28, modelId=local-ontology, digest=880826ab7d4d… |
| setup.assets | assetId=9cf9aed86f8ddfcf4c817ca1f2ff7bc193b3dca5cd4580ae8a4977cdb96ad5ad.t.5ryU56S66K6-5aSH5Y-w6LSm（共 25 个资产） |
| data.mapping-coverage | items=1, first={"assetId":"9cf9aed86f8ddfcf4c817ca1f2ff7bc193b3dca5cd4580ae8a4977cdb96ad5ad.t.5ryU56S66K6-5aSH5Y-w6LSm","typeId":"object-excel-demo-workshop-1015","status":"blocked","issueCount":2} |
| objects.query | rows=3, complete=true, modelVersion=1.1 |
| data.semantic-catalog | models=8, workspaceActive=1, engine=neo4j |
| regression.anonymous-deeplink | 303 → /login?reason=session-expired |
| regression.anonymous-workbench-401 | 401（无 Accept: text/html 时不进入 HTML 深链分支） |

## 1. 五个中心深链（Accept: text/html，原 query 保留）

| 深链 | status | Location | panel | query | verdict |
| --- | --- | --- | --- | --- | --- |
| `/workbench/ontology/model?scope=all` | 303 | `/workbench?panel=metaontoos-center-ONTO&scope=all` | OK | `?panel=metaontoos-center-ONTO&scope=all` | pass |
| `/workbench/data/catalog?scope=all` | 303 | `/workbench?panel=metaontoos-center-DATA&scope=all` | OK | `?panel=metaontoos-center-DATA&scope=all` | pass |
| `/workbench/ai/knowledge?scope=all` | 303 | `/workbench?panel=metaontoos-center-AI&scope=all` | OK | `?panel=metaontoos-center-AI&scope=all` | pass |
| `/workbench/application/proposals?scope=all` | 303 | `/workbench?panel=metaontoos-center-APP&scope=all` | OK | `?panel=metaontoos-center-APP&scope=all` | pass |
| `/workbench/shared/policies?scope=all` | 303 | `/workbench?panel=metaontoos-center-SHARED&scope=all` | OK | `?panel=metaontoos-center-SHARED&scope=all` | pass |

- 5 条深链全部 303，Location 均含对应 `panel=metaontoos-center-{ONTO|DATA|AI|APP|SHARED}`，且 `scope=all` 原样保留。
- 额外：`/workbench/ontology/model?panel=bogus&scope=all` → 单个 `panel=metaontoos-center-ONTO`，原 query 保留，未出现重复 panel。

## 2. `/workbench?panel=metaontoos-center-DATA` 返回 200 HTML（非纯聊天壳）

- status 200，content-type `text/html; charset=utf-8`，body 49316 bytes。
- 断言：含 `__DSH_BOOT__` 启动载荷、挂载 `@metaontoos/platform-frontend` 工作台客户端、浏览器账号边界绑定 `0c70afbb-ec57-4b6e-ae1a-ad77a12aec4e`；即平台工作台壳，而不是无面板的聊天壳。

## 3. `/metaontoos-platform/auth/config`

- status 200，body：`{"mode":"account","bootstrapRequired":false,"bootstrapAuthorized":false,"personalRuntime":true}`。
- 断言：200、JSON 对象、无 `bootstrapEmail` 键、原文不含该字符串 — **pass**。

## 4. `dsh-runtime` / `dsh-version`（仅 Cookie，不带 account-match）

- `/metaontoos-platform/dsh-runtime` → 200，`{"status":"applied","appliedVersion":44,"publishedVersion":44}` — pass。
- `/metaontoos-platform/dsh-version` → 200，`{"current":"0.2.3-alpha.2","packageName":"@deepseek-ai/dsh"}` — pass。

## 5. `/ontology-api/modeling/registration-context`（带 account-match）

- `/metaontoos-platform/ontology-api/modeling/registration-context` → 200，revision 28，modelId `local-ontology`，digest `880826ab7d4d15815535fd694a44b6eb3fcb8aa63e14197389a3720e00f57f9f` — pass。

## 6. `/semantic-data-api/mapping/coverage?assetIds=...`

- assetId：`9cf9aed86f8ddfcf4c817ca1f2ff7bc193b3dca5cd4580ae8a4977cdb96ad5ad.t.5ryU56S66K6-5aSH5Y-w6LSm`（live /metaontoos-platform/data-api/assets）。
- status 200，返回 `{items:[...]}`：{"assetId":"9cf9aed86f8ddfcf4c817ca1f2ff7bc193b3dca5cd4580ae8a4977cdb96ad5ad.t.5ryU56S66K6-5aSH5Y-w6LSm","typeId":"object-excel-demo-workshop-1015","status":"blocked","issueCount":2}（items 1）— pass。

## 7. 两个对象查询/目录端点（无 5xx）

- `POST /metaontoos-platform/ontology-api/objects/query` → 200，`{"objectId":"partner","modelVersion":"1.1","totalRows":3,"matchingCount":3,"complete":true}` — pass。
- `GET /metaontoos-platform/semantic-data-api/catalog` → 200，`{"engine":"neo4j","dataRevision":"69","authorizationRevision":"366","modelCount":8,"workspaceActiveCount":1}` — pass。

## 回归检查

- 匿名 `/workbench/data/catalog?scope=all`（Accept: text/html）→ 303 `/login?reason=session-expired`，不带 panel，不泄露中心面板 — pass。
- 匿名 `/workbench`（默认 Accept）→ 401，HTML 深链分支未触发时守卫行为不变 — pass。

## 失败详情

无。所有用例的断言均通过，未观察到 5xx、错误重定向或 query 丢失。

## 复现（等效 curl 配方）

```bash
JAR=$(mktemp)
curl -sS -c "$JAR" -b "$JAR" -L -o /dev/null \
  http://127.0.0.1:3103/metaontoos-platform/auth/dev-login

# 1) 深链 303 + panel + 原 query 保留
curl -sS -b "$JAR" -H "Accept: text/html" -D - -o /dev/null \
  "http://127.0.0.1:3103/workbench/data/catalog?scope=all"

# 2) 工作台壳
curl -sS -b "$JAR" -H "Accept: text/html" \
  "http://127.0.0.1:3103/workbench?panel=metaontoos-center-DATA" | head -c 200

# 6) 覆盖度（assetId 来自 /metaontoos-platform/data-api/assets）
curl -sS -b "$JAR" -H "x-metaontoos-account-match: 0c70afbb-ec57-4b6e-ae1a-ad77a12aec4e" \
  "http://127.0.0.1:3103/metaontoos-platform/semantic-data-api/mapping/coverage?assetIds=9cf9aed86f8ddfcf4c817ca1f2ff7bc193b3dca5cd4580ae8a4977cdb96ad5ad.t.5ryU56S66K6-5aSH5Y-w6LSm"
```

> 探针脚本位于系统临时目录（未入库），本目录只新增本文件的 json/md 两份证据。

## 边界与说明

- All business API calls were made through the 3103 host proxy (the product boundary): /metaontoos-platform/ontology-api, /metaontoos-platform/semantic-data-api, /metaontoos-platform/data-api.
- Real assetId used for coverage: 9cf9aed86f8ddfcf4c817ca1f2ff7bc193b3dca5cd4580ae8a4977cdb96ad5ad.t.5ryU56S66K6-5aSH5Y-w6LSm (source: live /metaontoos-platform/data-api/assets).
- No production host, production database, migration, restart, or write action was touched; the local fixed instances were only read.

> 备注：核查对象是本地 f50a5af6 的固定实例；本文件只记录只读 HTTP 结果，不代表生产验收。
