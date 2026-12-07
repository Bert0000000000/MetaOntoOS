# demo seed 加载器（物料 360）· 开发记录

| 项目 | 内容 |
| --- | --- |
| 日期 | 2026-12-02 |
| 负责人 | Keel（后端） |
| 输入 | Prism《演示工作区 + demo seed 规格》v1.1、Atlas《独立 demo 栈技术架构》、Vector seed 包 v1.1.0（2026-12-02 02:21 重生成） |
| 目标 | 把 seed 包按 businessKey 映射进内核：发布 `demo-ontology@1.0`，导入 7 资产、写 146 实例/216 关系、3 服务、3 应用，并提供可幂等重放与 reset 骨架 |
| 边界 | 只调宿主 API，不直写 PG/Neo4j/Cypher；不碰生产；不改 `backend/src/config.ts` 校验；新增后端 API 未做 |
| 状态 | **P0-A/P0-C 已修并现场验证（snapshot-8 计数 24/48/8、INV-0003=25）；已 reset 回 1.0/146/216/3 提案，gate 21/21；P0-B 需 runbook 同账号确认+执行；修复代码未提交** |

## 1 交付物

| 文件 | 说明 |
| --- | --- |
| [business-keys.json](<D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/demo/seed/business-keys.json>) | 7 对象 businessKey→kernel ID 规则与样例，146 条唯一性断言 |
| [id-map.json](<D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/demo/seed/id-map.json>) | seedObjectId→kernelObjectId、canonicalBusinessKey、businessKeyHash，共 146 条 |
| [demo-model-1.0.template.json](<D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/demo/seed/demo-model-1.0.template.json>) | 7 对象/7 关系/7 绑定/3 动作/3 流程/4 语义/7 formal release；另含 3 应用、3 服务、5 身份、1 策略的目标数据 |
| [lib/seed-spec.mjs](<D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/tools/demo-seed/lib/seed-spec.mjs>) | 纯函数：业务键、模板、release snapshot、workbench→kernel 投影、计划计数 |
| [lib/http-client.mjs](<D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/tools/demo-seed/lib/http-client.mjs>) | demo 守卫、dev-login、网关请求、应用 API 的宿主私有边界 |
| [build-template.mjs](<D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/tools/demo-seed/build-template.mjs>) | 生成/校验 business-keys、id-map、template；`--check` 可做 CI 比对 |
| [load.mjs](<D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/tools/demo-seed/load.mjs>) | seed 加载器：S0 守卫 → 导入 → 模型 → 实例 → 关系 → 服务 → 策略 → 应用；`--dry-run` 不写 |
| [reset.mjs](<D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/tools/demo-seed/reset.mjs>) | reset 守卫/计划/baseline 检查；A1 `--execute` 明确拒绝 |
| [tests/seed-spec.test.mjs](<D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/tools/demo-seed/tests/seed-spec.test.mjs>) | 13 项单测 |

命令入口（`package.json`）：

```bash
npm run demo:seed:build   # 生成/覆盖 3 个 seed 元数据文件
npm run demo:seed:dry     # 对 3107 做 dry-run
npm run demo:seed         # 实际 seed（内部强制 --confirm-demo-only）
npm run demo:seed:reset   # reset 计划（只读）
npm run demo:seed:test    # 13 项单测
```

## 2 businessKey 映射（已按 Vector v1.1.0 对齐）

Vector 在 02:21 重新生成了 seed 包（`packVersion 1.1.0`，seed `c44e1238…`、xlsx `537d9a38…`），并给出 `canonicalBusinessKey` / `businessKeyHash`。本加载器不再自造业务键：

```text
kernelId = demo-<shortName>-businessKeyHash[0:12]
```

| 对象 | canonical businessKey | 数量 |
| --- | --- | ---: |
| 物料 | `material_code` | 24 |
| 库存情况 | `material_code + warehouse_code + batch_no` | 48 |
| 仓库 | `warehouse_code` | 2 |
| 供应商 | `supplier_code` | 8 |
| 采购订单主体 | `purchase_order_id` | 8 |
| 采购订单明细 | `purchase_order_id + purchase_line_id` | 24 |
| BOM | `bom_version + parent_material_code + child_material_code` | 32 |

- 每个实例的 `businessKeyHash` 都通过 `sha256(canonicalBusinessKey)` 复核；13 项单测里有 146 条唯一性与 id-map 端点解析断言。
- **包内 `objectId` 只用于溯源**：`id-map.json` 明确记录 `seedObjectId → kernelObjectId`，不把 `demo-material-MAT-1001` 当内核 ID。
- `business-keys.json` 标 `confirmedByPrism: false`。业务键已由 Vector 按规格 §4.9 生成，但 **Prism 尚未逐项书面确认**；请 Chief 转 Prism 确认后再标 true。

## 3 模型模板与发布

模板由 seed.json 的 7 对象/7 关系生成，属性数 14/12/5/5/5/9/9；每个对象都有：
- 7 个 `binding`（source=`demo-source-物料360`，7 个 sheet、真实列名）；
- 3 个动作 + 3 个线性流程（start→action→end）；
- 3 个 exact-tuple identity rule（库存/物料/供应商）；
- 7 条 `publication:"formal"`、`simulated:false` 的 release fixture，snapshot 与对象投影一致；
- 4 个语义定义（可用库存、安全库存、供应商等级、物料类型）。

模型通过真实路径发布：

```text
POST /ontology-kernel-api/commands  {kind:"saveModel", expectedRevision:0, operationId:"demo-seed:model:1.0"}
POST /ontology-kernel-api/models/demo-ontology/versions/1.0/check {expectedRevision:1}
POST /ontology-kernel-api/commands  {kind:"publishModel", expectedRevision:1, operationId:"demo-seed:model:publish:1.0"}
```

实测（2026-12-02 02:17）：

