# Addendum 25 — F4 受控切换 / D4 原文口径复判

STATUS: DONE

## 结论

- **F4 PASS**：active snapshot-5 rev6 → 23.1 rev4 → 恢复 snapshot-5 rev6；切换期间/恢复后两名 AI 员工分别保持 18fa=23.1、97e7=snapshot-5，绑定不漂移；应用与 97e7 均为 snapshot-5，构成同一版本消费对。
- **D4 PASS**：按验收原文，429/503/timeout 错误映射、未批准 origin 拒绝、私网/metadata 阻断、响应体与日志密钥不回显均已验证；`model-network.ts` 默认仅允许 `https://api.deepseek.com` 并校验解析地址，属于“出站经网络策略”。生产安全组/防火墙/代理不属于 D4 原文，转为部署前置项。
- **统计**：53 PASS / 0 PARTIAL / 0 BLOCKED / 0 FAIL；无 blocking finding。
- **总体验收：有条件通过**；唯一外部阻断为 GitHub Actions Billing（远程 CI 0 步），不伪造绿色。
- **PR #76**：可改为“通过（有条件：外部 Billing 阻断未解除；ACC-047 P2 已登记）”，但不能声称远程 CI 全绿。

## 证据

- `f4-controlled-switch/result.json`、`f4-controlled-switch/report.md`
- `f4-ontology-binding.json`、`round7-verify.json`（app snapshot-5；employees 23.1/snapshot-5）
- `d4-local/result.json`、`d4-local/independent.json`、`addendum-10-d4-local/report.md`
- `backend/src/ai/model-network.ts`、`backend/src/ai/model-network-config.ts`
- 报告正文：§36；覆盖矩阵：`coverage.json`；问题清单：`findings.json`

## 边界

- F4 未在切换窗口内主动查询应用，应用绑定取自已发布应用记录；未做第二组无关版本切换。记为 P3 证据边界。
- D4 的生产网络策略/真实外部 provider 属部署环境，不在验收原文；保留为生产就绪前置项。
- ACC-047：设备明细经 `object_instances` 返回 3 条，`object_query` published 绑定仍 422；内容与来源真实，作为 P2 非阻断登记。
