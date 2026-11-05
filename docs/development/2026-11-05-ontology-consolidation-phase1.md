# 本体中心收敛 Phase 1 开发记录（2026-11-05 起）

**分支：** `feat/ontology-consolidation-p1`（从 Phase 0 文档分支 `docs/ontology-consolidation-phase0` 起）
**上游：** [交接计划](../superpowers/plans/2026-11-05-ontology-center-consolidation.md) · [Phase 1–4 计划](../superpowers/plans/2026-11-05-ontology-consolidation-phase1-4.md) · [Phase 0 盘点](../verification/2026-11-05-ontology-consolidation-inventory.md)
**用户设计基线（2026-11-05 指示）：** “UI 按照之前的设计，底层按照架构底层来弄”。即单一入口沿用既有对象主线本体工作台设计（六业务导航页 + 九对象页签 + 四步创建/草稿箱等既有交互），底层以 Neo4j 语义内核整模型版本/命令/sections 为唯一模型权威；已记录在 Phase 1–4 计划 §1.2。

**本轮范围：** Phase 1 Task 1.1（前端内核契约兼容 `sections` 与命令上限）+ Task 1.2（工作模型 ↔ 内核定义投影单一实现）。未开始 Task 1.3（既有工作台 UI 移植）、1.4–1.8。

## 1 Task 1.1 前端内核契约兼容 `sections` 与命令上限

**问题（Phase 0 证据）：** 内核活动定义 `local-ontology@22` 携带 `sections`（185,203 字符 JSON，命令信封 234,984 B），但前端：
1. `model-contract-validation.ts` 的 `definition()` 用精确 `shape(['modelId','version','objectTypes','relationTypes'])`，5 键定义被判无效 → 内核工作区打不开镜像模型；
2. `prepareModelCommand()` 上限 64 KiB → 即使能打开也保存不了。

**改动：**
- `frontend/packages/workbench/src/services/model-contract-validation.ts`：`definition()` 允许可选 `sections`（仅校验为普通对象，深度校验由内核 `validateSections` 负责）；`prepareModelCommand()` 上限 64 KiB → 256 KiB，与后端内核路由 bodyLimit 对齐（`backend/src/app.ts:292`）。
- `frontend/packages/workbench/tests/fixtures/legacy-mirror-model.json`（新增）：合成投影形状 fixture，含 objects/relations/actions/flows/bindings/rules/identityRules/valueRules/semantics/releases/sources/扩展键，不含真实业务数据。
- `frontend/packages/workbench/tests/model-contract-sections.test.mjs`（新增）：sections 接受/拒绝、~150 KB 通过/超 256 KiB 拒绝、digest 覆盖 sections 篡改检测。
- 更新 `model-workspace-state.test.mjs` 与 `ontology-kernel-http.test.mjs` 的旧 64 KiB 断言（现 256 KiB；并新增 ~130 KB 命令可进入传输的断言）。
- `backend/tests/ontology-kernel-sections.test.ts`：新增“前端 fixture 是合法内核定义且两套 canonicalDigest 一致”用例（后端 tsx 环境可跨包导入前端纯函数）。

**真实证据（只读，无 DB 写入）：**
```text
node .local/phase0/real-definition-preflight.mjs
top keys: modelId,objectTypes,relationTypes,sections,version
definition() accepts real active definition: true
prepareModelCommand: PASS; envelope bytes = 234984
digest: d4c5652b82eb8286
```
即：Phase 0 从内核只读导出的真实活动定义（33 对象/38 关系/211 属性 + sections）现在能通过前端契约与命令预检，且 digest 与内核存储值 `d4c5652b82eb…` 一致。

**测试：**
- `node --test frontend/packages/workbench/tests/model-contract-sections.test.mjs`：5/5
- `node --test frontend/packages/workbench/tests/model-workspace-state.test.mjs`：16/16
- `npx tsx --test backend/tests/ontology-kernel-sections.test.ts`：7/7
- 前端 workbench 全量：659/659（本任务提交时）
- `tsc --noEmit`（workbench / backend）：0 error

**提交：** `af055124 fix(ontology): accept sections in model workspace contract envelope`

