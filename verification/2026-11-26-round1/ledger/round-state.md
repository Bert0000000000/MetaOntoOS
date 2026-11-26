# Round 1 — 2026-11-26

## 基线

- 开始时间：2026-11-26 00:47（Asia/Shanghai）
- 分支：`audit/round1-2026-11-26`（从 `fe794d58` 切出，承载既有未提交 WIP，不丢弃）
- 实例：3103 / 3104；`dev:status` platformRunning=true, apiRunning=true
- runningRevision=860e6ed3，source HEAD=fe794d58（HEAD 仅文档提交）
- 目标停止：2026-11-27 07:00；小时轮次 schedule-35b84164-abcb-4f32-bae9-fc3ba24bab83（01:00–06:00，共 6 次）

## 既有未提交 WIP（非本轮产出，保留待审）

23 个已跟踪文件，+4856/−3463。主题：
- DSH `0.2.1-alpha.5` → `0.2.3-alpha.2`（package.json/lock）
- `agentTeamBundle` 从 native feature bindings 退场（0.2.3 官方内置）
- CSS 旧变量 `--text-secondary/--border-color/--background-*` → `--moo-color-*`
- 对应 dsh-workbench 测试同步调整
- 时间戳 2026-11-18/23，早于 HEAD 的 11-25 文档提交；由 audit-dsh 审计是否可提交

未跟踪且不属本轮：`.rsi/`、`.archify/`、`graphify-out/`、`integrations/dsh-workbench/package-lock.npmmirror.json`、`scripts/verify-phase5-local.ps1`、`backend/scripts/rehearse-g5-models.ts`。不纳入本轮提交。

## 代理

| 代理 | 范围 | 证据 |
| --- | --- | --- |
| audit-semantic | 本体中心 × 配置中心；交叉数据中心消费 | `v1-semantic-config/` |
| audit-data | 数据中心 × 应用/AI 中心；交叉本体发布→服务 | `v2-data-app/` |
| audit-dsh | DSH 框架 × 平台稳定性 × 门禁；WIP 审计 | `v3-dsh-platform/` |
| pm-ontology | 全链路本体管理产品设计评估 | `pm/` |

## 轮次门禁

- [x] 三份审核报告完成且证据可复现
- [x] 缺陷去重分级并登记 GitHub issue（33 个）
- [x] 新错误沉淀 lint 规则 + 自测（LINT-01..06，25/25 gate）
- [ ] 修复代理完成并附测试（P1 已闭环；P2 仍有开放项）
- [ ] 产品验收通过（**不通过**：24 PASS / 25 PARTIAL / 4 BLOCKED，Addendum 05；唯一阻断 F3）
- [ ] 合并 main 并推送（验收未过，不合并）
- [x] 文档/证据归档（本目录）

## 本地质量门（2026-11-26 01:02 实测）

`node scripts/quality-gate.mjs` 对当前工作树（含既有 WIP）结果：18 项检查，通过 17，警告 1，失败 0。唯一警告 `REL-03`（实现改动但 docs 未同步），符合“WIP 待审”状态。证据：`v3-dsh-platform/quality-gate.log`。

## 外部阻塞（P0，非代码可修）

私有仓库 GitHub Actions 自 2026-11-04 后未再成功。最近 run `45656686180`（`fe794d58`）全部 job 在 2–3 秒内失败，0 steps、无 runner；check-run annotation 原文：

> The job was not started because recent account payments have failed or your spending limit needs to be increased. Please check the 'Billing & plans' section in your settings

- Actions 本身 `enabled=true`，action pin SHA 均有效；`ubuntu-24.04` 标签正常。
- 结论：需仓库所有者处理 GitHub Billing / spending limit；在此之前无法获得远程绿色 CI。
- 应对：本地跑全量质量门并留证据；远程 CI 红如实记录，不伪造绿、不以 `[skip ci]` 掩盖。无分支保护（私有免费版），技术上可直推 main，但必须等验收通过。
- Tencent deploy 均为 skipped，未触发生产发布。
- 2026-11-26 03:18 PR #76 的 CI run `45683871864` 仍是同一 annotation；所有 check 在 2–3 秒内失败、0 steps。证据保留在本节，不重试刷绿。

