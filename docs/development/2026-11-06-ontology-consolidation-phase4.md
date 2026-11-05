# 本体中心收敛 Phase 4 开发记录（2026-11-06，进行中）

**分支：** `feat/ontology-consolidation-p1`
**依据：** [Phase 1–4 计划](../superpowers/plans/2026-11-05-ontology-consolidation-phase1-4.md) §6 · [Phase 1 记录](2026-11-05-ontology-consolidation-phase1.md) · [Phase 2 记录](2026-11-06-ontology-consolidation-phase2.md) · [Phase 3 记录](2026-11-06-ontology-consolidation-phase3.md)

本记录覆盖 Phase 4 的第一批可独立交付项：**旧数据只读归档导出/校验**（计划 §6.2 前两项）。退役开关、回滚演练 R1/R2/R3、文档/运维更新与最终验收清单仍未完成（见 §3）。

## 1 交付

| 文件 | 内容 |
| --- | --- |
| `backend/src/ontology-kernel/legacy-archive.ts`（新增） | 纯函数归档契约：`ARCHIVE_TABLES`（14 张 `metaontoos_ontology` 表）、JSON 归一 `jsonSafe`、表级内容 digest、对象存储引用（附件仅 sha256，不复制 `original` bytea）、源快照投影 digest、payload/manifest 构建、纯校验 `verifyArchive`（行数/digest/文件 sha256/对象引用/内核 active digest/跨工作区拒绝） |
| `backend/scripts/legacy-archive-read.ts`（新增） | 只读读取器：运行配置解析；PG `default_transaction_read_only` + workspace/operator GUC（RLS）；Neo4j active 指针 **只读事务并回滚**；不硬编码端口/密码 |
| `backend/scripts/export-legacy-ontology-archive.ts`（新增） | 默认 `--dry-run` 语义即只读导出：输出 `.local/archive/<workspace>/ontology-archive-<ts>.json.gz`（gzip level 9）+ `<ts>.manifest.json`（文件 sha256、表行数/内容 digest、对象引用 digest、源快照 digest、内核 active 校验）；默认不提交 |
| `backend/scripts/verify-legacy-ontology-archive.ts`（新增） | 只读校验：归档文件 sha256/大小、清单表/digest、重读 DB 行数与内容 digest、源快照投影 digest、内核 active digest；不一致 exit 2，读取失败 exit 3 |
| `backend/tests/legacy-archive.test.ts`（新增） | 5 个纯函数用例：表/行确定性 JSON、对象引用排序、payload/manifest、干净校验通过、篡改行/行数/digest/跨工作区/内核 active 漂移全部被检出、附件字节不导出 |
| `backend/package.json` | 增加 `archive:ontology:export` / `archive:ontology:verify` 脚本 |

## 1.1 退役默认：legacyModeling 缺省 retired（commit `8434bdff`）

- `backend/src/config.ts`：`legacyModelingMode` 缺省从 `writable` 翻转为 **`retired`**（注释更新）；三值严格校验、app/repository 的 410 gate 与内部 outbox 通道不变。显式 `{mode:'writable'}` 仍可用于回滚/隔离测试。
- **缺省配置行为**：旧建模用户写 API（PUT /model、/import、modeling/command、model/publish、drafts 写、识别写）返回 410 `LEGACY_MODELING_RETIRED`；旧读 API（GET /model、/mirror、objects/query、preview 等）与归档保留；识别采纳/data registration 等内部通道不受影响。
- 测试夹具：20 个执行旧写路径的 backend 测试显式设置 `legacyModeling:{mode:'writable'}`（仅测试；不放宽生产 gate）；`legacy-modeling-mode.test.ts` 缺省断言改 retired；`api.test.ts` 新增缺省 retired 410/读保留用例，并顺带把 bound-data 的图表实例测试夹具切到数据中心语义契约（legacy preview 调用数=0）。
- **真实门禁（Lead 复跑）**：backend `tsc --noEmit` 0；`legacy-modeling-mode.test.ts` 4/4；一次性库聚焦真库 **72/72 pass**（api、repository、modeling-repository、object-query、object-state、bound-data、application、application-merged-state，`--test-concurrency=1`）；全量 `npm test`：**489 tests / 471 pass / 17 fail / 1 skipped**，17 项与既有环境守卫基线完全一致（无新增失败，新增 8 项通过）；`npm run test:db` 其余文件仍未全量复跑（基线既有失败+环境挂起）。
- 注意：若私有生产配置显式写了 `legacyModeling:{mode:'writable'}`，新缺省不会覆盖；运维手册需在 Phase 4 发布时明确“默认 retired，回滚才显式 writable”。

