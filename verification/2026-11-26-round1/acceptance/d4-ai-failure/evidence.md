# D4 本地验证：AI 供应商故障、密钥不回显与目的地策略

时间：2026-11-26 07:11（Asia/Shanghai）
运行态：3103/3104 `162509df`；HEAD `162509df`。
结论：**D4a 本地 PASS；D4 整体仍为 PARTIAL/BLOCKED**，因为真实 provider 和生产出网策略未验证。

## 一、单测

```text
cd backend
npx tsx --test tests/ai-model-transport.test.ts
tests 4
pass 4
fail 0
```

覆盖：429→`PROVIDER_RATE_LIMITED`、503→`PROVIDER_UNAVAILABLE`、超时→`PROVIDER_TIMEOUT`、307→`PROVIDER_REDIRECT`、非法响应→`INVALID_PROVIDER_RESPONSE`；错误对象不含 key。目的地策略覆盖未批准 origin、私网/环回/链路本地解析、私网 allowlist 拒绝。

## 二、本地运行态

脚本：`tools/probe-d4-local.mjs`；结果：`acceptance/d4-local/result.json`。
隔离 AI provider：`127.0.0.1:3138`，仅临时加入私有配置 `modelNetwork.allowedOrigins`（带 pinned address `127.0.0.1`），跑完已恢复。

| 场景 | 运行态结果 | 错误码 |
|---|---|---|
| 正常 | `succeeded`，输出 `OK` | — |
| HTTP 429 | `failed` | `PROVIDER_RATE_LIMITED` |
| HTTP 503 | `failed` | `PROVIDER_UNAVAILABLE` |
| 超时 | `unknown` | `PROVIDER_TIMEOUT` |
| 未批准 origin `127.0.0.1:3139` | `failed` | `MODEL_ORIGIN_NOT_APPROVED` |

- provider 在 429/503 响应体中注入随机 secret；所有 call 记录均未出现该 secret（`noSecretLeak=true`）。
- provider 只收到 4 次已批准 origin 的调用；未批准 origin 在连接前被拒绝（`providerSawOnlyApprovedCalls=true`）。
- 5 个临时模型资源跑完后已 `disabled`；未删除数据库记录，避免直改。

## 三、环境恢复

`acceptance/d4-local/config-boundary.json`：

- `modelNetworkPresent=false`、`localD4OriginPresent=false`
- `dataNetworkPresent=false`
- 3103/3104 `runningRevision=162509df`，健康

## 四、仍不能证明

1. 真实 AI provider 的网络超时/429 运行态表现（本机 fixture 不是外部供应商）。
2. 腾讯云生产出站策略（安全组/防火墙/代理）的拒绝证据。
3. 独立产品代理复签。

因此本地验证把 D4 的故障码与密钥边界补齐，但不能把 D4 整体写成 PASS；生产出网仍单列。