## 已完成审核（2026-11-26 01:13）

- **audit-dsh**：P0=0，P1=3，P2=7。报告 `v3-dsh-platform/report.md`。P1 集中在 0.2.3 测试迁移未完成（`personal-runtime-image.test.mjs` 仍用 `overlays/PROFILE_TEMPLATES`，0.2.3 读 `context.overlayPaths`；31 fail）、构建 mirror 断言 digest 过期、运行实例与 `integrations/node_modules` 仍是 0.2.1-alpha.5。P2 含 3104 直连缺安全头、platform.log 无时间戳、个人容器无 HEALTHCHECK、模型目录刷新静默失败、Neo4j 文档端口漂移、未跟踪生成物等。
- **pm-ontology**：结论“内核够硬、产品层不够全”；Top 5 P0：发布申请/审批门禁、兼容性与迁移门禁、版本/代际/生效/回滚语义、废弃退役闭环、治理元数据/字段级权限/审计。设计文档 `pm/ontology-fullchain-design.md`，缺口矩阵 `pm/gap-matrix.json`（16 项）。其建议的 Batch 1 为 2 周，本轮不能宣称完成，只能选可验证的纵切并保留设计。
- 已派 `fix-dsh-tests` 修 aud-dsh-01/02/10；`backend/src/app.ts` 已补 3104 直连安全头（`X-Content-Type-Options: nosniff`、`Cache-Control: no-store`），`backend/tests/api.test.ts` 已加断言并单测通过（3/3）。运行实例未重启，线上 3104 头验证待重启窗口。

## 本轮修复与运行态复验（2026-11-26 02:45）

- 提交：`fee3de9e`（DSH 0.2.3 + 测试迁移）、`12762261`（审计缺陷修复 + lint 防复发）、`0b6bbb6d`（证据与 issue 台账）。
- DSH 测试：`node --test integrations/dsh-workbench/test/*.test.mjs` → 580 tests / 579 pass / 0 fail / 1 win32 skip；typecheck 0。
- 前端/后端：workbench 725 pass；frontend typecheck/build pass；backend typecheck 0；targeted backend 5+3+3 pass；quality-gate 24/24 exit 0。
- 固定实例已重启到 `0b6bbb6d`（3103/3104 healthy），运行态冒烟 9/9：
  - 登录 → `/workbench` 正常，五中心导航可见；
  - A6：对象编辑器出现“返回本体列表”，点击回到 34 对象列表；
  - `GET /metaontoos-platform/ontology-kernel-api/models/local-ontology/versions/999` → 404 `MODEL_NOT_FOUND`；
  - `POST /metaontoos-platform/knowledge-api/search {"query":"设备"}` → 200，命中“设备维护说明”，无 U+FFFD；
  - `/metaontoos-platform/ai-api/employees` → 200；
  - 3104 `/health` 与匿名 401 均带 `X-Content-Type-Options: nosniff`、`Cache-Control: no-store`；
  - `/` 200（构建后的 409 已通过重启消除）。
  - 证据：`acceptance/runtime-smoke/result.json`，脚本 `tools/runtime-smoke.mjs`。
- 仍未闭环：P1 #44 工作台偶发 `ws://127.0.0.1:9230/ingest` 403 / 插件流 403（本次 UI 能渲染，正在由独立验收判定）；P2 #50/#53/#55 保留；#44 若验收仍判 P1，则本轮不得宣称全部 P1 通过。

## 独立验收（2026-11-26 02:59）：不通过