## 2 Task 1.2 工作模型 ↔ 内核定义投影单一实现

**改动：**
- 新增 `frontend/packages/workbench/src/services/ontology-workbench-projection.ts`：`projectWorkbenchModel`（旧工作模型 → typed core + `sections.source` 无损）、`restoreWorkbenchModel`（严格逆投影，缺 sections 抛 `SECTIONS_MISSING`）、`workbenchModelFromDefinition`（UI 打开模型：优先 sections，内核原生无 sections 模型按 typed core 合成）、`synthesizeWorkbenchModel`、`ProjectionError`（错误码与内核契约一致）。
- `backend/src/ontology-kernel/model-projection.ts` 改为薄适配层：调用共享实现并把 `ProjectionError.code` 翻译为 `KernelError`，保持后端原有错误码与测试契约不变。
- `frontend/packages/workbench/tests/ontology-workbench-projection.test.mjs`（新增，6 项）：往返无损、typed core 派生规则、未知属性类型/基数/关系拒绝、严格 restore 拒绝无 sections、无 sections 内核模型可合成打开、sections 保真字段（action/identityRules/semantics/releases/identifier）。

**真实证据（只读）：**
```text
node .local/phase0/real-definition-roundtrip.mjs
restored: { objects: 33, relations: 38, actions: 1, semantics: 10, releases: 3 }
sections.snapshot: {"revision":22,"updatedAt":"2026-10-26T02:39:14.803Z"}
digest equality (definition vs reprojected): true d4c5652b82eb8286
```
即：真实内核活动定义经共享投影 restore 后再 project，canonicalDigest 与内核存储 digest 完全一致 —— 迁移/UI 往返不会丢分区、不会变摘要。

**测试：**
- `node --test frontend/packages/workbench/tests/ontology-workbench-projection.test.mjs`：6/6
- `npx tsx --test backend/tests/ontology-kernel-projection.test.ts tests/ontology-kernel-sections.test.ts`：16/16
- 前端 workbench 全量：665/665
- `tsc --noEmit`（workbench / backend）：0 error

**提交：** `fd33e6f7 refactor(ontology): share workbench projection between kernel and browser`

## 3 Task 1.5 模型回退命令 `activateModel`（Lead 实施）

**问题：** Phase 4 验收要求“可按版本回退”，但内核只有 `publishModel` 会设置 active；已发布版本再发布会 `MODEL_IMMUTABLE`，没有把 active 指针切回旧已发布版本的能力。

**实现：**
- `backend/src/ontology-kernel/contracts.ts`：`Command` 增加 `{kind:'activateModel';payload:ModelKey}`。
- `backend/src/ontology-kernel/service.ts`：新分支在事务内校验目标 `published`、读取当前 active 记录并用 `expectedRevision` 做并发钉住（不匹配 `REVISION_CONFLICT` + `actualRevision`），随后只 `setActiveModel` 到目标 digest；不新增修订、不改历史定义；`operationId` 幂等（重放返回同一 committed 结果，无第二个 operation 写入）；权限 `model:publish`。
- `backend/src/ontology-kernel/platform-service.ts`：命令动作映射 `activateModel → model:publish`。
- `backend/src/ontology-kernel/controller.ts`：公共命令信封允许 `activateModel` 并严格校验 payload 仅 `{modelId,version}`。
- 前端 `contracts/ontology-kernel.ts` + `services/model-contract-validation.ts`：命令/回执类型与预检支持 `activateModel`；回执 `revision` 是**目标版本修订号**，不再强制 `expectedRevision+1`（其他命令保持原规则）。
- 宿主 `integrations/dsh-workbench/src/semantic-api-host.mjs`：命令白名单与回执校验支持 `activateModel`（指针移动语义），其余命令仍要求 `revision===expectedRevision+1`。
- 外部契约 `docs/api/2026-10-30-semantic-service-contract.md`：新增“模型回退（2026-11-05）”一节，列 payload、`expectedRevision` 语义、receipt revision 规则、拒绝码（`MODEL_NOT_FOUND`/`MODEL_NOT_PUBLISHED`/`MODEL_NOT_ACTIVE`/`FORBIDDEN`）与幂等/审计要求。

