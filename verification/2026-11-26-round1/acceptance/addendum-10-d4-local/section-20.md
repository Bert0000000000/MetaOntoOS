## 20. Addendum 2026-11-26T07:15+08:00 — D4 本地故障/密钥/目的地策略独立复核（D4a PASS，D4 PARTIAL）

### 20.1 判定

| 项 | 复核前 | 本次 |
| --- | --- | --- |
| D4a 本地：故障码/超时/限流/密钥/目的地策略 | 未验证 | **PASS** |
| D4 整体 | BLOCKED | **PARTIAL** |
| ACC-008（D4） | P2，未验证 | **PARTIAL，非阻断（本地 PASS，生产出网未验证）** |
| ACC-032（D4 生产出网/真实 provider） | — | 新增 P2，非阻断 |

D4a 独立读回（`d4-local/independent.json`）：

- ok `succeeded` / `OK`；429 `failed/PROVIDER_RATE_LIMITED`；503 `failed/PROVIDER_UNAVAILABLE`；超时 `unknown/PROVIDER_TIMEOUT`；未批准 origin 3139 `failed/MODEL_ORIGIN_NOT_APPROVED`；
- 5 条 call 记录均无 `d4-local-secret-*`；5 个临时 model 资源均 `disabled`；
- lead `result.json` checks 全部 true，独立读回一致；`backend/tests/ai-model-transport.test.ts` 4/4 pass。

### 20.2 D4 为何不是 PASS

D4 还要求“出网策略受控”。本次只验证了应用层目的地策略（未批准 loopback origin 在连接前被拒绝）；腾讯云生产安全组/防火墙/代理、真实外部 provider 的网络超时/429 行为未验证。因此 D4 为 **PARTIAL**：本地故障码、密钥不回显、目的地策略三条主路径已 PASS，生产出网与真实供应商仍单列。

### 20.3 环境恢复

- 临时 `modelNetwork.allowedOrigins: http://127.0.0.1:3138` 已恢复；独立检查 `backend-config.json` 无 `modelNetwork`/`dataNetwork`/`3138`/`3139`；3103/3104 healthy（`d4-local/config-boundary.json`）。
- 该临时批准不代表生产出网能力；ACC-032 P2 记录生产安全组/防火墙/代理与真实 provider 未验证，非阻断。

### 20.4 统计与结论

- 53 项：**28 PASS / 25 PARTIAL / 0 BLOCKED / 0 FAIL**；无 blocking finding。
- 总体验收仍为**不通过**：D4 由 BLOCKED 收窄为 PARTIAL，但仍不满足“所有 P0/P1 通过”；也不满足“有条件通过”的限定。
- 证据：`d4-local/result.json`、`d4-local/config-boundary.json`、`d4-local/verify-d4-independent.mjs`、`d4-local/independent.json`、`d4-ai-failure/evidence.md`、`tools/probe-d4-local.mjs`。
