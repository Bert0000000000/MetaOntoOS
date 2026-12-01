# Demo 可见 UI 批 1.5 修复记录（2026-12-02）

| 项 | 内容 |
| --- | --- |
| 范围 | demo 前端（数据中心业务对象/数据目录、应用中心 403 呈现），不改后端、seed、3103/生产 |
| 输入 | Prism v2 复演 P1：业务对象默认 BOM + 原始属性 ID；数据目录 7 资产“未登记”；buyer/viewer 403 技术码 |
| 结论 | 三项前端可修项已修；默认 BOM 的前端兜底已做，后端排序仍以 Keel 方案为准 |

## 1 改动

### 1.1 业务对象表头业务名

文件：`frontend/packages/workbench/src/features/data/SemanticDataExplorer.tsx`

- 新增 `friendlyTypeName(id)`：对象类型标识转业务名（`object-poc-material`→物料、`object-poc-purchase-order-line`→采购订单明细…），未命中时去掉 `object-`/`poc-` 前缀并转空格。
- 表头优先级：已发布内核定义里的属性名（`currentLineage.value.properties[].name`）→ `fieldLabel` 常见后缀回退 → 原始字段名。
- 类型筛选按钮也改用业务名；原始 ID 只保留在 `title` 提示与详情技术区。
- 未改动语义服务契约：属性 `label` 与类型显示名仍应进契约（见 §3）。

### 1.2 默认首屏不是 BOM（前端兜底）

文件：`SemanticDataExplorer.tsx`

- 新增 `preferredObjectType(ids)`：在 ≥2 个对象类型且用户尚未显式选择时，按「物料 → 库存情况 → 仓库 → 供应商 → 采购订单主体 → 非 BOM」顺序选默认类型，并写入首次查询。
- 用户点「全部类型」后不会再被自动覆盖；每个模型只应用一次。
- 这是前端兜底；**后端目录排序/默认对象仍是更正确的落点**，Keel 若已做后端排序，本逻辑会自动让位于同一业务对象，不冲突。

### 1.3 数据目录「未登记」文案

文件：`frontend/packages/workbench/src/features/data/DataPage.tsx`

- 无 mapping coverage 时显示「尚未建立业务映射」（不再是「未登记」），`title` 说明「这只影响关联状态，不代表数据不可用」。
- 目录说明改为「显示这份数据是否已建立业务对象映射与检查问题。尚未建立映射是正常状态…」。
- 不伪造已登记：只有 coverage 返回 committed 才显示「已关联」。

### 1.4 403 技术码收进详情

文件：`AppPage.tsx`、`application.css`

- `CapabilityNotice` 新增 `collapseCode?: boolean`：默认仍显示技术码（便于诊断），列表 403 时传 `true`，技术码进入 `<details>技术详情</details>`，默认只显示业务文案。
- `ProposalDetail` 的错误从「message + 裸 code」改为「业务 message + 技术详情折叠」。
- buyer 应用中心 403 现在是「当前身份没有查看应用中心的权限。」+ 可展开技术详情；不再首屏露 `APPLICATION_WRITE_FORBIDDEN`。

## 2 验证

```text
npm run typecheck --prefix integrations/dsh-workbench        # 0 error
node --test frontend/packages/workbench/tests/*.test.mjs     # 765 pass（含新增 3 项批 1.5 回归）
```

新增 `frontend/packages/workbench/tests/batch15-visible-fixes.test.mjs`：

1. 403 列表 notice 的技术码在 details 内，非 403 仍可见；
2. 7 类型目录首查 `object-poc-material`，首屏表头是「编码/名称/类型」，无 `property-poc-*`；
3. `preferredObjectType` / `friendlyTypeName` 不依赖目录顺序。

更新：`data-page.test.mjs`（新文案）、`semantic-components.test.mjs`（业务表头）。

截图（demo 栈 3107，运行镜像 `sha256:4870559c…`）：

- [数据目录：尚未建立业务映射](<D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/verification/demo-rehearsal/screens-batch15/01-data-catalog-unmapped.jpg>)
- [业务对象：默认物料、业务表头与业务记录键](<D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/verification/demo-rehearsal/screens-batch15/02-business-objects-material.jpg>)
- 数据目录：说明句与 7 行「业务关联」均为「尚未建立业务映射」，静态「数据 · 可查看」仍保留，不伪造已关联；
- 业务对象：默认选中「物料」，类型页签显示「物料 / 库存情况 / 仓库 / 供应商 / 采购订单主体 / 采购订单明细 / BOM」；表头「物料编码 / 物料名称 / 物料类型」，首列 `MAT-3004…`，类型列「物料 · 修订 1」；技术 ID 只在按钮 `title` 中；
- 属性来源映射面板也不再显示 `property-poc-*`（保留在 `title`）。

## 3 契约缺口（未硬改）

| # | 缺口 | 建议 |
| --- | --- | --- |
| C1 | 属性/对象缺业务 `label` | 语义契约给 `properties[].label`、类型 `displayName`；前端优先使用，回退逻辑只作兜底 |
| C2 | 语义目录没有类型显示名/业务排序 | `SemanticCatalogModel.objectTypes[]` 增加 `name`/`displayOrder`；后端决定默认对象 |
| C3 | 提案列表无记录键/发起人/before-after | 列表接口补摘要字段，替代逐卡 `read` |
| C4 | 账号会话无 ontology 写能力 | `capabilities.ontologyWrite`，替换 `demo-viewer` 临时名单 |

## 4 运行态

- demo 运行镜像已重建为 `metaontoos-personal-dsh:0.2.3-alpha.2`（imageId `sha256:99408cde…`，clientSha `38618845…`），通过 `dsh-update` 应用到当前账号；3107 现在包含批 1.5 前端。
- 本轮仍只改前端；后续再改工作台前端需按同一路径重建镜像，否则 3107 仍旧前端。
- 未改模型 digest、未改共享配置、未动 3103/生产。
