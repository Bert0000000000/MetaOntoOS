# Round5 跨中心复测报告（#98 / #99 / #100 / #101 / #102）

- 生成时间：2026-11-29T21:24:06.554Z
- 执行者：verify5-cross（独立验收 agent，只读为主）
- 入口：工作台 <http://127.0.0.1:3103>，业务 API <http://127.0.0.1:3104>，账号 0c70afbb-ec57-4b6e-ae1a-ad77a12aec4e
- 代码版本：HEAD/currentRevision `081b2647`；实例 runningRevision `7da896c8`（见下方归因）
- 运行模型：local-ontology workspaceActive=snapshot-5（revision 6，digest `111e64f0…`）

## 结论速览

| Issue | 主题 | 结果 | 能否关闭 |
| --- | --- | --- | --- |
| #98 | 应用中心链路：已发布应用 capability → 提案 → 确认 → 执行（不再 APPLICATION_APP_STALE） | **pass** | 可关闭 |
| #99 | 对象发布面 partner@1.0 vs 1.1：重复身份 422 消息明确性；1.1 仍 3 行 | **pass** | 可关闭 |
| #100 | 数据导入 / 服务配额 429 的 Retry-After | **fail** | 不可关闭（后端已修，工作台边缘仍丢头） |
| #101 | 对象查询伪造 account-match 422；安全响应头 | **pass** | 可关闭 |
| #102 | 语义 catalog：workspaceActive snapshot-5 与显式 snapshot-6 的读取口径 | **pass** | 可关闭（附 1 条非阻断观察） |

合计：5 项，pass 4，fail 1，blocked 0。

## 环境与归因

被测修复文件（application/provider.ts、ontology-kernel/model-reader.ts、data/object-state.ts、dsh-workbench/security-headers.mjs、account-auth-host.mjs）写于 2026-11-29T20:54–21:00Z；两端实例在 21:05:56–21:08:36Z 完成重启；提交 081b2647 于 21:10:07Z 落地。因此运行内容等于 081b2647，而 instance.json 的 runningRevision 仍显示上一 HEAD（7da896c8）。

实例：workbench pid 184028 (started 2026-11-29T21:08:36Z), api pid 207572 (restarted 2026-11-29T21:05:56Z → 21:08:35Z)。

## 逐项结果

### #98 应用中心链路：已发布应用 capability → 提案 → 确认 → 执行（不再 APPLICATION_APP_STALE）

**结果：pass；关闭建议：可关闭**

| 步骤 | 观测 | 证据 |
| --- | --- | --- |
| apps/list {limit:50} | 200 | `evidence-cross5/probe-98-app.json` |
| apps/{acb6ec56-66f2-461b-a041-498f579674f5} | 200；publishedDefinitionVersion 缺省（legacy v1 pin） | `evidence-cross5/probe-98-app.json` |
| capability {objectId partner, version 1.1, actionId maintain-partner, flowId partner-maintenance, appId} | 200 {status:"executable", code:"HUMAN_CONFIRMATION_REQUIRED", provider:"platform-property-update@1"} | `evidence-cross5/probe-98-app.json` |
| proposals（idempotencyKey r5c-app-…） | 200；proposal 091bc4da-200a-461b-b9ac-6728d8dcd2f1 pending rev 0 digest 411ab040…；3 targets；eligibility canConfirm=true | `evidence-cross5/probe-98-app.json` |
| confirm（r5c-confirm-…） | confirmed；canExecute=true | `evidence-cross5/probe-98-app.json` |
| execute（r5c-exec-…） | 200；proposal status=succeeded rev 2；executionId a83fb5a2-2f56-4548-8b3a-ab14d5f83e7b；3 行 partner-status=active | `evidence-cross5/probe-98-app.json` |
| execute 后 published partner@1.1 | 200 totalRows 3（写入反映且不破坏行）（evidence 文件内含 normalization 说明：提案终态词表是 succeeded（不是 executed），仅重算断言，原始步骤未改。） | `evidence-cross5/probe-98-app.json` |

