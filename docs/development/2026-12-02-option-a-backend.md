# Option A 后端实现记录（K1–K4）

| 项 | 内容 |
| --- | --- |
| 日期 | 2026-12-02 |
| 工作区 | `.agents/worktrees/option-a-demo`（分支 `feat/option-a-demo`，基线 `9e3199fd`） |
| 依据 | `docs/discussions/2026-12-02-option-a-implementation-plan.md` §4/§5/§7.1/§8；Atlas 评审 §8 |
| 边界 | 只改 worktree 后端/测试/文档；不碰主工作树、3103、生产；不合并 `listEntityIds` 实验补丁；未提交 |

## 1 交付

| 文件 | 变更 |
| --- | --- |
| `backend/src/ontology-kernel/release-data-guard.ts` | 新增 `ReleaseDataGuard`（发布后数据可用性门禁）、仓库探针适配器 |
| `backend/src/ontology-kernel/platform-state-schema.ts` | 新增：从冻结 release 快照解析状态 schema，复用写侧指纹函数 |
| `backend/src/ontology-kernel/platform-state-read.ts` | 新增 `PostgresPlatformStateReader`（指纹/精确身份/掩码/历史/限流），以及 `identityKeyFromValues` |
| `backend/src/ontology-kernel/platform-service.ts` | `command` 接入 guard：发布前记录 active，发布提交后校验，失败回滚 active 并返回 409/503 |
| `backend/src/data/object-state.ts` | 抽出并发导出 `objectStateHash` / `objectStateIdentityKey` / `platformStateFingerprints`，读写两侧共用 |
| `backend/src/ontology/repository.ts` | 新增 `hasObjectState(objectId, objectVersion?)` 供门禁探针使用 |
| `backend/src/app.ts` | 用 `OntologyRepository` 构造探针并注入 `PlatformKernelService` |
| `backend/tests/release-data-guard.test.ts` | 门禁单测 6 项 |
| `backend/tests/platform-state-read.test.ts` | 读侧硬化单测 5 项 |
| `backend/tests/ontology-kernel-release-guard.test.ts` | 服务级发布/回滚 3 项（真实 `publishObjectRelease` 流程 + fake store） |
| `backend/package.json` | 三个测试文件登记进 `npm test` 与 `test:ontology-kernel-platform` |

## 2 K1：发布后数据可用性门禁

流程与计划 §5.2 一致：

1. `PlatformKernelService.command` 对 `publishObjectRelease` 在提交前读取 active 发布（ref + definition + record revision）；
2. 内核命令提交（含新 active 指针）；
3. `ReleaseDataGuard.verify` 对候选类型取“旧 release / 新 release”，用**对象发布数据面**（`OntologyRepository.queryObject`，`mode=published`）计数：
   - 旧 > 0 → 新 == 0：`RELEASE_DATA_UNAVAILABLE`；
   - 旧 active 有实例、新 active 不再声明/没有正式 release：`RELEASE_TYPE_REMOVAL_REQUIRES_MIGRATION`；
   - identity/platform schema 指纹变化且该对象已有 `object_state`：`RELEASE_STATE_SCHEMA_MIGRATION_REQUIRED`；
4. 失败：执行 `activateModel` 回退到发布前版本（按当前 active 记录的 revision 做 CAS），审计日志 `RELEASE_DATA_GUARD_BLOCKED`，返回 409；
5. 回滚失败：`RELEASE_ROLLBACK_FAILED` 503；门禁本身不可评估：`RELEASE_DATA_GUARD_UNAVAILABLE` 503，且同样先回滚；
6. 单类型不可读（如已知的 BOM 绑定缺字段）记 `warnings` 后跳过，不冻结全部发布；这是“演示可用”与“单点数据缺陷单独暴露”的取舍，Sentinel 可收紧。

审计走结构化日志（无审计表）：`RELEASE_DATA_GUARD_BLOCKED` / `RELEASE_DATA_GUARD_UNAVAILABLE` / `RELEASE_ROLLBACK_FAILED`。

**已知取舍：** 首次发布（`previousActive=null`）没有可回退指针，门禁只做新 release 计数一致性检查，失败时保留 active 并返回 409（不伪造回滚）。

## 3 K2：平台状态读侧硬化

`PostgresPlatformStateReader.read(tx, input)`：

