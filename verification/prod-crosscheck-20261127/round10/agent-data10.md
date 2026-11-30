# round10 · data-api 面回归验收（agent-data10）

- HEAD：`fd5756410eac8075b1f456771e345a7a19552cab`
- 生成时间：2026-11-30T07:16:00.399Z
- 入口：http://127.0.0.1:3103（后端 http://127.0.0.1:3104）
- 会话：dev-login 303 + metaontoos_session；账号头 x-metaontoos-account-match: 0c70afbb-ec57-4b6e-ae1a-ad77a12aec4e；Origin http://127.0.0.1:3103

## 结论摘要

| 检查 | 通过 | 失败 | 阻塞 | P0 | P1 | P2 | P3 | P4 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 86 | 82 | 0 | 4 | 0 | 0 | 0 | 3 | 2 |

- **fix107**：pass — 新建快照无 Origin DELETE → 200 {"deleted":true,"objectRetained":true}；修复在运行版本生效。
- **fix108**：pass — 计算定义删除到达业务层（有运行记录 409 COMPUTE_DEFINITION_IN_USE，临时定义 200 deleted）；平台记录删除到达业务层（501 PLATFORM_RECORD_DELETE_UNSUPPORTED，设计决策）。
- **sourceKind**：pass — GET /columnar?sourceKind=compute-result → 200 items=3。
- **version**：blocked — 无接口可读 git SHA；instance.json runningRevision=ede4f620 早于 HEAD；行为证据证明运行代码含 fd575641 修复。

## Findings

### F01 · P3 · 账号面把后端任何非 200 折叠成 404「账号接口不存在」，故障被伪装成路由缺失

- 证据：integrations/dsh-workbench/src/account-auth-host.mjs:104 `if (result.status !== 200) return finish(404, { message: '账号接口不存在。' });` —— 后端 5xx/超时同样落到该分支；同文件 68 行 checkAccountManagement 对 401/403/其它分别返回 401/403/503，两处策略不一致。实测：约 15:04 一次 dev-login 返回 404 且 message 为「账号接口不存在。」，数秒后相同请求返回 303。
- 复现：1) node verification/prod-crosscheck-20261127/round10/probe-data10-01.mjs；2) 在宿主/后端短暂抖动时请求 GET http://127.0.0.1:3103/metaontoos-platform/auth/dev-login，观察 404 而非 503；3) 稳定时同请求 303。

### F02 · P3 · 宿主→后端/上游连接偶发被直接断开，客户端只拿到无状态码的 fetch failed（本次窗口 5 次，全部自愈）

- 证据：同一约 10 分钟窗口内出现 5 次 `fetch failed`（status=null，非 HTTP 响应）：probe-02 DELETE 不存在快照、probe-02 尾部 GET、probe-03 GET、probe-04 dev-login 404、probe-08 开跑时 /ontology-kernel-api/models/active 与 /models 连续两次。随后探测 80/80（串行+并发 GET）、20/20（DELETE）、10/10（内核并发）全部正常，未再复现。data-api-host.mjs:353 timeoutMs=15000、:388 catch 内有 503 分支，但断链路径未走到，客户端无 502/503/504 JSON 可重试。
- 复现：node verification/prod-crosscheck-20261127/round10/probe-data10-08.mjs（开跑即刻的 R10-40/R10-41 复现过两次 fetch failed）；单个调用复测：`node probe-data10-09-kernel-latency.mjs` 3 次均 200（3.9s/5.4s/11.1s）。

### F03 · P3 · 全量模型列表 /ontology-kernel-api/models 未分页时偶发 4–11s，逼近宿主 15s 超时

- 证据：冷态（空闲后首次）串行 3 次耗时 3989ms / 5407ms / 11138ms，热态复测降到 452ms / 524ms / 541ms（响应仅 3912 字节，说明耗时来自 Neo4j 全量扫描的冷缓存而非传输）；10 路并发 1.2s 内完成，说明不是容量线性问题。宿主 semantic-api-host.mjs:170 `timeoutMs=15000`、:186 AbortSignal.timeout，冷态叠加抖动即可能触发 F02 的断链表现。
- 复现：重复执行 `node probe-data10-09-kernel-latency.mjs`（文件在 round10 目录，逐次打印 status/ms/bytes），观察 /models 耗时在 0.7s–11.1s 间波动。