- 报告：`acceptance/report.md`（STATUS: DONE），53 项 A–G：22 PASS / 20 PARTIAL / 11 BLOCKED / 0 FAIL；结论**不通过**，不是修复回归。
- 阻断：ACC-001 无已发布数据服务（F3/C7/C8）；ACC-002 应用中心无正式动作、执行策略不足（D1/D2/F4）；ACC-003 mapping/sync 有记录但 `objects total=0`，事实未物化（F2）；ACC-004 全量 backend 17 项需专用验收库 + `METAONTOOS_ACCEPTANCE_MUTATIONS=true`（G2）。
- 修复复核全部 PASS：#43/#48/#49/#52/#58/#59、DSH 0.2.3 测试迁移、#47、#57；#44 主症状未复现，降级 P2 残留。
- 验收建议：专用验收库跑全量 backend；发布唯一应用执行策略；提供已发布数据服务并物化至少一条 F2 事实；补 G7 issue→fix 映射。
- 映射物化复核（03:28，仍不改变结论）：从既有 BOM plan 重建指向 active v23.1 的 run `669e7554-b7be-4644-b129-4701c18c5714`，check `ready`/0 issues，apply `committed`/`materializeObjects`，coverage `committed`；但对象查询仍因 `BOUND_OBJECT_UNBOUND`（无 binding）与 `BOUND_VALUE_INVALID`（BOM 数值列空值）不可读，F2/F3/A9 仍 BLOCKED。证据 `acceptance/addendum-03-28.md`、`fixes/mapping/v231-materialize.json`，脚本 `tools/materialize-v231.mjs`。
- 后续配置（非产品代码）：已创建并发布“演示设备台账只读服务”`d25a8606-717d-4b94-8cbc-09cd178eaf8f`，只读 asset、3 列、maxRows 10；`local-operator` 已注册并批准；invoke 3 行、filter/limit/未知列/超限/404 契约均通过。证据 `acceptance/data-service/{result.json,contract.json}`，脚本 `tools/create-demo-service.mjs`、`tools/probe-service-contract.mjs`。该服务只覆盖 raw asset，不能替代 F3 的语义事实链路，验收结论仍以独立报告为准。

## 交付与 PR（2026-11-26 03:18）

- 分支已推送：`audit/round1-2026-11-26`（HEAD `07c74a0c`）。
- Draft PR：https://github.com/Bert0000000000/MetaOntoOS/pull/76（base main；明确标注“验收不通过，请勿合并”）。
- PR body：`verification/2026-11-26-round1/ledger/pr-body.md`，含修复清单、运行态证据、阻断项与合并策略。
- 远程 CI：run `45683871864` 全部 job 因 Billing/spending limit 启动前失败；PR 保持 Draft，不伪造绿。

## Round 2 复核（2026-11-26 03:55）

- 对 active `local-ontology@23.1` 的 mapping run `669e7554-b7be-4644-b129-4701c18c5714` apply 后，`GET /metaontoos-platform/semantic-data-api/objects?modelId=local-ontology&version=23.1` 返回 200，`pagination.total=135`，全部 `object-poc-material`；relations=0。
- 首条事实 source 含 `assetId=eab6c3...54mp5paZ`、`row=58`、`mappingRunId=669e7554...`、`planDigest=771616...`，说明 A9 对 material 类型可追溯。
- bound-object 查询仍不完整：draft 模式 20 个对象 200、9 个 `BOUND_VALUE_INVALID`；published 模式全部 `BOUND_SOURCE_UNAVAILABLE`（旧 release 快照不含 binding/source）。故 F2 从“完全无事实”修正为“135 条事实可读但仅一个类型、relations=0”，ACC-003 建议降为 PARTIAL，仍不足以判 PASS。
- ACC-002 仍阻断：active model 的 `maintain-partner` 无 `execution`、`partner-maintenance` 流程含 condition 步骤、identityRules 无 `runtime: exact-tuple@1`、partner 无正式对象发布；这些是模型语义/发布缺口，需产品纵切，不能靠 seed 策略绕过。
- 证据：`acceptance/addendum-03-55/{report.md,object-facts.json,bound-draft-query.json,probe-round2.json}`。
- 独立验收复签后统计：**23 PASS / 22 PARTIAL / 8 BLOCKED / 0 FAIL**；阻断 ACC-001（F3）、ACC-002、ACC-004；新增 ACC-026（bound-object published 旧快照缺 binding，P2）。
- 证据提交 `a0f931e1` 已推送；PR #76 body 已更新并追加 Round 2 评论。

## Round 3 复核（2026-11-26 04:13）

