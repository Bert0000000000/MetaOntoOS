# Addendum 09 — C5 质量规则/字段定位独立复签

STATUS: DONE

- 时间：2026-11-26T06:50+08:00
- 运行态：`b98df28f3cd89dde98a2a8668bcbd7fe2e35a625`（3103/3104 healthy）
- 复核方式：只读 Playwright 登录后经公开 `data-api` 读取 dataset / run / latest quality-check / source list；未创建、未修改、未重跑质量检查。
- 结论：**C5 PASS；ACC-006 关闭（非阻断）。** 总体验收仍为**不通过**，仅 D4 仍 BLOCKED。

## 1. 独立读取结果

| 对象 | 结果 |
| --- | --- |
| dataset `d73f0ef9…` | status `active`；qualityPolicy `off`；3 fields（`/id`、`/amount`、`/note`）；2 rules |
| rule `rule_missing1` | type `missing`，columnIds `["/note"]`，enabled true |
| rule `rule_range1` | type `range`，columnIds `["/amount"]`，enabled true |
| sync run `4b5f4774…` | status `succeeded`，rowCount 3 |
| latest quality-check | status `failed`，rowCount 3，issueCount 2，scope `all-committed-rows`，ruleVersion `a1eae6a6…` |
| issue `rule_missing1` | `row: 2`，`columnIds: ["/note"]`，message `必填列为空。` |
| issue `rule_range1` | `row: 3`，`columnIds: ["/amount"]`，message `值超出允许的数字范围。` |
| 原始值泄漏 | 检查结果不含 `2026-01-01`、不含 `"bad"`；通过 |
| source | list 中存在且 status `active`；dataset 的 source 引用可追溯 |

独立断言全部为 true，证据：`acceptance/c5-quality/independent.json`（`verify-c5-independent.mjs` 生成）。

## 2. C5 判定

C5 要求“规则可配置并产出结果；异常可定位到具体对象/字段”。本次独立读回满足：

- 两条规则按字段配置且持久化可读回（`/note`、`/amount`）；
- 手动 quality-check 产出失败结果，2 条 issue 分别定位到**行号 + 字段路径**；
- 同一 dataset 的检查上下文（dataset/run/ruleVersion/scope）完整；
- 结果不回显原始值，避免质量证据泄漏数据。

因此 **C5 由 BLOCKED 改判 PASS**。定位粒度是“数据集内行号 + 字段路径”；该 copy dataset 没有业务对象 ID 列，未提供对象 ID，但这不妨碍字段级定位。

## 3. 环境边界（不写成生产能力）

- 本次 HTTP source 使用 `http://127.0.0.1:3137`，lead 为让后端访问本机测试源**临时**在私有运行配置加入 `dataNetwork.allowedOrigins`，跑完已恢复并重启。
- 独立复核：`backend-config.json` 当前无 `dataNetwork` 键、不含 `3137`（`c5-quality/config-boundary.json`）；3103/3104 healthy。
- 因此本证据只证明 C5 质量规则/字段定位功能；**不证明生产出网策略、生产 source 白名单或跨网络连接能力**。该边界登记为 ACC-031（P3，非阻断），不改变 C5 PASS。

## 4. 统计

- C5 PASS；ACC-006 PASS/关闭；新增 ACC-031 P3（环境边界）。
- 53 项：**28 PASS / 24 PARTIAL / 1 BLOCKED（D4）/ 0 FAIL**；无 blocking finding。
- 总体验收：**不通过**（D4 未验证，不满足“所有 P0/P1 通过”；也不满足“有条件通过”的限定）。

## 5. 证据

- `acceptance/c5-quality/result.json`（lead 探针结果）
- `acceptance/c5-quality/verify-c5-independent.mjs` / `independent.json`（本次独立读回）
- `acceptance/c5-quality/config-boundary.json`
- `verification/2026-11-26-round1/tools/probe-c5-quality.mjs`
