# R3b 影响分析（T3.4）

日期：2026-11-05。分支 `feat/r3b-impact-analysis`，PR #26。范围：只读血缘遍历 API 与工作台资产详情区块。**无迁移、无写路径、未部署生产。**

## 1 目标与结论

T3.4 要求「资产 → 映射 → 对象/关系 → 消费者，返回受影响清单与依据；验收：真实映射链路、列级定位」。

本轮实现：

- `GET /api/data/assets/:id/impact`（宿主 `GET /metaontoos-platform/data-api/assets/:id/impact`），只读。
- 输入为数据资产身份或 64 位数据集标识（集成数据集解析为 `接口记录` 资产；文件数据集可唯一确定工作表时解析为该资产，多工作表时返回 `IMPACT_ASSET_REQUIRED`）；可选 `modelId` + `version` 收窄到某一模型版本。宿主与后端服务都接受两种标识。
- 输出固定形状：资产、数据集、映射运行、受影响对象类型/属性、关系类型、模型版本、消费者、显式 warnings、生成时间。
- 列级定位来自映射 plan 的 `fields[].columnId ↔ propertyId`，列名回查映射运行快照的 checkpoint/snapshot 列；文件资产回查工作表列；找不到时返回空列名并给出 `COLUMN_NAME_UNAVAILABLE`，不编造。
- 工作台资产详情「业务关联」页新增「影响分析」区块，展示列级对应、对象/关系、模型和消费者，并区分空结果、加载、读取失败、无权限和服务未接入。

## 2 实现

### 2.1 后端

| 文件 | 说明 |
| --- | --- |
| `backend/src/data/impact-analysis.ts` | 纯函数 `buildImpactAnalysis` / `impactRunScope` / `impactRequest` / `impactServiceRequest`，以及只读服务 `DataImpactService` |
| `backend/src/data/controller.ts` | 新增 `GET /api/data/assets/:id/impact`，参数经 `impactRequest` 校验 |
| `backend/src/app.ts` | 实例化 `DataImpactService` 并纳入关闭流程 |
| `backend/tests/data-impact-analysis.test.ts` | 6 个纯函数/边界用例 |
| `backend/package.json` | 新测试加入 `npm test` 清单 |

授权沿用既有租约模式：

1. `PlatformAuthority.withLease` 建立工作区与当前会话租约；
2. 读取 `shared.workspaces.state` 后调用 `dataPermission(..., 'read')`（数据资源、记录范围、字段掩码）；
3. `lease.authorizer` 校验 `model:read` 与 `object:read`；
4. 所有 PG 查询都带 `workspace_id`，Neo4j 读取在租约工作区内执行；
5. 内核读取失败不静默：`KERNEL_UNAVAILABLE` / `APPLICATION_SCAN_UNAVAILABLE` 写入 warnings，仍返回有界映射事实。

映射运行只分析最近 200 次（`MAPPING_RUNS_TRUNCATED`）；消费者最多返回 200 项（`CONSUMERS_TRUNCATED`）；warnings 最多 100 条（`WARNINGS_TRUNCATED`）。

### 2.2 列名回查

- HTTP / PostgreSQL 集成数据集：按 plan 的 `sourceRunId` 读取 `integration_runs.checkpoint.columns`，为空时用 `snapshot.columns`；运行不可用时回退到 `integration_datasets.current_columns` 并给 `SOURCE_COLUMNS_FALLBACK`。
- 文件资产：读取 `recognition_data_sets.metadata.tables[].columns`；若 plan 的 `assetRevision` 与当前 `asset_settings.revision` 不同，给 `ASSET_REVISION_CHANGED`，说明列名来自当前工作表。
- 数据资源掩码命中来源列时，列名不返回（空字符串）并给 `HIDDEN_COLUMNS`。

### 2.3 消费者范围

| 类型 | 依据 |
| --- | --- |
| `application-action` | 已发布模型的 `sections.source.working.actions` 中 `objectId` 引用受影响对象类型 |
| `application-flow` | 已发布模型的 `working.flows` 中 `objectId` 引用受影响类型，或步骤 `actionId` 引用受影响动作 |
| `semantic-query` | 已发布模型版本通过 `GET /api/data/semantic/objects|relations` 暴露受影响对象/关系类型 |
| `mapping` | 同模型、同对象类型的其他映射运行（不同资产/数据集） |

明确不在本轮范围：AI 员工、外部消费方、未发布草稿、跨工作区调用、源系统侧的消费者。报告只描述当前工作区已发布模型与已有映射，不会推断未来变更。

### 2.4 前端