旧版 v1 定义 pin（应用记录无 publishedDefinitionVersion）经不可变模型版本快照对账后重新可执行，APPLICATION_APP_STALE 未再出现。单次幂等链路：一次创建、一次确认、一次执行；无重放、无补偿。

断言：`capabilityNoStale`=true，`capabilityExecutable`=true，`createAccepted`=true，`createNotStale`=true，`confirmed`=true，`executed`=true，`publishedIntact`=true。

备注：执行后 partner-* 平台状态从 rev 5 升到 rev 6（值本身幂等为 active）。

### #99 对象发布面 partner@1.0 vs 1.1：重复身份 422 消息明确性；1.1 仍 3 行

**结果：pass；关闭建议：可关闭**

| 步骤 | 观测 | 证据 |
| --- | --- | --- |
| POST /ontology-api/objects/query partner mode=published version=1.0 | 422 {code:"STATE_IDENTITY_DUPLICATE"} | `evidence-cross5/probe-99-published.json` |
| source message | 「正式对象版本 partner@1.0 的冻结来源行存在重复业务身份（身份规则 identity-partner，键 partner-name），无法安全叠加平台状态。该版本不可用；请读取该对象的其他已发布版本，或修正来源数据后重新发布；已发布版本不可原地修改。」 | `evidence-cross5/probe-99-published.json` |
| 同请求 version=1.1 | 200 totalRows 3 matchingCount 3 modelVersion 1.1 complete true | `evidence-cross5/probe-99-published.json` |
| 同请求缺省 version | 200 modelVersion 1.1 totalRows 3 | `evidence-cross5/probe-99-published.json` |

422 不再是通用文案：点名对象@版本、身份规则与键、版本不可用、改读其它已发布版本、发布版本不可原地修改；响应不携带 rows。1.1 三行仍为 业务伙伴示例 A/B/平台内业务伙伴示例（数量 8/11/9，来源 source-a/source-b/platform），三行业务身份互不相同。

断言：`status422`=true，`codeIdentityDuplicate`=true，`namesObjectAndVersion`=true，`namesIdentitySemantics`=true，`namesRuleAndKeys`=true，`saysVersionUnusable`=true，`saysImmutable`=true，`notGenericOldMessage`=true，`noRowsLeaked`=true，`v11Rows3`=true，`v11Matching3`=true，`v11Complete`=true，`defaultResolves11`=true。

备注：三行 state.revision=6：因 #98 执行了一次平台状态提案；行数与身份均未改变。

### #100 数据导入 / 服务配额 429 的 Retry-After

**结果：fail；关闭建议：不可关闭（后端已修，工作台边缘仍丢头）**

| 步骤 | 观测 | 证据 |
| --- | --- | --- |
| 8 并发 POST /data-api/integration/imports（同 requestId，UUID） | [200,200,429,429,429,429,429,429]；429 body {code:"PARSER_BUSY"}；全部 retry-after=null | `evidence-cross5/probe-100-quota-import.json` |
| 等待 2.2s 后重试一次导入 | 200（Retry-After 语义可用，但客户端从响应头拿不到值） | `evidence-cross5/probe-100-quota-import.json` |
| 新建语义服务（副本 68fdbe31）+ 发布 + consumer quotaPerHour=1 + approve | 200 / published / pending→active | `evidence-cross5/probe-100-quota-import.json` |
| invoke 第 1 次 / 第 2 次 | 200 rowCount 3 / 429 {code:"QUOTA_EXCEEDED",message:"消费方每小时调用配额已用尽。"}；retry-after=null | `evidence-cross5/probe-100-quota-import.json` |
| 语义限流 429：3103 边缘 vs 3104 后端（130 次突发） | 3103 → 429 {code:"RATE_LIMITED"} retry-after=null；3104 → 429 同 code，retry-after="60"（后端确有 Retry-After） | `evidence-cross5/probe-100-layer.json` |
| 第一轮尝试（未用 UUID requestId） | 422 {code:"INVALID_DATA_INTEGRATION_REQUEST", message:"请求或来源标识格式无效。"} —— 记为探针侧约束，不计产品缺陷 | `evidence-cross5/probe-100-first-attempt.json` |