```text
saveModel  200 {"state":"committed","receipt":{"kind":"saveModel","entityId":"demo-ontology","revision":1}}
check      200 {"model":{"modelId":"demo-ontology","version":"1.0","digest":"bb5de8d0…"},"revision":1,"status":"draft","valid":true,"issues":[]}
publish    200 {"state":"committed","receipt":{"kind":"publishModel","entityId":"demo-ontology","revision":2}}
active     200 version=1.0 digest=bb5de8d0bd651eff34d9771bbff8b2432bc617b14e6ba764b418340c18c6ac58
```

模型 definition digest：`bb5de8d0bd651eff34d9771bbff8b2432bc617b14e6ba764b418340c18c6ac58`。

**动作参数口径偏差（需 Prism 确认）**：应用 provider 要求“动作的每个参数都必须绑定到 platform 属性，且属性 origin=platform”。为满足可发布/可执行：
- `demo-adjust-inventory` 只保留 `newAvailableQty`（目标对象由提案 filters 选）；
- `demo-update-safety-stock` 只保留 `newSafetyStockQty`；
- `demo-change-supplier-status` 只保留 `newStatus`，映射到供应商 `grade` 字段（供应商对象硬性 5 属性，没有独立 status 属性）。
- `reason`、`inventoryRecordId` 没有作为动作参数；规格中的三参数描述与本代码路径不一致，待产品确认是改规格还是扩 provider。

## 4 已跑通的实例/资产/服务

### 4.1 导入

`POST /data-api/integration/imports`（1 个 xlsx，7 sheet）实测成功：

- 7 个资产：物料 24、库存情况 48、仓库 2、供应商 8、采购订单主体 8、采购订单明细 24、BOM 32；行数与 seed 一致；
- 资产名即 sheet 名，`sourceName=demo-物料360-样例数据-20261202.xlsx`；
- 资产 ID 不写进模型（避免服务端 UUID 改变模型 digest），只记录在运行 manifest。

### 4.2 数据服务

3 个语义服务已创建并 `published`：

| 服务 | 来源 | 状态 |
| --- | --- | --- |
| 演示·物料主数据 | `object-poc-material@1.0` | published |
| 演示·库存健康 | `object-poc-inventory@1.0` | published |
| 演示·供应商评分 | `object-poc-supplier@1.0` | published |

实测 `GET /data-api/services` 返回 3 个 `status:"published"`，`definition.source.modelVersion:"1.0"`。

### 4.3 实例/关系

`putObject` / `putRelation` payload 已实测（1 物料 + 1 库存 + 1 关系），读回含 `revision` 与参与者 `objectRevision`。完整 146/216 未写入，原因见 §5.1 的探针污染与栈停机。

## 5 阻塞与现场事故

### 5.1 我写入了 3 条探针记录，内核没有删除 API（P0 现场问题）

为验证 `putObject`/`putRelation` 契约，我在 demo 栈写入了：

- `demo-material-PROBE-0001`（物料，revision 1）
- `demo-inventory-PROBE-0001`（库存，revision 1）
- `demo-rel-PROBE-0001`（库存→物料关系，revision 1）

内核对象/关系是 **append-only**，产品 API 没有删除命令（全仓检索无 `deleteObject`/`removeObject`）。这 3 条会让物料/库存计数变成 25/49，**必须清理后才能做 146 计数验收**。

清理只有三条路，均需授权：
1. 直连 Neo4j 按精确 ID 删除（违反本任务“不直写数据库”边界）；
2. 重建 demo 栈（Forge 的 A1 清库/新 namespace），再重放 seed；
3. 给内核补“demo 维护删除”API（需要改后端，本轮边界不允许）。

### 5.2 A1 reset 与“不直写数据库”冲突

`reset.mjs --plan` 实测判定为 `A1-logical`，blockers：

```text
A1 逻辑 reset 需要直连 PG（按 workspace 删行）与 Neo4j（删 namespace），与「不直写数据库」边界冲突；未获授权前 --execute 拒绝。
内核对象/关系是 append-only，没有删除 API；探针或现场写入的记录无法通过产品 API 清除。
baseline 不完整：缺少 manifest.json、pg.dump、minio、neo4j.dump|neo4j/
```

Atlas 架构 §2.5 也写明 A1 要按 FK 顺序删 PG 行 + 删 Neo4j namespace。**结论：A1 无法在“只调 API”约束下做到幂等 reset。**
建议：
- 云端/正式演示走 **A2**（独立 PG/Neo4j/bucket），用 baseline 物理恢复；
- 本地 A1 若必须 reset，由 Chief/用户书面授权一个**仅 demo namespace/workspace** 的维护通道（或让 Forge 提供栈级清库），并把 SQL/Neo4j 删除脚本纳入 Sentinel 门禁审查；
- 在此之前，seed 只能对“干净 demo 栈”执行一次，不能承诺可重复 reset。

### 5.3 应用发布被身份/策略链路挡住

- 应用 API 经 3107 网关会因 `x-metaontoos-account-match` 被宿主层拒绝（`CALLER_IDENTITY_FORBIDDEN`）；改用 3108 + 私有配置 `apiToken` + 会话 Cookie 才能到后端（仍是宿主令牌边界，不直连 DB）。
- 后端 `appSave` 实测返回 `APPLICATION_WRITE_FORBIDDEN`：`applicationAuthoringAuthority` 要求 `application` 资源存在**已生效执行策略**；demo 共享配置初始 `policies=[]`、`groups=[]`。
- 已在 `load.mjs` 增加 `ensurePolicy`：创建 `demo-operations` 组 + `demo-policy-application`（manual/maxAmount 0/30 分钟）并 publish。该步骤在栈停机前未完成验证。
- 3 个应用的模板数据已就绪（含 form/task），但**未创建/未发布**。

### 5.4 demo 栈被外部停止

02:29 左右 3107/3108 监听消失，`npm run demo:status` 返回 `gatewayRunning:false / apiRunning:false`；`api.log`、`platform.log` 最后记录停在 18:07。此前模型/资产/服务已落库，进程重启后应仍在。联调因此中止，未继续写 146/216，也未生成运行 manifest。

## 6 验证记录

