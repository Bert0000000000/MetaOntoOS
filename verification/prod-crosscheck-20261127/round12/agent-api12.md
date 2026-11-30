# Round12 API 健康复测（本机固定实例 3103/3104）

- 时间：2026-12-01 01:16:00 (+08:00)（本地 UTC+08:00；探针开始 2026-12-01 01:15:52 (+08:00)）
- 运行版本：HEAD `842e310d`，dev:status 报告 runningRevision 相同；网站/工作台 http://127.0.0.1:3103、业务 API http://127.0.0.1:3104，**本轮未重启任何服务**
- 账号：本地 `local-operator`（account-match 命中 0c70afbb-ec57-4b6e-ae1a-ad77a12aec4e）
- 口径：只读。DELETE 目标为不存在的全零 UUID，evaluate 为非写授权评估，所有 /ontology-kernel-api/commands 请求都在宿主层被拒（413/400/415/403），未转发内核；除 dev-login 的会话 Cookie 外没有产生任何写入。
- 判定：真实 5xx 或契约违反记为失败；503/连接中断记为环境噪声（本轮 0 次）。

## 结论

| 总数 | 通过 | 失败 | 阻塞 | P0 | P1 | P2 | P3 | 瞬时 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 50 | 50 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |

- 全部 50 项通过，未出现 5xx、未出现 503 瞬时窗口、API 响应未回写 Set-Cookie（setCookieLeaks=0）。
- round11 遗留项 S11-05 已修复并复验：`/dsh-runtime`、`/dsh-version` 携带伪造 `x-metaontoos-account-match` 现返回 **409 ACCOUNT_CHANGED**（round11 为 200），与 a70d116d 的修复意图一致。
- dev-login：无 Cookie 新建会话 254ms（单次 254ms），既有 Cookie 热路径中位 104ms（104/108/100ms）。

## 任务对照

| 任务要求 | 覆盖检查 | 结果 |
| --- | --- | --- |
| dev-login 冷/热耗时 | S12-01、S12-02-1..3 | 通过 |
| /auth/config | S12-03 | 通过 |
| /auth/session | S12-04、S12-05 | 通过 |
| /dsh-runtime（含伪造 account-match） | S12-06、S12-08、S12-10 | 通过 |
| /dsh-version（含伪造 account-match） | S12-07、S12-09 | 通过 |
| 数据中心 assets pageSize=5 | D12-01 | 通过 |
| semantic/status | D12-02 | 通过 |
| columnar?sourceKind=compute-result | D12-03、D12-04、D12-05 | 通过 |
| shared history?limit=5（含参数边界） | D12-06、D12-07..12、D12-17 | 通过 |
| coverage {items}（含参数边界） | D12-13..16 | 通过 |
| #107 DELETE 无 Origin | K12-01、K12-02、K12-03 | 通过 |
| #108 sourceKind 白名单 | D12-03、D12-04、D12-05 | 通过 |
| #109 evaluate amount 契约 | K12-04..K12-10、D12-06、D12-17 | 通过 |
| registration-context | K12-11 | 通过 |
| 4 MiB 边界（只读） | K12-12..K12-18 | 通过 |

## 覆盖明细

### 会话与一键登录

| ID | 请求 | 期望 | 实测 | 错误码/信息 | 耗时 | 结果 | 断言要点 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| S12-01 | GET `/auth/dev-login` | 303 | 303 | — | 254ms | 通过 | HTTP ∈ [303]；Location 指向 /workbench；下发 metaontoos_session；会话 Cookie 带 HttpOnly/SameSite=Strict/Path=/（无 Secure，因为本机 http）；耗时记录（冷：无 Cookie 新建会话） |
| S12-02-1 | GET `/auth/dev-login` | 303 | 303 | — | 104ms | 通过 | HTTP ∈ [303]；复用既有会话返回 303；Location /workbench；热耗时 104ms |
| S12-02-2 | GET `/auth/dev-login` | 303 | 303 | — | 108ms | 通过 | HTTP ∈ [303]；复用既有会话返回 303；Location /workbench；热耗时 108ms |
| S12-02-3 | GET `/auth/dev-login` | 303 | 303 | — | 100ms | 通过 | HTTP ∈ [303]；复用既有会话返回 303；Location /workbench；热耗时 100ms |

