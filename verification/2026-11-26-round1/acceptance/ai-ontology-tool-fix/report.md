# DSH 本体查询工具运行态修复

STATUS: DONE

## 现象

用户在工作台 DSH 会话中询问设备清单，Agent 连续两次调用
`metaontoos_ontology_chart` 与 `metaontoos_object_instances`，均返回：

> 当前账号无法读取内核已发布的 active 本体模型，请核对登录、业务权限与 active 版本。

同时本体识别面板本身可重新分析成功（历史任务 `afa5d426…` 从 revision 5 重跑到 revision 7 `ready`，4 个候选、20 个待确认问题），因此问题不在识别面板，而在 DSH 的工具读取链路。

## 根因

`integrations/dsh-workbench/src/personal-runtime-broker.mjs` 的运行时代理只放行
`/api/ontology/model` 与识别任务路由：

- `businessPath` 不含 `/api/ontology/kernel/models` 与 `/api/data/semantic/objects`；
- 第 88 行对所有带 query 的请求直接 400；
- chart host 使用 `?page=1&pageSize=50` 读取 active 模型，因此被 broker 拒绝；
- `metaontoos-chart-host.mjs` 又把 broker 的 400 统一改写成“当前账号无法读取…”的权限文案，掩盖了真实原因。

容器内直接验证：`/api/ontology/kernel/models` 无 query 返回 404，带 query 返回
`400 PERSONAL_RUNTIME_UNAVAILABLE`；binding cookie 存在。

## 修复

`personal-runtime-broker.mjs`：

- 仅放行两条有界只读路径：kernel models / model version、semantic objects；
- 对 query 做白名单与上限校验（`page`、`pageSize`、`modelId`、`version`、`typeId`），只允许 GET；
- 转发时保留 query；
- 工具读取不发送 `X-MetaOntoOS-Account-Match`，避免后端语义/内核接口以
  `CALLER_IDENTITY_FORBIDDEN` 拒绝；
- 未知 query、超限分页、POST 均拒绝。

`auth-client.ts` / `client.tsx`：把 `identity.expiresAt` 纳入 binding key，同一账号重新登录时会话轮换后自动重绑，避免继续使用旧 session cookie。

`metaontoos-chart-host.mjs`：失败时输出结构化诊断（code/status/message/hasBindingCookie/workspaceId），保留用户可读错误。

## 验证

- `node --test integrations/dsh-workbench/test/personal-runtime-broker.test.mjs`：46/46；
- `npm test --prefix integrations/dsh-workbench`：584 tests / 583 pass / 1 win32 skip；
- `npm run typecheck --prefix integrations/dsh-workbench`：0；
- `node scripts/quality-gate.mjs`：27/27，exit 0；
- 重启后容器内经 broker 读取：
  - `/api/ontology/kernel/models?page=1&pageSize=5` → 200；
  - `/api/data/semantic/objects?modelId=local-ontology&version=23.1&typeId=object-poc-material&page=1&pageSize=1` → 200；
- 工作台 DSH 会话重新提问后，Agent 成功列出 6 个设备相关对象、字段和实例数；
  截图 `ui.png`，原始回复 `result.json`。

## 锁修复后复测（2026-11-26 23:05）

共享 workspace 读锁修复 `8fc68f69` 重启后，旧会话因 binding 失效显示
`PERSONAL_RUNTIME_UNAVAILABLE`；重新登录后再次提问“设备台账对象”，
`metaontoos_object_instances` 与 `metaontoos_object_query` 均正常执行，
不再出现“当前账号无法读取内核已发布…”的权限错误。最终文字结论仍为
6 个设备相关对象、字段与实例数，截图 `after-lock-restart.png`。

复测同时暴露一个呈现问题：`metaontoos_ontology_chart` 本轮返回了全模型
14 个对象，而不是仅设备对象；文字结论已筛出设备对象，但图未按
`objectIds` 过滤。这是可改进的图表参数/提示词问题，不是读取链路失败。

## `objectIds` 精确过滤复测（2026-11-26 23:37）

在 `metaontoos_ontology_chart` 的描述与 schema 中补充“用户只关心部分
对象时必须传 `objectIds`”后，于工作台 DSH 会话提问：

> 只查看对象 object-poc-equipment 和 object-excel-demo-device-1015 的属性数量柱状图，不要显示其他对象；直接调用工具，不要猜测。

返回图仅包含两个对象：`Excel演示设备1015`（6 个属性）与
`设备信息`（3 个属性），不再混入全模型其余对象；点击“查看数据表”显示
2 项。截图 `objectids-filter.png`。该验证只覆盖图表过滤，不改变上文
“发布态来源绑定未就绪”的数据问题结论。

- 工具 schema 测试：`objectIds:['orders']` 只返回订单，未知 ID 拒绝；
  `node --test integrations/dsh-workbench/test/*.test.mjs` 587 tests /
  586 pass / 1 win32 skip；
- 验证时间：2026-11-26 23:37（Asia/Shanghai）。

## 运行态仍暴露的数据问题（不是本次工具 bug）

1. `Excel演示设备1015`：`object_instances` 发布态返回 total=0 且
   `filesAvailable=false`；draft 查询完整读到 3 行。发布态来源绑定未就绪，
   不能把发布态 0 当作台账为空。
2. `设备信息`：两次读取均 `complete=true`、扫描 0 行，是有效的空表。
3. 4 个 `演示设备 …` 对象无来源绑定，字段和实例不可读，属测试残留对象。

这些需要数据中心/本体中心核对来源绑定与残留对象，不由 broker 修复。

## 发布态设备清单修复与复测（2026-11-27 08:56）

发布态对象 `object-excel-demo-device-1015` 的映射此前只在草稿态完成，active
`snapshot-5` 下没有语义实例，因此 `object_instances` 返回 total=0。已用真实资产
`9cf9aed8…`（3 行、8 列）创建并应用 mapping run
`76321997-0d27-4007-8248-ced3be510050`，3 条对象全部带
`modelVersion=snapshot-5`、`batchId=61b5bd3e…`、`source.assetId/row/inputDigest/
mappingRunId/planDigest`。证据 `verification/2026-11-27-data-binding/result.json`。

同时 `metaontoos_object_instances` 改为返回最多 5 条样例值及来源文件行证据
（原先硬编码 `filesAvailable:false` 且丢弃 semantic page 的 items）；当
`object_query` 返回 `BOUND_SOURCE_UNAVAILABLE` 时，工具描述明确引导 Agent 使用
`object_instances` 的 samples/files，避免误判为 0 行。

运行态 DSH 重新提问“列出发布态设备清单（设备名称、编码、额定功率），并说明来源”：

- Agent 读出 3 条实例：DEMO-E001 演示空压机 / 75、DEMO-E002 演示数控机床 / 22、
  DEMO-E003 演示输送机 / 5.5；
- 来源：设备台账-真实Excel演示.xlsx / 演练设备台账 第 2、3、4 行，
  dataRevision 61、authorizationRevision 251、mappingRunId 76321997…；
- 截图 `ai-device-list-published.png`，结构化结果 `ai-published-device-list.json`；
- `object_query` 对同一发布态对象仍返回 `BOUND_SOURCE_UNAVAILABLE`（旧绑定读路径），
  Agent 按工具提示改用 instance 样例/来源证据，清单与来源完整；精确聚合仍需修复
  旧绑定读路径，作为已知 P2，不把 instance 样本冒充完整聚合。