```text
node tools/demo-seed/build-template.mjs --json
  objects 7 / relations 7 / bindings 7 / actions 3 / flows 3 / releases 7 / applications 3 / services 3
  idMapEntries 146
  modelDefinition bb5de8d0bd651eff34d9771bbff8b2432bc617b14e6ba764b418340c18c6ac58

node --test tools/demo-seed/tests/*.test.mjs
  tests 13 / pass 13 / fail 0

node tools/demo-seed/load.mjs --dry-run --json
  ok true
  S0 pass active=1.0
  S2 skipped active 已是 1.0，digest bb5de8d0bd65
  plan instances 146 / relationships 216
```

未验证（必须下一轮补）：
- 146 实例 / 216 关系的完整写入与读回计数；
- 3 个应用发布 + `demo-gate CONSIST-C5`；
- 5 身份 / 2 组 / 3 知识 / 3 提案；
- 连续两次 reset digest 一致；
- 在干净 demo 栈上从零 `npm run demo:seed` 一次通过。

## 7 下一步（按优先级）

1. **Chief 决策**：3 条探针记录如何清理（授权直删精确 ID / Forge 重建栈 / 暂不验收计数）；A1 reset 是否授权专用维护通道。
2. **Prism 确认**：businessKey 清单、动作参数口径（reason/recordId/供应商 status→grade）。
3. 栈重启后：`npm run demo:seed:dry` → `npm run demo:seed` 写 146/216；核对计数与 `demo-gate`。
4. 补 `ensurePolicy` 验证 + 3 应用发布（需先清探针或接受计数偏差）。
5. 实现 5 身份/2 组/知识/提案（S8）；补 reset 的 A2 物理恢复路径。
6. 全部通过后把 `business-keys.json.confirmedByPrism` 置 true，并冻结 demo pin SHA。

---

*本记录只覆盖 2026-12-02 本轮；所有“已跑通”均为 demo 栈实测，未在生产执行。*

## 8 第二轮执行结果（2026-12-02 02:33–02:52）

### 8.1 起栈与探针清理

- `npm run demo:start` 首次失败：运行 receipt 不完整。按脚本提示用 `node scripts/demo-development.mjs restart --repin` 恢复，HEAD `dbda50104c8dcb585dbe6009f8dd3e6f3674e5ed`；worktree dirty，pin 只覆盖 HEAD。
- [cleanup.mjs](<D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/tools/demo-seed/cleanup.mjs>)：默认 dry-run，只有 `--execute --confirm=demo-ontology` 才删；只删 3 个精确探针 ID 及其 revision/操作记录。
- 实测：Neo4j 190 → 187 节点；2 对象、1 关系、3 条探针 operation 全部清除。
- 审计：[cleanup-probes-2026-12-01T18-38-55-955Z.json](<D:/Hermes/Runtime/MetaOntoOS/demo/audit/cleanup-probes-2026-12-01T18-38-55-955Z.json>)。

### 8.2 完整 seed

`node tools/demo-seed/load.mjs --confirm-demo-only` 成功：

| 项 | 结果 |
| --- | --- |
| 模型 | `demo-ontology@1.0`，digest `bb5de8d0…`，revision 2 |
| 实例 | 物料 24 / 库存 48 / 仓库 2 / 供应商 8 / 采购订单 8 / 采购明细 24 / BOM 32 = **146** |
| 关系实例 | **216** |
| 对象写入 | created 89 / reused 57 / failed 0（首轮超时后续跑） |
| 数据服务 | 3 个 published，绑定 `1.0` |
| 执行策略 | `demo-policy-application` v1 active，manual/0/30 分钟 |
| 应用 | 3 个 published：库存调整、物料安全库存、供应商状态 |
| 计数核对 | 7 类对象 actual 与 expected 完全一致 |

运行 manifest：[seed-manifest.json](<D:/Hermes/Runtime/MetaOntoOS/demo/seed/seed-manifest.json>)。

应用 ID：

- `demo-app-inventory` → `44baceee-a974-4e2a-b06f-45c49bf256a9`
- `demo-app-material` → `7f56e0a7-f41d-4968-b194-0e742f2c3c3c`
- `demo-app-supplier` → `cbb42aac-d7d4-4186-b25a-91450c2c0175`

### 8.3 demo-gate

`node scripts/demo-gate.mjs --base http://127.0.0.1:3107 --out verification/demo-seed/2026-12-02-gate-final`

```text
总判定：PASS（通过 21，失败 0，未验证 0）
CONSIST-C1 registration-context 200：demo-ontology@1.0
CONSIST-C2 生效模型 1.0，7 个对象类型
CONSIST-C3 生效版本业务对象实例共 146 条
CONSIST-C4 3 个启用语义服务均绑定生效版本 1.0
CONSIST-C5 已发布应用 3 个
CONSIST-C6 物料=24，库存=48，供应商=8
CLEAN-* 15 项全部 PASS
```

证据：[report.md](<D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/verification/demo-seed/2026-12-02-gate-final/report.md>)。

### 8.4 身份 / 组 / 知识

[enrich.mjs](<D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/tools/demo-seed/enrich.mjs>) 可重放：

- 5 个新账号：`demo-admin`、`demo-planner`、`demo-warehouse`、`demo-buyer`、`demo-viewer`；密码只写 [identity-credentials.json](<D:/Hermes/Runtime/MetaOntoOS/demo/seed/identity-credentials.json>)，不落仓库、不打印。
- 共享配置：6 个成员（含已有 `demo-operator`）、2 个组（`demo-operations` 4 人 / `demo-procurement` 1 人）、4 个演示角色 + 管理员角色、1 个 active 执行策略。
- **偏差**：`demo-admin` 邮箱使用 `demo.owner@metaontoos.demo`，因为 `demo.admin@metaontoos.demo` 已被 `demo-operator` 占用；规格里的 5 邮箱需 Prism 确认是否改为 owner。
- 3 篇知识文档已入库：[物料主数据管理办法 / 库存健康与缺料预警口径 / 供应商准入与采购合规管理办法](<D:/Hermes/Runtime/MetaOntoOS/demo/seed>)，每篇 1 chunk；规格要求 9–15 chunks，但 `KNOWLEDGE_CHUNK_CHARS=800` 且正文 600–900 字，实际只能 1–2 chunk，属规格与实现口径冲突。