### 宿主网关与身份边界

| ID | 请求 | 期望 | 实测 | 错误码/信息 | 耗时 | 结果 | 断言要点 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| S12-03 | GET `/auth/config` | 200 | 200 | — | 51ms | 通过 | HTTP ∈ [200]；mode=account；不含 bootstrapEmail 字段 |
| S12-04 | GET `/auth/session` | 200 | 200 | — | 115ms | 通过 | HTTP ∈ [200]；user.label 非空；expiresAt 可解析；capabilities.dshAdmin 为布尔 |
| S12-05 | GET `/auth/session` | 401 | 401 | UNAUTHORIZED | 2ms | 通过 | HTTP ∈ [401] |
| S12-06 | GET `/dsh-runtime` | 200 | 200 | — | 490ms | 通过 | HTTP ∈ [200]；status=applied；appliedVersion 计数 |
| S12-07 | GET `/dsh-version` | 200 | 200 | — | 103ms | 通过 | HTTP ∈ [200]；current 非空版本串；packageName 非空 |
| S12-08 | GET `/dsh-runtime` | 403/409 | 409 | ACCOUNT_CHANGED | 98ms | 通过 | HTTP ∈ [403/409]；不返回 200 数据 |
| S12-09 | GET `/dsh-version` | 403/409 | 409 | ACCOUNT_CHANGED | 99ms | 通过 | HTTP ∈ [403/409]；不返回 200 数据 |
| S12-10 | GET `/dsh-runtime` | 401 | 401 | UNAUTHORIZED | 1ms | 通过 | HTTP ∈ [401] |
| S12-11 | GET `/data-api/assets?page=1&pageSize=1` | 401 | 401 | UNAUTHORIZED | 0ms | 通过 | HTTP ∈ [401] |
| S12-12 | GET `/data-api/assets?page=1&pageSize=1` | 409 | 409 | ACCOUNT_CHANGED | 107ms | 通过 | HTTP ∈ [409] |
| S12-13 | GET `/data-api/assets?page=1&pageSize=1` | 403 | 403 | UNTRUSTED_ORIGIN | 1ms | 通过 | HTTP ∈ [403] |

### 数据中心只读面

