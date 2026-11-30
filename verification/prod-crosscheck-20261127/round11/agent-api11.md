# Round 11 · 本地 API 健康回归（agent-api11）

- 目标：确认 round10 修复未回归，对 3103/3104 固定实例做短而硬的 API 验收。
- 时间：2026-11-30T10:21:19.309Z（采样窗口 2026-11-30T10:05:27.462Z → 2026-11-30T10:20:27.476Z）
- 环境：HEAD `5bf24a43`，运行代码 `6da0c0a2`（同轮文档提交差异），质量门禁 28/28（lead 基线，本 agent 未重跑）。
- 口径：只读 + 1 个可丢弃的本地 columnar 快照（已在测试后恢复同内容快照）；Cookie 仅驻留探针内存，产物无凭据。

## 结论

共 34 项：**32 通过 / 2 失败 / 0 阻塞**（未通过按严重度 P0=0、P1=0、P2=1、P3=1）。两项未通过均已有结论：S11-05 在本 agent 测量时（18:06）为 200，属 round10 已知设计差异（`/dsh-runtime` 不校验 account-match，#92 UI-03），**lead 已于 18:20 修复并实测 409、正常 Cookie 200、网关测试 39/39**（S11-07 通过，非本 agent 独立复测）；V11-01 窗口内 0 个 5xx、0 个 503，仅 1 次 `dsh-runtime` 客户端 10s 超时（18:16:54，其余 43/44 次 200），按 fetch-failed 口径记 P2，判为环境噪声。其余鉴权、参数校验、列式快照生命周期、评估策略、语义/本体就绪、跨源防护全部通过。

## 覆盖矩阵