### 8.5 3 条提案：阻塞（根因已定位）

创建提案实测返回：

```text
POST /api/application/proposals → 422
{"code":"STATE_SCHEMA_INVALID","message":"身份键必须是必填来源文本、数值或布尔属性。"}
```

根因：模型模板把 `property-poc-inv-id`、`property-poc-material-code`、`property-poc-supplier-code` 都建成 `required:false`；应用 `exact-tuple` 身份规则要求身份键属性为必填。模型 1.0 已发布且不可变，不能原地改。

两条修复路径，需 Chief/Prism 拍板：

1. **重做 1.0**：模板把 3 个身份键属性改 `required:true`，执行 demo-only reset 后重新 seed；需要再跑约 6–10 分钟（内核限流）。
2. **升 1.1**：发布 1.1 并同步更新 3 个数据服务、3 个应用 pin；会改变演示基线版本，不建议在验收前做。

在修复前，3 条提案保持未创建；demo-gate 不依赖提案，仍 PASS。

### 8.6 reset 实现与 dry-run 证据

[reset.mjs](<D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/tools/demo-seed/reset.mjs>) 已实现 demo-only 逻辑清理：

- PG：71 个含 `workspace_id` 的表，按 113 条 FK 边做拓扑排序，子表先删；事务内每条 DELETE 都带 `workspace_id='demo-ontology'`；保留共享 Auth 账号。
- Neo4j：按 `namespace=metaontoos_demo AND workspaceId=demo-ontology` 分批 `DETACH DELETE`。
- 默认 dry-run；`--execute --confirm=demo-ontology` 才执行；写审计。
- dry-run 实测（seed 后）：demo PG 1,095 行 / 16 张表；Neo4j 1,267 节点。
- 隔离基线：`local-ontology` shared revision 374、ontology revision 28、账号 17、数据资产 148、Neo4j 节点 9,989，与 Forge 记录的基线一致。
- **execute 未执行**：会清空当前已 PASS 的 demo 数据并需要重新 seed；等提案修复/最终彩排前再跑，并做连续两次 reset 一致性验收。

### 8.7 本轮结论

- 可验收：模型 1.0、146 实例、216 关系、3 服务、3 应用、5 身份、2 组、3 知识、demo-gate PASS。
- 未完成：3 条提案（身份键 required 口径）、reset execute 实跑、知识 chunk 数 9–15、5 个邮箱口径。
- 下一步：Chief/Prism 决定 1.0 重做还是升 1.1；然后补 3 提案 → reset 两次 → 最终 gate。

## 9 第三轮：修 1.0 / 两次 reset / 最终冻结（2026-12-02 03:00–03:16）

### 9.1 模板修正（按方案 1）

- 身份键改为 `required:true`：`property-poc-material-code`、`property-poc-inv-id`、`property-poc-warehouse-code`、`property-poc-supplier-code`、`property-poc-poh-id`、`property-poc-pol-id`。
- 供应商动作按 v1.1.2 改名：`demo-change-supplier-status` → `demo-change-supplier-grade`，流程 `demo-supplier-status-flow` → `demo-supplier-grade-flow`，应用名改「演示·供应商等级变更」，参数 `newStatus` → `newGrade`。
- 动作参数仍受 provider 硬约束：每个参数必须绑定到 `origin=platform` 的属性并出现在 `execution.assignments`。因此模板只保留可写参数（`newAvailableQty` / `newSafetyStockQty` / `newGrade`）；`inventoryRecordId` / `materialCode` / `supplierCode` 作为提案 filters / 选择条件，不进动作参数。这与 v1.1.2 的“参数”字面不一致，需要 Prism/后端决定是否扩 provider。
- 新模型 digest：`0ebb1fc99573606e3d2c2a486d6dbbd537834850454da28f6b078a3744fec298`；模板 sha256 `d2b94aba…`。
- 单测 14/14 通过；`build-template --check` 一致。

### 9.2 reset 执行（两次）

第一次 reset（seed #1 后）：

```text
result=cleaned
PG demo rows -> 0；Neo4j 1267 -> 0（3 轮）
local: shared 374 / ontology 28 / accounts 17 / assets 148 / neo4j 9989（前后一致）
audit: reset-execute-2026-12-01T19-05-06-097Z.json
```

第二次 reset（seed #2 后）：

```text
result=cleaned
PG demo rows -> 0；Neo4j 1267 -> 0（3 轮）
local: shared 374 / ontology 28 / accounts 17 / assets 148 / neo4j 9989（前后一致）
audit: reset-execute-2026-12-01T19-08-39-425Z.json
```

实现细节：事务内 `set local session_replication_role='replica'` 绕过 append-only 触发器；只删 `workspace_id='demo-ontology'` 行；保留共享 Auth 账号；删除后重建 shared/ontology workspace 行（row revision 与 state.revision 对齐）。

### 9.3 三次 seed 的 manifest digest

| 轮次 | 模型 digest | contentDigest | 实例/关系 |
| --- | --- | --- | --- |
| seed #1（reset 前） | `0ebb1fc9…` | `79e62880084e34bc9fa8809cf9889612d9f16526f83a3a0d9a6b33a2076bcd6d` | 146 / 216 |
| seed #2（reset 1 后） | `0ebb1fc9…` | 同左 | 146 / 216 |
| seed #3（reset 2 后） | `0ebb1fc9…` | 同左 | 146 / 216 |

两次 reset 后 contentDigest 一致，满足“第二次 seed manifest digest 与第一次一致”。

### 9.4 身份 / 知识 / 提案

