# Phase 4 本地最终门禁与证据汇总（2026-11-06）

状态：Phase 1–4 本地实现与本地验收完成；生产发布/CI 四门/`--apply` 仍需外部批准。固定实例（`4189d2b8`）未重启、固定库/内核零写入。

## 1 本地门禁（本分支 HEAD，2026-11-06）

| 门禁 | 命令 | 结果 |
| --- | --- | --- |
| backend typecheck | `npx tsc --noEmit` | 0 error |
| backend 单元全量 | `npm test` | **500 tests / 479 pass / 18 fail / 3 skip**（合并 main 后）；18 项全部为既有环境守卫（AI/account DB opt-in、Dedicated acceptance database、Disposable-workspace opt-in），无产品断言失败 |
| 前端全量 | `node --test frontend/packages/workbench/tests/*.test.mjs` | **679/679 pass** |
| 前端 typecheck/build | `npm run typecheck --workspace @metaontoos/workbench` + `npm run build --prefix frontend` | 0 error / build ✓ |
| 宿主全量 | `node --test integrations/dsh-workbench/test/*.test.mjs` | **552 tests / 551 pass / 1 skip / 0 fail** |
| 宿主 typecheck | `npm run typecheck` | 0 error |

## 2 一次性库 + 隔离 namespace 证据（串行，全部 exit 0）

| 证据 | 测试 | 结果 |
| --- | --- | --- |
| R1/R2/R3 回滚演练 | `tests/ontology-rollback-drill.test.ts` | 5/5 pass |
| 采纳 create + outbox→draft | `tests/recognition-kernel-adoption-channel.test.ts` | 5/5 pass |
| link-existing 成功路径 | `tests/recognition-kernel-adoption-link-channel.test.ts` | 4/4 pass |
| relation/semantic 采纳 | `tests/recognition-kernel-adoption-relation-semantic.test.ts` | 7/7 pass |
| 模型影响摘要真实 DB | `tests/model-impact-http.test.ts` | 4/4 pass |
| 注册读取契约 | `tests/registration-context.test.ts` | 4/4 pass |
| api/modeling-repository/recognition-api | `tests/api.test.ts` + `tests/modeling-repository.test.ts` + `tests/recognition-api.test.ts` | 12/12 pass |

合计 **41/41 pass**；每次运行后库/namespace 清理，`backend/.local` 配置恢复 pristine（`/postgres:3106`），固定实例零写入。

> 2026-11-06 复跑：在识别接入网关修复（`88385f93`）与 UI 上传入口/文档证据更新后，上述 7 组真库证据再次串行运行，结果仍为 **41/41 pass（exit 0）**；环境清理与固定实例零写入不变。

## 3 隔离浏览器验收（真实 Playwright，一次性库+隔离 namespace+fixture 登录）

| 验收 | 结果 | 证据 |
| --- | --- | --- |
| Phase 1 内核工作台（编辑/保存/发布/消费方读新版本/activateModel 回退） | 9/9 PASS | `phase1-*.png` / `report.md` |
| Phase 3 单一入口/深链接/归档 | 7/7 PASS | `phase3-single-entry-report.md` |
| 识别审核+采纳 create | UI 4/4 + 内核 PASS | `phase3-adoption-report.md` |
| Phase 3/4 最终验收（单入口/深链接/归档/create/影响摘要） | 8/8 PASS | `phase4-final-report.md` |
| link-existing 单来源提交 | 3/3 + 内核 PASS | `phase4-final-link-submit-kernel.json` |
| link-existing 双来源提交 | 3/3 + 内核 PASS | `phase4-link-multi-source-kernel.json` |
| link-existing 多候选同时关联 | 3/3 + 内核 PASS | `phase4-link-multi-candidate-kernel.json` |
| link-existing 失败分支（LINK_IDENTITY_INVALID） | 5/5 PASS | `phase4-link-failure-report.md` |
| 影响摘要 Breaking>0 + 多 mapping_run | 4/4 PASS | `phase4-impact-breaking-report.md` |
| 真实上传→解析→持久化（host 契约） | 5/5 PASS | `phase4-real-upload-report.md` |
| 真实 UI 文件选择器上传（setInputFiles） | 6/6 PASS | `phase4-ui-upload-report.md` |
| 真实 UI 多格式上传（xlsx/docx/pdf） | 3/3 PASS | `phase4-ui-upload-types-report.md` |
| 真实 UI 上传边界/上传中状态 | 5/5 PASS | `phase4-ui-upload-boundary-report.md` |
| link-existing 3 候选同时关联 | 3/3 + 内核 PASS | `phase4-link-triple-candidate-kernel.json` |
| link-existing 绑定冲突失败分支 | 5/5 PASS | `phase4-link-binding-conflict-report.md` |
| link-existing 冲突修正后重试成功 | 5/5 PASS | `phase4-link-conflict-retry-report.md` |

所有浏览器运行 `fixedInstanceTouched:false`、进程/库/namespace 清理完毕，证据无 secret。

> 最终复跑（HEAD `d9446e21` 后、合并 main + CI 用户跳过）：重建私有 seed 后再次执行 `phase4-final-browser.mjs` → **8/8 PASS** + adoption 内核校验 PASS（intent applied、唯一 auto-1 draft rev1、candidateInTypedCore/Sections=true、重放幂等、publish rev2）；证据文件已刷新提交，`fixedInstanceTouched:false`。

## 3.1 2026-11-06 本地重跑（分支 `feat/ontology-consolidation-p1` @ `462441cd`）

按用户要求“先本地跑”，在当前分支重新执行真实本地链路：