## 1.2 回滚演练 R1/R2/R3（隔离证据，commit 待提交）

新增 `backend/tests/ontology-rollback-drill.test.ts`（opt-in：`METAONTOOS_NEO4J_ORIGIN/USER/PASSWORD/NAMESPACE` + `.local/scratch-db2.mjs` 一次性库；拒绝固定 namespace/workspace），把计划 §6.2 的三步回滚做成可复跑证据：

- **R1 只读/退役模式**：`legacyModelingMode({})==='retired'`；`{mode:'readonly'|'retired'}` 下归档读（`repo.load()`）仍返回内核 active 模型，旧用户写命令 410 `LEGACY_MODELING_RETIRED`。
- **R2 模型版本回退**：隔离 namespace 种 v22/v23 两个 published（v22 active）→ `activateModel` 前向切 v23（指针移动、不产生修订）→ `activateModel` 回 v22：active 回到 v22 且 digest 与种子一致、v23 修订号不变、幂等重放同 receipt；`PlatformKernelService.catalog` 断言 v22 active=true / v23 active=false（消费方读回旧版本）。
- **R3 PG 快照回滚**：PG 冻结在 revision 22 且快照是 stale model → `restoreSnapshotFromKernel()` 用内核 active 重建 PG snapshot 与 model_history，重复执行幂等；随后**无内核配置**的 `OntologyRepository.load()` 读回 revision 22 与内核模型（对象与内核一致）。
- **真实运行**：一次性库 + 隔离 namespace `p1-rollback-drill-verify2`，`npx tsx --test --test-concurrency=1 tests/ontology-rollback-drill.test.ts` → **5/5 pass**（seed + R1 + R2 + R3 + wrapper）；结束后一次性库 drop、namespace 清空、固定实例零写零重启。
- 边界：R2 的“影响分析 BREAKING 清单”仍待模型级影响契约（task-19）接入后补；R3 恢复的是当前 active 模型（历史 release 走只读归档），不重建已冻结的历史快照。

## 1.3 旧 preview/lineage 路由与旧前端页面清理（Phase 4 §6.1，commit `c3443dc2` + `657cc7c7`）

- **后端**：删除 `POST /api/ontology/modeling/preview` 与 `POST /api/ontology/lineage` HTTP 路由（证据：旧页已不挂载、图表抽屉/对象预览已切数据中心语义契约；内部 `repo.preview`/`repo.lineage` 保留给数据层测试但无 HTTP 入口）；保留 `GET /api/ontology/model`（只读归档用）与旧写路由 410 兼容。
- **宿主**：`ontology-api-host.mjs` 删除 `/lineage` 与 modeling preview 白名单/90s 慢预览特例；`personal-runtime-broker.mjs` 删除 runtimePreviewPath/validatePreviewBody 与全部 preview 分支；保留 objects/query 等契约。
- **前端**：按 import 图删除旧建模页 `OntologyPage.tsx` 及仅它使用的 18 个 src 文件（旧建模组件、旧识别 UI 6 件、`modeling-intents`、dead `browser-ontology-service` 等）与 9 个旧 UI 测试；保留新内核工作台共享组件、只读归档页、数据中心/应用中心调用。`http-ontology-service` 旧 methods 暂留（仍由 `integrations/client.tsx` 构造的 legacy service 类型/既有测试引用，建议与 client.tsx 同步清理）。
- **门禁**：backend typecheck 0；一次性库聚焦（api/modeling-repository/recognition-api）**12/12 pass**（含旧路由 404 断言）；host 全量 **549 pass / 1 skip / 0 fail** + typecheck 0；workbench **664/664 pass**（715 − 51 条随旧页删除）、typecheck 0、frontend build ✓。
- 未完成：`http-ontology-service` 旧 methods/`integrations/client.tsx` legacy service 构造清理、`personal-runtime-broker` 其余旧建模路径、浏览器走查（需 rebuild/restart）。

### 1.4 legacy 前端 ontology service 收缩（commit `ab66a6e1`）