| ID | 请求 | 期望 | 实测 | 错误码/信息 | 耗时 | 结果 | 断言要点 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| D12-01 | GET `/data-api/assets?page=1&pageSize=5` | 200 | 200 | — | 682ms | 通过 | HTTP ∈ [200]；items 为数组且 ≤5；pagination.pageSize=5；pagination.total>0 |
| D12-02 | GET `/semantic-data-api/status` | 200 | 200 | — | 258ms | 通过 | HTTP ∈ [200]；engine=neo4j；state=ready；X-MetaOntoOS-Api-Version=1 |
| D12-03 | GET `/data-api/columnar?sourceKind=compute-result` | 200 | 200 | — | 334ms | 通过 | HTTP ∈ [200]；items 非空；全部 sourceKind=compute-result |
| D12-04 | GET `/data-api/columnar?sourceKind=bad` | 400 | 400 | 查询参数无效。 | 99ms | 通过 | HTTP ∈ [400] |
| D12-05 | GET `/data-api/columnar?sourceKind=asset&sourceKind=dataset` | 400 | 400 | 查询参数无效。 | 92ms | 通过 | HTTP ∈ [400] |
| D12-06 | GET `/shared-api/history?limit=5` | 200 | 200 | — | 292ms | 通过 | HTTP ∈ [200]；数组且长度=5；条目含 revision/at/action |
| D12-07 | GET `/shared-api/history?limit=0` | 400 | 400 | 请求路径无效。 | 97ms | 通过 | HTTP ∈ [400] |
| D12-08 | GET `/shared-api/history?limit=abc` | 400 | 400 | 请求路径无效。 | 91ms | 通过 | HTTP ∈ [400] |
| D12-09 | GET `/shared-api/history?limit=501` | 400 | 400 | 请求路径无效。 | 92ms | 通过 | HTTP ∈ [400] |
| D12-10 | GET `/shared-api/history?limit=-1` | 400 | 400 | 请求路径无效。 | 99ms | 通过 | HTTP ∈ [400] |
| D12-11 | GET `/shared-api/history?limit=1&limit=2` | 400 | 400 | 请求路径无效。 | 101ms | 通过 | HTTP ∈ [400] |
| D12-12 | GET `/shared-api/history?foo=1` | 400 | 400 | 请求路径无效。 | 99ms | 通过 | HTTP ∈ [400] |
| D12-13 | GET `/semantic-data-api/mapping/coverage?assetIds=9cf9aed86f8ddfcf4c817ca1f2ff7bc193b3dca5cd4580ae8a4977cdb96ad5ad.t.5ryU56S66K6-5aSH5Y-w6LSm` | 200 | 200 | — | 284ms | 通过 | HTTP ∈ [200]；响应含 items 数组；X-MetaOntoOS-Api-Version=1；条目含 assetId/typeId/status/issueCount/updatedAt |
| D12-14 | GET `/semantic-data-api/mapping/coverage?assetIds=bad` | 400 | 400 | 本体数据查询参数无效。 | 100ms | 通过 | HTTP ∈ [400] |
| D12-15 | GET `/semantic-data-api/mapping/coverage` | 400 | 400 | 本体数据查询参数无效。 | 99ms | 通过 | HTTP ∈ [400] |
| D12-16 | GET `/semantic-data-api/mapping/coverage?assetIds=…×51` | 400 | 400 | 本体数据查询参数无效。 | 92ms | 通过 | HTTP ∈ [400] |
| D12-17 | GET `/shared-api/state` | 200 | 200 | — | 241ms | 通过 | HTTP ∈ [200]；state.revision 可读（body.state.revision）；history[0].revision === state.revision |

### 关键契约（#107 / #108 / #109 / 4 MiB）

| ID | 请求 | 期望 | 实测 | 错误码/信息 | 耗时 | 结果 | 断言要点 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| K12-01 | DELETE `/data-api/columnar/00000000-0000-4000-8000-000000000000` | 404 | 404 | COLUMNAR_NOT_FOUND | 212ms | 通过 | HTTP ∈ [404]；不是 403（Origin 放行）且不是 5xx |
| K12-02 | DELETE `/data-api/columnar/00000000-0000-4000-8000-000000000001` | 404 | 404 | COLUMNAR_NOT_FOUND | 213ms | 通过 | HTTP ∈ [404] |
| K12-03 | DELETE `/data-api/columnar/00000000-0000-4000-8000-000000000002` | 403 | 403 | UNTRUSTED_ORIGIN | 1ms | 通过 | HTTP ∈ [403] |
| K12-04 | POST `/shared-api/evaluate` | 200 | 200 | — | 248ms | 通过 | HTTP ∈ [200]；decision=deny；access=false；reason 中文非空 |
| K12-05 | POST `/shared-api/evaluate` | 200 | 200 | — | 242ms | 通过 | HTTP ∈ [200]；decision=allow；access=true；reason 中文非空 |
| K12-06 | POST `/shared-api/evaluate` | 200 | 200 | — | 217ms | 通过 | HTTP ∈ [200]；decision=confirm；access=true；reason 中文非空 |
| K12-07 | POST `/shared-api/evaluate` | 200 | 200 | — | 223ms | 通过 | HTTP ∈ [200]；decision=deny；access=false；reason 中文非空 |
| K12-08 | POST `/shared-api/evaluate` | 200 | 200 | — | 350ms | 通过 | HTTP ∈ [200]；decision=deny；access=false；reason 中文非空 |
| K12-09 | POST `/shared-api/evaluate` | 200 | 200 | — | 208ms | 通过 | HTTP ∈ [200]；decision=deny；access=false；reason 中文非空 |
| K12-10 | POST `/shared-api/evaluate` | 403 | 403 | 仅允许当前工作台的同源操作。 | 101ms | 通过 | HTTP ∈ [403] |
| K12-11 | GET `/ontology-api/modeling/registration-context` | 200 | 200 | — | 352ms | 通过 | HTTP ∈ [200]；modelId 非空；revision 为整数；digest 为 64 hex |
| K12-12 | POST `/ontology-kernel-api/commands` | 415 | 415 | 请使用 JSON 业务请求。 | 95ms | 通过 | HTTP ∈ [415] |
| K12-13 | POST `/ontology-kernel-api/commands` | 403 | 403 | 仅允许当前工作台的同源操作。 | 100ms | 通过 | HTTP ∈ [403] |
| K12-14 | POST `/ontology-kernel-api/commands` | 400 | 400 | 本体维护请求字段无效。 | 100ms | 通过 | HTTP ∈ [400] |
| K12-15 | POST `/ontology-kernel-api/commands` | 413 | 413 | 请求超过 4 MiB。 | 115ms | 通过 | HTTP ∈ [413]；错误信息为 4 MiB 上限；X-MetaOntoOS-Api-Version=1（拒绝响应也带契约版本） |
| K12-16 | POST `/ontology-kernel-api/commands` | 400 | 400 | 本体维护请求字段无效。 | 105ms | 通过 | HTTP ∈ [400]；不是 413 |
| K12-17 | POST `/ontology-kernel-api/commands` | 413 | 413 | 请求超过 256 KiB。 | 95ms | 通过 | HTTP ∈ [413]；错误信息为 256 KiB 上限 |
| K12-18 | POST `/ontology-kernel-api/commands` | 400 | 400 | 本体维护请求字段无效。 | 90ms | 通过 | HTTP ∈ [400]；不是 413 |