- **指纹**：身份/平台/定义指纹由 `platformStateFingerprints` 统一生成，写侧 `openObjectStateSession` 与读侧共用同一实现；
- **精确身份**：`objectStateIdentityKey` 共用；数值身份只用有界十进制字符串/安全整数，出现非安全数值即返回 `null`（该行不 overlay，fail closed）；
- **只读当前 release**：SQL 带 `object_version`；返回行再次校验 `object_version` 与两个指纹，避免 fake/legacy executor 混入；
- **掩码**：`overlay(visibleFields, row)` 只返回调用方已授权字段，隐藏字段不会因 overlay 回来；
- **严格值校验**：平台值必须是定义内字段通过 `validatePlatformValue`；未知字段丢弃并计数；
- **限流**：单批身份键上限 1000（构造函数可调），超限 422 `STATE_LIMIT`；不做全类型扫描；
- 同 identity 多行取 revision 最大者。

**未接线（按计划 §4 的允许边界）：** 本 reader 尚未接入 `semanticTable`/语义 API；语义 API 仍是“内核实例面”，业务对象页走 `ObjectQuery`（页面侧 `openObjectStateSession` 已生效）。因此“data service 执行后 25”尚未在本轮实现；真实 PG/RLS 测试留给 Sentinel。`data/repository.ts` 本轮未改。

## 4 K3：边界

- **类型删除**：release 页只展示 active 声明且有 formal release 的类型（前端 Nova）；门禁阻断“旧 active 有实例、新 active 删除类型/无 release”；旧 release 仍可按显式 `version` 读取（冻结数据不丢）。
- **paths**：继续按 `modelId+version` 属于内核实例面，本轮不改、不混入发布数据面。
- **revision**：`semanticTable` 的 `revision` 仍是内核对象修订；未新增 `platformRevision`/`stateRevision`，不用 `?revision=2` 冒充平台修订。
- **服务 pin**：3 个数据服务仍显式 pin 1.0，发布 1.1 不自动升级（与 Prism runbook 一致）。

## 5 验证

| 项 | 结果 |
| --- | --- |
| `npm run typecheck --prefix backend` | 0 error |
| 新增单测 | `release-data-guard` 6/6、`platform-state-read` 5/5、`ontology-kernel-release-guard` 3/3，共 14/14（后续补 1 项 BOM 告警用例，15/15） |
| 服务级发布 | fake store 上真实执行 `publishObjectRelease`：门禁失败 → 409 + active 回退 1.0；门禁通过 → 保持新版本；门禁不可评估 → 503 + 回退 |
| 3107 实测 | 通过 admin 会话发布物料 `1.1`：`publishObjectRelease` committed，receipt revision 3，active `snapshot-9` |
| 发布后计数 | 物料 1.1 = **24**、库存 1.0 = **48**、仓库 1.0 = 2、供应商 1.0 = **8**、采购订单 1.0 = 8、明细 1.0 = 24 |
| BOM | `object-poc-bom@1.0` 返回 422 `BOUND_FIELD_MISSING`（既有绑定缺字段）；门禁记 warning 后继续，发布未被冻结 |
| 证据 | `verification/demo-rehearsal/2026-12-02-option-a-backend/publish-1.1.json` |

## 6 运行态与后续

- 本轮实测把 demo 栈 active 从 `1.0`（revision 2）推到 `snapshot-9`（revision 3，物料 v1.1），并留下 `1.1-source` 草稿；dress v3 前由 Prism/Keel 决定 reset 回 1.0 还是以 1.1 为基线。
- 3107 当前运行的个人运行时镜像仍是 `99408cde`（批 1.5），**不是** Nova 的 Option A 前端镜像 `fb299a9c`；集成冻结时需重建/切换镜像后再做浏览器验收。
- 未提交：worktree 内后端、测试、文档、证据均为工作树改动；F1 冻结按白名单提交。
- `listEntityIds` 实验补丁未合并、未使用。

## 7 数据基线与镜像收口（本轮追加）

### 7.1 平台状态初始基线

按 Atlas §11 口径（读时 fallback 不接受），新增：

- `tools/demo-seed/seed-state.ts`：用 `OntologyRepository.withObjectStateWriter`（`internalPublishedWrite`）打开可信写事务，完整扫描冻结 release 后，对无状态行做一次批量 `compareAndSet`（`expectedRevision: 0`）。数值写固定十进制字符串，布尔写 boolean，字符串原样。
- `backend/src/ontology/repository.ts`：新增 `withObjectStateWriter` 与 `internalPublishedWrite` 开关（仅 seed 可达；HTTP 仍禁止 published 写事务）。
- `package.json`：`demo:seed:state`。

实测（reset → load → enrich → proposals setup/target → seed-state）：

| 对象 | 平台字段 | 扫描 | 新写 | 跳过（已有状态） |
| --- | --- | ---: | ---: | ---: |
| 物料 | `property-poc-material-safety-stock` | 24 | 24 | 0 |
| 库存 | `property-poc-inv-available` | 48 | 46 | 2（INV-0003/0004） |
| 供应商 | `property-poc-supplier-grade` | 8 | 8 | 0 |

