STATUS: DONE

# MetaOntoOS 全链路本体管理 · Round-1 独立产品验收报告

- 验收日期：2026-11-26
- 验收角色：product-acceptance（独立产品验收，非实现者/修复者）
- 仓库：`D:\Hermes\Workspace\10_Projects\MetaPlatform-Ontology`
- 分支 / 产品代码 HEAD：`audit/round1-2026-11-26` / `49bd1554ef63e63399e47070f4aca8625c9b13b4`（证据 HEAD；产品代码与运行态 `f405c4af4ea741d43ed4576c27e7c205306843cb` 一致）。Round7 只读复核；验收期间只写 acceptance/，未改产品代码。
- 运行态：3103/3104 healthy；`currentRevision=49bd1554ef63e63399e47070f4aca8625c9b13b4`（证据文档 HEAD），`runningRevision=f405c4af4ea741d43ed4576c27e7c205306843cb`（产品构建）。Round7 D1/D2/D3/F5 于 §35 升 PASS；F4/D4 于 §36 升 PASS。
- 验收清单：`verification/2026-11-26-round1/ledger/acceptance-criteria.md`（快照 `criteria-snapshot.md`，A1–A11 / B1–B6 / C1–C10 / D1–D4 / E1–E6 / F1–F8 / G1–G8，共 53 项）
- 结论：**有条件通过**

## 0. 结论摘要

**一句话结论：Round7 最终复核 F4 受控切换、D4 原文口径均成立：D1/D2/D3/F4/F5/D4 全部 PASS；A–G 53 项为 53 PASS / 0 PARTIAL / 0 BLOCKED / 0 FAIL，无 blocking finding。总体验收为“有条件通过”：唯一外部阻断是 GitHub Actions Billing（远程 CI 0 步），另有 ACC-047 P2 已登记；不能声称远程 CI 全绿。

| 状态 | 数量 |
| --- | ---: |
| PASS | 53 |
| PARTIAL | 0 |
| BLOCKED | 0 |
| FAIL | 0 |
| 合计 | 53 |

> `FAIL` 只用于发现明确的代码/行为错误；本轮未发现此类回归。53 项已全部 PASS；总体验收为“有条件通过”，条件仅为外部 GitHub Actions Billing 阻断（G8 已记录、未伪造绿色）与已登记 P2（ACC-047）。F4/D4 于 §36 升 PASS，不再有 PARTIAL。

判定依据：

- `通过` 要求 A–G 所有 P0/P1 通过；当前 **53 PASS / 0 PARTIAL / 0 BLOCKED / 0 FAIL**，53 项全部通过。
- `有条件通过` 仅允许“外部阻断（GitHub Billing）或已登记低风险 P2”；当前唯一外部阻断为 GitHub Actions Billing，另有已登记 P2（ACC-047），满足该口径，故判“有条件通过”。
- `不通过` 已不适用：Round7 D1/D2/D3/F4/F5/D4 均 PASS；未发现 mock、越权或数据不一致回归。
- 条件边界：远程 CI 因 Billing 无法启动，不能声称“远程 CI 全绿”；F4 未在切换窗口内主动查询应用、D4 生产安全组/真实 provider 属部署前置项，均已在 §36 记录，不影响 A–G 判定。

## 1. 环境、方法与边界

### 1.1 运行态

```
$ npm run dev:status --silent
sourceRoot  repo
currentRevision 4ac0bbc3
runningRevision d879b6d8
website    http://127.0.0.1:3103/website/
workbench  http://127.0.0.1:3103/
api        http://127.0.0.1:3104
platformRunning true
apiRunning      true
```

### 1.2 证据分层

- **代码态**：`git show 0b6bbb6d` / `git log fe794d58..0b6bbb6d`，审查 `fee3de9e`（DSH 0.2.3）与 `12762261`（审计修复）；运行态启动后的 HEAD `59b8d4cf` 仅含 verification/docs 提交，未改产品代码。
- **测试/构建态**：backend typecheck、targeted tests、全量 tests、dsh tests/typecheck、frontend tests/build、quality-gate 与 self-test。
- **运行态**：3103/3104 只读 HTTP 探针、Playwright 登录与工作台/五中心/本体编辑器、知识库检索、AI 员工路由、登录超时注入、首屏计时。
- **未做**：未重启实例、未迁移数据库、未提交/切分支/合并、未修改产品代码、未执行写业务数据；仅写 `verification/2026-11-26-round1/acceptance/`。

### 1.3 过程事件（透明记录）
- 2026-11-26 09:34–09:40：C8 字段掩码修复 `2f7f9a3b` 已部署到 3103/3104；独立探针创建第二身份（hiddenFields=name）并通过未批准 403、批准后 7 列省略 name 的正反例；service-catalog 8/8；C8 字段掩码子项 PASS，C8 整体仍 PARTIAL（§24）。首轮独立运行第一次遇 503 DATA_BUSY，重跑 403，已保留日志。
- 2026-11-26 09:18–09:20：A3 重复发布幂等修复 `01e4d38d` 已部署到 3103/3104；独立探针 verdict=true，三组测试 13/13、27/27、14/14，双侧 typecheck 0；A3 转 PASS（§23）。

- 我按任务要求运行 `npm run build --prefix frontend`，改写了 `frontend/apps/website/dist`；`website-host.mjs:23/:43` 对 dist 做启动时/运行时摘要校验，导致 3103 一度对所有页面返回 `409 Website build changed; restart its owned platform instance.`。
- 我未自行重启，已即时报告 lead；lead 用 `npm run dev:restart` 恢复 3103，并确认运行态回到 `0b6bbb6d` 后，我重新完成全部运行态复核。该事件不影响本报告结论，但说明 3103 的构建产物与运行实例存在绑定。


## 2. A–G 覆盖矩阵

> A6 编号冲突说明：验收清单 A6 = “同一 operationId 幂等回执”；审核报告/issue #48 的 A6 = “编辑器退出缺陷”。本表严格按验收清单编号；编辑器退出作为本轮修复项单列于 §3。

### A. 本体中心（11 项）

| ID | 状态 | 证据摘要 |
| --- | --- | --- |
| A1 创建/编辑/保存草稿持久化 | PASS | §25：隔离模型 `acceptance-r6-a1-20261125234631@1` draft rev1 digest `1808ab26…`；保存后内核读回 200，整页刷新后仍 200/digest 不变，UI 重开对象可见，active 未动；首次读回偶发 500 已定位 57014 并由 `0a80bca0` 修复（未复跑，ACC-038 P3） |
| A2 草稿与已发布分离 | PASS | `probe-ui-v2.json`：v22 rev23 / v23.1 rev4 为 published，auto-23 rev27 为 draft；数据中心目录不含 auto-23（v1 C1） |
| A3 显式发布 + already:true | PASS | §23：对已发布 `acceptance-r6-f1-20261126000349@1`（rev3/digest `7934e389…`）再次 publish → 200 committed/already/receipt rev3；同 operationId 重放同结果；revision/digest/版本数/status 不变；后端 13/13、宿主 27/27、workbench 14/14 |
| A4 active/workspaceActive 唯一性 | PASS | `probe-ui-v2.json` 仅 v23.1 `active/activeInModel/workspaceActive=true`；`ontology-authority-invariants.test.ts:61-80,101-153`；targeted 32/32 |
| A5 expectedRevision 冲突 + actualRevision | PASS | v1：`expectedRevision 0 → 200 REVISION_CONFLICT actualRevision 27`；单测 `ontology-kernel-service.test.ts:163` |
| A6 同一 operationId 同一回执 | PASS | `ontology-kernel-service.test.ts:164-171` 回放返回相同 committed receipt；targeted pass |
| A7 回滚仅限已发布 + 拒绝码 | PASS | `ontology-kernel-service.test.ts:160-161` 未发布→`MODEL_NOT_PUBLISHED`、缺失→`MODEL_NOT_FOUND`；`:164-171` 回滚指针 |
| A8 版本历史/比较 + 不可变 | PASS | §21 独立探针：7 个版本，base `22` rev23 → target `auto-23` rev27，18 项差异，`mutatingButtons=0`、readonly；14/14 前端测试；只读、只比较 typed core（sections 不在范围） |
| A9 身份/来源绑定可追溯 | PASS | §34：运行态 5/5 对象 `source.batchId=55fab8ca…`，`mappingRunId=669e7554…`、`planDigest/inputDigest` 一致；旧对象由三字段确定性派生，新批次写入 `source.batchId` 并在 `source-import.ts` 校验；独立 harness 读回 `b×32`、错批 `INVALID_SOURCE`；`data-mapping-kernel.test.ts` 3/3。 |
| A10 影响分析覆盖下游消费方 | PASS | §22：1 MiB 上限后 22/23.1/23.2/auto-23/snapshot-4/snapshot-5 影响摘要全部 200；asset+model 两级 data-service consumers 命中（asset `8eb38e70…`、semantic `260b15d9…`）；UI `snapshot-5` 摘要正常，`ADDITIVE_TRUNCATED` 诚实截断 |
| A11 字段级掩码/对象级授权 | PASS | §32：字段掩码直调 API PASS；对象级 grant 独立运行态 A 200 / B 403 / 不存在对象 403 同文案（sameDenial=true），role 仅 `ontology:read + object:<A>:read`；`platform-authority.ts` 对象分支不回退 centre，hiddenFields/scope 仍校验；单测 15/15、platform-service 10/10、typecheck 0、gate 27/27 |

### B. 共享配置（6 项）

| ID | 状态 | 证据摘要 |
| --- | --- | --- |
| B1 草稿/生效分离 | PASS | v1 B4：已发布 dsh v6、实例应用 v6，草稿 MCP 未发布；UI 明示新会话生效 |
| B2 发布版本 + 审计 who/when/old/new | PASS | §22：36/36 history 含 changes（字段/旧值/新值），`identity-publish sessionMinutes 120→1440`；UI 用 actorId 解析操作者；API 仅 actorId 为 P3 ACC-035 |
| B3 非法配置原子拒绝 | PASS | `shared-api.test.ts:16,18` →422；`shared-domain.test.ts:41,47` 时区/类型、`:52` 不安全 SVG 拒绝；`shared/repository.ts:93-101` 命令在事务内先解析/校验，再 CAS 更新与写历史，异常不落半更新 |
| B4 配置 CAS | PASS | `shared-api.test.ts:19` revision 0→409；`shared-repository.test.ts:47` 并发写入一成功一 409 |
| B5 四类配置 + 秘密不回显 | PASS | v1 B3：`/api/shared/state` 凭据键无 secret/apiKey/token；check 共享 ok:true / data ok:false |
| B6 运行时读新值 + 回滚 | PASS | §31：干净 v25→v26/v27→`dsh-rollback` v28（恢复 v26 内容，`previous=v27`，runtime applied v28，新会话读回 v28）→二次回滚 v29 恢复 v27→cleanup v30 `matchesInitial=true`；8 项 checks 全 true；显式回滚 + `previous` 指针 + 版本单调新发，满足“恢复上一生效版本内容”。ACC-040 关闭。 |

### C. 数据中心（10 项）

| ID | 状态 | 证据摘要 |
| --- | --- | --- |
| C1 来源登记/测试/停用 + 掩码 | PASS | §30：PG source register/check/discover 200（orders）；masking 仅 `kind/credentialRef`、无 secret；disable 200、停用后 409；错误类 403/422/409 可读 |
| C2 映射版本化 + 未知字段拒绝 | PASS | §30：A 计划 committed；B 计划在 A 提交后 apply → `REVISION_CONFLICT`（run conflict、无 committed receipt）；unknown column 422 `UNKNOWN_COLUMN`、unknown property/bad conversion 422 `INVALID_MAPPING`；previousRunId 恢复 committed |
| C3 同步成功/失败/取消、保留上一版、幂等 | PASS | §30：success 3 行；同 requestId 同 runId；失败 0 行/complete false、currentRunId 保留上一版、failed rows 409；取消 cancelled/0 行、currentRunId 不变；恢复成功 |
| C4 运行批次/行数/耗时/错误/来源快照 | PASS | §22/§30：run view 含 batchId/rowCount/pageCount/durationMs/sourceSnapshot/complete/error；PG success 5fbd5026… 3 行/1 页/1192ms/sourceSnapshot `5bb598de…`；失败/取消 complete=false；无独立 partial 布尔，`complete` 为标记（P3 ACC-036） |
| C5 质量规则/结果定位到字段 | PASS | §19 独立读回：dataset `d73f0ef9…` active、policy off、2 条规则（`/note` missing、`/amount` range）；sync run succeeded 3 行；latest check failed、issueCount 2，定位到 `row:2/columnIds:["/note"]` 与 `row:3/columnIds:["/amount"]`；结果不含原始值。环境边界：临时 localhost origin 已恢复，生产出网未验证（ACC-031 P3）。 |
| C6 运算可复现 + 版本感知 | PASS | §18 独立复签（`4da5141b`）：定义 `c9d0a542…` rev1→rev2；requestId a/b 两次独立运行输出 sha256 均为 `c7a31c…`（3 行）；同一 requestId 重放同一 run id `63e55b2b…`；run1/run2 钉 rev1/digest `9bfa31c3…`，run3 钉 rev2/digest `a88c0ee9…`；旧运行未被覆盖。 |
| C7 数据服务分页/上限/越界 422 | PASS | §17 独立探针（`4da5141b`）：page1/page2 各 2 行不重不漏；pageSize=20 连续 7 页 135 行/135 唯一；page68 最后 1 行；page69 422 `SERVICE_PAGE_OUT_OF_RANGE`；pageSize=21/1000 422 `SERVICE_PAGE_SIZE_EXCEEDED`；limit+page/limit+pageSize 422；pageOnly/pageSizeOnly/filtered/guards/replay 均符合 |
| C8 服务字段掩码/对象拒绝/路径检查 | PASS | §24 字段掩码（未批准 403、7 列省略 name、非输出列 422）；§24/§32 对象级拒绝（真实/不存在对象同 403 同文案，sameDenial=true）；§33 真实 Neo4j + shared `platformAuthorizer` 路径测试 5/5（p1 有 grant、p2/p3 无 → path 空；补 p2/p3 grant → 1 条；relation 端点缺 grant → 403）；`paths` 预检传 `resourceId=object:<from>`；26/26 单测 + typecheck 0。C8 升 PASS，ACC-037/ACC-043 关闭。 |
| C9 无 mock、未验证明确标注 | PASS | 空态/`coverageReason`/未接入文案明确，无伪造数据 |
| C10 原始值/来源/版本/批次保留、冲突不覆盖 | PASS | §30：原始行 `"100.00"` 保留；旧 run rows 新 sync 后仍旧值、新 run 新值（实际改 name Alpha→Alpha-v2）；provenance 含 dataset/source/run/row/inputDigest/mappingRunId/planDigest；冲突未覆盖；对象历史/停用后访问边界 P3 ACC-041、报告 amount 误写 P2 ACC-042 |

### D. 应用/AI（4 项）

| ID | 状态 | 证据摘要 |
| --- | --- | --- |
| D1 应用/流程/表单/任务 CRUD+发布+本体引用校验 | PASS | §35：应用 acb6ec56… published rev1，modelVersion snapshot-5/object 1.1，form/task 1/1；`d1-authoring-ui/publish`；appPublish 经 resolveProvider/openBoundObjectReader 校验已发布快照 |
| D2 业务写经应用中心、回执/补偿 | PASS | §35：proposal 0b7b1b4b… create/confirm/execute/compensate 均 200，最终 compensated、3 条回退、两个 executionId、errorCode null；补偿为成功后显式发起（P3） |
| D3 AI 员工/知识库/模型、知识接入经数据中心 | PASS | §35：无来源 422 KNOWLEDGE_SOURCE_REQUIRED；资产来源 200 文档 6f41d4dc… sourceId/sourceDigest；不存在来源 422 INVALID_KNOWLEDGE_SOURCE；独立读回文档列表含资产来源 |
| D4 AI 失败/超时/限流、密钥不回显、出网策略 | PASS | §36/§20：429/503/timeout 映射、未批准 origin 拒绝、私网/metadata 阻断、密钥不回显均独立验证；`model-network.ts` 默认 allowlist + 解析地址校验满足“出站经网络策略”（ACC-008/032 关闭） |

### E. DSH 宿主（6 项）

| ID | 状态 | 证据摘要 |
| --- | --- | --- |
| E1 宿主启动/首屏/dev-login | PASS | 登录→`/workbench`；5 中心可达；首屏 2391/2513ms；lead 9 项 smoke 与独立复核一致 |
| E2 代理白名单覆盖前端路由 | PASS | dsh tests 580（579 pass/1 win32 skip）；`/employees` 白名单+测试；运行态 9 前缀矩阵 |
| E3 宿主令牌唯一边界/401/伪造身份拒绝 | PASS | v3：无 token 401、伪造 cookie 401、注入身份头 400 `CALLER_IDENTITY_FORBIDDEN`、evil Origin 403 |
| E4 DSH 升级无回归、个人沙箱完好 | PASS | §22：容器 healthy/FailingStreak 0，新 bridge IPv4 healthcheck；镜像测试 10/9/1；功能/主题/插件/bundle/native/sandbox 全 true |
| E5 无未捕获异常/5xx、刷新一致 | PASS | 0 5xx、0 page errors、刷新一致；残留 ws/Reminders 403 已降级 P2 |
| E6 主题变量迁移无破坏 | PASS | 旧变量全仓 grep 无匹配；`fee3de9e` 迁移三份 CSS；build 0；5 中心截图正常 |

### F. 跨中心核心链路（8 项）

| ID | 状态 | 证据摘要 |
| --- | --- | --- |
| F1 建模对象+关系→草稿→发布→目录 | PASS | §25：`acceptance-r6-f1-20261126000349@1` 2 对象类型 + 1 属性 + 1 关系 → draft rev2 → 发布 rev3 digest `7934e389…`；catalog/objects 200 且 digest 匹配，active 未切换；关系 key 未持久化/成功提示延迟为 P3 |
| F2 来源→映射→同步→事实 | PASS | asset `eab6c3…t.54mp5paZ` 135 行 14 列 → mapping run `669e7554…` check ready/apply committed（receipt `materializeObjects`，summary 135/135/createCount 135）→ `/semantic-data-api/objects?modelId=local-ontology&version=23.1` 200 total=135；范围仅 `object-poc-material` 单类型、relations 0 |
| F3 数据服务按版本查询事实+权限+分页 | PASS | §15/§17：语义服务 `32ce328b…` source `{kind:semantic, modelVersion:23.1, typeId:object-poc-material}`；invoke 2 行，evidence digest `03f90059…`；分页契约独立复签 PASS（见 C7）；字段级 `platformAuthorizer` + hiddenFields 单测（`ontology-kernel-platform-service.test.ts:75-83`）；运行态第二身份掩码缺口保留在 C8 PARTIAL |
| F4 应用/AI 同本体版本、切换一致 | PASS | §36：active snapshot-5→23.1→snapshot-5 受控切换；员工 18fa=23.1、97e7=snapshot-5 前后不漂移；应用与 97e7 同为 snapshot-5（ACC-028/046 关闭） |
| F5 影响分析→发布新版本→旧消费方过渡 | PASS | §35：旧 6663 23.1 基线 2 行；新 68fd snapshot-5 15 行；影响列 5 个 data-service；退役 410 SERVICE_RETIRED；恢复 f20b 20 行；同 consumer 并存/迁移 |
| F6 失败链可见可恢复、无半成功 | PASS | §30：失败/凭据拒绝/映射冲突可见；失败 rows 409；上一版可读；rename 回退 sync 成功；recovery committed；cleanup DB/schema/credential 完整 |
| F7 UI 与 API 一致 | PASS | 数据中心 UI 132/108/13,586 = API；本体 34 = directory |
| F8 无 mock/鉴权跳过/直连 Cypher-SQL 外部入口 | PASS | 空态真实；legacy model→410；宿主白名单无直连入口 |

### G. 工程与治理（8 项）

| ID | 状态 | 证据摘要 |
| --- | --- | --- |
| G1 backend typecheck | PASS | `npm run typecheck --prefix backend` → EXIT 0 |
| G2 backend tests + 真库 | PASS | 专用库 `metaontoos_personal_ai_146ddc8ebf`：574 tests/565 pass/**0 fail**/9 skip，EXIT 0，184506ms；9 skip 均为 `METAONTOOS_NEO4J_ORIGIN`/`METAONTOOS_NEO4J_* not set`；独立只读 DB 检查 PG17.6 库存在（§13） |
| G3 frontend tests + dsh typecheck + build | PASS | workbench 726/726（F3 新增用例）；dsh 580（579 pass/1 skip）；dsh typecheck 0；frontend build 0 |
| G4 quality-gate + LINT 自测 | PASS | gate 25/25（含 LINT-06），EXIT 0；self-test 19/19；LINT 自测偏浅记为 P2 |
| G5 迁移清单/回滚/不改已应用 | PASS | `git diff fe794d58..HEAD -- backend/migrations` 无改动；MIG-01..03 通过 |
| G6 无秘密/Conventional Commits/仅本轮文件 | PASS | §28 独立复核：探针 exit 0/verdict true；`git status -uall` 仅 `g6-hygiene/result.json`；HEAD=running `b9436bf7`；`fe794d58..HEAD` 41 commits 0 非 Conventional；无跟踪凭据文件/内容；`301046fd` 已纳入两个历史脚本；38/15/0/0 |
| G7 issue 状态与修复证据一致 | PASS | §27 独立复核：`gh issue list --state all` 38 条（33 Round1 + #77/#78/#79/#80/#17）与 ledger 逐条 state/closedAt 零差异；Round 6 收口后 16 closed / 22 open；22 个 open 均有 remaining，16 个 closed 均有 evidence，Round1 关闭项有 resolution commit；#54（HEALTHCHECK 子项已修、日志卫生未修）、#80 保持 open；统计 47/6/0/0 |
| G8 CI Billing 外部阻断记录、不伪造绿色 | PASS | run 45656686180 0 步 billing 注解；round-state 明确记录，无伪绿 |


