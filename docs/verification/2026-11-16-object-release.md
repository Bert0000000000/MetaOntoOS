# 对象级发布（C 方案）后端与工作台接入记录

日期：2026-11-16。分支：`main`（对象发布提交 `05f2b079`、`e8b92f44`、`573fa960`）。基线：`891d4963`。

## 1. 交付内容

按 C 方案实现“对象级版本是唯一发布权威，整模型快照是派生只读结果”：

- 新命令 `publishObjectRelease`：一次只接受一个对象的变化；校验 source 草稿、active 快照修订、目标对象、作用域投影与版本唯一性；在同一 Neo4j 工作区事务内追加发布日志、组合新整模型快照、移动 active 指针并写 operation marker。
- 发布日志写入 `ModelDefinition.sections.releases`，同时镜像到 `sections.source.releases`；读取时优先 `sections.releases`，否则回退 `sections.source.releases`，保存旧日志不删除、不伪造。
- 新快照保留 `modelId`，版本从 active 数字版本递增并跳过已占用版本（包括 source 草稿版本）；`sections.snapshot` 更新为新 revision/时间；对象快照摘要单独记录，避免整模型 digest 自引用。
- 工作台对象页新增“发布对象版本”入口：只在已保存草稿、无未保存输入时可用；弹窗固定当前对象标识，版本默认从最后一条 formal release 次版本递增；发布后读回新的 active 快照并刷新目录。
- 前端契约对命令 envelope、版本格式、snapshot 形状做与服务端同构的封闭校验；宿主白名单接受新 kind，receipt 仍按 `entityId`/`expectedRevision+1` 校验。
- 内核新增 `GET /models/active`，返回当前 active `ModelRecord`；工作台发布对象前先读取该快照，避免用错 active revision。
- 工作台投影对没有 release 日志的旧快照容错（`releases: []`）；发布成功后清掉保存提示，只保留一条发布结果。

## 2. 改动文件

实现：

- `backend/src/ontology-kernel/contracts.ts`
- `backend/src/ontology-kernel/object-release.ts`（新增）
- `backend/src/ontology-kernel/validation.ts`
- `backend/src/ontology-kernel/service.ts`
- `backend/src/ontology-kernel/platform-service.ts`
- `backend/src/ontology-kernel/controller.ts`
- `integrations/dsh-workbench/src/semantic-api-host.mjs`
- `frontend/packages/workbench/src/contracts/ontology-kernel.ts`
- `frontend/packages/workbench/src/services/model-contract-validation.ts`
- `frontend/packages/workbench/src/services/modeling-helpers.ts`
- `frontend/packages/workbench/src/services/ontology-workbench-projection.ts`
- `frontend/packages/workbench/src/features/ontology/kernel/workspace-state.ts`
- `frontend/packages/workbench/src/features/ontology/kernel/workbench/OntologyWorkbenchEditor.tsx`

测试：

- `backend/tests/ontology-kernel-object-release.test.ts`（新增）
- `backend/tests/ontology-kernel-platform-http.test.ts`
- `backend/tests/ontology-kernel-model-workspace.test.ts`
- `integrations/dsh-workbench/test/semantic-api-host.test.mjs`
- `frontend/packages/workbench/tests/object-release-workspace.test.mjs`（新增）
- `frontend/packages/workbench/tests/model-workspace-components.test.mjs`

文档：

- `docs/adr/0021-object-release-log.md`
- `docs/superpowers/plans/2026-11-16-ontology-object-release.md`

提交：

- `05f2b079 feat(ontology): publish object releases as derived snapshots`（后端、契约、宿主、工作台入口、测试与初版记录）
- `e8b92f44 fix(ontology): complete object release workbench flow`（active 端点、投影容错、新建版本弹窗关闭、E2E 稳定性）
- `573fa960 fix(ontology): clear stale notice after object publish`
- `docs(ontology): record fixed-instance object release verification`
- 以上提交已 ff-only 合入 `main`；固定实例运行当前 `main`（包含本次验证记录）。

## 3. 验证结果

### 已通过（本机实测）

| 项目 | 结果 |
| --- | --- |
| 对象发布单测 | 7/7 |
| kernel service 既有单测 | 12/12 |
| 平台 HTTP 套件（含新 envelope 用例） | 4/4 |
| `model-workspace` 套件（含 active 端点用例） | 14/14 |
| `test:ontology-kernel-platform` | 80/80 |
| 宿主完整套件 | 561 total / 560 pass / 1 skip / 0 fail |
| 前端 workbench 完整套件 | 708/708 |
| 固定实例浏览器 UI（临时数据隔离） | 通过：新建版本 → 修改对象 → 保存 → 发布对象；详见 3.1 |
| `npm run typecheck --prefix backend` | 0 error |
| `npm run typecheck --prefix frontend` | 0 error |
| `npm run build --prefix frontend` | 通过 |
| 真实 Neo4j（临时 namespace）对象发布 | 通过：active 22→24、revision 3、release 日志 3 条、digest 校验通过 |
| 真实 HTTP（临时 API 3204 + 临时 Neo4j namespace） | 通过：POST `/api/ontology/kernel/commands` → 200 `committed`，receipt revision 3；GET `/models/local-ontology/versions/3` → active revision 3/version 3、release 1 条且 `sections.releases` 与 `sections.source.releases` 镜像一致 |