- ACC-004 / G2 在专用验收库跑通：`metaontoos_personal_ai_146ddc8ebf`（PG17，127.0.0.1:56422，schema 从本地库克隆并保留 ACL）。
- 命令：`NODE_ENV=test METAONTOOS_TEST_DATABASE_NAME=metaontoos_personal_ai_146ddc8ebf METAONTOOS_ACCEPTANCE_MUTATIONS=true npm test`（backend）。
- 结果：574 tests / 565 pass / **0 fail** / 9 skip / exit 0；duration 184506ms。9 个 skip 为平台/可选外部依赖，无失败用例被跳过。
- 跑完后 `backend/.local/{runtime-config,migration-admin}.json` 已恢复为原库；固定实例未重启。证据 `acceptance/addendum-04-13/backend-dedicated.json` 与 `backend-test.log`。
- 限制：这是本地专用库验收，不是远程 CI；远程 CI 仍受 GitHub Billing/spending limit 启动前失败。
- 已新增 GitHub #77（F3：数据服务不能按本体版本消费事实）与 #78（ACC-002：应用中心缺 action.execution/线性 flow/identity runtime/对象发布）。
- 剩余阻断：ACC-002 与 F3；两者均为产品纵切，不是单点配置/小修可解。
- 证据提交 `e2ac63f9` 已推送；PR #76 body 已更新为 24/22/7，并追加 Round 3 评论 `7173630237`，保持 Draft。

## 决策日志

- 保留既有 WIP，不在审计前回滚；若 audit-dsh 判定不可提交，则拆出修复项，不直接丢弃。
- 审核代理只读；所有产品代码写入由修复代理在 triage 后执行，按域拆分写范围。
- GitHub issue 由 lead 去重后统一创建，避免三代理重复开单。
- 合并前置条件：本地全量门禁全绿 + 独立产品验收通过；远程 CI 若仍因 Billing 红，在 PR/交付说明中标记外部阻塞，不阻塞本地合并决策，但不得宣称远程 CI 绿。

## Round 4 应用纵切（2026-11-26 04:35）

- 内核修复：`backend/src/ontology-kernel/controller.ts` 的语义命令校验误把 execution/runtime 的数值 `version` 当公开 ID；已仅对这两个位置的数值放行，字符串仍校验。单测 5/5，新增 LINT-06，登记 #79，提交 `08031bac`。
- 环境数据纵切：active `local-ontology@23.1` 克隆为 23.2，为 partner 补齐 action.execution（platform-property-update@1）、线性 flow、identity runtime `exact-tuple@1`，并将三条同名来源记录在 release snapshot 中改为唯一名称；发布 partner `1.1`，active revision 6。
- 应用中心实证：capability 200 `executable`/`HUMAN_CONFIRMATION_REQUIRED`；提案 `5dc89823-dbfa-4883-bea4-aadf7bb1bcf0` 确认/执行 200，3 条变更均 `partner-status:active`，errorCode null，executionId `db52aad0-39ed-4b70-ac65-d398f2ec38fc`；UI 显示“执行成功（持久化回执）/ partner v1.1 / 3 条·0”。
- 限制：这是环境数据纵切，证明既有内核 + application provider 在补齐模型数据后可执行，**不是产品功能实现**；#78 仍未关闭，真实产品修复只有 #79。
- 独立验收复核（Addendum 05）：ACC-002 由 BLOCKED 降为 **PARTIAL、非阻断**；D1/D2/F4 均 PARTIAL。总统计 **24 PASS / 25 PARTIAL / 4 BLOCKED / 0 FAIL**，剩余 4 项 BLOCKED 为 C5/C6/D4/F3，**唯一阻断是 ACC-001/F3**。新增 ACC-027（`release-snapshot.json` 是首次 seed 的过期证据，P2）与 ACC-028（F4 AI 版本一致性未覆盖，P2）。
- 证据：`acceptance/addendum-05-app-slice/report.md`、`acceptance/app-slice/{independent-round4.json,independent-round4.mjs,v11-result.json,confirm-result.json,ui.png,ui-executed.png,draft-23.2.json}`；脚本 `tools/seed-partner-release-v11.mjs`、`tools/confirm-partner-proposal.mjs`、`tools/probe-app-ui.mjs`。`release-snapshot.json` 不可作为 1.1 唯一身份证据（ACC-027）。
- 结论：总体验收仍不通过，但阻断已收窄为 F3；不合并 main，不把 D1/D2/F4 写成 PASS。