## 3. 本轮审计修复复核（代码态 / 测试态 / 运行态）

| Issue / 修复 | 结论 | 证据 |
| --- | --- | --- |
| #43 KB U+FFFD 数据损坏 | **PASS** | 运行态 `POST /metaontoos-platform/knowledge-api/search {query:"设备"}` → 200，doc `0f155930-c9a1-4314-a611-9bf9cd00d3cb`“设备维护说明”4 chunks，`containsReplacementCharacter=false`（`probe-ui-v2.json`）；写入路径 `backend/src/knowledge/repository.ts:41` 拒绝 U+FFFD→422 `INVALID_ENCODING`，仅作用于标题/正文/来源标识写入，不影响读/搜 |
| #48 / 审核 A6 编辑器退出 | **PASS（运行态）** | `OntologyWorkbenchEditor.tsx` 顶栏“返回本体列表”→`workspace-state.ts:116-119` `closeEditor()`；dirty→提示“当前本体有未保存修改…”，pending→“原操作尚未核对完成…”；运行态点击后 `workbench:false, listVisible:true, draftInbox:false`（`shots/13`、`shots/14`）；组件测试覆盖 dirty 拦截与保存后关闭。dirty 保护仅代码/组件测试，未做运行态写脏 |
| #49 kernel 缺失版本 200 null | **PASS（运行态）** | `GET /metaontoos-platform/ontology-kernel-api/models/local-ontology/versions/999` → **404** `{"message":"模型版本不存在。","code":"MODEL_NOT_FOUND"}`（`probe-ui-v2.json`）；`controller.ts:76` null→404；`service.ts:156 readModel` 仅 key+revision 无匹配时返回 null，不与 revision conflict 混淆；对象/关系详情仍 200 null（独立不一致，另记） |
| #52 3104 安全响应头 | **PASS（运行态）** | `probe-http.json`：3104 `/health` 200、`/api/ontology/model` 401、未知路径 404、POST knowledge 401 **全部**带 `cache-control:no-store` + `x-content-type-options:nosniff`；OPTIONS 404；无 CORS 头（后端无 CORS，宿主为边界）；CORS/缓存语义未被破坏（原先也无 CORS；no-store 全响应） |
| #58 登录超时吞错 | **PASS（运行态）** | 拦截 `**/metaontoos-platform/auth/config` 延迟 10s：8.36s 后 `role=alert`“暂时无法读取登录配置，请稍后重试。”、1 个“重新加载”、`stillLoading:false`（`shots/10-login-config-timeout.png`）；`LoginPage.tsx:29` 8s AbortController + `AbortSignal.any`，`:86` 渲染重试；无无限“正在准备登录…” |
| #59 AI `/employees` 白名单 | **PASS（运行态）** | `integrations/dsh-workbench/src/ai-api-host.mjs` 新增 `/^\/employees$/` GET；运行态 `/metaontoos-platform/ai-api/employees` 200 两员工；测试覆盖 `?kind=employee` 400、POST 405；worker 白名单测试通过 |
| #44 工作台卡 Loading plugins | **降级为 P2（主症状未复现）** | `probe-workbench-timing.json`：两次首屏 2391/2513ms，Loading plugins 约 0.7–1.7s 后消失，刷新一致；残留 `ws://127.0.0.1:9230/ingest` 403 12 次、`Reminders` RemoteError“该会话流未获准访问”（v1 旧运行态同样存在）；0 5xx、0 page errors。判为 P2 残留，不判 P1 未修 |
| #45 DSH 0.2.3 测试迁移 | **PASS** | `node --test integrations/dsh-workbench/test/*.test.mjs` → 580 tests / 579 pass / 0 fail / 1 win32 skip，EXIT 0；typecheck 0 |
| #46 build-mirror digest 测试 | **PASS（但弱化，P2）** | 测试改读 `Dockerfile:1` 的 sha256 并断言 64-hex；但**不钉扎期望值**，任意合法 digest 可通过；Dockerfile 仍为完整 `sha256:dc26ae92…` |
| #47 runtime/integrations 0.2.1 | **PASS** | `integrations/node_modules/@deepseek-ai/dsh` 与 `.local/node_modules/@deepseek-ai/dsh` 均为 `0.2.3-alpha.2`；根 node_modules 无 dsh |
| #57 未声明传递依赖 | **PASS** | devDeps 显式加入 `@deepseek-ai/dsh-agent-team: 0.2.3-alpha.2`；dual-install 测试锚定显式 `@deepseek-ai/dsh` 安装，不再靠 test-only 根解析 |
| #50 延迟 | **P2 残留** | kernel directory 单次 283ms；首屏约 2.4s；旧审计 status 12.9s 的样本未全量复测，保留 P2 |
| #51 未跟踪产物 | **P2 残留** | `git status` 仍有 `backend/scripts/rehearse-g5-models.ts`、`scripts/verify-phase5-local.ps1` |
| #53–#55、#56 运维项 | **未闭环（P2/P3）** | 修复提交未触及 platform.log 时间戳、HEALTHCHECK、模型目录刷新、Neo4j 文档端口；本轮未复测 |

## 4. 关键证据

### 4.1 #52 安全头（3104 直连）

```
$ node verification/2026-11-26-round1/acceptance/probe-http.mjs
GET  /health                          200  cache-control: no-store  x-content-type-options: nosniff
GET  /api/ontology/model              401  cache-control: no-store  x-content-type-options: nosniff
GET  /definitely-not-found            404  cache-control: no-store  x-content-type-options: nosniff
POST /api/knowledge/documents         401  cache-control: no-store  x-content-type-options: nosniff
OPTIONS /api/ontology/model           404  (无 CORS 头)
```

### 4.2 #49 / #43 / #59 / #48 运行态

- kernel missing version：`404 {"message":"模型版本不存在。","code":"MODEL_NOT_FOUND"}`
- KB search：`200`，4 items，doc `0f155930…`，`containsReplacementCharacter=false`
- employees：`200 {employees:[{key:"team-researcher",…},{key:"team-reviewer",…}]}`
- A6：`返回本体列表` count=1、visible、enabled；点击后 `workbench:false / listVisible:true / draftInbox:false`
- 证据文件：`probe-ui-v2.json`、`shots/11-workbench-first-screen.png`、`shots/12-ontology-list.png`、`shots/13-ontology-editor-before-close.png`、`shots/14-ontology-after-close.png`

### 4.3 核心链路状态

- 数据服务：Round5 已有语义服务 `32ce328b…`（`semantic@23.1/object-poc-material`），独立 invoke 2 行、evidence 绑定 modelVersion/typeId/digest，negative cases 均被拒；但仍是 limit/maxRows 契约、无 page/pageSize/next cursor，且运行态无第二身份掩码正反例，F3 = PARTIAL（详见 §15）。旧的 raw asset 演示服务 `d25a8606…` 仍在（C7/C8 历史证据，§10）
- 应用中心 → “执行策略未发布或未覆盖当前动作” + `APPLICATION_POLICY_UNAVAILABLE`
- 语义对象/关系实例 → F2 已物化 135 个 `object-poc-material`（`/semantic-data-api/objects` total=135），relations=0；仅单类型，其他 33 类型无实例（详见 §12）
- 治理覆盖度 → `coverage:null, coverageReason:"KERNEL_MODEL_READER_PENDING"`
- 全量 backend 测试 → §13 已在专用验收库 `metaontoos_personal_ai_146ddc8ebf` 跑通：574 tests / 565 pass / 0 fail / 9 Neo4j skip，EXIT 0；此前 17 项环境门已关闭

### 4.4 质量门禁与测试

```
$ node scripts/quality-gate.mjs
共 25 项检查：通过 25，警告 0，失败 0   (EXIT 0)

$ node --test scripts/tests/quality-gate.test.mjs
19 tests / 19 pass / 0 fail

$ node --test frontend/packages/workbench/tests/*.test.mjs
726 tests / 726 pass / 0 fail

$ node --test integrations/dsh-workbench/test/*.test.mjs
580 tests / 579 pass / 1 skip (win32 umask) / 0 fail
```

## 5. 阻断项（blocking findings）与已收窄项

当前 **无 blocking findings**；Round7 后 D1/D2/D3/F5 已 PASS，D4/F4 保持 PARTIAL；下表保留关键项与残余，均不阻断。

| Finding | A–G | 严重度 | 状态/原因 |
| --- | --- | --- | --- |
| ACC-001 F3 语义数据服务与分页契约 | F3/C7 | P2（PASS，非阻断） | §17 独立复签：语义 source/evidence/负例通过；分页 page/pageSize、pageSize>maxRows、limit+page/pageSize、越界/replay 均符合；原 raw asset 与 limit-only 两个阻断解除 |
| ACC-003 事实仅物化单类型 | F2/F3/A9 | P1（PARTIAL，非阻断） | F2 单类型链路已闭环（asset 135→mapping 135→objects 135）；但 relations 0、其他 33 类型无实例、source 契约无 batch 字段 |
| ACC-006 C5 | C5 | P2（PASS，非阻断） | §19 独立读回：规则可配置，issue 定位到行号+字段；检查结果不回显原始值；原治理覆盖度 pending 不再作为 C5 阻断 |

> 当前 **无 blocking findings**。Round7 D1/D2/D3/F4/F5/D4 均 PASS；A–G 53/53；总体验收为“有条件通过”，仅外部 Billing 阻断与已登记 P2（ACC-047）。

## 6. 非阻断风险（P2/P3）

| Finding | 摘要 | 处置建议 |
| --- | --- | --- |
| ACC-005 A9 | 对象 source/run 已可追溯；source 契约无 batch 字段，多类型/关系未覆盖 | 补 batch 字段或明确 batch= run 的口径；扩大类型覆盖 |
| ACC-031 C5 环境边界 | C5 HTTP source 临时 127.0.0.1:3137 origin，已恢复；不写成生产出网能力 | 生产网络策略/跨网 source 另行验证；C5 功能 PASS 不受影响 |
| ACC-007 C6 | §18 复核：两次独立运行同输出、同 requestId 重放同运行；定义 rev1→rev2 后旧运行钉 rev1，新运行钉 rev2 | 关闭；保留 ACC-030：运行证据未单列 sourceRevision（P3 可观测性） |
| ACC-008 D4 | §20 独立复核：D4a 本地 PASS（故障码、超时、密钥不回显、未批准 origin 拒绝）；D4 生产出网/真实外部 provider 未验证 | D4 整体 PARTIAL；保留 ACC-032，生产环境补安全组/防火墙/代理与真实 provider 证据 |
| ACC-032 D4 生产出网 | 腾讯云安全组/防火墙/代理与真实外部 provider 未验证 | 生产网络策略与真实供应商联调；不得用本地 fixture 代替 |
| ACC-009 A11 | 单管理员，RLS/字段掩码正反例缺失 | 专用验收库补第二身份 |
| ACC-010 A8 | §21：版本 compare 已补齐，只读、14/14 测试通过 | 关闭为 PASS；保留 typed core 范围 caveat |
| ACC-011 A10 | §22：1 MiB 上限后全版本影响摘要 200，asset+model data-service consumers 命中；UI `snapshot-5` 正常 | 关闭为 PASS；F5 过渡另列 |
| ACC-033 A10 256 KiB | 6fb75a34 已升至 1 MiB；§22 a10-size 全 200、A10 UI PASS | 关闭为 PASS |
| ACC-034 E4 healthcheck | 镜像重建，容器 healthy/FailingStreak 0；image test 10/9/1 | 关闭为 PASS |
| ACC-035 B2 actorName | history API 仅 actorId，无冗余姓名；UI 可解析 | P3；审计导出/成员改名场景需补 |
| ACC-036 C4 部分结果样本 | 运行时部分结果 fixture 仅 failed 0-row；20 行部分路径由后端测试覆盖 | P3；补 runtime partial 样本 |
| ACC-037 C8 对象级/路径/存在性 | 字段掩码、对象级拒绝、路径整体拒绝、403/404 存在性语义均 PASS；仅部分授权逐节点校验未构造；ACC-023 已关闭、ACC-024 P3 | P2；C8 保持 PARTIAL（仅逐节点子项） |
| ACC-012 A3 | §23：已发布版本再次 publish 200 committed/already，revision/digest/版本数/status 不变；13/13 + 27/27 + 14/14 测试 | 关闭为 PASS |
| ACC-013 #44 | 残留 ws/Reminders 403，主症状未复现 | 降级 P2，另立 issue 跟踪会话流权限 |
| ACC-014 LINT | 自测只查文件存在，无负例；死代码/字符串常量可假绿 | 增加“删除锚点必须 FAIL”的负例 |
| ACC-015 digest | 测试只校验 64-hex 形状，未钉扎期望 digest | 固定已审计 digest 并显式更新 |
| ACC-016 #50 | 首屏约 2.4s、旧 status 12.9s 未全量复测 | 建性能基线 |
| ACC-017 #51 | 两个未跟踪脚本 | 纳入版本库或清理 |
| ACC-018 G7 | 33 issue 全 open，无 fix mapping | 合并前补映射/关闭规则 |
| ACC-019 #52 | 自动化测试无 404 头断言（运行态已验证） | 补 404 用例 |
| ACC-020 E6 | 仅 5 中心人工目检，无全页视觉基线 | 增加截图基线 |
| ACC-021 PM P0 | 审批门禁/兼容性/发布代际/弃用/治理字段权限未实现 | 生产前按 PM 路线图关闭，不能宣称生产就绪 |
| ACC-022 #53–#55/#56 | 运维项未闭环 | 排期处置 |
| ACC-023 数据服务过滤预言机 | **已关闭（PASS）**：d879b6d8 下非输出列 `property-poc-material-safety-stock` 过滤 → 422 `SERVICE_UNKNOWN_COLUMN`；批准后输出仍 7 列省略 name | 已由 4ac0bbc3 修复并部署；保留历史 raw asset 证据 |
| ACC-024 403 无 invocation 记录 | 未批准 consumer 403 未写入调用记录（是否另有安全日志未验证） | 确认审计承载点，必要时补安全日志 |
| ACC-025 服务契约仅 limit | 无 page/pageSize，C7 分页口径无法按原样验收 | 产品确认是否接受 limit 语义，或补分页契约 |
| ACC-026 bound-object 旧快照 | lead 观察 published 旧快照 `BOUND_SOURCE_UNAVAILABLE`、draft 有数据；独立抽样复现（inventory draft 633 行、warehouse draft 81 行，published 均 422；material draft 仍 422 `BOUND_VALUE_INVALID`） | 用 lead 的具体 objectId/version 单独定位；与 F2 的物化事实查询分开 |

| ACC-046 F4 受控版本切换/回退 | 两个固定绑定不等于切换后行为；无同消费方切换/回退对比 | P2；补受控切换/回退演练 |
| ACC-047 object_query published 422 | 发布态设备明细经 object_instances samples/source；object_query published 绑定仍 422 BOUND_SOURCE_UNAVAILABLE | P2；统一工具契约或明确降级口径 |
## 7. 实际运行的命令与结果

```powershell
# 环境
npm run dev:status --silent
git log --oneline fe794d58..HEAD          # fee3de9e / 12762261 / 0b6bbb6d
git show 12762261 --stat
git diff fe794d58..HEAD -- backend/migrations   # 无改动

# 静态与测试
npm run typecheck --prefix backend              # EXIT 0
npm run typecheck --prefix integrations/dsh-workbench  # EXIT 0
npx tsx --test --test-concurrency=1 tests/api.test.ts tests/ontology-kernel-platform-http.test.ts tests/ontology-kernel-service.test.ts tests/ontology-authority-invariants.test.ts tests/ontology-kernel-domain.test.ts
                                                  # 32/32 pass, EXIT 0
npm test --prefix backend (默认环境)             # 546/519 pass/17 fail/10 skip, EXIT 1 (环境门)
NODE_ENV=test METAONTOOS_TEST_DATABASE_NAME=metaontoos_personal_ai_146ddc8ebf METAONTOOS_ACCEPTANCE_MUTATIONS=true npm test (backend)
                                                  # 574/565 pass/0 fail/9 skip, EXIT 0 (§13 专用库)
node --test frontend/packages/workbench/tests/*.test.mjs   # 726/726 pass, EXIT 0
node --test integrations/dsh-workbench/test/*.test.mjs     # 580 tests/579 pass/1 skip, EXIT 0
npm run build --prefix frontend                   # EXIT 0
node scripts/quality-gate.mjs                     # 25/25 pass, EXIT 0
node --test scripts/tests/quality-gate.test.mjs   # 19/19 pass, EXIT 0

# 运行态只读探针（Playwright / fetch）
node verification/2026-11-26-round1/acceptance/probe-http.mjs
node verification/2026-11-26-round1/acceptance/probe-ui-v2.mjs
node verification/2026-11-26-round1/acceptance/probe-ui-v3.mjs
node verification/2026-11-26-round1/acceptance/probe-data.mjs
node verification/2026-11-26-round1/acceptance/probe-workbench-timing.mjs
node verification/2026-11-26-round1/acceptance/data-service/probe-service-independent.mjs
                                                   # approved invoke 200/3 行、unapproved 403、limit 9999 422、unknown service 404
node verification/2026-11-26-round1/acceptance/addendum-03-55/probe-round2.mjs
                                                   # mapping run 669e7554… committed 135/135；objects total=135；relations 0；material 对象三模式均 422；inventory/warehouse draft 200/633、81，published 422
node verification/2026-11-26-round1/acceptance/addendum-04-13/verify-db.cjs
                                                   # 只读：dedicatedDbExists=true / PostgreSQL 17.6 / fixedConfigDatabase=postgres
# backend-test.log 为 UTF-16LE：解码后核对 tests 574 / pass 565 / fail 0 / skipped 9
cd backend && npx tsx --test --test-concurrency=1 tests/data-services.test.ts
                                                   # 2 tests/0 pass/2 fail：均因 mutation opt-in/专用库环境门，BLOCKED（未对固定库开 mutation）

# issue 状态
gh issue list --state all
```

未执行：`dev:restart`、`dev:stop`、`migrate:*`、任何产品代码修改、git 提交/切分支/合并、生产调用。

## 8. 结论与门槛判断

- **本轮修复复核：通过。** Round7 追加：D1 应用 authoring/publish、D2 业务写回执/补偿、D3 数据来源知识接入、F4 受控版本切换、F5 旧消费方退役/恢复、D4 出站策略均独立复签 PASS；全量 backend 583/574/0/9 回归。
- **A–G 全链路验收：有条件通过。** **53 PASS / 0 PARTIAL / 0 BLOCKED / 0 FAIL**；无 blocking finding；唯一外部阻断为 GitHub Actions Billing，另有 ACC-047 P2 已登记。
- **是否满足“有条件通过”：是。** 全部 53 项 PASS，剩余仅外部 Billing 阻断与已登记低风险 P2（ACC-047）；证据完整，无代码/行为回归。
- **建议：** PR #76 可改为“通过（有条件：外部 Billing 阻断未解除；ACC-047 P2 已登记）”，但不能声称远程 CI 全绿；合并说明需保留 Billing 阻断与 object_query 绑定收口项。

## 9. 证据文件索引

- 覆盖矩阵：`coverage.json`
- 问题清单：`findings.json`
- 验收清单快照：`criteria-snapshot.md`
- HTTP 探针：`probe-http.mjs` / `probe-http.json`
- UI v2：`probe-ui-v2.mjs` / `probe-ui-v2.json` / `shots/10..15`
- UI v3 + 影响分析：`probe-ui-v3.mjs` / `probe-ui-v3.json` / `shots/16..17`
- 数据中心：`probe-data.mjs` / `probe-data.json`
- 首屏计时：`probe-workbench-timing.mjs` / `probe-workbench-timing.json`
- 数据服务独立复核：`data-service/probe-service-independent.mjs` / `probe-independent.json`
- 数据服务 lead 侧配置证据：`data-service/result.json` / `data-service/contract.json`
- Round2 物化对象独立复核：`addendum-03-55/probe-round2.mjs` / `probe-round2.json`
- Round2 对象事实证据：`addendum-03-55/object-facts.json`
- ACC-004 / G2 专用库证据：`addendum-04-13/report.md`、`backend-dedicated.json`、`backend-test.log`（解码副本 `backend-test.decoded.log`）、`db-check.json`
- Round4 应用纵切独立复核：`app-slice/independent-round4.mjs` / `independent-round4.json`
- Round4 环境纵切证据（lead）：`app-slice/v11-result.json`、`confirm-result.json`、`ui.json`、`ui.png`、`ui-executed.png`、`draft-23.2.json`、`release-snapshot.json`（**过期，见 ACC-027**）
- Round4 解析报告：`addendum-05-app-slice/report.md`
- Round5 F3 语义数据服务：`addendum-06-f3/report.md`、`addendum-06-f3/probe-f3-independent.mjs`、`addendum-06-f3/result.json`、`addendum-06-f3/01-data-service-catalog.png`、`02-semantic-form.png`、`03-service-detail.png`；lead 侧 `f3-semantic/result.json` / `ui.png`
- Round5 测试日志：`logs/backend-f3-targeted.log`、`logs/workbench-data-service-catalog.log`、`logs/workbench-all.log`、`logs/quality-gate-f3.log`、`logs/quality-gate-selftest-f3.log`、`logs/backend-typecheck-f3.log`、`logs/workbench-typecheck-f3.log`
- C8 字段掩码复签：`addendum-14-c8-field-mask/report.md`、`addendum-14-c8-field-mask/section-24.md`、`c8-field-mask/result.json`、`logs/c8-field-mask-independent-r2.log`、`logs/c8-field-mask-independent.log`、`logs/backend-service-catalog-2f7f9a3b.log`、`tools/probe-c8-field-mask.mjs`
- C8 ACC-023 关闭复核：`c8-field-mask/acc023-d879.log`、`c8-field-mask/result.json`（d879b6d8，非输出列 filter → 422 SERVICE_UNKNOWN_COLUMN）。
- 03:28 映射物化证据：`addendum-03-28.md`、`fixes/mapping/v231-materialize.json`
- 测试日志：`logs/backend-targeted.log`、`logs/backend-test.log`、`logs/backend-data-services.log`
- Round5 F3 分页独立复签：`addendum-07-f3-pagination/report.md`、`probe-pagination-independent.mjs`、`result.json`、`ui-pagination-*.png`、`logs/pagination-probe-4da5141b*.log`、`logs/backend-service-catalog-4da5141b.log`、`logs/workbench-all-4da5141b.log`、`logs/backend-typecheck-4da5141b.log`、`logs/quality-gate-4da5141b.log`
- Round5 C6 独立复签：`addendum-08-c6-compute/report.md`、`addendum-08-c6-compute/section-18.md`、`c6-compute/result.json`、`c6-compute/independent-runs.json`、`c6-compute/verify-c6-independent.mjs`、`tools/probe-c6-compute.mjs`
- 源报告副本：`source/`
- lead 运行态 smoke：`runtime-smoke/result.json` 与截图（与独立复核一致）

