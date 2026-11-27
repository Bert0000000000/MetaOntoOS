# 共享工作区锁竞争验证

STATUS: PASS

## 目的

验证 `metaontoos_shared.workspaces` 的授权读不会在配置发布事务持有行锁时被 15s `statement_timeout` 拖成 503。

## 方法

`verification/2026-11-26-round1/tools/probe-lock-contention.cjs` 使用两条独立 PostgreSQL 连接：

1. 写入会话设置 RLS 所需的 `metaontoos.workspace_id` / `metaontoos.operator_id`，开启事务并执行 `SELECT ... FOR NO KEY UPDATE`。
2. 读会话在同一行上执行 `SELECT ... FOR SHARE`，设置 2s `statement_timeout`，预期 `57014`。
3. 读会话再执行 `SELECT ... FOR KEY SHARE`，预期快速返回。
4. 回滚写事务，不修改任何行。

## 结果

`result.json`：

- `visibleRows: 1`
- `shareBlocked: true`，`shareLatencyMs: 2002`，`shareError.code: "57014"`
- `keyShareSucceeded: true`，`keyShareLatencyMs: 25`
- `verdict: true`

结论：`FOR SHARE` 会被 `FOR NO KEY UPDATE` 阻塞，`FOR KEY SHARE` 不会。授权读改为 `FOR KEY SHARE`、共享配置写改为 `FOR NO KEY UPDATE` 后，二者可并发。

## 回归

- 一次性库全量 backend：581 tests / 572 pass / 0 fail / 9 skip。
- backend typecheck 0。
- quality gate：28/28 PASS，含新增 `LOCK-01`。

## 限制

- 探针只验证单行锁语义，不模拟所有 API 路径。
- 运行态尚未重启到本修改；部署后应复测 DSH 工具读与目录冷读。
