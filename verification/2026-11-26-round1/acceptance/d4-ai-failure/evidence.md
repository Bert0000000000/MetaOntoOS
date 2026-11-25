# D4（部分）：AI 供应商故障与目的地策略单测证据

时间：2026-11-26 06:56（Asia/Shanghai）
运行态：3103/3104 `b98df28f`；HEAD `7df2ee11` + 本文件所在提交。

## 命令与结果

```text
cd backend
npx tsx --test tests/ai-model-transport.test.ts
tests 4
pass 4
fail 0
```

## 覆盖的故障

- HTTP 429 → `PROVIDER_RATE_LIMITED`（retryable）
- HTTP 503 → `PROVIDER_UNAVAILABLE`（retryable）
- 请求超时 → `PROVIDER_TIMEOUT`
- 307 重定向 → `PROVIDER_REDIRECT`，不跟随第二次请求
- 非法/空 JSON → `INVALID_PROVIDER_RESPONSE`
- 错误对象不包含 provider key（`!JSON.stringify(e).includes(key)`）

## 覆盖的目的地策略

- 未批准 origin → `MODEL_ORIGIN_NOT_APPROVED`，且不触发 DNS
- 公网域名解析到私网/环回/链路本地/组播/保留地址 → `MODEL_DESTINATION_BLOCKED`
- 私网地址即使被显式加入 allowlist 仍拒绝

## 仍不能证明（D4 保持 BLOCKED）

1. 真实 provider 的网络超时/429 运行态表现，而非本机 fixture。
2. 生产腾讯云出站网络策略（安全组/防火墙/代理）的拒绝证据。
3. 独立产品代理对上述单测与运行态注入的复签。

因此本文件只把“故障码与密钥不回显”的单测覆盖补齐，不能据此把 D4 写成 PASS。
