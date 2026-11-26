# 共享工作区授权读锁与 503（2026-11-26）

## 问题

`metaontoos_shared.workspaces` 是共享配置/授权状态的单行工作区记录。多个鉴权与工具读路径在读取该行时使用 `FOR SHARE`，而共享配置发布事务使用 `FOR UPDATE`。PostgreSQL 的锁冲突矩阵中，`FOR SHARE` 与 `FOR UPDATE` 互斥：只要发布事务持有该行更新锁，所有鉴权读都会排队；等待超过 15s `statement_timeout` 后返回 `57014`，外层 API 表现为 503。

运行日志中 `select state from metaontoos_shared.workspaces where id=$1 for share` 多次出现 `statement_timeout`，与 DSH 工具读、目录读偶发失败吻合。该问题不是 Neo4j 或前端问题。

## 修改

- 所有共享 workspace 授权读改为 `FOR KEY SHARE`。
- `backend/src/shared/repository.ts` 的共享配置写事务从 `FOR UPDATE` 改为 `FOR NO KEY UPDATE`（主键不变，仍串行化写者）。
- 新增质量门 `LOCK-01`：扫描 `backend/src/**/*.ts`，禁止共享 workspace 查询回退到 `FOR SHARE`，并要求写事务使用 `FOR NO KEY UPDATE`。

`FOR KEY SHARE` 与 `FOR NO KEY UPDATE` 不冲突，因此授权读可在配置发布期间继续；写者之间仍通过 `NO KEY UPDATE` 串行。`FOR SHARE` 与 `FOR KEY SHARE` 的差异只在“是否阻止主键/关键列变更”，而共享 workspace 的主键不可变，符合该语义。

## 验证

- 并发探针 `verification/2026-11-26-round1/tools/probe-lock-contention.cjs`：在 `FOR NO KEY UPDATE` 持锁时，`FOR SHARE` 2s 超时（`57014`），`FOR KEY SHARE` 25ms 返回；`verdict=true`，结果 `acceptance/lock-contention/result.json`。
- 一次性库 `metaontoos_personal_ai_146ddc8ebf` 全量 backend：`581 tests / 572 pass / 0 fail / 9 skip`。
- backend typecheck 0；`node scripts/quality-gate.mjs` 28/28 PASS。
- 运行态 3103/3104 尚未重启到本修改；部署后需复查 DSH 工具权限与目录冷读。

## 边界

- 只调整共享 workspace 的锁级别；`metaontoos_ontology.workspaces` 的 revision 锁仍为 `FOR UPDATE`，因为它保护的是本体工作区版本指针，不属于本次共享授权读热点。
- 本修改不改变 RLS、身份校验或授权结果，只改变并发等待行为。
- 若后续新增共享 workspace 读路径，必须使用 `FOR KEY SHARE`；`LOCK-01` 会阻止回退。
