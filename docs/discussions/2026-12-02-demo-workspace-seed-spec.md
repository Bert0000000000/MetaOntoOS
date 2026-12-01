# 演示工作区 + demo seed/reset 可执行规格（物料 360 主线 · v1.1.3）

| 项目 | 内容 |
| --- | --- |
| 规格版本 | 1.1.3（2026-12-02） |
| 作者 | Prism（产品经理） |
| 状态 | **规格，未实现、未造数、未改代码、未做生产操作** |
| 主线 | 物料 360（库存健康作数据幕，供应商合规放路线图） |
| 对外品牌 | **待定**：当前界面为 HuntianOS，项目/合同口径为 MetaOntoOS；演示前由用户拍板，本文不写死 |
| 目标 | 客户在腾讯云看到：一个干净工作区、一个固定 active 版本、一套可讲通的业务数据、可一键回到基线 |
| 依据 | `docs/discussions/2026-12-02-product-audit-ontology-platform.md`、`docs/discussions/2026-12-02-technical-remediation-plan.md`、本地 3103 只读走查、`backend/src/config.ts` 与 `backend/src/shared/repository.ts` 代码口径 |

> **v1.1.3 provider 参数口径（2026-12-02）**：
> - **动作参数只保留 platform-origin 的写值**：`newAvailableQty`、`newSafetyStockQty`、`newGrade`；分别绑 `property-poc-inv-available`、`property-poc-material-safety-stock`、`property-poc-supplier-grade`（模板已设为 `origin=platform`）。
> - **记录/对象标识改为提案 filters**：`inventoryRecordId`、`materialCode`、`supplierCode` 是 `origin=source`，只用于定位行，不进 action params；filters 不写入，params 才写入。
> - **模型 `sources` 必须补 7 个资产的 `assetRef` / `dataset` / `sha` pin**（§4.4.1）；缺 pin 或 sha/行数不匹配会触发 `DATA_INCOMPLETE`，1.0 不得发布。
> - **知识每篇 1 chunk 是演示接受偏差**：600–900 字正文按 800 字切片只能 1–2 chunks；3 篇 ≥3 chunks 即通过，不再要求 9–15。
>
> **v1.1.2 动作参数口径（2026-12-02，v1.1.3 已按 provider 硬约束修正）**：
> - **库存调整（v1.1.2 口径，v1.1.3 已修正）**：写值参数 `newAvailableQty`（number，必填，`property-poc-inv-available`）；`inventoryRecordId` 改为提案 filter（v1.1.3），不再进动作参数；`reason` 为应用级备注。
> - **物料安全库存（v1.1.2 口径，v1.1.3 已修正）**：写值参数 `newSafetyStockQty`（number，必填，`property-poc-material-safety-stock`）；`materialCode` 改为提案 filter；`reason` 同上。
> - **供应商**：本轮**复用 `grade`**，动作/应用改名为“供应商等级变更”；参数 `supplierCode` + `newGrade`；不新增 `status` 属性。真正的准入/暂停/退出生命周期放路线图。
> - **S8 最小集合**：5 身份 / 2 组 / 3 知识 / 3 提案的业务含义见 §4.10。
> - **PO-2026-1201 话术**：状态是「部分到货」，讲“已下达、已收 200/500、未交 300”，不要说“尚未到货”。
>
> **v1.1.1 勘误（2026-12-02，seed 包对齐）**：
> - **C1 接受 Vector 修正**：`INV-0003` / `INV-0004` 统一落 `WH-SH-01`（原 hero 表误写 `WH-SH-02`）；2 仓库 / 48 库存 / 216 关系不变。
> - **C2 决定（已落地）**：`PO-2026-1201` 状态改为「部分到货」，与示例行已收 200 一致；Vector 已在 02:21 重生成 v1.1.0 包（xlsx `537d9a38…`、seed `c44e1238…`、manifest `e77ade0f…`），Keel 必须按新 manifest 校验，旧包作废。
> - **C3 补 businessKey 映射**：seed 包内 objectId 只作包内引用，入库必须按 §4.9 映射 kernel ID，不得把包内 ID 当内核 ID。
>
> **v1.1 变更（2026-12-02）**：① 已发布应用从 2 个补到 **3 个**（新增供应商应用；v1.1.2 定为“等级变更”），满足 `demo-gate` CONSIST-C5；② 演示拆为 **“模型定义幕 1.0→1.1” + “实例数据幕”**，不再把实例值变更当模型版本变更；③ 对外品牌标为待定；④ 更新 30 分钟两幕脚本与验收标准。

---

## 0 结论与三条硬约束

1. **不能靠“把 active 切到 23.1”解决演示**：本地 active `snapshot-5` 的模型定义里 `bindings=0`、`actions=0`、`flows=0`；数据在 `auto-23` 草稿链、语义服务固定 `local-ontology@23.1`。演示必须重建一个“对象 + 关系 + 属性 + 绑定 + 动作 + 正式版本 + 实例 + 服务 + 应用 + 知识 + 身份”都在同一版本上的基线。
2. **当前不支持在运行中的实例里新建 workspace**：`workspaceId` 是进程级运行配置（`backend/src/config.ts:75`），所有仓储按 `config.workspaceId` 过滤；代码里没有“创建 workspace”的产品入口。所谓“新 workspace/租户”，**必须是一个独立 demo 部署**（独立进程 + 独立数据库/图库/桶 + 独立 workspaceId），不是在现有实例里插一行。
3. **演示环境必须可一键回到基线**：seed 不是“一次性手工造数”，而是“基线快照 + 幂等重放 + verify 清单”。没有 reset 和 verify 的 seed 不算交付。

---

## 1 现状事实（本轮已验证，作为设计输入）

| 事实 | 证据 | 影响 |
| --- | --- | --- |
| 本地 active 模型 `local-ontology · snapshot-5`，revision 6，34 对象 / 39 关系 | `GET /metaontoos-platform/ontology-kernel-api/models/active`，本轮 200 | 可作为模型骨架，但不能直接当演示基线 |
| active 定义 `bindings=0`、`actions=0`、`flows=0`；`sections.releases` 仅 5 条（3 条 formal） | 同上，`sections.source` 实际内容 | 直接切 active 会导致业务对象 0 条、应用无动作 |
| 草稿 `auto-23`（revision 28）有 41 对象 / 38 关系 / 40 bindings / 1 action / 1 flow | `GET /metaontoos-platform/ontology-api/modeling/registration-context` | 可作为“绑定/动作形状”的参考，但含测试对象，不能整体复制 |
| 语义物料服务固定 `local-ontology@23.1`，实测 135 行 | `GET /metaontoos-platform/data-api/services/f20b2cd6…`，调用 10 行/共 135 行 | 证明数据存在，但版本与 active 错位 |
| 业务对象默认 1,224 条中大量 `TARGET-R7BIG…` / `FILLER-R7BIG…` / `ZZ-VERIFY` | 本地 3103 数据中心 → 业务对象 | 演示环境必须与 QA 数据隔离 |
| 共享配置 18 个成员（17 个 `C8 …@example.test`）、1 个 `ZZ-BLACKBOX-用户组`；执行策略确认组指向该测试组 | `GET /metaontoos-platform/shared-api/state` | 演示身份必须新建，不能复用测试组 |
| 数据服务 15 个，约 13 个停用/测试命名 | `GET /metaontoos-platform/data-api/services` | 演示只保留 3 个业务服务 |
| `workspaceId` 进程级；各仓储按 `config.workspaceId` 过滤；无 `createWorkspace` 产品入口 | `backend/src/config.ts:75`、`backend/src/shared/repository.ts:27`、代码检索 | “新 workspace” = 独立 demo 部署 |

> 级别说明：以上“事实”均为本轮只读观察或代码口径；**未执行** seed、发布、映射、应用执行。

---

## 2 演示工作区隔离方案

### 2.1 方案 A（推荐）：独立 demo 栈