## 性能观测

| 项目 | 样本（ms） | 中位（ms） | 说明 |
| --- | --- | --- | --- |
| dev-login 冷路径 | 254 | 254 | 无 Cookie，走新建会话；不是进程冷启动 |
| dev-login 热路径 | 104 / 108 / 100 | 104 | 复用既有 Cookie，直达 /workbench |

最慢的 8 个请求：

| ID | 请求 | 状态 | 耗时 |
| --- | --- | --- | --- |
| D12-01 | /data-api/assets?page=1&pageSize=5 | 200 | 682ms |
| S12-06 | /dsh-runtime | 200 | 490ms |
| K12-11 | /ontology-api/modeling/registration-context | 200 | 352ms |
| K12-08 | /shared-api/evaluate | 200 | 350ms |
| D12-03 | /data-api/columnar?sourceKind=compute-result | 200 | 334ms |
| D12-06 | /shared-api/history?limit=5 | 200 | 292ms |
| D12-13 | /semantic-data-api/mapping/coverage?assetIds=9cf9aed86f8ddfcf4c817ca1f2ff7bc193b3dca5cd4580ae8a4977cdb96ad5ad.t.5ryU56S66K6-5aSH5Y-w6LSm | 200 | 284ms |
| D12-02 | /semantic-data-api/status | 200 | 258ms |

## 关键实测摘要

