# R4b · 列式快照来源扩展（T4.5，迁移 0036）

**日期：** 2026-11-05  
**分支：** `feat/r4b-columnar-sources`（基线 `main` = `7eee71f3`，含 R4a 合并 `0e4f663c`）  
**范围：** T4.5 列式快照支持 `asset` / `dataset` / `mapping-result` 来源、删除清单、从源重算的一致性校验；前端创建/删除/校验入口；宿主白名单。  
**迁移：** `backend/migrations/0036_columnar_sources.sql`（R4 的首个迁移，已登记 manifest 的 `data` 组）。

## 1 迁移 0036

`metaontoos_data.columnar_snapshots` 保持“只追加清单、内容寻址对象”的模型，仅做 add-only 扩展：

| 变更 | 说明 |
| --- | --- |
| `source_kind` CHECK 放宽 | 先删除 0034 的内联约束（PostgreSQL 自动命名 `columnar_snapshots_source_kind_check`），再以同名约束允许 `asset` / `dataset` / `mapping-result`；旧行全部是 `asset`，内容不变 |
| `verified_at timestamptz NULL` | 最近一次校验通过的时间；旧行为 `NULL` |
| `verified_sha256 text NULL` | 校验通过时从源重算的摘要；命名 CHECK 只允许 64 位小写十六进制或 `NULL` |
| `GRANT DELETE` | 删除清单需要；0034 只有 `SELECT,INSERT` |
| `GRANT UPDATE(verified_at,verified_sha256)` | 校验回执只写这两列，权限保持列级 |
| RLS / `workspace_scope` 策略 | 不变，仍 `FORCE ROW LEVEL SECURITY` |

**回滚：** 文件头注释给出完整语句：`REVOKE DELETE`、`REVOKE UPDATE(verified_at,verified_sha256)`、删除两个校验列、恢复旧 CHECK。旧 CHECK 以 `NOT VALID` 恢复，避免 R4b 已产生的非 `asset` 清单阻塞回滚；如需完全校验的旧约束，应先删除这些清单。Parquet 对象与 `metaontoos_storage.objects` 在回滚和删除中都不动。

`backend/tests/columnar-sources.test.ts` 在一次性库上真实执行了上述回滚语句（事务内执行后抛错回滚），并核对校验列消失、回滚后应用态 schema 仍含两列与 `mapping-result` 约束。

## 2 后端

### 2.1 路由

| 方法/路径 | 合同 |
| --- | --- |
| `POST /api/data/columnar` | 新通用创建入口；body 必须是三种来源之一：`{sourceKind:'asset',assetId}`、`{sourceKind:'dataset',datasetId}`、`{sourceKind:'mapping-result',mappingRunId}`，键集合精确、不接受查询参数 |
| `POST /api/data/assets/:id/columnar` | 保留的 asset-only 兼容入口，等价于 `sourceKind:'asset'`，空 body |
| `GET /api/data/columnar?sourceKind=...` | 列表；可选 `asset` / `dataset` / `mapping-result` 过滤；仍一次最多返回 100 条 |
| `POST /api/data/columnar/:id/query` | 保持原样（过滤/排序/聚合/分页） |
| `DELETE /api/data/columnar/:id` | 删除 manifest；返回 `{id,deleted:true,objectRetained:true}`；重复删除返回 `404 COLUMNAR_NOT_FOUND` |
| `POST /api/data/columnar/:id/verify` | 空 `{}` body；从源重算并与清单比对 |

### 2.2 三种来源

- **asset**：与既有行为完全一致。只支持表资产；隐藏字段不进入快照；HTTP 资产取 `copy → current_run_id` / `live → last_query_run_id`；文件资产读 `recognition_data_rows`；上限 10 万行。
- **dataset**：仅针对 `metaontoos_data.integration_datasets`（HTTP / PostgreSQL 连接器的物化数据集；文件上传仍走 asset 来源）。要求来源和数据集均 `active`，按模式取当前成功运行，要求 `status='succeeded'` 且 `complete=true`。列取运行 checkpoint 的列（为空时回退 snapshot 列），行用递归 `baseRunId` 链读取增量链路；行数必须等于运行证据的 `row_count`，否则 `409 COLUMNAR_SOURCE_UNAVAILABLE`；超过 10 万行 `422 COLUMNAR_TOO_LARGE`；无运行、空结果、未完成均显式拒绝。
- **mapping-result**：只读 `status='committed'` 且 `outcome.state='committed'` 的映射运行。列取 `input.plan.fields[].propertyId`，行按 `input.expected[].objectId` 顺序通过 kernel store 批量 `getObjects`（每批 5000）；内核未配置、`getObjects` 不可用、对象缺失或读取失败一律 `503 COLUMNAR_SOURCE_UNAVAILABLE`，不静默降级、不返回部分结果。映射结果无法按数据列掩码，存在隐藏字段时 `403 DATA_FIELDS_FORBIDDEN`。

### 2.3 列表与幂等

- 列表返回 `sourceKind`、`sourceId`、`sourceName`、`verifiedAt`、`verifiedSha256`。来源名按当前目录/数据集/映射运行解析：资产取目录显示名，数据集取 `payload.name`，映射结果取 `plan.typeId`；来源已删除时回退为 `sourceId`，不影响清单读取。
- 同一 `(workspace, sourceKind, sourceId, sha256)` 重复创建复用已有快照 id（内容未变不新增清单）。
- 删除只删 `columnar_snapshots` 行；Parquet 对象和 `metaontoos_storage.objects` 保留，由桶生命周期回收。

### 2.4 校验

`verifyColumnar` 重新执行来源读取与 `encodeColumnar` 规范化，比较 `sha256` 与行数：