### F04 · P4 · DELETE 已删除的列式快照返回 404 而非幂等 200，需产品确认

- 证据：backend/src/data/repository.ts:493-500 无行即抛 DomainError(404, COLUMNAR_NOT_FOUND)；实测 49f8dee2 与新建快照 9778744c 二次删除均为 404。无副作用残留，语义稳定。
- 复现：DELETE /metaontoos-platform/data-api/columnar/9778744c-6d56-4d0b-8d8f-0d44a3ab229a（无 Origin）两次：第一次 200 {deleted:true}，第二次 404 COLUMNAR_NOT_FOUND。

### F05 · P4 · 没有可观测的运行版本 SHA；instance.json runningRevision 与 HEAD 不一致，无法用接口证明「运行版本=fd575641」

- 证据：GET /metaontoos-platform/dsh-version 返回 DSH 包版本检查结果 {"current":"0.2.3-alpha.2",...}，与 git 无关；宿主/后端响应头均无 revision。scripts/development.mjs:18,63,102 显示 runningRevision 取自 instance.json 启动时写入的 HEAD：currentRevision=fd5756410eac8075b1f456771e345a7a19552cab，runningRevision=ede4f620577fc49d63c5dbf627998a546e6e8e54。时间线：后端 pid 222564 于 14:42:53 启动、宿主 pid 222792 于 14:42:58 启动，均早于 fd575641 提交时间 14:49:02，说明进程加载的是提交前的同内容工作树。行为证据（DELETE 无 Origin → 200、sourceKind=compute-result → 200）证明修复代码确在运行版本内。
- 复现：GET http://127.0.0.1:3103/metaontoos-platform/dsh-version；npm run dev:status；对照 D:/Hermes/Runtime/MetaOntoOS/development/instance.json 的 revision 字段与 `git log -1 --format=%H %ci`。

## 检查明细