| 文件 | 说明 |
| --- | --- |
| `frontend/packages/workbench/src/contracts/data-impact.ts` | 固定输出契约 |
| `frontend/packages/workbench/src/contracts/data.ts` | `DataService.impact?`（仅 HTTP 数据服务实现） |
| `frontend/packages/workbench/src/services/http-data-service.ts` | 同源请求、查询参数校验、响应逐字段校验、拒绝替换资产或畸形证据 |
| `frontend/packages/workbench/src/features/data/DataImpactPanel.tsx` | 资产详情「业务关联」区块；窄屏使用列表与可横向滚动表格 |
| `frontend/packages/workbench/tests/data-impact.test.mjs` | 区块挂载、正常/空/403/服务缺失四种状态 |
| `frontend/packages/workbench/tests/http-data-service.test.mjs` | 影响分析请求与响应校验 |

### 2.5 宿主

`integrations/dsh-workbench/src/data-api-host.mjs` 只新增 `GET /assets/:id/impact` 白名单；`id` 可以是资产身份或 64 位数据集标识；查询仅允许 `modelId`、`version`（`version` 必须同时有 `modelId`），沿用身份头拒绝、同源、2 MiB 响应上限与超时。宿主测试新增路由、数据集标识与参数用例。

## 3 输出形状

```json
{
  "asset": {"id": "...", "datasetId": "...", "kind": "table", "sheet": "...", "name": "...", "sourceName": "..."},
  "dataset": {"id": "...", "name": "...", "mode": "copy", "sourceKind": "file|http-json|postgresql"},
  "mappings": [{
    "runId": "...", "model": {"modelId": "...", "version": "...", "digest": "..."},
    "typeId": "...", "status": "committed", "completedAt": "...",
    "columns": [{"columnId": "column-2", "columnName": "设备编码", "propertyId": "p_code", "propertyName": "设备编码"}]
  }],
  "objects": [{"typeId": "...", "objectTypeName": "...", "properties": [{"propertyId": "...", "propertyName": "...", "kind": "string"}]}],
  "relations": [{"typeId": "...", "name": "...", "roles": [{"roleId": "from", "objectTypeIds": ["..."]}], "source": "mapping|model"}],
  "models": [{"modelId": "...", "version": "...", "published": true}],
  "consumers": [{"kind": "application-action", "id": "...", "name": "...", "evidence": "..."}],
  "warnings": ["COLUMN_NAME_UNAVAILABLE: ..."],
  "generatedAt": "..."
}
```

## 4 验证（真实运行）

2026-11-05，本地（Windows，Node 26）：

| 命令 | 结果 |
| --- | --- |
| `npm run typecheck --prefix backend` | 0 error |
| `npx tsx --test tests/data-impact-analysis.test.ts` | 6/6 pass |
| `npm test --prefix backend` | 410 tests / 393 pass / **17 fail**：全部为既有的验收库/`METAONTOOS_ACCEPTANCE_MUTATIONS` 环境守卫（如 `Disposable-workspace mutation opt-in required`、AI 验收用例直接断言该变量），与本轮改动无关；新增 impact 用例通过 |
| `npm run typecheck --prefix frontend` | 0 error |
| `node --test frontend/packages/workbench/tests/*.test.mjs` | 582/582 pass |
| `npm run build --prefix frontend` | 通过（website 44 modules；含 workbench typecheck） |
| `npm run typecheck --prefix integrations/dsh-workbench` | 0 error |
| `node --test integrations/dsh-workbench/test/*.test.mjs` | 570 pass / 1 skip / 0 fail |

未做：浏览器走查、真实生产源/真实消费方验证、CI。GitHub Actions 仍因私有仓库账单/支出上限停摆，CI 待恢复；未执行 `dev:restart`，因此运行中的固定实例仍是旧构建，新路由尚未在运行实例上做直播验证。

## 5 边界与风险

- **只读**：不新增表、不写数据集/映射/对象/模型；没有迁移。
- **同工作区**：所有读取受工作区 RLS/租约约束；跨工作区不可见。
- **已发布模型 + 已有映射**：不分析草稿、未发布版本或尚未发生的变更。
- **消费者范围有限**：应用中心只看已发布模型 `working.actions/flows`；数据服务消费者表示「该已发布版本经通用语义端点暴露」，不是逐个调用方登记；AI 员工与外部消费方不在本轮。
- **文件资产列名**来自当前工作表：若映射运行冻结的修订已过期，只能给 warning，不能还原历史列名（映射运行没有持久化工作表列快照）。
- **HTTP 来源列名**依赖 `integration_runs` 的 checkpoint/snapshot；运行被清理时回退到数据集当前列并显式 warning。
- **权限**：字段掩码用户可能因 `model:read` 的完整数据权限要求被拒绝（与既有映射路径一致），界面显示无权限态。
- **查询成本**：映射运行按 `created_at` 最近 201 条读取，再按 plan JSON 过滤；没有新增 `input` 表达式索引（本轮不加迁移），工作区运行量很大时需要后续索引或物化血缘投影。
- **变更对比不包含**：本轮是「当前影响面」，不是「某次修改前后 diff」；T3.5 事件与版本 diff 留后续。
- CI 待账单恢复；未合并 PR、未部署生产。