- 以 grep 实际调用点为证据：保留 `OntologyService.load`（archive/DataCenter/AppPage）、`drafts.list`（archive）；删除 `modeling` 服务全部方法与 ontology `save/importPrototype/publishToKernel/mirrorStatus/lineage` 及 validator/helper。
- `http-ontology-service.ts` 重写为 `createHttpLegacyArchiveServices`（仅 `{ontology:{load},drafts:{list}}`）；`contracts/ontology.ts` 的 `OntologyService` 收缩为 `{load}`，删除 `KernelPublication`/`KernelMirrorStatus`；删除 dead `local-preview-pagination.ts`/`local-source-response.ts` 与 `modeling-http.test.mjs`；`client.tsx` 改为 `archive: createHttpLegacyArchiveServices(...)`，无 modeling 构造；host stub 同步。
- 门禁：workbench **648/648**（664 − 16 条 dead 用例）、host **549 pass / 1 skip / 0 fail**、host/workbench typecheck 0、frontend build ✓；证据 grep `createHttpOntologyServices`=0、产品调用 `.publishToKernel/.mirrorStatus/.importPrototype/.lineage(`=0。
- 剩余：后端 `/api/ontology/model/*` 旧读路由仍服务 archive/DataCenter（后续阶段关停）；`services/ontology-service.ts` 内存 fixture 因被测试/seed 复用暂留；`ObjectDraftService` 契约保留（新工作台使用）。

### 1.5 DataCenter/AppPage 模型读取迁内核 active（commit `455c7c42`）

- 新增 `services/ontology-kernel-active.ts`：`loadActiveKernelModel(kernel)` 读内核目录→active 条目→不可变当前 ModelRecord→`workbenchModelFromDefinition`，返回 `{modelId,version,revision,digest,model,snapshot}`；目录不可读/无 active/记录缺失/定义无法还原给明确中文错误，**无 legacy fallback 代码路径**。
- 迁移：AppPage `ontology`→`kernel` 读 active；DataAddWizard `ontology`→`kernel`（上传校验内核 active；注册 CAS 修订改用识别任务 `targetModelRevision`）；DataCenterPage 向导向传 kernel；client.tsx PlatformApplication 传 `currentServices.kernel`。
- 测试：workbench **656/656**（`ontology-kernel-active` 3/3、`data-add-wizard` 4/4，含“内核读取失败不得回退 legacy”）；host 549 pass/1 skip；typecheck/build 绿。
- **仍未迁移**：`DataRegistrationPanel` 4 处 `ontology.load`（注册 CAS 依赖 legacy PG workspace revision；登记后来源读回需要当前内部通道模型/draft，而 active published 模型在发布前不含新来源）→ 需后端登记读取契约（登记回执/来源摘要或 current-model-head 只读端点），列为后续决策项；archive 保留 legacy load 属设计允许。

## 1.6 Phase 3/4 最终隔离浏览器验收（task-29，commit `45493570`）

- HEAD `dfaf9d9a` 隔离 Playwright **8/8 PASS**：单入口/深链接/归档、识别采纳 create 全链路（内核 `auto-1` draft + outbox applied）、link-existing UI 计划控件、发布影响摘要真实渲染（scope 1 资产/1 映射运行、Breaking 0、消费者 1，非占位）、页面健康全空。
- 详细断言、截图与未验证边界见 [Phase 3 记录 §1.18](2026-11-06-ontology-consolidation-phase3.md) 与 [phase4-final-report.md](../verification/2026-11-06-ontology-consolidation-e2e/phase4-final-report.md)。

## 1.7 注册读取契约：最后一个非 archive legacy read 迁移（commit `fc54afeb`）

- 新增只读 `GET /api/ontology/modeling/registration-context`：`{revision,modelId,version,digest,source:'internal-draft'|'active-published',model,readAt}`；`revision` 与登记 CAS 的 PostgreSQL workspace revision 同源；`model` 为当前工作模型 head（内部 `auto-*` draft 优先，否则 active published，D7 顺序）；只读不写图，无 legacy snapshot fallback；内核未配置 `KERNEL_NOT_CONFIGURED`、无 head `MODEL_HEAD_UNAVAILABLE`。
- 后端 `OntologyRepository.registrationContext()` + app route（readonly 模式可读）+ 宿主固定 GET 白名单/测试；前端新契约/严格 service + `DataRegistrationPanel` 4 处 `ontology.load` 全删（CAS 用返回 revision），`DataPage`/`DataCenterPage`/client 接线。
- 证据：opt-in 真实库+隔离 namespace `registration-context.test.ts` **4/4 pass**（active head 只读前后 PG revision/内核节点数不变；内部写后 head→auto-1 draft revision/digest 一致；陈旧 revision 被同一 CAS 守卫拒绝；两条明确错误）；backend/workbench/host typecheck 0；workbench **658/658**、host **549 pass / 1 skip**、frontend build ✓。
- 剩余 legacy load 消费方：**仅 `LegacyArchivePage`**（只读归档，设计允许）；其余产品调用已清零。

