# 本体中心收敛 Phase 4 开发记录（2026-11-06，进行中）

**分支：** `feat/ontology-consolidation-p1`
**依据：** [Phase 1–4 计划](../superpowers/plans/2026-11-05-ontology-consolidation-phase1-4.md) §6 · [Phase 1 记录](2026-11-05-ontology-consolidation-phase1.md) · [Phase 2 记录](2026-11-06-ontology-consolidation-phase2.md) · [Phase 3 记录](2026-11-06-ontology-consolidation-phase3.md)

本记录覆盖 Phase 4 的第一批可独立交付项：**旧数据只读归档导出/校验**（计划 §6.2 前两项）。退役开关、回滚演练 R1/R2/R3、文档/运维更新与最终验收清单仍未完成（见 §3）。

## 1 交付

| 文件 | 内容 |
| --- | --- |
| `backend/src/ontology-kernel/legacy-archive.ts`（新增） | 纯函数归档契约：`ARCHIVE_TABLES`（14 张 `metaontoos_ontology` 表）、JSON 归一 `jsonSafe`、表级内容 digest、对象存储引用（附件仅 sha256，不复制 `original` bytea）、源快照投影 digest、payload/manifest 构建、纯校验 `verifyArchive`（行数/digest/文件 sha256/对象引用/内核 active digest/跨工作区拒绝） |
| `backend/scripts/legacy-archive-read.ts`（新增） | 只读读取器：运行配置解析；PG `default_transaction_read_only` + workspace/operator GUC（RLS）；Neo4j active 指针 **只读事务并回滚**；不硬编码端口/密码 |
| `backend/scripts/export-legacy-ontology-archive.ts`（新增） | 默认 `--dry-run` 语义即只读导出：输出 `.local/archive/<workspace>/ontology-archive-<ts>.json.gz`（gzip level 9）+ `<ts>.manifest.json`（文件 sha256、表行数/内容 digest、对象引用 digest、源快照 digest、内核 active 校验）；默认不提交 |
| `backend/scripts/verify-legacy-ontology-archive.ts`（新增） | 只读校验：归档文件 sha256/大小、清单表/digest、重读 DB 行数与内容 digest、源快照投影 digest、内核 active digest；不一致 exit 2，读取失败 exit 3 |
| `backend/tests/legacy-archive.test.ts`（新增） | 5 个纯函数用例：表/行确定性 JSON、对象引用排序、payload/manifest、干净校验通过、篡改行/行数/digest/跨工作区/内核 active 漂移全部被检出、附件字节不导出 |
| `backend/package.json` | 增加 `archive:ontology:export` / `archive:ontology:verify` 脚本 |

## 1.1 退役默认：legacyModeling 缺省 retired（commit `8434bdff`）

- `backend/src/config.ts`：`legacyModelingMode` 缺省从 `writable` 翻转为 **`retired`**（注释更新）；三值严格校验、app/repository 的 410 gate 与内部 outbox 通道不变。显式 `{mode:'writable'}` 仍可用于回滚/隔离测试。
- **缺省配置行为**：旧建模用户写 API（PUT /model、/import、modeling/command、model/publish、drafts 写、识别写）返回 410 `LEGACY_MODELING_RETIRED`；旧读 API（GET /model、/mirror、objects/query、preview 等）与归档保留；识别采纳/data registration 等内部通道不受影响。
- 测试夹具：20 个执行旧写路径的 backend 测试显式设置 `legacyModeling:{mode:'writable'}`（仅测试；不放宽生产 gate）；`legacy-modeling-mode.test.ts` 缺省断言改 retired；`api.test.ts` 新增缺省 retired 410/读保留用例，并顺带把 bound-data 的图表实例测试夹具切到数据中心语义契约（legacy preview 调用数=0）。
- **真实门禁（Lead 复跑）**：backend `tsc --noEmit` 0；`legacy-modeling-mode.test.ts` 4/4；一次性库聚焦真库 **72/72 pass**（api、repository、modeling-repository、object-query、object-state、bound-data、application、application-merged-state，`--test-concurrency=1`）；全量 `npm test`：**489 tests / 471 pass / 17 fail / 1 skipped**，17 项与既有环境守卫基线完全一致（无新增失败，新增 8 项通过）；`npm run test:db` 其余文件仍未全量复跑（基线既有失败+环境挂起）。
- 注意：若私有生产配置显式写了 `legacyModeling:{mode:'writable'}`，新缺省不会覆盖；运维手册需在 Phase 4 发布时明确“默认 retired，回滚才显式 writable”。

## 1.2 回滚演练 R1/R2/R3（隔离证据，commit 待提交）

新增 `backend/tests/ontology-rollback-drill.test.ts`（opt-in：`METAONTOOS_NEO4J_ORIGIN/USER/PASSWORD/NAMESPACE` + `.local/scratch-db2.mjs` 一次性库；拒绝固定 namespace/workspace），把计划 §6.2 的三步回滚做成可复跑证据：

