# 本体中心收敛 Phase 1–4 实施计划与迁移 dry-run 设计

> **For agentic workers:** REQUIRED SUB-SKILL: Use `superpowers:subagent-driven-development`（推荐，逐任务派发 + 两阶段评审）或 `superpowers:executing-plans` 执行本计划。步骤使用 `- [ ]` 复选框跟踪。
> 本计划**尚未开始实施**；Phase 0 只完成了只读盘点与决策建议。任何写路径（含迁移 apply、旧写接口关闭、生产执行）都必须先取得用户对 §1 决策基线的确认。

**Goal:** 把「既有建模」合并进唯一的「本体模型」工作区，退役旧建模 UI 与用户写入路径，模型权威只留在 Neo4j 语义内核，旧 PG 数据只读归档，识别/图表/数据消费有明确新归属。

**Architecture:** 内核 `ModelDefinition`（typed core + `sections.source` 无损旧模型原文）作为唯一模型权威；所有**用户**模型写入只经内核命令（`saveModel/publishModel`，`operationId` 幂等 + `expectedRevision` 乐观并发）；数据中心的识别采纳/登记通过内部模型变更通道（PG 发件箱 → 内核 `saveModel` draft）产生模型变更，不直接写 Neo4j；旧 PG 快照/历史/草稿/识别表只读归档；深链接与消费者在读源迁移完成后按映射表重定向。

**Tech Stack:** TypeScript, NestJS/Fastify, React, Neo4j HTTP Query API v2, PostgreSQL 17, official dsh workbench host, `tsx --test`。

**Spec / 依据（按顺序读）:**
1. `docs/superpowers/plans/2026-11-05-ontology-center-consolidation.md`（任务书 + Phase 0 决策记录）
2. `docs/verification/2026-11-05-ontology-consolidation-inventory.md`（旧数据/内核/深链接/映射盘点，真实证据）
3. `docs/superpowers/specs/2026-10-25-ontology-model-workspace-design.md`（内核工作区契约边界）
4. `docs/superpowers/specs/2026-10-21-ontology-first-database-design.md` §3/§5（本体权威内容与版本语义）
5. `docs/api/2026-10-30-semantic-service-contract.md`（对外语义契约；Phase 1 修改需同步）
6. `docs/adr/0008`、`docs/adr/0014`、`docs/adr/0017`（职责边界 / 共享本体定义所有权 / Neo4j 权威）
7. `docs/superpowers/plans/2026-10-30-data-layer-target-iterations.md` I1–I3（既有单写/镜像/回滚实现，别重复已否定做法）

## 实施进度（滚动更新）