| ID | 检查 | 结果 | 严重度 | 实测摘要 |
| --- | --- | --- | --- | --- |
| S11-01 | dev-login 取得会话（303 + metaontoos_session + Location /workbench） | PASS | P0 | status=303, setCookie=1, location=http://127.0.0.1:3103/workbench |
| S11-02 | /auth/config 无 bootstrapEmail | PASS | P0 | status=200, keys=mode\|bootstrapRequired\|bootstrapAuthorized\|personalRuntime, bootstrapRequired=false |
| S11-03 | /dsh-runtime 仅凭 Cookie 可读 | PASS | P1 | status=200, status=applied, appliedVersion=44, publishedVersion=44 |
| S11-04 | /dsh-version 仅凭 Cookie 可读 | PASS | P1 | status=200, current=0.2.3-alpha.2, packageName=@deepseek-ai/dsh |
| S11-05 | 修复前测量：/dsh-runtime 带伪造 account-match（lead 于 18:20 修复） | FAIL | P3 | status=200, code= |
| S11-06 | /workbench 返回工作台外壳 | PASS | P0 | status=200, contentType=text/html; charset=utf-8, htmlBytes=2000 |
| H11-01 | /shared-api/history?limit=5 | PASS | P0 | status=200, length=5, actions=policy-status,policy-publish,policy-save,resource-save,policy-status |
| H11-02 | /shared-api/history?limit=0 参数校验 | PASS | P1 | status=400, message=请求路径无效。 |
| H11-03 | /shared-api/history?limit=abc 参数校验 | PASS | P1 | status=400, message=请求路径无效。 |
| H11-04 | /shared-api/history?limit=501 参数校验 | PASS | P1 | status=400, message=请求路径无效。 |
| C11-01 | GET /data-api/columnar 快照列表 | PASS | P1 | status=200, count=5 |
| C11-02 | 选择可导出的本地小表资产 | PASS | P2 | status=200, chosen=9cf9aed86f8ddfcf4c817ca1f2ff7bc193b3dca5cd4580ae8a4977cdb96ad5ad.t.5ryU56S66K6-5aSH5Y-w6LSm, name=演示设备台账, rows=3 |
| C11-03 | 导出/复用本地 columnar 快照（asset 来源，brief 允许复用） | PASS | P1 | status=200, id=823839cf-1a71-4b29-ab47-651a7ebc101d, sourceKind=asset, rowCount=3, sha256=4f1dbc714623… |
| C11-04 | 快照自校验（verify） | PASS | P2 | status=200, match=true, rows=3 |
| C11-05 | GET /data-api/columnar?sourceKind=compute-result | PASS | P0 | status=200, count=3, kinds=compute-result |
| C11-06 | GET /data-api/columnar?sourceKind=bad | PASS | P1 | status=400, message=查询参数无效。 |
| C11-07 | 无 Origin DELETE 快照（经 3103） | PASS | P0 | status=200, body={"id":"823839cf-1a71-4b29-ab47-651a7ebc101d","deleted":true,"objectRetained":true} |
| C11-08 | 重复 DELETE 同一快照返回 404 | PASS | P1 | status=404, code=COLUMNAR_NOT_FOUND |
| C11-09 | 删除后快照清单不再包含该 id | PASS | P2 | status=200, count=4, containsDeleted=false |
| E11-01 | POST /shared-api/evaluate amount=-1 | PASS | P0 | status=200, decision=deny, access=false, reason=业务动作金额必须是非负有效数值。 |
| E11-02 | POST /shared-api/evaluate amount="1"（字符串） | PASS | P2 | status=200, decision=deny, access=false, reason=业务动作金额必须是非负有效数值。 |
| E11-03 | POST /shared-api/evaluate amount=0 | PASS | P2 | status=200, decision=allow, access=true, reason=满足预授权条件，实际执行仍由应用组织。 |
| O11-01 | /semantic-data-api/status 就绪 | PASS | P0 | status=200, state=ready, engine=neo4j |
| O11-02 | /ontology-api/modeling/registration-context | PASS | P0 | status=200, revision=28, modelId=local-ontology, digest=880826ab7d4d… |
| O11-03 | registration-context 无 Cookie 必须 401 | PASS | P1 | status=401, code=UNAUTHORIZED |
| A11-01 | 业务 API 无 Cookie 拒绝 | PASS | P0 | status=401, code=UNAUTHORIZED |
| A11-02 | 业务 API 伪造 account-match 拒绝 | PASS | P0 | status=409, code=ACCOUNT_CHANGED |
| A11-03 | 业务 API 缺 account-match 拒绝 | PASS | P1 | status=409, code=ACCOUNT_CHANGED |
| A11-04 | 跨源 POST 被宿主拒绝 | PASS | P0 | status=403, message=当前账号没有执行此操作的权限；如确需该能力，请联系管理员调整授权。 |
| A11-05 | API 响应不回写 Set-Cookie | PASS | P1 | checked=28, withSetCookie=none |
| S11-07 | 修复后复核：/dsh-runtime 伪造 account-match → 409（lead 实测） | PASS | P0 | lead 实测：伪造 account-match 409、正常 Cookie 200；网关测试 39/39（消息 m00224） |
| C11-10 | 删除测试后恢复 asset 快照（同源内容 ≥ 原状） | PASS | P2 | beforeCount=4, create=200, newId=8117c098-fbd3-4a60-8be8-2843f6866fe2, rowCount=3, shaMatchesOriginal=true, afterCount=5 |
| A11-06 | 跨源请求在宿主层统一拒绝（与同源校验区分） | PASS | P0 | crossOriginPOST=403, crossOriginGET=403, sameOriginPOSTEmptyBody=422 (列式快照来源类型无效。) |
| V11-01 | 15 分钟健康采样：5xx / fetch failed 计数 | FAIL | P2 | samples=44, byStatus={"0":1,"200":43}, fiveXx=0, fetchFailed=1, retries=0, window=2026-11-30T10:05:27.462Z→2026-11-30T10:20:27.476Z |

## 失败项与复现

### S11-05 修复前测量：/dsh-runtime 带伪造 account-match（lead 于 18:20 修复）（P3, FAIL）

- 期望：403 或 409（拒绝伪造账号绑定）
- 实际：status=200, code=
- 说明：本 agent 于 18:06 实测 200：personal-runtime-gateway.mjs:233-243 对 /dsh-runtime、/dsh-version 走 binding(req,false)，有意不校验账号绑定（#92 UI-03），与业务 API 的 409 ACCOUNT_CHANGED 语义不同。lead 于 18:20 报告已修复（伪造 409、正常 Cookie 200、网关测试 39/39）；按 lead 指示未再探测，修复后状态见 S11-07。
- 复现：`node verification/prod-crosscheck-20261127/round11/agent-api11.mjs`