## Round 5 F3 语义数据服务（2026-11-26 05:25）

- 产品实现：数据服务新增 `semantic` 来源，固定 `modelVersion` + `typeId`；`PlatformKernelService.semanticTable` 在单 lease 内读取已发布模型对象，按 `object:read` 逐字段授权（hidden 属性整列省略），固定 `objectId`/`revision` 列，行数上限 1000、结果 2 MiB 上限、数据修订变化返回 409。
- 契约与前端：`DataServiceSource`、后端 parser、`DataServiceCatalogPanel` 来源/模型版本/对象类型/列选择、`http-data-service` 证据校验同步；不新增直连 Cypher/SQL 对外入口。
- 验证：backend 目标 `service-catalog` + `ontology-kernel-platform-service` **15/15 pass**；workbench **726/726 pass**；backend/workbench typecheck 0；frontend build 成功；gate **25/25 PASS**。
- 运行态：3103/3104 重启到 `f4bce24c`；探针 `tools/probe-f3-semantic-service.mjs` PASS，serviceId `32ce328b-a5ab-4c07-8b77-a0fc8ce153b7`，`local-ontology@23.1`/`object-poc-material` 返回 2 行、limit 1 返回 1 行，缺失模型 404，数字 version 422；evidence source digest `03f90059e46ae9c2058d7b6049a740917c190842980ea29de854b1e5a11bec4e`。
- UI 证据：`acceptance/f3-semantic/ui.png`，验证来源可选 `local-ontology · 23.1`、对象类型 `object-poc-material`、8 列投影。
- 状态：F3 产品实现与运行态证据已具备，但尚未经独立验收复签；不提前更新为 PASS，不关闭 #77，不合并 main。

### Round 5b 分页补齐（2026-11-26 06:00）

- 提交 `0ff7ce34 feat(data): paginate data service invocations`：`page/pageSize` 与 `limit` 互斥、`total/totalPages`、越界 422 `SERVICE_PAGE_OUT_OF_RANGE`；metric 禁止显式分页，semantic 1000 行窗口外的深页 422 而非静默截断。
- 验证：backend typecheck 0；`service-catalog` 7/7；一次性库 `data-services` 2/2；workbench 726/726；frontend build；gate 25/25。
- 运行态探针 PASS：`local-ontology@23.1/object-poc-material`，page1/page2 各 2 行且不重叠（total 135/totalPages 68），过滤 1 行；pageSize=1001、page=99999 422；缺模型 404；数字 version 422。
- 候选验收数据：`coverage.json` 更新为 **26 PASS / 24 PARTIAL / 3 BLOCKED / 0 FAIL**，F3/C7 转 PASS、ACC-001 关闭；待 product-acceptance 独立复签，lead 未自行宣告通过。字段权限运行态第二身份掩码正反例仍未构造；C5/C6/D4 仍 BLOCKED。
- 证据：`acceptance/f3-semantic/result.json`、`report.md` §16、`addendum-06-f3/`、`logs/*-f3.log`；提交 `c55f7cfe` 已推送。

### Round 5c 分页边界修复与独立复签（2026-11-26 06:20）

- 独立验收发现并复现两个契约缺口：`limit+page` 未被拒绝；显式 `pageSize=21` 对 `maxRows=20` 被静默 clamp。修复提交 `4da5141b fix(data): reject mixed limit pagination and pageSize above service cap`：`limit` 与 `page`/`pageSize` 任一混用返回 422 `INVALID_DATA_SERVICE`；显式 `pageSize>maxRows` 返回 422 `SERVICE_PAGE_SIZE_EXCEEDED`，不再 clamp。
- 独立验收使用单独消费方 `acceptance-round7`（quotaPerHour=1000；`local-operator` 仍为 100），在运行态 `4da5141b` 复跑全部用例：page1/page2 各 2 行不重叠；`pageSize=20` 连续 7 页 135 行/135 唯一；page68 最后 1 行；page69 422；pageSize=21/1000 422；limit 混用 422；pageOnly/pageSizeOnly/filtered/guards/replay 均符合；缺模型 404、数字 version 422。
- 独立复签结论：**F3 PASS、C7 PASS、ACC-001 PASS 并关闭为非阻断**；总统计 **26 PASS / 24 PARTIAL / 3 BLOCKED / 0 FAIL**，blocking findings = 0。新增 ACC-029（>1000 对象且带 filter 时 total 可能低估，P2）；C8 仍 PARTIAL（单管理员，运行态第二身份掩码正反例未构造）。
- **总体验收仍为“不通过”**：C5（质量规则字段定位）、C6（运算可复现）、D4（AI 异常/密钥/出网）仍 BLOCKED，不满足“所有 P0/P1 通过”。本轮未发现代码回归，不把 BLOCKED 写成 PASS。
- 证据：`acceptance/addendum-07-f3-pagination/{report.md,result.json,probe-pagination-independent.mjs,ui-pagination-form.png,ui-pagination-result.png,logs/*}`、`acceptance/report.md` §17、`coverage.json`、`findings.json`。文档提交 `c55f7cfe`、`4903bde6` 已推送；PR #76 保持 Draft，不合并 main。