| 任务 | 状态 | 证据 |
| --- | --- | --- |
| Task 1.1 前端契约兼容 `sections` + 256 KiB | ✅ 2026-11-05 | commit `af055124`；真实活动定义预检通过（信封 234,984 B，digest `d4c5652b82eb…`）；记录 `docs/development/2026-11-05-ontology-consolidation-phase1.md` §1 |
| Task 1.2 工作模型 ↔ 内核投影单一实现 | ✅ 2026-11-05 | commit `fd33e6f7`；真实活动定义 restore→project 后 digest 与内核一致（33 对象/38 关系/1 action/10 semantics/3 releases）；记录同上 §2 |
| 数据中心设计对齐评审 | ✅ 2026-11-05 | [对齐评审](../verification/2026-11-05-ontology-data-center-design-alignment.md)；据此校正识别/图表/数据预览归属与 Task 1.3/1.6、Phase 3 计划 |
| Task 1.5 `activateModel` 回退 | ✅ 2026-11-05 | commit `d38fa541`；内核/平台/控制器/前端契约/宿主回执校验 + 外部契约文档；单测覆盖指针切换/幂等/未发布/权限/并发冲突 |
| Task 1.3 唯一工作台 UI（既有设计→内核数据层） | ✅ 2026-11-06 | commit `11aa84f6`；六页/九页签/四步创建/草稿箱/发布核对；43/43 + 相邻 59/59；记录 `docs/development/2026-11-05-ontology-consolidation-phase1.md` §6 |
| Task 1.4 内部模型变更通道统一 | ✅ 2026-11-06 | commit `ef26c9ac`；隔离 namespace 实测 active→auto-* draft 复用/发布后派生；双写 6/6；记录 §7 |
| Task 1.6 消费方读源迁移 | ✅ 2026-11-06 | commit `d04b08cc`；应用中心/图表/星图/数据中心血缘读内核 active；宿主 584 pass/1 skip；记录 §8 |
| Task 1.7 旧建模只读开关 + 归档骨架 | ✅ 2026-11-06 | commit `ef26c9ac`（410/配置/归档页）+ `00dda289`（`#ontology-archive` 显式挂载）；记录 §7/§9 |
| Task 1.8 Phase 1 收口与门禁 | 🟡 本地完成；CI 外部阻塞 | 代码/单元/宿主/真库聚焦门禁绿；**隔离环境真实浏览器 E2E 9/9 PASS**；修复宿主 64 KiB→256 KiB 命令体缺陷（`dcb2be41`）；完整 `test:db` 红项与基线一致/属环境差异（Phase 1 记录 §11）；CI 四门因账单外部阻塞 |
| Phase 2 dry-run 工具（状态机/报告/CLI） | ✅ 2026-11-06 | `backend/src/ontology-kernel/legacy-migration.ts` + `backend/scripts/migrate-ontology-legacy-to-kernel.ts` + 10/10 单测；固定实例真实 dry-run = `already-consolidated`，digest `d4c5652b82eb…`，`writesPerformed=0`；记录 [Phase 2 开发记录](../development/2026-11-06-ontology-consolidation-phase2.md) |
| Phase 2 apply 写路径 | ⛔ 未实现（需用户批准 dry-run 报告后另行开工） | `--apply` 明确拒绝（exit 2）；隔离 namespace apply 演练待批准 |
| Phase 3 起点：图表对象深链接入内核工作台 | ✅ 2026-11-06 | commit `90b51767`：`#ontology-object=` 不再落旧页，改为打开唯一工作台并选中对象类型（`initialObjectId`）；`#ontology-recognition=` 在识别面板落地前保留 legacy 回退；同时修复 chart-host 迁移导致的 bound-data 测试回归（13/13） |
| Phase 1 完整 test:db | ⚠️ 已执行，未全绿（基线既有/本地环境差异） | 227 tests/204 pass/21 fail；bound-data 回归已修复；data-integration-contract 在基线 main@e73603e7 上同样 4/14 fail；其余待 CI 复核。详见 Phase 1 记录 §11 |
| Phase 3 数据中心业务对象深链接 | ✅ 2026-11-06 | commit `b54f4ffe`：`#data-object=` 导航 DATA 面板，仅在内核已发布目录校验后打开只读对象详情；契约/导航/semantic 测试全绿。详见 [Phase 3 记录](../development/2026-11-06-ontology-consolidation-phase3.md) |
| Phase 3 工作台内只读识别审核 | ✅ 2026-11-06 | commit `39758a1d`：`RecognitionToolPanel`（任务/文件/候选/证据只读）+ `#ontology-recognition=` 路由进工作台（未开模型也可用）+ 入口接线；workbench 695/695、host 586 pass/1 skip；采纳写路径缺口已记录（需内核 adoption 命令） |
| Phase 3 数据中心只读对象预览 | ✅ 2026-11-06 | commit `ec47ba1f`：对象数据页签读数据中心已发布语义契约（有界 5 条/只读/明确空态，不伪造 0），未发布/无服务边界清晰；workbench 700/700 |
| Phase 3 识别采纳内核命令契约 | ✅ 2026-11-06 | commit `ea2f58bb`：`adoptRecognitionCandidates`（model:write、幂等、outbox→内核 draft、不直接 publish）+ 执行器注入接口 + 宿主白名单/回执；8/8+39/39+21/21+15/15 测试绿；生产执行器 task-14 进行中 |
| Phase 3 隔离浏览器补证 | ✅ 2026-11-06 | task-13 真实 Playwright **8/8 PASS**：识别面板只读/深链接（recognition 列表+详情、data-object、ontology-object、archive）全落正确入口且非 legacy，pageErrors 空；证据 [phase3-browser-report](../verification/2026-11-06-ontology-consolidation-e2e/phase3-browser-report.md) |
| Phase 3 识别采纳前端确认流 | ✅ 2026-11-06 | commit `1eedf810`：候选勾选→变更摘要 Modal→`adoptRecognitionCandidates` 命令（幂等/unknown 核对/冲突保留/无权限禁用），从不调用 legacy adopt；workbench 708/708；真实写库依赖 task-14 执行器 |
| Phase 3 识别采纳生产执行器 | ✅ 2026-11-06 | commit `1165b2f3`：`RecognitionKernelAdoption`+`adoptForKernel`+app 注入；服务端候选→PG outbox→唯一 `auto-*` draft（不 publish）、operationId 幂等；隔离证据 4/4 + 单测 5/5 + api 2/2；`link-existing` 暂拒绝待契约扩展 |
| Phase 3 单一入口（移除 legacy tab） | ✅ 2026-11-06 | commit `a004b5f4`：删除双 tab/legacy 懒挂载与宿主挂载，唯一内核工作台为唯一入口；archive 仅显式 hash 且支持返回清 hash；隔离浏览器回归 **7/7 PASS**（task-15，含修复 `63154e51` archive→ONTO 面板路由）；workbench 708/708、host 587 pass/1 skip；旧代码/写 API 清理留 Phase 4 §6.1 |
| Phase 3 图表实例切数据中心契约 | ✅ 2026-11-06 | commit `384424c9`：`metaontoos_object_instances` 改读 `GET /api/data/semantic/objects`（空态 0/失败 null/不伪造/legacy preview 请求数=0），测试 20/20、宿主 554 pass/1 skip；图表抽屉仍走 legacy preview（保留 Phase 4 关停清单），dataCenterImpact 需新契约（评估见 Phase 3 记录 §1.11） |
| Phase 3 采纳写路径浏览器 E2E | ✅ 2026-11-06 | task-17 隔离 Playwright：面板→勾选→确认→命令 committed→outbox applied→内核唯一 `auto-1` draft（sections=source+snapshot、候选在 typed core/sections）→重放同 receipt→显式 publish 后 active=auto-1；期间修复面板 pageSize>50（`4a091f0e`）与命令先于镜像 flush（`897224bd`）；证据 `phase3-adoption-*` |
| Phase 3 模型级影响摘要 | ✅ 2026-11-06 | commit `35469dc8`：只读 `POST /api/data/impact/model`（breaking/additive/consumers/truncated，不落库）+ 宿主白名单 + 工作台发布核对/版本页只读组件；backend 7/7、前端组件 5/5、workbench 715/715、宿主 555 pass/1 skip；真实 DB 证据 commit `ee4fcc48`（隔离 namespace + 一次性库 4/4：breaking=4/additive=2/consumers/零写入） |
| Phase 3 图表抽屉切语义契约 | ✅ 2026-11-06 | commit `ea1fc2df`：抽屉实例摘要改 `GET /api/data/semantic/objects`（空态/错误稳定中文、文件行证据明确不可用、legacy preview 调用=0）；host 557 pass/1 skip、workbench 715/715；`/modeling/preview` 已无产品消费方（Phase 4 可删路由/白名单） |
| Phase 3 link-existing 后端 | ✅ 2026-11-06 | commit `e1854674`：payload 扩展（targetObjectId+sources/mappings，向后兼容）、严格校验、服务端翻译+预检+legacy planner→outbox→auto draft（不 publish）；单测 5/5+26/26、隔离 10/10；成功路径 E2E `7a0d9c9c`（4/4）、浏览器提交 `21a7209f`/`02df4f8e`/`03abd82a`、失败分支 `773020b2`；planner 稳定码 `fb04fcc5` |
| Phase 3 link-existing 前端 | ✅ 2026-11-06 | commit `1718c607`（目标对象/来源/映射编辑器）+ `782fdbe2`（多来源 2–10、拒绝码覆盖）；workbench 663→668；浏览器单来源/双来源/多候选/失败分支均 PASS |
| Phase 3 link-existing 成功路径 E2E | ✅ 2026-11-06 | commit `7a0d9c9c`：真实一次性库+隔离 namespace **4/4 pass**（登记文件来源+解析数据集种子；link-existing→outbox applied→唯一 auto draft、target 获绑定、sections 保真、不新增对象、active 不变、幂等）；浏览器 UI 走查/多来源/多候选/失败分支均补证 |
| Phase 3/4 最终隔离浏览器验收 | ✅ 2026-11-06 | task-29 **8/8 PASS** + task-31 link-existing 实际提交 **UI 3/3 + 内核 PASS**（intents applied、唯一 auto-1 draft、bindings 35→36、objectTypes 33 不变、active 不变）；证据 commit `45493570`/`21a7209f` + `phase4-final-report.md`/`phase4-final-link-submit-kernel.json` |
| Phase 3 link-existing UI 边界 | ✅ 2026-11-06 | commit `782fdbe2`：多来源 2–10 UI/唯一性/精确 payload、5 类拒绝中文提示+配置保留、relation/semantic create/skip payload；workbench **663/663**；relation/semantic 后端真实实例/多来源浏览器未验证 |
| Phase 3 影响摘要 Breaking 浏览器证据 | ✅ 2026-11-06 | commit `8667664b`：3 资产/3 mapping_run（取最近）/Breaking 3（object/property/relation removed 带 reason）/additive 200+截断/consumers 3；发布确认弹窗真实渲染，非占位；mapping_runs 为一次性库种子 |
| Phase 3 relation/semantic 采纳验证 | ✅ 2026-11-06 | commit `01e9f21d`：planner 支持 relation/semantic create+skip；隔离 E2E **5/5 pass**（唯一 auto draft/关系进 typed core/语义进 sections/active 不变/幂等）；3 个稳定码缺口待统一 planner |
| Phase 3 影响摘要 AI 消费者决策 | ✅ 2026-11-06 | commit `c3971e33`：AI 工具/数字员工无持久化 model/version 引用，本阶段不计入 BREAKING（不伪造 0 风险）；后续有引用时扩展 `kind:'ai-tool'` |
| Phase 4 旧路由清理 | ✅ 2026-11-06 | commit `1f1be383`：删除 `/mirror`、`/modeling/local-sources` HTTP 路由+宿主管道，保留内部方法；聚焦真库 7/7、host 549 pass/1 skip；`GET /model` 仅 archive、旧写 410 留周期 |
| Phase 3 link-existing 多来源浏览器 | ✅ 2026-11-06 | commit `02df4f8e`：2 个已登记来源/工作表 → 浏览器提交 **200 committed**，唯一 auto-1 draft、objectTypes 仍 33、bindings 35→37、active 不变、同 operationId 幂等；重复 id 被 LINK_IDENTITY_INVALID 正确拒绝 |
| Phase 3 planner 稳定码统一 | ✅ 2026-11-06 | commit `fb04fcc5`：semantic 形状→INVALID_CANDIDATE、metric inputConcepts 前置校验、relation 端点前置校验；无 DB 31/31、一次性库 recognition-api 4/4、relation-semantic 7/7（含隔离 E2E） |
| Phase 3 多候选 link 浏览器 | ✅ 2026-11-06 | commit `03abd82a`：2 候选/2 目标/2 来源同时 link → 200 committed、唯一 auto-1 draft、objectTypes 33 不变、两目标各自 binding（35→37）、active 不变、幂等 |
| Phase 3 link 失败分支浏览器 | ✅ 2026-11-06 | 浏览器提交重复身份 → HTTP 200/rejected/LINK_IDENTITY_INVALID + 具体中文错误、选择保留、无自动重发、显式重试仍拒；其余失败码/修正后重试未构造 |
| Phase 3 真实上传解析链路 | ✅ 2026-11-06 | commits `30a73dba`/`18a29cab`/`bb73c4dc`/`283cb05a` + fix `88385f93`：真实 CSV 上传→parsed/真 parser/数据集/data rows/面板 **5/5**；UI 文件选择器上传 **6/6**（含 txt/超大/超数量校验、create=1、持久化 sha 一致）；修复 retired 误拦识别接入（api 真库 3/3）；分析因无推理连接 503 INFERENCE_UNAVAILABLE（不 mock） |
| Phase 3 多格式上传 | ✅ 2026-11-06 | commit `0795b2a3`：真实 UI 一次上传 xlsx/docx/pdf **3/3 PASS**（xlsx 2 行、docx 11 文本块、pdf 文本层；sha/dataSetId/PG/storage 校验；docx 表格既定不解析） |
| Phase 3 上传边界与状态 | ✅ 2026-11-06 | 真实 UI **5/5 PASS**：合计>16MiB 中文拦截零 create、4 文件合法上限 parsed/选中、上传中 disabled+文案/无重复提交；服务端 parser 聚合 16MiB 补测 11/11；慢网取消/非 CSV 边界未验证 |
| Phase 3 3 候选 link | ✅ 2026-11-06 | 浏览器 3/3 PASS：3 候选/3 目标/3 来源同时 link → 200 committed、唯一 auto-1 draft、objectTypes 33 不变、bindings 35→38（3 目标各 1 条）、active 不变、幂等；4+ 候选/同目标冲突未验证 |
| Phase 3 绑定冲突失败分支 | ✅ 2026-11-06 | 两阶段真实提交：先建立既有绑定，再同目标/来源不同签名 → HTTP 200 rejected `LINK_BINDING_CONFLICT`、具体中文、配置保留、无自动重发、内核/PG 未写；修正后重试成功未构造 |
| Phase 3 冲突修正重试闭环 | ✅ 2026-11-06 | 浏览器三阶段：既有绑定→冲突拒绝→UI 改回既有签名→幂等 committed（bindings 未重复、无新 intent/rev、adoptions=2）；换来源修正路径未构造 |
| Phase 3 待办 | ⏳ | 真实模型 provider 下分析→候选→采纳闭环；换来源修正、4+ 候选/同目标冲突、慢网取消/扫描件 PDF |
| Phase 4 旧数据只读归档导出/校验 | ✅ 2026-11-06 | `backend/src/ontology-kernel/legacy-archive.ts` + `export/verify-legacy-ontology-archive.ts` + 5/5 单测；固定实例真实只读导出 14 表（model_history 23/model_history…）并校验通过（行数/digest/sha256/内核 active 全一致）。详见 [Phase 4 记录](../development/2026-11-06-ontology-consolidation-phase4.md) |
| Phase 4 退役默认（legacyModeling=retired） | ✅ 2026-11-06 | commit `8434bdff`：缺省 retired + 20 个测试夹具显式 writable + api 缺省 410/读保留用例；backend typecheck 0、legacy-mode 4/4、一次性库聚焦 **72/72**；显式 writable 仍可用于回滚演练 |
| Phase 4 回滚演练 R1/R2/R3 | ✅ 2026-11-06 | commit `8d3b0bb2`：`ontology-rollback-drill.test.ts` 隔离证据 **5/5 pass**（R1 readonly/retired 读保留+写 410；R2 activateModel 回退 active、不增修订、catalog 消费方读回旧版；R3 restoreSnapshotFromKernel 重建 PG 快照并可通过 PG-only load 读回，幂等）；一次性库+隔离 namespace，固定实例零写 |
| Phase 4 旧 preview/lineage 路由与旧前端页面清理 | ✅ 2026-11-06 | commit `c3443dc2`：删除 `POST /modeling/preview`、`POST /lineage` 后端路由 + 宿主管道/watchdog；一次性库聚焦 12/12、host 549 pass/1 skip。commit `657cc7c7`：按 import 图删除旧建模页 18 个 src 文件 + 9 个旧测试，保留新工作台/归档/数据中心；workbench 664/664、typecheck/build ✓ |
| Phase 4 legacy 前端 service 收缩 | ✅ 2026-11-06 | commit `ab66a6e1`：`createHttpLegacyArchiveServices` 仅 load/list，删除旧 modeling/写/镜像/血缘方法+dead helpers/tests；workbench 648/648、host 549 pass/1 skip、typecheck/build 绿；证据 grep 旧调用=0 |
| Phase 4 DataCenter/AppPage 读内核 active | ✅ 2026-11-06 | commit `455c7c42`：`loadActiveKernelModel` + AppPage/DataAddWizard/DataCenterPage/client 改读内核 active，无 legacy fallback；workbench 656/656、host 549 pass/1 skip、build 绿；`DataRegistrationPanel` 仍需后端登记读取契约（决策项） |
| Phase 4 注册读取契约 | ✅ 2026-11-06 | commit `fc54afeb`：`GET /modeling/registration-context`（内部 draft 优先/active fallback，revision 与注册 CAS 同源，无 legacy fallback）+ DataRegistrationPanel 迁移；真实库+隔离 namespace **4/4 pass**；workbench 658/658、host 549 pass/1 skip、build 绿；非 archive legacy load 消费方清零 |
| Phase 4 剩余（外部依赖） | ⏳ | 旧写路由 410 周期后删除（需发布周期/批准）、archive 长期读取方案（当前仅 archive 读 `/model`，计划允许）、§6.4 生产项、runbook 生产演练；CI 四门待账单恢复；`--apply` 需用户批准；真实模型 provider 分析链路/其余可选边界未验证 |
| 最终本地门禁汇总 | ✅ 2026-11-06 | 真库 7 组串行 **41/41 pass**（修复后复跑）；workbench 668→679/679（合并 main 后）、宿主 549→551 pass/1 skip、backend typecheck 0、build ✓；浏览器 Phase1 9/9/单入口 7/7/最终 8/8/link 全分支/上传 6/6+3/3/影响 Breaking 4/4；见 [phase4-final-local-gates](../../verification/2026-11-06-ontology-consolidation-e2e/phase4-final-local-gates.md) |
| 合入最新 main | ✅ 2026-11-06 | merge commit `5fd3e682`（main@046b0272；冲突 app.ts/config.ts/semantic-driver/data-api-host 已并集解决）；合并后 backend 500/479/18 环境守卫、workbench 679/679、host 551 pass/1 skip、聚焦真库 41/41、浏览器 8/8 全绿；main 新 `metadata_change_log` 导致的 openlineage 夹具挂起已修（`a8893fe8`，完整 test:db 227/205/20 正常跑完）|

## Phase 1–4 状态（2026-11-06，滚动更新）

Phase 1–4 的**本地实现、测试、隔离真库与浏览器验收**已完成：内核唯一模型权威/不可变整模型+sections、单写通道/outbox、单一工作台、只读归档、消费方读源、`activateModel`、识别 create/link-existing（单来源/双来源/多候选/失败分支）、relation/semantic 采纳、模型影响摘要、退役默认与旧路由/旧页清理、R1/R2/R3 回滚演练均有可复核证据（真库 41/41、浏览器多轮 PASS）。**剩余为外部依赖**：CI 四门（GitHub 账单）、生产发布/固定实例重启、`--apply` 与生产演练（需用户批准/窗口）、真实模型 provider 推理连接（隔离环境 503）、以及可选的其余 `LINK_*`/PDF 极端边界。生产库/固定实例零写入。

## 0 全局约束（每个任务都适用）