```json
{"match":true,"storedSha":"...","recomputedSha":"...","rowCount":1200,"checkedAt":"..."}
```

- `match = recomputedSha === storedSha && recomputedRowCount === storedRowCount`。
- 源可读但内容变化 → `match:false`；源不可读/运行缺失/内核不可用 → 明确错误（`409`/`503`），不伪装通过。
- 只有 `match:true` 才写回 `verified_at`、`verified_sha256`；失败不写。
- 校验要求 `dataPermission('write')`（含无隐藏字段），因此不会用部分字段视图重算出“假不匹配”。

### 2.5 权限

- 创建：读权限（asset/dataset 按隐藏字段过滤）。
- 删除、校验：写权限（`dataPermission('write')`），403 明确。
- 所有查询仍由工作区 RLS 与共享授权在事务内裁决，不新增直连 Cypher/SQL 的对外入口。

## 3 前端

- `DataOperationsWorkspace.tsx` 从只读页升级为：来源类型选择（资产 / 数据集 / 映射结果）、来源列表、创建快照；列表展示来源类型/来源名/校验时间，支持来源类型与来源过滤；每条快照可校验、删除（行内二次确认）、选择查询。
- 资产来源用 `service.list({page:1,pageSize:50})` 过滤表资产；数据集来源用 `DataIntegrationService.datasets()` 过滤 `active` 且有 `currentRunId`/`lastQueryRunId` 的数据集；映射结果用 `DataMappingService.runs({status:'committed'})`。映射服务未接入或内核不可用时显示明确原因，不提供伪入口。
- 删除提示“删除清单？对象内容保留。”，成功提示“对象存储中的 Parquet 内容按内容寻址保留”。
- `DataColumnarPanel.tsx`（资产详情）展示来源类型/校验状态，按 `canEdit` 提供校验与删除（行内确认）；删除后清空已选快照；校验结果显示一致/不匹配/错误。
- `http-data-service.ts` 新增 `createColumnar`、`deleteColumnar`、`verifyColumnar`，`columnar(query?,signal?)` 支持 `sourceKind`；响应严格校验 UUID、摘要、时间戳、来源类型与删除回执。`exportColumnar` 仍是 asset-only 兼容方法。
- `DataCenterPage` 把 `integration` / `mapping` 传入数据运算工作区；路由与六工作区口径不变。

## 4 宿主白名单

`integrations/dsh-workbench/src/data-api-host.mjs`：

- `/columnar` 允许 `GET` 与 `POST`；GET 可选唯一 `sourceKind=asset|dataset|mapping-result`，POST 不接受查询参数。
- 新增 `POST /columnar/:uuid/verify` 与 `DELETE /columnar/:uuid`，UUID 形状固定。
- 其余路径/方法/身份头/同源/体积上限规则不变；宿主测试同步覆盖新方法、参数与非法组合。

## 5 验证（真实运行，2026-11-05）

| 检查 | 结果 |
| --- | --- |
| `npm run typecheck --prefix backend` | 0 error |
| `node .local/scratch-db2.mjs "cd backend && npx tsx --test tests/columnar-sources.test.ts"` | **2/2**（迁移应用后 asset/dataset/mapping-result 导出、源查询一致性、增量链、幂等、行数不匹配拒绝、校验匹配/源变化不匹配、删除只删清单、重复删除 404、0036 回滚探针） |
| `cd backend && npx tsx --test tests/columnar.test.ts` | **5/5**（来源参数校验、10 万行上限、标量单元、Parquet/查询既有用例） |
| `node --test integrations/dsh-workbench/test/data-api-host.test.mjs` | **28/28** |
| `npm run typecheck --prefix frontend` | 0 error |
| `node --test frontend/packages/workbench/tests/*.test.mjs` | **607/607**（新增 `data-columnar-actions.test.mjs` 6 项：创建 payload、映射/内核不可用、删除确认、校验结果、空列表/类型过滤、资产面板权限） |
| `npm run build --prefix frontend` | 通过 |
| `npm run typecheck --prefix integrations/dsh-workbench` | 0 error |
| `npm test --prefix backend` | 434 tests / 417 pass / **17 fail**，全部为既有“Disposable-workspace mutation opt-in required”环境守卫（recognition-link / identity / AI 会话等真库用例），与本轮列式改动无关 |

**未执行/边界：**

- CI 仍因 GitHub Actions 账单停摆，未运行；本轮只做本地验证与 push/PR，不修/不重跑 CI。
- 未执行 `dev:restart` / `migrate:*`，固定实例未更新，浏览器走查与实例直播验证待后续；本报告不把本地等价验收写成生产就绪。
- `.local/scratch-db2.mjs` 只验证“迁移按 manifest 应用到一次性库 + 定向用例”；完整 `test:db` 受固定实例/端口等环境差异影响，CI 仍是完整门禁权威。
- 重建 = 来源变化后再次创建（内容不同会得到新清单；旧清单可删除）；本页不提供原地覆盖同一快照 id 的“重建”按钮，避免把不可变快照伪装成可变。
- 数据集来源只覆盖 `integration_datasets`（连接器物化）；文件上传数据集请用 asset 来源。
- 映射结果依赖本体内核；本地真库用例使用注入的 fake kernel store 验证行/列/错误路径，真实 Neo4j 上的端到端映射结果导出未在运行实例上直播验证。
- 列表来源名按当前来源解析（重命名后显示新名称）；来源删除后回退短 id。
- 未做 10 万行边界的数据量实测（`assertColumnarRowLimit` 单测覆盖 100001 拒绝；真库用例使用小数据）。