**测试（真实输出摘要）：**
- `cd backend && npx tsx --test tests/ontology-kernel-service.test.ts tests/ontology-kernel-platform-http.test.ts tests/ontology-kernel-platform-service.test.ts` → 23/23 pass；新增用例覆盖：两版发布后激活旧版、active digest 切换、未发布目标 `MODEL_NOT_PUBLISHED`、不存在 `MODEL_NOT_FOUND`、陈旧 `expectedRevision` → `conflict/REVISION_CONFLICT(actualRevision=2)`、同 operationId 幂等且保留 operation 标记、再次向前激活、缺 `model:publish` 拒绝且不写 active/标记。
- `cd frontend && npm run typecheck --workspace @metaontoos/workbench` → 0 error；`node --test tests/ontology-kernel-http.test.mjs tests/model-workspace-state.test.mjs` → 27/27 pass（含新 activateModel 预检/回执/unknown 用例）。
- `cd integrations/dsh-workbench && node --test test/semantic-api-host.test.mjs` → 15/15 pass（含 activateModel 指针回执、零修订/错 entity 归 unknown）。
- backend typecheck 0 error。

**提交：** `d38fa541 feat(ontology-kernel): add activateModel rollback command`

**边界：** 本轮只加命令与契约/校验，不接 UI 回退按钮（Phase 4 回滚演练前接入）；未对固定实例改写 active（单测用内存 store，未触碰真实内核）。

## 4 边界与未做事项（任务 1.1/1.2）

- 未写任何数据库/内核：真实证据均来自 Phase 0 只读导出的 `.local/phase0/kernel/active-definition.json`；固定实例未写入、未 `dev:restart`、未跑迁移。
- Task 1.3 起的工作（既有工作台 UI 移植、单写通道统一、消费方读源迁移、只读归档开关）在并行任务中进行；activateModel 已由本记录 §3 完成。
- Phase 1 门禁中的真库用例（`.local/scratch-db2.mjs`）与隔离内核 namespace 用例尚未涉及，因本轮改动只在前端契约/纯投影层与内核单测层。
- 工作树非本任务产出的未跟踪文件 `backend/scripts/rehearse-g5-models.ts` 保持未触碰。

## 5 门禁结果（2026-11-05，任务 1.1/1.2/1.5 实施后）

| 门禁 | 结果 |
| --- | --- |
| `npm run typecheck --prefix backend` | 0 error |
| `npm run typecheck --workspace @metaontoos/workbench`（在 frontend 下） | 0 error |
| `node --test frontend/packages/workbench/tests/*.test.mjs` | 665/665 pass（Task 1.2 后）；Task 1.5 聚焦 27/27 |
| `npx tsx --test backend/tests/ontology-kernel-projection.test.ts tests/ontology-kernel-sections.test.ts` | 16/16 pass |
| `npx tsx --test backend/tests/ontology-kernel-service.test.ts tests/ontology-kernel-platform-http.test.ts tests/ontology-kernel-platform-service.test.ts` | 23/23 pass（Task 1.5） |
| `node --test integrations/dsh-workbench/test/semantic-api-host.test.mjs` | 15/15 pass（Task 1.5） |
| `npm test --prefix backend` | 475 tests / 458 pass / **17 fail**；17 项均为既有环境守卫（专用验收库 / `METAONTOOS_ACCEPTANCE_MUTATIONS` / AI fixture），与 [2026-11-04 记录](2026-11-04-walkthrough-gap-5-11-2.md) 同类且数量一致（该记录基线同为 17 项），本次未扩修。完整日志：`.local/phase0/backend-test-after-task1.2.log` |
| `npm run test:db --prefix backend` | 未运行（本轮无真库改动；按计划在 Task 1.4 真库联调时用 `.local/scratch-db2.mjs` 跑） |
| 宿主/前端构建 | 未运行（本轮无宿主结构改动；`npm run build --prefix frontend` 留到 Phase 1 阶段门禁） |


## 6 Task 1.3 唯一本体工作台 UI（workbench-ui，压缩后的 2026-11-06 记录）

**目标：** 把既有对象主线本体工作台从旧 PG 建模服务迁到内核数据层，作为本体中心唯一入口。