- `/auth/session` 返回 200：user.label=工作台操作员、capabilities.dshAdmin 为布尔、expiresAt 可解析；无 Cookie 时 401 UNAUTHORIZED。
- `/dsh-runtime` 200：status=applied、publishedVersion/appliedVersion=44；`/dsh-version` 200：current=0.2.3-alpha.2、packageName=@deepseek-ai/dsh。
- 伪造 account-match：`/dsh-runtime` 409、`/dsh-version` 409，均为 ACCOUNT_CHANGED；业务 API 同头 409。无 Cookie：`/dsh-runtime` 401、业务 API 401。
- 数据目录 pageSize=5：HTTP 200，items 长度 ≤5、pagination.pageSize=5、total>0；资产 id 形如 `9cf9aed8…ad5ad.t.5ryU56S66K6-5aSH5Y-w6LSm`。
- 语义服务：`/semantic-data-api/status` 200（engine=neo4j、state=ready，带 `X-MetaOntoOS-Api-Version: 1`）。
- 列式快照：sourceKind=compute-result 200 且条目全部该值；非法值 400，重复参数 400。
- 共享历史：limit=5 返回 5 条（revision/at/action 齐全，最新 revision=374）；limit=0/501/-1/abc、重复参数、未知参数均 400；history[0].revision 与 `/shared-api/state` 的 state.revision 一致（200）。
- 映射覆盖率：`/semantic-data-api/mapping/coverage` 200 返回 `{items:[…]}`（assetId/typeId/status/issueCount/updatedAt）；非法/缺失/超量 assetIds 均 400。
- #107：同源 DELETE 省略 Origin → 404 COLUMNAR_NOT_FOUND（不再被 403 拦截）；带 Origin 一致 404；跨源 DELETE 403。
- #109 evaluate：amount=-1 deny、0 allow、999999 confirm、'1' deny、缺省 deny、未登记资源 deny，均 200 且 reason 为中文；POST 缺 Origin 403。
- registration-context：200，revision=28、modelId=local-ontology、digest=880826ab…。
- 4 MiB 边界：4 MiB+1 → 413「请求超过 4 MiB。」；恰好 4 MiB 通过尺寸闸门后字段非法 → 400；非 saveModel 命令 300 KiB → 413「请求超过 256 KiB。」；saveModel 300 KiB 在字段非法时 → 400（未被 256 KiB 拦截，未转发内核）。
- 网关补充：非 JSON 命令体 415；命令缺 Origin 403；payload 携带 accountId 400（身份不可附加）。

## 失败项与复现

无。按判定标准（真实 5xx 或契约违反）本轮 50 项全部通过；两处探针自身的断言口径问题（4 MiB 用例漏设 Content-Type、`/shared-api/state` 取值路径）已在复跑前修正，未计入失败。

## 设计差异与说明

- **dev-login 语境**：本轮在“不重启服务”约束下，只能测请求路径——冷=无 Cookie 新建会话，热=复用 Cookie 直达工作台；两者都含账号服务往返，故为几百毫秒量级（冷 254ms / 热 104ms），不能当作进程冷启动或浏览器首屏耗时。
- **S11-05 修复复验**：round11 记录 `/dsh-runtime` 带伪造 account-match 返回 200 属有意设计；a70d116d 后两端口径统一为 409，本轮已确认，round11 的该差异项可关闭。
- **4 MiB 边界**：验证的是声明 Content-Length 路径（4 MiB+1 被 413）与恰好 4 MiB 的准入（随后字段校验 400），以及 saveModel 与非 saveModel 的 256 KiB/4 MiB 差异；未演练 chunked/谎报长度这类客户端异常路径。
- **瞬时噪声**：本轮无 503 或连接中断；round11 的 15 分钟采样曾出现 1 次 10s 客户端超时，属宿主外壳瞬时窗口，本轮采样窗口较短未复现。
- **只读边界**：全部命令类请求均在宿主层被拒；DELETE 使用全零 UUID 且返回 404；evaluate 为非写授权评估。未创建、未修改、未删除任何业务数据。
- **并发改动提示**：验收时工作树存在非本会话的未提交改动 `integrations/dsh-workbench/src/account-auth-host.mjs`（新增 `/dev-login/starting` 启动进度页，GitHub #112，约 90 行新增，同时补了宿主测试）。运行中的 3103 仍为 842e310d 构建（dev-login 直跳 /workbench，无进度页），本报告结论对应该运行版本；该改动重启生效后，冷路径将先渲染进度页并轮询 `/personal-runtime`，需补测。

## 剩余风险与未验证

- 3103 进程冷启动耗时（任务要求不重启服务）
- 4 MiB 流式（chunked / 谎报 Content-Length）超限路径
- 生产环境与真实消费方（本轮只针对本机固定实例）

## 证据

- 探针：`agent-api12.mjs`（50 项检查，可重跑：`node verification/prod-crosscheck-20261127/round12/agent-api12.mjs`）
- 原始请求/响应：`evidence-api12/api12-raw.json`（状态、耗时、错误码与截断正文，不含 Cookie 值或密码）
- 汇总：`agent-api12.json`
- 报告生成：`write-md12.mjs`