- 分支：每批次独立任务分支（建议 `feat/ontology-consolidation-p1` 等），从 `main` 起；不推 `origin/main`、不合并他人分支、不 `git add -A`；提交前 `git status` 核对只含本任务文件。
- **禁止写入生产/固定实例数据库**：Phase 1–4 的真库写入验证只用 `.local/scratch-db2.mjs` 一次性库；内核写入验证用**隔离 namespace/workspace**（env 显式传入，不复用 `metaontoos_local/local-ontology`）。固定实例只允许只读查询（dry-run 报告）。
- 内核连接一律读运行配置（`METAONTOOS_API_CONFIG` / `D:/Hermes/Runtime/MetaOntoOS/development/backend-config.json` 的 `ontologyKernel`），**不硬编码端口/密码**；本地 DB 验证用 `.local/scratch-db2.mjs`。
- 迁移：不新增数据库迁移优先；若确需新增，必须登记 `backend/migrations/manifest.json`、可回滚、不改已应用迁移（云端按 sha256 记账）。
- 命令/请求上限：内核命令信封后端 256 KiB（`backend/src/app.ts:292`）；前端预检与之对齐；响应 2 MiB（`platform-service.ts:18`）。
- 证据：每个任务记录真实命令、输出摘要、构建/运行摘要、截图（浏览器）到 `docs/verification/2026-11-05-ontology-consolidation-*` 或对应开发记录；不把单测/HTTP 200 写成全链路验收。
- 现有测试门禁（提交前逐项）：`npm run typecheck --prefix backend`、`npm test --prefix backend`、`npm run test:db --prefix backend`（一次性库）、`node --test frontend/packages/workbench/tests/*.test.mjs`、`npm run typecheck --prefix integrations/dsh-workbench`、`node --test integrations/dsh-workbench/test/*.test.mjs`、`npm run build --prefix frontend`。

## 1 决策基线与待确认项

### 1.1 Phase 0 已作答（建议答案，证据见盘点报告；详见任务书 §2.5）

| # | 决策 | 答案 |
| --- | --- | --- |
| D1 | 历史保留 | **A**：旧对象级 release/整模型历史只读归档在 PG；迁移只保证当前工作模型 + semantics 当前值进入内核整模型版本；不伪造对象级版本 |
| D2 | 识别/图表归属 | **A（修正版）**：图表视图归 AI 中心/宿主，数据源改内核已发布模型 + 数据中心语义数据面；识别的数据接入/解析/候选审核归数据中心；**候选采纳是模型写操作**，经唯一模型变更通道执行 |
| D3 | 旧页退役 | **A（分两阶段）**：先只读冻结一个发布周期（归档入口 + 导出/回滚），验收后移除旧 tab、关闭用户写 API（410 `LEGACY_MODELING_RETIRED`），旧数据只读保留不删除 |
| D4 | 迁移范围 | 当前工作模型 + semantics 当前值 + 旧模型未迁移分区随 `sections.source` 进入内核；历史 release / model_history / 对象创建草稿 / 识别附件字节 / 图表 不迁移；本地当前修订已镜像发布，迁移工具以“确认/补齐”为主 |

### 1.2 用户确认的设计基线（2026-11-05 指示，Phase 1 开工依据）

> 用户指示原文：“UI 按照之前的设计，底层按照架构底层来弄”。

**UI 基线：沿用既有的“对象主线本体工作台”设计，不新建通用低代码编辑器。** 依据：
- `docs/adr/0011-object-centered-ontology-workbench.md`（对象主线工作台已确认的交互方向）
- `docs/discussions/2026-10-14-ontology-workbench-prototype.md`（六个业务导航页、对象页签、四步创建与草稿箱的界面纠正）
- `docs/prototypes/ontology/workbench-coverage.md`（45 个功能点与工作区映射）
- 已实现的 React 页面：`frontend/packages/workbench/src/features/ontology/OntologyPage.tsx` 及其子组件（本任务的移植母本）

具体信息架构（唯一入口内保留）：
1. 六个业务导航页：对象目录、本体图谱、语义与口径、动作与编排、数据源绑定、版本与发布；
2. 对象详情九个页签：概览、属性、关联语义、关系、动作与编排、数据源绑定、规则与取值、数据预览、版本；
3. 交互保留：对象树+搜索、全屏四步创建与独立草稿箱、对象/属性编辑与依赖删除核对、编辑恢复、文档识别审核入口、发布校验与版本历史、草稿/发布状态提示；
4. 模型版本/修订/发布状态（内核语义）融合进“版本与发布”页与工作台顶栏，不再单独暴露一套抽象的内核编辑器；`ModelVersionDirectory`/历史修订读取作为版本页的组成部分。

**底层基线：按目标架构底层实现，不保留旧 PG 建模权威语义。** 依据 `docs/superpowers/specs/2026-10-21-ontology-first-database-design.md` §3/§5、ADR 0017、`docs/architecture/data-layer-target-architecture.html`：
- 模型权威 = Neo4j 内核 `ModelDefinition`（typed core + `sections.source` 保真）+ 不可变整模型修订 + active 指针；
- 用户模型写入 = 内核命令（`saveModel`→`checkModel`→`publishModel`，operationId 幂等 + expectedRevision）；
- 跨存储不做全局事务：识别采纳/数据登记等内部模型变更走“PG 发件箱意图 → 内核 `saveModel` draft”机制（CLAUDE.md 允许的 outbox/意图模式），但**不再是旧建模 UI 的写入路径**；
- PG 只保留审批/审计/版本引用/队列/旧数据只读归档；数据中心/应用中心/AI 工具读内核已发布 active 模型；
- 回滚按架构语义：模型版本不可变，回滚 = 切换 active 指针到上一已发布版本（Phase 1 Task 1.5 新增 `activateModel`）。

**由此锁定的衍生决策：**
| # | 状态 | 结论 |
| --- | --- | --- |
| D6 编辑能力 | **已确认** | 全量保真：按上述既有 UI 设计提供对象/属性/关系/角色 + actions/flows/bindings/rules/semantics 编辑；不缩水、不保留双入口 |
| D7 内部变更通道 | **已确认（架构底层）** | 用户写只走内核命令；识别采纳/数据登记经 PG 发件箱意图 → 内核 draft（Phase 1 Task 1.4 按 §2.3 规则改造） |
| D8 回滚 | **已确认（架构底层）** | 新增内核 `activateModel`（只切 active 指针，不产生新修订）；Phase 1 Task 1.5 实施并更新外部契约文档 |
| D9 读依赖顺序 | **已确认** | Phase 1 迁读源 → Phase 3 冻页面/关用户写 → Phase 4 关只读旧接口 |

### 1.3 识别归属（已按数据中心设计对齐，2026-11-05）

- **数据中心**「数据接入 / 添加数据」保留文件上传、解析、登记与数据资产上下文（已实现：`DataCenterPage.tsx:45,56`；`DataAddWizard`/`DataRegistrationPanel`）；数据中心页面**不得直接写本体模型**（数据中心设计 `2026-10-14-data-center-design.md:126`：跨中心不改变其他中心状态）。
- **本体中心**单一工作区承接识别任务的**候选审核与采纳**（这是模型定义变更，属本体中心建模动作，ADR 0008）；识别任务/候选的只读数据继续来自识别 API；采纳经内核模型写路径（见 Phase 3 §5.3 与 D7）。
- 因此 `#ontology-recognition=` 深链接落**本体中心**工作区的识别工具面板（不是 DATA 面板）；数据中心数据接入完成后提供“前往本体中心采纳识别候选”的跨中心链接。详见 [对齐评审](../verification/2026-11-05-ontology-data-center-design-alignment.md)。

### 1.4 Phase 0 关键事实（直接影响排期）

1. `local-ontology@22` 已完成镜像（`model_sync_intents` rev22 applied，digest `d4c5652b82eb…`）并发布为内核修订 23（active）；旧 PG 当前快照 revision 22、33 对象/38 关系/211 属性与内核 typed core 一致。
2. 内核 `ModelDefinition.sections.source` 已逐字承载整个旧模型（actions 1/flows 1/bindings 35/rules 3/identityRules 3/valueRules 9/semantics 10/releases 3），后端保存/读回完整；数据中心映射/影响分析已消费 `sections.source`。
3. **前端内核工作区当前打不开/存不了这类模型**：`model-contract-validation.ts:19-20` 精确 shape 拒绝 5 键定义（Task 1.1 已修）；`:52-55` 64 KiB 预检 < 当前定义 185 KiB（Task 1.1 已修）；`workspace-state.ts:60,77` 打开/保存同样失败（依赖 Task 1.2/1.3）。
4. 旧读依赖面：图表/对象查询/实例 AI 工具、首页星图、应用中心提案、数据中心血缘仍读 `/api/ontology/model`、`/modeling/preview`、`/objects/query`、`/lineage`；应用中心还直接读 PG `workspaces.snapshot`（I1c 后冻结）并用对象级 release 解析 actions/flows（`backend/src/application/repository.ts:38`；`backend/src/application/provider.ts:13-19`）。
5. 旧页是唯一能编辑 actions/flows/bindings/rules/semantics/对象级 release/草稿箱的 UI；删除它之前必须完成 D6 的能力承接，否则“合并双入口”会变成丢失编辑能力。
6. **数据中心设计已确认**：资产主线 + 38 功能点 DATA-01–09；“统一业务对象识别与权威取值由本体中心定义、资产主键不等于统一对象标识”（`2026-10-14-data-center-design.md:23`）；数据中心消费已发布模型，不在数据页编辑本体语义。

### 1.5 数据中心设计对齐结论（2026-11-05 评审批次）

> 完整评审（含 file:line 证据与不做清单）：[2026-11-05 本体中心收敛 vs 数据中心设计对齐](../verification/2026-11-05-ontology-data-center-design-alignment.md)。

**边界**：本体中心 = 模型定义与发布（对象/属性/关系/角色/规则/动作/编排/语义/来源绑定）；数据中心 = 数据资产/记录/实例/解析/质量/运行/数据服务；识别 = 数据中心负责接入/解析/登记，本体中心负责候选审核与采纳（模型定义变更）；图表 = AI 中心/宿主呈现，定义读内核、实例读数据中心。

**对实施的具体约束：**
1. 本体工作区的“数据预览”页签是**跨中心只读视图**（走数据中心语义数据/平台记录契约 + “打开数据中心”深链接），不在本体中心自建事实数据面。
2. 对象实例计数/最近来源标注数据中心归属；无权限/不可用显示明确状态，不伪造数字。
3. 发布前必须展示**数据中心消费者影响摘要**（复用数据中心影响分析 API），不另造口径。
4. Phase 3 深链接：`#ontology-recognition=` → 本体工作区识别工具面板；`#ontology-object=` → 本体工作区对象类型定义 + “在数据中心查看数据实例/来源”跳转；数据中心 `SemanticDataExplorer` 需支持受控 `objectId` 深链接（Phase 3 最小改动）。
5. Phase 1 读源迁移要覆盖数据中心 `SemanticDataExplorer.tsx:96` 的旧 `lineage` 调用（改读内核已发布模型/新血缘接口），并保证 `/api/ontology/model` 只读契约在迁移完成前不关闭（D9 顺序）。
6. 迁移/回滚报告中的“消费者影响”与数据中心 DATA-09.03 使用同一影响分析结果。

## 2 目标态与不变量

### 2.1 模型身份与版本口径（D5，Phase 1 固定）