**改动（commit `11aa84f6`）：**
- `features/ontology/kernel/workspace-state.ts`：会话状态改为 `{model:OntologyModel,key,saved,historical,definition}`；`definition` 由共享投影现算；保存/校验/发布仍只经内核 `saveModel/checkModel/publishModel`；revision 冲突、unknown 回执核对、读回校验、历史只读、copyVersion 全分区复制保留。
- `features/ontology/kernel/OntologyModelWorkspace.tsx`：无打开版本时显示内核版本目录，打开后渲染单一工作台。
- 新增 `features/ontology/kernel/workbench/`：`OntologyWorkbenchEditor.tsx`（六业务导航页 + 九对象页签 + 顶栏保存/校验/发布/新建 + 发布核对 + 导航守卫 + 输入恢复）、`ObjectDirectoryPage.tsx`（对象树/搜索/概览/属性/关系/动作编排/数据源绑定/规则/数据预览只读占位/对象级 release 只读归档）、`sections/{DefinitionsPage,SemanticsPage,ActionsFlowsPage,BindingsPage,ReleasesPage}.tsx`、`workbench-dialogs.tsx`、`record-templates.ts`、`model-draft-store.ts`（会话内四步创建/草稿箱，不新增 PG 草稿表）。
- 复用既有受控组件（ObjectEditor/PropertyEditor/StructuredModelingForm/ObjectTree/ObjectCreation/ObjectDraftInbox/EditRecoveryDialog/ModelVersionDirectory）不重复造 UI；`model-messages.ts` 补投影错误码中文文案。

**测试：** `node --test tests/model-workspace-{state,components,editor}.test.mjs` → 43/43 pass；相邻回归 8 文件 → 59/59；workbench `tsc --noEmit` 0 error。

**已知边界：** 内核原生（无 sections）模型的多角色/`maxRelationsPerObject` 在编辑态按 from/to+cardinality 归一（真实迁移模型 38 条关系均为 2 角色，无损失）；全保真多角色编辑列入 Phase 3 候选；数据预览/影响摘要/识别入口为注入点，未接真实数据中心接口前明确显示“未接入”，不伪造数字。

## 7 Task 1.4 + 1.7 内部模型变更通道与旧建模只读开关（writer-channel）

**改动（commit `ef26c9ac`）：**
- 新增 `backend/src/ontology/write-model-channel.ts`：`auto-` 保留版本前缀、目录扫描上限、确定性 draft 选择、重定向后 digest 重算规则。
- `backend/src/ontology/repository.ts`：kernel 写路径基线改为“当前内部 draft → active 已发布模型 → 旧 String(revision) 回退”；flush 将全部 PG 修订追加到同一个 `auto-<PG revision>` draft（存在复用，发布后新 auto 版本从新 active 派生），按 workspace 串行化；intent 记录最终 digest；`reconcileModelSync`/`kernelMirrorStatus` 用 draft→active→legacy 摘要对账；`GET /model`、`/mirror` 跟随 active/内部版本。
- `backend/src/config.ts`：`legacyModeling?:{mode:'writable'|'readonly'|'retired'}` 严格校验，默认 writable；`legacyModelingMode()` + 共享 410 文案。
- `backend/src/app.ts` + 服务层：readonly/retired 下旧建模/识别全部**用户写路由**返回 `410 LEGACY_MODELING_RETIRED`，读路由保留（`/mirror` 归读）；内部通道不受影响。
- 新增 `features/ontology/archive/{LegacyArchivePage,archive-link}.tsx/.ts`：只读归档摘要（对象/属性/关系/动作/编排/绑定/规则/语义/release/草稿/识别任务 + 导出说明），无任何写控件；`#ontology-archive` 显式入口。

**证据：**
- scratch-db2：`tests/api.test.ts` 2/2（含 410/读保留），`tests/repository.test.ts` 9/9。
- 一次性库 + 隔离 Neo4j namespace `p1-internal-channel`：6/6，实测 `active v22 → auto-1@1 → auto-1@2 → 发布 → auto-3@3`，digest 全部 inSync，PG snapshot 保持冻结 rev0。
- `dual-write` + `mirror-read`：6/6（200 连存 57.7s，断言只有 1 个 `auto-*` 版本）；单测 19/19；backend/workbench typecheck 0；归档页测试 5/5。
- 固定实例**只读**探测：revision 22 / digest `d4c5652b82eb…` / inSync=true / hasRevision=true。