| 项 | 生产/验收 | demo | 隔离要求 |
| --- | --- | --- | --- |
| 进程/端口 | 生产 443 / 本地 3103 | 独立后端进程 + 独立前端入口（本地 3107/3108；腾讯云 `demo.` 或独立端口） | 独立配置、独立日志、独立 PID |
| workspaceId | `local-ontology` / 生产现有值 | `demo-ontology` | 进程级固定，不能与生产共用 |
| PostgreSQL | 生产库/本地库 | 独立数据库 `metaontoos_demo`（同一 PG 集群可，独立 database） | 独立库名/角色/密码；不复用生产连接串 |
| Neo4j | 生产实例 | **优先独立 Neo4j 实例/volume**；若共用，`ontologyKernel.namespace: "demo"` | Community 无多库；共用时必须验证 namespace 隔离，否则不允许 |
| 对象存储 | 生产 bucket | 独立 bucket `metaontoos-demo` 或独立前缀 | 不放生产对象 |
| 身份 | 生产账号 | 独立 5 个 demo 账号（GoTrue 可共用，账号按 workspace 记录隔离） | 不复用生产管理员；reset 可清理 demo 账号/会话 |
| 配置 | 生产 `backend-config.json` | `D:/Hermes/Runtime/MetaOntoOS/demo/backend-config.json` | 私有 0600；不提交仓库 |
| 网络 | 生产域名 | 独立 demo 域名/端口 | demo 进程不持有生产凭据 |

**理由**：这是当前代码唯一真实支持的“workspace 级隔离”；也避免 reset 误伤开发/验收数据。腾讯云上多一个后端 + 一个 PG database + 一个 Neo4j 实例/volume + 一个 bucket，资源成本可接受；比“改生产工作区”安全。

### 2.2 方案 B（ deadline 兜底）：专用演示环境改造现有生产

- 适用：用户明确“腾讯云这套只用于演示，不承载真实生产”，且书面确认可覆盖现有数据。
- 前置：全量备份（PG + Neo4j + MinIO）→ 冻结 → 清空/归档现有工作区 → 按本规格 seed → 验收。
- 禁止：在未备份、未确认的情况下直接清理生产；禁止把 demo seed 指向 `local-ontology` 生产工作区。
- 风险：生产数据不可回退、现有账号/审计被替换；必须单独维护窗口。

### 2.3 明确不做

- 不在现有 3103 实例里“新建一个 workspace 行”来假装隔离；当前没有这个能力。
- 不把 `C8`/`ZZ-BLACKBOX`/`R7BIG` 数据“改名”后继续用；必须新建 demo 数据。
- 不让 demo 栈读取生产数据库、Neo4j、MinIO 或生产管理员凭据。
- 不为演示修改生产 active 指针、直接写 Cypher/SQL 或复制生产快照。

---

## 3 固定 active 版本与发布策略

### 3.1 目标状态

| 项 | 目标值 |
| --- | --- |
| modelId | `demo-ontology` |
| active version | `1.0`（演示基线；现场演示发布时升到 `1.1`） |
| active revision | 由 seed 生成并写入 manifest；不手写 |
| 对象数 | 7 |
| 关系数 | 7 |
| 正式对象版本 | 7 个对象各 `1.0`，`publication: "formal"`、`simulated: false` |
| 消费者可读 | 数据中心业务对象 / 数据预览 / 数据服务 / 应用中心读同一 active `1.0` |

### 3.2 基线构造方式（必须遵守）

1. 以当前 active `snapshot-5` 的 7 个目标对象定义为骨架，**删除**所有演示外对象/关系（含 4 个演示设备、Excel 演示对象、ZZ-VERIFY、engine_* 等）。
2. 以草稿 `auto-23` 的 `bindings` 形状为参考，重新绑定到 demo 数据资产；**不复制**旧 binding ID。
3. 写入 3 个动作、3 个流程、7 条正式 release 日志、3–5 条语义定义；`sections.source` 保留完整分区。
4. 通过 `saveModel` 保存为 demo draft → `checkModel` → `publishModel` 切 active。**不允许**直接改 Neo4j active 指针。
5. release 日志作为基线 fixture 写入 `sections.releases` 与 `sections.source.releases`，字段：`objectId`、`objectName`、`objectKey`、`version:"1.0"`、`publication:"formal"`、`simulated:false`、`publishedAt`、`publishedBy:"demo-seed"`、`note:"演示基线"`、`snapshot`、`snapshotDigest`。
6. manifest 标记 `"seeded": true`；演示话术明确“这是预置基线，现场模型定义幕会走正常对象发布流程升到 1.1，实例数据幕不产生模型版本”。

> 若 Atlas/Keel 认为基线不应写 release fixture，则改用 `publishObjectRelease` 逐个发布 7 个对象；代价是 active 会经历 7 个中间快照。**二选一，由技术负责人定；不允许直接改 active 指针。**

### 3.3 现场演示：两幕（v1.1）

**第一幕：模型定义幕（active 1.0 → 1.1）**

- 只改 `物料` 对象定义：新增可选属性「补货策略」`property-poc-material-replenish-batch`（string，枚举：按需 / 定量 / 定期），不修改实例值。
- 走正常路径：新建版本 → 保存草稿 → 发布校验 → **发布对象版本** → 版本对比 / 影响分析。
- 结果：active 从 `1.0` 升到 `1.1`；物料对象正式版本 `1.1`；其他对象版本不变；实例数据不变。
- 影响分析应显示 2 个业务消费者：`演示·物料主数据` 数据服务、`演示·物料安全库存变更` 应用。

**第二幕：实例数据幕（不产生模型版本）**

- 用 `demo-app-inventory` 发起库存调整：`INV-0003` 可用量 20 → 25，路径为发起 → 人工确认 → 执行 → 读回。
- 结果：active 仍为 `1.1`；库存实例数量仍为 48；`INV-0003.available_qty` 从 20 变 25；回执含对象 ID、对象修订、操作人、时间。
- 讲解口径：**模型版本**与**实例数据**是两条线；只有对象定义变更才产生 1.1；业务数据变更只产生对象修订，不产生模型版本。
- 演示后 reset 回 `1.0` 基线；若现场已发布 1.1，reset 目标仍是 seed baseline。

> 原 v1.0 写的“安全库存 500→520”是实例值变更，**不会**产生模型 1.1，已移除。

---

## 4 demo seed 最小集合

### 4.1 对象与关系（7 + 7）

| 对象 ID | 名称 | 属性数 | 业务含义 |
| --- | --- | ---: | --- |
| `object-poc-material` | 物料 | 14 | 物料主数据；区分原材料/半成品/成品，承载安全库存、提前期 |
| `object-poc-inventory` | 库存情况 | 12 | 物料在仓库/批次的库存量、冻结、分配、在途、可用 |
| `object-poc-warehouse` | 仓库 | 5 | 仓库主数据；是否允许负库存、货位管理 |
| `object-poc-supplier` | 供应商 | 5 | 供应商等级、交付准时率、战略标记 |
| `object-poc-purchase-order` | 采购订单主体 | 5 | 采购订单头；供应商、状态、承诺到货 |
| `object-poc-purchase-order-line` | 采购订单明细 | 9 | 订单行；物料、订购/已收/未交、延误风险 |
| `object-poc-bom` | BOM | 9 | 父项/子项物料、单台用量、生效/失效 |

| 关系 ID | 名称 | 起点 → 终点 | 演示用途 |
| --- | --- | --- | --- |
| `relation-poc-inventory-material` | 库存情况对应物料 | 库存 → 物料 | 物料 360 的库存入口 |
| `relation-poc-inventory-warehouse` | 库存情况对应仓库 | 库存 → 仓库 | 库存按仓库展开 |
| `relation-poc-purchase-order-supplier` | 采购订单对应供应商 | 采购订单 → 供应商 | 供应商交付 |
| `relation-poc-purchase-order-line-order` | 采购订单明细所属采购订单 | 采购明细 → 采购订单 | 订单行下钻 |
| `relation-poc-purchase-order-line-material` | 采购订单明细对应物料 | 采购明细 → 物料 | 物料在途/未交 |
| `relation-poc-bom-parent-material` | BOM 父项物料 | BOM → 物料 | 成品用料 |
| `relation-poc-bom-child-material` | BOM 子项物料 | BOM → 物料 | 物料被哪些成品使用 |

