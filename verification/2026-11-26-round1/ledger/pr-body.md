# Round 1 审核修复：四中心全链路（草案，暂不合并）

## 结论

本轮完成了四中心交叉审核、33 个 GitHub issue 登记、P0/P1 缺陷修复与独立产品验收。**独立验收结论为“不通过”**（53 项：22 PASS / 22 PARTIAL / 9 BLOCKED / 0 FAIL），因此本 PR 保持 Draft，**不满足合并 main 的条件**。

## 审核与登记

- 4 个只读审核：本体中心 × 配置中心、数据中心 × 应用/AI、DSH 框架 × 稳定性/门禁、全链路本体产品设计。
- 33 个 issue：#43–#59 为审核缺陷，#60–#75 为 PM 设计缺口；修复/降级/保留映射见 `verification/2026-11-26-round1/ledger/issue-fix-map.md`。
- 验收标准与逐项证据：`verification/2026-11-26-round1/ledger/acceptance-criteria.md`、`verification/2026-11-26-round1/acceptance/report.md`。

## 已修并验证

- DSH `0.2.1-alpha.5` → `0.2.3-alpha.2`，8 个测试文件迁移到 0.2.3 真 API；`node --test integrations/dsh-workbench/test/*.test.mjs` → 580 tests / 579 pass / 0 fail / 1 win32 skip，typecheck 0。
- KB 乱码：拒绝 U+FFFD 入库（422 `INVALID_ENCODING`），修复 3 篇旧演示文档；3103 实测搜索“设备”命中文档、无乱码。
- 缺失模型版本：`GET /models/:id/versions/:version` 返回 404 `MODEL_NOT_FOUND`，不再 200 null。
- 3104 直连安全头：`X-Content-Type-Options: nosniff`、`Cache-Control: no-store`。
- 本体工作台 A6：新增“返回本体列表”与 `closeEditor()`，不丢弃未保存草稿。
- AI 员工代理：宿主白名单补 `GET /employees`。
- 登录配置读取：8s 超时 + “重新加载”，避免无限转圈。
- 个人运行容器：HEALTHCHECK TCP 3080。
- 防复发 lint：LINT-01..05（KB 编码、404、安全头、A6、AI 白名单），gate 24/24，自测 19/19。

## 运行态证据

- 固定实例 3103/3104 已重启到 `0b6bbb6d`，冒烟 9/9：登录→工作台、五中心、A6 返回、404、KB 搜索、AI employees、安全头、首页。
- 证据：`verification/2026-11-26-round1/acceptance/runtime-smoke/result.json`。

## 仍阻断合并

- **ACC-002**：应用中心无正式动作；active model 缺 actions/flows/identityRules/sources/bindings，单靠执行策略无法补齐。
- **ACC-003 / F3**：mapping 已能 `ready → committed` 并产出 `materializeObjects` 回执，但对象查询仍因 `BOUND_OBJECT_UNBOUND`（无 binding）与 `BOUND_VALUE_INVALID`（数值列空值）不可读；F2/F3/A9 无法验收。
- **ACC-004**：全量 backend 17 项需专用验收库 + `METAONTOOS_ACCEPTANCE_MUTATIONS=true`，本轮未跑，不能写成全量通过。
- **外部阻塞**：私有仓库 GitHub Actions 因 Billing/spending limit 全部 job 启动前失败；不能伪造远程绿。

## 合并策略

请勿在本 PR 通过独立验收前合并。下一轮应优先完成 ACC-002 的应用/流程/身份规则纵切、ACC-003 的 binding 与数值质量治理、ACC-004 的专用验收库全量测试，再由独立产品代理复验。

[![](https://img.shields.io/badge/powered_by-dsh-4D6BFE?style=flat-square&logo=deepseek&logoColor=white)](https://github.com/deepseek-ai/deepseek-harness)