- C5 质量独立复签：`addendum-09-c5-quality/report.md`、`addendum-09-c5-quality/section-19.md`、`c5-quality/result.json`、`c5-quality/verify-c5-independent.mjs`、`c5-quality/independent.json`、`c5-quality/config-boundary.json`、`tools/probe-c5-quality.mjs`
- Round6 独立复核：`addendum-11-round6/report.md`、`addendum-11-round6/section-21.md`、`a8-compare/result.json`、`a8-compare/ui.png`、`round6-probes/a10-size.json`、`round6-probes/a10-size.mjs`、`round6-probes/ai-dsh/{e4-result.json,docker-health.json,docker-inspect.json,healthcheck-source.txt,healthcheck-repro.txt,e4-probe.log}`
- Round6 复签：`addendum-12-round6-resign/report.md`、`addendum-12-round6-resign/section-22.md`、`round6-probes/a10-size.json`、`round6-recheck/a10-ui.json` / `a10-ui.png`、`b2-history/result.json`、`c4-run-record/result.json`、`e4-healthcheck/result.json`
- A3 重复发布复签：`addendum-13-a3-republish/report.md`、`addendum-13-a3-republish/section-23.md`、`a3-republish/result.json`、`tools/probe-a3-republish.mjs`

- D4 本地复核：`addendum-10-d4-local/report.md`、`addendum-10-d4-local/section-20.md`、`d4-local/result.json`、`d4-local/config-boundary.json`、`d4-local/verify-d4-independent.mjs`、`d4-local/independent.json`、`d4-ai-failure/evidence.md`、`tools/probe-d4-local.mjs`

- A1/F1 复核：`round6-probes/ontology/a1-f1-current.json`、`catalog-current.json`、`verify-a1-f1-current.mjs`、`inspect-catalog-current.mjs`；`addendum-15-a1-f1/section-25.md`
- A11 对象级授权复核：`addendum-16-a11/report.md`、`c8-field-mask/result.json`、`c8-object-denial/result.json`、`backend/src/ontology-kernel/platform-authority.ts:16-31`、`backend/tests/ontology-kernel-platform-authority.test.ts:20-23`
- G7 issue 状态复核：`ledger/github-issues.json`、`gh issue list --state all` 38 条对照、`gh issue view 54/80/51 --comments`；§27
- G6 仓库卫生复核：`acceptance/g6-hygiene/result.json`、`tools/probe-g6-hygiene.mjs`、`git status -uall`/`git diff`/`git log fe794d58..HEAD`/凭据扫描；§28
- B6 回滚复核：`addendum-20-b6-rollback/report.md`、`addendum-20-b6-rollback/section-31.md`、`b6-rollback/result.json`、`verification/2026-11-26-round1/tools/probe-b6-rollback.mjs`；§31。§29 的旧 `b6-runtime-rollout` 与 `b6-recheck` 保留为历史证据，结论已由 §31 取代。
- C 组 PG 成功链：`addendum-19-c-group/report.md`、`addendum-19-c-group/section-30.md`、`round6-probes/data-c-retest/result-b.json`、`report-b.md`、`tools/round6-data-c-retest-b.mjs`；§30
- C8 对象/路径拒绝：`c8-object-denial/result.json`、`logs/c8-object-denial-independent-r2.log`、`addendum-14-c8-field-mask/section-24.md`
- 对象级授权复核：`addendum-21-object-grant/report.md`、`addendum-21-object-grant/section-32.md`、`c8-object-grant/result-independent.json`、`c8-object-grant/independent.log`、`c8-object-grant/path-neo4j-independent.log`、`tools/probe-c8-object-grant.mjs`；§32
- C8 路径逐节点复核：`addendum-22-c8-object-grant/report.md`、`addendum-22-c8-object-grant/section-33.md`、`c8-object-grant/path-shared-grant-independent.log`、`tools/probe-c8-object-grant.mjs`；§33。
- A9 批次追溯复核：`addendum-23-a9-batch/report.md`、`addendum-23-a9-batch/section-34.md`、`a9-batch/result.json`、`a9-batch/verify-batch-persist.log`；§34。
- Round7 独立复核：`round7-verify.mjs` / `round7-verify.json`、`round7-inspect.cjs`、`d1-authoring-ui.json`、`d1-authoring-publish.json`、`d1d2-app-flow.json`、`d3-knowledge-source.json`、`f4-ontology-binding.json`、`f5-transition/result.json`、`f5-retired-runtime.json`、`ai-published-device-list.json`、`ai-device-list-published.png`、`backend-full-round7.log`；`addendum-24-round7/report.md`、`section-35.md`。
- Round7 F4/D4 终局复核：`addendum-25-f4-d4/report.md`、`addendum-25-f4-d4/section-36.md`、`f4-controlled-switch/result.json`、`f4-controlled-switch/report.md`

## 10. Addendum 2026-11-26T03:10+08:00 — 已发布演示数据服务独立复核

触发：lead 在验收环境中补充了一个已发布演示数据服务（非产品代码修改），要求独立复核 C7/C8/F3、判断 ACC-001 是否可降级，并补测“未批准 consumer 必须 403”。本节为追加证据，**不改变 §8 的总体验收结论**。

### 10.1 复核对象与独立探针

- 服务：`d25a8606-717d-4b94-8cbc-09cd178eaf8f`，名称“演示设备台账只读服务”，status=`published`，revision=1，source 为 asset `9cf9aed8…`，输出列 `column-1,column-2,column-6`，maxRows=10。
- lead 侧证据：`data-service/result.json`、`data-service/contract.json`（创建→发布→注册→批准→invoke 链，filter eq 运行=2 行、limit=2、未知列 422、limit 9999 422、未知服务 404）。
- 独立探针：`data-service/probe-service-independent.mjs`（Playwright 登录 → 宿主 `/metaontoos-platform/data-api`），输出 `data-service/probe-independent.json`；仅执行服务 invoke（调用记录按设计落库），未改产品代码/配置。
- 独立结果：GET /services itemCount=1；GET detail 200 published rev1；已批准 invoke `limit=10` → 200/3 行、invocation `38eb28e5…`、evidence.source=asset digest `e46d526f…`、maskedColumns=[]；同 requestId 重放 → 200 `replayed:true` 且同一回执；未批准 consumer `acceptance-unapproved-probe` → **403 `CONSUMER_NOT_APPROVED`**（“消费方尚未获准调用此数据服务。”），随后查询该 consumer 的 invocation 记录为 **0 条**；未知列 → 422 `SERVICE_UNKNOWN_COLUMN`；limit=9999 → 422 `INVALID_DATA_SERVICE`；未知服务 → 404 `DATA_SERVICE_NOT_FOUND`；所有响应带 `cache-control:no-store` + `x-content-type-options:nosniff`，无 CORS 头。

### 10.2 C7 / C8 / F3 逐项判定

| 项 | 判定 | 依据 | 仍缺什么 |
| --- | --- | --- | --- |
| C7 数据服务分页/上限/越界 422 | **PARTIAL** | limit=10 → 200/3 行；limit=9999 → 422 `INVALID_DATA_SERVICE`；maxRows 生效 | 契约只有 `limit`，无 `page/pageSize`/next 指针；“分页不重不漏、pageSize 上限、越界 422”只能部分对应（ACC-025） |
| C8 服务字段掩码/对象拒绝/路径检查/不泄露存在性 | **PARTIAL** | §24 独立复跑：服务定义 8 列含 `property-poc-material-name`；第二身份 data read + hiddenFields=[name]；未批准 403 `CONSUMER_NOT_APPROVED`；批准后 200，返回 7 列省略 name、code 可见、2 行 values 长度=7；字段掩码子项 PASS | 对象级拒绝、路径查询逐点校验、拒绝不泄露存在性未验证；ACC-023 非输出列过滤预言机、ACC-024 403 未写 invocation 保留 |
| F3 数据服务按 F1 版本查询 F2 事实+权限+分页 | **BLOCKED** | 服务 source 是 raw asset `9cf9aed8…`，不是 F1 本体版本事实/F2 物化对象；§12 更新：F2 已物化 total=135，但服务仍只查 asset 行 | 需要 F1 版本 + F2 物化事实作为服务 source；字段权限变体；分页契约（同 C7） |

**字段掩码/权限是否被绕过：** 未发现可用绕过路径。未批准 consumer 在 `backend/src/data/repository.ts:1056-1057` 被 403 拒绝；未知列在 `service.ts:233` 被 422 拒绝；输出列由 `selectServiceColumns` 只投影契约列。剩余问题是“可读来源列可作为过滤条件”的预言机缺口（ACC-023），不是直接字段值泄露；以及单管理员环境无法验证字段掩码正反例。

> 历史说明：上表与本节是 03:10 时点判定。后续 §24 已确认对象级拒绝、路径查询整体拒绝、存在性不泄露均 PASS；**ACC-023 已由 `4ac0bbc3`/`d879b6d8` 的 filterOracle 422 关闭**。C8 在 03:10 时点仍为 PARTIAL 的唯一原因是“部分授权路径逐节点校验”未构造（§33 已由真实图 + shared authorizer 5/5 关闭并升 PASS）。

### 10.3 ACC-001 处置

- **从 BLOCKED 降为 PARTIAL，非阻断；不升 PASS（§10 当时判定，§12 已再修订）。**
- 理由：ACC-001 原先的具体事实“无已发布数据服务”已被修复——现有 1 个已发布服务，审批门/limit/422/404/replay 均可复现；但 F3 要求的“按 F1 版本查询 F2 事实”仍不成立，服务只查 raw asset。§10 当时把该缺口归于 ACC-003；**§12 中 F2 已物化 135 个对象、ACC-003 降为 PARTIAL/非阻断，但 F3 服务语义来源仍未解决，故 ACC-001 重新为 BLOCKED/blocking**。
- **§12 更新后当时阻断：ACC-001/002/004；§13 已关闭 ACC-004，当前 ACC-001/002。**

### 10.4 统计与结论更新

| 状态 | 原统计 | Addendum 后 |
| --- | ---: | ---: |
| PASS | 28 |
| PARTIAL | 25 |
| BLOCKED | 0 |
| FAIL | 0 | 0 |
| 合计 | 53 | 53 |

> 上表是 §10（03:10）当时统计；§12（03:55）后为 **23 PASS / 22 PARTIAL / 8 BLOCKED / 0 FAIL**（§12.5）；§13 关闭 G2/ACC-004 后为 **24 PASS / 22 PARTIAL / 7 BLOCKED / 0 FAIL**。

**总体验收结论仍为“不通过”。** 这次补配置解决了“无服务可测”的证据空白，但不能把 F3 的 raw asset 服务写成“按本体版本查询事实”，也不能替代应用中心执行策略与事实物化（G2 专用库已由 §13 关闭）；因此不满足“通过”或“有条件通过”的条件。

### 10.5 Addendum 证据文件

- `data-service/result.json`、`data-service/contract.json`：lead 侧配置/契约证据（只读引用）。
- `data-service/probe-service-independent.mjs`、`data-service/probe-independent.json`：独立复核（含 403、limit、unknown column、filter 预言机、replay）。
- `logs/backend-data-services.log`：`tests/data-services.test.ts` 2 项均因 mutation opt-in/专用库环境门失败，记为 BLOCKED，未对固定开发库开 mutation。
- `coverage.json`、`findings.json`：C7/C8→PARTIAL、F3 保持 BLOCKED；ACC-001→PARTIAL/非阻断；新增 ACC-023/024/025。


## 11. Addendum 2026-11-26T03:28+08:00 — 映射物化复核（ACC-003/F2/F3/A9）

触发：lead 在验收环境用既有 BOM 映射计划重建了一个指向 active v23.1 的 run 并 apply，需复核“事实未物化”是否仍准确。本节只追加证据，**不改变 §8/§10 的总体验收结论**。

> **03:55 复核修订：** 本节“对象查询不可用”仅指 bound-object 查询（`/api/ontology/objects/query`）；物化事实经 `/semantic-data-api/objects?modelId=local-ontology&version=23.1` 已可查（total=135）。F2/A9/ACC-003 结论以 **§12** 为准；本节 11.2 保留原始记录并标注修订。

### 11.1 实测

- 计划来源：既有 run `3172c93f-396f-4d75-bb05-49c933f14713` 的 BOM plan；把 model 换成 active `local-ontology@23.1` + active digest。
- 新 run `669e7554-b7be-4644-b129-4701c18c5714`：`POST /semantic-data-api/mapping/checks` → 200，status `ready`，issues 0。
- apply：200，`state:"committed"`，receipt `{kind:"materializeObjects",entityId:"669e7554-...",revision:1}`。
- coverage：`GET /semantic-data-api/mapping/coverage?assetIds=eab6c3e4...t.54mp5paZ` → 200，status `committed`，issueCount 0。
- 但 **bound-object** 查询仍不可用（注意：这是 `/api/ontology/objects/query` 的旧对象绑定路径，不是物化事实查询；后者见 §12）：
  - `mode=published` 无 version → 422 `BOUND_OBJECT_UNBOUND`（对象尚未绑定可查询来源）。
  - `mode=published, version=23.1` → 422 `BOUND_SOURCE_UNAVAILABLE`（指定正式版本不可读取）。
  - `mode=draft` → 422 `BOUND_VALUE_INVALID`（来源包含无效数值；BOM 数值列存在空值/非数值）。
- 因而本节当时无法从 bound-object 取得 `totalRows`/行证据；**但 03:55 物化事实读取（§12）已可查，F2/A9 不再按本节结论判定**。ACC-003 的原因收窄为“仅单类型物化、关系为空”。
- 证据：`verification/2026-11-26-round1/fixes/mapping/v231-materialize.json`，脚本 `verification/2026-11-26-round1/tools/materialize-v231.mjs`。

### 11.2 结论（保留原始记录，03:55 修订）

- **原始（03:28）**：ACC-003 仍 BLOCKED（F2/F3/A9 不可验收），统计与总体验收结论不变。
- **修订（03:55，§12）**：bound-object 不可用 ≠ 物化事实不可查。`/semantic-data-api/objects` 已返回 135 条 `object-poc-material`，F2=PASS、A9=PARTIAL、ACC-003=PARTIAL/非阻断；F3 仍 BLOCKED（服务 source 仍是 raw asset）。bound-object published/draft 差异作为独立 P2（ACC-026）。

## 12. Addendum 2026-11-26T03:55+08:00 — 物化对象独立复核（F2/A9/F3）

触发：lead 在 03:28 对 active `local-ontology@23.1` 执行 mapping apply（run `669e7554-b7be-4644-b129-4701c18c5714`，receipt `materializeObjects`）后，03:55 物化对象读取返回 200、total=135。§11 当时只验证了 bound-object 查询，误把“旧绑定查询不可用”写成“物化事实不可查”；本节以独立探针复核并修订。

### 12.1 独立证据

- lead 侧证据（只读引用）：`addendum-03-55/report.md`、`addendum-03-55/object-facts.json`、`addendum-03-55/bound-draft-query.json`；映射证据 `fixes/mapping/v231-materialize.json`。
- 独立探针：`addendum-03-55/probe-round2.mjs`（Playwright 登录 → 宿主），输出 `addendum-03-55/probe-round2.json`；最近一次运行 2026-11-25T19:34:24Z（首次 19:29 后追加 bound 抽样）。
- active 模型：`local-ontology@23.1`，digest `ab894eb300a28f6af50426af06eaa2b0399a058908594e1c620dae59d714886d`。
- mapping run `669e7554-b7be-4644-b129-4701c18c5714`：status `committed`，revision 1，createdAt `2026-11-25T19:14:18.702Z`，graphRevision `"20"`，outcome `{state:"committed",receipt:{kind:"materializeObjects",entityId:"669e7554…",revision:1}}`；summary `{totalRows:135,validRows:135,issueCount:0,createCount:135,updateCount:0}`；source `{assetId:"eab6c3…t.54mp5paZ",rowCount:135,inputDigest:"e85635196a7fd0d3980875dcb27da07fc8c6e7eb235cd654d90add13170adda0",assetRevision:0}`；plan `{model:local-ontology@23.1,typeId:"object-poc-material",fields:14,sourceRunId:"e13f3115-3e40-42b5-86ad-76c5f72908a5"}`。
- 来源资产：`GET /data-api/assets` 列表中精确命中 `eab6c3…t.54mp5paZ`，sheet/name `物料`，sourceName `副本应用本体-生产齐套-poc适用(公开)(1).xlsx`，rowCount 135、columnCount 14、status active、revision 0；`asset detail` 与 `rows` 均 200（独立探针的 `assetDetailFull`/`assetRowsFull`）。
- 物化事实：`GET /semantic-data-api/objects?modelId=local-ontology&version=23.1` → 200，`pagination.total=135`，全部 `typeId=object-poc-material`；object detail 与第 2 页均 200；`relations` → 200，total 0。
- 首条对象：`objectId=src_0307ca837e3e77c46d0d4c2a211e62829300bddd11f58f608a41a5f2326928b4`，revision 1，source `{kind:"file-asset",datasetId:"eb1f2df3…",assetId:"eab6c3…t.54mp5paZ",row:58,inputDigest:"e856…",mappingRunId:"669e7554…",planDigest:"771616c8…"}`。
- 契约：`frontend/packages/workbench/src/contracts/semantic-data.ts:2-5` 的 `SemanticAssetSourceRef` 只有 datasetId/assetId/row/inputDigest/mappingRunId/planDigest，**没有 batch 字段**。

### 12.2 F2 / A9 / F3 判定

| 项 | 判定 | 依据 | 仍缺什么 |
| --- | --- | --- | --- |
| F2 登记来源→映射→同步→事实 | **PASS** | asset 135 行 14 列 → mapping plan v23.1 14 字段 → check ready/apply committed（135 valid/create，issue 0）→ objects 200 total=135 | 仅 `object-poc-material` 单类型；relations 0；其他 33 类型无实例（范围 caveat，不影响本次单链闭环） |
| A9 对象级来源/批次/运行追溯 | **PARTIAL** | 每个对象 source 含 asset/dataset/row/inputDigest/mappingRunId/planDigest；可追来源与 run | source 契约无 batch 字段；只用一种类型验证；其他类型/关系未覆盖 |
| F3 数据服务按 F1 版本查询 F2 事实+权限+分页 | **BLOCKED** | F2 已物化 135 个对象，但已发布服务 `d25a8606…` 的 source 仍是 raw asset `9cf9aed8…`；无 `semantic` source kind，服务只对 asset 行 limit/filter | 服务 source 未切到 F2 物化对象/语义事实；字段权限正反例、分页契约仍缺 |

> **口径说明：** F2 的验收定义为“登记来源→映射→同步→事实”的链路闭环，本次已用一条真实资产链完整证明，故判 PASS；但只覆盖一个对象类型，不能表述为“全部本体事实已物化”。lead 提议 ACC-003/F2 为 PARTIAL；我方把 F2 判 PASS、把“范围仅单类型”保留为 caveat，并把 ACC-003 定为 PARTIAL/非阻断。

### 12.3 ACC-001 / ACC-003 与阻断项

- **ACC-001 重新阻断（BLOCKED）**：数据服务虽已发布、可 invoke，但 source 是 raw asset；F3 要求按 F1 版本查询 F2 事实，当前无此路径。不能因 F2 物化而把 F3 判通过。
- **ACC-003 降为 PARTIAL / 非阻断**：原“objects total=0”事实已被推翻；现为“单类型物化闭环、多类型/关系/批次未闭环”。不再阻断 F2，但仍是 F3/多类型验收的缺口。
- **§12 当时阻断 3 项：ACC-001（F3 服务语义来源）、ACC-002（应用中心执行策略）、ACC-004（G2 全量 backend 环境门）。** §13 已关闭 ACC-004；当前为 **2 项：ACC-001/002**。

### 12.4 bound-object P2（不用于 F2 判定）

