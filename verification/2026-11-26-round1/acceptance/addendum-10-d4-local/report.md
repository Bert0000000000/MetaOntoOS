STATUS: SIGNED

# Addendum 10 — D4 本地 AI 故障/密钥/目的地策略独立复核

- 时间：2026-11-26T07:15+08:00
- 产品 HEAD：`7d2ab123fee2f627a7e18f184be2a06819eea6f5`（提交内容仅 4 个验收证据文件；无产品代码差异）
- 运行态：`162509dfb2d1e4329f1cab9b72480040b9959fb9`；3103/3104 healthy（`npm run dev:status --silent`、HTTP 200）
- 结论：**D4a 本地 PASS；D4 整体 PARTIAL**。总体验收仍为**不通过**；D4 生产出网（安全组/防火墙/代理）与真实外部 provider 未验证，不能写成 D4 整体 PASS。

## 1. D4a 本地 PASS（独立复核）

| 场景 | 独立读回 | 断言 |
| --- | --- | --- |
| 正常调用 | `5a388d8d…` status `succeeded`，output `OK` | `okSucceeded=true` |
| HTTP 429 | `76d8351c…` status `failed`，errorCode `PROVIDER_RATE_LIMITED` | `rateLimited=true` |
| HTTP 503 | `7f644775…` status `failed`，errorCode `PROVIDER_UNAVAILABLE` | `unavailable=true` |
| 超时 | `3354b3eb…` status `unknown`，errorCode `PROVIDER_TIMEOUT` | `timeout=true` |
| 未批准 origin 3139 | `196c1dc9…` status `failed`，errorCode `MODEL_ORIGIN_NOT_APPROVED` | `originRejected=true` |
| 密钥不回显 | 5 条 call 记录均无 `d4-local-secret-*` 片段 | `noSecretLeak=true` |
| 资源清理 | 5 个临时 model 资源均 `disabled` | `resourcesDisabled=true` |

独立证据：`acceptance/d4-local/verify-d4-independent.mjs` → `acceptance/d4-local/independent.json`（只读 GET model-calls/resources，未重跑 provider）。lead 证据 `acceptance/d4-local/result.json` 的 checks 全部 true，且与独立读回一致。

单测：`cd backend && npx tsx --test --test-concurrency=1 tests/ai-model-transport.test.ts` → **4/4 pass**，覆盖 429/503/超时/307/非法响应及未批准 origin/私网解析策略。

## 2. D4 整项判定：PARTIAL

D4 的三段要求：

1. 失败/超时/限流可诊断：**本地 PASS**（结构化错误码，超时区分 `unknown`）。
2. 密钥不回显：**本地 PASS**（provider 注入的随机 secret 未出现在调用记录；仅保留 opaque `credentialRef`）。
3. 出网策略受控：**仅本地目的地策略 PASS**（未批准 loopback origin 在连接前被拒绝）；**腾讯云生产安全组/防火墙/代理与真实外部 provider 未验证**。

因此 D4 不能判 PASS；但它也不是完全无证据的 BLOCKED：本地运行态与单测已覆盖故障码、密钥、目的地策略三条主路径，剩余缺口是生产网络/真实供应商环境。按本报告一贯口径判 **PARTIAL**，不写成 PASS。

## 3. 环境边界

- 临时 `modelNetwork.allowedOrigins: http://127.0.0.1:3138` 仅用于隔离 fixture；跑完已恢复。
- 独立检查 `backend-config.json`：无 `modelNetwork`、无 `dataNetwork`、不含 `3138`/`3139`；3103/3104 healthy。
- 该临时批准**不代表生产出网能力**；不得把 D4a 本地 PASS 写成生产安全组/防火墙/代理已验证。

## 4. 统计与结论

- D4a PASS；**D4 PARTIAL**（生产出网/真实外部 provider 未验证）；新增 ACC-032 P2 记录该缺口。
- 53 项：**28 PASS / 25 PARTIAL / 0 BLOCKED / 0 FAIL**；无 blocking finding。
- 总体验收：**不通过**。D4 由 BLOCKED 收窄为 PARTIAL，但仍不满足“所有 P0/P1 通过”；也没有达到“有条件通过”的限定（D4 生产出网不是外部 Billing，且仍有其他 PARTIAL 核心项）。

## 5. 证据

- `acceptance/d4-local/result.json`、`config-boundary.json`、`verify-d4-independent.mjs`、`independent.json`
- `acceptance/d4-ai-failure/evidence.md`
- `tools/probe-d4-local.mjs`
- `backend/tests/ai-model-transport.test.ts` 运行日志：`acceptance/logs/backend-ai-model-transport.log` → 4/4 pass（EXIT=0）
