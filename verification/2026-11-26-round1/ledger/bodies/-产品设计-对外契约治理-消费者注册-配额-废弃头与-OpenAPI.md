## P1 产品设计缺口 · 对外契约治理：消费者注册、配额、废弃头与 OpenAPI

> 来源：PM 全链路本体管理设计评估。此项尚未实现，不代表当前代码已有该能力。

### 用户故事
作为应用开发者，我需要注册我的消费者、锁定 API 版本、在废弃前收到通知，并通过契约测试保证升级不破坏我。

### 当前缺口
无消费者注册；无 Deprecation/Sunset 响应头；无 OpenAPI；内部 200 null 与对外 404 混用；限流只有全局 120 req/min，无消费者级配额；版本兼容只靠文档承诺。

### 期望能力
消费者注册（consumerId/类型/owner/固定 releaseId 或 apiVersion/配额/状态）；宿主注入内部消费者头；未注册消费者限制访问；Deprecation/Sunset/Link 头；统一 404 与错误码；OpenAPI 与契约测试；旧 API 版本至少保留一个发布周期。

### 验收标准
- 未注册消费者访问对象返回 403 CONSUMER_NOT_REGISTERED（或按策略只读 catalog）
- 废弃元素响应含 Deprecation/Sunset 头，符合 RFC 8594
- OpenAPI 与实现一致，契约测试覆盖所有错误码/分页/限流/版本头
- 消费者级配额超限返回 429，计数可按消费者查询
- 未知资源统一 404，不再返回 200 null

### 行业参考
Apigee/企业 API 产品生命周期；RFC 8594 Sunset header；OpenAPI 契约测试；Palantir Foundry 的 API 版本与消费者治理

### 建议落点
- `docs/api/2026-10-30-semantic-service-contract.md`
- `backend/src/ontology-kernel/controller.ts`
- `backend/src/ontology-kernel/platform-service.ts`
- `integrations/dsh-workbench/src/ontology-api-host.mjs`
- `integrations/dsh-workbench/src/semantic-api-host.mjs`
- `backend/tests/（契约测试）`

---
来源：P1-05 · verification/2026-11-26-round1/pm/ontology-fullchain-design.md。