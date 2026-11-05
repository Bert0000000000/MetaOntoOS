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

