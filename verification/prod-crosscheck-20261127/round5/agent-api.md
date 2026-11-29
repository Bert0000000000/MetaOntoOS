# round5 · agent-api（真实 HTTP + 会话复测 #98/#99/#100/#101/#102）

- 探针：`verification/prod-crosscheck-20261127/round5/agent-api-probe.mjs`（Node 22+，真实 fetch，手动跟随/不跟随重定向，Cookie 会话由 `GET /metaontoos-platform/auth/dev-login` 建立）
- 证据：`verification/prod-crosscheck-20261127/round5/agent-api.json`（runId `r5-mx2cgvrv`，startedAt `2026-11-29T21:21:42Z` = 2026-11-30 05:21:42 +08）
- 结果：**73 例，pass 73 / fail 0 / info 0**（无扩展性用例；只读为主，未 commit / 未重启 / 未写业务数据）
- 环境：3103 `http://127.0.0.1:3103`（官网/工作台宿主），3104 `http://127.0.0.1:3104`（业务 API），workspaceId `local-ontology`

## 结论一览

| Issue | 结论 | 关键实测 |
| --- | --- | --- |
| #100 安全头（3103 全站 / 3104 / 深链） | **pass** | 14/14 目标带 `X-Frame-Options: SAMEORIGIN`；3103 `Content-Security-Policy: frame-ancestors 'self'`；3104 `default-src 'none'; frame-ancestors 'self'`；`Strict-Transport-Security: max-age=31536000`；匿名 `/workbench` 与深链 401（仍带头），会话下 `/workbench` 200、深链 303 `Location: /workbench`（带头） |
| #101 登录限流 / 伪造账号头 / 429 Retry-After | **pass**（子项 2 个 blocked-live，见下） | 宿主路径与直连（带宿主 bearer）第 9 次错误密码均 **429**、`Retry-After: 60`、`RATE_LIMITED`；伪造 `x-metaontoos-account-match` → **422 `CALLER_IDENTITY_FORBIDDEN`**，合法同账号 **200**，无头 **200**；语义内核伪造头 422「语义请求不得声明身份。」 |
| #98 已发布 app 不再 APPLICATION_APP_STALE | **pass** | 应用 `acb6ec56-66f2-461b-a041-498f579674f5`（验收应用-合作伙伴状态，published，revision 1，local-ontology@snapshot-5，partner@1.1）capability **200 `status: executable` / `code: HUMAN_CONFIRMATION_REQUIRED` / `provider: platform-property-update@1`**，带与不带 appId 均无 STALE |
| #99 partner 1.0 / 1.1 对象查询 | **pass** | partner@1.0 → **422 `STATE_IDENTITY_DUPLICATE`**（冻结来源行重复业务身份，fail-closed，精确文案）；partner@1.1 → **200**（3 行，modelVersion 1.1，revision 28，complete true）；宿主与直连一致 |
| #102 catalog workspaceActive 与显式版本读取一致 | **pass** | catalog 8 个模型，**恰 1 个 workspaceActive = `local-ontology@snapshot-5`**，digest `111e64f0cd5368dfbc3dd079f9031809a15612ea4959cdbe729f928c4a5496ee` 与 kernel active digest 相同；catalog↔directory 三标志 `flagMismatches: []`；8 个显式版本 model 读与对象页全 200 |

## 环境与版本说明（running receipt 滞后）

`npm run dev:status`：HEAD `081b2647438364ca0b67a876e14c7eba8a0b7a51`，runningRevision `7da896c87ae7cb2ab34c1f1a796c018b9278351f`。收据 `instance.json` startedAt `2026-11-29T21:08:33Z` 早于 HEAD 提交时刻 05:10:07+08，因此收据 revision 是提交前快照。判定运行内容已等于 HEAD 的依据：

1. HEAD 触及的文件 mtime 全部 ≤ 05:07:24（如 `backend/src/app.ts` 04:59:17、`backend/src/application/repository.ts` 04:58:09、`integrations/dsh-workbench/src/security-headers.mjs` 04:54:20）；
2. 进程为普通 `tsx backend/src/main.ts` / `start-personal-runtime.mjs`，无 watch，不会热替换；
3. 线上响应已输出仅 HEAD 才有的头（3104 `X-Frame-Options` / CSP / HSTS，3103 全站同款），且 #98/#99 行为与 HEAD 修复一致。