断言：`edgeImportBusyLacksRetryAfter`=true，`backendRetryAfterProvenViaSemantic`=true，`quota429AtEdgeNoRetryAfter`=true。

备注：配额测试生成两个已 retire 的服务记录（cb5cc9a1、8c66d124）与 3 个导入资产；均为测试数据，无生产影响。

根因：后端错误处理器已输出 Retry-After（backend/src/app.ts:143，DomainError.retryAfter；parser.ts:11 PARSER_BUSY=2，data/repository.ts:1143 QUOTA_EXCEEDED=3600，app.ts:412 限流=剩余秒数）。但工作台代理重建响应头：integrations/dsh-workbench/src/data-api-host.mjs:402（以及 :357 finish）与 semantic-api-host.mjs:278（以及 :171/:191/:265）只写 Content-Type/Cache-Control/X-Content-Type-Options，未透传 Retry-After。081b2647 只给 account-auth-host.mjs 补了透传，数据面未补。

影响：生产产品面（3103）上的 429 仍无 Retry-After；调用方无法按服务端建议退避。round4 的 X-429 在产品面等价复现，修复仅到后端层。

### #101 对象查询伪造 account-match 422；安全响应头

**结果：pass；关闭建议：可关闭**

| 步骤 | 观测 | 证据 |
| --- | --- | --- |
| 3103 /ontology-api/objects/query，伪造 x-metaontoos-account-match=0000… | 409 {code:"ACCOUNT_CHANGED"}（网关按会话绑定拒绝，伪造不生效） | `evidence-cross5/probe-101-102.json` |
| 3103 /data-api/assets?…，同一伪造头 | 409 {code:"ACCOUNT_CHANGED"} | `evidence-cross5/probe-101-102.json` |
| 3104 直连 /api/ontology/objects/query，Bearer 宿主令牌 + cookie + 伪造头 | 422 {code:"CALLER_IDENTITY_FORBIDDEN", message:"请求声明的账号与当前会话不一致。"} | `evidence-cross5/probe-101-102.json` |
| 3104 同请求：正确头 / 不带头 | 200 totalRows 3 / 200 totalRows 3 | `evidence-cross5/probe-101-102.json` |
| 安全头：3103 /、/login、/data-api/assets；3104 /api/health | 全部含 x-frame-options=SAMEORIGIN、content-security-policy（frame-ancestors 'self'）、strict-transport-security=max-age=31536000、x-content-type-options=nosniff（业务页 CSP 仅为 frame-ancestors 'self'（配合 XFO 满足防内嵌要求）；3104 为 default-src 'none'; frame-ancestors 'self'。） | `evidence-cross5/probe-101-102.json` |

两层防护均生效：工作台层把声明账号与会话绑定比对，不一致即 409 并提示重新加载；后端直连时 422 拒绝并保持只读取本人身份；正常请求（带正确头/不带头）不受影响。

断言：`forgedHeaderRejectedAtEdge`=true，`directForgedRejected422`=true，`directCorrectAccepted`=true，`businessPrefixRejectsForged`=true，`headersComplete`=true。

备注：工作台 GET/POST 需显式声明账号（真实工作台前端天然满足）；第三方脚本直连 3103 不带该头会得到 409 ACCOUNT_CHANGED——这是绑定行为，不是伪造漏洞。

### #102 语义 catalog：workspaceActive snapshot-5 与显式 snapshot-6 的读取口径

**结果：pass；关闭建议：可关闭（附 1 条非阻断观察）**

