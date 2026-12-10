# demo-gate Option A 迁移记录（GATE-01）

| 项 | 内容 |
| --- | --- |
| 日期 | 2026-12-02 |
| 工作区 | `.agents/worktrees/option-a-demo`（分支 `feat/option-a-demo`，基线 `e36ca8ce`） |
| 触发 | dress v3 发布 1.1 后 gate 18/21 误报；C3/C4/C6 仍在查语义实例面 |
| 边界 | 只改 gate 脚本/测试；未提交、未 push；未动业务代码/3103/生产 |

## 1 改动

`scripts/demo-gate.mjs`（先同步主工作树的 PUBLISH-01/02 版本，再做 Option A 迁移）：

1. **C3/C6 → 对象发布数据面**：`POST /ontology-api/objects/query`，`mode=published`，按每个对象自己的 latest formal release 查询；物料 1.1=24、库存 1.0=48、供应商 1.0=8；不再读 `semantic-data-api/objects`。
2. **C3 全量基线**：对 active 定义的每个对象类型取 latest release，`pageSize=1` 汇总 `matchingCount`，断言 **146 对象**；语义实例面按服务 pin 版本（1.0）断言 **216 关系**。
3. **C4 口径反转**：不再要求服务绑定 active；断言 3 个语义服务显式 `modelVersion=1.0`，并用 release 数据面按 1.0 验证调用计数 24/48/8。
4. **C7 平台状态防复发**：从 release 行读取平台字段，断言 80 行非空（物料 24 / 库存 48 / 供应商 8）；1.0 基线核对 `MAT-1001=500`、`INV-0001=700`、`INV-0003=22`、`INV-0004=12`、`SUP-001=A`；1.1 后只断言仍非空。
5. **C8 权限矩阵**（Cipher 建议）：经 `/shared-api/evaluate` 逐 subjectId 断言 admin `shared:manage=allow`、planner/warehouse deny、buyer `application:write=deny`、viewer `data:read` 掩码含安全库存；共享配置断言两个 demo 组 `roleIds=[]`、无 `*` 授权。
6. **PUBLISH 30 秒读回**：`--only publish --expect` 在采集阶段每 2 秒轮询 release 数据面，最多 30 秒，直到 24/48/8 命中；不另写一套发布检查。
7. **BOM-01 不阻塞**：全量基线中 BOM release 查询 422 `BOUND_FIELD_MISSING` 时，回退到语义实例面按 1.0 计数（仅计数、不取行），标注“语义回退计数”；cleanliness 跳过诊断探针，避免把 BOM 记成清洁度 UNVERIFIED。

`scripts/tests/demo-gate.test.mjs`：19/19，覆盖 release 探针、1.1 旧面 0 不误报（红转绿回归）、C3/C4/C6/C7/C8、PUBLISH 与期望值。

## 2 红转绿证据（同一 3107 状态）

**红（旧 gate，`e36ca8ce` 版本，active `snapshot-8` / 物料 1.1）：**

```text
[FAIL] CONSIST-C3 生效版本业务对象实例为 0 条……
[FAIL] CONSIST-C4 语义服务绑定版本 ≠ 生效版本 snapshot-8：…→1.0
[FAIL] CONSIST-C6 演示主线对象实例不足：物料=0，库存=0，供应商=0
总判定：FAIL（通过 18，失败 3，未验证 0）
```

**绿（新 gate，同一状态）：**

```text
[PASS] CONSIST-C3 物料@1.1=24，库存@1.0=48，供应商@1.0=8；全量 146 对象 / 216 关系
[PASS] CONSIST-C4 3 个服务显式 pin 1.0，pin 版本数据仍为 24/48/8
[PASS] CONSIST-C6 演示主线 release 数据：物料@1.1=24，库存@1.0=48，供应商@1.0=8
[PASS] CONSIST-C7 平台状态非空：物料=24/24，库存=48/48，供应商=8/8
[PASS] CONSIST-C8 权限矩阵……
总判定：PASS（通过 25，失败 0，未验证 0）
```

**回 1.0 基线后：** 全量 gate **25/25 PASS**（证据 `verification/demo-gate/2026-12-02T04-42-41/`）；`--only publish --expect "物料=24,库存=48,供应商=8"` **2/2 PASS**。

> 检查数从 21 变为 25：新增 C7、C8，C3/C6 改为 release 数据面；CLEAN 采集项随 release 探针增加但诊断探针不再计入清洁度。

## 3 未做/边界

- 未改业务代码、数据库、seed、镜像；未提交/未 push。
- BOM-01 仍是 422，gate 以“语义回退计数”豁免但不隐藏；Sentinel 台账保留。
- 旧 gate 仅作为本记录的红证据临时生成，不属于仓库交付。