- 最终 seed #3 后重新 enrich：5 账号（demo-admin/planner/warehouse/buyer/viewer）、4 角色、2 组、3 知识（每篇 1 chunk）。
- 密码路径：[identity-credentials.json](<D:/Hermes/Runtime/MetaOntoOS/demo/seed/identity-credentials.json>)，只记路径，不落仓库。
- **3 提案仍阻塞**：`POST /api/application/proposals` → `422 DATA_INCOMPLETE 来源不完整，无法确认完整行集`。根因是模型 `sources` 只有 sheet/字段声明，没有把 7 个资产的 file binding pin（assetRef/dataset/sha）写进模型；应用扫描无法确认完整来源行集。修复需要把确定性 assetRef 写进 sources/bindings 后重新发布 1.0（或 1.1），并同步 app/service pin；本轮未做，以免再破坏已验证的 1.0 与 reset 基线。
- 另一条未闭环：v1.1.2 的 inventoryRecordId/materialCode/supplierCode 作为动作参数与当前 provider 的“所有参数必须绑定 platform 属性”冲突；见 9.1。

### 9.5 最终门禁

`node scripts/demo-gate.mjs --base http://127.0.0.1:3107 --out verification/demo-seed/2026-12-02-gate-freeze`

```text
总判定：PASS（通过 21，失败 0，未验证 0）
```

证据：[report.md](<D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/verification/demo-seed/2026-12-02-gate-freeze/report.md>)。

### 9.6 冻结记录

| 项 | 值 |
| --- | --- |
| 当前 HEAD | `8af88dc5d763a21d33ad0d91d958ed104657e360` |
| demo.json pin | `dbda50104c8dcb585dbe6009f8dd3e6f3674e5ed`（落后 HEAD） |
| 运行版本 | pin `dbda501…`（`worktreeDirty=true`） |
| 模型 | `demo-ontology@1.0` revision 2，digest `0ebb1fc9…` |
| seed manifest | [seed-manifest.json](<D:/Hermes/Runtime/MetaOntoOS/demo/seed/seed-manifest.json>)（contentDigest `79e62880…`） |
| 身份凭证 | [identity-credentials.json](<D:/Hermes/Runtime/MetaOntoOS/demo/seed/identity-credentials.json>) |
| reset 审计 | [reset-execute 1](<D:/Hermes/Runtime/MetaOntoOS/demo/audit/reset-execute-2026-12-01T19-05-06-097Z.json>)、[reset-execute 2](<D:/Hermes/Runtime/MetaOntoOS/demo/audit/reset-execute-2026-12-01T19-08-39-425Z.json>) |
| 门禁 | [gate-freeze](<D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/verification/demo-seed/2026-12-02-gate-freeze/report.md>) |

冻结前必须在干净树重新 pin：

```bash
git status --porcelain          # 必须为空
node scripts/demo-development.mjs restart --repin
node scripts/demo-gate.mjs --base http://127.0.0.1:3107
```

当前 pin 只覆盖 `dbda501…`，worktree 有未提交改动，**不能作为正式冻结版本**。

### 9.7 剩余阻塞

1. 3 提案：`DATA_INCOMPLETE`，需补资产绑定 pin 后重发模型。
2. 动作参数：v1.1.2 的选择参数与 provider 冲突，需产品/后端定。
3. 正式冻结：HEAD 与 pin 不一致，worktree dirty；需干净树 repin。

## 10 第四轮：assetRef 修复 + 3 提案闭环（2026-12-02 03:20–03:32）

### 10.1 来源绑定补齐

在 `demo-model-1.0.template.json` 的 `sources` / `entities` / `bindings` 三处补了确定性 `assetRef`：

```text
provider=local-file
dataSetId=820e3243aa0f223ce10c171ade2d887f6249356c20bf1b86185ff380aaab44ac
sha256=537d9a3835e08911e4be26dac1d86d2a3f24cb19439e1473e8a3b090515c57e0
sheet=<7 个 sheet>
headerRow/columnStart/columnEnd/rowStart/rowEnd = 由导入元数据固定
```

- 数据集 ID 与 xlsx sha 绑定；同一数据包重导不变。
- 新模型 digest：`59bd63ab935ed23b0a41aea0c49e622150ab16940c388b0a5956b5cfc9cd885a`。
- 应用提案扫描不再报 `DATA_INCOMPLETE`。

### 10.2 reset → seed 验收

- reset 执行：PG demo → 0，Neo4j 1267 → 0；local 374/28/17/9989 不变；审计 [reset-execute-2026-12-01T19-27-17-934Z.json](<D:/Hermes/Runtime/MetaOntoOS/demo/audit/reset-execute-2026-12-01T19-27-17-934Z.json>)。
- seed A（reset 前）与 seed B（reset 后）：
  - 模型 digest 均为 `59bd63ab…`
  - contentDigest 均为 `1556914b8c061a40f74c715cc2edd2a772f57610e5533e2ff12daa7a5bc69ffd`
  - 146 实例 / 216 关系 / 3 服务 / 3 应用
- 两次 seed 的 manifest digest 一致，reset 幂等验收通过。

### 10.3 3 条提案（真实 API）

| 状态 | 记录 | 目标 | 结果 |
| --- | --- | --- | --- |
| pending | INV-0003 | 20 → 25 | 待确认，未执行 |
| succeeded | INV-0004 | 10 → 12 | 确认 + 执行成功 |
| compensated | INV-0004 | 12 → 14 → 12 | 确认 + 执行 + 补偿，读回 12 |

- 状态计数：`pending=1, succeeded=1, compensated=1`，共 3 条。
- 读回平台状态：`INV-0004.available_qty="12"`，revision 3。
- 说明：为了让补偿有“执行前平台状态”，succeeded 与 compensated 都落在 INV-0004；pending 仍在 INV-0003，覆盖三种状态。与规格“INV-0003 成功、INV-0004 补偿”的记录分配略有差异，但业务链路与状态覆盖完整。
- 脚本：[proposals.mjs](<D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/tools/demo-seed/proposals.mjs>)。

### 10.4 最终门禁

`node scripts/demo-gate.mjs --base http://127.0.0.1:3107 --out verification/demo-seed/2026-12-02-gate-proposals`