未执行 `dev:restart`（按要求不重启）。本结论是「运行代码内容 == HEAD」，不是「收据记录 == HEAD」。

## #100 安全头与深链

14 个目标全部通过（每个目标断言 XFO、CSP、HSTS 存在且值合理：

- XFO ∈ `SAMEORIGIN|DENY`（实测 `SAMEORIGIN`）；
- CSP 含 `frame-ancestors 'self'`（3103 实测 `frame-ancestors 'self'`；3104 实测 `default-src 'none'; frame-ancestors 'self'`）；
- HSTS `max-age` 为正整数且 ≥ 31536000（实测 `max-age=31536000`）。

| 目标 | 匿名实测 | 带会话实测 |
| --- | --- | --- |
| 3103 `/` | 200，头齐全 | — |
| 3103 `/login` | 200，头齐全 | — |
| 3103 `/workbench` | 401 `UNAUTHORIZED`「登录状态已过期，请重新登录后继续。」，头齐全 | **200 HTML**，头齐全 |
| 3103 `/workbench/ontology/model` | 401，头齐全 | **303 `Location: /workbench`**，头齐全 |
| 3103 `/workbench/data/catalog` | 401，头齐全 | **303 `Location: /workbench`**，头齐全 |
| 3103 未知路由 | 401，头齐全 | — |
| 3103 `/metaontoos-platform/auth/config`（宿主） | 200，头齐全 | — |
| 3103 `/metaontoos-platform/ontology-kernel-api/models/active`（宿主） | 401，头齐全 | — |
| 3104 `GET /api/auth/config` | **401**（匿名无宿主 bearer，guard 拒绝；round4 曾 200），CSP `default-src 'none'` | — |
| 3104 未授权路由 | 401，头齐全 | — |
| 3104 `POST /api/auth/login` 失败（带宿主 bearer） | 401，头齐全 | — |

响应头样例（3104 `/api/auth/config`，匿名）：

```
x-frame-options: SAMEORIGIN
content-security-policy: default-src 'none'; frame-ancestors 'self'
strict-transport-security: max-age=31536000
x-content-type-options: nosniff
cache-control: no-store
```

样例（3103，任意响应）：`x-frame-options: SAMEORIGIN`、`content-security-policy: frame-ancestors 'self'`、`strict-transport-security: max-age=31536000`、`x-content-type-options: nosniff`、`cache-control: no-store`。

实现依据：`integrations/dsh-workbench/src/security-headers.mjs` 的三常量被 `applySecurityHeaders()` 注入 webserver/gateway 所有响应（含 404/401/303）；`personal-runtime-gateway.mjs` 在 handler 首行与 json/redirect 响应路径均调用它；3104 侧为 `backend/src/app.ts:418-430` 的 onSend。判定：深链在未登录时被 401 提前拦截、登录后 303 到 `/workbench`（SPA 统一入口）仍带头——符合「所有 3103 响应统一边界」的目标，页面不提供可被嵌入的匿名响应。

## #101 登录限流 / 429 Retry-After / 伪造账号头

### 1. 登录限流（pass）

- 3103 宿主路径 `POST /metaontoos-platform/auth/login`（不存在的唯一邮箱，9 次错误密码）：第 1–8 次 401「请登录后访问工作区。」，**第 9 次 429**，`retry-after: 60`，body `{"message":"请求过于频繁，请稍后重试。","code":"RATE_LIMITED"}`。
- 3104 直连 `POST /api/auth/login`（带宿主 `Authorization: Bearer <apiToken>`，与 `account-auth-host.mjs:52` 的真实转发一致，另一唯一邮箱）：同样第 9 次 **429**，`retry-after: 60`，`RATE_LIMITED`。
- 限流窗口 60s（`backend/src/app.ts:249` 清理过期条目），`count > 8` 即第 9 次触发，`retryAfter=max(1,ceil((until-now)/1000))`；成功登录会清计数（`succeeded()`）。`app.ts:143` 统一把 `DomainError.retryAfter` 写入 `Retry-After`。
- 复测 round4 F2：当时只打 8 次错误密码 → 401 是阈值之下，不是缺陷；第 9 次稳定 429。
- 说明：限流以「kind+邮箱哈希」为键，测试邮箱每次运行唯一且不存在，不锁定真实账号；每轮 9 次尝试的条目在 60s 后自动过期（`app.ts:249`）。