- `modelId` 固定为 workspaceId（如 `local-ontology`），不因版本变化改变；`version` 是人类可读语义版本（≤128，`identifier()` 允许的字符），如 `22`（迁移基线）或 `2026.11.1`（新版本）。
- 内核 `revision` 是同一 `(modelId,version)` 的单调不可变修订号；发布只增加修订并切 active，定义内容/digest 不变；已发布版本不可再 `saveModel`（`MODEL_IMMUTABLE`）。
- **新版本只能经“复制到新版本”创建**（复制整个 `definition`，含 `sections`），之后在其 draft 修订上编辑、校验、发布。
- 不再把 `version` 绑定 PG `revision` 作为用户可见口径（旧镜像桥的内部版本仍见 §2.3，不进入用户版本列表的默认视图）。
- `dataRevision`（workspace lockVersion）作为缓存/一致性校验口径保留；客户端目录/校验/发布必须携带并核对。

### 2.2 唯一用户写入路径

- 用户（浏览器 UI）模型写入只有：`POST /api/ontology/kernel/commands` 的 `saveModel` / `publishModel`；对象/关系实例写入是 `putObject/putRelation`（数据中心/应用中心消费，不属于本次收敛）。
- 每次写入：稳定 `operationId`（UUID）+ `expectedRevision` + `kind` + `payload`；前端输入冻结到回执确认；`unknown` 只能同 `operationId` 核对；`conflict/rejected` 保留输入。
- 保存前置：`saveModel` → `checkModel`（`valid:true` 且 revision/digest 与已保存一致）→ 用户显式确认 `publishModel`。
- 内核命令与投影必须保持 `sections` 无损：`canonicalDigest(definition)` 覆盖 `sections`；任何 UI 编辑不得隐式删除未编辑分区。

### 2.3 内部模型变更通道（D7，若采纳建议）

- 数据中心识别采纳/数据登记产生的模型变更：PG 业务事务内写 `model_sync_intents`（含 projected definition payload + digest）→ 后台 `flushModelSync` 以 `saveModel(draft)` 写入内核。
- 演进要求（Phase 1）：读取基线改为**当前 active 已发布模型**而非 `version=String(revision)` 的旧镜像；内部 draft 版本使用不会与用户版本冲突的前缀（建议 `auto-<当前 PG revision>`）；同一内部 draft 版本存在时复用（追加修订），否则从 active 模型复制并新建；`kernelMirrorStatus` 与 `reconcileModelSync` 继续作为收敛证据。
- 用户建模 API 关闭后，该通道仍保留（仅系统内部调用），并在文档/审计中标明“内部模型变更通道”，不暴露给浏览器用户。

### 2.4 消费者读取口径

- 数据中心/应用中心/AI 工具读取**内核已发布且 active 的模型定义**（typing core + `sections.source`）；不再新增任何对 PG `workspaces.snapshot` 的模型读依赖。
- 模型切换后旧版本对象/关系保持各自 ModelRef；旧映射运行/发布引用不重写。
- 影响分析/契约检查必须能读取新旧两版定义并产出 BREAKING 清单。

### 2.5 退役与归档语义（D3）

- 归档级别（配置）：`legacyModeling.mode: 'writable' | 'readonly' | 'retired'`（新增私有配置项，`readConfig` 校验；默认 `writable`，生产切换 `readonly` 需用户批准）。
  - `writable`：现状（Phase 1 期间）。
  - `readonly`：旧页只读归档；旧建模用户写 API 返回 410 `LEGACY_MODELING_RETIRED`；读 API 保留；内部变更通道不受影响。
  - `retired`：隐藏旧页/归档页入口，只保留导出脚本与只读归档数据；读 API 按 D9 顺序关闭。
- 旧 PG 数据不删除；导出/备份脚本必须能产出一致性清单（表行数、digest、对象/release/草稿/识别引用）。

### 2.6 回滚语义（D8，若采纳建议）

- `activateModel{modelId, version}`：只允许切到已发布版本（`status='published'` 且存在不可变修订），要求 `model:publish`，写 operation 标记（幂等、可审计），不产生新修订。
- 迁移/发布回滚 = `activateModel` 到上一个 active 版本；PG 侧回滚 = `restoreSnapshotFromKernel()`（已有，`backend/src/ontology/repository.ts:125-145`）恢复快照后再切回 PG 读模式（同现有 I3 演练口径）。
- 若用户选择前向回滚：复制旧版本内容到新版本（`copyVersion`）→ 发布；报告中必须记录“回滚产生新版本号”。

## 3 Phase 1：内核能力补齐与读源迁移

**完成定义：** 唯一「本体模型」工作区能打开/编辑/校验/发布带 `sections` 的完整模型（对象/属性/关系/角色 + actions/flows/bindings/rules/semantics + 对象级 release 只读归档视图 + 版本历史/发布状态），保存/发布不丢分区；应用中心/图表/星图/血缘改读内核；旧页在 `readonly` 模式下可用作归档；全部门禁绿。

### Task 1.1 前端本体内核契约兼容 `sections` 与命令上限

**Files:**
- Modify: `frontend/packages/workbench/src/services/model-contract-validation.ts`（`definition()` 允许可选 `sections`；`prepareModelCommand()` 上限 64 KiB → 256 KiB）
- Modify: `frontend/packages/workbench/src/contracts/ontology-kernel.ts`（`ModelDefinition.sections?: Record<string, unknown>` 已存在则只补注释）
- Test: `frontend/packages/workbench/tests/model-contract-sections.test.mjs`（新建）

**Interfaces:**
- `definition(v: unknown): v is ModelDefinition`：顶层键允许 `['modelId','version','objectTypes','relationTypes', ...(has sections ? ['sections'] : [])]`；`sections` 只校验为普通对象（不做深层 typed 校验，交给内核 `validateSections`）；其余 typed core 校验保持不变。
- `prepareModelCommand(input): ModelCommand`：`JSON.stringify(frozen)` 的 UTF-8 字节数上限 `256 * 1024`；错误文案改为“模型命令超过 256 KiB，请减少定义后重试。”
- `modelRecord()` 的 digest 复算继续用 `canonicalModelDigest(v.definition)`（已覆盖全部键，无需改）。

- [ ] **Step 1：写失败测试**：fixture 含 `sections.source.working.actions/flows/bindings/rules` 的合法定义 → `definition()` 必须 true；无 `sections` 的旧定义仍 true；`sections` 为非对象（数组/字符串）→ false；200 KB 合法命令 → `prepareModelCommand` 通过；300 KB → 抛“256 KiB”。
- [ ] **Step 2：跑测试确认失败**：`node --test frontend/packages/workbench/tests/model-contract-sections.test.mjs`（预期 `definition()` 返回 false / 64 KiB 报错）。
- [ ] **Step 3：实现**：按 Interfaces 修改两处；新增 fixture `frontend/packages/workbench/tests/fixtures/legacy-mirror-model.json`（**合成**模型：2 个对象/1 关系 + 1 action/1 flow/1 binding/1 rule/1 identityRule/1 valueRule/1 semantics item/1 release；不得使用真实业务数据；体积 < 10 KB）。
- [ ] **Step 4：跑通并回归**：`node --test frontend/packages/workbench/tests/model-contract-sections.test.mjs frontend/packages/workbench/tests/model-workspace-state.test.mjs frontend/packages/workbench/tests/model-workspace-components.test.mjs` 全绿。
- [ ] **Step 5：提交**：`fix(ontology): accept sections in model workspace contract envelope`。

**验收证据：** 测试输出；fixture 能通过 `definition()` 且 `canonicalModelDigest` 与内核等价实现一致（用同一 fixture 在 backend 单测里对比一次）。

### Task 1.2 工作区模型投影（旧工作模型 ↔ 内核定义）单一实现

**Files:**
- Create: `frontend/packages/workbench/src/services/ontology-workbench-projection.ts`
- Modify: `backend/src/ontology-kernel/model-projection.ts`（改为 re-export/委托共享实现，保留 `projectOntologyModel`/`restoreOntologyModel` 名称）
- Test: `frontend/packages/workbench/tests/ontology-workbench-projection.test.mjs`（新建）、`backend/tests/ontology-kernel-projection.test.ts`（既有，补 sections 往返用例）

**Interfaces:**
- `export function projectWorkbenchModel(model: OntologyModel, key: {modelId: string; version: string}, meta?: {revision: number; updatedAt: string}): ModelDefinition` —— 复用现有投影规则（`KINDS`/`bounds`/propertyDefinition）；未知属性类型/基数必须失败（`UNSUPPORTED_PROPERTY_TYPE`/`UNSUPPORTED_CARDINALITY`）。
- `export function restoreWorkbenchModel(definition: ModelDefinition): OntologyModel` —— 优先 `sections.source`；无 sections 时由 typed core 合成（对象/关系/角色/关系属性 → `working`，`releases: []`、`semantics: {items: []}`、`sources: []`），供内核工作区打开内核原生模型。
- `export function normalizedWorkbenchModel(model: OntologyModel): OntologyModel` —— 补齐缺失集合（objects/relations/actions/flows/bindings/rules/identityRules/valueRules/measures 缺省 `[]`），与 `frontend/packages/workbench/src/services/modeling-helpers.ts` 的 `normalizeOntologyModel` 语义一致（实现时直接复用该函数，不重复实现）。
- `export function workbenchModelIsLossless(model: OntologyModel, definition: ModelDefinition): {lossless:boolean; differences:string[]}` —— 用于迁移/测试证明 `restore(project(model))` 与原模型 `isDeepStrictEqual`（时间/顺序无关时给出差异）。

- [ ] **Step 1：写失败测试**：合成含 9 个 working 分区 + semantics + releases + 扩展键 `meta`/`logs` 的模型 → `projectWorkbenchModel` → `restoreWorkbenchModel` → deep equal；无 sections 的 typed-core 定义 → restore 出空分区骨架；未知属性类型 → 抛错。
- [ ] **Step 2：跑测试确认失败**（文件不存在/函数未导出）。
- [ ] **Step 3：实现共享投影**：把 `backend/src/ontology-kernel/model-projection.ts` 的纯逻辑迁入前端 service（可以 import frontend contracts 类型），backend 文件改为 `export {projectWorkbenchModel as projectOntologyModel, restoreWorkbenchModel as restoreOntologyModel} from '../../../frontend/packages/workbench/src/services/ontology-workbench-projection.ts'`（沿用 backend→frontend 现有运行时导入先例：`backend/src/ontology/repository.ts:18` 引 `object-publication.ts`）。
- [ ] **Step 4：回归**：`node --test frontend/packages/workbench/tests/ontology-workbench-projection.test.mjs`；`cd backend && npx tsx --test tests/ontology-kernel-projection.test.ts tests/ontology-kernel-sections.test.ts`；`npm run typecheck --prefix backend`。
- [ ] **Step 5：提交**：`refactor(ontology): share workbench model projection between kernel and workbench`。

**验收证据：** lossless 测试；backend 既有投影/分区测试全绿；typecheck 0。

### Task 1.3 唯一工作区：按既有本体工作台设计全量建模（D6 已确认）

**设计母本（必须对齐，不新建通用编辑器）：**
- `frontend/packages/workbench/src/features/ontology/OntologyPage.tsx`（六业务导航页/对象页签/抽屉/对话框/状态提示）
- 其子组件：`ObjectTree`、`ObjectEditor`、`PropertyEditor`、`ModelingPanels`、`GlobalModelingView`、`StructuredModelingForm`、`DefinitionCatalog`、`ObjectCreation`、`ObjectDraftInbox`、`EditRecoveryDialog`、`ObjectVersions`、`recognition/RecognitionReview`
- 设计依据：`docs/adr/0011-object-centered-ontology-workbench.md`、`docs/discussions/2026-10-14-ontology-workbench-prototype.md`、`docs/prototypes/ontology/workbench-coverage.md`

