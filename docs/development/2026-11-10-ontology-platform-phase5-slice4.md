# Phase 5 Slice 4：旧读归档（archive-only）与消费方清零

日期：2026-11-10
分支：`feat/ontology-platform-phase5`
状态：本地实现与门禁通过；未发布、未合并 `main`、未做生产切换。

## 1 目标与结论

旧的 `GET /api/ontology/model` 不再作为任何产品页面的当前模型读。归档页只读 PostgreSQL 冻结快照，走独立端点
`GET /api/ontology/archive/model`；数据中台不再接收未使用的 `ontology` prop；宿主白名单不再代理普通模型读和旧建模写路由。
内核仍是当前模型的唯一权威，归档快照没有被重新变成当前模型。

## 2 后端

- `OntologyRepository.archiveSnapshot()`（`backend/src/ontology/repository.ts`）：
  - 独立的只读事务：`set_config` + `authorize('read')` + `select snapshot`，不调用 `ensureOntologyWorkspace`、不读内核、不写任何表。
  - 返回 `workspaces.snapshot` 原样（其 `revision` 是冻结修订，不是 PG 实时 revision 列）。
  - 无行/形状无效 → `404 ARCHIVE_SNAPSHOT_UNAVAILABLE`，不伪造空归档。
  - 保留 `includesLegacyData` + `requireFullDataAccess`，归档读不会扩大记录范围/隐藏字段可见性。
- `GET /api/ontology/archive/model`：仅注册该只读端点；`OntologyController` 的读集合包含它。
- `GET /api/ontology/model`：`readonly`/`retired`（默认）→ `410 LEGACY_MODEL_READ_RETIRED`
  （`LEGACY_MODEL_READ_RETIRED_MESSAGE`）；仅显式 `legacyModeling.mode=writable` 回滚模式仍走 `load()`。
  路由、表、历史数据均未删除。
- 旧写路由（`PUT /model`、`/import`、`/model/publish`、`/modeling/command|check`、草稿写）仍保留在控制器并继续由
  `legacyMode` 返回 410；本切片不删除它们，删除需单独发布窗口批准（计划边界）。
- `backend/scripts/verify-metaontoos-agent.mjs` 的读取改到 `/api/ontology/archive/model`。

## 3 宿主（官方 dsh）

`integrations/dsh-workbench/src/ontology-api-host.mjs` 白名单收敛为：

保留：
- `POST /objects/query`、`POST /measures/query`
- 识别任务读/写
- `GET /modeling/registration-context`
- `GET /archive/model`
- `GET /drafts`（归档页只读草稿列表）

移除：
- `GET|PUT /model`
- `POST /model/publish`、`POST /import`
- `POST /modeling/command|check`
- `POST /drafts`、`POST /drafts/copy`、`PUT /drafts/:id`、`POST /drafts/:id/(remove|restore|complete)`

被移除路径在宿主层返回 404，且测试断言不会触达后端。识别原生工具 `read_ontology`（曾直连旧 `/model`）已移除。

## 4 前端

- `createHttpLegacyArchiveServices().ontology.load()` 改读 `/archive/model`。
- `LegacyArchivePage` 仍只读展示归档快照与只读草稿/识别摘要；无写控件。
- `DataCenterPage`、`SemanticDataExplorer`、`integrations/dsh-workbench/src/client.tsx` 删除未使用的 `ontology` prop/传参。
- `contracts/ontology.ts`、`ontology-kernel-active.ts` 的说明同步为“仅归档页读取冻结快照，数据中心走内核”。

## 5 测试与证据

| 门禁 | 命令 | 结果 |
| --- | --- | --- |
| backend typecheck | `npm run typecheck --prefix backend` | 通过（0 error） |
| backend 真库（一次性库） | `node .local/scratch-db2.mjs "cd backend && npx tsx --test --test-concurrency=1 tests/api.test.ts tests/shared-api.test.ts"` | 4/4 通过 |
| backend 账号 API（一次性库） | `node .local/scratch-db2.mjs "cd backend && npx tsx --test --test-concurrency=1 tests/account-api.test.ts"` | 6/6 通过 |
| workbench typecheck | `npm run typecheck --prefix frontend/packages/workbench` | 通过 |
| workbench tests | `node --test frontend/packages/workbench/tests/*.test.mjs` | 698/698 通过 |
| frontend build | `npm run build --prefix frontend` | 通过 |
| host typecheck | `npm run typecheck --prefix integrations/dsh-workbench` | 通过 |
| host ontology proxy | `node --test integrations/dsh-workbench/test/ontology-api-host.test.mjs` | 13/13 通过 |
| host recognition runtime | `node --test integrations/dsh-workbench/test/recognition-runtime.test.mjs` | 1/1 通过 |

真库用例只使用 `.local/scratch-db2.mjs` 创建的一次性数据库；未写固定实例/生产库。宿主全量测试与浏览器验收未在本记录中声称通过。

## 6 被移除/保留的路径

移除（产品/host 层）：
- `GET /api/ontology/model` 普通读（后端返回 410；host 404）
- `PUT /api/ontology/model`、`POST /import`、`POST /model/publish`、`POST /modeling/command|check`、草稿写路由（host 404）
- 识别原生 `read_ontology` 工具
- 前端 `DataCenterPage`/`SemanticDataExplorer`/`client.tsx` 的 `ontology` prop

保留：
- `GET /api/ontology/archive/model`（只读冻结快照）
- `GET /api/ontology/drafts`（归档只读列表）
- 后端旧写控制器路由与 410 语义（未删除，等待发布窗口）
- 内核当前模型命令/契约与 `modeling/registration-context`

## 7 未解决/边界

- 生产关闭旧写路由（真正删除控制器路由）需单独批准与发布窗口；本切片只收紧 host 白名单并保留 410。
- 未做浏览器端到端（固定实例/宿主）与生产开关切换验证。
- 新工作区在从未初始化 ontology 工作区时，归档端点明确 404；归档页会显示“归档数据读取失败”，这是设计上的显式空状态，不是当前模型 fallback。