### 4.2 实例记录族（共 146 条）

| 对象 | 条数 | 生成规则 / 业务含义 |
| --- | ---: | --- |
| 物料 | 24 | 8 原材料 `MAT-1001..1008`（采购件）+ 8 半成品 `MAT-2001..2008`（自制件）+ 8 成品 `MAT-3001..3008`（销售件） |
| 库存 | 48 | 24 物料 × 2 仓库（`WH-SH-01` 上海中心仓、`WH-SZ-01` 苏州线边仓），每物料每仓 1 个批次 |
| 仓库 | 2 | 上海中心仓、苏州线边仓 |
| 供应商 | 8 | `SUP-001..008`，覆盖金属/密封/轴承/线束/紧固件/电机/控制器/机加 |
| 采购订单 | 8 | `PO-2026-1201..1208`，一供应商一单，状态覆盖已下达/部分到货/已到货 |
| 采购订单明细 | 24 | 每单 3 行，覆盖原材料/半成品，含未交与延误风险 |
| BOM | 32 | 8 个成品 × 4 个组件（父项=成品，子项=原材料/半成品） |

**关系实例**：库存-物料 48、库存-仓库 48、采购订单-供应商 8、采购明细-订单 24、采购明细-物料 24、BOM-父项 32、BOM-子项 32，共 216 条。

### 4.3 关键主数据（hero records）

> 其余记录按 4.2 规则派生；命名、编码、日期必须确定性，不能随机。

| 物料编码 | 名称 | 类型 | 单位 | 制造提前期 | 采购提前期 | 安全库存 | 最小批量 | 质量等级 |
| --- | --- | --- | --- | ---: | ---: | ---: | ---: | --- |
| MAT-1001 | 6061 铝合金棒 | 原材料 | KG | 0 | 30 | 500 | 100 | A |
| MAT-1002 | 304 不锈钢板 | 原材料 | KG | 0 | 25 | 300 | 100 | A |
| MAT-1003 | 丁腈密封圈 | 原材料 | PC | 0 | 15 | 1000 | 500 | B |
| MAT-1004 | 深沟球轴承 6205 | 原材料 | PC | 0 | 20 | 600 | 200 | A |
| MAT-1005 | 伺服电机 | 原材料 | PC | 0 | 45 | 80 | 20 | A |
| MAT-2001 | 电机壳体 | 半成品 | PC | 12 | 0 | 60 | 30 | A |
| MAT-2002 | 精密齿轮轴 | 半成品 | PC | 15 | 0 | 40 | 20 | A |
| MAT-3001 | 伺服电机总成 | 成品 | PC | 3 | 0 | 40 | 10 | A |
| MAT-3002 | 减速器总成 | 成品 | PC | 4 | 0 | 25 | 8 | A |

| 库存记录 | 物料 | 仓库 | 批次 | 总量 | 冻结 | 已分配 | 在途 | 可用 | 批次状态 |
| --- | --- | --- | --- | ---: | ---: | ---: | ---: | ---: | --- |
| INV-0001 | MAT-1001 | WH-SH-01 | B20261201 | 800 | 0 | 200 | 100 | 700 | 合格 |
| INV-0002 | MAT-2001 | WH-SH-01 | B20261201 | 120 | 10 | 30 | 20 | 100 | 合格 |
| INV-0003 | MAT-3001 | WH-SH-01 | B20261202 | 35 | 5 | 10 | 0 | 20 | 合格 |
| INV-0004 | MAT-3002 | WH-SH-01 | B20261202 | 18 | 0 | 8 | 0 | 10 | 合格 |
| INV-0005 | MAT-1004 | WH-SZ-01 | B20261130 | 240 | 0 | 40 | 60 | 260 | 合格 |
| INV-0006 | MAT-1003 | WH-SZ-01 | B20261128 | 1200 | 100 | 300 | 0 | 800 | 合格 |

**业务含义**：`INV-0003` / `INV-0004` 的可用库存低于安全库存，是“库存健康”演示的缺口样本；`INV-0001` 是健康样本；`INV-0005` 展示在途 + 已分配对可用量的影响。

| 供应商编码 | 名称 | 等级 | 交付准时率 | 战略供应商 |
| --- | --- | --- | ---: | --- |
| SUP-001 | 华擎精密机械 | A | 98.5 | 是 |
| SUP-002 | 恒力金属材料 | B | 92.0 | 否 |
| SUP-003 | 东辰密封科技 | A | 96.8 | 是 |
| SUP-004 | 精工轴承 | A | 97.2 | 是 |
| SUP-005 | 蓝海线束 | B | 90.5 | 否 |
| SUP-006 | 瑞达紧固件 | C | 85.0 | 否 |
| SUP-007 | 鸿运电机 | B | 93.6 | 否 |
| SUP-008 | 博世控制器 | A | 99.0 | 是 |

| 采购订单 | 供应商 | 状态 | 下单日期 | 承诺到货 |
| --- | --- | --- | --- | --- |
| PO-2026-1201 | SUP-001 | 部分到货 | 2026-11-28 | 2026-12-05 |
| PO-2026-1202 | SUP-002 | 部分到货 | 2026-11-27 | 2026-12-03 |
| PO-2026-1203 | SUP-003 | 已下达 | 2026-11-29 | 2026-12-06 |
| PO-2026-1204 | SUP-004 | 已到货 | 2026-11-20 | 2026-11-30 |
| PO-2026-1205 | SUP-005 | 已下达 | 2026-11-30 | 2026-12-08 |
| PO-2026-1206 | SUP-006 | 部分到货 | 2026-11-26 | 2026-12-02 |
| PO-2026-1207 | SUP-007 | 已下达 | 2026-12-01 | 2026-12-09 |
| PO-2026-1208 | SUP-008 | 已下达 | 2026-12-01 | 2026-12-10 |

**订单行示例**：`PO-2026-1201` 三行：MAT-1001 订购 500 / 已收 200 / 未交 300（延误风险=是）；MAT-2001 订购 60 / 已收 20 / 未交 40；MAT-1004 订购 600 / 已收 0 / 未交 600。其余订单按同规则生成。

### 4.4 数据源绑定（1 个工作簿，7 个 sheet）

- 文件：`demo/seed/demo-物料360-样例数据-20261202.xlsx`，sha256 写入 manifest。
- sheet 名与对象同名：`物料`、`库存情况`、`仓库`、`供应商`、`采购订单主体`、`采购订单明细`、`BOM`。
- 每个 sheet 首行为中文列名；导入后生成 7 个资产，资产名=sheet 名；**不允许**出现同名 CSV/重复资产。
- 绑定用现有属性 ID；关键映射如下（其余列留空，不伪造）：

