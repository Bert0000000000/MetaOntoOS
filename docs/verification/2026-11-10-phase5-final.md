# Phase 5 最终验证记录：工作区当前模型与五切片收敛

日期：2026-11-10
分支：`feat/ontology-platform-phase5`
状态：**代码、契约与本地验收已就绪；未合并 `main`、未部署生产、生产默认仍为 legacy。启用是独立发布决定。**

本文汇总 Phase 5 五个切片的实现位置、启用开关、默认值、回滚步骤与真实测试证据，并如实列出仍未完成/未验证的事项。它不宣称生产已经切换。

## 1 五个目标的实现与开关

| # | 目标 | 实现位置 | 启用开关 | 默认值 | 回滚步骤 |
| --- | --- | --- | --- | --- | --- |
| 1 | `workspaceActive` 读契约（内核目录 + semantic catalog + 宿主 + 前端消费方） | `backend/src/ontology-kernel/contracts.ts`、`platform-service.ts`；`integrations/dsh-workbench/src/semantic-api-host.mjs`、`metaontoos-chart-host.mjs`；`frontend/packages/workbench/src/contracts/`、`services/semantic-model-selection.ts`、`services/ontology-kernel-active.ts` | 无环境开关；加性读字段 | 字段存在时只认 `workspaceActive === true`；旧后端缺字段时按旧 `active` 回退 | 后端与工作台同批回退；宿主代理对两种形态都兼容。无数据迁移 |
| 2 | 内部模型变更 kernel-first 写入（识别采纳） | `backend/src/ontology-kernel/internal-model-writer.ts`；`backend/src/recognition/kernel-first-adoption.ts`；`backend/src/recognition/kernel-adoption-contracts.ts`；`backend/src/recognition/repository.ts` | `METAONTOOS_RECOGNITION_ADOPTION_CHANNEL` | 缺省/空/`legacy` → legacy outbox；仅 `kernel-first` 启用新通道；其他值启动失败 | 移除/设为 `legacy` 后重启；已写 `auto-*` draft、operation marker、adoption receipt 不删除、不发布 |
| 3 | 内核修订 CAS 与采纳/登记串行化 | `backend/src/ontology-kernel/model-change-lock.ts`；`backend/src/data/kernel-first-registration.ts`；`backend/src/data/registration-contracts.ts`；`backend/src/ontology/repository.ts`（`registrationContext` / 只读 plan / receipt 事务） | `METAONTOOS_DATA_REGISTRATION_CHANNEL`（登记）；采纳锁随 #2 通道装配 | 登记缺省/空/`legacy`；kernel-first 缺内核配置启动失败 | 登记设为 `legacy` 或移除；advisory lock 会话级自动释放；已写 draft/marker/receipt 保留 |
| 4 | 旧读归档（archive-only）与消费方清零 | `backend/src/ontology/repository.ts`（`archiveSnapshot`）；`backend/src/app.ts`（`GET /archive/model`、`/model` 410）；`integrations/dsh-workbench/src/ontology-api-host.mjs`；`frontend/.../LegacyArchivePage`、`LegacyArchiveOntologyService` | `legacyModeling.mode` | `retired`（普通 `/model` 410；归档读仍可用） | 临时设 `writable` 可恢复旧读/旧写；路由与表未删除；正式删除需发布窗口批准 |
| 5 | 权威矩阵与跨界面不变量 | `docs/architecture/2026-11-10-ontology-authority-matrix.md`；`backend/tests/ontology-authority-invariants.test.ts`；`frontend/packages/workbench/tests/workspace-model-selection-consistency.test.mjs` | 无（文档 + 测试） | 只读验证，无运行时开关 | 无存储回滚；文档/测试可随代码回退 |

## 2 各切片提交与证据汇总

| 切片 | 主要提交 | 验证记录 | 结果摘要 |
| --- | --- | --- | --- |
| Slice 1a | `f15c7e0b`（契约/计划）、`7d7030e3`（目录字段）、`3593681d`（工作台选择） | `docs/verification/2026-11-09-phase5-slice1.md`、`2026-11-09-phase5-slice1b.md` | 目录/宿主/前端 marker 优先；旧响应回退；本地测试通过 |
| Slice 1b | `a4764741`（semantic catalog 扩展） | 同上 | catalog 暴露 `activeInModel`/`workspaceActive`；数据中心三页面统一选择 |
| Slice 2A | `04cd5a5f`、`97833d5a` | `docs/verification/2026-11-09-phase5-slice2a-internal-model-writer.md` | 写入器 9/9；不写 PG/outbox/publish |
| Slice 2B | `77d8049e` | `docs/verification/2026-11-09-phase5-slice2b-kernel-first-adoption.md` | 采纳接入服务端 flag，默认 legacy；单测 14/14 等 |
| Slice 2C | `8e7750ae` | `docs/verification/2026-11-10-phase5-slice2c-kernel-first-adoption-e2e.md` | 隔离 Neo4j + 一次性 PG E2E 5/5 |
| Slice 3A | `3479f263` | `docs/verification/2026-11-10-phase5-slice3a-active-adoption-serialization.md` | advisory lock 串行化；E2E 6/6；锁单测 6 项 |
| Slice 3B | `bdcfddce` | `docs/verification/2026-11-10-phase5-slice3b-kernel-first-registration.md` | 登记 kernel-first；单测 16/16；隔离 E2E 3/3；登记上下文真库 4/4 |
| Slice 4 | `2d0cba30` | `docs/development/2026-11-10-ontology-platform-phase5-slice4.md` | 归档端点只读；`/model` 410；host 旧写路由 404；workbench 698/698 |
| Slice 5 | 本切片提交（含本文） | 本文 §3 | 权威矩阵；目录/catalog 4/4；跨界面一致性 3/3；全量门禁通过 |