**Files:**
- Modify: `frontend/packages/workbench/src/features/ontology/kernel/OntologyModelWorkspace.tsx`（工作台外壳：顶栏/面包屑/六页导航/对象详情九页签/状态提示）
- Modify: `frontend/packages/workbench/src/features/ontology/kernel/workspace-state.ts`（状态改为 `OntologyModel` + 内核 ModelRecord）
- Create: `frontend/packages/workbench/src/features/ontology/kernel/workbench/OntologyWorkbenchEditor.tsx`（承载既有工作台布局的数据驱动版本）
- Create: `frontend/packages/workbench/src/features/ontology/kernel/workbench/sections/{DefinitionsPage,SemanticsPage,ActionsFlowsPage,BindingsPage,ReleasesPage}.tsx`（六个业务导航页中除对象目录/图谱外的全局页，按既有原型文案与交互）
- Modify（改造为受控组件，保留既有视觉与交互）：`frontend/packages/workbench/src/features/ontology/{ObjectTree,ObjectEditor,PropertyEditor,ModelingPanels,GlobalModelingView,StructuredModelingForm,DefinitionCatalog,ObjectCreation,ObjectDraftInbox,EditRecoveryDialog,ObjectVersions}.tsx`
- Test: `frontend/packages/workbench/tests/model-workspace-editor.test.mjs`（新建，复用 `model-workspace-component-driver.mjs`；补充既有工作台布局断言）

**Interfaces:**
- `ModelWorkspaceSession` 状态由 `{definition: ModelDefinition}` 改为 `{model: OntologyModel; saved?: ModelRecord; historical: boolean}`；`definition` 在保存/校验时由 `projectWorkbenchModel(model, key, meta)` 现算；`digest` 用 `canonicalModelDigest(definition)` 复算。
- 工作台外壳 props：`{service: OntologyKernelService; session: ModelWorkspaceSession; identityKey?: string; onOpenArchive?: () => void}`；六个业务导航页与九个对象页签的 `aria` 标签、文案、空状态沿用既有设计（对照 `OntologyPage.tsx:242,258`）。
- 编辑动作（对象增删改、属性、关系/角色、actions/flows/bindings/rules/identityRules/valueRules/measures/semantics、扩展键）都 mutate `OntologyModel` 深拷贝；`edit()` 仍禁止改变已保存模型的 `modelId/version`（必须“复制到新版本”）。
- 保存：`saveModel` payload = 投影后的完整 `ModelDefinition`（含 `sections.source = model`、`sections.snapshot = {revision, updatedAt}`）；校验/发布沿用内核 `checkModel/publishModel`；发布前必须在“版本与发布”页显示校验结果与影响摘要（沿用既有发布核对交互）。
- 复制新版本：`copyVersion(label)` 复制当前 `OntologyModel`（含全部 working 分区与扩展键），不清空 `sections`。
- 历史/发布状态：现有内核 `ModelVersionDirectory` 目录 + 历史修订读取并入“版本与发布”页；对象级 releases 以只读归档卡片展示（不提供发布/恢复按钮）。
- **数据中心对齐（2026-11-05 评审）**：
  - “数据预览”对象页签是**跨中心只读视图**：经数据中心语义数据/平台记录契约读取该对象类型的已发布模型版本、对象实例计数与最近来源（标注“数据由数据中心提供”），并提供“打开数据中心 · 业务对象/数据目录”的明确跳转；本体工作区不建第二套事实/实例存储。
  - 对象概览的“实体数据数量/来源”由数据中心接口提供；不可用/无权限/未发布时显示明确状态，不显示 0 或伪造值。
  - “版本与发布”页的发布核对增加**数据中心消费者影响摘要**（复用数据中心影响分析 API：映射运行/应用动作/AI 工具），作为发布前可见依据，不另造口径。
  - 识别工具入口（候选审核/采纳）放在单一工作区内，任务/候选数据只读来自识别 API；采纳按 D7 经内核模型写通道（Phase 3 完成 UI，Phase 1 仅预留入口与契约）。
- 草稿箱/四步创建：保留既有交互，但对象草稿仅存在于**当前编辑会话内存**（不新增 PG 草稿表）；未完成对象不进入 working 模型，完成后加入模型并走 `saveModel`（如用户确认需要跨刷新草稿，另开任务并在报告中标注）。

- [ ] **Step 1：写失败组件测试**（按既有工作台布局断言）：六个业务导航页与九个对象页签渲染；打开含 sections 的模型 → 各分区计数正确；对象目录搜索/父子层级与既有设计一致；修改对象属性/新增 action → 保存 payload 的 `sections.source.working.actions` 更新且 typed core 同步；保存后 digest 与读回一致；复制新版本保留 sections；已发布版本只读；历史修订只读；空模型/无权限/错误态有既有中文提示。
- [ ] **Step 2：跑测试确认失败**（新组件缺失/现工作区拒绝 sections）。
- [ ] **Step 3：先移植对象目录/对象详情/概览/属性（复用 ObjectTree/ObjectEditor/PropertyEditor），再移植六个全局页与九页签**；保持既有 CSS 类名与文案，避免用户看到“另一套 UI”。
- [ ] **Step 4：回归**：`node --test frontend/packages/workbench/tests/model-workspace-*.test.mjs frontend/packages/workbench/tests/ontology-kernel-http.test.mjs`；`npm run typecheck --prefix frontend`。
- [ ] **Step 5：提交**：`feat(ontology): rebuild single ontology workspace on kernel authority using existing workbench design`。

**验收证据：** 组件测试 + 隔离环境浏览器走查（六页/九页签/创建/编辑/校验/发布/历史/回滚），截图与命令摘要记录；旧设计对照检查表（逐页/逐页签“保留/改造/退役”说明）。不得在固定实例做写操作。

### Task 1.4 模型变更通道统一（D7）

**Files:**
- Modify: `backend/src/ontology/repository.ts`（`writeModel` kernel 模式：目标版本规则、active 基线、`enqueueModelSync`）
- Modify: `backend/src/ontology/repository.ts:110-171`（`reconcileModelSync`/`kernelMirrorStatus` 按新版本规则对账；保留 digest 校验）
- Modify: `backend/src/ontology/domain.ts`/`modeling.ts`（仅在 D7 建议下保留内部路径；用户写 API 的 410 闸门在 Phase 3）
- Test: `backend/tests/ontology-kernel-dual-write.test.ts`（补用例）、`backend/tests/ontology-kernel-model-workspace.test.ts`（补用例）

**Interfaces（建议方案 D7）:**
- `writeModel` 在 kernel 模式的版本解析：`resolveInternalDraftVersion(tx)` —— 查 `model_sync_intents`/内核目录，找到当前可写的内部 draft 版本（`auto-*` 且 status='draft'）则复用；否则以 `auto-<newRevision>` 命名新建（内容 = **当前 active published 模型定义** + 本次变更）。
- `flushModelSync` 的 `saveModel` 目标从 `version:String(revision)` 改为解析后的内部 draft 版本；意图表仍以 PG `revision` 为序号，payload/digest 不变。
- 对账 `reconcileModelSync`：读取内部 draft 版本当前修订的 digest 与意图 digest 比对；`kernelMirrorStatus.inSync` 语义不变。
- 只允许 `persistRecognitionModel`/`importModel` 等系统内部调用进入该通道；浏览器用户建模 API 在 Phase 3 统一 410。

- [ ] **Step 1：写失败测试**（一次性库 + 隔离 Neo4j namespace，`METAONTOOS_NEO4J_ORIGIN` opt-in）：active 已发布 v22，识别采纳一次 → 产生 `auto-*` draft 版本、内容=active+采纳对象、digest 对账 inSync；再采纳一次 → 同一 `auto-*` 版本 revision+1，不产生第二个版本；用户发布该 draft 后再次采纳 → 新 `auto-*` 版本从新 active 派生。
- [ ] **Step 2：跑测试确认失败**。
- [ ] **Step 3：实现版本解析与 active 基线**；更新 `reconcileModelSync`；确保 `GET /api/ontology/model` 读路径在用户版本发布后不再返回旧版本（改为读 active 模型）。
- [ ] **Step 4：回归**：`node .local/scratch-db2.mjs "cd backend && npx tsx --test tests/ontology-kernel-dual-write.test.ts tests/ontology-kernel-model-workspace.test.ts tests/repository.test.ts"`（真实命令以仓库现行为准）；`npm run typecheck --prefix backend`。
- [ ] **Step 5：提交**：`feat(ontology): route internal model mutations through one writable draft version`。

**验收证据：** 一次性库 + 隔离 namespace 的测试输出（含 digest/版本号）；**不得**对固定实例 `local-ontology` 执行写操作。

### Task 1.5 版本口径与回滚能力（D8）

**Files:**
- Modify: `backend/src/ontology-kernel/contracts.ts`（Command 增加 `activateModel`；`AuthorizationRequest.action` 复用 `model:publish`）
- Modify: `backend/src/ontology-kernel/service.ts`（`execute` 分支：校验目标已发布、`setActiveModel`、写 operation 标记、不新增修订；幂等重放）
- Modify: `backend/src/ontology-kernel/platform-service.ts`（`command` 的 action 映射加 `activateModel:'model:publish'`）
- Modify: `frontend/packages/workbench/src/contracts/ontology-kernel.ts`、`services/model-contract-validation.ts`（命令类型/回执 kind 扩展；仅 UI 提供“回退到已发布版本”动作，需二次确认）
- Modify: `docs/api/2026-10-30-semantic-service-contract.md`（写接口命令种类 + 回滚语义 + 错误码）
- Test: `backend/tests/ontology-kernel-service.test.ts`（补）、`backend/tests/ontology-kernel-platform-service.test.ts`（补）、`frontend/packages/workbench/tests/ontology-kernel-http.test.mjs`（补）

**Interfaces:**
- `type Command = ... | {kind:'activateModel'; payload:{modelId:string;version:string}}`
- 语义：目标版本必须 `published` 且存在不可变修订；`expectedRevision` 是**调用方上次读到的当前 active 模型记录（ModelRecord）revision**，执行时与当前 active revision 比对，不匹配返回 `conflict/REVISION_CONFLICT`（防止并发发布被静默覆盖）；`operationId` 幂等（同 payload 重放返回同一 committed 结果，不重复写、不新增修订）；成功后 active 指针切到目标 `{modelId,version,digest}`；receipt `{kind:'activateModel',entityId:modelId,revision: target.revision}`。
- 权限：`model:publish`；审计：operation 标记保留 principal/digest/result。

- [ ] **Step 1：写失败测试**：已发布两版 A/B，active=B → `activateModel A` 成功且 active.digest=A.digest；重放同 operationId 返回同一结果且无新修订；目标未发布 → `rejected/MODEL_NOT_PUBLISHED`；权限拒绝 → `rejected/FORBIDDEN`；并发 expectedRevision 不匹配 → `conflict/REVISION_CONFLICT`。
- [ ] **Step 2：跑测试确认失败**。
- [ ] **Step 3：实现命令 + 授权 + 契约文档**；前端只加服务层命令类型（UI 按钮在 Phase 4 回滚演练前接入）。
- [ ] **Step 4：回归**：后端内核测试全绿、宿主内核白名单测试全绿（`ontology-kernel-host-consumer.test.mjs`、`ontology-api-host.test.mjs`）、前端契约测试全绿；typecheck 两侧。
- [ ] **Step 5：提交**：`feat(ontology-kernel): activate published model version for rollback`。

**验收证据：** 真实 Neo4j opt-in 用例（隔离 namespace）证明 active 指针切换与幂等；契约文档 diff。

### Task 1.6 消费方读源迁移（D9 第一步）

