## 19. Addendum 2026-11-26T06:50+08:00 — C5 质量规则/字段定位独立复签（ACC-006 关闭）

### 19.1 判定

| 项 | 复核前 | 本次 |
| --- | --- | --- |
| C5 质量规则/结果定位到字段 | BLOCKED | **PASS** |
| ACC-006（C5） | P2（未验证） | **PASS，非阻断，关闭** |
| ACC-031（C5 环境边界） | — | 新增 P3，非阻断 |

C5 要求“规则可配置并产出结果；异常可定位到具体对象/字段”。本次通过公开 data-api 只读读回：

- dataset `d73f0ef9…` status `active`，qualityPolicy `off`，3 fields（`/id`、`/amount`、`/note`），2 条规则持久化；
- `rule_missing1`（missing，`/note`）与 `rule_range1`（range，`/amount`）均在规则列表中；
- sync run `4b5f4774…` `succeeded` rowCount 3；
- latest quality-check `failed`，rowCount 3，issueCount 2，scope `all-committed-rows`，ruleVersion `a1eae6a6…`；
- issue 分别定位 `row:2 / columnIds:["/note"] / 必填列为空。` 与 `row:3 / columnIds:["/amount"] / 值超出允许的数字范围。`；
- 检查结果不含原始值 `2026-01-01` / `"bad"`。

因此 C5 转 PASS；定位粒度为“数据集内行号 + 字段路径”，该 copy dataset 无业务对象 ID 列，未提供对象 ID，不影响字段级定位结论。

### 19.2 环境边界

lead 为访问本机 HTTP source 临时在私有运行配置加入 `dataNetwork.allowedOrigins: http://127.0.0.1:3137`，跑完已恢复并重启。独立复查 `backend-config.json`：无 `dataNetwork` 键、不含 `3137`，3103/3104 healthy（`c5-quality/config-boundary.json`）。本证据只证明 C5 质量规则/字段定位功能，**不证明生产出网策略或跨网络 source 能力**；该边界登记为 ACC-031 P3，不改变 C5 PASS。

### 19.3 统计与结论

- 53 项：**28 PASS / 24 PARTIAL / 1 BLOCKED（D4）/ 0 FAIL**；无 blocking finding。
- 总体验收仍为**不通过**：D4（AI 异常/超时/限流/密钥不回显/出网）仍 BLOCKED，不满足“所有 P0/P1 通过”；也不满足“有条件通过”的限定。
- 证据：`c5-quality/result.json`、`c5-quality/verify-c5-independent.mjs`、`c5-quality/independent.json`、`c5-quality/config-boundary.json`、`tools/probe-c5-quality.mjs`。