各切片记录中的“未验证”项继续有效；本记录只新增 Slice 5 的真实结果。

## 3 Slice 5 真实门禁结果（2026-11-10）

执行环境：Windows 本机，Node 26；未重启固定实例（3103/3104），未执行 `migrate:*`、未写固定/生产库。
真库用例只使用 `.local/scratch-db2.mjs` 创建的一次性数据库 + 隔离 Neo4j namespace（`p5-slice5-verify`，非 `metaontoos_local`）。

| 门禁 | 命令 | 真实结果 |
| --- | --- | --- |
| backend typecheck | `npm run typecheck --prefix backend` | 通过（0 error） |
| 新增权威不变量 | `npx tsx --test --test-concurrency=1 tests/ontology-authority-invariants.test.ts` | **4/4 pass** |
| 写入器/采纳/登记聚焦单测 | `npx tsx --test --test-concurrency=1 tests/ontology-kernel-platform-internal-writer.test.ts tests/recognition-kernel-first-adoption.test.ts tests/data-registration-kernel-first.test.ts` | **46/46 pass** |
| 内核平台套件 | `npm run test:ontology-kernel-platform --prefix backend` | **67/67 pass** |
| 旧通道/采纳聚焦 | `npx tsx --test --test-concurrency=1 tests/ontology-kernel-dual-write.test.ts tests/ontology-internal-channel.test.ts tests/ontology-kernel-adoption.test.ts` | **8 pass / 2 skip**（2 项需 `METAONTOOS_NEO4J_ORIGIN`，见下行真库组） |
| 一次性库 + 隔离 Neo4j | `node .local/scratch-db2.mjs "cd backend && npx tsx --test --test-concurrency=1 tests/registration-context.test.ts tests/recognition-kernel-first-adoption-channel.test.ts tests/data-registration-kernel-first-channel.test.ts tests/api.test.ts"` | **16/16 pass**（登记上下文 4/4；采纳 E2E 6/6；登记 E2E 3/3；API 归档/410 3/3） |
| 新增跨界面一致性 | `node --test frontend/packages/workbench/tests/workspace-model-selection-consistency.test.mjs` | **3/3 pass** |
| workbench 全量 | `node --test frontend/packages/workbench/tests/*.test.mjs` | **701/701 pass** |
| workbench typecheck | `npm run typecheck --prefix frontend/packages/workbench` | 通过 |
| frontend build | `npm run build --prefix frontend` | 通过（vite build 完成） |
| host 聚焦 | `node --test integrations/dsh-workbench/test/semantic-api-host.test.mjs integrations/dsh-workbench/test/ontology-api-host.test.mjs integrations/dsh-workbench/test/metaontoos-chart-host.test.mjs` | **59/59 pass** |
| host typecheck | `npm run typecheck --prefix integrations/dsh-workbench` | 通过 |
| host 全量 | `node --test --test-timeout=60000 integrations/dsh-workbench/test/*.test.mjs` | **558 pass / 1 skip / 0 fail** |
| 隔离浏览器 E2E | `E2E_BROWSER_SCRIPT=phase4-final-browser.mjs node .local/phase3/e2e/run-e2e.mjs` | **8/8 pass**；证据见 `docs/verification/2026-11-10-phase5-browser-e2e/` |

### 3.1 Slice 5 测试具体断言

`backend/tests/ontology-authority-invariants.test.ts`：

- 目录与 semantic catalog 的 `active === activeInModel`；
- `workspaceActive ⇒ activeInModel ⇒ active`，且必须是 `published`；
- 单个目录页/单个 catalog 最多一个 `workspaceActive`；跨有界分页仍唯一；
- 其他 `modelId` 的 active 条目不是 `workspaceActive`；草稿不是 `workspaceActive`；
- 未绑定工作区时全部 `workspaceActive === false`，不把其他 active 当当前模型；
- 只用 `items.find(item => item.active)` 会选到其他模型，证明 marker 是必要契约；
- graph revision 变化/存储失败仍显式报错，不返回混合 marker。