| sheet | 源列 → 属性 ID |
| --- | --- |
| 物料 | 物料编码→`property-poc-material-code`；物料名称→`property-poc-material-name`；物料类型→`property-poc-material-type`；基本计量单位→`property-poc-material-base-unit`；制造提前期(D)→`property-poc-material-mfg-lead-time`；采购提前期(D)→`property-poc-material-pur-lead-time`；安全库存量→`property-poc-material-safety-stock`；最小起订/生产批量→`property-poc-material-min-order-batch`；质量等级→`property-poc-material-quality-grade` |
| 库存情况 | 库存记录标识→`property-poc-inv-id`；物料编码→`property-poc-inv-material`；仓库编码→`property-poc-inv-warehouse`；库存总数量→`property-poc-inv-total`；冻结量→`property-poc-inv-frozen`；已分配量→`property-poc-inv-allocated`；在途量→`property-poc-inv-transit`；可用库存→`property-poc-inv-available`；批次号→`property-poc-inv-batch`；批次状态→`property-poc-inv-batch-status`；库存时间点→`property-poc-inv-timepoint`；最后同步时间→`property-poc-inv-sync` |
| 仓库 | 仓库编码→`property-poc-warehouse-code`；启用状态→`property-poc-warehouse-status`；是否允许负库存→`property-poc-warehouse-negative`；是否启用货位管理→`property-poc-warehouse-bin-mgmt` |
| 供应商 | 供应商编码→`property-poc-supplier-code`；供应商名称→`property-poc-supplier-name`；等级→`property-poc-supplier-grade`；交付准时率→`property-poc-supplier-otd`；是否战略供应商→`property-poc-supplier-strategic` |
| 采购订单主体 | 采购订单标识→`property-poc-poh-id`；供应商编码→`property-poc-poh-supplier`；采购状态→`property-poc-poh-status`；下单日期→`property-poc-poh-order-date`；承诺到货日期→`property-poc-poh-promised` |
| 采购订单明细 | 采购明细标识→`property-poc-pol-id`；采购订单标识→`property-poc-pol-order`；物料编码→`property-poc-pol-material`；订购数量→`property-poc-pol-ordered`；已收数量→`property-poc-pol-received`；未交数量→`property-poc-pol-open`；承诺到货日期→`property-poc-pol-promised`；预计到货日期→`property-poc-pol-expected`；延误风险标记→`property-poc-pol-delay` |
| BOM | BOM 版本→`property-poc-bom-version`；父项物料编码→`property-poc-bom-parent`；子项物料编码→`property-poc-bom-child`；单台用量→`property-poc-bom-qty`；工艺定额→`property-poc-bom-process-quota`；制造工时→`property-poc-bom-hours`；生效日期→`property-poc-bom-effective`；失效日期→`property-poc-bom-expiry`；工程变更通知编号→`property-poc-bom-ecn` |

**关系实例生成**：优先走数据映射的关系映射；若当前版本不支持，使用内核 `putRelation` 命令按上述 join key 生成，**禁止**直接写 Cypher。join key：物料编码、仓库编码、供应商编码、采购订单标识、父/子物料编码。

### 4.4.1 模型 `sources` 的资产 pin（v1.1.3 必填）

**问题**：模板当前 `sections.source.sources` 只有 `sheet`/字段声明，没有指向已导入资产的 `assetRef` / `dataset` / `sha`。应用 provider 在解析提案来源时无法把模型 source 落到实际资产行集，返回 `422 DATA_INCOMPLETE`（“来源不完整，无法确认完整行集”）。这不是身份键 `required` 问题。

**要求**：模型顶层 `sections.source.sources` 保留一个 source `demo-source-物料360`，7 个 entity 每个必须包含：

| 字段 | 值/格式 | 说明 |
| --- | --- | --- |
| `assetRef` | `demo-物料360-20261202.xlsx#<sheet>` | **确定性逻辑 ref**，不用服务端资产 UUID；同一包 sha 下固定 |
| `dataset` | `demo-物料360/<sheet>` | 逻辑数据集名，用于 provider 解析 |
| `sha` | `537d9a3835e08911e4be26dac1d86d2a3f24cb19439e1473e8a3b090515c57e0` | 工作簿 sha256；7 个 sheet 共用 |
| `rows` | 见下表 | 行集完整性校验；与 manifest 计数一致 |
| `binding` | `file` | 绑定类型 |
| `keyField` | 见下表 | 该 sheet 的业务键列名 |

| sheet | assetRef | dataset | rows | keyField |
| --- | --- | --- | ---: | --- |
| 物料 | `demo-物料360-20261202.xlsx#物料` | `demo-物料360/物料` | 24 | 物料编码 |
| 库存情况 | `demo-物料360-20261202.xlsx#库存情况` | `demo-物料360/库存情况` | 48 | 库存记录标识 |
| 仓库 | `demo-物料360-20261202.xlsx#仓库` | `demo-物料360/仓库` | 2 | 仓库编码 |
| 供应商 | `demo-物料360-20261202.xlsx#供应商` | `demo-物料360/供应商` | 8 | 供应商编码 |
| 采购订单主体 | `demo-物料360-20261202.xlsx#采购订单主体` | `demo-物料360/采购订单主体` | 8 | 采购订单标识 |
| 采购订单明细 | `demo-物料360-20261202.xlsx#采购订单明细` | `demo-物料360/采购订单明细` | 24 | 采购明细标识 |
| BOM | `demo-物料360-20261202.xlsx#BOM` | `demo-物料360/BOM` | 32 | BOM 版本+父项物料编码+子项物料编码 |

- 对象级 `sources`（若模板为每个对象维护）必须引用 `sourceId: "demo-source-物料360"` + 对应 `assetRef`；**不写服务端 assetId**。
- 加载器导入后按 `(sha, sheet)` 解析实际资产 ID；模型 digest 只依赖 `assetRef`/`sha`/`rows`，不依赖导入时生成的 UUID。
- 生成 `demo/seed/asset-pins.json`（`assetRef -> assetId/dataset/sha/rows/sheet`）；应用 provider 通过它解析来源。**若当前 provider 不读取该表，这是后端能力缺口，需要先报告**，不能只改模板就宣称 `DATA_INCOMPLETE` 已修。
- 缺 `assetRef`/`dataset`/`sha`、sha 不匹配、rows 不匹配，任一情况都视为 `DATA_INCOMPLETE`，**1.0 不得发布**；先在 dry-run 输出缺失清单。
- 这条 pin 是应用提案读取完整行集的前置；不补 pin 时，3 条提案会一直 422，不是提案脚本问题。

### 4.5 数据服务（3 个）

| 服务名 | 来源 | 列（属性 ID） | 上限 | 说明 |
| --- | --- | --- | ---: | --- |
| 演示·物料主数据 | 语义对象 `object-poc-material` @ `1.0` | `objectId`、`revision`、`property-poc-material-code`、`property-poc-material-name`、`property-poc-material-type`、`property-poc-material-base-unit`、`property-poc-material-mfg-lead-time`、`property-poc-material-pur-lead-time`、`property-poc-material-safety-stock`、`property-poc-material-quality-grade` | 100 | 物料主数据只读 |
| 演示·库存健康 | 语义对象 `object-poc-inventory` @ `1.0` | `objectId`、`revision`、`property-poc-inv-material`、`property-poc-inv-warehouse`、`property-poc-inv-batch`、`property-poc-inv-total`、`property-poc-inv-frozen`、`property-poc-inv-allocated`、`property-poc-inv-transit`、`property-poc-inv-available`、`property-poc-inv-batch-status`、`property-poc-inv-timepoint` | 100 | 可用库存口径 |
| 演示·供应商评分 | 语义对象 `object-poc-supplier` @ `1.0` | `objectId`、`revision`、`property-poc-supplier-code`、`property-poc-supplier-name`、`property-poc-supplier-grade`、`property-poc-supplier-otd`、`property-poc-supplier-strategic` | 100 | 供应商绩效 |

定义 JSON 形状（与现有服务一致）：

```json
{
  "source": {"id": "demo-ontology", "kind": "semantic", "typeId": "object-poc-material", "modelVersion": "1.0"},
  "columns": ["objectId", "revision", "property-poc-material-code", "property-poc-material-name", "property-poc-material-type", "property-poc-material-base-unit", "property-poc-material-mfg-lead-time", "property-poc-material-pur-lead-time", "property-poc-material-safety-stock", "property-poc-material-quality-grade"],
  "filters": [],
  "maxRows": 100,
  "description": "演示：物料主数据只读服务；无 SQL、无直连 Cypher。"
}
```

- 3 个服务都必须 `status: published`，`modelVersion: "1.0"`。
- 注册 1 个演示消费方 `demo-app`，批准；配额 1,000/小时。
- 调用测试：物料服务第 1 页 20 行、total=24；库存服务 total=48；供应商 total=8。

### 4.6 动作、流程与应用（3 + 3 + 3）