| 步骤 | 观测 | 证据 |
| --- | --- | --- |
| GET /semantic-data-api/catalog（local-ontology 版本表） | 22(33 types,false) / 23.1(34,false) / snapshot-4(34,false) / snapshot-5(34,workspaceActive=true,digest 111e64f0…) / snapshot-6(35,false,digest 1fda1061…) / snapshot-7(35,false,4ab82cdb…) | `evidence-cross5/probe-101-102.json` |
| GET /ontology-kernel-api/models | workspaceActive 唯一快照 snapshot-5，且 active=true；snapshot-6 published 但 active=false/workspaceActive=false | `evidence-cross5/probe-101-102.json` |
| GET /ontology-kernel-api/models/active | 200 definition.version=snapshot-5，digest 111e64f0…，revision 6 | `evidence-cross5/probe-101-102.json` |
| GET /ontology-kernel-api/models/local-ontology/versions/snapshot-6 | 200 published revision 7 digest 1fda…，definition.objectTypes 35 个 | `evidence-cross5/probe-101-102.json` |
| GET /semantic-data-api/objects?version=snapshot-6&typeId=partner | 200 model.version=snapshot-6，digest 1fda…，pagination.total 0 | `evidence-cross5/probe-101-102.json` |
| GET /semantic-data-api/objects?version=snapshot-5&typeId=partner | 200 model.version=snapshot-5，digest 111e…，pagination.total 0 | `evidence-cross5/probe-101-102.json` |
| 只存在于 snapshot-6 的类型在 snapshot-5 下读取 | 200（空页）——见观察 O-102，非 404 | `evidence-cross5/probe-101-102.json` |
| 草稿版本 23.2 语义读取 / 缺省 version | 404 {code:"MODEL_NOT_FOUND"} / 400 {message:"本体数据查询参数无效。"}（version 必填） | `evidence-cross5/probe-101-102.json` |
| 显式 version=1.1（语义面与内核面） | 均 404 {code:"MODEL_NOT_FOUND"}：1.1 是对象版本，不是模型版本；1.1 的读取口径由发布对象面承担（见 #99：200、3 行） | `evidence-cross5/probe-102-versions.json` |

读取口径结论：catalog 是逐版本权威清单（34 vs 35 个对象类型，digest 与 revision 独立）；workspaceActive 只标在 snapshot-5 且同时 active=true，是可加性工作区口径而非替代；显式 snapshot-6 读取返回该版本自身的 digest/类型集，不混入 snapshot-5；草稿版本在语义读面不可见（404），但内核模型面可见（200 draft，符合内核管理面语义）；version 必填；1.1 是对象版本而非模型版本（显式传 1.1 两次均 404 MODEL_NOT_FOUND），对象版本 1.1 的发布面读取见 #99。

断言：`kernelWorkspaceActiveUnique`=true，`activeRouteResolvesSnapshot5`=true，`catalogWorkspaceActiveSnapshot5`=true，`catalogOnlyOneWorkspaceActive`=true，`snapshot5DigestStable`=true，`snapshot6DigestStable`=true，`snapshot6ExplicitReadable`=true，`snapshot6KernelMatchesCatalog`=true，`draftNotOnSemanticSurface`=true，`versionRequired`=true，`typeCountsDiffer`=true，`semanticAdditivity`=true，`explicitVersionTypeIsolation`=false。

观察：O-102：请求只存在于较新快照的 typeId 时，语义读返回 200 空页而非 404（版本不校验类型归属）。catalog 才是类型范围权威，该行为等价于「暂无数据」，不影响 #102 的读取口径结论；建议后续版本按契约补 404（非阻断）。

## 残留问题与建议

### R5-F100-EDGE（P1，open）工作台数据面代理未透传后端 Retry-After：导入/配额 429 在产品面上仍无 Retry-After

- 期望：429 PARSER_BUSY / QUOTA_EXCEEDED / RATE_LIMITED 响应携带后端给出的 Retry-After（2 / 3600 / 剩余秒）。
- 实测：3103 面：导入 8 并发 → 200,200,429×6（retry-after:null）；配额 → 429 QUOTA_EXCEEDED（retry-after:null）；语义限流 → 429 RATE_LIMITED（retry-after:null）。3104 面同限流 → retry-after:"60"。
- 影响：调用方无法退避；round4 X-429 在产品面仍未关闭；修复只覆盖后端与 account API，未覆盖 data-api/semantic 两个 host。