## 1.8 旧接口处置矩阵（2026-11-06）

| 路径 | 当前消费方 | 处置 |
| --- | --- | --- |
| `GET /api/ontology/model` | 只读归档页 | 保留（计划 §6.1 允许极简只读归档）；长期可改导出静态读取 |
| `GET /api/ontology/mirror` | 无产品消费方 | **已删除**（commit `1f1be383`；内部 kernelMirrorStatus 保留） |
| `GET /api/ontology/modeling/local-sources` | 无产品消费方 | **已删除**（commit `1f1be383`；内部 localSources 保留） |
| `POST /api/ontology/objects/query` | AppPage、`metaontoos_object_query` 工具 | 保留（数据中心语义对象查询覆盖后再评估） |
| 旧写路由（model/import/modeling/drafts/publish/recognition write） | 无 UI；缺省 retired 返回 410 | 保留 410 一个发布周期；用户批准后删除路由/服务入口 |
| `POST /modeling/preview`、`POST /lineage` | 无 | 已删除（commit `c3443dc2`） |

## 1.9 全量单元门禁基线（2026-11-06）

- `npm test --prefix backend`：**495 tests / 475 pass / 18 fail / 2 skipped**。18 项失败均为既有环境守卫（AI/account UUID-scope DB opt-in、Dedicated acceptance database required、Disposable-workspace mutation opt-in required），非产品断言失败；与 main 已知基线同类（main 391/374/17）。
- 其中 `recognition-engine-database.test.ts` 原本调用已删除的 `POST /modeling/preview`（404），已改为内部 `OntologyRepository.preview`（数据层读取），该文件 **3/3 pass**；其余相关失败均为缺 DB/验收库环境。
- 结论：本地单元门禁无新增产品回归；完整真库门禁仍需一次性库环境（本轮已覆盖 api/modeling-repository/recognition-api/registration-context/model-impact/link-channel 等聚焦真库用例）。

## 1.10 删除 `/mirror` 与 `/modeling/local-sources` 旧读路由（commit `1f1be383`）

- 证据：`/mirror` 仅测试断言+宿主白名单；`/modeling/local-sources` 旧页删除、注册面板已迁 `registration-context`、archive service 只暴露 `/model`+`/drafts`；无产品消费方。
- 删除：backend `@Get('mirror')`、`@Get('modeling/local-sources')`、`@Get('modeling/local-sources/:id')` 及 guard 分类/无用 import；宿主对应白名单/`localSourceQuery`/8MB 预算；保留内部 `kernelMirrorStatus`（publish 流程）与 `localSources`（recognition/data 内部+测试语义），无 HTTP 路由。
- 测试迁移：api.test 两处 mirror 200→404；recognition-api 的 local-sources HTTP 读取改内部 `localSources(...)`（对象/修订/来源/存储/重启/冻结回执语义保留），仅路由的 401/403/query 分支改 404；宿主改为“removed routes 不代理”。期间修复移除 `queryParameters` 默认值导致嵌入 AI 宿主回归（恢复可选有界校验器）。
- 门禁：backend typecheck 0；一次性库 `api.test+recognition-api.test` **7/7 pass**；host 全量 **549 pass/1 skip**、typecheck 0。接口矩阵更新：`/mirror`、`/modeling/local-sources` 已删除，`GET /model` 仅 archive、`objects/query` 保留、旧写 410 待周期。

## 1.11 retired 网关边界修复：识别接入不被冻结（commit `88385f93`）

