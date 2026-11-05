# 本体中心收敛 Phase 2 迁移 dry-run 开发记录（2026-11-06）

**分支：** `feat/ontology-consolidation-p1`（Phase 1 收口后继续）
**依据：** [Phase 1–4 计划](../superpowers/plans/2026-11-05-ontology-consolidation-phase1-4.md) §4 · [Phase 1 记录](2026-11-05-ontology-consolidation-phase1.md)
**范围：** 只做**默认 dry-run** 的迁移读取/状态机/报告；**不实现 `--apply` 写路径**（需用户批准 dry-run 报告后另行开工，计划 §4.1/§4.6）。

## 1 交付

| 文件 | 内容 |
| --- | --- |
| `backend/src/ontology-kernel/legacy-migration.ts`（新增） | 纯函数：状态机 `already-consolidated / needs-publish / needs-activation / needs-mirror / needs-mirror-with-draft / blocked-diverged / blocked-drift / blocked-invalid`；迁移计数；旧模型不变量自检；计划命令（稳定 `operationId`）；JSON/Markdown 报告渲染。无 I/O，可单测 |
| `backend/scripts/migrate-ontology-legacy-to-kernel.ts`（新增） | CLI：读运行配置（`--api-config` / `METAONTOOS_API_CONFIG` / 固定实例运行配置 / `backend/.local/runtime-config.json`）；PG **只读事务**（`default_transaction_read_only=on` + workspace/operator GUC 通过 RLS）；内核 Query API v2 **只读事务并 `DELETE` 回滚**（从未 commit，不写 Neo4j）；输出 `.local/migration-reports/ontology-consolidation-<ts>.{json,md}`；退出码 0=ready/no-op、2=blocked/参数拒绝、3=读取失败；`--apply` 明确拒绝（exit 2） |
| `backend/tests/legacy-migration.test.ts`（新增） | 10 个纯函数用例：已收敛/待发布/待激活/待镜像、auto-draft 冲突、快照漂移、pending 意图、active 版本分叉、digest 分叉、投影/不变量硬阻断、**原始快照（非 normalize 后）digest 与镜像桥一致**、报告确定性且不含秘密 |
| `backend/package.json` | 增加 `migrate:ontology:dry-run` 脚本 |

**对计划状态机的补充（已同步计划文档）：** 新增 `needs-activation`：目标版本已 published 但 active 指针缺失/不同时，计划 `activateModel`（只切指针、不新增修订），复用 Phase 1 Task 1.5 的能力；`needs-mirror-with-draft` 视为 blocked（交人工决策，不自动覆盖内部 `auto-*` draft）。

## 2 真实 dry-run 证据（固定实例，只读）

命令（在仓库根；运行配置自动读取固定实例私有配置，报告不打印凭据）：

```text
npx tsx backend/scripts/migrate-ontology-legacy-to-kernel.ts --dry-run --report=.local/migration-reports
读取运行配置：D:/Hermes/Runtime/MetaOntoOS/development/backend-config.json（workspace=local-ontology，内核 origin 来自配置，不打印）
状态：already-consolidated / result=no-op（writesPerformed=0）
源 revision=22 snapshotDigest=d4c5652b82eb8286…
计数：objectTypes=33 properties=211 relationTypes=38 semantics=10
计划命令：无
报告：.local/migration-reports/ontology-consolidation-2026-11-05T17-25-22-767Z.json / .md
```

报告关键字段（真实输出）：

- `state=already-consolidated`、`result=no-op`、`writesPerformed=0`、`plannedCommands=[]`、`abortConditions=[]`。
- `source`: revision 22 / snapshotRevision 22 / snapshotBytes 167,297 / `sourceDigest=d4c5652b82eb828616f3dcb303b8dd8472626086675442b9cd40c8a92156ba9f`。
- `target`: namespace `metaontoos_local`、dataRevision 11、active `local-ontology@22`（digest 同上）、pendingIntents 0。
- `counts`: objectTypes 33/33、properties 211/211、relationTypes 38/38、roles 76/76、actions 1/1、flows 1/1、bindings 35/35、rules 3/3、identityRules 3/3、valueRules 9/9、semanticsItems 10/10、sources 5/5；releases 归档 3 条（对象级 2 + 旧整模型 1，`migrated:false`）。
- 不变量 10 项全部 pass（ID/KEY/PROPERTY 唯一、父存在/无环、关系端点、origin、reference 目标、语义 pin、release 对象引用）。
- `archiveOnly`: model_history 23、drafts 13、识别任务 6。
- 报告 JSON 扫描无 `password`/`apiToken`/连接串命中（`secretHits=0`）。

**只读证明（代码层）：** PG 连接带 `default_transaction_read_only:'on'`，只执行 SELECT/`set_config`；内核 HTTP Query API 只做 MATCH/RETURN，结束时 `DELETE /tx/{id}` 回滚且全程没有 commit。dry-run 后核查固定实例内核 active/锁版本与会话计数未变化（Phase 0/本工具均不落写）。

## 3 测试与门禁

- `cd backend && npx tsx --test tests/legacy-migration.test.ts` → **10/10 pass**。
- `npm run typecheck --prefix backend` → 0 error。
- CLI：`--help` 正常；`--apply` 返回 exit 2 并提示“需用户批准 dry-run 报告后另行开工”，未产生任何写入。
- `npm run migrate:ontology:dry-run`（backend 内）可复跑，输出相同结论。

## 4 边界与下一步

- **未实现 apply 写路径**；`--apply` 仅显式拒绝。正式 apply 需：用户批准 dry-run 报告 → 备份/维护窗口 → 只经内核命令（`saveModel`→`checkModel`→`publishModel`/`activateModel`）+ 稳定 operationId + 中止/回滚设计（计划 §4.4）。
- 未在隔离内核 namespace 上做 dry-run→apply 端到端（因为 apply 未实现）；本地一次性库 + 隔离 namespace 的 apply 演练留到获批后。
- 固定实例仍只执行了只读 dry-run；运行版本仍为 `4189d2b8`，未重启/重建。
- Phase 1 收尾的浏览器隔离走查与完整 `npm run test:db`/CI 四门仍在计划中（见 Phase 1 记录 §9/§10）。
- 下一步：Phase 1 退出补证（隔离预览浏览器走查）→ Phase 3 单一入口/深链接/归档（按计划 §5）。