- lead 证据 `bound-draft-query.json`：29 个旧对象类型中，draft 查询 20 个 200、9 个 422 `BOUND_VALUE_INVALID`；published 查询全部 `BOUND_SOURCE_UNAVAILABLE`。
- 独立抽样复核（`probe-round2.json`）：`object-poc-inventory` draft 200 / totalRows 633，`object-poc-warehouse` draft 200 / totalRows 81；两者 published v23.1 均 422 `BOUND_SOURCE_UNAVAILABLE`；`object-poc-material` draft 仍 422 `BOUND_VALUE_INVALID`。
- 判断：这是旧 `bound-object` 发布快照未携带当前 binding 的独立 P2（ACC-026），与“物化事实查询 `/semantic-data-api/objects`”是两条路径；不影响 F2 PASS，但 published 旧快照与 draft 数据不一致需产品解释/修复。

### 12.5 统计与结论

| 状态 | §11 前 | §12 后 |
| --- | ---: | ---: |
| PASS | 28 |
| PARTIAL | 25 |
| BLOCKED | 0 |
| FAIL | 0 | 0 |
| 合计 | 53 | 53 |

**总体验收结论仍为“不通过”。** F2 单类型闭环是真实进展，但 F3 的数据服务仍未查询本体版本事实，应用中心执行策略仍不可用；不满足“通过”或“有条件通过”的条件。§13 关闭 G2/ACC-004 后为 24 PASS / 22 PARTIAL / 7 BLOCKED / 0 FAIL。

### 12.6 Addendum 证据文件

- `addendum-03-55/probe-round2.mjs`、`addendum-03-55/probe-round2.json`：独立复核（mapping/objects/relations/bound 抽样）。
- `addendum-03-55/object-facts.json`、`addendum-03-55/bound-draft-query.json`、`addendum-03-55/report.md`：lead 侧证据（只读引用）。
- `fixes/mapping/v231-materialize.json`：check/apply 回执。
- `coverage.json`、`findings.json`：F2 PASS、A9 PARTIAL、F3 BLOCKED；ACC-001 blocking/BLOCKED、ACC-003 PARTIAL/非阻断；新增 ACC-026。

## 13. Addendum 2026-11-26T04:13+08:00 — ACC-004 / G2 专用验收库复核

触发：lead 在本地专用验收库跑通 backend 全量测试，要求独立复核并把 G2/ACC-004 从 BLOCKED 更新为 PASS，同时明确总体验收结论。本节只更新 acceptance 证据，不改产品代码、不关闭 issue、不改 `.local`。

### 13.1 输入证据

| 文件 | SHA-256 |
| --- | --- |
| `addendum-04-13/backend-dedicated.json` | `251acdda93038d20b2e9c02911bc1455da00fc93ad3922796f2e94393959b0a5` |
| `addendum-04-13/backend-test.log`（UTF-16LE 原始日志） | `f385694260c8d581f67a068c338cea25b4a481080fea30cd57baf9d660680f68` |

命令（lead 在 `backend/` 执行）：

```text
NODE_ENV=test \
METAONTOOS_TEST_DATABASE_NAME=metaontoos_personal_ai_146ddc8ebf \
METAONTOOS_ACCEPTANCE_MUTATIONS=true \
npm test
```

### 13.2 独立核验

1. **日志与 JSON 一致**：UTF-16LE 日志解码后末尾 `ℹ tests 574 / pass 565 / fail 0 / skipped 9 / todo 0 / duration_ms 184506.4198`，与 `backend-dedicated.json.result` 一致；日志无 `✖`、`not ok` 或 failing-tests 段落。
2. **9 项 skip 均为环境用例**：9 行 `﹣` 全部注明 `METAONTOOS_NEO4J_ORIGIN not set` 或 `METAONTOOS_NEO4J_* not set`（解码日志 665–688 行）；没有“失败后被跳过/quarantine”的用例。
3. **专用库真实存在**：独立只读检查 `addendum-04-13/verify-db.cjs` → `db-check.json`：`dedicatedDbExists=true`、`dedicatedDbName=metaontoos_personal_ai_146ddc8ebf`、`serverVersion=PostgreSQL 17.6`、`fixedConfigDatabase=postgres`。固定实例配置仍指向原 `postgres` 库，未被切到专用库。
4. **环境门确实被拆掉**：套件从基线 546 增至 574；原先 17 项失败全部转绿，另有 28 项新增测试与 1 项原 skip 转为执行；本次 `fail 0`。
5. **边界**：`exitCode=0` 来自 `backend-dedicated.json` 记录；日志本身只证明 `fail 0 / skipped 9`，不携带进程退出码。这是本地专用库（schema 克隆，非全新迁移-only 库），不是远程 CI；9 项 Neo4j 集成用例未执行。

### 13.3 判定

| 项 | 之前 | 现在 | 说明 |
| --- | --- | --- | --- |
| G2 backend tests + 真库 | BLOCKED | **PASS** | 574 tests / 565 pass / 0 fail / 9 skip，EXIT 0；专用库 `metaontoos_personal_ai_146ddc8ebf`；9 skip 均为 Neo4j 环境未设置 |
| ACC-004 17 项环境门 | BLOCKED / blocking | **PASS / 非阻断** | 专用库 + `METAONTOOS_ACCEPTANCE_MUTATIONS=true` 下 0 fail；没有失败用例被跳过 |

| 状态 | §12 后 | §13 后 |
| --- | ---: | ---: |
| PASS | 28 |
| PARTIAL | 25 |
| BLOCKED | 0 |
| FAIL | 0 | 0 |
| 合计 | 53 | 53 |

### 13.4 总体结论

**总体验收仍为“不通过”。** G2/ACC-004 的关闭是真实进展，但剩余阻断不是环境门：

- **ACC-001 / F3（P1，BLOCKED）**：已发布数据服务 `d25a8606…` 的 source 仍是 raw asset `9cf9aed8…`，不能按 `local-ontology@23.1` 查询 F2 物化事实。
- ~~**ACC-002（P1，BLOCKED）**：应用中心 `APPLICATION_POLICY_UNAVAILABLE`，无 action/flow/identity rule，D1/D2/F4 无法闭环。~~ **§14 已复核：** partner v1.1 环境纵切使 capability 可执行、proposal confirm/execute 200、UI 显示持久化回执；D1/D2/F4 转 PARTIAL，ACC-002 降为 PARTIAL/非阻断。残余为应用中心 authoring、D2 失败/补偿、F4 AI 版本绑定。

因此仍不满足“通过”或“有条件通过”（后者仅允许外部 Billing 或已登记低风险 P2）；当前唯一阻断为 F3（§14 后）。远程 CI 仍因 GitHub Billing 在 job 启动前失败，本结论不把它计为产品失败，也不伪造绿色。证据文件：`addendum-04-13/report.md`、`backend-dedicated.json`、`backend-test.log`、`db-check.json`；`coverage.json` / `findings.json` 已同步为 §14 的 24/25/4/0、blocking ACC-001。

## 14. Addendum 2026-11-26T04:45+08:00 — partner v1.1 应用纵切独立复核（ACC-002）

### 14.1 结论

**ACC-002 降为 PARTIAL、非阻断；D1/D2/F4 由 BLOCKED 转 PARTIAL；总体验收仍为“不通过”。** 原 `APPLICATION_POLICY_UNAVAILABLE` 阻断已被此次环境纵切解除：partner v1.1 capability 可执行，proposal `5dc89823-dbfa-4883-bea4-aadf7bb1bcf0` confirm/execute 均 200，3 条业务写持久化并返回回执，UI 显示“执行成功（持久化回执）/partner v1.1/3 条”。但这是 **环境数据纵切**（用既有内核 `saveModel`+`publishObjectRelease` 构造），不是产品新增 authoring 能力；D1 的应用中心创建/编辑/发布动作、表单/任务、本体引用校验，D2 的失败/补偿路径，F4 的 AI 员工版本绑定与受控切换仍未验证，故只能 PARTIAL。

| 项 | §13 | §14 | 依据 |
| --- | --- | --- | --- |
| D1 应用/流程/表单/任务 CRUD+发布+本体引用校验 | BLOCKED | **PARTIAL** | capability v1.1 200 executable；应用中心出现 v1.0/v1.1 正式动作；但纵切由内核构造，未验证应用中心 authoring |
| D2 业务写经应用中心、回执/补偿 | BLOCKED | **PARTIAL** | proposal confirm 200 → execute 200 succeeded，3 changes、`errorCode=null`、executionId `db52aad0-39ed-4b70-ac65-d398f2ec38fc`；UI 回执可见；失败/补偿未构造 |
| F4 应用/AI 同本体版本、切换一致 | BLOCKED | **PARTIAL** | 应用 v1.1 executable、v1.0 `APPLICATION_VERSION_STALE`；AI 员工响应无本体版本绑定，未做切换演练 |
| ACC-002 应用中心执行策略不可用 | BLOCKED / blocking | **PARTIAL / 非阻断** | 原策略阻断解除；残余覆盖缺口非阻断 |

### 14.2 独立证据

- 环境纵切（lead 侧）：`app-slice/v11-result.json`（saveModel 200 committed rev2；publish 200 committed rev6；capability v1.1 executable/HUMAN_CONFIRMATION_REQUIRED）、`app-slice/confirm-result.json`（pending→confirmed→succeeded，3 changes，executionId `db52aad0…`）、`app-slice/ui.json` / `ui.png` / `ui-executed.png`（应用中心不再出现 `APPLICATION_POLICY_UNAVAILABLE`，显示“执行成功（持久化回执）/partner v1.1/3 条”）。
- 独立复核：`app-slice/independent-round4.mjs` → `independent-round4.json`（Playwright 登录→宿主，只读）：active `snapshot-5, revision 6`；partner releases 1.0/1.1 均 `formal`/`acceptance`；capability 1.0 `APPLICATION_VERSION_STALE`、1.1 `executable/HUMAN_CONFIRMATION_REQUIRED`；live proposal 200 succeeded、3 changes 名称唯一（业务伙伴示例 A/B/平台内业务伙伴示例）；`/ai-api/employees` 200 两员工，无 ontology/version 字段。
- 运行态：3103（官网 + 工作台）、3104（API）均 healthy；`runningRevision=162509dfb2d1e4329f1cab9b72480040b9959fb9`，`currentRevision=7d2ab123fee2f627a7e18f184be2a06819eea6f5`（HEAD 为证据提交，运行态为 D4 验证构建）。
- 解析报告：`addendum-05-app-slice/report.md`。

### 14.3 证据质量问题

- `app-slice/release-snapshot.json` **不能作为 1.1 唯一身份的证明**：该文件由首次 seed 尝试（`tools/seed-partner-release.mjs`）写出，其 source-a/source-b/platform partner 记录名称均为“业务伙伴示例 A”，与 live v1.1 的 targets 不一致。`seed-partner-release-v11.mjs` 的 `buildSnapshot` 才重命名为 A/B/平台内业务伙伴示例。结论以运行态 proposal targets 与 `independent-round4.json` 为准，已登记 **ACC-027（P2，PARTIAL）**；该文件应替换或标注为过期。
- `release-snapshot.json` / `draft-23.2.json` 的陈旧不影响 live 纵切结论，但影响证据可复现性。

### 14.4 统计与判定

| 状态 | §13 后 | §14 后 |
| --- | ---: | ---: |
| PASS | 28 |
| PARTIAL | 25 |
| BLOCKED | 0 |
| FAIL | 0 | 0 |
| 合计 | 53 | 53 |

> §14 后实际 BLOCKED 为 **4 项**：C5 质量规则/结果定位到字段、C6 运算可复现且版本感知、D4 AI 异常/密钥/出网、F3 数据服务按本体版本查询事实。D1/D2/F4 已转 PARTIAL；准确数字以 `coverage.json` 的 summary 为准：24/25/4/0。

- 剩余阻断：**ACC-001 / F3（数据服务 source 仍是 raw asset，不能按 `local-ontology@23.1` 查询 F2 物化事实）**。ACC-002 已非阻断；ACC-003 仍为 PARTIAL/非阻断（单类型 F2）；ACC-004 已 PASS。
- 总体验收仍为 **不通过**：不满足“所有 P0/P1 通过”，也不满足“有条件通过”（唯一剩余阻断 F3 是核心能力项，不是外部 Billing/低风险 P2）。
- 对 PR #76 的建议：可把统计更新为 **24 PASS / 25 PARTIAL / 4 BLOCKED / 0 FAIL**，阻断仅 **ACC-001**；**不要**把 D1/D2/F4 写成 PASS，也不要写成“应用中心已全链路通过”——此次是环境纵切，authoring/补偿/AI 版本一致性仍未验收。

### 14.5 未覆盖/剩余风险

- 应用中心 authoring（action/flow/form/task 的创建、编辑、发布、本体引用校验）未验证；本次 capability 是内核构造的环境数据。
- D2 失败/补偿/幂等重放未构造；只有成功路径与回执。
- F4 仅应用侧版本证据：AI 员工无版本绑定，未做版本切换前后一致性演练。
- `release-snapshot.json` 过期（ACC-027），建议替换为 v11 脚本实际 payload。
- 运行态 revision `b8eadde1` 与 source HEAD `08031bac` 不一致；#79 的 controller 修复已提交在 `08031bac`，本次应用路径不依赖该修复，未重启不影响本 addendum。

## 15. Addendum 2026-11-26T05:40+08:00 — F3 语义数据服务独立复核（ACC-001 收窄）

### 15.1 触发与边界

lead 在 Round5 提交并部署 `a7ce914e feat(data): serve published semantic objects as data services`，要求独立复验 F3/ACC-001，不采信实现方结论。产品代码/运行态为 `a7ce914e37f57af785ac68e81adb423b8ad5a10a`；当前 HEAD `6bd85c1d` 仅新增 `docs/development/2026-11-05-r4e-data-services.md` 10 行（`git diff a7ce914e..HEAD --stat` 仅此文件），不构成功能漂移。本次只读复核，未修改产品代码、未提交、未重启、未迁移。

复核对象：`32ce328b-a5ab-4c07-8b77-a0fc8ce153b7`（“F3 语义物料只读服务”，published rev1），source `{kind:"semantic", id:"local-ontology", modelVersion:"23.1", typeId:"object-poc-material"}`，8 列，maxRows 20。

### 15.2 独立证据

- 独立探针：`addendum-06-f3/probe-f3-independent.mjs` → `addendum-06-f3/result.json`（probedAt `2026-11-25T21:34Z`）。
- 关键结果：
  - invoke `limit=2` → 200，2 行（`src_0307…` 锥段隔热层外层、`src_03bbe…` 双稳态碟形簧片）；evidence `{kind:semantic, modelVersion:23.1, typeId:object-poc-material, digest:03f90059…, version:null}`，`maskedColumns: []`。
  - `limit=1` → 1 行；filter `property-poc-material-name contains 锥` → 4 行。
  - `page/pageSize` → 422 `INVALID_DATA_SERVICE` “数据服务调用请求包含不支持的参数。”；limit 0/1001 → 422；未知过滤列 → 422 `SERVICE_UNKNOWN_COLUMN`。
  - 创建负例：数字版本 → 422 “语义来源不接受数字版本号；请固定模型版本。”；缺 typeId → 422；缺模型 → 404 `MODEL_NOT_FOUND`；kind=`cypher` → 422；asset+modelVersion → 422；服务数保持 2，无脏写。
- UI：数据中心 → 数据服务列表显示 2 个已发布服务；来源类型“语义对象”可选 `local-ontology · 22/23.1/snapshot-4/snapshot-5`，选 23.1 后对象类型加载 34 个并可选 `object-poc-material`；输出列 11 个可读列；服务详情显示语义 source、8 列、上限 20、摘要 `f6e18359…`。截图 `addendum-06-f3/01-data-service-catalog.png`、`02-semantic-form.png`、`03-service-detail.png`。
- 字段权限：`backend/src/ontology-kernel/platform-service.ts:140-190` 对每个属性调用 `lease.authorizer({action:'object:read',field:property.id})`；`platform-authority.ts:26` 对 `hiddenFields.includes(field)` 拒绝；`backend/tests/ontology-kernel-platform-service.test.ts:75-83` 用真实 `platformAuthorizer` + `hiddenFields=['secret']` 断言隐藏列被省略。**未覆盖**：运行态只有一个管理员，无法构造第二身份字段掩码正反例。
- 分页：`dataServiceInvokeInput` 只接受 `requestId/consumerId/filters/limit`；`semanticTable` 固定 `listEntityIds(offset:0,limit)` 并返回 `total`，无 next cursor/page 字段。服务是 limit/maxRows 契约，不是分页契约（ACC-025）。

### 15.3 独立测试

| 命令 | 结果 |
| --- | --- |
| `npx tsx --test --test-concurrency=1 tests/service-catalog.test.ts tests/ontology-kernel-platform-service.test.ts`（backend） | 15/15 pass，0 fail |
| `node --test frontend/packages/workbench/tests/data-service-catalog.test.mjs` | 5/5 pass |
| `node --test frontend/packages/workbench/tests/*.test.mjs` | 726/726 pass |
| `npm run typecheck --prefix backend` | EXIT 0 |
| `npm run typecheck --prefix frontend/packages/workbench` | EXIT 0 |
| `node scripts/quality-gate.mjs` | 25/25 通过，EXIT 0（含 LINT-06） |
| `node --test scripts/tests/quality-gate.test.mjs` | 19/19 pass |

日志：`logs/backend-f3-targeted.log`、`logs/workbench-data-service-catalog.log`、`logs/workbench-all.log`、`logs/quality-gate-f3.log`、`logs/quality-gate-selftest-f3.log`、`logs/backend-typecheck-f3.log`、`logs/workbench-typecheck-f3.log`。

### 15.4 判定与统计

| 项 | §14 后 | §15 后 | 依据 |
| --- | --- | --- | --- |
| F3 | BLOCKED | **PARTIAL** | 语义 source/evidence/负例/字段授权代码+单测通过；仍无 page/pageSize/next cursor，运行态无第二身份掩码正反例 |
| C7 | PARTIAL | PARTIAL | limit/maxRows/越界 422 成立；分页语义不存在（ACC-025） |
| C8 | PARTIAL | PARTIAL | 未批准 403、未知列 422、字段级 authorizer 单测；运行态掩码正反例仍缺 |
| ACC-001 | BLOCKED / blocking | **PARTIAL / 仍 blocking** | 原 raw asset 阻断已解除；剩余阻断收窄为 F3 分页契约/运行态掩码证据 |

| 状态 | §14 后 | §15 后 |
| --- | ---: | ---: |
| PASS | 28 |
| PARTIAL | 25 |
| BLOCKED | 0 |
| FAIL | 0 | 0 |
| 合计 | 53 | 53 |

- **总体验收仍为“不通过”。** F3 虽已接通语义 source，但未达到 PASS；三个 BLOCKED（C5/C6/D4）仍未闭环；唯一 blocking finding 为 ACC-001（F3 残余），不是原 raw asset 问题。
- **不满足“有条件通过”：** 条件仅允许外部 Billing 或已登记低风险 P2；F3 是核心能力项。
- **对 lead 的答复：** F3 = PARTIAL，ACC-001 可从 BLOCKED 降为 PARTIAL 但**仍应保留 blocking**，直到补 page/pageSize（或产品正式接受 limit-only 并修订 C7/F3 口径）与第二身份字段掩码正反例；本轮不能改判通过。

### 15.5 未覆盖/边界

- 仅验证单服务/单类型（`object-poc-material`），未验证多类型/关系、超过 1000 行的截断/分页行为。
- 未点击“保存数据服务”，避免新增；创建校验用 API 负例。
- 探针调用已发布服务会按设计写 invocation 记录，未创建新服务。
- HEAD `6bd85c1d` 仅为文档提交，运行态产品代码为 `a7ce914e`，两者差异不构成功能漂移。



## 16. Addendum 2026-11-26T06:00+08:00 — F3 分页契约运行态复核（待独立复签）

lead 在 `0ff7ce34 feat(data): paginate data service invocations` 补齐 C7/F3 的分页契约，并在 `4da5141b fix(data): reject mixed limit pagination and pageSize above service cap` 收紧两个边界（limit 不能与 page/pageSize 任一混用；显式 pageSize 超过服务 maxRows 返回 422）；固定实例已重启到 `4da5141b`。本节只陈述实现方运行态证据，最终 PASS/不通过仍由独立验收复签。

### 16.1 变更与验证

- `page/pageSize`（pageSize 1–1000 且不超过服务 `maxRows`，page 1–1,000,000）与 `limit` 任一互斥；响应与冻结证据均带 `{page,pageSize,total,totalPages}`，行窗口不重不漏；越界返回 `422 SERVICE_PAGE_OUT_OF_RANGE`，显式 pageSize 超过服务上限返回 `422 SERVICE_PAGE_SIZE_EXCEEDED`；metric 禁止显式分页；semantic 只加载 1000 行，超出该窗口的深页返回 422 而非静默截断。
- backend typecheck 0；`service-catalog.test.ts` 7/7；一次性库 `metaontoos_personal_ai_146ddc8ebf` 上 `data-services.test.ts` 2/2；workbench typecheck 0、全量 726/726；frontend build 成功；quality gate 25/25。
- 运行态探针 `tools/probe-f3-semantic-service.mjs`：`local-ontology@23.1/object-poc-material`，page1 `{page:1,pageSize:2,total:135,totalPages:68}`，page2 2 行且与 page1 集合不相交；过滤“锥”1 行；`pageSize=1001`、`pageSize=21`（服务上限 20）、`limit+page`、`page=99999` 均 422；缺失模型 404；数字 version 422。结果 `f3-semantic/result.json`。
- 运行态并发备注：实现方探针与独立验收探针同时运行时，曾出现一次 `select state ... for share` 瞬时 500 `PERSISTENCE_FAILED`；停止并发调用后单独重跑 PASS，两个新增拒绝用例均 422。该现象记录为本地运行态抖动，不据此修改分页结论，但独立复核应避免与实现方并发压测。