### 2. 429 是否带 Retry-After（部分 blocked-live）

- 登录限流 429：**已实测带** `Retry-After: 60`（上）——证明 `DomainError.retryAfter → app.ts:143` 的通用通道在真实响应中生效。
- 解析并发 429：实现 `backend/src/recognition/parser.ts:8-12`——`workers >= 2` 时 `DomainError('解析任务繁忙，请稍后重试。',429,'PARSER_BUSY',2)`；触发需并发走创建任务/导入/附件补录等**写业务数据**路径 → **blocked-live**（未执行，避免写业务数据），代码依据 + 同一 `Retry-After` 出口即可判定。
- 服务配额 429：实现 `backend/src/data/repository.ts:1143`——`DomainError(...,429,'QUOTA_EXCEEDED',3600)`，计数在 `repository.ts:1066-1075`（按消费方每小时成功调用）；触发需消耗真实配额 → **blocked-live**，未执行。
- 结论：#101 的报告缺陷（登录限流/429 头/伪造身份）均 pass；解析并发与服务配额两项为 blocked-live（非 fail），依据上述行号可复核。

### 3. 伪造账号头（pass）

直连 3104 `POST /api/ontology/objects/query`（宿主 bearer + 会话 cookie）：

| 请求 | 实测 |
| --- | --- |
| `x-metaontoos-account-match: forged-account` | **422** `{"message":"请求声明的账号与当前会话不一致。","code":"CALLER_IDENTITY_FORBIDDEN"}` |
| `x-metaontoos-account-match: <真实 id 0c70afbb-…>` | **200**（partner draft，revision 28，3 行） |
| 不带该头 | **200**（同结果） |
| 语义内核 `GET /api/data/semantic/catalog` 带伪造头 | **422**「语义请求不得声明身份。」`CALLER_IDENTITY_FORBIDDEN` |

实现：`backend/src/app.ts:76-88`（`assertAccountMatch`，不匹配即 422；无头放行）+ `app.ts:321-329`（objects/query 对 caller-identity 头先 422）+ 语义控制器 `backend/src/ontology-kernel/controller.ts:25`。复测 round4 F10（直连带伪造头曾 200）→ 现 422。

边界：3104 除 `GET /health` 外全路由要求宿主 `Authorization: Bearer`（`app.ts:435`），无 bearer 的登录请求会在 guard 处 401「请通过已授权宿主访问本地工作区。」，根本到不了限流器（探针 `boundary.no-bearer.*` 9 例即此证据）。这不是缺陷，是宿主边界；宿主转发会自动带该头（见 `account-auth-host.mjs:52`）。

## #98 已发布应用 capability 不再 APPLICATION_APP_STALE

`POST /application-api/apps/list`（`{limit:20}` + `x-metaontoos-application-ingress: human`）→ 1 个应用：

```
id acb6ec56-66f2-461b-a041-498f579674f5
name 验收应用-合作伙伴状态
status published, revision 1
modelId local-ontology, modelVersion snapshot-5
objectId partner, objectVersion 1.1
actionId maintain-partner, flowId partner-maintenance
updatedAt 2026-11-27T00:34:12.297Z
```

`POST /application-api/capability`（带 `appId`，以及不带 `appId`）均 **200**：

```
{"selection":"object","status":"executable","code":"HUMAN_CONFIRMATION_REQUIRED",
 "humanConfirmationRequired":true,"provider":"platform-property-update@1"}
```

无 `APPLICATION_APP_STALE`、无 409。实现依据（HEAD 修复）：