**Files:**
- Create: `backend/src/ontology-kernel/model-reader.ts`（`readActiveWorkbenchModel(identity, modelId)`：读 active published 定义 → `restoreWorkbenchModel`；供应用中心/图表/星图/旧只读页复用）
- Modify: `backend/src/application/repository.ts`（`:38` 的 PG snapshot 读改为模型读；`provider.ts` 改为基于 active 模型 + releases 归档只读口径——对象级 release 不迁入内核，需明确“应用能力解析 = 已发布整模型 + 归档 release 只读查询”或保留 PG 只读查询但**不**依赖冻结快照的 current 语义）
- Modify: `integrations/dsh-workbench/src/metaontoos-chart-host.mjs`（`:56,81,100` 读源改为内核 active 模型读取端点/适配器；`:106` preview 改数据中心预览或保留只读旧端点并标注）
- Modify: `integrations/dsh-workbench/src/client.tsx:172`（`loadSnapshot` 改注入内核模型读取；`preview` 改数据中心对象数据/平台记录接口，按数据中心设计把“定义”和“实例”分开）
- Modify: `integrations/dsh-workbench/src/framework/use-ontology-orbit.ts`（读内核 active 模型统计）
- Modify: `frontend/packages/workbench/src/features/data/SemanticDataExplorer.tsx:96`（数据中心血缘从旧 `ontology.lineage` 改读内核已发布模型/新血缘接口；保持只读与权限校验）
- Test: `backend/tests/application-*.test.ts`、`integrations/dsh-workbench/test/metaontoos-chart-view.test.mjs`、`frontend/packages/workbench/tests/semantic-components.test.mjs`、`frontend/packages/workbench/tests/data-center-client.test.mjs` 增/改；新增 `backend/tests/ontology-kernel-model-reader.test.ts`

**Interfaces:**
- 后端内部读：`readActiveWorkbenchModel(identity, modelId): Promise<{model: OntologyModel; modelRef: ModelRef; revision: number; updatedAt?: string}>`（权限 `model:read`；不存在→明确错误码）。
- 宿主侧读：新增只读适配方法（不得把内核凭据暴露给浏览器；沿用宿主令牌边界），如 `GET /metaontoos-platform/ontology-kernel-api/models/active?modelId=`（需要时新增白名单和测试）。
- 图表抽屉对象详情 `chartObjectDetail` 输入改为 `{model, modelRef, revision, readAt}`；**定义部分**（属性/关系/动作/编排/绑定/规则/语义 pin）从内核已发布模型读取；**实例/来源/数量**不再从旧 `/modeling/preview` 合成，改走数据中心语义数据/平台记录契约并标注“数据由数据中心提供”；对象级 release 展示从模型 `releases`（sections.source 内）读取，标“归档只读”。
- 数据中心 `SemanticDataExplorer` 的血缘查询保持只读；若 Phase 1 暂时保留旧 `/api/ontology/lineage`，必须列入 Phase 4 关停清单并在 UI 标注过渡态，不得新增对 PG 冻结快照 current 语义的依赖。

- [ ] **Step 1：写失败测试**：应用中心提案在模型发布新版本后读到新 actions/flows；图表工具/抽屉读新 active 模型并展示 sections 分区（实例数据来自数据中心契约）；星图统计随新版本变化；数据中心血缘在模型新版本发布后仍可读；无 active 模型时给出明确错误而非空白。
- [ ] **Step 2：跑测试确认失败**。
- [ ] **Step 3：实现读源迁移**；对暂时无法迁移的旧读接口（如 `/modeling/preview`、`/lineage`）保留只读路径并列入 Phase 4 关停清单，不提前删除。
- [ ] **Step 4：回归**：后端相关测试 + 宿主测试 + 前端组件测试 + 数据中心客户端测试；`npm run typecheck --prefix integrations/dsh-workbench`。
- [ ] **Step 5：提交**：`refactor(consumers): read ontology model from kernel active version`。

**验收证据：** 迁移前后对比（同一模型两版，消费者随 active 切换）；宿主边界测试（只读、同源、身份头拒绝）。

### Task 1.7 只读归档开关与归档入口骨架

**Files:**
- Modify: `backend/src/config.ts`（新增可选 `legacyModeling?: {mode:'writable'|'readonly'|'retired'}`，严格校验，默认 writable）
- Modify: `backend/src/app.ts`（`OntologyController`/`RecognitionController` 用户写路由统一闸门：mode!=='writable' 时 `DomainError(...,410,'LEGACY_MODELING_RETIRED')`；读路由保留）
- Modify: `backend/src/ontology/repository.ts`（服务层同样拒绝用户写入口，防绕过）
- Create: `frontend/packages/workbench/src/features/ontology/archive/LegacyArchivePage.tsx`（或给 `OntologyPage` 增加 `mode:'archive'`；只读展示对象/属性/关系/动作/编排/规则/语义/release/草稿/识别任务摘要 + 导出入口）
- Modify: `OntologyCenterPage.tsx`（`legacy` prop 保留但仅从显式归档入口/深链接挂载；Phase 3 再删 tab）
- Test: `backend/tests/api.test.ts`（补 410 用例）、`frontend/packages/workbench/tests/ontology-archive.test.mjs`（新建）、宿主白名单测试保持

- [ ] **Step 1：写失败测试**：配置 `readonly` 时 `PUT /api/ontology/model`、`POST /api/ontology/modeling/command`、drafts 写、识别写均返回 410 且不产生副作用；读路由 200；归档页只读渲染且无写按钮。
- [ ] **Step 2：跑测试确认失败**。
- [ ] **Step 3：实现配置/闸门/归档骨架**。
- [ ] **Step 4：回归**：后端 HTTP 测试 + 前端测试 + 宿主测试；typecheck。
- [ ] **Step 5：提交**：`feat(ontology): add read-only archive mode for legacy modeling`。

**验收证据：** 410 响应体（code/message）；归档页截图；配置示例只写 `.example`（秘密不落仓库）。

### Task 1.8 Phase 1 门禁与交付记录

- 全量门禁：§0 的全部命令 + `npm run build --prefix frontend` + 宿主测试；真实库用例用 `.local/scratch-db2.mjs`；内核 opt-in 用隔离 namespace。
- 更新文档：`docs/development/2026-11-05-ontology-consolidation-phase1.md`（实测证据、边界、未完成项）。
- 提交示例：`docs(ontology): record phase 1 kernel capability and consumer migration evidence`。
- **Phase 1 退出条件：** Task 1.1–1.7 全绿；隔离环境完成“打开含 sections 模型 → 编辑对象+action → 校验 → 发布新版本 → 消费者读到新版本 → activateModel 回退”端到端走查；未完成项清单明确。

## 4 Phase 2：迁移工具与 dry-run 设计

**本期边界：** 只交付 dry-run 设计 + 脚本骨架（默认只读），**不实现 apply 写路径**；apply 在用户批准 dry-run 报告后另行开工。

### 4.1 工具与安全边界

- 入口：`backend/scripts/migrate-ontology-legacy-to-kernel.ts`（`npx tsx`），以及可复用模块 `backend/src/ontology-kernel/legacy-migration.ts`（纯函数：投影、状态判定、报告构建，可单测）。
- 默认 `--dry-run`（缺省即 dry-run）；`--apply` 必须同时给 `--workspace=<id> --expected-revision=<n> --confirm=<workspace>:<revision>` 且输出计划后要求二次确认（本期不实现执行体，只留 `throw new Error('apply not implemented in phase 0/2 design')`）。
- 读取：
  - PG：运行配置 `databaseUrl`（app 角色，设置 `metaontoos.workspace_id/operator_id` GUC 以通过 RLS；dry-run 只 SELECT）；若需要读取归档类表可只读使用 `backend/.local/migration-admin.json`（本机私有）。
  - 内核：运行配置 `ontologyKernel`（origin/namespace/username/password），只读事务（Query API v2 open → MATCH/RETURN → DELETE 回滚）。
  - 不硬编码端口/密码；写报告不含秘密。
- 输出：stdout 摘要 + `--report=<path>` JSON + Markdown 报告；默认路径 `.local/migration-reports/ontology-consolidation-<timestamp>.<json|md>`（gitignored）。

### 4.2 状态机（只读判定，dry-run 输出）

| 状态 | 条件 | 计划动作 |
| --- | --- | --- |
| `already-consolidated` | 内核存在 `version=String(sourceRevision)` 的 published 且 active 修订，`digest === canonicalDigest(project(sourceSnapshot))`，且无 pending intent | 无写入；报告“已迁移/无需操作” |
| `needs-publish` | 存在 `version=String(sourceRevision)` 的 draft，digest 一致，但未 published/未 active | 计划 `publishModel(expectedRevision=draft.revision)`（Phase 2 apply 未实现） |
| `needs-mirror` | 内核没有该版本记录，且不存在冲突的 active 新版本 | 计划 `saveModel(draft)` → `checkModel` → `publishModel` |
| `needs-mirror-with-draft` | 存在 `auto-*` 内部 draft 且内容已收敛 | 报告内部 draft 与迁移目标冲突，交人工决策（不自动选择） |
| `blocked-diverged` | 同一 `modelId` 的 active 版本存在但不是 `version=String(sourceRevision)`（内核工作区已发布新命名版本） | **中止**：两套 UI 已分叉，先按 §2.1 版本口径人工收敛 |
| `blocked-drift` | PG 快照 revision ≠ `workspaces.revision`（I1c 冻结不一致）或 pending intent 存在 | 中止并报告 pending/digest 差异 |
| `blocked-invalid` | 投影校验失败（未知属性类型/基数、引用悬空、sections 校验失败） | 中止并输出逐项 issue |

- 判定顺序：`blocked-*` 优先；`already-consolidated` 必须先确认 active digest；任何不确定（读失败、版本重复）都按 blocked 处理，不猜测。

### 4.3 dry-run 报告 JSON schema（v1）

```json
{
  "schemaVersion": 1,
  "generatedAt": "2026-11-05T15:00:00.000Z",
  "mode": "dry-run",
  "tool": "migrate-ontology-legacy-to-kernel@0.1.0",
  "source": {
    "workspaceId": "local-ontology",
    "revision": 22,
    "snapshotRevision": 22,
    "snapshotUpdatedAt": "2026-10-26T02:39:14.803Z",
    "snapshotBytes": 43823,
    "sourceDigest": "<sha256 of projected definition>",
    "normalized": true
  },
  "target": {
    "namespace": "metaontoos_local",
    "workspaceId": "local-ontology",
    "dataRevision": "11",
    "models": [{"modelId": "local-ontology", "version": "22", "currentRevision": 23}],
    "active": {"modelId": "local-ontology", "version": "22", "digest": "d4c5652b…"},
    "pendingIntents": 0
  },
  "state": "already-consolidated",
  "mapping": {
    "counts": {
      "objectTypes": {"source": 33, "projected": 33},
      "properties": {"source": 211, "projected": 211},
      "relationTypes": {"source": 38, "projected": 38},
      "roles": {"source": 76, "projected": 76},
      "actions": {"source": 1, "inSections": 1},
      "flows": {"source": 1, "inSections": 1},
      "bindings": {"source": 35, "inSections": 35},
      "rules": {"source": 3, "inSections": 3},
      "identityRules": {"source": 3, "inSections": 3},
      "valueRules": {"source": 9, "inSections": 9},
      "measures": {"source": 0, "inSections": 0},
      "semanticsItems": {"source": 10, "inSections": 10},
      "releases": {"source": 3, "objectLevel": 2, "wholeModelLegacy": 1, "migrated": false},
      "sources": {"source": 5, "inSections": 5}
    },
    "differences": [],
    "unmappedFields": [{"path": "working.releases[0].importProvenance", "reason": "NO_KERNEL_FIELD", "preservedIn": "sections.source"}],
    "invariantChecks": [
      {"code": "KEY_UNIQUENESS", "checked": true, "result": "pass"},
      {"code": "PARENT_EXISTENCE", "checked": true, "result": "pass"},
      {"code": "PARENT_ACYCLIC", "checked": true, "result": "pass"},
      {"code": "ORIGIN_ENUM", "checked": true, "result": "info"},
      {"code": "REFERENCE_TARGET", "checked": true, "result": "pass"},
      {"code": "SEMANTIC_PINS", "checked": true, "result": "pass"}
    ]
  },
  "archiveOnly": {
    "releases": [{"version": "v1.0", "objectId": "object-poc-material", "publication": "formal", "publishedAt": "2026-10-16T04:56:24.045Z"}],
    "modelHistory": {"revisions": 23, "range": [0, 22]},
    "drafts": {"total": 13, "draft": 8, "completed": 4, "removed": 1},
    "recognition": {"tasks": 6, "dataSets": 103, "dataRows": 13571, "attachments": 6, "adoptions": 4, "aliases": 102}
  },
  "versionPolicy": {
    "modelId": "local-ontology",
    "baselineVersion": "22",
    "plannedVersion": null,
    "reason": "already published and active; no new version required"
  },
  "plannedCommands": [],
  "idempotency": {
    "operationIdScheme": "consolidate:<workspaceId>:<revision>:<kind>:v1",
    "existingOperationMarkers": [{"operationId": "publish-model:local-ontology:22", "kind": "publishModel"}]
  },
  "checks": [{"code": "SNAPSHOT_REVISION_MATCH", "level": "pass", "detail": "workspaces.revision=22, snapshot.revision=22"}],
  "abortConditions": [],
  "writesPerformed": 0,
  "result": "ready"
}
```