**语义变更（需在 Phase 3/4 评审）：** kernel 模式下 `POST /api/ontology/model/publish` 改为发布解析后的 `auto-*` 内部版本（旧 String(revision) 仅回退），不再新增用户可见版本；旧页退役后该路由本来就属待关闭入口。

**环境事故与恢复：** 并行 scratch-db2 运行曾抢占 `backend/.local` 配置并挂起；已从 `.local/config-backup` 恢复 pristine（postgres:3106），删除本次产生的残留一次性库，并记录并发运行 scratch harness 会互相污染配置（Phase 2 起改为串行/独立目录）。

## 8 Task 1.6 消费方读源迁移（consumer-migration）

**改动（commit `d04b08cc`）：**
- 新增 `backend/src/ontology-kernel/model-reader.ts`：读 active published 定义 → `workbenchModelFromDefinition`，权限 `model:read`，错误码 `MODEL_NOT_ACTIVE`/`MODEL_NOT_PUBLISHED`/`MODEL_ACTIVE_MISMATCH`/`SEMANTIC_UNCONFIGURED`，**无 PG 冻结快照回退**。
- `backend/src/application/{repository,provider}.ts`：应用中心事务读源从 PG `workspaces.snapshot` 改为内核 active 模型；actions/flows/identityRules/来源改读 active 模型 `working`，对象级 release 只作归档版本校验；`app.ts` 增加 `applicationModelReader` 测试注入点（生产默认懒建 reader）。
- 宿主：`ontology-api-host.mjs` 内部 config 增加 workspaceId（不下发浏览器）；`semantic-api-host.mjs` 新增只读 `GET /metaontoos-platform/ontology-kernel-api/models/active`（组合既有 `/models` + `/models/:id/versions/:v`，无新后端路由、拒绝 query/身份头、同源+会话+宿主令牌、10 页/2MiB 有界、no-store）；`metaontoos-chart-host.mjs` 图表/路径/实例定义改读内核 active；`client.tsx` 图表抽屉/首页星图改内核 active 快照；`metaontoos-charts.tsx` 标注“内核已发布模型 / 数据由数据中心提供”。
- 数据中心 `SemanticDataExplorer.tsx`：血缘改由内核已发布模型本地推导（只读 + model:read），移除旧 `/lineage` 调用。

**证据：** backend typecheck 0；`ontology-kernel-model-reader` + `application-domain` 10/10；宿主 typecheck 0 + 宿主全量 585（584 pass/1 skip/0 fail）；frontend typecheck 全 workspace 0 + workbench 686/686。

**剩余旧读接口（Phase 4 关停清单）：** `GET /api/ontology/model`（旧页/归档、AppPage/DataPage/DataAddWizard 仍用）、`POST /modeling/preview`（图表实例与 `metaontoos_object_instances` 仍用，已标注数据中心提供）、`POST /objects/query`（AppPage 发布查询与 `metaontoos_object_query`）、`POST /lineage`（迁移后无产品消费方，可先关）、`local-sources`/`mirror`/`recognition/*`（旧页归档/数据接入保留）、`ontology/repository.ts` 的旧读路径（随旧页退役处理）。

## 9 Phase 1 收口：集成与门禁（2026-11-06，Lead）

**集成改动：**
- `OntologyCenterPage.tsx` 增加可选 `archive` 入口：仅 `#ontology-archive` 显式哈希挂载只读归档（无 archive 时不会出现空白中心）；`client.tsx` 注入 `LegacyArchivePage`（commit `00dda289`）。
- 组件测试新增归档哈希/无归档元素回退用例：`model-workspace-components.test.mjs` 17/17 pass。

**门禁（安静工作树，2026-11-06）：**