- `backend/src/application/provider.ts` 定义 `DEFINITION_PIN_VERSION=2` 与 `wholeModelDefinition()`；
- `backend/src/application/repository.ts:224-249` `definitionPinCurrent()`：pin=当前定义 → true；v1 整模型摘要兼容（pin===wholeModelDefinition(snapshot)）；v2 严格比对象级定义；读模型失败/不一致 → false；
- 发布时写 `publishedDefinitionVersion=DEFINITION_PIN_VERSION`（`repository.ts:291`）；
- capability 在陈旧时返回 HTTP 200 且 body `{status:'unavailable', code:'APPLICATION_APP_STALE'}`（`repository.ts:160-180`），本轮实测连该 code 都未出现。

注：应用 pin 的是 local-ontology@snapshot-5，而 workspace 当前 active 也是 snapshot-5（#102），因此能力可用与 workspaceActive 一致，符合预期。

## #99 partner@1.0 / partner@1.1 对象查询

`POST /ontology-api/objects/query`（宿主，Cookie + `x-metaontoos-account-match`）与 3104 直连（bearer + cookie + account-match）结果一致：

| 请求 | 状态 | 响应 |
| --- | --- | --- |
| `{request:{objectId:'partner',mode:'published',version:'1.0'}}` | **422** | `{"message":"正式对象版本 partner@1.0 的冻结来源行存在重复业务身份（身份规则 identity-partner，键 partner-name），无法安全叠加平台状态。该版本不可用；请读取该对象的其他已发布版本，或修正来源数据后重新发布；已发布版本不可原地修改。","code":"STATE_IDENTITY_DUPLICATE"}` |
| `{request:{objectId:'partner',mode:'published',version:'1.1'}}` | **200** | `{"objectId":"partner","mode":"published","modelVersion":"1.1","revision":28,"complete":true,"page":1,"pageSize":50,...rows 3}` |

判定：pass。冻结版本 1.0 的来源行存在重复业务身份时按 fail-closed 拒绝（不合并、不返回部分结果），且错误文案精确可操作；1.1 正常返回 3 行。实现 `backend/src/data/object-state.ts:24-31` 新增 `duplicateIdentity()` 精确消息并 `fail(...,'STATE_IDENTITY_DUPLICATE')`。这与 round4 记录的「1.1 可读」一致，且补上了 1.0 的显式失败语义。

## #102 catalog workspaceActive 与显式版本读取

- `GET /api/data/semantic/catalog` 200：`engine: neo4j`、dataRevision 69、authorizationRevision 366、8 个模型；`workspaceActive` **恰 1 条**：`local-ontology@snapshot-5`（active/activeInModel/workspaceActive 均 true）。
- `GET /api/ontology/kernel/models/active` 200：`{revision:6, status:'published', digest:'111e64f0…96ee', definition:'object'}`——digest 与上述 snapshot-5 条目一致（该接口返回记录本身，不含 modelId/version，属契约设计）。
- `GET /api/ontology/kernel/models?page=1&pageSize=50`：13 条目录项；与 catalog 的 8 个模型做三标志比对，**`flagMismatches: []`**（active/activeInModel/workspaceActive 完全一致）。
- 8 个模型的显式版本读取全部 200（model read + 对象页）：

| modelId@version | workspaceActive | model read | 对象页 rows |
| --- | --- | --- | --- |
| acceptance-r6-f1-20261126000349@1 | false | 200 | 200 / 0 |
| local-ontology@22 | false | 200 | 200 / 0 |
| local-ontology@23.1 | false | 200 | **200 / 135** |
| local-ontology@snapshot-4 | false | 200 | 200 / 0 |
| local-ontology@snapshot-5 | **true** | 200 | **200 / 21** |
| local-ontology@snapshot-6 | false | 200 | 200 / 0 |
| local-ontology@snapshot-7 | false | 200 | 200 / 0 |
| 本地初始化验收_20261026@1 | false | 200 | 200 / 2 |

- 另：`acceptance-r6-f1-…@1` 与 `本地初始化验收_20261026@1` 为 `active=true, activeInModel=true` 但 `workspaceActive=false`（它们不是 workspace 绑定模型），与 `platform-service.ts:82-94` 的 `workspaceActive = activeInModel && modelId===workspaceId` 定义一致，不构成矛盾。
- 结论：pass。catalog 的 workspaceActive 与 kernel active digest、directory 三标志、显式版本读取四者一致。

