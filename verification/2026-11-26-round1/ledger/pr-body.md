# Round 1 审核修复：四中心全链路（草案，暂不合并）

## 结论

本轮完成了四中心交叉审核、33 个 GitHub issue 登记、P0/P1 缺陷修复与独立产品验收。Round 2 / Round 3 / Round 4 追加复核后，**独立验收结论仍为“不通过”**（53 项：24 PASS / 25 PARTIAL / 4 BLOCKED / 0 FAIL），因此本 PR 保持 Draft，**不满足合并 main 的条件**。F2 的单类型物化链、ACC-004 专用库全量 backend 与 ACC-002 的 partner v1.1 环境纵切均已实测，但 F3 仍要求数据服务按本体版本查询事实，是唯一阻断。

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
- 防复发 lint：LINT-01..06（KB 编码、404、安全头、A6、AI 白名单、内核 schema version），gate 25/25，自测 19/19。

## 运行态证据

- 固定实例 3103/3104 已重启到 `0b6bbb6d`，冒烟 9/9：登录→工作台、五中心、A6 返回、404、KB 搜索、AI employees、安全头、首页。
- 证据：`verification/2026-11-26-round1/acceptance/runtime-smoke/result.json`。

## 仍阻断合并

- **ACC-001 / F3（唯一阻断）**：数据服务已可发布、审批、invoke，F2 也已物化 135 条事实；但服务 source 仍是 raw asset，不能按 `local-ontology@23.1` 查询语义事实，F3 仍 BLOCKED。
- **ACC-002（PARTIAL、非阻断）**：active model 已补 partner 1.1 的 action.execution、线性 flow、identity runtime 与正式对象发布，capability → proposal → confirm → execute → UI 回执链路实测通过；但这是环境数据纵切，不是应用 authoring，D2 补偿与 F4 AI 版本一致性仍未覆盖，不能写 PASS。证据 `acceptance/addendum-05-app-slice/`。
- **ACC-004 / G2**：已在专用库 `metaontoos_personal_ai_146ddc8ebf` 跑完全量 backend：574 tests / 565 pass / 0 fail / 9 skip / exit 0；9 个 skip 均为未设置 Neo4j 的集成用例。G2 = PASS，ACC-004 关闭；这是本地专用库验收，不是远程 CI。证据 `verification/2026-11-26-round1/acceptance/addendum-04-13/`。
- **外部阻塞**：私有仓库 GitHub Actions 因 Billing/spending limit 全部 job 启动前失败；不能伪造远程绿。

已降级的证据：F2 单类型链路（asset 135 行 → mapping run `669e7554...` committed → `/semantic-data-api/objects` total=135）PASS；ACC-003 降为 PARTIAL；A9 仍 PARTIAL（无 batch 字段、仅单类型）；bound-object published 快照缺 binding 单列 ACC-026 P2；`release-snapshot.json` 为首次 seed 过期证据，单列 ACC-027 P2。

## 合并策略

请勿在本 PR 通过独立验收前合并。下一轮应优先完成 ACC-001/F3 的语义事实数据服务（按模型版本查询、字段权限、分页），再补 ACC-002 的应用 authoring/D2 补偿/F4 AI 版本一致性，由独立产品代理复验后再决定是否合并。

[![](https://img.shields.io/badge/powered_by-dsh-4D6BFE?style=flat-square&logo=deepseek&logoColor=white)](https://github.com/deepseek-ai/deepseek-harness)