| 项目 | 结果 |
| --- | --- |
| 隔离官方 dsh + Playwright（一次性库/隔离 namespace，本地随机端口） | **8/8 PASS** + 采纳内核校验 PASS（outbox applied、唯一 `auto-1` draft rev1、34 objectTypes、sections 保留、显式 publish 后 active=auto-1）；`fixedInstanceTouched:false`，库/namespace/进程清理 |
| backend typecheck | 0 error |
| backend 全量单测（`npm test`，前序记录） | 495 / 475 pass / 18 fail / 2 skip；18 项均为既有环境守卫 |
| 完整本地真库 `test:db`（`.local/scratch-db2.mjs` 一次性库） | **227 tests / 205 pass / 20 fail / 2 skip**；20 项集中在 Phase 1 §11 已记录的基线/环境失败族（data-integration-contract/repository、data-layer/object-state、business-api/favorites 等），**未出现在本次改动面**；相对 Phase 1 基线（204/21）少 1 项失败，无新增失败证据 |
| 前端全量 / typecheck / build | **668/668 pass** / 0 error / build ✓ |
| 宿主全量 / typecheck | **549 pass / 1 skip** / 0 error |
| `npm run dev:test` | 35/35 pass |

说明：本地固定实例当前由其他工作运行在 `main@7b920100`，**未切换/未重启/未写入**；本节点验收均使用一次性库与隔离 namespace 的本地等价环境。

## 3.2 2026-11-06 合并最新 main 后复跑（merge commit `5fd3e682`）

为交付准备，将 `main@046b0272` 合入 `feat/ontology-consolidation-p1`（冲突仅 4 个文件：`backend/src/app.ts`、`backend/src/config.ts`、`frontend/packages/workbench/tests/semantic-component-driver.mjs`、`integrations/dsh-workbench/src/data-api-host.mjs`；均为双方新增项合并，无功能取舍冲突）。合并后复跑：

| 项目 | 结果 |
| --- | --- |
| backend typecheck / 全量单测 | 0 error / **500 tests / 479 pass / 18 fail / 3 skip**；18 项仍为既有环境守卫 |
| workbench 全量（含 main 新增组件测试） | **679/679 pass** |
| host 全量 / typecheck | **552 tests / 551 pass / 1 skip** / 0 error |
| frontend typecheck / build | 0 error / build ✓ |
| 聚焦真库 7 组（一次性库+隔离 namespace） | **41/41 pass** |
| 隔离浏览器最终 8/8 + 采纳内核校验 | PASS（outbox applied、唯一 auto-1 draft rev1、sections 保留、显式 publish 后 active=auto-1；`fixedInstanceTouched:false`） |

**合并 main 后的完整 `test:db`（一次性库，串行）：** 首次运行因 main 新特性 `metadata_change_log`（append-only + 直接 dataset save 追加事件）与既有 `openlineage-outbox.test.ts` 的断言/清理不匹配而挂起（force-exit 下该文件 7/9 pass / 2 fail，其中清理删除 workspace 被 append-only 触发器拒绝、失败事务留下连接导致进程不退出）。已修复该测试夹具：过滤 `_metaontoos` 元数据变更事件后再做 schema 事件断言；清理事务中受控 `disable trigger metadata_change_log_immutable` 后删除 log/projection/proposals，再删除 workspace。修复后该文件 **9/9 pass 且进程正常退出**；完整 `npm run test:db`（非 force-exit）正常跑完：**227 tests / 205 pass / 20 fail / 2 skip**，20 项与合并前基线为同一失败族，无新增；本修复仅测试夹具，无产品代码改动。

## 4 未完成 / 未验证（不冒充生产就绪）

1. **CI**：用户 2026-11-06 明确跳过 CI，本目标验收不依赖 CI 四门；本地等价门禁全绿并记录在 §1/§2/§3（如后续需要发布，仍以 CI 为最终门禁）。
2. **生产演练**：R1/R2/R3 仅本地隔离证据；生产回滚/归档恢复演练需备份窗口与用户批准；生产数据量下的语义对象 p95、影响扫描 200-run 截断未复测。
3. **迁移 apply**：dry-run 真实只读报告已完成（`already-consolidated`，writesPerformed=0）；`--apply` 未实现/未执行，需用户明确批准与迁移窗口。
4. **固定实例**：当前运行 `main@7b920100`（其他工作切换/重启；本收敛分支未在其上运行），本分支从未触发 `dev:restart`/重建；固定库/内核零写入。
5. **真实上传解析链路**：浏览器证据用真实 registration API + 一次性库构造的解析数据集（非真实用户上传→Python 引擎解析→候选全链路）。
6. **link 其余边界**：`LINK_BINDING_CONFLICT`/`LINK_REQUIRED_MAPPING`/`LINK_SOURCE_CHANGED` 浏览器端、失败后修正重试成功闭环未构造；3+ 候选/候选间依赖未验证。
7. **旧接口周期删除**：旧写路由仍保留 410 兼容；`GET /api/ontology/model` 仅 archive 使用（计划允许）；一个发布周期后按恢复计划删除。
8. **全量 `test:db`**：完整套件仍有基线/环境失败（本轮 20 项，均为既有基线/环境族）；核心路径由串行聚焦真库 41/41 + 隔离浏览器覆盖。

## 5 结论

本分支已把**本体中心收敛 Phase 1–4 的本地实现、测试与隔离验收**做到可复核状态：内核唯一模型权威、整模型不可变版本+sections 保真、用户写只经内核命令（410 退役/outbox 幂等）、单一工作台入口、只读归档、消费方读源迁移、R1/R2/R3 回滚演练、link-existing/create/relation/semantic 采纳、模型影响摘要均通过真实数据库或真实浏览器证据。剩余项均依赖外部审批/生产环境/CI 账单，不能在本分支内宣称生产就绪。
