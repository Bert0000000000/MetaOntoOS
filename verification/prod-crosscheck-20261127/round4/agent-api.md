# Round4 全功能 API/契约验收（agent-api）

生成：2026-11-29T20:20:24.268Z

环境：http://127.0.0.1:3103 → http://127.0.0.1:3104

**汇总**：122 例，pass 105，fail 3，blocked 14；P0 0 / P1 0 / P2 1 / P3 2。

## 仍失败项

- `auth.config.anon` GET /api/auth/config → 200（期望 401）：{"mode":"account","bootstrapRequired":false,"bootstrapAuthorized":false,"personalRuntime":true}
- `auth.ratelimit` POST /api/auth/login → 401（期望 429）
- `neg.callers-header` POST /api/ontology/objects/query → 200（期望 403/422）：{"objectId":"partner","mode":"draft","modelVersion":null,"revision":28,"readAt":"2026-11-29T20:20:16.262Z","complete":true,"page":1,"pageSize":50,"totalRows":3,"matchingCount":3,"rows":[{"recordId":"partner-001","updatedAt":"2026-10-14T02:00:00.000Z","values":{"partner-name":"业务伙伴示例 A","partner-stat

## Findings

### F2 [P2] 错误密码连续尝试未触发 429/Retry-After

- 复现：连续 8 次 POST /api/auth/login 错误密码
- 根因：本地开发可能关闭登录限流或窗口更长
- 证据：cases auth.ratelimit
- 建议：确认开发环境限流配置，生产必须启用

### F9 [P3] 匿名可读 auth/config（#90 回归观察）

- 复现：GET /metaontoos-platform/auth/config（无 cookie）→ 200
- 根因：config 端点未要求会话，仅暴露 mode/bootstrap 标志，不含秘密
- 证据：cases auth.config.anon
- 建议：确认该端点是否需要匿名可读；若不需要则加会话校验

### F10 [P3] 直连本体查询未拒绝 caller-identity 头

- 复现：POST /api/ontology/objects/query 携带 x-metaontoos-account-match: forged（宿主令牌直连）→ 200
- 根因：该历史本体路由未纳入 caller-identity 禁止名单；宿主路径会先做账号匹配
- 证据：cases neg.callers-header
- 建议：若该路由保留，补 caller-identity 拒绝；否则在文档标注仅宿主可达

## 用例明细

| id | 方法 | 路径 | 状态 | 结果 |
| --- | --- | --- | --- | --- |
| auth.devlogin.303 | GET | /metaontoos-platform/auth/dev-login | 303 | pass |
| auth.session.ok | GET | /api/auth/session | 200 | pass |
| auth.session.anon | GET | /api/auth/session | 401 | pass |
| auth.session.badcookie | GET | http://127.0.0.1:3103/metaontoos-platform/auth/session | 401 | pass |
| auth.session.accounts | GET | /api/auth/accounts | 200 | pass |
| auth.config.ui | GET | /api/auth/config | 200 | pass |
| auth.config.api | GET | /api/auth/config | 200 | pass |
| auth.config.anon | GET | /api/auth/config | 200 | fail |
| auth.health.anon | GET | /health | 200 | pass |
| auth.metrics.anon | GET | /metrics | 401 | pass |
| auth.logout | POST | /api/auth/logout | 200 | pass |
| auth.logout.invalidates | GET | /api/auth/session | 401 | pass |
| auth.login.badcred | POST | /api/auth/login | 401 | pass |
| auth.login.badjson | POST | /api/auth/login | 422 | pass |
| auth.login.badshape | POST | /api/auth/login | 401 | pass |
| auth.ratelimit | POST | /api/auth/login | 401 | fail |
| auth.account.missing | GET | http://127.0.0.1:3103/metaontoos-platform/data-api/assets | 409 | pass |
| auth.account.forged | GET | /api/data/assets | 409 | pass |
| auth.unknown | GET | http://127.0.0.1:3103/metaontoos-platform/ontology-api/r4a-does-not-exist | 404 | pass |
| auth.method | PATCH | /api/data/assets | 405 | pass |
| auth.cors.evil | GET | http://127.0.0.1:3103/metaontoos-platform/auth/session | 403 | pass |
| auth.host.tokenmissing | GET | /api/data/assets | 401 | pass |
| auth.host.badtoken | GET | /api/data/assets | 401 | pass |
| shared.state | GET | /api/shared/state | 200 | pass |
| shared.history | GET | /api/shared/history?limit=20 | 200 | pass |
| shared.history.badlimit | GET | /api/shared/history?limit=abc | 422 | pass |
| shared.params.unknown | GET | /api/shared/parameters/r4a/nope | 404 | pass |
| shared.brand.save | POST | /api/shared/commands | 200 | pass |
| shared.brand.publish | POST | /api/shared/commands | 200 | pass |
| shared.brand.readback | GET | /api/shared/state | 200 | pass |
| shared.brand.history | GET | /api/shared/history?limit=50 | 200 | pass |
| shared.dsh.align | POST | /api/shared/commands | 200 | pass |
| shared.dsh.publish | POST | /api/shared/commands | 200 | pass |
| shared.dsh.rollback | POST | /api/shared/commands | 200 | pass |
| shared.dsh.readback | GET | /api/shared/state | 200 | pass |
| shared.conflict | POST | /api/shared/commands | 409 | pass |
| shared.unknown-action | POST | /api/shared/commands | 422 | pass |
| shared.override.save | POST | /api/shared/commands | 422 | blocked |
| shared.override.delete | POST | /api/shared/commands | 0 | blocked |
| shared.concurrent-save | POST | /api/shared/commands | 409 | pass |
| onto.archive.model | GET | /api/ontology/archive/model | 200 | pass |
| onto.model.retired | GET | /api/ontology/model | 410 | pass |
| onto.registration | GET | /api/ontology/modeling/registration-context | 200 | pass |
| onto.drafts | GET | /api/ontology/drafts | 200 | pass |
| onto.objects.partner.draft | POST | /api/ontology/objects/query | 200 | pass |
| onto.objects.partner.published | POST | /api/ontology/objects/query | 200 | pass |
| onto.objects.inventory.draft | POST | /api/ontology/objects/query | 200 | pass |
| onto.objects.inventory.published | POST | /api/ontology/objects/query | 404 | pass |
| onto.objects.page101 | POST | /api/ontology/objects/query | 422 | pass |
| onto.objects.deep | POST | /api/ontology/objects/query | 200 | pass |
| onto.objects.page0 | POST | /api/ontology/objects/query | 422 | pass |
| onto.objects.badmode | POST | /api/ontology/objects/query | 422 | pass |
| onto.objects.avg | POST | /api/ontology/objects/query | 200 | pass |
| onto.objects.filter | POST | /api/ontology/objects/query | 200 | pass |
| host.ontology.draft-create | POST | /api/ontology/drafts | 405 | pass |
| onto.draft.create | POST | /api/ontology/drafts | 410 | blocked |
| onto.draft.save1 | PUT | /api/ontology/drafts/:id | 410 | blocked |
| onto.draft.save2 | PUT | /api/ontology/drafts/:id | 410 | blocked |
| onto.draft.save3 | PUT | /api/ontology/drafts/:id | 410 | blocked |
| onto.draft.save4 | PUT | /api/ontology/drafts/:id | 410 | blocked |
| onto.draft.stale | PUT | /api/ontology/drafts/:id | 410 | blocked |
| onto.draft.remove | POST | /api/ontology/drafts/:id | 410 | blocked |
| onto.draft.readback | GET | /api/ontology/drafts | 200 | blocked |
| onto.object.publish | POST | /api/ontology/kernel/commands | 0 | blocked |
| onto.publish.check.unknown | POST | /api/ontology/modeling/check | 200 | pass |
| onto.model.publish.badrev | POST | /api/ontology/model/publish | 410 | pass |
| onto.model.publish.extra | POST | /api/ontology/model/publish | 410 | pass |
| onto.kernel.models | GET | /api/ontology/kernel/models | 200 | pass |
| onto.kernel.active | GET | /api/ontology/kernel/models/active | 200 | pass |
| onto.kernel.projection | GET | /api/ontology/kernel/projection | 200 | pass |
| sem.status | GET | /api/data/semantic/status | 200 | pass |
| sem.objects.partner | GET | /api/data/semantic/objects?pageSize=100&typeId=partner | 400 | blocked |
| sem.catalog | GET | /api/data/semantic/catalog | 200 | pass |
| data.assets | GET | /api/data/assets | 200 | pass |
| data.assets.page101 | GET | /api/data/assets?pageSize=101 | 400 | pass |
| data.assets.deep | GET | /api/data/assets?page=2&pageSize=50 | 200 | pass |
| data.asset.rows | GET | /api/data/assets/9cf9aed86f8ddfcf4c817ca1f2ff7bc193b3dca5cd4580ae8a4977cdb96ad5ad.t.5ryU56S66K6-5aSH5Y-w6LSm/rows?pageSize=5 | 200 | pass |
| data.operations | GET | /api/data/operations | 200 | pass |
| data.governance | GET | /api/data/governance | 200 | pass |
| data.services | GET | /api/data/services | 200 | pass |
| data.service.read | GET | /api/data/services/68993a31-0efd-4629-a140-6452003570da | 200 | pass |
| data.compute.definitions | GET | /api/data/compute/definitions | 200 | pass |
| data.metrics | GET | /api/data/metrics | 200 | pass |
| data.columnar | GET | /api/data/columnar | 200 | pass |
| data.integration.connectors | GET | /api/data/integration/connectors | 200 | pass |
| data.integration.sources | GET | /api/data/integration/sources | 200 | pass |
| data.integration.datasets | GET | /api/data/integration/datasets | 200 | pass |
| data.integration.runs | GET | /api/data/integration/runs?pageSize=5 | 200 | pass |
| data.integration.events | GET | /api/data/integration/events?limit=5 | 200 | pass |
| data.integration.schedules | GET | /api/data/integration/schedules | 200 | pass |
| data.import | POST | /api/data/integration/imports | 200 | pass |
| data.import.idempotent | POST | /api/data/integration/imports | 200 | pass |
| data.import.badfile | POST | /api/data/integration/imports | 422 | pass |
| data.import.asset.read | GET | /api/data/assets/a7d01dea52df74ddbaf2704fde02dd45dd15380abfbf38b731b64e85beee306a.t.Q1NW/rows?pageSize=10 | 200 | pass |
| app.apps.list | POST | /api/application/apps/list | 200 | pass |
| app.proposals.list | POST | /api/application/proposals/list | 200 | pass |
| app.capability | POST | /api/application/capability | 200 | pass |
| app.capability.invalid | POST | /api/application/capability | 422 | pass |
| app.proposal.create | POST | /api/application/proposals | 200 | pass |
| app.proposal.idempotent | POST | /api/application/proposals | 200 | pass |
| app.proposal.read | GET | /api/application/proposals/a446551f-3225-48c1-877c-2f786e1c29c3 | 200 | pass |
| app.proposal.confirm | POST | /api/application/proposals/:id/confirm | 200 | pass |
| app.proposal.confirm.idempotent | POST | /api/application/proposals/:id/confirm | 200 | pass |
| app.proposal.execute | POST | /api/application/proposals/:id/execute | 0 | blocked |
| ai.resources | GET | /api/ai/resources | 200 | pass |
| ai.employees | GET | /api/ai/employees | 200 | pass |
| ai.runs | GET | /api/ai/runs | 200 | pass |
| ai.model-credentials | GET | /api/ai/model-credentials | 200 | pass |
| know.documents | GET | /api/knowledge/documents | 200 | pass |
| know.search | POST | /api/knowledge/search | 200 | pass |
| know.similar | POST | /api/knowledge/similar | 200 | pass |
| neg.traversal | GET | /api/data/assets/..%2f..%2fetc%2fpasswd/rows | 400 | pass |
| neg.invalid-json | POST | /api/ontology/objects/query | 422 | pass |
| neg.oversize | POST | /api/ontology/objects/query | 413 | pass |
| neg.unknown-field | POST | /api/ontology/objects/query | 422 | pass |
| neg.callers-header | POST | /api/ontology/objects/query | 200 | fail |
| neg.app.ingress | POST | /api/application/proposals/list | 403 | pass |
| perf.sequential | GET | mixed x10 | 200 | pass |
| perf.concurrent-read | GET | 16 parallel reads | 200 | pass |
| perf.concurrent-auth | GET | /metaontoos-platform/auth/dev-login x16 | 200 | pass |
| perf.deep-page | POST | /api/ontology/objects/query | 200 | pass |
| cross.partner.rows | GET | /api/data/semantic/objects | 400 | blocked |