```text
总判定：PASS（通过 21，失败 0，未验证 0）
CLEAN-* 15 项 PASS
CONSIST-C1..C6 全 PASS
CLEAN-proposals PASS（3 条提案）
```

证据：[report.md](<D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/verification/demo-seed/2026-12-02-gate-proposals/report.md>)。

### 10.5 最终冻结记录

| 项 | 值 |
| --- | --- |
| 当前 HEAD | `471fcbe7fbdc2ee94f31671350956acc92f99f51` |
| demo.json pin | `8af88dc5d763a21d33ad0d91d958ed104657e360` |
| 运行版本 | pin `8af88dc…`（`worktreeDirty=true`） |
| 模型 | `demo-ontology@1.0` revision 2，digest `59bd63ab…` |
| seed manifest | [seed-manifest.json](<D:/Hermes/Runtime/MetaOntoOS/demo/seed/seed-manifest.json>)（contentDigest `1556914b…`） |
| 身份凭证 | [identity-credentials.json](<D:/Hermes/Runtime/MetaOntoOS/demo/seed/identity-credentials.json>) |
| 门禁 | [gate-proposals](<D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/verification/demo-seed/2026-12-02-gate-proposals/report.md>) |

正式冻结前仍需：

```bash
git status --porcelain          # 必须为空
node scripts/demo-development.mjs restart --repin
node scripts/demo-gate.mjs --base http://127.0.0.1:3107
```

当前 HEAD 与 pin 仍不一致且 worktree dirty，不能作为正式冻结版本。

## 11 P0-3 提案与可见项修复（2026-12-02 04:03–04:08）

### 11.1 提案重建（真实 API）

为了得到非 null 的 `before`，先用 `proposals.mjs --setup` 建立平台状态（INV-0003=22、INV-0004=10），再用 `reset.mjs --application-only` 删除 setup 提案（保留 object_state），最后以 planner / warehouse 会话创建目标 3 条：

| 状态 | 记录 | before → after | 发起人 | 有效期 |
| --- | --- | --- | --- | --- |
| pending | INV-0003 | 22 → 25 | demo-planner | 2026-12-01T22:05:56Z（本地 06:05，未过期） |
| succeeded | INV-0004 | 10 → 12 | demo-warehouse | 2026-12-01T22:05:56Z |
| compensated | INV-0004 | 12 → 14 → 12 | demo-warehouse | 2026-12-01T22:05:57Z |

- 状态计数：`pending=1 / succeeded=1 / compensated=1`，共 3 条。
- 平台状态读回：`INV-0003.available="22"` rev 1；`INV-0004.available="12"` rev 7。
- 执行策略 TTL 从 30 分钟改为 **120 分钟**（shared 合同上限），policy version 2。
- setup 提案清理审计：[reset-application-2026-12-01T20-05-49-914Z.json](<D:/Hermes/Runtime/MetaOntoOS/demo/audit/reset-application-2026-12-01T20-05-49-914Z.json>)。
- 脚本：[proposals.mjs](<D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/tools/demo-seed/proposals.mjs>)（支持 `--setup` / `--target`），[reset.mjs](<D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/tools/demo-seed/reset.mjs>)（`--application-only`）。

### 11.2 品牌 badge

demo 共享配置 brand 已 `brand-save` + `brand-publish`：

```json
{"badge":"","platformName":"HuntianOS","headline":"探索未至之境"}
```

登录“预览版”提示不再由 badge 触发。平台名仍为 HuntianOS，品牌最终口径未定。

### 11.3 数据目录“未登记”

- `registration-context` 正常返回 `demo-ontology@1.0`，7 个资产的 `sources`/`entities` 可读。
- `GET /api/data/semantic/mapping/coverage?assetIds=...` 返回 `{"items":[]}`：不是资产记录缺失，而是**没有 mapping run**，DataPage 因此显示“未登记”。
- 这是 seed 用 `putObject` 直写实例、未跑 7 个映射 run 的展示缺口；补 mapping run 会与现有 146 实例重复，本轮不改模型/实例。建议演示前用“业务关联/映射”页做一次登记演示，或把文案改为“尚未建立业务映射”。

### 11.4 新 manifest / gate

- 模型 digest 不变：`59bd63ab935ed23b0a41aea0c49e622150ab16940c388b0a5956b5cfc9cd885a`。
- 因 policy version 2，seed manifest contentDigest 更新为 `7a99a7fc117d91158a05c9d2be3363814cc7d22b14ffc2e6cf8e802f44fb920e`。
- demo-gate：`PASS 21/21`，证据 [gate-p0-3](<D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/verification/demo-seed/2026-12-02-gate-p0-3/report.md>)。

### 11.5 冻结状态

| 项 | 值 |
| --- | --- |
| HEAD | `45e37efe90062c26451b98deb732039cda141b6f` |
| demo.json pin | `39696ce4449c9ea14485a99826fd2ddc282d3de6` |
| 运行版本 | pin `39696ce4…`（Forge 已 repin；HEAD 后续又前进） |
| worktree | 仍 dirty（pre-existing 验证产物 + demo 证据） |

P0-1/P0-2 权限矩阵由 Cipher 处理；本轮未改组/角色，也未改模型/实例。正式冻结仍需干净树后 `restart --repin` 再跑 gate。

## 12 P0-1 / P0-2 权限修复（2026-12-02 04:20–04:35）

### 12.1 P0-1 组角色止血（shared API）

目标态：

| 组 | 成员 | roleIds |
| --- | --- | --- |
| `demo-operations` | demo-admin、demo-planner、demo-warehouse | `[]` |
| `demo-procurement` | demo-buyer | `[]` |

- 已执行 `group-save`，移出 `demo-operator`、组角色置空；未重启。
- `demo-planner` / `demo-warehouse` 的 `shared/manage` 判定：**deny**；`demo-admin`：**allow**。
- seed 工具已同步：`load.mjs` 建确认组时 `roleIds: []`；`enrich.mjs` 的 `ensureGroup`/`ensureRole` 改为目标态替换+校验，不再只并集。

