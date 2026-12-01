# 物料 360 演示 seed 数据包生成器

按 [演示工作区 seed 规格 v1.1.1](../../docs/discussions/2026-12-02-demo-workspace-seed-spec.md) §4 生成确定性数据包。
**只生成文件：不连数据库、不调 API、不发布模型、不碰生产。**

## 产出

运行 `node tools/demo-seed/generate.mjs` 后写入 `demo/seed/`：

| 文件 | 内容 |
| --- | --- |
| `demo-物料360-样例数据-20261202.xlsx` | 7 个 sheet：物料 / 库存情况 / 仓库 / 供应商 / 采购订单主体 / 采购订单明细 / BOM |
| `seed.json` | 7 对象、7 关系、146 实例、216 关系实例、hero 记录、§4.9 canonical businessKey |
| `manifest.json` | 文件 sha256、字节数、计数、生成时间、生成器版本、C1/C2、`seeded: true` |

## 命令

```bash
# 生成（默认写 demo/seed）
node tools/demo-seed/generate.mjs

# 只输出 JSON 摘要
node tools/demo-seed/generate.mjs --json

# 指定输出目录（用于确定性复跑）
node tools/demo-seed/generate.mjs --out <dir>

# 校验：双次生成 sha256、磁盘文件、xlsx 每个单元格、计数、关系端点、公式、manifest、C1/C2
node tools/demo-seed/verify.mjs
node tools/demo-seed/verify.mjs --verbose   # 打印全部 436 项明细
node tools/demo-seed/verify.mjs --dir demo/seed --json
```

退出码：`generate` 失败为 1；`verify` 全过为 0，有失败为 1。

## 当前基线

| 对象 | 实例 | 属性（有源列/模型总数） | canonical businessKey（§4.9） |
| --- | ---: | ---: | --- |
| 物料 | 24 | 9 / 14 | `material_code` |
| 库存情况 | 48 | 12 / 12 | `material_code + warehouse_code + batch_no` |
| 仓库 | 2 | 4 / 5 | `warehouse_code` |
| 供应商 | 8 | 5 / 5 | `supplier_code` |
| 采购订单主体 | 8 | 5 / 5 | `purchase_order_id` |
| 采购订单明细 | 24 | 9 / 9 | `purchase_order_id + purchase_line_id` |
| BOM | 32 | 9 / 9 | `bom_version + parent_material_code + child_material_code` |
| **合计** | **146** | | |

关系实例 216：库存-物料 48、库存-仓库 48、订单-供应商 8、明细-订单 24、明细-物料 24、BOM-父项 32、BOM-子项 32。

本包版本：`packVersion 1.1.0` / `generator 1.1.0` / 规格 `1.1.1`。

sha256（2026-12-02，v1.1.1 重生成；旧包 `769e…` / `8c3a…` 已失效）：

```text
537d9a3835e08911e4be26dac1d86d2a3f24cb19439e1473e8a3b090515c57e0  demo-物料360-样例数据-20261202.xlsx  (97427 B)
c44e1238c1783ee1fd9e879d0169f204b6b72f7498613ff1e119fd11d3da4040  seed.json                             (279040 B)
e77ade0f3111fde25814a3a4c78ead57790aa5de24bb0d3c9fa50b5166bdbcb2  manifest.json                         (4669 B)
```

`manifest.json` 记录前两个文件的 sha256，不记录自身。

## 确定性约定

- 不使用 `Math.random`、`Date.now`、本地时区；生成时间固定为 `2026-12-02T00:00:00+08:00`（manifest 标注 `fixed-pack-timestamp`）。
- xlsx 为最小 OOXML + ZIP store，ZIP 内时间戳固定为 2026-12-02 00:00:00。
- 同一 Node 版本、同一源码两次生成字节一致；`verify.mjs` 会做两次内存生成比对，并校验磁盘文件未被手改。
- 日期统一写 ISO-8601 文本 `YYYY-MM-DD`，不写 Excel 序列号。

## 与入库脚本的衔接（§4.9）

- 每个实例同时有：
  - `objectId`：包内确定性 ID（如 `demo-material-MAT-1001`），**只作包内引用**；
  - `businessKey`：人工可读业务键（如 `MAT-1001`）；
  - `canonicalBusinessKey`：§4.9 规范形式，加载器以它查找/创建 kernel ID；
  - `businessKeyHash`：canonical 的 sha256；
  - `businessKeyParts`：有序键值对，便于核对与排错。
- 规范形式：`{objectTypeId}|{key1}={value1}|{key2}={value2}`，值做 trim + NFKC + uppercase，`|`/`=` 在值中 URL 编码。示例：

  ```text
  object-poc-material|material_code=MAT-1001
  object-poc-inventory|material_code=MAT-1001|warehouse_code=WH-SH-01|batch_no=B20261201
  object-poc-purchase-order-line|purchase_order_id=PO-2026-1201|purchase_line_id=POL-2026-1201-01
  object-poc-bom|bom_version=1.0|parent_material_code=MAT-3001|child_material_code=MAT-2001
  ```

- 加载器必须写 `demo/seed/id-map.json`：seedObjectId → kernelObjectId、businessKeyHash；关系端点先经 id-map 解析再 `putRelation`。同一 canonical businessKey 重跑必须返回同一 kernel ID。
- 关系实例的 `from` / `to` 已指向 seed objectId，`joinKey` 是业务键；seeder 需先落实例、再按业务键解析端点。
- xlsx 只含**有源列**的属性：物料 14 个属性中 5 个（最小包装量、关键物料、长周期物料、替代料编号、装配报废）按规格“其余列留空，不伪造”不生成；仓库的“字段1（待确认）”同样不生成。
- 仓库对象没有名称属性；`seed.json` 里 `label`（上海中心仓/苏州线边仓）只是元数据，不写入对象属性。

## 规格勘误（v1.1.1 已接受）

1. **C1 仓库编码**：hero 表原写 `INV-0003` / `INV-0004` 在 `WH-SH-02`，但 §4.2 只定义 2 个仓库，且 48 = 24×2。两条记录落 `WH-SH-01`；`seed.json.specCorrections` 与 manifest 记录 C1，实例数据中无 `WH-SH-02`。
2. **C2 PO-2026-1201 状态**：v1.1.1 定为「部分到货」，与已收 200 / 20 一致；旧包因此失效，本包为重新生成版本。manifest `specCorrections` 含 C2，Seal S0 守卫可直接检查。
3. **BOM 关系名称**：规格写“BOM 父项物料/子项物料”，内核名称无空格（“BOM父项物料”）；ID 与端点一致，展示名以内核为准。

## 已验证 / 未验证

- 已验证：openpyxl 与 LibreOffice headless 均能打开 7 sheet / 146 行；`verify.mjs` **436 项全 PASS**（含逐单元格、端点、公式、双次生成、跨目录复跑、C1/C2、canonical businessKey/hash）。
- 未验证：实际导入平台、映射执行、发布、`id-map.json` 写入；本工具不负责，也未执行。