合计 **80 行**平台状态（78 新写 + 2 提案状态）。1.0 读回：`MAT-1001` 安全库存 `"500"`（revision 1）、`INV-0003` 可用 `"22"`（revision 1）、`SUP-001` 等级 `"A"`（revision 1）。

### 7.2 1.1 发布与 schema 兼容

- 1.1 演示新增的「补货策略」属性改为 `origin: source`（不是 platform），platform schema 指纹不变，1.1 读物料不再 409。
- 发布物料 1.1：`committed`，active `snapshot-9`（revision 3）；计数 **物料 24 / 库存 48 / 仓库 2 / 供应商 8 / PO 8 / PO 行 24**；guard 通过；BOM 1.0 仍 422（已知绑定缺字段，记 warning，不阻塞）。
- 门禁 schema 检查顺序修正：先比较 identity/platform 指纹再有数据探针，避免“新 schema 探针报错”把真实 schema 变更降级成 warning。
- 验证后把 active 回退到 1.0（`activateModel`，revision 2）作为演示基线；`demo-gate` **21/21 PASS**。

### 7.3 镜像

- 重新构建平台 client + personal runtime：image `sha256:fb299a9c…`，clientSha `8ea4334c…`（与 Nova 记录一致）。
- `active-runtime.json` 已指向 `fb299a9c`；`dsh-update` 返回 current（当前池已是新镜像）。
- 说明：`instance.json` 里最近一次启动记录的镜像仍是 `99408cde`（重启时 selection 尚未写入）；下一次 `demo-development restart` 会按新 selection 记录 `fb299a9c`。浏览器验收 release 页需在重启后执行。

### 7.4 本轮验证

- 后端 typecheck 0；新增单测 15/15；`test:ontology-kernel-platform` 112/112（schema 顺序修正前跑，修正后新测试仍 15/15）。
- `demo-gate` 21/21（证据 `verification/demo-gate/2026-12-02T01-42-06/report.md`）。
- BOM 422 已记录给 Sentinel，不阻塞本轮。

## 8 QA 修复：viewer 新发布数据面 403

**根因**：`DATA_FULL_READ_REQUIRED` 在两处把“legacy 原始信封需要完整数据权限”的规则套到了对象发布数据面：

1. `withBoundObjectReader` 的 `assertDataRead` 无条件调用 `requireFullDataAccess`；
2. `transaction` 在 consume 返回后对结果做 `includesLegacyData`，`rows` 命中后再次要求完整权限。

viewer 有 `data` 读权限但当字段掩码非空时被拒，所以同一 viewer 旧语义面 200、新 release 面 403。

**修复**：

- 新增 `backend/src/data/object-query-mask.ts`：`assertObjectQueryVisible`（隐藏字段不得作为 filter/aggregate，403 `QUERY_FIELD_FORBIDDEN`）+ `maskObjectQueryResult`（列、row values/rawValues、missingFields、sums、aggregates 全部去掉隐藏字段）。
- `backend/src/ontology/repository.ts` 的 `queryObject` 使用 masked 读：跳过完整数据权限，改为 `dataPermission(...).hiddenFields`，并在返回前投影掩码；`transaction` 新增 `skipLegacyFullAccess` 仅供 masked 读，其他 legacy 读仍保持原门禁。
- 测试：`backend/tests/object-query-mask.test.ts` 3 项（掩码投影、空隐藏集合、隐藏字段 filter/aggregate 拒绝），已登记 `npm test`。

**实测**（3107，viewer `demo.viewer@`）：

- `POST /ontology-api/objects/query` 物料 1.0：HTTP **200**，`matchingCount=24`，`fields` 无 `property-poc-material-safety-stock`，`MAT-1001` 行无该字段；
- 用该隐藏字段做 filter：HTTP **403** `QUERY_FIELD_FORBIDDEN`；
- 旧语义面行为未改。

**1.1 发布证据复跑**：集成脚本（`verification/demo-rehearsal/2026-12-02-option-a-backend/`）重新发布物料 1.1（补货策略 `origin: source`）：`committed`，active `snapshot-8` revision 3，计数 24/48/2/8/8/24，无 409，guard pass；随后 `activateModel` 回 1.0 基线（物料 500 / INV-0003 22 / SUP-001 等级 A）。日志：`publish-1.1-final.log`。

**复测**：`demo-gate` 21/21（`verification/demo-gate/2026-12-02T02-31-14/`）；后端新测试 18/18（guard/state/服务级/mask）；typecheck 0。