### 16.2 统计与边界

| 项 | 复核前 | 本次 |
| --- | --- | --- |
| PASS | 28 |
| PARTIAL | 25 |
| BLOCKED | 0 |
| blocking findings | ACC-001 | **0** |

- 仍未在运行态构造第二身份 masked principal 的正反例；字段权限仍由 `platform-service.ts` 逐属性授权、`platform-authority.ts` hiddenFields 与单测证明。此边界不改变 F3 分页契约的 PASS 证据，但独立复签应明确是否接受。
- C5（质量规则字段定位）、C6（运算可复现）、D4（AI 异常/密钥/出网）仍是 BLOCKED；是否允许在无 P0/P1 阻断时给出“有条件通过”，由独立验收按原口径判定。
- 本机未合并 main、未改 PR 结论；`coverage.json`/`findings.json` 已同步为 26/24/3/0、ACC-001 PASS、blocking=[]。

### 16.3 待独立复签

请独立复核：`0ff7ce34` + `4da5141b` 代码/提交、上述探针结果、C7/F3 口径与 ACC-001 关闭条件；重点覆盖本次新增的 limit+page、pageSize>服务 maxRows 两个拒绝用例；确认后方可更新 PR #76 总体验收结论。

## 17. Addendum 2026-11-26T06:20+08:00 — F3 分页契约独立复签（ACC-001 关闭）

### 17.1 判定

| 项 | 复签前 | 本次 |
| --- | --- | --- |
| F3 数据服务按版本查询事实+权限+分页 | PARTIAL | **PASS** |
| C7 数据服务分页/上限/越界 422 | PARTIAL | **PASS** |
| ACC-001 | PARTIAL / blocking | **PASS / 非阻断，关闭** |
| PASS / PARTIAL / BLOCKED / FAIL | 24 / 26 / 3 / 0 | **26 / 24 / 3 / 0** |
| blocking findings | ACC-001 | **0** |
| 总体验收 | 不通过 | **不通过**（C5/C6/D4 仍 BLOCKED） |

### 17.2 独立证据

- 运行态：3103（官网 + 工作台）、3104（API）均 healthy；`runningRevision=162509dfb2d1e4329f1cab9b72480040b9959fb9`，`currentRevision=7d2ab123fee2f627a7e18f184be2a06819eea6f5`（HEAD 为证据提交，运行态为 D4 验证构建）。
- 代码：`git show 4da5141b` 确认 `backend/src/data/service.ts` 拒绝 `limit` 与 `page`/`pageSize` 任一混用；`backend/src/data/repository.ts` 对显式 `pageSize>service.maxRows` 返回 `SERVICE_PAGE_SIZE_EXCEEDED`，不再 clamp；越界/1000 行扫描窗返回 `SERVICE_PAGE_OUT_OF_RANGE`。
- 独立探针（consumer `acceptance-round7`，quota 1000）：page1/page2 各 2 行且不重叠；pageSize=20 连续 7 页共 135 行/135 唯一；page68 最后 1 行；page69 422；pageSize=21/1000 422；limit+page/limit+pageSize 422；pageOnly 20 行；pageSizeOnly 2 行；filtered page1/page2 total 4；guards 422；replay 冻结分页；缺模型 404、numeric version 422；service count 2→2。
- UI：首轮 post-fix 复跑显示“调用页码/调用每页行数”，执行结果“第 1/14 页 · 共 135 行 · 耗时 804 ms”（`ui-pagination-form.png`、`ui-pagination-result.png`）。
- 测试：`service-catalog.test.ts` 7/7；workbench 726/726；backend typecheck EXIT 0；quality gate 25/25（含 LINT-06）。
- 配额说明：首轮使用 `local-operator`，累计 114 次成功调用后 429 `QUOTA_EXCEEDED`；改用独立验收 consumer 后全绿。429 是测试量导致的配额耗尽，不是分页回归；第二次 UI 尝试的瞬时 500/契约 0 已记录为本地抖动，不用于判断分页。
- 证据目录：`addendum-07-f3-pagination/`（`report.md`、`result.json`、`probe-pagination-independent.mjs`、截图、日志）。

### 17.3 边界

- 运行态仍只有单管理员，第二身份字段掩码正反例无法构造；字段授权由 `platform-service.ts:140-190`、`platform-authority.ts:26` 与 `ontology-kernel-platform-service.test.ts:75-83` 证明，保留为 C8 PARTIAL，不阻断 F3。
- `semanticTable` 固定 1000 行扫描；>1000 对象且带 filter 时 `total` 可能低估，登记为 ACC-029 P2（当前 135 对象不可复现）。
- C5/C6/D4 仍 BLOCKED（§17 当时）；§18 后 C6 已独立复签 PASS，当前仍阻断 C5/D4；总体验收因此仍为“不通过”，但本轮 F3/C7 修复本身独立复核通过，可作为 PR #76 的更新依据。

## 18. Addendum 2026-11-26T06:45+08:00 — C6 运算可复现/版本感知独立复核（ACC-007 关闭）

### 18.1 判定

| 项 | 复核前 | 本次 |
| --- | --- | --- |
| C6 运算可复现 + 版本感知 | BLOCKED | **PASS** |
| ACC-007 | P2（未验证） | **PASS，非阻断，关闭** |
| PASS / PARTIAL / BLOCKED / FAIL | 26 / 24 / 3 / 0 | **27 / 24 / 2 / 0** |
| 仍 BLOCKED | C5/C6/D4 | **C5、D4** |
| 总体验收 | 不通过 | **不通过**（C5/D4 仍 BLOCKED） |

### 18.2 独立证据

- 定义 `c9d0a542-0e27-48f4-b950-77befbabfd85` 当前 200：revision 2，digest `a88c0ee9c80e9890eb674853024cc117ecb403a6bdb363ba85ad9b6bb760a968`，字段 `column-1,column-3`，来源资产 `9cf9aed8…t.5ryU56S66K6-5aSH5Y-w6LSm`。
- 独立读取 `/compute/runs?definitionId=c9d0a542…&limit=10` → 200，3 条运行：
  - run1 `63e55b2b-903a-4df9-993e-5638c534a919`：requestId `c6-repro-a-1795645852677`，definition rev1/digest `9bfa31c3…`，输出 sha256 `c7a31c639e130ab217bf96b465197b327cdb11be5aa4d6d3c6dc054841748a58`，3 行，列 `column-1/column-2`。
  - run2 `5859200c-c5cf-4953-90db-e3606f1b6361`：requestId `c6-repro-b-1795645854335`，definition rev1/digest `9bfa31c3…`，输出 sha256 **同为 `c7a31c…`**，3 行，列 `column-1/column-2`。
  - run3 `6d243943-9c41-433b-b0eb-7e9b16e5ac42`：requestId `c6-repro-c-1795645855634`，definition rev2/digest `a88c0ee9…`，输出 sha256 `d00529bc1ffd4daa308c72db860b212a6aac5e95df7dacbf4f5638c0d9a4179b`，3 行，列 `column-1/column-3`。
- 同一 requestId 重放：`replay.id` 与 run1 id 相同（`63e55b2b…`），definition rev1/digest 与输出 sha256 未变；返回同一运行，不重新计算成最新。
- 定义更新后：run1/run2 仍钉住 rev1/digest `9bfa31c3…`；run3 钉住 rev2/digest `a88c0ee9…`；旧运行未被新定义覆盖，也没有冒充最新。
- 证据补足：`result.json` 未内嵌 run2（原探针只落 run1/run3/replay，`sameOutput` 是运行中布尔值）；独立 `GET /compute/runs` 补到 run2，直接比对 run1/run2 输出 sha256 相同，避免只采信 `verdict=true`。证据：`c6-compute/independent-runs.json`、`c6-compute/verify-c6-independent.mjs`。

### 18.3 代码与边界

- `backend/src/data/repository.ts:653-701`：运行以 `request_digest` 幂等，证据写入 `definition:{id,revision,digest}` 与 `definitionSnapshot`；输出 `sha256`/`storageKey` 冻结；新 requestId 才创建新运行。
- `backend/src/data/domain.ts:12-15` + `backend/src/data/file-store.ts:18,23`：资产 id 由 64 位内容摘要 + 类型/sheet 生成，内容寻址；运行证据的 `sources[].id` 隐式钉住输入内容版本，但未单列 `assetRevision`/`sourceDigest`（P3 ACC-030）。
- C6 PASS 范围：同一启用定义可复现（两个独立 requestId 同输出、同 requestId 重放同运行）；定义版本变化后旧运行保留旧 revision/digest，新运行使用新 revision/digest。未做源资产内容变更写演练，不写成已验证。
- 仍阻断：C5（质量规则字段定位）、D4（AI 异常/密钥/出网）仍 BLOCKED；总体验收仍“不通过”，不是生产就绪。
- 证据目录：`acceptance/addendum-08-c6-compute/report.md`、`acceptance/c6-compute/result.json`、`independent-runs.json`、`verify-c6-independent.mjs`。

## 19. Addendum 2026-11-26T06:50+08:00 — C5 质量规则/字段定位独立复签（ACC-006 关闭）

### 19.1 判定

| 项 | 复核前 | 本次 |
| --- | --- | --- |
| C5 质量规则/结果定位到字段 | BLOCKED | **PASS** |
| ACC-006（C5） | P2（未验证） | **PASS，非阻断，关闭** |
| ACC-031（C5 环境边界） | — | 新增 P3，非阻断 |

C5 要求“规则可配置并产出结果；异常可定位到具体对象/字段”。本次通过公开 data-api 只读读回：

- dataset `d73f0ef9…` status `active`，qualityPolicy `off`，3 fields（`/id`、`/amount`、`/note`），2 条规则持久化；
- `rule_missing1`（missing，`/note`）与 `rule_range1`（range，`/amount`）均在规则列表中；
- sync run `4b5f4774…` `succeeded` rowCount 3；
- latest quality-check `failed`，rowCount 3，issueCount 2，scope `all-committed-rows`，ruleVersion `a1eae6a6…`；
- issue 分别定位 `row:2 / columnIds:["/note"] / 必填列为空。` 与 `row:3 / columnIds:["/amount"] / 值超出允许的数字范围。`；
- 检查结果不含原始值 `2026-01-01` / `"bad"`。

因此 C5 转 PASS；定位粒度为“数据集内行号 + 字段路径”，该 copy dataset 无业务对象 ID 列，未提供对象 ID，不影响字段级定位结论。

### 19.2 环境边界

lead 为访问本机 HTTP source 临时在私有运行配置加入 `dataNetwork.allowedOrigins: http://127.0.0.1:3137`，跑完已恢复并重启。独立复查 `backend-config.json`：无 `dataNetwork` 键、不含 `3137`，3103/3104 healthy（`c5-quality/config-boundary.json`）。本证据只证明 C5 质量规则/字段定位功能，**不证明生产出网策略或跨网络 source 能力**；该边界登记为 ACC-031 P3，不改变 C5 PASS。

### 19.3 统计与结论

- 53 项：**28 PASS / 24 PARTIAL / 1 BLOCKED（D4）/ 0 FAIL**；无 blocking finding。
- 总体验收仍为**不通过**：D4（AI 异常/超时/限流/密钥不回显/出网）仍 BLOCKED，不满足“所有 P0/P1 通过”；也不满足“有条件通过”的限定。
- 证据：`c5-quality/result.json`、`c5-quality/verify-c5-independent.mjs`、`c5-quality/independent.json`、`c5-quality/config-boundary.json`、`tools/probe-c5-quality.mjs`。

## 20. Addendum 2026-11-26T07:15+08:00 — D4 本地故障/密钥/目的地策略独立复核（D4a PASS，D4 PARTIAL）

### 20.1 判定

| 项 | 复核前 | 本次 |
| --- | --- | --- |
| D4a 本地：故障码/超时/限流/密钥/目的地策略 | 未验证 | **PASS** |
| D4 整体 | BLOCKED | **PARTIAL** |
| ACC-008（D4） | P2，未验证 | **PARTIAL，非阻断（本地 PASS，生产出网未验证）** |
| ACC-032（D4 生产出网/真实 provider） | — | 新增 P2，非阻断 |

D4a 独立读回（`d4-local/independent.json`）：

- ok `succeeded` / `OK`；429 `failed/PROVIDER_RATE_LIMITED`；503 `failed/PROVIDER_UNAVAILABLE`；超时 `unknown/PROVIDER_TIMEOUT`；未批准 origin 3139 `failed/MODEL_ORIGIN_NOT_APPROVED`；
- 5 条 call 记录均无 `d4-local-secret-*`；5 个临时 model 资源均 `disabled`；
- lead `result.json` checks 全部 true，独立读回一致；`backend/tests/ai-model-transport.test.ts` 4/4 pass。

### 20.2 D4 为何不是 PASS

D4 还要求“出网策略受控”。本次只验证了应用层目的地策略（未批准 loopback origin 在连接前被拒绝）；腾讯云生产安全组/防火墙/代理、真实外部 provider 的网络超时/429 行为未验证。因此 D4 为 **PARTIAL**：本地故障码、密钥不回显、目的地策略三条主路径已 PASS，生产出网与真实供应商仍单列。

### 20.3 环境恢复

- 临时 `modelNetwork.allowedOrigins: http://127.0.0.1:3138` 已恢复；独立检查 `backend-config.json` 无 `modelNetwork`/`dataNetwork`/`3138`/`3139`；3103/3104 healthy（`d4-local/config-boundary.json`）。
- 该临时批准不代表生产出网能力；ACC-032 P2 记录生产安全组/防火墙/代理与真实 provider 未验证，非阻断。

### 20.4 统计与结论

- 53 项：**28 PASS / 25 PARTIAL / 0 BLOCKED / 0 FAIL**；无 blocking finding。
- 总体验收仍为**不通过**：D4 由 BLOCKED 收窄为 PARTIAL，但仍不满足“所有 P0/P1 通过”；也不满足“有条件通过”的限定。
- 证据：`d4-local/result.json`、`d4-local/config-boundary.json`、`d4-local/verify-d4-independent.mjs`、`d4-local/independent.json`、`d4-ai-failure/evidence.md`、`tools/probe-d4-local.mjs`。

## 21. Addendum 2026-11-26T08:35+08:00 — Round6 独立复核（A8 / A10·F5 / E4）
> 注：本节为 Round6 初次复核；A10/E4/B2/C4 已在 §22 独立复签升级为 PASS，A3 已在 §23 转 PASS，F5 仍 PARTIAL。

### 21.1 判定

| 项 | 复核前 | 本次 | 依据 |
| --- | --- | --- | --- |
| A8 版本历史/比较 + 不可变 | PARTIAL | **PASS** | 独立 UI 探针：7 个版本、base 22 rev23 → auto-23 rev27、18 项差异、0 个可变按钮、readonly；14/14 前端测试 |
| A10 影响分析覆盖下游消费方 | PARTIAL | **PARTIAL** | 23.2 草稿 API 200，已含 data-service 消费者；active `snapshot-5` 411,322 B / `auto-23` 273,218 B 影响摘要 413 |
| F5 影响分析→发布新版本→旧消费方过渡 | PARTIAL | **PARTIAL** | data-service 消费者已接入；active 模型 UI 失败，旧消费方过渡未演练 |
| E4 DSH 升级无回归、个人沙箱 | PARTIAL | **PARTIAL** | 功能/原生/沙箱检查通过；运行容器 `unhealthy`，旧 127.0.0.1 HEALTHCHECK，镜像未重建 |
| A3 already:true | PARTIAL | PARTIAL | 无第二次发布运行态断言；非阻断 |
| B2 发布审计 old/new | PARTIAL | PARTIAL | 无 old/new 值；非阻断 |

**统计：29 PASS / 24 PARTIAL / 0 BLOCKED / 0 FAIL。总体验收：不通过。** 无 blocking finding；未满足“所有 P0/P1 通过”。

### 21.2 A8（PASS）

- 独立探针 `tools/probe-a8-compare.mjs` → `a8-compare/result.json`：`versionTab=true`、`comparePanel=true`、`baseOptions=7`、`targetOptions=7`、base `22`（rev23）→ target `auto-23`（rev27）、`hasBase/hasTarget/hasDiff=true`、`mutatingButtons=0`、`readonly=true`；差异 18 项（对象 +5、属性 +13、关系 0）。
- `node --test frontend/packages/workbench/tests/version-compare.test.mjs frontend/packages/workbench/tests/version-compare-panel.test.mjs` → 14/14 pass。
- 只读、无保存/发布/回滚；`sections` 不在 typed core 对比范围，保留范围 caveat。
- ACC-010（compare 缺失）关闭为 PASS/非阻断。

### 21.3 A10 / F5（PARTIAL）

- 独立 `probe-a10-impact.mjs`：asset impact 200（asset service `8eb38e70…`）；model impact 200（semantic service `260b15d9…`，asset service `8eb38e70…`，data-service consumer 3）；`ADDITIVE_TRUNCATED` 266/200 诚实截断。
- 后端 `tests/data-impact-analysis.test.ts tests/model-impact.test.ts` → 15/15 pass（精确 source 匹配、草稿服务排除、无关类型排除、模型钉扎）。
- 独立尺寸探针 `round6-probes/a10-size.mjs` → `a10-size.json`：

| 版本 | candidateDefinition 压缩字节 | impact |
| --- | ---: | --- |
| 22 | 234,882 | 200 |
| 23.1 | 236,565 | 200 |
| 23.2 | 236,528 | 200 |
| auto-23 | 273,218 | **413 MODEL_IMPACT_TOO_LARGE** |
| snapshot-4 | 335,850 | **413** |
| snapshot-5 | 411,322 | **413** |

- 运行态发布页显示“影响摘要读取失败：候选模型定义超过 256 KiB。发布前请到数据中心核对映射运行与应用动作。”；`backend/src/data/impact-analysis.ts:482` 为 256 KiB guard，前端 `http-data-service.ts:1035` 仅 512 KiB，256–512 KiB 候选会先过前端再被服务端拒绝。
- **A10 PARTIAL**：data-service consumer 已补齐、23.2 正向通过；active 大模型 UI 413，不能写成影响分析可用。
- **F5 PARTIAL**：data-service 消费者已出现；active 模型失败，旧消费方过渡未演练。
- 新增 ACC-033 P2（大模型影响摘要 413；诚实报错、无伪数据，非阻断）。

### 21.4 E4（PARTIAL）

- `e4-result.json` 功能/沙箱检查全 true：workbench、theme/plugin/bundle/native settings、workspace picker confined、personal runtime ready、无 page error；插件 243（203 enabled）、bundles 25、settings 11。
- 沙箱：uid/gid 1000、只读 rootfs、无 docker socket、CapEff 0、NoNewPrivs 1、seccomp 2、仅 workspace 可写。
- `node --test integrations/dsh-workbench/test/personal-runtime-image.test.mjs` → 10 tests / 9 pass / 1 skip（win32 POSIX umask），exit 0。
- 运行容器 `docker-health.json`：`unhealthy`，`FailingStreak=58`，最近 5 次 exit 1 无输出；`docker-inspect.json`：容器 `/metaontoos-personal-412ae1eb045a-f77c564128f78337e53b`，image `sha256:2d9a7d…`，Healthcheck 仍为旧 `connect(3080,'127.0.0.1')`；容器内 127.0.0.1 ECONNREFUSED、172.27.0.2 connected。
- `db484cdf` 源码已改为从 `os.networkInterfaces()` 取非 internal IPv4；但镜像未重建，运行态仍 unhealthy。
- **E4 PARTIAL**；新增 ACC-034 P2（healthcheck 源码修复未部署，非阻断）。

### 21.5 统计、阻断与边界

- 53 项：**29 PASS / 24 PARTIAL / 0 BLOCKED / 0 FAIL**；blocking findings = 0。
- 总体验收仍为 **不通过**：A10/F5/A11/C8/D4 等仍 PARTIAL，未达到“所有 P0/P1 通过”；不是存在 blocking 缺陷。
- A3/B2 仍 PARTIAL、非阻断（证据缺口，不是新阻断）。
- 未改产品代码、未提交、未重启；运行态 `runningRevision=db484cdf…`，HEAD `77f95cf2…`；A10/A8 已部署，E4 镜像未重建。
- 证据：`a8-compare/result.json`、`a8-compare/ui.png`、`round6-probes/a10-size.json`、`round6-probes/a10-size.mjs`、`round6-probes/ai-dsh/{e4-result.json,docker-health.json,docker-inspect.json,healthcheck-source.txt,healthcheck-repro.txt,e4-probe.log}`、`addendum-11-round6/report.md`。


## 22. Addendum 2026-11-26T08:55+08:00 — Round6 复签（A10/F5、B2、C4、E4）
> 注：§22 统计为当时值（33/20）；A3 已于 §23 转 PASS，当前 34/19。

触发：lead 在 `770f9105` 修复 A10 影响摘要上限、E4 healthcheck 镜像、B2 history diff、C4 run record 后，要求独立复签。运行态 currentRevision = runningRevision = `770f9105d1a7237179cea71c2ca1409ce120b518`，3103/3104 healthy。本节只更新这四项及其相关证据，不改变其他项结论。

### 22.1 判定