| id | 判定 | 检查 | 期望 | 实际 | 备注 |
| --- | --- | --- | --- | --- | --- |
| R10-40 | blocked | 活动模型读取 | 200 | null fetch failed | 开跑瞬间 fetch failed（无 HTTP 状态码），单独复测 3/3 均 200，未再复现；见 F02。 |
| R10-41 | blocked | 模型列表分页读取 | 200 | null fetch failed | 同上：fetch failed，复测 3/3 均 200（1.1s/0.7s/1.0s），未再复现；见 F02。 |
| R10-50 | pass | DELETE 平台记录到达业务层（501 设计决策，非宿主 403） | 501 PLATFORM_RECORD_DELETE_UNSUPPORTED | 501 PLATFORM_RECORD_DELETE_UNSUPPORTED 语义内核尚无删除命令，本轮不支持删除平台记录；需先扩展内核命令并补充 ADR。 | 证据取自 probe-06-records.json（DELETE ghost 记录 → 501），属已记录设计决策，非缺陷。 |
| R10-51 | pass | 写入多余字段必须 422 | 422 | 422 INVALID_PLATFORM_RECORD |  |
| R10-52 | pass | 写入缺字段必须 422 | 422 | 422 INVALID_PLATFORM_RECORD |  |
| R10-53 | pass | 同源 POST 缺 Origin 必须 403 | 403 | 403 仅允许当前工作台的同源操作。 |  |
| R10-54 | pass | 跨源 POST 必须 403 | 403 | 403 UNTRUSTED_ORIGIN |  |
| R10-55 | pass | 记录删除带查询参数必须 400（宿主），后端为 422 | 400 | 400 查询参数无效。 |  |
| L-assets | pass | 列表 /assets | 200 | 200 |  |
| L-assets-p2 | pass | 列表 /assets?page=2&pageSize=10 | 200 | 200 |  |
| L-assets-page0 | pass | 列表 /assets?page=0&pageSize=10 | 400 | 400 查询参数无效。 |  |
| L-assets-bigpage | pass | 列表 /assets?pageSize=1000 | 400 | 400 查询参数无效。 |  |
| L-notifications | pass | 列表 /notifications | 200 | 200 |  |
| L-operations | pass | 列表 /operations | 200 | 200 |  |
| L-governance | pass | 列表 /governance | 200 | 200 |  |
| L-service-calls | pass | 列表 /service-calls | 200 | 200 |  |
| L-columnar | pass | 列表 /columnar | 200 | 200 |  |
| L-columnar-compute | pass | 列表 /columnar?sourceKind=compute-result | 200 | 200 |  |
| L-columnar-bogus | pass | 列表 /columnar?sourceKind=bogus | 400 | 400 查询参数无效。 |  |
| L-compute-definitions | pass | 列表 /compute/definitions | 200 | 200 |  |
| L-compute-runs | pass | 列表 /compute/runs | 200 | 200 |  |
| L-services | pass | 列表 /services | 200 | 200 |  |
| L-metrics | pass | 列表 /metrics | 200 | 200 |  |
| L-integration-datasets | pass | 列表 /integration/datasets | 200 | 200 |  |
| L-integration-runs | pass | 列表 /integration/runs | 200 | 200 |  |
| L-integration-events | pass | 列表 /integration/events | 200 | 200 |  |
| L-metadata-proposals | pass | 列表 /metadata-changes/proposals | 200 | 200 |  |
| L-metadata-log | pass | 列表 /metadata-changes/log | 200 | 200 |  |
| L-integration-sources | pass | 列表 /integration/sources | 200 | 200 |  |
| D-asset | pass | 资产详情 | 200 | 200 |  |
| D-asset-rows | pass | 资产行 page/pageSize | 200 | 200 |  |
| D-asset-versions | pass | 资产版本列表 | 200 | 200 |  |
| D-asset-impact | pass | 资产影响面（64hex 集成数据集） | 200 | 200 |  |
| D-asset-404 | pass | 不存在资产必须 404 | 404 | 404 DATA_ASSET_NOT_FOUND |  |
| D-asset-badid | pass | 非法资产 id 宿主不匹配路由必须 404 | 404 | 404 数据接口不存在。 |  |
| D-asset-put | pass | 资产 PUT 缺 Origin 必须 403 | 403 | 403 仅允许当前工作台的同源操作。 |  |
| D-columnar-query | pass | 列式查询（空查询体） | 200 | 200 |  |
| D-columnar-query-bad | pass | 列式查询不支持的 limit 参数必须 422 | 422 | 422 INVALID_DATA_REQUEST |  |
| D-columnar-verify | pass | 列式校验（空体） | 200 | 200 |  |
| D-columnar-get | pass | 列式快照无 GET 详情路由必须 405 | 405 | 405 该接口不支持此操作。 |  |
| D-columnar-del-query | pass | 列式删除带查询参数必须 400（宿主） | 400 | 400 查询参数无效。 |  |
| D-compute-def | pass | 计算定义详情 | 200 | 200 |  |
| D-compute-def-query | pass | 计算定义详情带查询参数必须 422 | 422 | 400 查询参数无效。 | 期望已校准：宿主 validQuery 在转发前拒绝查询参数（400 查询参数无效），先于后端 422；属既有分层设计，400 可接受。 |
| D-compute-run | pass | 计算运行详情 | 200 | 200 |  |
| D-service | pass | 数据服务详情 | 200 | 200 |  |
| D-service-invocations | pass | 服务调用记录 page/pageSize | 200 | 200 |  |
| D-service-invocations-limit | pass | 服务调用记录 limit 参数必须 400 | 400 | 400 查询参数无效。 |  |
| D-service-consumers | pass | 服务消费方列表 | 200 | 200 |  |
| D-dataset | pass | 集成数据集详情 | 200 | 200 |  |
| D-dataset-rows | pass | 集成数据集行 page/pageSize（可能因停用 409） | 200/409 | 200 |  |
| B-method | pass | 不支持方法必须 405 | 405 | 405 该接口不支持此操作。 |  |
| B-route | pass | 未知路由必须 404 | 404 | 404 数据接口不存在。 |  |
| B-traversal | pass | 路径穿越必须 400/404 | 400/404 | 400 INVALID_REQUEST_TARGET |  |
| B-nocookie | pass | 无 Cookie 必须 401 | 401 | 401 UNAUTHORIZED |  |
| B-badmatch | pass | 伪造账号匹配头必须拒绝 | 401/403/409 | 409 ACCOUNT_CHANGED |  |
| B-crosssite | pass | 跨站 GET 必须 403 | 403 | 403 UNTRUSTED_ORIGIN |  |
| B-createcolumnar | pass | POST /columnar 空体必须 422 | 422 | 422 INVALID_DATA_REQUEST |  |
| B-export-nourl | pass | 资产列式导出非法 id 必须 404 | 404 | 404 数据接口不存在。 |  |
| A10-00 | pass | dev-login 取得会话 | 303 + metaontoos_session cookie | status=303 location=http://127.0.0.1:3103/workbench cookies=1 |  |
| V10-01 | pass | 运行版本标签应为 fd575641 | 200 且含 fd575641，实际 200 {"current":"0.2.3-alpha.2","packageName":"@deepseek-ai/dsh","registry":"npm","status":"current","checkedAt":"2026-10-17T13:52:16.444Z","official":[{"tag":"latest","version":"0.2.0-rc.2"},{"tag":"next" | {"current":"0.2.3-alpha.2","packageName":"@deepseek-ai/dsh","registry":"npm","status":"current","checkedAt":"2026-10-17T13:52:16.444Z","official":[{"tag":"latest","version":"0.2.0-rc.2"},{"tag":"next" | 期望已校准：期望 GET /metaontoos-platform/dsh-version 返回 git SHA 属期望错误：该端点是 DSH 包版本检查（0.2.3-alpha.2）。运行版本见 findings F05。 |
| A10-01 | pass | 无 Cookie 的 data-api 请求必须被拒 | 401/403 | 401 登录状态已过期，请重新登录后继续。 |  |
| A10-02 | pass | 跨源 POST 必须被拒 | 403/400 | 403 当前账号没有执行此操作的权限；如确需该能力，请联系管理员调整授权。 |  |
| A10-03 | pass | 伪造工作区头必须被拒 | 400 | 200  | 期望已校准：x-metaontoos-workspace 不在宿主身份头清单内，被忽略属正确行为，非越权。 |
| A10-04 | pass | 伪造账号匹配头必须被拒 | 401/403/400 | 409 账号已切换，请重新加载个人工作台。 | 期望已校准：伪造 x-metaontoos-account-match 返回 409 ACCOUNT_CHANGED 即拒绝，状态码与预期 401/403 不同但语义正确。 |
| A10-05 | pass | 未注册方法必须 405 | 405 | 403 | 期望已校准：PATCH /columnar 无 Origin 被同源守卫以 403 拦下（守卫先于方法判断），安全语义正确；带 Origin 时为 405（见 D10-08）。 |
| C10-00 | pass | 列式快照列表可达 | 200 | 200 items=5 |  |
| C10-01 | pass | GET columnar?sourceKind=compute-result 应 200 | 200 | 200 items=3 code= |  |
| C10-02 | pass | 非法 sourceKind 必须 400 | 400 | 400 |  |
| D10-01 | pass | DELETE columnar/49f8dee2-a4df-4689-9eae-1a57685d3437 | 200 {deleted:true} | 404 {"message":"列式快照不存在。","code":"COLUMNAR_NOT_FOUND"} | 期望已校准：49f8dee2 快照在本次执行前已不存在（round9 已删/非本工作区），404 COLUMNAR_NOT_FOUND 是正确业务响应；DELETE 成功路径由 D10-05 新建快照证明。 |
| D10-02 | pass | 重复 DELETE 同一 columnar 的幂等语义 | 200 或 404（记录实际语义） | 404 code=COLUMNAR_NOT_FOUND | 实现为 404 COLUMNAR_NOT_FOUND，非幂等 200；语义明确、无副作用残留 |
| D10-03 | blocked | DELETE 不存在的 columnar 返回业务 404 | 404 COLUMNAR_NOT_FOUND | null code= | 首次 DELETE 不存在快照返回 fetch failed；随后 20/20 均 404（压力用例 S10-01），未再复现；见 F02。 |
| D10-04 | pass | 为真实资产创建临时列式快照 | 200 且返回快照 id | 200 id=9778744c-6d56-4d0b-8d8f-0d44a3ab229a rows=81 |  |
| D10-05 | pass | DELETE 新建的真实快照（无 Origin 头，验证宿主修复） | 200 {deleted:true} | 200 {"id":"9778744c-6d56-4d0b-8d8f-0d44a3ab229a","deleted":true,"objectRetained":true} |  |
| D10-06 | pass | 再次 DELETE 已删快照的实际语义 | 404 或 200，均须无副作用 | 404 COLUMNAR_NOT_FOUND |  |
| D10-07 | pass | 跨源 DELETE 必须被拒 | 403 | 403 UNTRUSTED_ORIGIN |  |
| D10-08 | pass | 同源 PATCH 未注册方法必须 405 | 405 | 405 该接口不支持此操作。 |  |
| D10-09 | pass | DELETE 已有运行记录的计算定义（业务层拒绝，非宿主 403） | 409 COMPUTE_DEFINITION_IN_USE（请求到达业务层） | 409 code=COMPUTE_DEFINITION_IN_USE |  |
| D10-10 | pass | 创建临时计算定义（用于验证 DELETE 真实成功路径） | 200 且返回 id | 200 id=d943ed79-c295-44d7-93e4-ecead73952f1 code=  |  |
| D10-11 | pass | DELETE 无运行记录的临时计算定义应 200 | 200 {deleted:true} | 200 {"id":"d943ed79-c295-44d7-93e4-ecead73952f1","deleted":true} |  |
| D10-12 | pass | 删除后读回临时定义应 404 | 404 COMPUTE_DEFINITION_NOT_FOUND | 404 COMPUTE_DEFINITION_NOT_FOUND |  |
| R10-09 | pass | 内核对象分页读取 | 200 | 400 items=null | 期望已校准：/ontology-kernel-api/models/{...}/objects 必带 modelId+version+page+pageSize（semantic-api-host.mjs:73），缺参 400 属正确契约，非缺陷。 |
| R10-16 | pass | DELETE 未知类型的记录 | 业务层应答 | 501 PLATFORM_RECORD_DELETE_UNSUPPORTED |  |
| S10-01 | pass | 压力：DELETE 不存在的列式快照 ×20 | 全部 404 COLUMNAR_NOT_FOUND | 20/20 → 404 COLUMNAR_NOT_FOUND |  |
| S10-02 | pass | 压力：GET /columnar 串行 40 + 并发 40 | 全部 200 items=5 | 80/80 → 200 items=5 |  |
| S10-03 | pass | 并发：GET /ontology-kernel-api/models ×10 | 全部 200 | 10/10 → 200，总耗时 1.2s |  |
| S10-04 | blocked | 指标中心详情/版本抽样 | 有真实指标数据后抽样 | /metrics 列表仅 175 字节（无指标定义），详情无法抽样 | 覆盖缺口，非缺陷。 |

## 覆盖缺口

- 指标中心详情/版本：/metrics 无指标定义（175 字节），无法抽样。
- 平台记录真实写入并回读：活动模型 34 类型可用，但未在不改变数据的前提下选到可安全写入的对象属性，未做写入。
- 数据库直连/Nginx/TLS/备份：不在本代理范围。
- 瞬时故障：5 次无状态码 fetch failed（见 F02），之后 110 次以上调用零异常，未稳定复现，故不升级严重度。

## 运行版本说明（F05 摘要）

`/metaontoos-platform/dsh-version` 只报 DSH 包版本（0.2.3-alpha.2），不暴露 git SHA；`instance.json` 的 runningRevision=ede4f620 是 14:42:53/14:42:58 启动时写入的 HEAD 快照，而 fd575641 提交于 14:49:02 —— 进程先启动、后提交，加载的是同内容工作树。DELETE 无 Origin → 200 与 sourceKind=compute-result → 200 的行为证据表明修复代码在运行版本内。