| 门禁 | 结果 |
| --- | --- |
| backend / frontend(all workspaces) / host `tsc --noEmit` | 均 0 error |
| `node --test frontend/packages/workbench/tests/*.test.mjs` | **686/686 pass** |
| `node --test integrations/dsh-workbench/test/*.test.mjs` | **584 pass / 1 skip / 0 fail**（585） |
| backend 聚焦集成测试（model-reader/application-domain/legacy-mode/config/kernel/controller） | 34/34 pass |
| scratch-db2 串行（api + repository + application + application-merged-state） | **26/26 pass**（`--test-concurrency=1`） |
| scratch-db2 单独 `npm run test:application-browser` | 1/1 pass（Playwright/Chromium 真实浏览器） |
| backend `npm test`（单元） | 481 tests / 464 pass / **17 fail**（全部为既有环境守卫：专用验收库/`METAONTOOS_ACCEPTANCE_MUTATIONS`/AI fixture；数量与既有基线一致） |
| `npm run dev:test` | 35/35 pass |
| `npm run build --prefix frontend` | 通过 |

> 注意：同一 scratch 数据库上把 browser 测试与其余 DB 测试混在一条命令里跑会因 Chromium/资源竞争超时（本次实测一次 60s 超时）；CI 的 `test:db` 与 `test:application-browser` 本就是分开的脚本，Phase 1 收口按分开方式验收。并发运行多个 scratch-db2 还会互相覆盖 `backend/.local` 配置，后续统一串行。

**Phase 1 退出条件差异：**
- 已满足：唯一工作台能在内核数据层编辑/校验/发布含 sections 模型；activateModel 回退；消费方读源；只读开关与归档骨架；代码/单元/宿主/真库聚焦门禁。
- 未完成：**隔离环境的浏览器端到端走查**（既有工作台 UI + 内核写 + 发布 + 消费方读回 + 回退）；完整 `npm run test:db`（36 文件）与 CI 四门；这两项需要构建并启动隔离预览/实例，不能在没有确认的情况下重启固定实例，留到下一轮按计划执行。
- 固定实例未重启、未重建：运行版本仍为 `4189d2b8`，新 UI 尚未在固定实例生效（避免未经确认的 `dev:restart`）。

## 10 当前遗留清单（Phase 1 收口后）

1. 浏览器端到端走查（隔离环境，需构建 dsh 工作台与 backend 或使用现有预览链；不重启固定实例除非用户确认）。
2. 完整 `npm run test:db` 与 CI 四门（账单恢复后）复跑。
3. 图表面板入参仍为旧 `OntologySnapshot` 形状（非计划的 `{model,modelRef,revision,readAt}`），modelRef/digest 未展示 → Phase 3 深链接一并处理。
4. 图表“数据实例”仍可能来自旧 PG 预览（过渡态，已标注“数据由数据中心提供”）；Phase 3 数据中心对象数据契约落地后切换。
5. ApplicationRepository 懒建独立 `PlatformAuthority`；后续抽公共 reader 以复用租约与关闭。
6. 内核原生模型的多角色/`maxRelationsPerObject` 编辑归一问题 → Phase 3 高级关系角色子编辑。
7. 旧读接口（§8 清单）按 Phase 4 顺序关停；`/lineage` 迁移后无产品消费方，可优先关。
8. 环境：4 个更早会话遗留的 `metaontoos_personal_ai_*` scratch 数据库仍在（非本次产生，未删除）；scratch harness 必须串行运行。

## 11 完整 test:db 与基线对照（2026-11-06）

**执行：** `node .local/scratch-db2.mjs "cd backend && npm run test:db"`（一次性库；串行；耗时约 30 分钟）。结果：**227 tests / 204 pass / 21 fail / 2 skipped**。

**分类（真实对照，不是猜测）：**