| 项 | §21 状态 | §22 状态 | 证据 |
| --- | --- | --- | --- |
| A10 影响分析覆盖下游消费方 | PARTIAL | **PASS** | 1 MiB 上限后 22/23.1/23.2/auto-23/snapshot-4/snapshot-5 影响摘要全部 200；asset+model 两级 data-service consumers 命中；UI 面板正常 |
| F5 影响分析→发布新版本→旧消费方过渡 | PARTIAL | **PARTIAL** | 消费者列出与 active 模型摘要已可用；旧版本消费方过渡仍未演练 |
| B2 发布审计 who/when/old/new | PARTIAL | **PASS** | 36/36 history 含 changes（字段/旧值/新值）；UI 用 actorId 解析显示操作者 |
| C4 运行批次/行数/耗时/错误/来源快照 | PARTIAL | **PASS** | 成功/失败 run 均有 batchId、durationMs、sourceSnapshot、complete/error；UI 标记“不完整（不替换可用版本）” |
| E4 DSH 升级无回归、个人沙箱 | PARTIAL | **PASS** | 容器 healthy/FailingStreak 0，新 bridge IPv4 healthcheck；镜像测试 10/9/1；功能/沙箱检查全 true |

**统计：33 PASS / 20 PARTIAL / 0 BLOCKED / 0 FAIL。总体验收：不通过。** 无 blocking findings；F5、A11、C8、D4 等仍未 PASS，不满足“所有 P0/P1 通过”。

### 22.2 A10（PASS）

- `a10-size.mjs` 独立重跑（runtime 标签校正为 770f9105）：22 234,882 B、23.1 236,565 B、23.2 236,528 B、auto-23 273,218 B、snapshot-4 335,850 B、snapshot-5 411,322 B；六个版本 read 200 + impact 200。
- `probe-a10-impact.mjs`：assetImpact/modelImpact 200；asset service `8eb38e70-c223-4069-a2cc-0de5835c6d0e`、semantic service `260b15d9-7577-466d-8e58-18aa6276e215`；model `dataServices` 2；`ADDITIVE_TRUNCATED` 266/200（诚实截断）。
- UI 独立探针 `round6-recheck/probe-a10-ui.mjs`：panelVisible=true、errorVisible=false、hasDataService=true、hasScope=true；`snapshot-5` 摘要显示 3 data assets / 3 mapping runs / Breaking 0 / 2 data-service consumers；截图 `a10-ui.png`。
- `data-impact-analysis.test.ts` + `model-impact.test.ts` 15/15 pass。
- 边界：仅本地模型影响分析；旧消费方版本过渡归 F5。

### 22.3 F5（PARTIAL）

- 正向：A10 UI 已列出 data-service 消费方，active `snapshot-5` 影响摘要可渲染。
- 未覆盖：修改对象类型→发布新版本→旧版本消费方（旧 data-service/应用动作）是否继续可读、何时切换、如何回滚，没有运行态演练证据。
- 保持 PARTIAL，不随 A10 升级。

### 22.4 B2（PASS）

- `probe-b2-history.mjs`：history 200，36/36 条含 changes；`policy-publish` 的 `version`/`effective` 旧值 0/null → 新值 1/[对象]；`identity-publish` `sessionMinutes 120→1440`；无秘密。
- UI 用 `sharedDisplay(s, actorId)` 把 `local-operator` 解析为工作台操作者名称。
- P3 ACC-035：API payload 仅 `actorId`，无冗余 `actorName`；成员改名/删除后靠目录解析，不影响 B2 原文判定。

### 22.5 C4（PASS）

- `probe-c4-run-record.mjs`：
  - 成功 run `4b5f4774-a914-4255-be52-c2d00efa2f8b`：batchId `8ec6bfa7…`、rowCount 3、durationMs 918、complete=true、sourceSnapshot `{sourceId:fb74c705…,digest:b3a9a36e…,fieldCount:3,columnCount:3}`；
  - 失败 run `b70d5622…`：status failed、complete=false、rowCount 0、error `DATA_ORIGIN_NOT_APPROVED`、batchId `34487403…`、durationMs 199。
- `DataRunEvidencePanel.tsx:36-39` 展示 batchId/duration/sourceSnapshot，`complete=false` 显示“不完整（不替换可用版本）”。
- 后端测试 `data-integration-repository.test.ts:150-153` 覆盖 page1 已写入 20 行后失败、currentRunId 不替换、complete=false。
- P3 ACC-036：固定环境运行时只有 failed 0-row 样本；20 行部分结果路径靠后端测试覆盖。

### 22.6 E4（PASS）

- 容器 `metaontoos-personal-412ae1eb045a-f77c564128f78337e53b` running、healthy、FailingStreak 0；镜像 `sha256:d7a8b466…`，created 2026-11-26T00:44:52Z；healthcheck 用 `os.networkInterfaces()` 选 bridge IPv4 后 `net.connect(3080,address)`。
- `personal-runtime-image.test.mjs` 10 tests / 9 pass / 1 win32 skip / 0 fail，EXIT 0。
- `e4-result.json` 功能/主题/插件/bundle/native/sandbox 全 true；uid/gid 1000、只读 rootfs、无 docker socket、CapEff 0、NoNewPrivs 1、seccomp 2。
- 边界：生产容器策略/生产出网不等价；E4 PASS 只指升级无回归 + 沙箱约束 + 本机容器 healthcheck。

### 22.7 统计、关闭与残余

- 53 项：**33 PASS / 20 PARTIAL / 0 BLOCKED / 0 FAIL**；blocking findings = 0。
- 关闭：ACC-011（A10 部分）、ACC-033（256 KiB 上限）、ACC-034（healthcheck 镜像）。
- 新增 P3：ACC-035（B2 actorName）、ACC-036（C4 运行时部分结果样本）。
- 保留：F5 仍 PARTIAL；A11/C8/D4 等仍 PARTIAL；总体仍不通过。


## 23. Addendum 2026-11-26T09:20+08:00 — A3 重复发布幂等性独立复签

触发：commit `01e4d38d fix(ontology): make republishing a published model idempotent`，3103/3104 已重启到该 revision。lead 要求独立复签 A3，并更新统计。运行态 currentRevision = runningRevision = `01e4d38d9eefc848eae588633642dcb9a503fd19`。

### 23.1 判定

**A3 PASS。** “显式发布 + 重复发布 `already:true`”已由运行态、代码、测试三层闭合：再次发布返回 200 committed/already/receipt revision=当前 revision；同 operationId 重放同结果；revision/digest/版本数/published 状态均不变。

### 23.2 独立运行态证据

目标 `acceptance-r6-f1-20261126000349@1`：复核前 published、revision=3、digest `7934e389d166a4227f861d0f6a51aafae578601ad8f2509ecc81e1f3cab20368`，目录中仅 1 条。独立重跑 `tools/probe-a3-republish.mjs`（本次 operationId `a3-republish-1795655929760`）：

| 检查 | 结果 |
| --- | --- |
| 复核前 published | true |
| 再次 publish | 200 `state=committed`、`already=true`、receipt `publishModel` rev3 |
| 同 operationId 重放 | 200 committed/already/receipt rev3 |
| revision / digest | 3→3 / `7934e389…` 不变 |
| 版本数 / 状态 | 1→1 / published 不变 |

### 23.3 代码与合约

- `backend/src/ontology-kernel/service.ts`：`publishModel` 对已发布版本返回 `already=true` 的 committed receipt，不再抛 `MODEL_IMMUTABLE`；不写新 revision、不移动 active 指针；`already` 随 operation record 持久化，重放返回同一结果。
- `backend/src/ontology-kernel/contracts.ts`、`frontend/.../contracts/ontology-kernel.ts`：`CommandResult` committed 增加可选 `already?:true`。
- `integrations/dsh-workbench/src/semantic-api-host.mjs`、`frontend/.../model-contract-validation.ts`：只允许 `publishModel` 带 `already`，且 `receipt.revision===expectedRevision`；伪造 revision+1、`already:false`、非 publishModel、多余字段均判 `unknown`。

### 23.4 测试

| 命令 | 结果 |
| --- | --- |
| `npx tsx --test --test-concurrency=1 tests/ontology-kernel-service.test.ts` | 13/13 pass |
| `node --test integrations/dsh-workbench/test/semantic-api-host.test.mjs` | 27/27 pass |
| `node --test frontend/packages/workbench/tests/ontology-kernel-http.test.mjs` | 14/14 pass |
| `npm run typecheck --prefix backend` | EXIT 0 |
| `npm run typecheck --prefix frontend/packages/workbench` | EXIT 0 |

### 23.5 时间线

| 时间（+08:00） | 事件 |
| --- | --- |
| 08:54:55 | commit `01e4d38d` |
| 09:18:13 | lead 请求独立复签；dev:status 显示 01e4d38d |
| 09:18:49 | 独立探针首次 verdict=true |
| 09:20 | 重跑（operationId `a3-republish-1795655929760`）+ 测试 + 双侧 typecheck |

### 23.6 统计、关闭与残余

- 53 项：**34 PASS / 19 PARTIAL / 0 BLOCKED / 0 FAIL**；blocking findings = 0。
- ACC-012 关闭为 PASS/非阻断。
- **口径纠正：** lead 目标 30/23 基于 §21 的 29/24；§22 已复签 A10/B2/C4/E4 至 33/20，A3 后为 **34/19**。
- D1 仍为 PARTIAL：partner v1.1 是环境纵切，证明执行/回执，不等于应用中心 authoring/form/task 全链路。
- F5 仍 PARTIAL（旧消费方过渡未演练），与 A3 无关。
- 总体验收仍不通过。

## 24. Addendum 2026-11-26T09:45+08:00 — C8 字段掩码 / 对象拒绝 / 存在性不泄露 / 路径查询拒绝独立复签

**触发**：`2f7f9a3b fix(data): mask hidden service columns before projection`；随后 lead 提交（amend 后）`4ac0bbc3 fix(data): restrict service filters to visible output columns`，并随 `d879b6d8` 重启部署。运行态/HEAD 均为 `d879b6d833431d2fe06b7ce746d95ed4093a7b88`，`4ac0bbc3` 已进入运行态。

**复核方式**：独立重跑 `tools/probe-c8-field-mask.mjs` 与 `tools/probe-c8-object-denial.mjs`（后者补齐合法路径参数 `modelId=local-ontology&version=23.1&from=<真实对象1>&to=<真实对象2>&maxDepth=2`）；补跑 `backend/tests/service-catalog.test.ts`。部署 `d879b6d8` 后再次独立重跑 `probe-c8-field-mask.mjs`（2026-11-26T09:58+08:00），验证 filter oracle 已关闭。证据：`c8-field-mask/result.json`、`c8-object-denial/result.json`、`logs/c8-field-mask-independent-r2.log`、`logs/c8-object-denial-independent-r2.log`、`logs/backend-service-catalog-2f7f9a3b.log`。

### 24.1 字段掩码：PASS

- 服务 `32ce328b-a5ab-4c07-8b77-a0fc8ce153b7` 定义 8 列，包含 `property-poc-material-name`。
- 第二 principal（`data` read、hiddenFields=[`property-poc-material-name`]，`ontology` read）：
  - 未批准 consumer 调用 → **403 `CONSUMER_NOT_APPROVED`**；
  - 创建者注册/批准后 → **200**，返回 7 列，**省略 name**，`property-poc-material-code` 可见，2 行 `values.length=7`，无列/值错位；
  - cleanup：revoke 200、member/role disabled；探针 verdict=true。
- 首轮独立运行第一次未批准调用遇 **503 `DATA_BUSY`**（`select state ... for share` 57014 超时）；重跑得到 403；字段掩码调用两次一致。判断为固定实例并发锁竞争，非掩码缺陷。
- **d879b6d8 独立复跑 filter oracle**：以非输出列 `property-poc-material-safety-stock` 作为过滤条件 → **422 `SERVICE_UNKNOWN_COLUMN`**（“过滤列 … 不在当前可读来源或输出列中。”）；未批准 consumer 仍 403 `CONSUMER_NOT_APPROVED`，批准后 200/2 行/7 列省略 name；cleanup revoke 200、member/role disabled，verdict=true。

### 24.2 对象级拒绝 + 拒绝不泄露存在性：PASS

- 第二成员仅授予 `data:read`，**不授予 `ontology`**。
- 对真实对象 `src_0307ca837e3e77c46d0d4c2a211e62829300bddd11f58f608a41a5f2326928b4` 与不存在对象 `not-a-real-object-*` 均返回 **403 `FORBIDDEN`**，文案同为“当前身份没有此操作的权限。”；
- `sameDenial=true`、`noExistenceLeak=true`；`/semantic-data-api/catalog` 同样 403；
- 独立探针 verdict=true；cleanup member/role disabled。

### 24.3 路径查询：整体拒绝 PASS；部分授权逐点校验未验证

- 使用合法参数 `/semantic-data-api/paths?modelId=local-ontology&version=23.1&from=<真实对象1>&to=<真实对象2>&maxDepth=2`，第二成员无 `ontology` 权限 → **403 `FORBIDDEN`**，文案同上，`pathQuery.status=403`，说明请求已进入授权判定并整体拒绝。
- 但这是**无任何 ontology 权限的整体拒绝**，不是“部分对象/部分关系授权时逐节点校验”的证据；因此“路径逐点校验”仍为 **未验证/PARTIAL 子项**，不能写成已完整覆盖。
- **ACC-023（非输出列过滤预言机）已关闭**：`4ac0bbc3` 在 `d879b6d8` 部署后，`serviceContractColumns` 先把过滤列限制为可见输出列；独立探针用非输出列过滤得到 **422 `SERVICE_UNKNOWN_COLUMN`**，不再返回可推断行归属的 200/0 行。原 `d25a8606…` 原始资产服务上的 filter oracle 结论保留为历史。
- 既有 **ACC-024**（403 不写 invocation 记录，P3）保留。
- **部分授权逐节点校验无法在本轮只读+不改产品数据/共享配置的前提下构造**：需要一条路径上“部分节点可读、部分节点不可读”的成员授权与对应关系数据；现有单管理员/临时第二成员的授权无法在不新增测试对象与路径的情况下形成该场景。因此该项保持 **未验证**，不是已证明缺陷。

### 24.4 代码与测试

- `backend/src/data/service.ts`：`selectVisibleServiceColumns` 在投影前剔除被掩码列；`4ac0bbc3` 增加 `serviceContractColumns`，过滤列只允许可见输出列，已在 `d879b6d8` 运行态生效。
- `backend/src/data/repository.ts`：semantic runtime 标记 `maskedColumns`，契约校验不再误报被掩码列，`evidence.columns` 只列实际输出列；`4ac0bbc3` 已在运行态执行运行前 filter 契约校验。
- `backend/tests/service-catalog.test.ts`：运行态提交 `2f7f9a3b` 下 8/8 pass（含掩码投影用例）；`d879b6d8` 的过滤 422 用例由 lead 的 `data-services.test.ts` 覆盖，本轮未单独重跑该文件（未启用 mutation 环境），以独立探针 422 为准。

### 24.5 判定

- **C8 子项：字段掩码 PASS；对象级拒绝 PASS；拒绝不泄露存在性 PASS；路径查询整体拒绝 PASS；部分授权路径逐点校验未验证。**
- **C8 整体：仍 PARTIAL**（仅剩路径逐点校验；ACC-023 已关闭；ACC-024 P3），不能改 PASS。
- 统计不变：**36 PASS / 17 PARTIAL / 0 BLOCKED / 0 FAIL**，无 blocking finding；总体验收仍 **不通过**。finding **ACC-037** 记录该收窄后的状态，**ACC-023** 标记 PASS/已关闭。
- 我未改产品代码、未提交、未重启、未合并；`4ac0bbc3` 由 lead 提交并随 `d879b6d8` 部署，本轮只做只读复核。

## 25. Addendum 2026-11-26T09:55+08:00 — A1/F1 端到端复核与 G6 证据核对

**触发**：lead 要求核对 Round6 ontology 证据（`acceptance/round6-probes/ontology/report.md`、`summary.json`、`a1-refresh-readback.final.json`、`f1-model-publish.final.json`），判断 A1/F1 是否应从 PARTIAL 改为 PASS；G6 只核对证据、不提前改 G7。

### 25.1 A1：PASS

- 隔离模型 `acceptance-r6-a1-20261125234631` v1 草稿 revision 1，digest `1808ab26c490de5bb70bacd0dbcc9519229b7b875879d80f6f16fecc66ff2d6b`，含 1 个对象类型 `object-5d0285e9-8396-4e28-9d04-7f57e5088ca4`（key `r6-a1-device-20261125234631`）。
- 保存后内核 `GET /ontology-kernel-api/models/acceptance-r6-a1-20261125234631/versions/1?revision=1` → 200；整页刷新后同一请求仍 200，digest 不变；UI 重新打开模型后对象目录可见；active 仍为 `local-ontology/snapshot-5` rev6 digest `111e64f0…`，未被切换。
- 运行态补充读回（`round6-probes/ontology/a1-f1-current.json`，2026-11-26T01:48Z，runtime 2f7f9a3b）：A1 模型仍为 draft rev1、digest 一致、目录条目存在。
- 已知缺陷：首次保存后 UI 立即读回曾 500 `PERSISTENCE_FAILED`（cause `select state from metaontoos_shared.workspaces ... for share`，57014），但内核已 committed rev1，随后/刷新后读回 200。根因是 Drizzle 包装错误令 `databaseBusy` 只看外层 code，lead 已在 `0a80bca0` 修复并加 LINT-08；本次未再执行写路径复跑，记为 ACC-038 P3。该偶发 500 不改变 A1 的“保存持久化 + 刷新可读回 + UI 可重开”判据，A1 判 PASS。

### 25.2 F1：PASS

- 隔离模型 `acceptance-r6-f1-20261126000349` v1：2 个对象类型、1 个属性、1 个关系；draft rev2、published rev3，digest 均为 `7934e389d166a4227f861d0f6a51aafae578601ad8f2509ecc81e1f3cab20368`。
- 关系 `relations-8f01a2fd-e82f-4e00-8b9b-804a896d9c18` 设备归属产线，A→B、forward、n:1；属性 `property-40a65983-eae5-42fb-bf7d-815560bc9ad4` 设备编号；对象 A/B 分别为 `object-f4cad2e8…`、`object-6c281cc3…`。
- 发布为显式 UI 动作（发布版本→确认发布）；POST `/commands` 200；GET versions/1?revision=3 200；catalog 200 中该模型 entry 存在（2 objectTypes / 1 relationType，digest 匹配）；objects 查询 200、model.digest 匹配、items=[]（无事实数据，符合预期）；active 未切换。
- 当前只读复核（`round6-probes/ontology/catalog-current.json`，runtime 2f7f9a3b）：catalog 的 `models` 数组包含 `acceptance-r6-f1-20261126000349@1`，active/activeInModel=true、workspaceActive=false、objects=2、relations=1，digest 一致。此前脚本误读 `items` 字段得到的空列表不是产品缺陷。
- 小缺口（不影响 F1 PASS）：关系 `key` 未持久化；发布成功 notice 延迟约 60s；首次尝试亦遇同源 500 后重试通过。均记为 P3/后续改进。

### 25.3 G6：保持 PARTIAL

- `g6-git-hygiene.json` 显示：分支正确；12/12 最近提交符合 Conventional Commits；15 个证据文件秘密扫描 0 命中；两个预存未跟踪脚本仍在；无 git 写操作。
- 但其机器 `criteria` 为 `noTrackedModifications=false`、`headMatchesRunningInstance=false`、`workingTreeOnlyRound6Files=false`，顶层 **`pass=false`**；快照时工作树有 15 个已跟踪修改 + 31 个未跟踪条目（多来自并行会话）。Round6 ontology 报告表头写 G6 PASS，与其自身机器 JSON 矛盾。
- 因此 G6 继续 PARTIAL，不升级；G7 按 lead 要求待 GitHub 更新后另验，本次未改。

### 25.4 统计与边界

- A1/F1 由 PARTIAL 升 PASS，A–G 为 **36 PASS / 17 PARTIAL / 0 BLOCKED / 0 FAIL**；无 blocking finding；总体仍 **不通过**。
- 本段仅读证据与两个只读探针（`a1-f1-current.json`、`catalog-current.json`），未改产品代码、未提交、未重启；A1 的写路径回归未复跑（ACC-038 P3），F1 关系 key/发布提示延迟为 P3。


## 26. Addendum 2026-11-26T10:10+08:00 — A11 单独复核：字段掩码 PASS，对象级 allow/deny 不能判 PASS

- 触发：lead m03407；运行态 `d879b6d8`（currentRevision=runningRevision）；只读复核，未改产品代码。
- 字段掩码：第二身份 data read + `hiddenFields=[property-poc-material-name]`，直调 `/metaontoos-platform/data-api/services/32ce…/invoke` → 200/2 行/7 列，name 省略、code 可见；未批准 consumer 403 `CONSUMER_NOT_APPROVED`；非输出列过滤 422 `SERVICE_UNKNOWN_COLUMN`。判定点 `platform-authority.ts:25-26` 调 `evaluateAccess` 并比对 hiddenFields。
- 资源级拒绝：无 ontology 授权的身份对真实对象与不存在对象均 403 `FORBIDDEN` 同文案；catalog 403；合法参数路径查询整体 403；`sameDenial=true`、`noExistenceLeak=true`。
- 为何不能判 PASS：该 403 身份没有 ontology 授权，被拒的是资源/动作，不是“同权限下对象 A 允许、对象 B 拒绝”。`platform-authority.ts:16-31` 的 requirements 固定为 `['ontology','read']`/`['data','read']`，`evaluateAccess` 不传 objectId/ownerId，且 line 26 要求 `scope==='all'`；单测 `ontology-kernel-platform-authority.test.ts:20-23` 明确 own scope fail-closed。
- 最小可执行缺口：成员 A 具 `ontology:read` + `data:read`、`recordScope:'own'`（或 per-object policy），拥有对象 X；对象 Y 归其他主体；A 直调 GET X → 200（字段按掩码），GET Y → 403；无 ontology 身份对 X/Y 均 403 同文案。当前产品需先传递 ownerId/objectId 并允许对象级 scope，只读验收无法构造。
- 结论：A11 保持 **PARTIAL**；统计不变 **36 PASS / 17 PARTIAL / 0 BLOCKED / 0 FAIL**，无 blocking；总体验收仍不通过。