### V11-01 15 分钟健康采样：5xx / fetch failed 计数（P2, FAIL）

- 期望：窗口内 0 个 5xx、0 个连接失败；出现 503 则标注时间并重试一次
- 实际：samples=44, byStatus={"0":1,"200":43}, fiveXx=0, fetchFailed=1, retries=0, window=2026-11-30T10:05:27.462Z→2026-11-30T10:20:27.476Z
- 说明：0 个 5xx；仅 1 次客户端超时：dsh-runtime @ 2026-11-30T10:16:54.429Z（10003ms, TimeoutError）。窗口内无 503，故未触发重试；单次 10s 超时判为环境噪声（同窗口其余 43 次 200），但按“fetch failed 计数”口径记 fail。
- 复现：`node verification/prod-crosscheck-20261127/round11/agent-api11.mjs`

## 设计差异与说明

1. **S11-05（修复前测量）`/dsh-runtime` 带伪造 account-match 仍 200**：源码 `integrations/dsh-workbench/src/personal-runtime-gateway.mjs:233-243` 对 `/dsh-runtime`、`/dsh-version` 走 `binding(req,false)`，有意不校验账号绑定（#92 UI-03，个人运行时面板以 Cookie 读取）；与业务 API 的 409 `ACCOUNT_CHANGED` 语义不同。lead 于 18:20 修复：伪造头 409、正常 200、网关测试 39/39（S11-07）；本报告保留修复前实测证据，修复后未由本 agent 复测。
2. **V11-01 单次超时**：44 次采样中 43 次 200、1 次 `dsh-runtime` 客户端 10s 超时（18:16:54Z），无任何 5xx、无 503，故未触发 503 重试策略；判为环境噪声，按“fetch failed 计数”口径记 fail。
3. **C11-03 为复用而非新建**：`POST /data-api/columnar` 对 `演示设备台账` 返回已存在快照（createdAt 2026-11-29T16:59:29Z）；brief 允许“新建或复用”。随后 C11-07/08/09 删除并确认 404，C11-10 重新导出恢复同内容快照（新 id `8117c098…`，sha256 一致性通过）。
4. **A11-04 403 文案复用鉴权句**：跨源 POST 返回 403，正文是通用“当前账号没有执行此操作的权限…”。A11-06 用同源同凭据对照（空 body 422、非法参数 400）证明 403 来自宿主 Origin 判定（`personal-runtime-gateway.mjs:64-71` `trust()`）。
5. **history 响应体较大**：`/shared-api/history?limit=5` 每个元素为完整快照（含 changes），证据仅保留 revision/action/at 摘要。

## 剩余风险

- `/dsh-runtime` 的 409 修复由 lead 实测（39/39 网关测试），本轮未由本 agent 独立复测；建议下一轮回归把“伪造 account-match → 409”固化为常规断言，防止回退。
- V11-01 的 1 次 `dsh-runtime` 10s 客户端超时无 5xx 伴随，判为环境噪声；若复现，需排查个人运行时 pool 冷启动/宿主转发超时。
- 本轮为本地等价验收：未覆盖生产拓扑（腾讯云 Compose、真实 Supabase/Neo4j 凭据、Tencent 网关与 TLS），不可写成“生产就绪”。
- 可用性窗口仅 15 分钟、44 次采样，能证明短时稳定，不能代表长稳/SLO。
- 快照删除后重建改变了 id（内容一致）；若有外部文档固定引用旧 id `823839cf…`，需知悉。

## 证据

- `verification/prod-crosscheck-20261127/round11/agent-api11.json`（本报告机读版，含 summary 与逐项 evidence）
- `verification/prod-crosscheck-20261127/round11/evidence-api11/api11-raw.json`（30 项原始请求/响应摘要）
- `verification/prod-crosscheck-20261127/round11/evidence-api11/supp11.json`（快照恢复 + Origin 对照）
- `verification/prod-crosscheck-20261127/round11/evidence-api11/availability15m.jsonl` / `.summary.json`（15 分钟采样）
- 探针：`agent-api11.mjs`、`supp11.mjs`、`monitor11.mjs`