前端回归覆盖：`frontend/packages/workbench/tests/object-release-workspace.test.mjs` 验证命令 envelope、`v1.3` 前缀在 dispatch 前被拒、`objectPublicationState` 读回 `published`，以及 `workbenchModelFromDefinition` 优先 `sections.source` 后仍保留 `releases`，确保发布后对象页不会回退成“未发布草稿”。

真实 Neo4j 检查使用独立临时 namespace，完成后删除该 namespace 的测试节点；没有写入 `metaontoos_local` 的 active 模型。检查脚本在 `.local/object-release-neo4j-check.ts`（未提交）。

### 3.1 固定实例浏览器验收（临时数据隔离）

固定实例运行当前 `main`（`dev:status` 的 current/running 一致，platform/api 均 running）。为不写本地 `metaontoos_local` 的 active 数据，浏览器通过 Playwright route 把 `/metaontoos-platform/ontology-kernel-api/**` 转发到临时 API（3204）与临时 Neo4j namespace `metaontoos_object_release_ui_e2e2`；页面本身由固定实例 `3103` 提供。

流程与断言：

- 新建版本 `2` → 在“业务伙伴”对象页修改业务说明 → 保存草稿（`saveModel` committed，revision 1）→ 发布对象版本 `v1.1`（`publishObjectRelease` committed，receipt revision 3）。
- `GET /models/active` 返回 `local-ontology` version `3`、revision `3`；`sections.source.releases` 1 条，且与 `sections.releases` 深相等。
- 版本目录 3 行（v1 published、v2 draft、v3 published）；`版本 3 · 修订 3` 恰 1 行，`当前生效` 恰 1 个。
- 发布后对象页显示“业务伙伴 已发布 v1.1”，只显示一条发布通知；无 pageerror；console 仅有既有 `ws://127.0.0.1:9230/ingest` 403 与一个 405。
- 截图：`.local/object-release-ui-e2e/01-initial.png`、`02-draft-created.png`、`02b-object-edited.png`、`03-draft-saved.png`、`04-publish-dialog.png`、`05-published.png`、`06-version-directory.png`（未提交）。

清理：临时 API 已停止（3204 closed）；临时配置 `backend/.local/object-release-api-config.json` 已删除；临时 namespace 的 clear 脚本报告删除 1000 + 445 个节点，随后用运行时配置直连 Neo4j 查询该 namespace，`remaining=0`。

### 后端完整套件

`npm test --prefix backend` 在 `METAONTOOS_ACCEPTANCE_MUTATIONS=true` 下：

- **563 tests / 552 pass / 2 fail / 9 skip**。
- 2 个失败均在 `backend/tests/native-credentials.test.ts:34` 与 `:103`，断言 `Dedicated acceptance database required`：需要 `NODE_ENV=test` 且 `METAONTOOS_TEST_DATABASE_NAME` 指向专用验收库（`metaontoos_personal_ai_<10hex>`），当前本地库不满足；不是本次对象发布代码的失败。

## 4. 边界与未验证项

- **固定实例已验收（临时数据隔离）**：固定实例运行当前 `main`；浏览器 UI 流程通过 route 转发到临时 API（3204）与临时 Neo4j namespace 验证，未写 `metaontoos_local` 的 active 数据。临时 API 已停止、临时配置已删除、临时 namespace 已清理并复核 `remaining=0`。
- **未做数据库迁移**：发布日志存放在 `ModelDefinition.sections`，旧 PG 对象级 release 继续只读归档，不迁移、不伪造历史。
- **对象快照完整性**：服务端校验 snapshot 是普通 JSON、可摘要、大小受限，但不重新计算 `objectDraftSnapshot`；快照由工作台在发布时生成并随命令携带。若后续需要防篡改，应在服务端增加按对象重建快照并与 payload 比对。
- **未做消费方影响统计**：不返回伪造的数据中心/应用中心/AI 中心影响数量。
- **删除对象发布**：不支持；删除语义需单独设计。
- **UI 流程**：已发布快照只读，用户必须先“新建版本”得到草稿、保存后才能发布对象版本；固定实例 + 临时数据隔离已走查“新建版本 → 修改对象 → 保存 → 发布对象”顺序，按钮在已发布快照下正确禁用。真实使用中仍需观察用户对“先建草稿再发布对象”的理解成本。

## 5. 回滚

- 代码回滚：撤销本分支提交即可；没有数据库迁移。
- 数据回滚：`publishObjectRelease` 只新增 draft/snapshot 记录并移动 active 指针；如需回退，使用现有 `activateModel` 指向旧 published 快照，不删除历史记录。
- 旧日志保留在原 `sections.source.releases`，新日志同时写 `sections.releases` 与镜像；不会覆盖无 `objectId` 的旧整模型记录。