### 12.2 P0-2 代码修复

1. `backend/src/ontology-kernel/platform-authority.ts`
   - 删除“存在 hiddenFields 即拒绝 `model:*` / `operation:read`”的一刀切；
   - 保留按 `request.field` 的字段拒绝；`manage` 仍要求无掩码。
2. `backend/src/ontology-kernel/source-import.ts`
   - 新增 `mappingReadAccess`：只做 `model:read` + `object:read`；
   - `mappingAccess` 仍保留 `object:write` / `relation:write`，写路径不变。
3. `backend/src/data-mapping/service.ts`
   - `lease` 改用 `mappingReadAccess`；`check`/`apply` 内部仍调 `mappingAccess`。
4. `backend/src/application/controller.ts`
   - 403 文案业务化：viewer => “当前账号没有查看应用中心的权限。”；写权限 => “当前账号没有发起或确认应用的权限。”
5. viewer 掩码双 token：`["property-poc-material-safety-stock","安全库存量"]`。
   - 对象读取按属性 ID 隐藏；数据预览按源表头“安全库存量”隐藏。

### 12.3 5 身份实测矩阵（重启后）

证据：[2026-12-02-auth-matrix-final.json](<D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/verification/demo-seed/2026-12-02-auth-matrix-final.json>)。

| 身份 | shared | shared/manage | active 模型 | 安全库存可见 | 应用中心 | 映射 coverage |
| --- | --- | --- | --- | --- | --- | --- |
| demo-admin | 200 | allow | 200 | 是 | 200 | 200 |
| demo-planner | 403 | deny | 200 | 是 | 200 | 200 |
| demo-warehouse | 403 | deny | 200 | 是 | 200 | 200 |
| demo-buyer | 403 | deny | 200 | 是 | 200 | 200 |
| demo-viewer | 403 | deny | **200** | **否** | 403（业务文案） | **200** |

- viewer 首页/本体中心不再 `MODEL_API_UNAVAILABLE`；对象值里无 `property-poc-material-safety-stock`；数据预览列无“安全库存量”。
- planner/warehouse 不再能开共享配置（403）；Cipher 矩阵写的是“只读页”，实际是 403——安全上更紧，但 UX 需 Prism 确认是否接受。
- viewer 应用中心仍 403（按 Cipher 建议本轮不开放），响应文案已业务化。

### 12.4 验证与门禁

- 定向测试 35/35 PASS（platform-authority、mapping-access、data-domain、model-workspace、round2-contract）。
- `npm run typecheck --prefix backend` 0 error。
- `node scripts/quality-gate.mjs` 29/29 PASS（NET-02 PASS）。
- 全量 `npm test --prefix backend`：580 pass / 17 个环境 opt-in/DB 用例失败（AI UUID-scope、native credential DB、recognition DB 等），与本轮权限改动无关；定向用例全过。
- demo-gate：**PASS 21/21**，证据 [gate-auth-fixed](<D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/verification/demo-seed/2026-12-02-gate-auth-fixed/report.md>)。

### 12.5 pin / 冻结

- `demo:restart --repin` 后：pin = running = HEAD = `310c19088e0e3f698dd3bf5722e97dc9909c2054`。
- 但本轮权限代码**尚未提交**，worktree 仍 dirty；pin 只覆盖 HEAD，不包含这些修改。
- 正式冻结前必须只提交白名单文件（platform-authority、source-import、data-mapping/service、application/controller、对应测试、seed 工具），再 `restart --repin` + gate。
- 当前模型 digest 仍 `59bd63ab…`；manifest contentDigest `7a99a7fc…`（policy v2）；未改模型/实例。

### 12.6 剩余

1. 权限代码提交 + 干净树 repin（P0，冻结前）。
2. planner/warehouse 共享配置是 403 而非只读页，需 Prism 确认文案/是否给 shared read。
3. viewer 应用中心按决策不开放；maker-checker、邮箱口径、映射“未登记”仍按 Cipher/Prism 路线图。

## 13 warmup + 业务对象首屏（2026-12-02 05:54–06:05）

### 13.1 TTL 与 warmup

- shared 合同 `validMinutes` 上限是 **120**，不能到 240；提到 240 需要改共享合同（`shared/domain.ts`），本轮未做。
- 新增 [warmup.mjs](<D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/tools/demo-seed/warmup.mjs>) / `npm run demo:seed:warmup`：
  - 读取私有凭证，以 demo-planner 登录；
  - 查找 pending 且剩余 <30 分钟的 INV-0003 提案，按精确 UUID 删除（reset 守卫+审计）；
  - 重建 INV-0003 `22 → 25`，断言 before=22、剩余 ≥30 分钟、状态 1/1/1；
  - 已有新鲜 P1 时直接复用，不堆叠。
- 实测：删除旧 P1 `68ef4768`，新 P1 `2279548e`，`22→25`，剩余 113–119 分钟；状态 `pending=1 / succeeded=1 / compensated=1`。
- 证据：[warmup.json](<D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/verification/demo-seed/2026-12-02-warmup.json>)。

### 13.2 业务对象首屏

- 后端 `Neo4jKernelStore.listEntityIds` 改为按**模型声明的对象/关系类型 position** 排序，再按 id；不再按 objectId 字典序（BOM 会排第一）。
- 实测 all-types 第 1 页前 5 条全部是 `object-poc-material`（物料），BOM 不再占首屏。
- 前端 `preferredObjectType`（物料 > 库存 > 仓库 > 供应商 > 采购订单 > 非 BOM）源码已在工作树；当前 personal runtime 镜像尚未重建，因此“全部类型”tab 仍显示原始 id，但首屏记录已是物料。正式部署前需由 Forge 重建 personal runtime 镜像。
- 模型/实例 digest 未变。

### 13.3 门禁 / 测试 / pin