### Round 5d C6 计算与 C5 质量独立复签（2026-11-26 06:55）

- C6：`tools/probe-c6-compute.mjs` 创建 definition `c9d0a542-0e27-48f4-b950-77befbabfd85`，同一资产/字段的两次独立 run 输出 sha256 均为 `c7a31c63…`、3 行；同 requestId 重放返回同一 run；definition 从 rev1/digest `9bfa31c3…` 更新到 rev2/digest `a88c0ee9…` 后，旧 run 仍钉 rev1、新 run 钉 rev2，旧结果未被覆盖。独立验收 Addendum 08 改判 **C6 PASS、ACC-007 PASS/关闭**，新增 ACC-030 P3（run evidence 未单列 sourceRevision/sourceDigest，未做源资产变更演练）。
- C5：`tools/probe-c5-quality.mjs` 经公开 data-api 创建本机 HTTP source → inspect → dataset（copy，3 行）→ sync succeeded → 配置 `missing(/note)`、`range(/amount,0..100)` 两条规则 → quality-check `failed`，2 条 issue 分别定位 `row:2,/note` 与 `row:3,/amount`，结果不回显原始值。独立验收 Addendum 09 改判 **C5 PASS、ACC-006 PASS/关闭**；新增 ACC-031 P3（本机 `127.0.0.1:3137` origin 为临时批准，已恢复配置并重启，不代表生产出网策略）。
- 独立验收统计：**28 PASS / 24 PARTIAL / 1 BLOCKED（D4）/ 0 FAIL**；blocking findings 为空。剩余阻断 **D4**：未做 AI 超时/限流注入与生产出网策略验证；密钥不回显由既有测试覆盖，但不能替代运行态注入。
- 边界：C5 使用临时私有配置 `dataNetwork.allowedOrigins`，跑完已从备份恢复（`backend-config.json` 当前无 `dataNetwork`/`3137`），3103/3104 已重启回 `b98df28f`；C6 definition/run 是运行态数据，不是代码变更。
- 证据：`acceptance/c6-compute/{result.json,independent-runs.json,verify-c6-independent.mjs}`、`acceptance/addendum-08-c6-compute/`、`acceptance/c5-quality/{result.json,independent.json,verify-c5-independent.mjs,config-boundary.json}`、`acceptance/addendum-09-c5-quality/`、`acceptance/report.md` §18–§19、`coverage.json`、`findings.json`。

### Round 5e D4 本地运行态复核（2026-11-26 07:16）