| 类型 | ID | 名称 | 绑定对象 | filters / params |
| --- | --- | --- | --- | --- |
| 动作 | `demo-adjust-inventory` | 调整库存可用量 | 库存情况 | filter `inventoryRecordId`；param `newAvailableQty` |
| 动作 | `demo-update-safety-stock` | 修改物料安全库存 | 物料 | filter `materialCode`；param `newSafetyStockQty` |
| 动作 | `demo-change-supplier-grade` | 调整供应商等级 | 供应商 | filter `supplierCode`；param `newGrade` |
| 流程 | `demo-inventory-adjust-flow` | 库存调整审批 | 库存 | 校验 → 人工确认 → 执行 → 读回 |
| 流程 | `demo-safety-stock-flow` | 安全库存变更审批 | 物料 | 校验 → 人工确认 → 执行 → 读回 |
| 流程 | `demo-supplier-grade-flow` | 供应商等级变更审批 | 供应商 | 校验 → 人工确认 → 执行 → 读回 |
| 应用 | `demo-app-inventory` | 演示·库存调整审批 | 库存 | 绑定动作 + 库存调整流程（主应用） |
| 应用 | `demo-app-material` | 演示·物料安全库存变更 | 物料 | 绑定动作 + 安全库存流程（第 2 应用） |
| 应用 | `demo-app-supplier` | 演示·供应商等级变更 | 供应商 | 绑定动作 + 供应商等级流程（第 3 应用，满足 CONSIST-C5） |

**动作参数契约（v1.1.3，provider 硬约束）**：

provider 要求 action params 必须绑定 `origin=platform` 属性。模板中只把三个写值属性设为 platform：`property-poc-inv-available`、`property-poc-material-safety-stock`、`property-poc-supplier-grade`；身份/记录键是 `origin=source`，不能做 action params，只能做提案 filters。

| 动作 | 参数 | 类型 | 必填 | propertyId | 说明 |
| --- | --- | --- | --- | --- | --- |
| `demo-adjust-inventory` | `newAvailableQty` | number | 是 | `property-poc-inv-available` | 目标可用量，不得为负 |
| `demo-update-safety-stock` | `newSafetyStockQty` | number | 是 | `property-poc-material-safety-stock` | 目标安全库存，不得为负 |
| `demo-change-supplier-grade` | `newGrade` | string | 是 | `property-poc-supplier-grade` | `A/B/C`（受控字符串 + 值规则） |
| 全部 | `reason` | string | 否 | **无** | 应用级备注 ≤200 字；不写入内核动作参数；若应用/提案无备注字段，仅在演示话术体现 |

**提案 filters（定位行，不写入）**：

| 动作 | filter | 类型 | 必填 | propertyId | 说明 |
| --- | --- | --- | --- | --- | --- |
| `demo-adjust-inventory` | `inventoryRecordId` | string | 是 | `property-poc-inv-id` | 定位库存记录，如 `INV-0003` |
| `demo-update-safety-stock` | `materialCode` | string | 是 | `property-poc-material-code` | 定位物料，如 `MAT-3001` |
| `demo-change-supplier-grade` | `supplierCode` | string | 是 | `property-poc-supplier-code` | 定位供应商，如 `SUP-001` |

- **分工**：filters 只决定“改哪一行”，不写入；action params 只决定“改成什么值”，写入。`inventoryRecordId` / `materialCode` / `supplierCode` 是 source-origin 身份键，**不得**放进 action params，否则 provider 拒绝/提案 422。
- 提案 selection 形状：`{objectId, version, actionId, flowId, filters, parameters}`；filters 用 `{propertyId, op:"eq", value}`，parameters 用上面的写值参数。
- `reason` 不属于 kernel 参数；若应用/提案契约没有备注字段，就只在演示话术中说明，不阻塞 seed。

- **3 个已发布应用**：`demo-app-inventory`（主）、`demo-app-material`、`demo-app-supplier`；3 个动作、3 个流程一一对应。
- 第 3 个应用（供应商）用 `grade` 做 10 秒等级调整，**不冒充**准入/暂停/退出生命周期；后者需要新增 `status` 属性 + 种子列，放路线图。
- 执行策略：`demo-policy-application`，`mode: "manual"`，`maxAmount: 0`，`resourceId: "application"`，`validMinutes: 30`，`confirmGroupId: demo-operations`。
- seed 生成 3 条提案（走真实 API，不直接插表）：
  1. 待人工确认：`filters={inventoryRecordId:"INV-0003"}`，`parameters={newAvailableQty:25}`；此时 `INV-0003` 已被 P2 改为 22（仍低于安全库存 40）。
  2. 已执行：`filters={inventoryRecordId:"INV-0003"}`，`parameters={newAvailableQty:22}`；回执读回 22。
  3. 已补偿：`filters={inventoryRecordId:"INV-0004"}`，`parameters={newAvailableQty:12}`；执行后补偿回 10。
- seed 顺序：P2 executed（20→22）→ P3 compensated（INV-0004 10→12→10）→ P1 pending（INV-0003 22→25）；P1 最后创建，避免 revision 过期。
- 提案状态必须覆盖 `pending` / `succeeded` / `compensated`，用于讲“确认—执行—回执—补偿”。

### 4.7 知识文档（3 篇）

| 标题 | 内容要点 | 来源 |
| --- | --- | --- |
| 物料主数据管理办法 | 物料编码规则、类型（原材料/半成品/成品）、安全库存与提前期责任 | 数据中心“文档资料”资产 `KB-物料主数据管理办法.md` |
| 库存健康与缺料预警口径 | 可用库存 = 总库存 − 冻结 − 已分配 + 在途；批次状态；7 天缺口 | 资产 `KB-库存健康口径.md` |
| 供应商准入与采购合规管理办法 | 供应商等级、OTD、战略供应商、等级调整审批；准入/退出状态放路线图 | 资产 `KB-供应商准入与采购合规.md` |

- 每篇 600–900 字；按 800 字切片实际 1–2 chunks；演示接受 1 chunk/篇，3 篇 ≥3 chunks 即通过。
- 检索固定 query：`安全库存`、`可用库存`、`供应商 等级`。
- 来源下拉必须显示资产名，不显示同名 CSV。

### 4.8 演示身份（5 个）

| 身份 | 业务角色 | 关键授权 | 演示用途 |
| --- | --- | --- | --- |
| `demo-admin` | 客户平台负责人 | `read/write/publish/manage *`，recordScope all | 开场、治理、发布 |
| `demo-planner` | 计划员 | `ontology/data/application` read；`application` write | 发起安全库存变更 |
| `demo-warehouse` | 仓库主管 | `ontology/data` read；`application` write | 发起/确认库存调整 |
| `demo-buyer` | 采购专员 | `ontology/data/application` read | 查看供应商/采购订单（路线图） |
| `demo-viewer` | 客户访客 | read-only；隐藏 `property-poc-material-safety-stock` | 只读 + 字段掩码演示 |

- 用户组：`demo-operations`（admin/planner/warehouse）、`demo-procurement`（buyer）。
- 登录邮箱：`demo.admin@metaontoos.demo` 等 5 个；密码只写入私有 demo 配置，不落仓库。
- 执行策略确认组：`demo-operations`；**不得**指向 `ZZ-BLACKBOX-用户组`。

### 4.9 businessKey 与 kernel ID 映射（v1.1.1 新增）

seed 包内 objectId 是**包内确定性 ID**（`seed:...`），不是内核对象 ID。加载器不得把包内 ID 直接当 kernel ID；必须按 businessKey 查找/创建，并写 `demo/seed/id-map.json`。`seedObjectId` 的具体格式以 `demo/seed/seed.json` 为准，本文示例仅示意映射结构。