- 真实上传补证发现回归：`RecognitionController` 守卫 blanket `if(!read)assertLegacyWritable()` 在默认 retired 下把识别上传/创建/分析等全部 410；识别接入是数据中心能力，候选采纳已走内核命令，不应随旧建模冻结。
- 修复：仅 `RecognitionController.prototype.adopt`（仍写 PG 建模快照的 legacy 直写）保留 retired/readonly 410；其余识别任务写恢复，仍经 shared `ontology:write`/`data:read`/`data:write` 授权；仓库层 legacy guard 与 kernel 命令路径未动。
- 测试：api.test retired/readonly 上传 CSV → 200 parsed、legacy adopt → 410、draft/prepare/analyze/cancel/indexes/remove 均非 410、无模型写副作用；一次性库 **3/3 pass**（含清理 FK 顺序修复）；真实浏览器重跑上传链路 5/5 PASS（真 parser/数据集/面板；分析因未接 provider 网络记录 422，不 mock）。

## 2 真实只读证据（固定实例，未写入）

命令（运行配置自动读取固定实例私有配置，报告不打印凭据）：

```text
npx tsx backend/scripts/export-legacy-ontology-archive.ts --out=.local/archive
源 revision=22 snapshotDigest=d4c5652b82eb8286… snapshotBytes=167297
workspaces 1 / model_history 23 / drafts 13 / draft_history 56 / objects 33 / model_sync_intents 1
recognition_tasks 6 / attachments 6 / adoptions 4 / data_sets 103 / data_aliases 102
recognition_index_builds 0 / object_instances 0 / instance_links 0
对象存储引用：6 条（附件 original 字节不复制）
内核校验：pass / active 22
归档：.local/archive/local-ontology/ontology-archive-2026-11-05T18-18-33-026Z.json.gz（461,905 B）
清单：.local/archive/local-ontology/ontology-archive-2026-11-05T18-18-33-026Z.manifest.json
```

校验（只读重读 DB + 内核 active）：

```text
npx tsx backend/scripts/verify-legacy-ontology-archive.ts <manifest>
文件 sha256：eec5a91d3db7979c…（清单一致）
全部 14 张表：归档行数 = DB 行数，content digest 全部一致
源快照 digest=d4c5652b82eb8286… DB=d4c5652b82eb8286…
内核 active 校验：pass / 22@d4c5652b82eb8286…
校验通过：归档与只读数据库视图、清单 sha256、对象引用及内核 active digest 一致。
```

**只读证明：** PG 连接 `default_transaction_read_only=on` 且仅 SELECT/`set_config`；Neo4j 仅 MATCH/RETURN，事务结束时 `DELETE` 回滚且从未 commit；导出仅写本地 `.local`（gitignored），固定实例 3103/3104、固定 PG、`metaontoos_local`/`local-ontology` 未重启未写入。

## 3 未完成与边界

1. **退役开关**：缺省 `legacyModeling.mode='retired'` 已实现并测试（§1.1）；旧前端页面/dead code 已按 import 图删除（§1.3）；剩余 `http-ontology-service` 旧 methods / `integrations/client.tsx` legacy service 构造与其余旧宿主管道待清理。
2. **回滚演练 R1/R2/R3**：已实现可复跑隔离测试并 **5/5 pass**（§1.2）；R2 的模型级影响 BREAKING 清单待 task-19 契约接入后补；生产环境演练未执行（需备份窗口与用户批准）。
3. **旧读接口关停**：`GET /api/ontology/model`、`POST /modeling/preview`、`/objects/query`、`/lineage` 等仍在（Phase 3 消费方迁移与旧页退役后关闭）；本归档工具不依赖这些接口。
4. **归档完整性边界**：附件 `original` bytea（≤8MiB/文件）仅导出 object reference，不复制字节；`recognition_data_rows` 解析行不归档（元数据只读），恢复演练需另行确认原始对象存储/数据行可重建方式；归档未包含 `metaontoos_data`/storage 对象内容。
5. **生产操作**：本工具只在本机固定实例上只读运行过；生产导出/恢复未执行，需用户批准与备份窗口。
6. `--apply` 迁移写路径仍未实现（Phase 2 约束），本记录不涉及。

## 4 下一步

- 完成 Phase 3 识别面板/单一入口后，进入退役开关与旧代码清理；补 R1/R2/R3 隔离环境演练脚本与证据。
- 按计划 §6.3 更新运维 runbook/delivery status，并最终逐项勾选 §6.4 验收清单（CI 四门待账单恢复）。
- 归档导出/校验纳入 Phase 4 常规验收命令；生产执行前需用户批准。