- 根因：integrations/dsh-workbench/src/data-api-host.mjs:402/:357、semantic-api-host.mjs:278/:171/:191/:265 以固定头重写响应，未复制 Retry-After。

- 证据：`verification/prod-crosscheck-20261127/round5/evidence-cross5/probe-100-quota-import.json`（导入与配额 429 的请求/响应/头）；`verification/prod-crosscheck-20261127/round5/evidence-cross5/probe-100-layer.json`（3103 与 3104 同限流对比（null vs 60））

### R5-O102-SCOPE（P3，observation）语义读不校验 typeId 是否属于所请求版本（返回 200 空页而非 404）

- 期望：按语义服务契约，未在该版本定义的对象类型可返回 404/明确未找到。
- 实测：snapshot-6 独有的类型在 snapshot-5 下查询 → 200 items[] total 0。
- 影响：调用方可能把「类型写错/版本不匹配」误读为「暂无数据」；catalog 仍为权威。

- 证据：`verification/prod-crosscheck-20261127/round5/evidence-cross5/probe-101-102.json`（explicitVersionTypeIsolation 断言为 false 的原始响应）

### R5-N-ATTRIBUTION（P3，info）运行版本归因：runningRevision 落后于实际内容

- 期望：instance.json 的 runningRevision 与运行内容一致。
- 实测：runningRevision=7da896c8，但实例重启（21:05:56–21:08:36Z）晚于修复文件写入（20:54–21:00Z）、早于 commit 081b2647（21:10:07Z）；运行内容等于 081b2647。
- 影响：仅影响审计对账，不影响本次结论。

- 证据：`verification/prod-crosscheck-20261127/round5/evidence-cross5/probe-98-app.json`（capability 可执行即运行含修复的证据）

## 证据清单

- `verification/prod-crosscheck-20261127/round5/evidence-cross5/build-cross5.mjs`
- `verification/prod-crosscheck-20261127/round5/evidence-cross5/discover.json`
- `verification/prod-crosscheck-20261127/round5/evidence-cross5/discover.mjs`
- `verification/prod-crosscheck-20261127/round5/evidence-cross5/lib.mjs`
- `verification/prod-crosscheck-20261127/round5/evidence-cross5/probe-100-first-attempt.json`
- `verification/prod-crosscheck-20261127/round5/evidence-cross5/probe-100-layer.json`
- `verification/prod-crosscheck-20261127/round5/evidence-cross5/probe-100-layer.mjs`
- `verification/prod-crosscheck-20261127/round5/evidence-cross5/probe-100-quota-import.json`
- `verification/prod-crosscheck-20261127/round5/evidence-cross5/probe-100-quota-import.mjs`
- `verification/prod-crosscheck-20261127/round5/evidence-cross5/probe-101-102.json`
- `verification/prod-crosscheck-20261127/round5/evidence-cross5/probe-101-102.mjs`
- `verification/prod-crosscheck-20261127/round5/evidence-cross5/probe-102-versions.json`
- `verification/prod-crosscheck-20261127/round5/evidence-cross5/probe-98-app.json`
- `verification/prod-crosscheck-20261127/round5/evidence-cross5/probe-98-app.mjs`
- `verification/prod-crosscheck-20261127/round5/evidence-cross5/probe-99-published.json`
- `verification/prod-crosscheck-20261127/round5/evidence-cross5/probe-99-published.mjs`

## 复现命令

```bash
cd verification/prod-crosscheck-20261127/round5/evidence-cross5
node probe-98-app.mjs
node probe-99-published.mjs
node probe-100-quota-import.mjs
node probe-100-layer.mjs   # 需要本地私有配置里的宿主令牌，仅内存使用
node probe-101-102.mjs
```

> 探针均为真实 HTTP（dev-login Cookie）；3104 直连仅用于分层归因。#98 执行了一次幂等提案链路；#100 创建并退休了两个测试服务、产生 3 个导入资产；未改代码、未重启、未提交。