- **R1 只读/退役模式**：`legacyModelingMode({})==='retired'`；`{mode:'readonly'|'retired'}` 下归档读（`repo.load()`）仍返回内核 active 模型，旧用户写命令 410 `LEGACY_MODELING_RETIRED`。
- **R2 模型版本回退**：隔离 namespace 种 v22/v23 两个 published（v22 active）→ `activateModel` 前向切 v23（指针移动、不产生修订）→ `activateModel` 回 v22：active 回到 v22 且 digest 与种子一致、v23 修订号不变、幂等重放同 receipt；`PlatformKernelService.catalog` 断言 v22 active=true / v23 active=false（消费方读回旧版本）。
- **R3 PG 快照回滚**：PG 冻结在 revision 22 且快照是 stale model → `restoreSnapshotFromKernel()` 用内核 active 重建 PG snapshot 与 model_history，重复执行幂等；随后**无内核配置**的 `OntologyRepository.load()` 读回 revision 22 与内核模型（对象与内核一致）。
- **真实运行**：一次性库 + 隔离 namespace `p1-rollback-drill-verify2`，`npx tsx --test --test-concurrency=1 tests/ontology-rollback-drill.test.ts` → **5/5 pass**（seed + R1 + R2 + R3 + wrapper）；结束后一次性库 drop、namespace 清空、固定实例零写零重启。
- 边界：R2 的“影响分析 BREAKING 清单”仍待模型级影响契约（task-19）接入后补；R3 恢复的是当前 active 模型（历史 release 走只读归档），不重建已冻结的历史快照。

## 2 真实只读证据（固定实例，未写入）

命令（运行配置自动读取固定实例私有配置，报告不打印凭据）：

```text
npx tsx backend/scripts/export-legacy-ontology-archive.ts --out=.local/archive
源 revision=22 snapshotDigest=d4c5652b82eb8286… snapshotBytes=167297
workspaces 1 / model_history 23 / drafts 13 / draft_history 56 / objects 33 / model_sync_intents 1
recognition_tasks 6 / attachments 6 / adoptions 4 / data_sets 103 / data_aliases 102
recognition_index_builds 0 / object_instances 0 / instance_links 0
对象存储引用：6 条（附件 original 字节不复制）
内核校验：pass / active 22
归档：.local/archive/local-ontology/ontology-archive-2026-11-05T18-18-33-026Z.json.gz（461,905 B）
清单：.local/archive/local-ontology/ontology-archive-2026-11-05T18-18-33-026Z.manifest.json
```

校验（只读重读 DB + 内核 active）：

```text
npx tsx backend/scripts/verify-legacy-ontology-archive.ts <manifest>
文件 sha256：eec5a91d3db7979c…（清单一致）
全部 14 张表：归档行数 = DB 行数，content digest 全部一致
源快照 digest=d4c5652b82eb8286… DB=d4c5652b82eb8286…
内核 active 校验：pass / 22@d4c5652b82eb8286…
校验通过：归档与只读数据库视图、清单 sha256、对象引用及内核 active digest 一致。
```

**只读证明：** PG 连接 `default_transaction_read_only=on` 且仅 SELECT/`set_config`；Neo4j 仅 MATCH/RETURN，事务结束时 `DELETE` 回滚且从未 commit；导出仅写本地 `.local`（gitignored），固定实例 3103/3104、固定 PG、`metaontoos_local`/`local-ontology` 未重启未写入。

## 3 未完成与边界

1. **退役开关**：缺省 `legacyModeling.mode='retired'` 已实现并测试（§1.1）；但**旧前端页面/service/测试代码删除**（盘点 33+17 清单）与私有生产配置显式检查未执行——旧页面已无产品入口（Phase 3 单一入口），代码清理留 Phase 4 后续。
2. **回滚演练 R1/R2/R3**：已实现可复跑隔离测试并 **5/5 pass**（§1.2）；R2 的模型级影响 BREAKING 清单待 task-19 契约接入后补；生产环境演练未执行（需备份窗口与用户批准）。
3. **旧读接口关停**：`GET /api/ontology/model`、`POST /modeling/preview`、`/objects/query`、`/lineage` 等仍在（Phase 3 消费方迁移与旧页退役后关闭）；本归档工具不依赖这些接口。
4. **归档完整性边界**：附件 `original` bytea（≤8MiB/文件）仅导出 object reference，不复制字节；`recognition_data_rows` 解析行不归档（元数据只读），恢复演练需另行确认原始对象存储/数据行可重建方式；归档未包含 `metaontoos_data`/storage 对象内容。
5. **生产操作**：本工具只在本机固定实例上只读运行过；生产导出/恢复未执行，需用户批准与备份窗口。
6. `--apply` 迁移写路径仍未实现（Phase 2 约束），本记录不涉及。

## 4 下一步

- 完成 Phase 3 识别面板/单一入口后，进入退役开关与旧代码清理；补 R1/R2/R3 隔离环境演练脚本与证据。
- 按计划 §6.3 更新运维 runbook/delivery status，并最终逐项勾选 §6.4 验收清单（CI 四门待账单恢复）。
- 归档导出/校验纳入 Phase 4 常规验收命令；生产执行前需用户批准。