| 对象 | businessKey 组成 | 属性 ID | 归一化 |
| --- | --- | --- | --- |
| 物料 | `material_code` | `property-poc-material-code` | trim、NFKC、大写；空值失败 |
| 库存 | `material_code + warehouse_code + batch_no` | `property-poc-inv-material` + `property-poc-inv-warehouse` + `property-poc-inv-batch` | trim、NFKC、大写；空批次失败，不伪造 `NO-BATCH` |
| 仓库 | `warehouse_code` | `property-poc-warehouse-code` | trim、NFKC、大写 |
| 供应商 | `supplier_code` | `property-poc-supplier-code` | trim、NFKC、大写 |
| 采购订单 | `purchase_order_id`（别名 `po_number`） | `property-poc-poh-id` | trim、NFKC、大写 |
| 采购明细 | `purchase_order_id + purchase_line_id`（别名 `line_no`） | `property-poc-pol-order` + `property-poc-pol-id` | trim、NFKC、大写 |
| BOM | `bom_version + parent_material_code + child_material_code` | `property-poc-bom-version` + `property-poc-bom-parent` + `property-poc-bom-child` | trim、NFKC、大写 |

**规范形式**（排序按上表列顺序，值中的 `|`/`=` 做 URL 编码）：

```text
{objectTypeId}|{key1}={value1}|{key2}={value2}
```

示例：

```text
object-poc-material|material_code=MAT-1001
object-poc-inventory|material_code=MAT-1001|warehouse_code=WH-SH-01|batch_no=B20261201
object-poc-purchase-order-line|purchase_order_id=PO-2026-1201|purchase_line_id=1
object-poc-bom|bom_version=BOM-3001-A|parent_material_code=MAT-3001|child_material_code=MAT-1005
```

**加载算法**：

1. 计算 `businessKeyHash = sha256(canonicalBusinessKey)`。
2. 在目标对象类型内按 businessKey 的标识属性精确查找；命中则复用 `kernelObjectId`，比较字段差异：seed 模式下允许用 `putObject` 更新（带 `expectedRevision`），否则失败。
3. 未命中则调用内核 `putObject` 创建；`operationId = demo-seed:object:<businessKeyHash>`，重复执行返回同一 receipt。
4. 关系端点先经 id-map 解析为 `kernelObjectId`，再调用 `putRelation`；`operationId = demo-seed:relation:<relationTypeId>:<fromKernelId>:<toKernelId>`；禁止直写 Cypher。
5. 每次 seed 生成 `demo/seed/id-map.json`，至少包含：

```json
{
  "workspaceId": "demo-ontology",
  "modelVersion": "1.0",
  "objects": [
    {"objectTypeId": "object-poc-material", "seedObjectId": "seed:material:MAT-1001", "businessKey": "...", "businessKeyHash": "...", "kernelObjectId": "...", "revision": 1}
  ],
  "relations": [
    {"relationTypeId": "relation-poc-inventory-material", "seedRelationId": "...", "fromKernelObjectId": "...", "toKernelObjectId": "...", "kernelRelationId": "..."}
  ]
}
```

6. 重跑幂等：同一 businessKey 必须返回同一 kernel ID；不得新增重复实例。计数断言 146 对象 / 216 关系。
7. 失败码：`SEED_BUSINESS_KEY_MISSING`、`SEED_BUSINESS_KEY_CONFLICT`、`SEED_ID_MAP_MISSING`、`SEED_INSTANCE_COUNT_MISMATCH`；失败保留 id-map 供诊断，修复后重跑。

> 如果目标对象/关系 API 不支持按 businessKey 精确查询，加载器必须使用“精确属性过滤 + 本地 businessKey 复核”，不能全量扫描后模糊匹配；需要新增后端查询能力时先报告，不擅自改业务代码。

### 4.10 S8 最小集合与业务含义（v1.1.2 确认，v1.1.3 补话术）

**5 个身份 / 2 个组**

| 身份 | 组 | 业务含义 | 演示用途 |
| --- | --- | --- | --- |
| `demo-admin` | `demo-operations` | 客户平台负责人 | 开场、治理、发布 |
| `demo-planner` | `demo-operations` | 计划员 | 发起安全库存变更 |
| `demo-warehouse` | `demo-operations` | 仓库主管 | 发起/确认库存调整 |
| `demo-buyer` | `demo-procurement` | 采购专员 | 查看供应商/采购订单；等级变更仅查看（路线图） |
| `demo-viewer` | — | 客户访客 | 只读 + 字段掩码 |

- `demo-operations` 是执行策略的确认组；`demo-procurement` 只读，不参与库存执行。
- 5 个身份均为 demo 独立账号，不复用 `C8`/`ZZ-BLACKBOX`。

**3 篇知识文档**

| 标题 | 业务含义 | 固定检索 query |
| --- | --- | --- |
| 物料主数据管理办法 | 编码规则、物料类型、安全库存责任 | `安全库存` |
| 库存健康与缺料预警口径 | 可用库存公式、批次状态、7 天缺口 | `可用库存` |
| 供应商准入与采购合规管理办法 | 供应商等级、OTD、战略供应商、审批要求 | `供应商 等级` |

- 每篇 600–900 字；按 800 字切片实际 1–2 chunks；**演示接受 1 chunk/篇**（Chief 已确认），3 篇 ≥3 chunks 即通过。

**3 条提案（走真实 API，不插表）**

| 提案 | 状态 | filters | parameters | 业务含义 |
| --- | --- | --- | --- | --- |
| P1 | `pending` | `{inventoryRecordId:"INV-0003"}` | `{newAvailableQty:25}` | 当前 22（P2 后）→ 25，仍低于安全库存；等待仓库主管确认 |
| P2 | `succeeded` | `{inventoryRecordId:"INV-0003"}` | `{newAvailableQty:22}` | 已执行，展示回执与读回值 22 |
| P3 | `compensated` | `{inventoryRecordId:"INV-0004"}` | `{newAvailableQty:12}` → 补偿 10 | 已补偿，展示回退与审计 |

> 3 条提案都绑定 `demo-app-inventory`；供应商/物料应用不预置提案，避免与主线抢夺注意力。

### 4.10.1 3 条提案的演示话术（v1.1.3）

| 提案 | 话术 |
| --- | --- |
| P1 `pending` | “计划员看到 `INV-0003` 当前可用量 22，仍低于安全库存 40；他用 **filter** 定位这一行，提案把 `newAvailableQty` 改成 25。仓库主管确认后执行，系统读回 25 并留回执。” |
| P2 `succeeded` | “这是一条已执行样本：同样的 filter，`newAvailableQty=22`；回执里有对象 ID、对象修订、操作人、时间，证明‘执行后可核对’。” |
| P3 `compensated` | “这是一条已补偿样本：可用量从 10 改到 12，再补偿回 10；审计能追到发起、确认、执行、补偿四步。” |

- 强调分工：**filter 只定位，parameter 才写值**；`inventoryRecordId` 不是可写字段，不要把它当动作参数。
- 提案 422 `DATA_INCOMPLETE` 的根因是 `sources` 缺资产 pin，不是 filters；修 §4.4.1 后再建提案。

**Keel 落地对齐（v1.1.3）**：

- 动作参数只保留 `newAvailableQty` / `newSafetyStockQty` / `newGrade`；`inventoryRecordId` / `materialCode` / `supplierCode` 改为提案 filters，不进 action params。
- 动作/流程/应用 ID 保持 `demo-change-supplier-grade` / `demo-supplier-grade-flow` / `demo-app-supplier`；供应商 `newGrade` 映射 `property-poc-supplier-grade`，不新增 `status`。
- `demo-model-1.0.template.json` 的 7 个对象 `sources` 必须补 §4.4.1 的 `assetRef`/`dataset`/`sha`/`rows`/`binding`；缺 pin 不得发布 1.0。
- 5 身份 / 2 组 / 3 知识 / 3 提案按 §4.10；知识每篇 1 chunk 接受。
- 旧模板（含 `status`/`reason` 参数、或缺 asset pin）不得直接 publish。

---

## 5 seed 执行流程（可执行规格）

### 5.1 建议命令