- `result` 枚举：`ready`（可进入 apply 审批）、`no-op`（already-consolidated）、`blocked`（任一 abortConditions）、`error`（工具/连接失败）。
- 报告必须回答：①旧/新逐类计数与差异；②未映射字段及保留位置；③旧不变量自检结果；④归档范围与数量；⑤版本策略；⑥计划命令（kind/operationId/expectedRevision/payloadDigest）；⑦现有 operation 标记；⑧中止条件；⑨`writesPerformed=0` 声明。
- Markdown 报告把 counts/differences/plannedCommands/abort 以表格呈现，附复跑命令与环境（不写秘密）。

### 4.4 转换规则（与 Phase 0 映射分析一致）

- `R1 归一化`：`normalizeOntologyModel(snapshot.model)`（补缺失集合，`measures → []`）。
- `R2 对象类型`：`id/name/key/parentId/description/properties`；属性 `type → kind` 显式映射（string/number/boolean/date/enum/reference），未知类型 `FAIL UNSUPPORTED_PROPERTY_TYPE`。
- `R3 关系类型`：`from/to/cardinality` 合成 `roles`（`from:min1,max=from`、`to:min0,max=to`；`bounds()` 与内核投影一致），携带 `name/from/to/cardinality/direction/condition/description` 与关系属性。
- `R4 sections`：`{source: 整个旧 OntologyModel verbatim, snapshot:{revision, updatedAt}}`；**不得**按字段重建 actions/flows/bindings/rules/semantics/releases。
- `R5 版本`：基线 `version=String(sourceRevision)`；`already-consolidated/needs-publish/needs-mirror` 三态由 §4.2 判定；不新建命名版本（除用户另行要求）。
- `R6 写入（apply，本期不实现）`：严格 `saveModel`（draft，operationId 稳定）→ 只读 `checkModel(publish=true)` → `publishModel`；每步记录 receipt/digest；任一步失败即中止，不留下半发布（publish 失败不改 active）。
- `R7 归档`：迁移前导出 `workspaces.snapshot` + `model_history` + `drafts` + `recognition_*` 元数据为只读归档（JSON+gzip+sha256 清单），不删除原表数据。
- `R8 幂等`：`operationId = "consolidate:<workspace>:<sourceRevision>:saveModel:v1"`；重复运行先查 `GET /api/ontology/kernel/operations/:id`，已 committed 则跳过并核对 digest。
- `R9 失败**：所有读取/投影/校验失败都输出 issue 并以非 0 退出（状态码：0 成功/无操作，2 blocked，3 连接或工具错误），禁止部分写入后继续。

### 4.5 验证方法（真实证据）

| 场景 | 方法 | 期望 |
| --- | --- | --- |
| 本地固定实例 dry-run | 只读 PG + 只读内核；`node backend/scripts/... --dry-run --report=.local/migration-reports/local.json` | `already-consolidated`；`writesPerformed:0`；与 Phase 0 盘点数字一致 |
| 一次性库 + 隔离内核 namespace 端到端 | `node .local/scratch-db2.mjs "<tsx 脚本>"`，env 指向隔离 namespace（如 `metaontoos_consolidation_<hex>`）与一次性库；先造 legacy 工作区 → dry-run → （未来）apply → 计数/digest/active 核对 | 报告 `ready/no-op` 与真实结果一致；无写入固定实例 |
| 漂移/分叉负例 | 构造 pending intent、快照 revision 不一致、内核 active 为其他命名版本 | 分别判 `blocked-drift`/`blocked-diverged` 并中止 |
| 幂等 | 重复 dry-run；apply 后重跑 dry-run | 报告与首次一致，无新增计划命令 |

- **本轮只做 dry-run 与骨架**：在固定实例上跑 dry-run 并记录报告（只读）；apply 相关测试只有在用户批准后才写。

### 4.6 Phase 2 验收标准

- dry-run 报告字段/状态机/转换规则有单测（`backend/tests/legacy-migration.test.ts`）覆盖：三态判定、差异报告、未知属性类型失败、pending/drift 中止、幂等 operationId。
- 固定实例 dry-run 报告真实生成并归档，结果为 `already-consolidated/no-op`（与 Phase 0 证据一致）。
- 一次性库 + 隔离 namespace 的端到端演练在**不含 apply 写路径**的前提下完成（dry-run 一致性 + 状态判定）。
- **不写迁移写路径**（`--apply` 仅抛“未实现/待批准”）。

## 5 Phase 3：单一入口与只读归档

**完成定义：** 本体中心只剩一个建模入口；旧页仅归档模式可达；深链接按映射表重定向且无死链；识别/图表功能在新归属可用；旧用户写 API 返回 410；数据中心/应用中心/AI 工具读新 active 模型正常。

### 5.1 前端入口收敛

- Modify `frontend/packages/workbench/src/features/ontology/kernel/OntologyCenterPage.tsx`：删除 `model-center-tabs` 双 tab；直接渲染唯一 `OntologyModelWorkspace`；保留 hidden 的 archive 挂载点（仅 `#ontology-archive` / `?legacy=readonly` 显式进入）。
- `legacyLink()` 改为 `archiveLink()`：只接受 `#ontology-archive`；旧 `#ontology-recognition=`/`#ontology-object=` 交给宿主重定向映射（§5.2）。
- Modify `integrations/dsh-workbench/src/client.tsx`：`legacy` prop 改为按需加载归档页；`ApplicationCapabilityContext` 继续包唯一工作区。
- Modify 旧页 `OntologyPage.tsx`：仅归档模式使用；删除/停用写按钮与发布到内核横幅（保留只读展示）；`readonly` 强制 true。

- [ ] Step 1：写失败测试（`model-workspace-components.test.mjs` 改断言：无「既有建模」tab；旧 hash 不再切 tab；归档入口只在显式 hash 打开）。
- [ ] Step 2：实现 + 更新 33 个受影响测试/脚本清单（见盘点 §4：必改 11 + 浏览器 9 + 后端 HTTP 13）。
- [ ] Step 3：浏览器走查（隔离实例）覆盖：单一入口建模全流程、旧深链接不空白、归档只读。
- [ ] Step 4：提交 `feat(workbench): single ontology modeling entry with read-only archive`。

### 5.2 深链接重定向映射表（必须逐条实现 + 测试；已按数据中心设计对齐）

| 旧入口 | 新行为 | 测试 |
| --- | --- | --- |
| `#ontology-recognition=<taskId>` | 宿主仍选 `metaontoos-center-ONTO`；单一工作区打开“识别工具”面板并加载该任务（候选/任务只读来自识别 API）；数据中心「数据接入」完成后提供“前往本体中心采纳识别候选”的跨中心链接。**不把识别审核搬进 DATA 面板**（数据中心不写本体模型，`2026-10-14-data-center-design.md:126`） | `recognition-navigation.test.mjs` 改（仍选 ONTO，但目标为工作区识别面板）；新增工作区识别入口组件测试；`recognition-runtime.test.mjs` 链接生成保持不变 |
| `#ontology-object=<objectId>` | 取消旧页消费；宿主映射 objectId→active 模型 typeId：命中 → ONTO 工作区选中对象类型定义，并给出“在数据中心查看数据实例/来源”的显式链接；未命中 → 数据中心「业务对象」受控深链接（需 Phase 3 为 `SemanticDataExplorer` 增加 `objectId` 入参）；仍找不到显示“已归档”状态 | `agent-chart-navigation.test.mjs` 改；`chart-object-detail` fixture；`SemanticDataExplorer` 深链接测试 |
| `#ontology-archive`（新增） | 打开只读归档页 | 新增 |
| `metaontoos-center-ONTO` | 唯一模型工作区（默认 tab） | 既有 panel 测试保持 |
| `#application-proposal=` / `#shared-policies` | 不变（重构 observer 不误伤） | 既有测试保持 |
| 图表点击（当前 `openChartObject` 抽屉） | 保留聊天抽屉；**定义部分**改读内核已发布模型（Task 1.6），**实例/来源/数量**走数据中心语义数据/平台记录契约并标注归属；抽屉提供“打开数据中心 · 业务对象”链接 | `metaontoos-chart-view.test.mjs`；新增实例数据归属断言 |
| AI 输出中的 reviewLink | 链接格式不变（`#ontology-recognition=`，ONTO 面板），落到工作区识别工具面板 | `recognition-runtime.test.mjs` 保持 + 目标断言更新 |

### 5.3 识别归属（按数据中心设计校正，D2/D7）

- **数据中心保留数据接入**：文件上传、解析、登记、资产上下文继续在 `DataCenterPage`「数据接入 / 添加数据」（`DataCenterPage.tsx:45,56`；`DataAddWizard`/`DataRegistrationPanel`）；**不新增 DATA 识别审核页**，也不把 `RecognitionReview` 整体搬到 `features/data/`。
- **本体中心承接候选审核/采纳**：把 `RecognitionReview` 组件树迁入单一工作区（建议目录 `features/ontology/kernel/workbench/recognition/`，复用现有组件与严格解析/绑定逻辑），作为工作区内的“识别工具”面板：
  - 任务列表/任务详情/候选来源为**只读**，来自识别 API；
  - “采纳”是模型定义变更：理想路径为后端生成 `adoption-plan`（只读，返回将变更的 working 模型与来源绑定、含 digest）→ 工作区展示 diff 并让用户显式确认 → 工作区用内核 `saveModel` 提交（读-改-写 + 修订核对）；禁止从数据中心页面直接写模型。
  - 若 Phase 3 工期只能先复用现有 `recognition adopt`（内部通道写 draft），必须在报告与 UI 中标注为过渡偏差，并在 Phase 4 前收敛到内核命令路径。
- **后端**：识别路由继续保留 `/api/ontology/recognition/*`（不迁 data-api）；宿主白名单补齐盘点发现的 3 条缺口（remove file / indexes / index-suggestions）；不新增跨中心写入口。
- **数据中心最小改动（Phase 3）**：
  - `SemanticDataExplorer` 增加受控 `initialObjectId/modelId/version` 入参与 hash 解析（沿用同一授权，不得因 objectId 绕过权限），供图表/应用深链接使用；
  - `DataAddWizard`/`DataRegistrationPanel` 在识别任务存在候选时显示“前往本体中心采纳”链接（仅导航，不写模型）；
  - 数据接入/业务对象页文案标明“识别候选采纳与模型发布在本体中心完成”。

