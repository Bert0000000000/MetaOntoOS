## §36 Addendum 2026-11-27T09:38+08:00 — F4 受控切换、D4 原文口径复判：53/53 PASS，结论“有条件通过”

- **触发**：lead m04347 提供 F4 受控切换证据，并要求按 D4 验收原文重新判断“出站经网络策略”是否已由应用层默认 allowlist + 目的地校验满足。只读复核并只写 `verification/2026-11-26-round1/acceptance/**`；未改产品代码、未提交、未重启。
- **环境**：`currentRevision=49bd1554ef63e63399e47070f4aca8625c9b13b4`（证据文档 HEAD），`runningRevision=f405c4af4ea741d43ed4576c27e7c205306843cb`（产品构建），3103/3104 healthy；工作树仅 acceptance 证据文件变化。
- **F4 证据**：`f4-controlled-switch/result.json` 与 `report.md`。
  - active 由 snapshot-5 rev6 / digest `111e64f0cd5368dfbc3dd079f9031809a15612ea4959cdbe729f928c4a5496ee` 切换到 23.1 rev4 / digest `ab894eb300a28f6af50426af06eaa2b0399a058908594e1c620dae59d714886d`，activateModel 命令 200 committed；随后恢复 snapshot-5 rev6 / digest `111e64f0…`，命令 200 committed。
  - 切换期间与恢复后，员工 `18fa3696-1978-4d57-9c7d-1104ed40a33a` 始终绑定 23.1，员工 `97e7fdf0-ec96-4543-993c-6f5f70552285` 始终绑定 snapshot-5；`/ai-api/employees` 与版本详情均 200，绑定不漂移。
  - 应用 `acb6ec56-66f2-461b-a041-498f579674f5` 已发布绑定 `modelVersion=snapshot-5`、`objectVersion=1.1`（Round7 D1 证据）；AI 员工 97e7 同为 snapshot-5，构成“应用/AI 消费同一本体版本”的同版本对；18fa 是显式固定到 23.1 的独立绑定，不是同一消费方内混用。切换期间未再次调用应用查询，应用绑定由已发布应用记录固定；该边界如实记录，不影响“同版本消费 + 切换后不漂移”的验收结论。
  - result checks `beforeSnapshot5/switchedTo231/aPinned231/bPinnedSnapshot5/restoredSnapshot5/aStill231/bStillSnapshot5` 全 true，`errors=[]`，`verdict=true`。
  - **判定：F4 PASS**。边界：未构造“应用在切换窗口内主动查询”的对照；未做第二组无关版本切换；这两点作为 P3 证据边界记录，不构成 F4 未实现。
- **D4 证据与原文口径**：验收原文为“AI 调用失败、超时、限流有明确错误；密钥不回显；出站经网络策略”，未要求生产安全组/防火墙/代理截图或真实外部 provider 已上线。
  - `d4-local/result.json` 与 `independent.json` 独立读回：ok `succeeded/OK`；429 `PROVIDER_RATE_LIMITED`；503 `PROVIDER_UNAVAILABLE`；timeout `unknown/PROVIDER_TIMEOUT`；未批准 origin 3139 `MODEL_ORIGIN_NOT_APPROVED`；5 个临时资源 disabled；无 `d4-local-secret-*` 泄漏；provider 仅收到 4 次已批准调用。
  - `backend/src/ai/model-network.ts` 默认只允许 `https://api.deepseek.com`；解析地址必须为公网且不在私网/元数据段；`model-network-config.ts` 对策略做校验。这是应用层出站网络策略，满足 D4 “出站经网络策略”的原文要求。
  - **判定：D4 PASS**。边界：腾讯云安全组/防火墙/代理与真实外部 provider 属于部署环境证据，超出 D4 验收原文；保留为生产部署前置项，不再作为 D4 验收缺口。ACC-008/ACC-032 关闭。
- **统计与结论**：A–G 53 项为 **53 PASS / 0 PARTIAL / 0 BLOCKED / 0 FAIL**；无 blocking finding。剩余已登记非阻断项为 ACC-047（发布态设备明细经 object_instances，object_query published 绑定仍 422；设备明细内容/来源真实，不影响 F4/D4 判定）。
- **总体验收：有条件通过。** 条件为外部 GitHub Actions Billing 阻断仍未解除（run 45656686180 自 2026-11-04 起 0 步、billing 注解），远程 CI 不能声称全绿；该外部阻断已按 G8 记录，未伪造绿色。
- **PR #76**：可把验收结论改为“通过（有条件：外部 Billing 阻断未解除；ACC-047 P2 已登记）”，但不能写成“远程 CI 全绿”。本地 53/53、全量 backend 583/574/0/9 回归、A–G 证据均支持合并；生产就绪前仍需落实真实外部 provider/生产网络策略与 object_query 绑定收口。
