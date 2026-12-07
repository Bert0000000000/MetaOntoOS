# tester-c 独立验证报告（跨中心 + 负向/边界）

生成时间：2026-11-29T17:16:17.320Z

目标：本地 http://127.0.0.1:3103（固定实例）；生产 https://192.144.136.178（未验证）

## 1 结果总览

- 断言：**42** 条（探针 `verification/prod-crosscheck-20261127/round2/evidence-c/probes/p2-crosschain.mjs`，证据 `.../evidence/p2-crosschain.json`）
- 通过 40 / 失败 2 / 确证缺陷 **2**
- 失败项全部有最小复现；所有 401/403/409 均按预期安全拒绝处理，未误报。

| 严重度 | 数量 |
| --- | --- |
| info | 22 |
| high | 8 |
| medium | 11 |
| low | 1 |

## 2 确证缺陷

### C-39 经 3103 的语义/内核响应携带 X-MetaOntoOS-Api-Version: 1（medium）

- 区域/链路：contract / 响应版本头（语义/内核）
- 期望：响应头存在且为 1（契约第 173/195 行）
- 实际：statusHeader=(absent) catalogHeader=(absent) dataHeader=(absent)
- 复现：curl -si -b "$COOKIE" -H "Origin: http://127.0.0.1:3103" "$BASE/metaontoos-platform/semantic-data-api/status" | findstr /I metaontoos
- 证据：`evidence/p2-crosschain.json#artifacts.versionHeader`

### C-42 不存在对象详情应 404，实际返回 200 空响应（medium）

- 区域/链路：semantic / 不存在的对象详情
- 期望：404 MODEL/OBJECT NOT FOUND（同控制器模型详情已在 kernel/controller.ts:78 抛 404；对象/关系详情未做同样处理）
- 实际：status=200 bytes=4 body=null
- 复现：curl -b "$COOKIE" -H "Origin: http://127.0.0.1:3103" "$BASE/metaontoos-platform/semantic-data-api/objects/object-does-not-exist-0001"
- 证据：`evidence/p2-crosschain.json#artifacts.ghostObject`

### 缺陷说明

**C-39**：经 3103 的 `/semantic-data-api/status`、`/catalog` 以及 `data-api` 响应均无 `X-MetaOntoOS-Api-Version`；直连 3104 即使 401 也带该头（值 1）。根因在 `integrations/dsh-workbench/src/semantic-api-host.mjs:261` 只回写 Content-Type/Cache-Control/X-Content-Type-Options/nosniff，未透传上游头；契约 `docs/api/2026-10-30-semantic-service-contract.md:173` 与 `:195` 要求该头。

**C-42**：`GET /semantic-data-api/objects/object-does-not-exist-0001` 返回 **200 + 4 字节 `null`**；同控制器模型详情在 `backend/src/ontology-kernel/controller.ts:78` 显式 404「模型版本不存在。」，对象/关系详情（`controller.ts:69-70`）未判空，导致「不存在」与「空对象」不可区分。

## 3 覆盖统计（已执行）

| 域/链路 | 断言 | 通过 | 失败 |
| --- | --- | --- | --- |
| data-assets | 4 | 4 | 0 |
| data-integration | 3 | 3 | 0 |
| run-center | 3 | 3 | 0 |
| ontology | 2 | 2 | 0 |
| semantic | 9 | 8 | 1 |
| data-mapping | 4 | 4 | 0 |
| ai-knowledge | 3 | 3 | 0 |
| shared-config | 2 | 2 | 0 |
| application | 3 | 3 | 0 |
| auth | 2 | 2 | 0 |
| edge-security | 4 | 4 | 0 |
| contract | 2 | 1 | 1 |
| ontology-kernel | 1 | 1 | 0 |

跨中心闭环已验证：数据资产→行读取、接入运行/事件/通知、运行中心聚合（mapping+integration 两来源）、本体注册上下文→内核版本→语义目录一致、语义 active 模型对象/关系/路径、映射上下文→覆盖率→映射运行、知识库检索→文档→**回读数据资产来源（200）**、共享配置 state/history/evaluate(fail-closed)、应用提案/应用清单读取。

## 4 负向/边界覆盖

- 鉴权：缺 Cookie 401、坏 Cookie 401、缺/错 account-match 409、坏 Origin 403、非 GET 缺 Origin 403、伪身份头（x-user/x-workspace 等）400 CALLER_IDENTITY_FORBIDDEN。
- 参数：data 域 page=0/pageSize=0/500/未知键 → 400；语义域 pageSize=51、page=1000001 → 400；search 100→200、101→400；paths from==to→400；mapping coverage 裸 datasetId→400；应用 limit=51→422、query string→400 INVALID_PATH；知识库空/超长 query→422、limit 越界→422。
- 隔离：草稿模型与不存在模型→404 MODEL_NOT_FOUND；已退役 `/ontology-api/model`→404；未知路径 data 404、语义 400；错误方法 405；编码穿越 `..%2F` 与 `%2e%2e%2f`→400。
- 一致性：知识检索命中 3 条全部能在文档目录找到，asset 来源文档 sourceId 可回读资产详情（PROD-04 在本机不复现）。

## 5 生产匿名面与无法验证项

生产 `https://192.144.136.178` 会话已过期；按约束只做匿名只读探测。实测从本机对 `/`、`/login`、`/workbench`、`/metaontoos-platform/auth/config`、`/metaontoos-platform/auth/session`、`/health`、`/api/health` 的 HTTPS 请求**均未返回状态码**（连接不可达/超时），因此生产匿名面**未能验证**，也未做任何生产写。

- 生产匿名只读面（/、/login、/workbench、/metaontoos-platform/auth/{config,session}、release/health、静态资源）：从本机对各 URL 的 HTTPS 探测均未返回状态码（连接不可达/超时），叠加生产会话已过期，无法区分「策略拒绝」与「网络不可达」；未做任何生产写。
- 主动会话过期（服务端 expire/revoke）：只验证了缺失或伪造 cookie 的 401，未验证「合法但已过期」会话的失效语义（需等待 TTL 或改库，按约束不做）。
- 503 KERNEL_NOT_READY 与 57014 取消：本地内核 state=ready、共享库不注入故障，未构造内核未就绪/查询取消场景（避免影响共享实例）。
- 并发 8/16 路与重复提交幂等：p4 未执行（本轮时间预算收紧），仅串行验证了重复读与参数边界。
- 受控写入链路（草稿→发布→激活→应用提案确认/执行/补偿→共享策略改写）：按任务约束禁止发布/激活/删除/改策略，未执行写路径，只读取既有数据。
- 超大分页已在本地覆盖（pageSize>50/500、page=1000001 → 400），但未验证「合法大偏移」的性能表现。

## 6 方法与环境

- 探针：`verification/prod-crosscheck-20261127/round2/evidence-c/probes/p2-crosschain.mjs`（42 断言，可重复执行），依赖 `c-common.mjs`。
- 所有业务面请求均经 3103 宿主（同源 Origin + 会话 Cookie + account-match）；后端 3104 不能绕过（无宿主令牌 401）。
- 探针自身修复记录：`req()` 早期把 query 当 fetch options，且 `authHeaders({cookie:""})` 会回落到默认 Cookie；已改为 `auth` 选项并在重跑中验证 401/409 生效，故无「未登录 200」误报。
- 未改动产品代码；仅新增 `round2/agent-c.json`、`round2/agent-c.md` 与 `round2/evidence-c/`。