### 5.4 后端只读开关与宿主白名单

- 默认配置 `legacyModeling.mode: 'readonly'` 在 Phase 3 验收后生效（部署配置/本地 `.local` 私有配置；仓库只留 `.example`）。
- 用户写路由 410（Task 1.7 已实现）；读路由保留（D9 顺序），但标注 deprecated 计划。
- 宿主：补齐 3 条缺失识别写路由或明确删除对应 UI 能力（盘点 §4.3）；旧建模写 pattern 在 `retired` 模式下可移出白名单（配合路由 410 双保险）。
- 测试：`ontology-api-host.test.mjs` 逐 pattern；410 用例；同源/身份头拒绝保持。

### 5.5 Phase 3 门禁与验收

- 前端/宿主/后端全部测试 + 浏览器走查（CI `platform` 套件更新）；typecheck/build。
- 验收：单一入口可完成对象/属性/关系/角色/actions/flows/bindings/rules/semantics 编辑、校验、发布、历史、回退；旧深链接 11 条逐条验证；识别/图表可用；数据中心/应用中心读新版本正常；旧写 API 410。
- 证据：浏览器截图 + 控制台/page error 断言 + HTTP 回执 + 测试输出，写入 `docs/development/2026-11-05-ontology-consolidation-phase3.md`。

## 6 Phase 4：退役与验收

**完成定义：** 旧建模 UI 与用户写入路径退役；旧数据只读归档可导出/恢复；内核为唯一模型权威；回滚演练通过；文档/运维更新；全部门禁绿。

### 6.1 关闭写入与入口

- 配置默认 `legacyModeling.mode='retired'`；`readonly/retired` 下用户写 API 410（含旧 drafts/import/modeling/recognition 写入口）；内部变更通道保留（若 D7 建议通过）。
- 前端删除 `OntologyCenterPage` 的 legacy/archive 懒挂载与旧页路由入口；归档查询改为独立极简只读页（可保留但默认隐藏，需显式 hash）。
- 移除旧写前端代码/service/测试（按盘点 §4.5 的 33+17 清单分批），避免死代码与误触。

### 6.2 归档、导出与回滚脚本

- `backend/scripts/export-legacy-ontology-archive.ts`：只读导出 `workspaces`（当前+历史 snapshot）、`model_history`、`drafts`、`draft_history`、`objects`、`model_sync_intents`、`recognition_*` 元数据、对象存储引用清单；输出 JSON+gzip+`manifest.sha256.json`；默认落 `.local/archive/`，不得提交。
- `backend/scripts/verify-legacy-ontology-archive.ts`：校验导出清单与 DB 行数/digest 一致；只读。
- 回滚演练（隔离环境）：
  - **R1 只读归档回滚**：`mode` 改回 `readonly`，归档页可浏览（不写）。
  - **R2 模型版本回退**：`activateModel` 切回上一已发布版本（D8），验证数据中心/应用中心读旧版本、影响分析 BREAKING 清单；
  - **R3 PG 快照回滚**：`restoreSnapshotFromKernel()` + 切回 PG 读模式（沿用 I3 演练），验证 `load()` 与历史可读。
- 演练成功标准：每步有命令、回执、读回证据与截图；记录“回滚产生新版本号”情况（前向回滚时）。

### 6.3 文档与运维

- 更新 `docs/operations/2026-11-02-production-runbook.md`（回收步骤、归档恢复、回滚层级）、`docs/operations/2026-11-02-delivery-status.md`、`CLAUDE.md` 必读清单（如新增本计划）。
- 新增 `docs/development/2026-11-05-ontology-consolidation-phase4.md`（退役清单、真实证据、边界）。
- 外部契约变更（`activateModel`/回执 kind）同步 `docs/api/2026-10-30-semantic-service-contract.md`，注明 API 版本策略（破坏性才递增；命令新增按评审决定）。

### 6.4 Phase 4 最终验收清单（2026-11-06 本地状态）

- [x] 本体中心只有一个建模入口；不存在双入口。✅ Phase 3 单一入口（commit `a004b5f4`）+ 隔离浏览器 7/7 PASS（`phase3-single-entry-report.md`）。
- [x] 当前旧建模工作模型/草稿去向明确：模型已在内核（本地已发布基线）；草稿/历史只读归档，清单与所有权说明。✅ `/ontology-archive` 只读归档 + `export-legacy-ontology-archive.ts`/`verify`（14 表，固定实例只读证据）→ [Phase 4 记录 §2](../development/2026-11-06-ontology-consolidation-phase4.md)。
- [x] 识别/图表在新归属可用，旧深链接全部重定向且无空白；识别采纳 create 与 `link-existing`（单来源/双来源/多候选/失败分支）后端、前端、服务层、浏览器均验证；最终隔离浏览器 8/8 PASS。✅ 深链接/归档/图表抽屉/采纳 create/link submit/multi-source/multi-candidate/failure 均有证据；详见 [最终本地门禁汇总](../verification/2026-11-06-ontology-consolidation-e2e/phase4-final-local-gates.md)。
- [x] 旧 PG 数据只读冻结、导出/校验恢复脚本可用；不删除数据。✅ 归档导出/校验真实只读证据（文件 sha256/14 表 digest/内核 active 一致）。
- [~] 已发布模型消费（数据中心语义目录/映射/影响分析、应用中心提案、AI 工具）读新 active 版本正常；影响分析无未解释 BREAKING。⚠️ 应用中心/图表/星图/数据中心血缘已迁移并有 E2E；影响摘要真实 DB 4/4 + Breaking>0/多 run 浏览器 4/4；**AI 工具无持久化模型引用，明确范围外**（不伪造 0 风险）；生产数据量下 BREAKING 未验证。
- [~] 迁移 dry-run 报告经用户确认；若执行 apply，前后逐类计数差异 0 未解释项 + 内核新版本发布并 active。⚠️ dry-run 已生成真实只读报告（`already-consolidated`，writesPerformed=0）；按约束 **apply 未实现/未执行**，等待用户明确批准。
- [x] 回滚演练 R1/R2/R3 通过。✅ 隔离证据 `ontology-rollback-drill.test.ts` 5/5 pass（R1/R2/R3；生产演练待备份窗口）。
- [x] 门禁全绿：typecheck（backend/frontend/宿主）、backend 单测、一次性库真库、前端测试、宿主测试、frontend build、CI 四门。✅ 本地等价门禁全绿：backend typecheck 0、`npm test` 500/479/18（18 项既有环境守卫）、workbench 679/679、host 551 pass/1 skip、build ✓、聚焦真库 41/41；**CI 四门由用户 2026-11-06 明确跳过（本目标验收不依赖 CI）**；完整 `test:db` 20 项为合并前既有基线/环境族（已记录）。
- [x] 生产执行/write 路径/生产数据库操作均未在未经批准时发生；证据记录完整。✅ 本分支仅写任务分支/本地一次性库+隔离 namespace；固定实例与生产库零写入，`dev:status` 仍 `4189d2b8`。

**结论：** Phase 1–4 本地实现、测试与隔离验收已完成（最终本地门禁汇总见 phase4-final-local-gates.md：真库 41/41、浏览器多轮 PASS；CI 四门由用户明确跳过）；剩余为外部依赖：apply 用户批准、生产发布/固定实例重启与生产演练、真实模型推理连接、可选边界（换来源修正、4+ 候选、慢网取消、扫描件 PDF）。

## 7 风险登记

| 风险 | 影响 | 缓解 |
| --- | --- | --- |
| 前端 sections 兼容未修就迁移 | 新 UI 打不开旧模型，误操作丢分区 | Task 1.1 先行；fixture + digest 复算测试；迁移前禁止用新 UI 打开旧模型（readonly 兜底） |
| 版本口径分叉（旧镜像 numeric vs 用户版本） | 消费者读到错误版本；迁移误判 | §2.1/§2.3 规则 + dry-run `blocked-diverged` 中止；active 读取统一 |
| 内部变更通道与用户版本交错 | 版本/修订混乱、active 不可控 | D7 版本解析规则（active 基线 + auto-* 复用）+ digest 对账 + 报告显式列出 |
| 应用中心仍读 PG 冻结快照 | 应用提案/执行链断裂 | Task 1.6 先迁；Phase 3 验收包含发布新版本后 AppPage 读新 actions/flows |
| 旧页删除导致能力丢失（D6 收窄） | 本体中心无法维护规则/动作/语义，违反 ADR 0008/0014 | Phase 1 Task 1.3 全量编辑；未完成不得进入 Phase 3 |
| 迁移写坏数据/部分发布 | 权威数据分叉 | 默认 dry-run、状态机、operationId 幂等、失败中止、归档先行、用户批准 |
| 回滚不可用 | Phase 4 验收失败 | D8 `activateModel`；R1/R2/R3 演练 |
| 宿主白名单缺口/深链接死链 | AI 对话出现 404 | 盘点清单逐条补齐/重定向 + 测试 |
| 固定实例被误写 | 违反约束、污染基线 | 真库只用 scratch-db2 + 隔离 namespace；固定实例仅只读 dry-run；脚本默认拒绝非隔离目标 |

## 8 证据与验证矩阵

| Phase | 命令（示例） | 期望证据 |
| --- | --- | --- |
| Phase 1 | `node --test frontend/packages/workbench/tests/model-contract-sections.test.mjs ...`；`node .local/scratch-db2.mjs "cd backend && npx tsx --test tests/ontology-kernel-dual-write.test.ts"`；隔离 namespace 内核用例 | 测试输出、typecheck 0、命令回执/摘要、隔离环境走查截图 |
| Phase 2 | `node backend/scripts/migrate-ontology-legacy-to-kernel.ts --dry-run --report=...`（固定实例只读）；scratch-db2 + 隔离 namespace 端到端 | 报告 JSON/MD、`writesPerformed:0`、状态/计数/digest、复跑命令 |
| Phase 3 | 前端/宿主/后端测试 + CI platform 浏览器套件 | 深链接逐条回执、410 响应、截图、page error 断言 |
| Phase 4 | 归档导出/校验脚本、回滚演练脚本、全量门禁 | 导出清单 sha256、回滚回执/读回证据、验收清单逐项勾选、文档 diff |

## 9 执行交接

- 开工前：用户确认 §1.2 的 D6/D7/D8（以及 §1.1 四项答案）；确认后按 Task 1.1 → 1.8 顺序用 `superpowers:subagent-driven-development` 逐任务实施，每个任务两阶段评审（实现 + 测试/证据）。
- 分支建议：`feat/ontology-consolidation-p1`（Phase 1）、`feat/ontology-consolidation-p2`（Phase 2 骨架/后续 apply）、`feat/ontology-consolidation-p3`（Phase 3）、`feat/ontology-consolidation-p4`（Phase 4）；每分支独立门禁，不跨阶段混提交。
- 任何阶段发现与 Phase 0 盘点不一致的事实（表行数/深链接/消费者），先更新盘点报告与本文档，再改代码；不猜测、不跳过验证。
- Phase 4 结束使用 `superpowers:finishing-a-development-branch`；生产发布/迁移 apply 必须按 CLAUDE.md 走用户批准 + dry-run 报告 + 备份/回滚证据。

## 10 本轮（Phase 0）交付边界声明

- 已交付：决策建议 + 只读盘点（PG/内核/深链接/映射）+ 本实施计划 + dry-run 设计。
- **未做**：任何迁移写路径（`--apply` 不存在）、任何产品代码修改、任何固定实例/生产库写入、任何 `dev:restart`/migrate 执行。
- 证据均为 2026-11-05 本机只读实测；生产/CI 行为需在各 Phase 验收中复跑，不以本地等价验收冒充生产就绪。