## round4 三个 fail 的复核

| round4 用例 | round4 | round5 | 说明 |
| --- | --- | --- | --- |
| `auth.config.anon` | 200 | **401** + 全套安全头 | HEAD 的 routing/guard 变化后匿名不可读 |
| `auth.ratelimit` | 401 | **429 + Retry-After 60**（第 9 次） | round4 只打 8 次，阈值 `count>8` |
| `neg.callers-header` | 200 | **422 CALLER_IDENTITY_FORBIDDEN** | HEAD 将 `assertAccountMatch` 接入 objects/query |

## 复现命令

```powershell
# 全量探针（真实 HTTP + 会话，输出 JSON 并打印摘要；约 20s）
node verification/prod-crosscheck-20261127/round5/agent-api-probe.mjs
```

关键手工复现（3103 建会话后拿 3104 直连；`<token>` 取 `D:/Hermes/Runtime/MetaOntoOS/development/backend-config.json` 的 apiToken）：

```powershell
# 1) 会话 Cookie（303，Set-Cookie: metaontoos_session=...）
curl.exe -i -c cookie.txt "http://127.0.0.1:3103/metaontoos-platform/auth/dev-login"

# 2) 安全头（3104 匿名）
curl.exe -i "http://127.0.0.1:3104/api/auth/config"

# 3) 登录限流：唯一邮箱连打 9 次，第 9 次应为 429 + Retry-After: 60
1..9 | ForEach-Object {
  curl.exe -s -i -X POST "http://127.0.0.1:3104/api/auth/login" `
    -H "Authorization: Bearer <token>" -H "Content-Type: application/json" -H "Origin: http://127.0.0.1:3103" `
    -d '{"email":"r5-manual-<ts>@example.com","password":"wrong"}' | Select-String "HTTP/|retry-after"
}

# 4) 伪造账号头（应 422 CALLER_IDENTITY_FORBIDDEN）
curl.exe -i -X POST "http://127.0.0.1:3104/api/ontology/objects/query" `
  -H "Authorization: Bearer <token>" -b cookie.txt `
  -H "Content-Type: application/json" -H "Origin: http://127.0.0.1:3103" `
  -H "x-metaontoos-account-match: forged" `
  -d '{"request":{"objectId":"partner","mode":"draft"}}'

# 5) 应用 capability（无 STALE）
curl.exe -i -X POST "http://127.0.0.1:3104/api/application/capability" `
  -H "Authorization: Bearer <token>" -b cookie.txt -H "Content-Type: application/json" `
  -H "Origin: http://127.0.0.1:3103" -H "x-metaontoos-application-ingress: human" `
  -d '{"objectId":"partner","version":"1.1","actionId":"maintain-partner","appId":"acb6ec56-66f2-461b-a041-498f579674f5"}'
```

## 证据文件

- `verification/prod-crosscheck-20261127/round5/agent-api.json` — 73 例逐例记录（请求方法/URL/脱敏头/body 摘要，响应 status/安全头/body 摘要，expect、verdict、assertion），含 `environment`（HEAD/收据解释/身份）与 `checks`（限流三段、catalogModels、directory、flagMismatches、activeModel、explicitVersionReads）。
- `verification/prod-crosscheck-20261127/round5/agent-api-probe.mjs` — 可重放探针。
- `verification/prod-crosscheck-20261127/round4/agent-api.md` — 上一轮基线（本文件「round4 复核」对照）。

## 边界与未验证

- 解析并发 429（`PARSER_BUSY` retryAfter 2）与服务配额 429（`QUOTA_EXCEEDED` retryAfter 3600）未做 live 触发：分别需要写业务数据（创建任务/导入/补录）与消耗真实配额，违反本次只读约束；已给代码行号，并且登录 429 已证明同一 `Retry-After` 通道在真实响应生效。标记 **blocked-live**，不是 fail。
- running receipt 仍显示 7da896c8，与 HEAD 081b2647 不同；原因见上文，未重启实例，结论基于文件 mtime + 无 watch 进程 + 线上头/行为三重证据。
- 未覆盖生产环境（本次为本地固定实例 3103/3104），未验证真实消费方/真实数据。