1. **本分支引入的回归（已修复）**：`backend/tests/bound-data.test.ts` 2 项失败，原因是图表工具迁移为读内核 active 模型后，该测试的伪内核服务仍返回旧 `/api/ontology/model` 形状；已在 commit `90b51767` 更新测试夹具（伪服务返回真实内核目录+版本记录，`sections.source` 携带工作模型），单独复跑 **13/13 pass**。
2. **基线已存在（非本分支引入）**：把工作树切到分支基线 `main@e73603e7` 后，单独运行 `tests/data-integration-contract.test.ts` 仍为 **10/14 pass / 4 fail**，失败用例与分支上完全一致（contract 初始版本/结构漂移/显式确认链路）。→ 该文件失败是既有环境/基线问题，与本体中心收敛无关。
3. **待 CI 复核的环境/顺序敏感项**：其余失败集中在 data-integration-repository / data-integration / data-layer/object-state 类（如 checkpoint 恢复、deadline、credential revocation、favorites catalog）以及 business-api 等；这些文件不在本分支改动面内，本机一次性库与 CI 专用验收库/外部依赖存在差异。已记录为“待 CI 账单恢复后按仓库门禁复跑”，不能据本机结果宣称 Phase 1 全绿。

**结论：** 本分支没有已知未修复的 Phase 1 回归（bound-data 回归已修复）；完整 test:db 仍红的部分为基线既有/本地环境差异，需要 CI 作为最终判定；Phase 1 退出条件中的“完整 test:db 全绿”尚未达成。

## 12 Phase 1 退出浏览器走查（2026-11-06，browser-e2e 并行完成）

**结论：** Phase 1 退出条件“打开含 sections 模型 → 编辑对象/属性 → 校验 → 发布新版本 → 消费者读到新版本 → activateModel 回退”已用**真实 Playwright 浏览器**在隔离环境达成（9/9 checks），另有服务层链路交叉证据。详见 [Phase 1 端到端验证报告](../verification/2026-11-06-ontology-consolidation-e2e/report.md)。

**隔离环境（固定实例零写/零重启）：** 一次性 PG（45 迁移）+ 隔离 Neo4j namespace `p1-e2e-<hex>` + 后端 3567 + 官方 dsh 平台 3568 + 一次性库内 loopback GoTrue 协议 fixture 3569；结束后库/namespace/进程全部清理，`fixedInstanceTouched:false`。

**浏览器主链路证据：**

1. 唯一本体工作台目录：v22 已发布 active、v23 草稿；打开 v22 显示六业务页/对象九页签，sections `[source,snapshot]`、33 对象/38 关系/211 属性。
2. 编辑属性经 UI `saveModel`：命令体 **235,418 B → HTTP 200**；v23 revision 1→2，sections 与 typed core 均 212 属性（digest `a3e09e0b…9677`）。
3. `checkModel` 通过 → 发布 v23：active 切 v23（rev3，sections 保留）→ 星图消费方读 v23（#stat-objects=33、#stat-properties=212）。
4. `activateModel` 回退 v22：200 committed，active digest `1d08fce5…994c` 与种子一致、无新修订；重新加载首页消费方读回 v22（211 属性）。
5. `failedResponses`/`pageErrors`/`consoleErrors` 全空；save/publish/activate 三条命令均 200。

**期间发现并修复的产品缺陷（Lead 修复，commit `dcb2be41`）：** 前端（64→256 KiB，Task 1.1）与后端（256 KiB）已支持含 sections 的大模型命令，但宿主代理 `integrations/dsh-workbench/src/semantic-api-host.mjs` 仍按 **64 KiB** 拦截命令体，导致真实模型 235 KB 保存被 413 挡在后端之前。已统一为 256 KiB 并补宿主测试（200 KiB 信封转发成功、>256 KiB 才 413），浏览器复验保存 200。

**未验证边界（如实标注）：** 认证为 loopback GoTrue 协议 fixture（本机等价，不代表企业 SSO/生产）；数据中心消费者影响摘要接口 Phase 1 未接入（发布核对显示明确未接入）；`#ontology-object=` 自动打开对象版本等深链接浏览器行为属 Phase 3；星图 live snapshot 无 active 回退 push 失效、需重新加载首页（已知行为）。固定实例仍运行 `4189d2b8`，未重启/未重建。

**Phase 1 退出状态更新：** 浏览器隔离走查已完成；完整 `npm run test:db` 仍受基线既有/本地环境差异影响（§11），CI 四门待账单恢复后作为最终判定。因此 Phase 1 可视为“代码与浏览器验收完成、CI 门禁待复核”，不在本机宣称全绿。