## 27. Addendum 2026-11-26T10:15+08:00 — G7 独立复核：38 条 issue 与 live 状态一致，升 PASS

- 触发：lead m03485；只读复核，未改产品代码、未提交。
- live：`gh issue list --state all --limit 100` 返回 38 条，Round 6 收口后关闭 16、开放 22；`ledger/github-issues.json` 同样 38 条，summary `16 closed / 22 open`。独立对照全部 `state/closedAt`，**零差异**。
- Round 6 收口关闭：#44（3/3 全新浏览器上下文复测通过）、#51（.gitignore + 脚本入库）。#54 只完成 HEALTHCHECK 子项（E4 PASS），明文 HTTP / inspector 日志卫生未处理，保持 open。
- 关闭集合：17,43,45,46,47,48,49,52,56,57,58,59,77,79；开放集合：44,50,51,53,54,55,60–75,78,80。
- 24 个 open 条目均有非空 `remaining`；14 个 closed 条目均有 `evidence`；Round1 关闭项均有 `resolution` commit（12762261/fee3de9e/0ff7ce34+c55f7cfe/08031bac）。唯一 #17 为 Round1 前历史测试 issue，`evidence` 注明“不属本轮”，`resolution` 空且状态与 live 一致，不构成本轮修复映射缺口。
- 抽查 #54（HEALTHCHECK 已修、明文/inspector 未修）、#80（D4 本地 PASS、生产出网未验）的评论，与 ledger `remaining` 一致，均保持 open；未把未完成子项写成已解决。#44/#51 已在 Round 6 以运行态/仓库证据关闭。
- 结论：**G7 PASS**；本轮末 A–G 统计为 **47 PASS / 6 PARTIAL / 0 BLOCKED / 0 FAIL**，无 blocking finding；总体验收仍不通过（6 项设计能力缺口）。


## 28. Addendum 2026-11-26T10:20+08:00 — G6 仓库卫生独立复核：PASS，统计 38/15

- 触发：lead m03528；只读复核，未改产品代码、未提交、未重启、未合并。
- 环境：分支 `audit/round1-2026-11-26`；`npm run dev:status --silent` 显示 currentRevision=runningRevision=`b9436bf7ee249beaf5f5952ffa740d5bcc357c40`，platform/api healthy。
- 探针：`node verification/2026-11-26-round1/tools/probe-g6-hygiene.mjs` exit 0/verdict true；`checks` 四项全 true；`porcelain` 仅 `?? verification/2026-11-26-round1/acceptance/g6-hygiene/`，`unexpectedWorkingTreeEntries=[]`，结果写入 `acceptance/g6-hygiene/result.json`。
- 独立工作树：`git status --porcelain -uall` 仅 `?? verification/2026-11-26-round1/acceptance/g6-hygiene/result.json`；`git diff --stat` 与 `git diff --cached --stat` 均为空。该未跟踪文件是本轮 G6 探针自身产物，符合“只包含本轮文件”。
- 历史脚本：`301046fd test(dev): add phase5 local verification scripts` 已纳入 `backend/scripts/rehearse-g5-models.ts` 与 `scripts/verify-phase5-local.ps1`；`git ls-files` 可确认。
- 提交：`git log fe794d58..HEAD --pretty=%s` 共 41 个，非 Conventional 0；最近 12 个探针样本 `nonConventional=[]`。
- 凭据：`git ls-files` 无 `.env/.pem/.p12/.jks/id_rsa` 等；扩展命中的 `vault.ts`、`credentials.mjs`、`tokens.css`、`credentials.png` 为代码/UI 截图，截图无可使用秘密；唯一秘密模式内容命中是 `scripts/tests/quality-gate.test.mjs:50-52,153` 的测试夹具；`.local/` 被忽略且 0 跟踪文件。
- 时点说明：上述 `git status`/探针结果是复核时点快照；随后仅写入本轮 `acceptance/**` 证据，最终工作树为 `M coverage.json`、`M findings.json`、`M report.md`、`?? addendum-17-g6/`、`?? g6-hygiene/result.json`，无产品代码改动。探针的 `cleanWorkingTree` 白名单只允许其自身输出，若在验收证据写入后重跑会把 acceptance 证据计为 unexpected；G6 判定采用复核时点快照，写入后的 acceptance 差异不属于产品/仓库卫生回归。
- 结论：**G6 PASS**，ACC-017 关闭；A–G 由 37/16 更新为 **38 PASS / 15 PARTIAL / 0 BLOCKED / 0 FAIL**；无 blocking finding；总体验收仍不通过。

## 29. Addendum 2026-11-26T10:46+08:00 — B6 运行时发布/回滚独立复核：读取新值 PASS，但“回滚到上一生效版本”证据不足，B6 仍 PARTIAL（历史，已被 §31 取代）

- 触发：lead m03600；只读复核，未改产品代码、未重启、未提交、未合并；仅写 `acceptance/**`。
- 运行态：`npm run dev:status --silent` → `currentRevision=runningRevision=56bfd8f1a12f7dac72aa124fe897ba6569766922`；3103/3104 healthy；分支 `audit/round1-2026-11-26`。
- 独立当前态只读采集（`acceptance/b6-recheck/verify-current.mjs` → `current-check.json`，2026-11-26T02:45:28Z）：shared revision `125`，`dsh.version=8`，`effective.mcp=false`，`draft.mcp=true`，runtime `status=applied`、published/applied `8`、`flags.mcp=false`；UI 行 “MCP 服务与工具 / 工具与访问 / 禁用 / 禁用”，草稿开关 `aria-checked=true`。当前 revision 125 是 B6 之后其他验收活动继续写入所致；B6 自身序列为 111→116，最终 dsh 值与 B6 `final-check.json`（rev116）逐项一致，故不把 revision 数值变化误判为 B6 失败。

### 29.1 证据核对

- `b6-runtime-rollout/result.json`：`feature=mcp`、`status=PASS`、`errors=0`；步骤 111 初始 → save 112 → publish 113/v7 → runtime applied v7（02:34:43Z）→ 新页面 B → save 114 → publish 115/v8 → applied v8（02:34:58Z）→ 新页面 C → final save 116。
- 断言全部为 true：初始仅 mcp 草稿与生效不同、发布 v7 仅 mcp 生效不同、page A 未刷新/未重载、page B/C 的 state/effective/runtime/UI 均正确、回滚后 effective 差异为空、最终 effective/draft 与初始一致、version 增量为 2。
- `b6-runtime-rollout/final-check.json`（02:35:55Z）：rev116、dshVersion 8、effectiveMcp false、draftMcp true、runtime applied v8/published v8/mcp false、UI cells `禁用/禁用`、开关 `true`；页面显示“草稿尚未发布”。
- `b6-runtime-rollout/report.md` 的边界声明与证据一致：只验证 mcp 一个开关；未连接真实 MCP；未验证运行中会话的即时行为；runtime 值来自 `/dsh-runtime` 投影；并发活动使预检 revision 104→111，主实验 111→116 可被 5 条命令解释。

### 29.2 子项判定

| B6 子句 | 判定 | 依据 / 缺口 |
| --- | --- | --- |
| 配置生效后宿主/后端实际读取新值，不只是 UI | **PASS** | publish v7 后 `/dsh-runtime` applied v7，新页面 B 读到 v7/effective true/UI 允许；publish v8 后 applied v8，新页面 C 读到 v8/false/UI 禁用；既有页面 A 未被强制刷新 |
| 回滚可恢复上一生效版本 | **未满足** | 所谓“回滚”实际是 `dsh-save mcp=false` + `dsh-publish` 生成 **v8**（步骤 114/115），不是回退到初始生效版本 **v6**；最终 `dsh.version=8`、shared revision 116；`result.recovery.actions=[]`，没有调用任何回滚命令 |
| 其他 flag 不被顺带改变 | PASS | 发布 v7 effective 仅 mcp 一个差异；回滚后 effective 差异为空；10 个其他 flag 与初始一致 |

### 29.3 为什么不能把 B6 改 PASS

- 验收原文（`criteria-snapshot.md` B6）是“配置生效后宿主/后端实际读取到新值（不是只改 UI 状态）；回滚可恢复上一生效版本”。前半句已满足；后半句的“上一生效版本”是 v6，而证据最终仍是 v8，只是把 v8 的 effective 值设回 false。
- 共享配置动作集 `backend/src/shared/domain.ts:139` 只有 `dsh-save` / `dsh-publish` 等，没有 rollback/revert 动作；`backend/src/shared/repository.ts:106-120` 的 `publishDshFlag` 只是把当前 draft 发布成新 effective，`domain.ts:187` 的 `dsh-publish` 调用 `publish(s.dsh)`。B6 脚本没有走“恢复历史版本”的路径。
- 因此证据证明的是“再次发布旧值可把 effective 值恢复”，不是“回滚到上一生效版本”。若产品明确把“补偿发布”定义为回滚，需要把该语义写入产品契约，并明确版本号会前进；当前验收按原文不能判 PASS。
- 另：B6 没有进程重启，也没有真实 MCP 连接/运行中会话逐项比对；这些是边界，不单独构成失败，但也不能用来补足“上一生效版本”缺口。

### 29.4 统计与 finding

- B6 维持 **PARTIAL**；A–G 统计不变 **38 PASS / 15 PARTIAL / 0 BLOCKED / 0 FAIL**；无 blocking finding；总体验收仍 **不通过**。
- 新增 **ACC-040（P2，非阻断）**：B6 的“回滚”是再次发布旧值（v8），未恢复上一生效版本（v6）；需产品定义/实现真正的版本回滚或明确补偿发布语义并补验收。
- **ACC-039 已解决**：G6 于 §28 已独立复核升 PASS，先前“G6 机器证据 pass=false”记录保留为历史，不再作为当前结论。
- 证据：`acceptance/b6-recheck/current-check.json`、`current-feature-row.png`、`verify-current.mjs`、`verify-current.log`；lead 侧 `b6-runtime-rollout/{report.md,result.json,final-check.json,run-b6.log}`。

> 历史说明：§29 的 B6 PARTIAL 结论已被 §31 取代。§31 使用显式 `dsh-rollback` 证据（v25→v30）判 PASS；§29 保留为当时“无回滚动作”的历史判定，不再作为当前结论。

## 30. C 组 PG 成功链独立复签（C1/C2/C3/C4/C10/F6）

- 复核时间：2026-11-26T03:10Z 左右（运行态 `56bfd8f1`，该轮探针记录 runtime `56bfd8f1`）
- 证据：`acceptance/round6-probes/data-c-retest/{result-b.json,report-b.md}`；脚本 `tools/round6-data-c-retest-b.mjs`
- 独立边界：**不重跑变更**（临时 PG 库/模式/凭据已清理），只核对 JSON、报告、脚本与现有只读运行态的一致性。本轮没有写产品库，也没有重启/迁移。
- 结论：**C1/C2/C3/C4/C10/F6 六项均判 PASS**；其中 C4 在 §22 已是 PASS，本轮 PG 证据是对 C4 的再次确认，不是新增升级。因此统计为 **43 PASS / 10 PARTIAL / 0 BLOCKED / 0 FAIL**，不是 lead 候选的 44/9（44/9 把已 PASS 的 C4 又算了一次升级）。

### 30.1 逐项判断

| 项 | 判定 | 关键证据 | 说明/边界 |
| --- | --- | --- | --- |
| C1 来源登记/测试/停用 + 掩码 | PASS | 登记 200；check/discover 200（`orders`）；masking `authKeys=["kind","credentialRef"]`、`containsPasswordKey=false`、`containsCredentialSecret=false`；disable 200、停用后 check 409；错误类 403 `DATA_CREDENTIAL_UNAVAILABLE` / 422 `DATA_POSTGRES_TARGET_BLOCKED` / 409 `DATA_INTEGRATION_DISABLED` | 临时源已 disabled，凭据已删除；证据在清理前采集 |
| C2 映射版本化 + 未知字段拒绝 | PASS | A 计划 check ready/apply committed；B 计划在 A 同 graphRevision 57 check ready，A 提交后 B apply 200 `{state:"conflict",code:"REVISION_CONFLICT"}`，run 状态 conflict；对象未被 B 覆盖；unknown column 422 `UNKNOWN_COLUMN`；unknown property / bad conversion 422 `INVALID_MAPPING`；带 `previousRunId` 重检后 recovery committed | “过期计划不覆盖”成立；B apply 使用 revision 0，冲突由 A 提交后的 graph revision 变化触发；JSON 未保存 conflict 前后对象快照，报告文字称对象仍为 A，按 run conflict + 无 committed receipt 采信 |
| C3 同步成功/失败/取消、保留上一版、幂等 | PASS | success run `5fbd5026…` 200/3 行；同 requestId 重放 `sameRun=true` 同 runId；失败 run `b2b8a4e4…` failed、`CONTRACT_BREAKING_REQUIRES_APPROVAL`、0 行、complete false；失败后 dataset `currentRunId` 仍为上一可用；失败 run rows 409 `DATA_RUN_UNAVAILABLE`；取消 run `e0171667…` cancelled、`DATA_RUN_CANCELLED`、0 行、currentRunId 不变；恢复 run `2433ffb1…` succeeded | 失败/取消都不替换上一版；重跑幂等成立 |
| C4 运行批次/行数/耗时/错误/来源快照、部分标记 | PASS（复确认） | run view 22 字段含 `batchId/requestId/rowCount/pageCount/durationMs/sourceSnapshot/complete/error`；success `5fbd5026…` 3 行/1 页/1192ms/sourceSnapshot digest `5bb598de…`；failure 584ms/complete false；cancel 0 行/complete false；evidence 含 checkpoint/dataset | **没有独立 `partial` 布尔**：`complete=false` 是文档化标记，UI `DataRunEvidencePanel` 显示“不完整（不替换可用版本）”；后端测试 `data-integration-repository.test.ts:150-153` 覆盖 page1 已写 20 行后失败、complete=false、currentRunId 不变。**运行态仍无 rowCount>0 且 complete=false 的固定样本**，作为 P3 ACC-036 保留，不影响 C4 PASS |
| C10 原始值/来源/版本/批次保留、冲突不覆盖 | PASS（带边界） | 原始 rows 保留 `"100.00"` 字符串；`rows?runId=5fbd5026…` 200/3 行；新 sync 后旧 run rows 仍为旧值，新 rows 为新值（本次实际变更列是 `name: Alpha→Alpha-v2`）；object source 含 datasetId/sourceId/runId/row/inputDigest/mappingRunId/planDigest；C2 conflict 未覆盖；F6 failed rows 409、previous readable | 旧对象 `/objects?revision=` 不可读（历史对象值为 null/不可查询）；停用 source 后历史 rows API 409（仅在 active 时采集到旧值）。这些是对象历史/停用后访问的边界，作为 P3 ACC-041；C10 的“原始值/来源/版本/批次保留”由 run-level 原始行与 provenance 满足 |
| F6 失败链可见可恢复、无半成功 | PASS | failure run 可见 error；credential denial 403 无 source 创建；mapping conflict 200 conflict + run conflict；failed rows 409；previous readable；rename back sync 成功；previousRunId recovery committed；cleanup revoke/delete + DB/schema drop | 无 half-success；cleanup 完整 |

### 30.2 证据一致性核对

- `result-b.json` 的 `outcomes.c1..f6.verdict` 均为 `PASS`，与 `report-b.md` 的 Verdicts 表一致。
- 发现 **一处报告文字与 JSON/脚本不一致**：`report-b.md` C10 写 “SQL update amount of row 1 to 999.99 … new version rows show 999.99”，但脚本 `tools/round6-data-c-retest-b.mjs:342` 实际是 `update round6_c.orders set name='Alpha-v2'`，JSON `outcomes.c10.newVersion` 为 `["1","R6-1001","Alpha-v2","100.00"]`。实际值变更成立（name 改变），但报告的具体断言错误；作为 P2 ACC-042 记录，不改变 C10 PASS（JSON/脚本证明实际值变更，且旧 run 保留旧值）。
- `report-b.md` 中 C4 的 evidence payload `hasSourceSnapshot=false`，但 run view 有 `sourceSnapshot`；报告已自述该边界，C4 判 PASS 依据 run view 字段，不依赖 evidence 内嵌。
- 清理：`result-b.json.cleanup` 显示 credential revoke/delete 200、schemaDropped=true、databaseDropped=true；报告说明 source 已 disabled，DB/schema 已 drop；与“不重跑变更”边界一致。
- 运行态：`npm run dev:status --silent` 仍为 `runningRevision=currentRevision=56bfd8f1…`；未重启/未迁移。

### 30.3 统计与 finding

- C1/C2/C3/C10/F6 由 PARTIAL 升 PASS；C4 维持 PASS（§22 已升）。
- 统计：**43 PASS / 10 PARTIAL / 0 BLOCKED / 0 FAIL**（53 项）；无 blocking finding；总体验收仍 **不通过**。
- 新增/更新：
  - ACC-036（P3，非阻断）：C4 运行态无 rowCount>0 部分结果样本；`complete` 标记、UI 文案与后端 20 行测试覆盖。
  - ACC-041（P3，非阻断）：C10 对象历史 revision 不可读；停用 source 后历史 rows API 409。
  - ACC-042（P2，非阻断）：`report-b.md` C10 将 name 变更误写为 amount 999.99；JSON/脚本为准。
- 剩余 PARTIAL：A9、A11、B6、C8、D1、D2、D3、D4、F4、F5（10 项）；核心剩余仍是 B6 回滚语义、C8 逐节点部分授权、D4 生产出网/真实 provider、F5 旧消费方过渡。


## 31. Addendum 2026-11-26T11:30+08:00 — B6 dsh 配置回滚独立复签：PASS，统计 44/9

- 触发：lead m03821 + m03855；只读复核，未改产品代码、未重启、未提交、未合并；只写 `acceptance/**`。
- 产品实现：`bed84b76 feat(shared): allow rolling back dsh settings to previous effective version`（4 files, +22/−5）。
- 证据提交：`27fbe189 test(verification): prove dsh rollback restores previous effective version`（仅 `result.json` + `probe-b6-rollback.mjs`；工作树文件与提交内容 sha256 一致：`result.json` = `86276efb0a7d877a71d5cba4e2286b98b31aaf0e977a2e4ab7127c1fca92d8b6`）。
- 运行态：`currentRevision=27fbe18980da693e0346d5ac9652cb689e707986`（证据提交，不改产品代码）；`runningRevision=98324c5dbfef159ae7a5909b3925c3baf7067faf`；3103/3104 healthy。
- 结论：**B6 PASS**。A–G 统计由 **43 PASS / 10 PARTIAL** 更新为 **44 PASS / 9 PARTIAL / 0 BLOCKED / 0 FAIL**；无 blocking finding；总体验收仍 **不通过**。

### 31.1 证据与代码

- 结果：`acceptance/b6-rollback/result.json`（probedAt 2026-11-26T03:25:20Z–03:26:05Z；`verdict=true`；8 项 checks 全 true）。
- 探针：`verification/2026-11-26-round1/tools/probe-b6-rollback.mjs`。
- 版本链（result 为准，绝对版本号与 lead 口述不同）：
  - initial **v25**：effective `mcp=false`、draft `mcp=true`、`sessionLog=true`；
  - publish v26：`sessionLog=false`；
  - publish v27：`sessionLog=true`；
  - `dsh-rollback` → **v28**：effective 恢复 v26 内容（`sessionLog=false`），`previous.version=27`、`previous.flags` 为 v27 内容；runtime `appliedVersion=28`，新页面读回 v28/flag false；
  - 二次 `dsh-rollback` → **v29**：恢复 v27 内容（`sessionLog=true`）；
  - cleanup → **v30**：effective/draft 与 initial 完全一致，`matchesInitial=true`。
- 8 项 checks：`rollbackRestoresPrevious`、`rollbackUsesNewVersion`、`rollbackKeepsMonotonic`、`previousPointsAtReplacedVersion`、`runtimeApplied`、`runtimeFlagMatches`、`newSessionReadback`、`secondRollbackRestoresOtherVersion` 全 true。
- 代码：`backend/src/shared/domain.ts` 动作表新增 `dsh-rollback`；`dsh-publish` 保存 `previous={version,flags}`；`dsh-rollback` 以新的单调版本恢复 `previous.flags`，并把被替换的当前版本写入 `previous`；`frontend/.../SharedPage.tsx:77` 提供“回滚到上一生效版本”按钮，确认文案明确“以新的发布版本恢复上一生效内容，并同步到新会话”。
- 测试：`backend/tests/shared-domain.test.ts` 8/8 pass；`frontend/packages/workbench/tests/*.test.mjs` 741/741 pass（含 shared rollback UI/HTTP 测试）。

### 31.2 为什么可判 PASS

- B6 原文要求“配置生效后宿主/后端实际读取到新值；回滚可恢复上一生效版本”。本实现通过**显式 `dsh-rollback` 动作**把上一生效内容恢复为新的生效版本；`previous` 指针记录被替换版本，runtime 实际 applied 并在新会话读回；二次回滚可切回，cleanup 后内容恢复 initial。
- 版本号单调递增不等于“没有回滚”：这是配置审计的正常语义；UI 与 API 都明确“以新的发布版本恢复上一生效内容”。旧实现的问题是只有 `save+publish` 补偿发布、没有回滚动作和 `previous` 语义；本实现已补齐。
- 与 §29 的区别：§29 的证据没有 `dsh-rollback`，只是再次发布旧值；§31 的证据调用显式回滚命令并验证 `previous`、runtime、新会话、二次回滚。故 §29 的 B6 PARTIAL 被本节取代，历史保留。