```bash
# 1) 预检：只允许 demo workspace
node backend/scripts/demo-seed.mjs --workspace demo-ontology --pack demo/seed/demo-物料360-样例数据-20261202.xlsx --dry-run --json

# 2) 实际 seed
node backend/scripts/demo-seed.mjs --workspace demo-ontology --pack demo/seed/demo-物料360-样例数据-20261202.xlsx --confirm-demo-only

# 3) 验证 + 生成/比对 manifest
node backend/scripts/demo-verify.mjs --workspace demo-ontology --manifest demo/seed/demo-seed.manifest.json --scan-terms "ZZ-,R7BIG,R8,F4,C8,验收,测试,auto-23,r3-97-probe" --json

# 4) 回到基线
node backend/scripts/demo-reset.mjs --workspace demo-ontology --to baseline --confirm-demo-only
```

退出码：`0` 全过；`1` 校验失败；`2` 配置/隔离守卫失败（非 demo workspace、缺 manifest、缺备份）。

### 5.2 seed 步骤与幂等键

| 步 | 动作 | 幂等键 / 断言 |
| --- | --- | --- |
| S0 | 守卫：`workspaceId === demo-ontology`；配置标记 `demo=true`；备份存在；seed manifest 的 `sourceSpecVersion=1.1.1`、`specCorrections` 含 C1/C2，且 sha256 与 Vector 02:21 包一致（旧包拒绝） | 失败退出 2 |
| S1 | 导入工作簿 7 个 sheet，生成 7 个资产 | `operationId = demo-seed:import:<sha256>`；资产名唯一 |
| S2 | 创建绑定（7 个对象）+ `asset-pins.json` | 绑定 ID 由服务端生成；asset-pins 7/7；重复执行不新增 |
| S3 | 保存 demo draft（7 对象/7 关系/3 动作/3 流程/语义/绑定/release 日志） | `operationId = demo-seed:model:1.0`；`expectedRevision` 匹配；7 个 sources 的 assetRef/dataset/sha/rows 完整 |
| S4 | `checkModel` 通过 | 错误码为空；报告存 manifest |
| S5 | `publishModel` → active `1.0` | receipt.revision 记录；重复执行返回 same receipt |
| S6 | 运行 7 个映射 + businessKey→kernel ID 映射，生成 146 实例 + 216 关系，写 `id-map.json` | 计数断言 24/48/2/8/8/24/32；id-map 146/216；无重复 businessKey |
| S7 | 创建并发布 3 个数据服务 | `operationId = demo-seed:service:<key>`；`status=published` |
| S8 | 创建/发布 3 个应用、3 个动作、3 个流程 | 动作/流程随模型 1.0 发布；3 个应用均 `published`、revision=1 |
| S9 | 创建 5 个身份/2 组/1 策略 | 账号邮箱唯一；策略确认组=demo-operations |
| S10 | 创建 3 条提案并推进到目标状态 | 走真实 confirm/execute/compensate；不插表；无 `DATA_INCOMPLETE`/`STATE_SCHEMA_INVALID` |
| S11 | 创建 3 篇知识文档并入库 | 来源资产存在；3 篇 ≥3 chunks（每篇 1–2 可接受） |
| S12 | 生成 `demo-seed.manifest.json` + `id-map.json` | 记录 revision/digest/计数/服务/应用/知识/身份/id-map sha256 |
| S13 | 运行 `demo-verify` | 全 PASS 后 seed 才算成功 |

### 5.3 关键数据断言

- 模型：7 对象 / 7 关系 / 7 formal releases / 3 actions / 3 flows / 7 bindings / 7 个 sources asset pin。
- asset-pins：7/7，`assetRef`/`dataset`/`sha`/`rows` 与 manifest 一致；`DATA_INCOMPLETE` = 0。
- 实例：物料 24、库存 48、仓库 2、供应商 8、采购订单 8、采购明细 24、BOM 32。
- 关系实例：216（按 4.2 拆分）。
- 服务：3 个 `published`，调用 total 分别 24/48/8。
- 应用：3 个 `published`；提案 3 条，状态 `pending/succeeded/compensated` 各 1；无 `DATA_INCOMPLETE` / `STATE_SCHEMA_INVALID`。`demo-gate` CONSIST-C5 应为 PASS。
- id-map：146 对象 / 216 关系；同一 businessKey 重跑返回同一 kernel ID；无 `SEED_BUSINESS_KEY_CONFLICT`。
- seed manifest：`sourceSpecVersion=1.1.1`、`specCorrections` 含 C1/C2；sha256 与 Vector 02:21 包对齐；旧包不加载。v1.1.2 只改动作参数口径，不改 seed 数据。
- 知识：3 篇，≥3 chunks；每篇 1 chunk 接受；检索 3 个 query 均返回 ≥1 条带引用。
- 身份：5 个 active 成员、2 组、1 策略；无 `C8`/`ZZ-BLACKBOX`。

---

## 6 reset 规格

### 6.1 基线定义

- seed 成功后生成 **baseline snapshot**：
  - PG：`pg_dump -Fc metaontoos_demo` → `demo/seed/baseline/pg.dump`；
  - Neo4j：独立实例用 `neo4j-admin database dump`；共用实例用 namespace 导出（需专项脚本）；
  - MinIO：`mc mirror metaontoos-demo demo/seed/baseline/minio/`；
  - 配置：demo `backend-config.json` 的 sha256（不含明文密码）；
  - manifest：`demo-seed.manifest.json`（含 active digest、计数、服务/应用/知识/身份 ID、id-map sha256）。
- baseline 目录只读；sha256 记录在 manifest。

### 6.2 reset 行为

1. 守卫：workspaceId、demo flag、baseline 完整性、无生产连接串；任一不满足退出 2。
2. 停止 demo 后端/前端（只停 demo 进程，不动 Supabase/Neo4j 生产实例）。
3. 恢复 PG / Neo4j / MinIO / 配置；清理 demo 会话与个人运行时（如有）。
4. 重启 demo 后端；等待 `/health` 与 `registration-context` 200。
5. 运行 `demo-verify`；与 baseline manifest 比对；全 PASS 才算 reset 成功。
6. 输出 `reset-report.json`：耗时、恢复对象数、digest、失败项。

### 6.3 幂等与安全

- 连续 reset 两次，`manifest.digest`、active version、各对象计数完全一致。
- reset 只允许 demo 栈；生产/开发工作区的 `release.json`、workspace digest、对象计数前后不变。
- 禁止 `docker down -v`、删 volume、删生产库；PG 恢复只针对 `metaontoos_demo`。
- 演示期间如需 reset，先停止演示写入，再执行；reset 后重新预热。

---

## 7 验收检查（必须全部 PASS）

### 7.1 五中心首屏清洁度

扫描页面/接口的“数据行、名称、状态列”，正则：`ZZ-|R7BIG|R8|F4|C8|验收|测试|auto-23|r3-97-probe|snapshot-[4-9]`。

| 页面 | 期望 |
| --- | --- |
| 平台首页 | 7 对象 / 7 关系 / 属性数按模型；无测试对象 |
| 本体中心列表 | 7 个对象；当前生效 `1.0`；版本列表 ≤ 3（1.0 + 可选历史） |
| 数据中心-数据目录 | 7 个资产，均“已关联”；无重复 CSV/POC 范围说明 |
| 数据中心-业务对象 | 物料 24、库存 48、供应商 8；第 1 页为业务记录 |
| 数据中心-数据服务 | 3 个业务服务；无 `F5/A10/r7/R8` |
| 应用中心 | 3 个应用；提案 3 条；无“验收应用”；`demo-gate` CONSIST-C5 PASS |
| AI 中心 | 2–3 个员工；3 篇知识；来源可辨识 |
| 共享配置 | 5 个成员、2 组、1 策略；无 `C8/ZZ-BLACKBOX` |

### 7.2 版本与计数一致性

- `GET /ontology-kernel-api/models/active` → `version=1.0`，`digest=manifest.model.digest`。
- `GET /ontology-api/modeling/registration-context` → 200，`modelVersion=1.0`。
- `GET /data-api/services` → 3 个 published，`source.modelVersion=1.0`。
- 数据预览计数 = 业务对象计数 = 服务调用 total：
  - 物料 24；库存 48；供应商 8。
