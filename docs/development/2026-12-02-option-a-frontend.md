# Option A 前端实现记录（2026-12-02）

| 项 | 内容 |
| --- | --- |
| 范围 | option-a-demo worktree；业务对象页切对象发布数据面（N1/N2/N3）+ 物料预览走 release 数据面（P0-D） |
| 依据 | `docs/discussions/2026-12-02-option-a-implementation-plan.md` §3/§7.2/§8 |
| 边界 | 只改前端；不改后端契约/seed；不碰主工作树、3103/生产 |
| 结论 | 业务对象页已可在 active 1.0 下读出物料 24 / 库存 48 / 供应商 8，无 `INVALID_SEMANTIC_RESPONSE`；物料预览 5/24；1.1 发布与执行读回待 Keel K1/K2 后复验 |

## 1 N1：`ReleaseObjectExplorer`

文件：`frontend/packages/workbench/src/features/data/ReleaseObjectExplorer.tsx`

- 数据源是 `ObjectQueryService.query({objectId: release typeId, mode:'published', version: release.version})`，不再调用语义实例 API。
- 页面级 `releaseVersion` 是唯一数据版本；行数据没有 `model` 字段，不再逐行比较 `page.model`。
- 类型来源：`kernel.activeModel()` 的 `definition.sections.source`，只列有 formal release 且未删除的对象；默认顺序物料 → 库存 → 仓库 → 供应商 → 采购订单主体 → 明细 → BOM。
- 每个类型独立 release 选择；默认 latest formal，切换类型重置分页/过滤；UI 显示「对象发布 v1.0」。
- 属性 eq 过滤、分页 20/50/100、详情抽屉（recordId、canonicalRowId、missingFields、rawValues、provenance、平台状态 revision）。
- 空态区分「过滤条件无匹配」与「release 没有可读取记录」；错误态业务化，技术码进 `<details>`。
- 没有 release 的类型不显示，也不回退语义实例面。

## 2 N2：Page/row 契约与测试

文件：`frontend/packages/workbench/src/contracts/object-query.d.mts`

```ts
interface ReleaseObjectPage {
  typeId; typeName; releaseVersion; activeModelVersion;
  snapshotRevision; page; pageSize; matchingCount; totalRows;
  rows: ObjectQueryRow[]; fields; evidence; limits;
}
```

- `buildReleaseObjectPage` 把 `ObjectQueryResult` 转成页面视图；校验 `objectId/mode/modelVersion` 与所选 release 一致。
- 行无 `model`；`activeModelVersion` 只作定义上下文。
- 测试：`frontend/packages/workbench/tests/release-object-explorer.test.mjs`（6 项）：24/48 切换、无 item.model、过滤无匹配 vs 0 行、身份缺失、错误业务文案、P0-D 预览掩码。
- 更新 `semantic-component-driver.mjs`：补 `useMemo`，自动展开预览包装组件（语义/release 两个子组件）。

## 3 N3：接线

文件：`DataCenterPage.tsx`、`integrations/dsh-workbench/src/client.tsx`

- `DataCenterPage` 新增 `query?: ObjectQueryService`；`objects` 分支优先 `ReleaseObjectExplorer`，深链接（`initialObject`）仍走语义实例页，作为 fallback。
- `client.tsx` 的 `PlatformData` 传入 `currentServices.query`。
- `DataForm` 的「业务对象」入口在 kernel+query 可用时显示（不再要求 semantic）。

## 4 P0-D：物料数据预览

文件：`OntologyObjectDataPreview.tsx`、`client.tsx`

- `OntologyObjectDataPreview` 改为包装器：有 `kernel+query` 时走 `ReleaseObjectDataPreview`，否则保留原 `SemanticObjectDataPreview`。
- release 预览按对象 latest formal release 查询（`mode:'published'`，version=release），pageSize=5；显示「已读取 5 / 共 24 条记录」「对象发布 v1.1」。
- 字段名用 release 字段的 `name`；技术 ID 进折叠；viewer 掩码字段由服务端过滤，前端不重建。
- `PlatformOntology` 的 `dataPreview` 优先传 query/kernel。

## 5 验证

```text
npm run typecheck --prefix integrations/dsh-workbench        # 0 error
node --test frontend/packages/workbench/tests/*.test.mjs     # 771 pass
node scripts/build.mjs --platform                            # bundle OK
```

浏览器（3107，option-a worktree，运行镜像 `sha256:fb299a9c…` / clientSha `8ea4334c…`）实测：

- 业务对象页：物料 24 / 库存 48 / 供应商 8；统计「扫描 24/48/8 行」；无 `INVALID_SEMANTIC_RESPONSE`；release 版本显示 v1.0；类型页签为业务名；表头显示前 8 个字段、详情含全部字段。
- 物料数据预览：`已读取 5 / 共 24 条记录`，走对象发布数据面；不再依赖语义服务。
- 证据：`verification/demo-rehearsal/screens-option-a/01-release-objects-material.jpg`、`02-material-preview-release.jpg`。
- 观察：release 1.0 的「安全库存量」在行数据里为 `null`（前端显示 `—`，`missingFields` 为空），属于来源/冻结数据值问题，不是前端丢弃；请 Keel/Prism 核对 seed 映射。

当前基线是 active 1.0；1.1 发布后的 24/48/8 与执行读回 25 需在 Keel K1/K2 落地后复验（本前端已按 release 契约实现，不依赖 active 版本）。

## 6 边界与待办

- 不做跨页全文搜索/全部类型合并表；类型页签 + release 选择是 v1 取舍。
- 不做 `?revision=2` 平台修订 UI；行上可选展示 `state.revision`。
- 深链接仍属语义实例面；release 页只接受 typeId/release。
- 若后端 release 查询返回无 `modelVersion`，前端按所选 release 校验并报业务错误，不静默接受。