`frontend/packages/workbench/tests/workspace-model-selection-consistency.test.mjs`：

- 目录顺序误导（其他 active 排前、工作区模型排后）时，本体中心首屏、semantic catalog 选择、宿主 `/models/active` 三者给出同一 `modelId/version/revision/digest`；
- 声明 marker 但全为 `false` 时，三处一致失败（首屏报错、catalog 返回 `undefined`、宿主 404），不互相 fallback；
- 旧目录省略 marker 时，三处仍保留旧回退并通过。

## 4 五个目标覆盖情况

| 目标 | 覆盖状态 | 说明 |
| --- | --- | --- |
| 1 `workspaceActive` 契约 | ✅ 本地验收完成 | 后端/宿主/前端契约与消费方测试通过；生产未启用（本身无需开关） |
| 2 kernel-first 识别采纳 | ✅ 代码/契约/隔离 E2E 完成；⚠️ 生产未启用 | 默认 legacy；真实隔离 Neo4j + 一次性 PG 6/6 |
| 3 修订 CAS/串行化 + 登记 | ✅ 代码/契约/隔离 E2E 完成；⚠️ 生产未启用 | 默认 legacy；登记 E2E 3/3；登记上下文真库 4/4 |
| 4 旧读归档 | ✅ 本地验收完成；⚠️ 旧写路由未删除 | 默认 `retired`；归档只读；host 旧写 404；删除需发布窗口 |
| 5 权威矩阵与不变量 | ✅ 完成 | 文档 + 后端 4/4 + 前端 3/3；生产运行时无影响 |

## 5 仍存在的风险与未做事项（如实）

1. **生产启用**：未设置任何 `kernel-first` 服务端 flag，未在生产/固定实例开启新通道；`dev:restart`、`migrate:*`、生产发布均未执行。
2. **未合并 `main`、未部署**：本分支未推送/未合并；生产仍运行既有版本。
3. **双通道混跑未验证**：同一逻辑变更只允许走一条通道；但 legacy `flushModelSync`、用户 `saveModel` 与 kernel-first 写入者之间没有全局互斥，advisory lock 只覆盖 kernel-first 采纳/登记。竞争仍由内核 CAS/head 复核暴露，未做长时间混跑压测。
4. **固定实例/生产浏览器未走查**：隔离环境浏览器 E2E 已 8/8 通过（一次性 PG + 隔离 Neo4j + loopback auth，固定实例零写）；固定实例与生产环境的浏览器验收仍未执行。
5. **宿主全量套件已补跑**：用 `--test-timeout=60000` 跑全量 **558 pass / 1 skip / 0 fail**；测试已按 Slice 4 的 `/model` 退役更新网关/识别用例，不再把 410/404 当成功。
6. **旧写路由未删除**：`PUT /model`、`/import`、`/model/publish`、`/modeling/(command|check)`、草稿写路由仍保留在控制器并由 `legacyMode` 返回 410；真正删除需单独发布窗口批准。
7. **归档与内核 active 的对账是离线证据**：`archive:ontology:verify` 可重复运行，但正常会话不隐式核对；归档快照可能滞后于内核 active，这是设计边界，不是当前模型 fallback。
8. **两套 revision 同时展示**：PG workspace revision 与内核 model revision 不合并；界面/调用方必须按通道比较正确的计数器。
9. **无全局事务**：跨存储仍依赖 `operationId` 幂等、CAS、操作标记与回执对账；`unknown` 状态需要运维核对，不自动重放。

## 6 最终启用/回滚条件

**启用是独立发布决定。** 建议顺序：

1. 后端与工作台同批发布读契约（加性字段；无迁移）。
2. 对账：`model_sync_intents` 无未处理积压；内核无多个 `auto-*` draft；active head 与页面/登记上下文一致。
3. 单工作区、单通道启用 `kernel-first`（识别采纳或数据登记其一），观察 receipt/conflict/unknown 与任务推进。
4. 稳定后扩大范围；同一逻辑变更不得同时走两条通道。
5. 旧写路由删除需发布窗口与消费方清零确认。

回滚：

- 移除/设为 `legacy` 对应环境变量；无需数据迁移。
- 已写 `auto-*` draft、operation marker、PG receipt 保留，不删除、不发布。
- 读契约回退需后端与工作台同批；归档端点与只读边界可保留。
- 不得删除数据卷、清空内核 namespace 或重置角色密码来“回滚”。

**结论：本分支 Phase 5 的代码、契约、权威矩阵与本地验收已就绪；生产默认仍是 legacy，未启用、未部署。**