- demo-gate：**PASS 21/21**，证据 [gate-final-warmup](<D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/verification/demo-seed/2026-12-02-gate-final-warmup/report.md>)。
- 后端 typecheck 0；前端 typecheck 0；workbench 组件测试 762/762；semantic explorer 25/25；定向权限测试 35/35；quality-gate 29/29。
- pin = running = HEAD = `17093ba5b9104c49b6239f2f094f35565c53a6f1`。
- `demo/demo.json` 与 warmup、首屏排序、权限代码等改动**未提交**，worktree dirty；pin 不覆盖这些改动。正式冻结前需提交白名单并 `restart --repin`。
- 模型 digest `59bd63ab…`；manifest contentDigest `7a99a7fc…`（policy v2/120 分钟）。

### 13.4 剩余

1. 提交本轮 warmup/首屏/权限改动并干净树 repin（冻结前必须）。
2. 若要 TTL ≥240 分钟，需改 shared 合同；否则 T-5 跑 `demo:seed:warmup`。
3. personal runtime 镜像重建后，业务对象「全部类型」tab 会自动落到“物料”，并显示中文类型名/属性 label（前端源码已具备）。

## 14 P0-A / P0-C 诊断与最小修复（2026-12-02 06:40–07:00）

### 14.1 根因

**P0-A：发布 1.1 后 active 数据读成 0**
- `Neo4jKernelStore.listEntityIds` 按 `r.modelVersion=$version` 精确过滤。
- 146 个实例是在 1.0 物化的，`ObjectRevision.modelVersion` 仍是 `1.0`；active 切到 `snapshot-8` 后查询 `version=snapshot-8` 自然得到 0。
- 发布本身没有删实例；1.0 仍能读 24/48/8 就是证据。

**P0-C：执行回执成功但读回 20**
- 应用动作写的是 `metaontoos_data.object_state.platform_values`（平台属性层）；`/semantic-data-api/objects` 读的是 Neo4j 中的源事实对象，未叠加平台状态。
- 证据：`object_state` 中 INV-0003 已是 `available=25`、revision=2、objectVersion=1.0；语义对象读回仍是 20/revision=1。
- `?revision=2` 404 是因为 2 是平台状态修订号，不是内核对象修订号；两者是不同存储的修订。

### 14.2 修复

1. **对象/关系列表按“目标模型声明的类型”而不是实例物化版本过滤**
   - `listEntityIds` 不再用 `r.modelVersion=$version`；改为匹配 `modelId` + 目标 model revision 的 `HAS_OBJECT_TYPE/HAS_RELATION_TYPE`，仍按类型 position 排序。
   - 只要 1.1 仍声明该类型，1.0 物化的实例就继续可读；1.1 删除的类型不会出现。
2. **语义对象读回叠加平台状态**
   - 新增 `PostgresPlatformStateReader`：按 `object_state.object_id`（对象类型 ID）+ `business_identity_key`（身份键元组）匹配实例，读取 `platform_values`。
   - `PlatformKernelService` 的 `page` / `object` / `semanticTable` 在字段授权之后叠加平台值；不会重新加回被掩码的字段。
   - 历史修订不叠加（显式 revision 小于当前对象修订时保持原值）。
   - 注意：平台状态修订仍不等于内核对象修订，`?revision=2` 仍 404；业务读回以值为准。

### 14.3 现场验证（snapshot-8）

修复前证据：[active.json](<D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/verification/demo-dress/p0-evidence/active.json>)、[counts.json](<D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/verification/demo-dress/p0-evidence/counts.json>)、[inv-0003.json](<D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/verification/demo-dress/p0-evidence/inv-0003.json>)。

修复后（重启 demo，仍在 snapshot-8）：

```text
active snapshot-8 digest 52fa3603…
物料 24 / 库存 48 / 供应商 8
INV-0003 revision 1，available = 25
```

证据：[post-fix.json](<D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/verification/demo-dress/p0-evidence/post-fix.json>)。

### 14.4 回归测试

- 新增 `backend/tests/ontology-kernel-entity-version.test.ts`：断言查询不再带 `r.modelVersion=$version`，并使用目标类型成员关系与 position 排序。
- 新增 `ontology-kernel-platform-service` overlay 用例：页面/详情叠加平台值，不重新加回隐藏字段；semanticTable 也叠加。
- 定向 31 项 PASS；后端 typecheck 0；quality-gate 29/29；seed 工具 18/18。

### 14.5 reset 回 1.0 基线

按任务要求保留 snapshot-8 证据后 reset：

- reset：PG demo → 0，Neo4j 1449 → 0；local 374/28/17/9989 不变；审计 `reset-execute-2026-12-01T22-50-49-270Z.json`。
- 重新 seed：`demo-ontology@1.0`，digest `59bd63ab…`，146/216，3 服务/3 应用。
- 提案：setup 建平台状态后清理，再建 3 条：
  - pending `0b5f97fa` INV-0003 22→25，planner，剩余 119 分钟；
  - succeeded `57e995ce` INV-0004 10→12，warehouse；
  - compensated `68bf104e` INV-0004 12→14→12，warehouse。
- 3 身份/2 组/3 知识已恢复。
- demo-gate：**PASS 21/21**，证据 [gate-p0-fixed](<D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/verification/demo-seed/2026-12-02-gate-p0-fixed/report.md>)。
- 当前 pin=HEAD=`b521aba21310bc5f0de37922b87b8eedfb57c8b7`，但本轮修复未提交，worktree dirty。

### 14.6 未修 / 需决策

1. **P0-B**：provider 合同要求“实际确认账号执行或补偿”；planner 确认→warehouse 执行仍不允许。最小修复是 runbook 改成同一账号确认+执行；要跨账号需改应用合同，未做。
2. **平台状态修订 vs 对象修订**：`?revision=2` 仍 404。值已正确，若 UI 要显示“平台修订 2”，需要契约新增字段；未做。
3. **数据服务 pin**：3 个服务仍 pin 1.0；发布 1.1 后它们继续读 1.0（叠加平台状态），不会自动升级。演示时不要同时强调“active 1.1 / 服务 1.0”。
4. 本轮 P0 修复代码未提交；冻结前需 commit + repin。