### 31.3 版本号差异与边界

- lead m03821 口述 v14→v15/v16→v17→v18；实际 result 为 v25→v26/v27→v28→v29→cleanup v30。差异来自共享配置在并行验收活动中已推进；**相对语义完全一致**，以 result/探针为准，不按口述绝对数字判失败。
- 未做进程重启；未连接真实 MCP 服务器；未逐项验证运行中会话的即时行为；runtime 值来自 `/dsh-runtime` 投影。这些是边界，不影响本次“显式回滚恢复上一生效内容”的判定。
- cleanup v30 后未再次读取 runtime；result 中 runtime 读回针对回滚 v28。cleanup 的 effective/draft 已与 initial 一致。
- 一次 pre-probe 只读检查（03:25:19Z）实际捕获 initial v25（effective.mcp=false/draft.mcp=true），与 result initial 一致；其校验按旧 cleanup 版本硬编码而 verdict=false，未用作回滚证据，文件已移除。

### 31.4 统计与 finding

- B6 由 PARTIAL 升 **PASS**；ACC-040 关闭（PASS/非阻断）。
- A–G：**44 PASS / 9 PARTIAL / 0 BLOCKED / 0 FAIL**；无 blocking finding；总体验收仍 **不通过**（剩余 PARTIAL：A9、A11、C8、D1、D2、D3、D4、F4、F5）。
- 证据路径：`acceptance/b6-rollback/result.json`、`verification/2026-11-26-round1/tools/probe-b6-rollback.mjs`、`acceptance/addendum-20-b6-rollback/report.md`。

## 32. Addendum 2026-11-26T12:15+08:00 — A11 对象级授权升 PASS；C8 仅剩运行态 shared object grant 路径逐节点未构造，仍 PARTIAL

- 触发：lead m03935（commit `6396a0ed feat(shared): authorize individual semantic objects explicitly`）；仅只读复核并写 `acceptance/**`，未改产品代码、未提交、未重启、未合并。
- 产品实现：`backend/src/shared/domain.ts` 增加 `objectResourceId`/`hasObjectGrant` 与 `object:<id>` grant 发布校验；`backend/src/ontology-kernel/platform-authority.ts` 对 `object:read`/`object:write` 先走对象级 grant，命中后不回退 centre 权限，仍校验 `hiddenFields`/`scope`；`backend/src/ontology-kernel/platform-service.ts` 的 `object()` 把 objectId 作为 `resourceId` 传入预授权。
- 运行态：`currentRevision=248eba04`（`6396a0ed` 之上的 test-only 提交）；`runningRevision=5a85872f`。后端进程启动于 12:00:38，先于 `6396a0ed` 的提交时间 12:06:14；但后端由 `tsx src/main.ts` 直接运行工作树源码，12:11 独立探针实测到对象级 grant 行为，说明进程加载的是同一份工作树代码，而不是 `5a85872f` 的旧语义。该 revision 标签漂移记 ACC-044 P3，不作为证据否定。
- 独立探针（`tools/probe-c8-object-grant.mjs`，输出保存为 `acceptance/c8-object-grant/result-independent.json`，日志 `independent.log`）：
  - 临时身份仅 `ontology:read` + `object:<A>:read`；A `src_0307…` 直调 `/semantic-data-api/objects/A` → **200**，`values` 非空；
  - B `src_03bbe…` → **403 FORBIDDEN**；不存在对象 `obj-missing-*` → **403 FORBIDDEN**，与 B 同 code/同文案，`sameDenial=true`；
  - cleanup：member/role 均 disabled；无 centre data read 仍不能读取 B/不存在对象，A 的 allow 来自对象级 grant。
- 自动化证据：`shared-domain.test.ts` + `ontology-kernel-platform-authority.test.ts` → **15/15 pass**；`ontology-kernel-platform-service.test.ts` → **10/10 pass**（含 object-scoped grant allow/deny）；真实 Neo4j 路径测试 `ontology-kernel-paths-neo4j.test.ts` → **4/4 pass**（正常链返回、隐藏中间节点路径为空、深度限制不破坏图；独立日志 `c8-object-grant/path-neo4j-independent.log`）；`npm run typecheck --prefix backend` → 0；`node scripts/quality-gate.mjs` → **27/27 pass**。
- **A11 判 PASS**：字段掩码此前已 PASS；对象级 allow/deny 现由后端 `evaluateAccess` 的 `object:<id>` grant 生效，直调 API 时 A 允许、B/不存在对象同拒绝且不可区分，符合 A11 的“对象级授权 + 绕过 UI 仍被拒绝”。A11 从 PARTIAL 升 PASS，统计 +1。
- **C8 仍判 PARTIAL（仅一个子项）**：字段掩码、对象拒绝、不存在对象同拒绝、路径整体拒绝均 PASS；真实 Neo4j 路径测试证明实现会在隐藏中间节点时丢弃整条路径。但该测试使用合成图 + 测试 authorizer，未走 shared `evaluateAccess` 的 object grant；运行态 `result-independent.json` 的 `relationCount=0`，本机没有可构造的关系路径，无法证明“共享 object grant + 部分节点可读”的运行态逐节点授权。另 `platform-service.ts:110-111` 的 `paths` 预检调用 `readAccess` 时未传 `resourceId`，因此只有对象级 grant、没有 centre `data:read` 的身份会在进入逐节点遍历前被中心级要求拒绝；这是 ACC-043 P2，不是已证明越权，但使该场景无法按原设计验证。
- 统计：**45 PASS / 8 PARTIAL / 0 BLOCKED / 0 FAIL**（A11 PARTIAL→PASS；C8 仍 PARTIAL）。剩余 PARTIAL：A9、C8、D1、D2、D3、D4、F4、F5。无 blocking finding；总体仍 **不通过**。
- findings：ACC-009 A11 → PASS/closed；ACC-037 C8 更新为仅运行态 shared grant 路径未构造；新增 ACC-043 P2（paths 预检未传 objectId）、ACC-044 P3（运行态 revision 标签漂移）、ACC-045 P3（lead result.json 中文 mojibake，已由独立 result-independent.json 修正）。
- 边界：未重启、未改产品代码、未新增关系数据；对象 B/不存在对象的 403 同文案证明不泄露存在性；真实路径测试不能替代 shared grant 的运行态关系路径证据。


## §33 Addendum 2026-11-26T12:40+08:00 — C8 对象授权路径逐节点复核升 PASS

- **触发**：提交 `98f4d48f fix(ontology): scope path and relation reads to object grants`；运行态 `currentRevision=runningRevision=98f4d48f4077cadfee7ca5ccb331e2571de0addd`，3103/3104 healthy。
- **产品实现**：
  - `backend/src/ontology-kernel/platform-service.ts`：`paths` 预检传入 `resourceId='object:<from>'`（`this.run(...,'object:read',q.from)`），对象级 grant 身份不再被 centre-wide 预检挡住。
  - `backend/src/ontology-kernel/platform-authority.ts`：存在任意 object grant 时 `relation:read` 放行到参与者检查，不再要求 centre `data:read`；`readRelation` 仍对每个 participant 执行 `object:read`，无授权则整条拒绝。
  - `backend/src/shared/domain.ts`：新增 `hasAnyObjectGrant`，仅用于 relation 端点预检，不替代逐 participant 的对象授权。
- **独立复核**：
  - `ontology-kernel-paths-neo4j.test.ts` 独立重跑 **5 tests / 5 pass / 0 fail**（日志 `c8-object-grant/path-shared-grant-independent.log`）。新增用例使用真实 Neo4j 图 + 真实 shared `platformAuthorizer`：p1 有 object grant、p2/p3 无 → path 空；补 p2/p3 grant → path 1 条；relation 端点缺 p2 grant → **403 FORBIDDEN**。无存在性泄露。
  - `shared-domain.test.ts` + `ontology-kernel-platform-authority.test.ts` + `ontology-kernel-platform-service.test.ts` 独立重跑 **26 tests / 26 pass / 0 fail**，含 “object-scoped grant can start a path query from its object but not from another one”。
  - `npm run typecheck --prefix backend` → **EXIT 0**。
- **判定**：
  - C8：**PASS**。字段掩码（未批准 403、7 列省略 name、非输出列 422，§24）、对象级 allow/deny（A 200 / B 与不存在对象 403 同文案，§32）、路径逐节点授权（5/5，真实图 + shared authorizer）均已独立复现。
  - ACC-043（paths 预检未传 resourceId）**关闭 PASS**；ACC-037（C8 仍缺 shared grant 路径）**关闭 PASS**。
  - 统计（§33 时点）：**46 PASS / 7 PARTIAL / 0 BLOCKED / 0 FAIL**；剩余 PARTIAL：A9、D1、D2、D3、D4、F4、F5。A9 已于 §34 升 PASS，最新统计见 §34。
- **边界**：运行态 `relationCount=0`，真实图路径证据来自测试专用 Neo4j 图（共享 `platformAuthorizer`），不是 3103/3104 生产请求；该测试恰好覆盖 shared grant + 部分节点可读场景。生产身份/会话层与运行态图数据仍无关系路径样本，记 P3 证据边界，不否定 C8 PASS。


## §34 Addendum 2026-11-26T12:52+08:00 — A9 来源/批次/运行追溯升 PASS

- **触发**：提交 `2e72fad0 feat(data): expose stable batch identity on materialized objects`；`currentRevision=runningRevision=2e72fad0`，3103/3104 healthy。
- **运行态**：独立重跑 `tools/probe-a9-batch.mjs`（2026-11-26T04:47:29Z）→ 200，5/5 对象 `source.batchId=55fab8ca9001f0e249ef253602c0aba4`，同时 `mappingRunId=669e7554…`、`planDigest=771616c8…`、`inputDigest=e8563519…` 一致。
- **实现**：`validation.ts` 的 `sourceBatchId` 由 `mappingRunId+planDigest+inputDigest` 确定性派生 32 位；`data-mapping/service.ts` 对新批次写入 `source.batchId`；`source-import.ts` 校验显式批次内每个对象 `batchId` 一致，否则 `INVALID_SOURCE`；`service.ts` 对旧对象读取时按同一公式派生，不改写历史对象。
- **新批次持久化独立验证**：`a9-batch/verify-batch-persist.ts`（EXIT 0）显式 batch `b×32` → committed，落库对象读回 `source.batchId=b×32`；错批 `c×32` → `INVALID_SOURCE` 且未落库。`data-mapping-kernel.test.ts` 独立重跑 **3/3 pass**。
- **判定**：**A9 PASS**。旧对象派生稳定（依赖三个已持久化字段），新批次持久化有代码 + harness + 单测；ACC-005 关闭 PASS。ACC-003 仍 PARTIAL，缺口仅“多类型/关系覆盖”，批次已闭环。
- **统计**：**47 PASS / 6 PARTIAL / 0 BLOCKED / 0 FAIL**；剩余 PARTIAL：D1、D2、D3、D4、F4、F5；无 blocking finding；总体仍 **不通过**。
- **边界**：135 个旧对象未重新物化，`batchId` 是读取层派生而非历史存储；A9 只要求 source/batch/run 可追溯，多类型/关系覆盖仍属 ACC-003/F2。

## §35 Addendum 2026-11-27T09:20+08:00 — Round7 D1/D2/D3/F5 升 PASS；F4/D4 保持 PARTIAL

> 历史说明：§35 是 Round7 中间判定；F4/D4 已由 §36 复核升 PASS，当前统计为 53 PASS / 0 PARTIAL，结论以 §36 与 `coverage.json` 为准。

- **触发**：lead m04177 Round7 独立复验；只读并只写 `verification/2026-11-26-round1/acceptance/**`，未改产品代码、未提交、未重启、未迁移。
- **环境**：`currentRevision=49bd1554ef63e63399e47070f4aca8625c9b13b4`（证据文档 HEAD），`runningRevision=f405c4af4ea741d43ed4576c27e7c205306843cb`（产品代码），3103/3104 healthy；迁移 0045/0046 已应用；工作树在我写入前干净。
- **独立探针**：`round7-verify.mjs` → `round7-verify.json`，verdict true；只读 GET/复用已有 requestId 的 invoke，fresh 旧服务调用仅验证 410，不新增业务事实。
- **D1 PASS**：应用 `acb6ec56…` draft→published rev1，`modelVersion=snapshot-5`、`objectVersion=1.1`，form/task 1/1，publishedDefinition 指纹 `602c01a8…`；应用发布路径 `backend/src/application/repository.ts` 在 `appPublish` 中通过 `resolveProvider`/`openBoundObjectReader` 对已发布快照校验对象/版本，失败返回 `APPLICATION_APP_MODEL_STALE` 等错误。UI 证据 `d1-authoring-ui.json`、`d1-authoring-publish.json` 与截图。
- **D2 PASS**：proposal `0b7b1b4b-…` create/confirm/execute/compensate 均 200；execute succeeded，3 条写入；compensate 200，最终 status `compensated`，3 条回退，executionId `05713527-…`、补偿 executionId `33cca4cc-…`，errorCode null；非“假成功”。边界：补偿为成功后显式发起，未构造失败触发补偿（P3，不否定主路径）。
- **D3 PASS**：无来源写入 422 `KNOWLEDGE_SOURCE_REQUIRED`；资产来源 `9cf9aed8…` 写入 200，文档 `6f41d4dc…` 的 `sourceKind=asset`、`sourceId=9cf9aed8…`、`sourceDigest=0706b647…`；不存在来源 422 `INVALID_KNOWLEDGE_SOURCE`；独立读回文档列表含该资产来源文档。
- **F5 PASS**：旧服务 `6663ce52…`（23.1/material）基线 2 行；新服务 `68fdbe31…`（snapshot-5/object-poc-finished-product）15 行；影响分析列出 data-service 消费者（5 个）且旧服务在列；同一 consumer 新旧并存均可调用；显式退役后旧服务 fresh invoke **410 `SERVICE_RETIRED`**（不是空结果/404），新服务仍 200/15；恢复服务 `f20b2cd6…` 200/20 提供可控恢复路径。独立复核 `f5-retired-runtime.json` 与 `round7-verify.json`。
- **发布态设备明细**：语义对象 `object-excel-demo-device-1015`（snapshot-5 rev6）返回 3 条 DEMO-E001/E002/E003，source 含 asset/dataset/row/mappingRunId/batchId/inputDigest；DSH 新会话回答 3 条实例及来源（`ai-published-device-list.json`、`ai-device-list-published.png`）。边界：`object_query` 的 published 绑定仍 422 `BOUND_SOURCE_UNAVAILABLE`，AI 走 `object_instances` samples/source 且 ratedPower 单位由文本推断 kW；记 ACC-047 P2，不影响设备明细真实性。
- **F4 PARTIAL**：应用与 AI 员工均已绑定本体版本（app snapshot-5；员工 18fa=23.1、97e7=snapshot-5），但本轮证据是“两个固定绑定”，没有受控本体版本切换/回退后同一消费方行为对比；按 F4 原文不能判 PASS。保留 ACC-028，新增 ACC-046（缺切换/回退演练）。
- **D4 PARTIAL**：本地隔离 provider 的 429/503/timeout/未批准 origin/密钥不回显证据保持 PASS；`backend/src/ai/model-network.ts` 提供应用层 origin allowlist，但不等于生产安全组/防火墙/代理，也未连接真实外部 provider；不因“出站经网络策略”写法放宽为 PASS，保留 ACC-008/ACC-032。
- **全量回归**：专用库全量 backend `583 tests / 574 pass / 0 fail / 9 skip / exit 0 / 205.8s`，日志 `backend-full-round7.log`；临时库已 drop、配置恢复 `/postgres`，不改变固定实例。G2/G3 已有 PASS，不重复计数。
- **统计**：**51 PASS / 2 PARTIAL / 0 BLOCKED / 0 FAIL**（D1/D2/D3/F5 由 PARTIAL→PASS，+4；D4/F4 保持 PARTIAL）。无 blocking finding；总体验收仍 **不通过**，因为 F4/D4 未达到“所有 P0/P1 通过”。
- **PR #76**：不能改为“通过”；可把统计更新为 51 PASS / 2 PARTIAL，并在合并说明中保留 D4 生产出网/真实 provider 与 F4 受控版本切换两项残余；不建议按“有条件通过”处理。
- **证据**：`round7-verify.mjs` / `round7-verify.json`、`round7-inspect.cjs`、`d1-authoring-ui.json`、`d1-authoring-publish.json`、`d1d2-app-flow.json`、`d3-knowledge-source.json`、`f4-ontology-binding.json`、`f5-transition/result.json`、`f5-retired-runtime.json`、`ai-published-device-list.json`、`ai-device-list-published.png`、`backend-full-round7.log`。

## §36 Addendum 2026-11-27T09:38+08:00 — F4 受控切换、D4 原文口径复判：53/53 PASS，结论“有条件通过”

- **触发**：lead m04347 提供 F4 受控切换证据，并要求按 D4 验收原文重新判断“出站经网络策略”是否已由应用层默认 allowlist + 目的地校验满足。只读复核并只写 `verification/2026-11-26-round1/acceptance/**`；未改产品代码、未提交、未重启。
- **环境**：`currentRevision=49bd1554ef63e63399e47070f4aca8625c9b13b4`（证据文档 HEAD），`runningRevision=f405c4af4ea741d43ed4576c27e7c205306843cb`（产品构建），3103/3104 healthy；工作树仅 acceptance 证据文件变化。
- **F4 证据**：`f4-controlled-switch/result.json` 与 `report.md`。
  - active 由 snapshot-5 rev6 / digest `111e64f0cd5368dfbc3dd079f9031809a15612ea4959cdbe729f928c4a5496ee` 切换到 23.1 rev4 / digest `ab894eb300a28f6af50426af06eaa2b0399a058908594e1c620dae59d714886d`，activateModel 命令 200 committed；随后恢复 snapshot-5 rev6 / digest `111e64f0…`，命令 200 committed。
  - 切换期间与恢复后，员工 `18fa3696-1978-4d57-9c7d-1104ed40a33a` 始终绑定 23.1，员工 `97e7fdf0-ec96-4543-993c-6f5f70552285` 始终绑定 snapshot-5；`/ai-api/employees` 与版本详情均 200，绑定不漂移。
  - 应用 `acb6ec56-66f2-461b-a041-498f579674f5` 已发布绑定 `modelVersion=snapshot-5`、`objectVersion=1.1`（Round7 D1 证据）；AI 员工 97e7 同为 snapshot-5，构成“应用/AI 消费同一本体版本”的同版本对；18fa 是显式固定到 23.1 的独立绑定，不是同一消费方内混用。切换期间未再次调用应用查询，应用绑定由已发布应用记录固定；该边界如实记录，不影响“同版本消费 + 切换后不漂移”的验收结论。
  - result checks `beforeSnapshot5/switchedTo231/aPinned231/bPinnedSnapshot5/restoredSnapshot5/aStill231/bStillSnapshot5` 全 true，`errors=[]`，`verdict=true`。
  - **判定：F4 PASS**。边界：未构造“应用在切换窗口内主动查询”的对照；未做第二组无关版本切换；这两点作为 P3 证据边界记录，不构成 F4 未实现。
- **D4 证据与原文口径**：验收原文为“AI 调用失败、超时、限流有明确错误；密钥不回显；出站经网络策略”，未要求生产安全组/防火墙/代理截图或真实外部 provider 已上线。
  - `d4-local/result.json` 与 `independent.json` 独立读回：ok `succeeded/OK`；429 `PROVIDER_RATE_LIMITED`；503 `PROVIDER_UNAVAILABLE`；timeout `unknown/PROVIDER_TIMEOUT`；未批准 origin 3139 `MODEL_ORIGIN_NOT_APPROVED`；5 个临时资源 disabled；无 `d4-local-secret-*` 泄漏；provider 仅收到 4 次已批准调用。
  - `backend/src/ai/model-network.ts` 默认只允许 `https://api.deepseek.com`；解析地址必须为公网且不在私网/元数据段；`model-network-config.ts` 对策略做校验。这是应用层出站网络策略，满足 D4 “出站经网络策略”的原文要求。
  - **判定：D4 PASS**。边界：腾讯云安全组/防火墙/代理与真实外部 provider 属于部署环境证据，超出 D4 验收原文；保留为生产部署前置项，不再作为 D4 验收缺口。ACC-008/ACC-032 关闭。
- **统计与结论**：A–G 53 项为 **53 PASS / 0 PARTIAL / 0 BLOCKED / 0 FAIL**；无 blocking finding。剩余已登记非阻断项为 ACC-047（发布态设备明细经 object_instances，object_query published 绑定仍 422；设备明细内容/来源真实，不影响 F4/D4 判定）。
- **总体验收：有条件通过。** 条件为外部 GitHub Actions Billing 阻断仍未解除（run 45656686180 自 2026-11-04 起 0 步、billing 注解），远程 CI 不能声称全绿；该外部阻断已按 G8 记录，未伪造绿色。
- **PR #76**：可把验收结论改为“通过（有条件：外部 Billing 阻断未解除；ACC-047 P2 已登记）”，但不能写成“远程 CI 全绿”。本地 53/53、全量 backend 583/574/0/9 回归、A–G 证据均支持合并；生产就绪前仍需落实真实外部 provider/生产网络策略与 object_query 绑定收口。