- 按用户“先本地环境验证”要求，构造隔离 AI provider `127.0.0.1:3138`，临时批准 `modelNetwork.allowedOrigins` 并重启；跑完恢复私有配置并重启回 `162509df`，`scripts/development.mjs` 已还原。
- `tools/probe-d4-local.mjs` 经 `/metaontoos-platform/ai-api` 验证：正常 `succeeded/OK`；429 `PROVIDER_RATE_LIMITED`；503 `PROVIDER_UNAVAILABLE`；超时 `PROVIDER_TIMEOUT`；未批准 origin `MODEL_ORIGIN_NOT_APPROVED`；429/503 响应注入随机 secret，5 条 call 记录均未回显；provider 仅收到 4 次已批准调用。
- 独立验收 Addendum 10：**D4a 本地 PASS、D4 PARTIAL**；新增 ACC-032 P2（生产安全组/防火墙/代理与真实外部 provider 未验证，非阻断）。统计 **28 PASS / 25 PARTIAL / 0 BLOCKED / 0 FAIL**，blocking findings 为空；总体验收仍不通过（25 项 PARTIAL，不满足“所有 P0/P1 通过”）。
- 边界：D4 不能写成生产就绪；5 个临时 model 资源已 `disabled`，未删库；生产出网仍单列。证据 `acceptance/d4-local/{result.json,config-boundary.json,independent.json,verify-d4-independent.mjs}`、`acceptance/addendum-10-d4-local/`、`acceptance/report.md` §20；提交 `162509df`、`7d2ab123`。

## Round 6 运行态补齐与独立验收（2026-11-26 11:10）

- 用户将停止时间改为 17:00 或全部已发现 bug 修复后停止（m05011）；本轮聚焦把可本地验证的 PARTIAL 做实，不伪造生产出网。
- 运行态基线：3103/3104 running `56bfd8f1`；3103/3104 healthy；私有配置无 `dataNetwork`/`modelNetwork` 残留。HEAD 在本轮证据提交后更新。
- 独立复签 PASS：A1/F1/G7/G6/A3/A8/A10/B2/C4/E4；C8 字段掩码子项 PASS、整体仍 PARTIAL（对象级/路径逐点未验）；B6 仍 PARTIAL（无回滚动作，ACC-040 P2）。
- C 组 PG 成功链（临时库 `metaontoos_acceptance_c`/schema `round6_c`，跑完已 drop；凭据已 revoke/delete）：C1/C2/C3/C4/C10/F6 六项独立 PASS。关键运行：source `2171c8d6-63f0-4a9d-884d-ac353792ed79`、dataset `3e71ebd2…`、成功 run `5fbd5026…`、失败 run `b2b8a4e4…`、取消 run `e0171667…`、恢复 run `2433ffb1…`；run 视图含 batchId/durationMs/sourceSnapshot/complete，object source 含 dataset/source/run/row/inputDigest/mappingRunId/planDigest。
- 统计：**43 PASS / 10 PARTIAL / 0 BLOCKED / 0 FAIL**，blocking findings=0；总体验收仍不通过。剩余 PARTIAL：A9、A11、B6、C8、D1、D2、D3、D4、F4、F5。
- 施工中发现的真实缺陷：C8 隐藏列被投影契约误判（`2f7f9a3b` 修）、过滤预言机（`4ac0bbc3` 修）、A3 宿主 `already` 字段校验（`01e4d38d` 修）、A10 1 MiB 上限（`6fb75a34` 修）。
- 未做：A11/C8 的对象级 owner/scope 权限模型、D1 应用 authoring、D2 补偿、D3 知识接入强制经数据中心、F4 AI 员工本体版本绑定、F5 旧消费方过渡、D4 生产出网；这些不是可伪造的统计项。
- PR #76 仍 Draft；远程 CI 仍受 GitHub Billing 阻塞；未合并 main。

### Round 6b B6 配置回滚补齐（2026-11-26 11:32）

- 产品实现：`dsh-rollback` 以新发布版本恢复上一生效内容，`previous` 指针支持二次回滚切换；UI 加“回滚到上一生效版本”按钮。提交 `bed84b76`、`98324c5d`，证据提交 `27fbe189`。
- 运行态：干净初始 v25 → v26/v27 两次发布 → rollback v28 恢复 v26（previous=v27）→ runtime appliedVersion=28 且新会话读回 → 二次 rollback v29 恢复 v27 → cleanup v30 完整恢复 initial，`matchesInitial=true`；8 项 checks 全 true。
- 独立复签：**B6 PASS、ACC-040 关闭**；统计 **44 PASS / 9 PARTIAL / 0 BLOCKED / 0 FAIL**，无 blocking finding，总体仍不通过。
- 剩余 9 项 PARTIAL：A9、A11、C8、D1、D2、D3、D4、F4、F5。证据 `acceptance/b6-rollback/result.json`、`acceptance/addendum-20-b6-rollback/`；报告 §31。