- 3 条提案状态可读（pending/succeeded/compensated），无 `DATA_INCOMPLETE` / `STATE_SCHEMA_INVALID`。
- 无 `MODEL_NOT_FOUND`、`PERSONAL_RUNTIME_UNAVAILABLE`、`BOUND_SOURCE_UNAVAILABLE`。

### 7.3 连续刷新稳定性

- 首页/业务对象/数据服务各刷新 3 次：计数、active digest、服务 total 完全一致。
- 首屏 < 3 s；服务调用 < 2 s；3 次无 5xx/503。
- 浏览器控制台无用户可见错误（允许 manifest 401 等壳层噪声，但不得影响页面）。

### 7.4 reset 幂等

- seed → verify PASS。
- reset → verify PASS；manifest digest 与 baseline 一致。
- 再 reset → verify PASS；两次 reset 结果一致。
- 开发/验收工作区与生产 `release.json` 前后不变（隔离证据）。

### 7.5 30 分钟两幕演示脚本（v1.1）

| 时间 | 页面 / 动作 | 讲解点 | 通过标准 |
| --- | --- | --- | --- |
| 0–2 min | 平台首页星图 | 7 对象 / 7 关系；“一个本体管业务语义” | 无测试对象；数字与 manifest 一致 |
| 2–7 min | 本体中心 → 物料 | 14 属性、7 条关系、1 来源绑定；原材料/半成品/成品分类 | 打开即见，无 0 条/404 |
| 7–12 min | **模型定义幕**：版本与发布 → 新建版本 → 物料新增「补货策略」→ 保存 → 校验 → 发布对象版本 → 1.1 → 版本对比/影响分析 | “只有定义变更才产生模型版本”；影响 2 个业务消费者 | active=1.1；物料 release=1.1；其他对象不变 |
| 12–17 min | **实例数据幕**：数据中心 → 业务对象（物料 24 / 库存 48）→ 数据预览 → 数据服务调用 | “定义 1.1 不动实例；可用库存=总-冻结-分配+在途”；服务无 SQL、只读契约 | 计数 24/48；服务 total 24/48；无 503 |
| 17–22 min | 应用中心 → 库存调整审批：filter `INV-0003` / `newAvailableQty=25` → 确认 → 执行 → 回执 | “filter 定位行、parameter 写值”；“人工确认 + 幂等 + 可核对回执”；应用中心有 3 个应用 | 提案不 422；执行成功；回执含对象 ID/修订/操作人/时间；active 仍 1.1 |
| 22–26 min | AI 中心 → 知识库：检索“安全库存 / 可用库存 / 供应商等级” | “基于来源的知识问答”；3 篇制度文档 | 3 个 query 均返回 ≥1 条带引用 |
| 26–30 min | 共享配置（5 身份/2 组/1 策略）→ 回首页 → 收尾 | 治理闭环；供应商合规为路线图（第 3 应用仅带过） | 无 C8/ZZ-BLACKBOX；品牌口径与开场一致 |

- 供应商等级变更只作路线图/10 秒带过：第 3 个应用在应用中心存在且可打开；真正的供应商准入/暂停/退出生命周期需新增 `status` 属性，放后续。
- 品牌待定：开场前确认全站/PPT 用同一个名字；本文不把 HuntianOS 或 MetaOntoOS 写死。
- `PO-2026-1201` 话术：“这张采购订单已下达、部分到货：500 件里已收 200，未交 300，系统按未交量算在途/缺口；状态是部分到货。” 不要说“尚未到货”。
- 记录 3 个翻车点及兜底：版本发布失败、数据服务 503、应用确认超时。

---

## 8 风险、依赖与待决策

| 项 | 风险/依赖 | 建议 |
| --- | --- | --- |
| 独立 demo 栈资源 | 多一个后端 + PG database + Neo4j 实例/volume + bucket；内存/磁盘增加 | 腾讯云演示机预留 ≥ 4 GB 内存；Neo4j 独立实例优先 |
| Neo4j Community 多库 | 不支持多 database；namespace 隔离需验证 | 优先独立 Neo4j 实例；共用则先做 namespace 隔离测试 |
| 关系实例映射 | 当前映射是否支持关系绑定未验证 | 不支持则用内核 `putRelation` 命令；禁止直写 Cypher |
| 基线 release fixture | 与“对象发布是唯一发布单元”存在口径张力 | 由 Atlas/Keel 定：fixture 或 7 次 `publishObjectRelease`；两者都不得直接改 active 指针 |
| 5 个 GoTrue 账号 | 需要 Auth 管理 API/管理员权限 | 由 Harbor/Keel 在 demo 环境创建；密码只进私有配置 |
| 品牌 | **待定**：当前界面 HuntianOS，项目/合同口径 MetaOntoOS | 由用户拍板；演示前统一全站/PPT，不在规格中写死 |
| demo-gate C5 | 要求 ≥3 个已发布应用 | 已补第 3 个供应商应用；seed 后必须 PASS |
| 行业/数据 | 当前按装备制造假设 | 用户确认行业后可替换名称/编码，结构不变 |
| 生产安全 | demo seed 误连生产 | 配置守卫 + `--confirm-demo-only` + 独立凭据；seed 前打印目标 DB/Neo4j/bucket 摘要 |
| 时间 | seed 脚本 + 数据包 + 验证 | 估算 2–3 人日；数据包 0.5–1 人日；彩排 0.5 人日 |

**待 Chief/用户拍板**：

1. demo 栈走 A（独立）还是 B（生产改造）？演示日期？
2. 现场是否允许“预置基线 release fixture”，还是必须现场逐个对象发布？
3. 品牌最终用 MetaOntoOS 还是 HuntianOS？（规格 v1.1.3 标待定，不写死）
4. 行业是否按“装备制造/伺服关节”示例，还是换成客户行业？

---

## 9 交付物清单（研发落地时）

| 交付物 | 路径（建议） | 说明 |
| --- | --- | --- |
| 数据包 | `demo/seed/demo-物料360-样例数据-20261202.xlsx` | 7 sheet，确定性数据 |
| 模型 fixture | `demo/seed/demo-model-1.0.json` | 7 对象/7 关系/动作/流程/绑定/release |
| 知识文档 | `demo/seed/knowledge/*.md` | 3 篇 |
| seed 脚本 | `backend/scripts/demo-seed.mjs` | 幂等、dry-run、JSON 输出 |
| verify 脚本 | `backend/scripts/demo-verify.mjs` | 计数/清洁度/三次刷新 |
| reset 脚本 | `backend/scripts/demo-reset.mjs` | 基线恢复、守卫 |
| manifest | `demo/seed/demo-seed.manifest.json` | seed 生成，不手改 |
| id-map | `demo/seed/id-map.json` | seed 生成；seedObjectId→kernelObjectId、businessKeyHash |
| asset-pins | `demo/seed/asset-pins.json` | loader 生成；assetRef→assetId/dataset/sha/rows |
| 运行手册 | `docs/operations/demo-workspace-runbook.md` | 启动、预热、reset、故障处理 |
| 验收记录 | `verification/2026-12-02-demo-seed/report.md` | 首次 seed + reset 证据 |

---

## 10 最小落地顺序（建议）

1. **D0**：定 demo 栈方案、品牌、行业；建 demo workspace/DB/Neo4j/bucket；跑通空库启动。
2. **D1**：导入 7 sheet；建绑定；保存 demo draft；发布 `1.0`；跑映射 + businessKey→kernel ID 映射；验证 146 条实例/216 关系；写 id-map。
3. **D2**：3 个数据服务 + 3 个应用 + 3 个动作/流程 + 5 个身份 + 3 篇知识；生成 3 条提案；跑一次 `demo-gate` 确认 C5 PASS。
4. **D3**：`demo-verify` + 30 分钟彩排 + reset 两次；把 3 个翻车点写进兜底卡。
5. **D4**：腾讯云 demo 环境复跑；按产品审核报告第 7 节 Go/No-Go 清单签收。

---

*本规格只定义目标、数据与验收，不包含代码实现；数据落地、脚本与发布由研发执行。所有“已验证”仅指本文引用的本地只读观察/代码口径。*
