STATUS: SIGNED

# Addendum 04-13 · ACC-004 / G2 专用验收库复核

- 验收角色：product-acceptance（独立产品验收）
- 复核时间：2026-11-26T04:13+08:00
- 范围：`ACC-004`（后端全量测试 17 项环境门）与 `G2`（backend tests + 真库）
- 结论：**G2 = PASS；ACC-004 = RESOLVED（非阻断）**
- 总体验收结论：**仍为不通过**（ACC-002 应用中心执行策略、F3 数据服务语义来源未解）

## 1. 输入证据

| 文件 | SHA-256 |
| --- | --- |
| `addendum-04-13/backend-dedicated.json` | `251acdda93038d20b2e9c02911bc1455da00fc93ad3922796f2e94393959b0a5` |
| `addendum-04-13/backend-test.log`（UTF-16LE 原始日志） | `f385694260c8d581f67a068c338cea25b4a481080fea30cd57baf9d660680f68` |

命令（由 lead 在 `backend/` 执行）：

```text
NODE_ENV=test \
METAONTOOS_TEST_DATABASE_NAME=metaontoos_personal_ai_146ddc8ebf \
METAONTOOS_ACCEPTANCE_MUTATIONS=true \
npm test
```

## 2. 独立核验

1. **日志计数与 JSON 一致**：将 UTF-16LE 日志解码后，末尾 `ℹ tests 574 / pass 565 / fail 0 / skipped 9 / todo 0 / duration_ms 184506.4198` 与 `backend-dedicated.json.result` 完全一致；日志无 `✖`、`not ok` 或 failing tests 段落。
2. **9 项 skip 均为环境用例**：9 行 `﹣` 全部注明 `METAONTOOS_NEO4J_ORIGIN not set` 或 `METAONTOOS_NEO4J_* not set`（解码日志 665–688 行）；没有“失败后被跳过/quarantine”的用例。
3. **专用库真实存在**：独立只读检查 `addendum-04-13/verify-db.cjs` → `db-check.json`：
   - `dedicatedDbExists: true`，`dedicatedDbName: metaontoos_personal_ai_146ddc8ebf`
   - `serverVersion: "PostgreSQL 17.6"`
   - 固定实例配置仍指向 `postgres` 库（`fixedConfigDatabase: "postgres"`），说明 `.local` 未被切到专用库。
4. **环境门确实被拆掉**：套件从基线 546 增至 574；原先 17 项失败全部转绿，另有 28 项新增测试与 1 项原 skip 转为执行；本次 `fail 0`。
5. **边界**：
   - `exitCode: 0` 来自 `backend-dedicated.json` 的记录；日志本身只证明 `fail 0 / skipped 9`，不携带进程退出码。
   - 这是本地专用库（schema 从当前库克隆、ACL 保留），不是“全新迁移-only 数据库”，也不是远程 CI。
   - 9 项 Neo4j 集成用例未执行；它们不影响本次 G2 的 PostgreSQL 全量结果，但 G2 的范围应写明为“PostgreSQL 专用库 + 9 项 Neo4j 环境用例 skip”。

## 3. 判定

| 项 | 之前 | 现在 | 说明 |
| --- | --- | --- | --- |
| G2 backend tests + 真库 | BLOCKED | **PASS** | 574 tests / 565 pass / 0 fail / 9 skip，EXIT 0；专用库 `metaontoos_personal_ai_146ddc8ebf`；9 skip 均为 Neo4j 环境未设置 |
| ACC-004 17 项环境门 | BLOCKED / blocking | **RESOLVED / 非阻断** | 专用库 + `METAONTOOS_ACCEPTANCE_MUTATIONS=true` 下 0 fail；没有关闭/quarantine 失败用例 |
| A–G 总计 | 23 PASS / 22 PARTIAL / 8 BLOCKED | **24 PASS / 22 PARTIAL / 7 BLOCKED / 0 FAIL** | 仅 G2 转 PASS |

## 4. 总体结论

**总体验收仍为“不通过”。** G2/ACC-004 的关闭是真实进展，但剩余阻断不是环境门：

- **ACC-001 / F3（P1，BLOCKED）**：已发布数据服务 `d25a8606…` 的 source 仍是 raw asset `9cf9aed8…`，不能按 `local-ontology@23.1` 查询 F2 物化事实。
- **ACC-002（P1，BLOCKED）**：应用中心 `APPLICATION_POLICY_UNAVAILABLE`，无 action/flow/identity rule，D1/D2/F4 无法闭环。

因此仍不满足“通过”或“有条件通过”（后者仅允许外部 Billing 或已登记低风险 P2）；远程 CI 仍因 GitHub Billing 在 job 启动前失败，本结论不把它计为产品失败，也不伪造绿色。

## 5. 边界声明

- 未修改产品代码、未关闭 issue、未改 `backend/.local` 配置、未重启固定实例。
- 只新增/更新 `verification/2026-11-26-round1/acceptance/` 下的验收证据。
