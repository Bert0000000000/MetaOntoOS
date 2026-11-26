# Round 1 审核修复：四中心全链路（草案，暂不合并）

## 结论

本轮完成了四中心交叉审核、39 个 GitHub issue 登记、P0/P1 缺陷修复与独立产品验收。Round 2–6 追加复核后，**独立验收结论仍为“不通过”**（53 项：47 PASS / 6 PARTIAL / 0 BLOCKED / 0 FAIL），因此本 PR 保持 Draft，**不满足合并 main 的条件**。F2、ACC-004、F3 语义数据服务与分页契约、A9 批次追溯、C1–C6/C10、A1/A3/A8/A10、A11/C8 对象级权限、B2/B6、E4、G6/G7 等已独立复签 PASS；当前无 blocking finding，但 D4 生产出网/真实外部 provider、应用 authoring、AI 员工版本绑定、知识接入等 6 项 PARTIAL 未满足“所有 P0/P1 通过”。

## 审核与登记

- 4 个只读审核：本体中心 × 配置中心、数据中心 × 应用/AI、DSH 框架 × 稳定性/门禁、全链路本体产品设计。
- 33 个 issue：#43–#59 为审核缺陷，#60–#75 为 PM 设计缺口；修复/降级/保留映射见 `verification/2026-11-26-round1/ledger/issue-fix-map.md`。
- 验收标准与逐项证据：`verification/2026-11-26-round1/ledger/acceptance-criteria.md`、`verification/2026-11-26-round1/acceptance/report.md`。

## 已修并验证

- DSH `0.2.1-alpha.5` → `0.2.3-alpha.2`，8 个测试文件迁移到 0.2.3 真 API；`npm test --prefix integrations/dsh-workbench` → 584 tests / 583 pass / 0 fail / 1 win32 skip，typecheck 0。
- KB 乱码：拒绝 U+FFFD 入库（422 `INVALID_ENCODING`），修复 3 篇旧演示文档；3103 实测搜索“设备”命中文档、无乱码。
- 缺失模型版本：`GET /models/:id/versions/:version` 返回 404 `MODEL_NOT_FOUND`，不再 200 null。
- 3104 直连安全头：`X-Content-Type-Options: nosniff`、`Cache-Control: no-store`。
- 本体工作台 A6：新增“返回本体列表”与 `closeEditor()`，不丢弃未保存草稿。
- AI 员工代理：宿主白名单补 `GET /employees`。
- 登录配置读取：8s 超时 + “重新加载”，避免无限转圈。
- 数据服务语义来源：新增 `semantic`（固定本体 `modelVersion`+`typeId`），经 `PlatformKernelService` 单 lease 读取已发布对象、按 `object:read` 字段授权、hidden 列整列省略；支持 `page/pageSize`、`total/totalPages`，越界/超服务上限/混用 `limit` 均 422，replay 冻结分页。
- 个人运行容器：HEALTHCHECK 探测实际桥接地址（`os.networkInterfaces()`，非固定 127.0.0.1）。
- AI 本体查询：运行时代理放行有界只读 kernel/semantic GET（query 白名单、无 account-match 头），binding key 纳入会话过期时间；Chrome 实测 Agent 可返回 6 个设备对象、字段与实例。证据 `acceptance/ai-ontology-tool-fix/`。
- 共享 workspace 锁：授权读 `FOR SHARE` → `FOR KEY SHARE`，写事务 `FOR UPDATE` → `FOR NO KEY UPDATE`；锁探针旧锁 2s 超时、新锁 25ms；#82 已关闭。
- 启动日志：`scripts/log-prefix.cjs` 给 `api.log`/`platform.log` 每行加 UTC 时间戳；#53 已关闭。
- 防复发 lint：LINT-01..08 + LOCK-01（KB 编码、404、安全头、A6、AI 白名单、内核 schema version、个人运行时桥接地址、包装数据库取消错误、共享 workspace 锁级别），gate 28/28。

## 运行态证据

- 固定实例 3103/3104 运行状态与当前 HEAD 对齐（验收证据 docs 提交不改变产品代码）；冒烟、F3、C5、C6、D4、C8、A3、A8、A10、B2、C 组、B6、E4、G6/G7 探针均实际运行。
- 证据：`verification/2026-11-26-round1/acceptance/{runtime-smoke,f3-semantic,addendum-07-f3-pagination,addendum-08-c6-compute,addendum-09-c5-quality,addendum-10-d4-local,c8-field-mask,c8-object-denial,a3-republish,a8-compare,a10-impact,b2-history,c4-run-record,round6-probes,addendum-11-round6,addendum-12-round6-resign,addendum-13-a3-republish,addendum-19-c-group,b6-runtime-rollout,addendum-21-object-grant,addendum-22-c8-object-grant,c8-object-grant,ai-ontology-tool-fix,lock-contention}/`。

## 仍不满足合并门槛

- **剩余 6 项 PARTIAL（均非阻断）**：D1（应用 authoring）、D2（失败补偿）、D3（知识接入强制经数据中心）、D4（生产出网/真实 provider）、F4（AI 员工本体版本绑定）、F5（旧消费方过渡）。
- **B6（DSH 配置回滚）已独立 PASS**：`dsh-rollback` 以新版本恢复上一生效内容，旧版本指针保留；运行态 v25→v26/v27 发布→回滚 v28 恢复 v26→二次回滚 v29→cleanup v30，runtime appliedVersion 与新会话读回一致，`matchesInitial=true`。证据 `acceptance/addendum-20-b6-rollback/`。
- **D4a（AI 异常/密钥/本地目的地）已 PASS**：隔离子进程 provider 验证 429/503/超时/未批准 origin 的明确错误码、密钥不回显、provider 只收到批准调用；但生产安全组/防火墙/代理与真实外部 provider 未验证（ACC-032 P2），D4 整体不能写生产就绪。
- **C5（质量规则字段定位）已独立 PASS**：dataset `d73f0ef9…` 配置 `missing(/note)`、`range(/amount,0..100)`，quality-check 2 条 issue 定位 `row:2,/note`、`row:3,/amount`，不回显原值；证据 `acceptance/addendum-09-c5-quality/`。本机 test origin 为临时批准并已恢复，不代表生产出网能力（ACC-031 P3）。
- **C6（运算可复现）已独立 PASS**：definition `c9d0a542…` 两次独立 run 输出 sha256 同为 `c7a31c63…`，重放同 run；rev1→rev2 后旧 run 仍钉 rev1、新 run 钉 rev2；证据 `acceptance/addendum-08-c6-compute/`。run evidence 未单列 sourceRevision/sourceDigest（ACC-030 P3）。
- **ACC-002（PARTIAL、非阻断）**：partner 1.1 的 action.execution、线性 flow、identity runtime 与正式对象发布已构造，capability → proposal → confirm → execute → UI 回执链路通过；但这是环境数据纵切，不是应用 authoring，D2 补偿与 F4 AI 版本一致性仍未覆盖，不能写 PASS。证据 `acceptance/addendum-05-app-slice/`。
- **ACC-004 / G2**：专用库 `metaontoos_personal_ai_146ddc8ebf` 全量 backend 574/565/0 fail/9 skip；9 skip 为未设置 Neo4j 的集成用例；这是本地专用库验收，不是远程 CI。证据 `acceptance/addendum-04-13/`。
- **ACC-001 / F3 / C7**：已独立复签 PASS 并关闭。语义服务 `32ce328b…`（`local-ontology@23.1`/`object-poc-material`）2 行；分页 135 行/68 页不重不漏；pageSize 超限/越界/`limit` 混用 422。证据 `acceptance/addendum-07-f3-pagination/`；GitHub #77 关闭。
- **外部阻塞**：私有仓库 GitHub Actions 因 Billing/spending limit 全部 job 启动前失败；不能伪造远程绿。

已降级的证据：F2 单类型链路（asset 135 行 → mapping run `669e7554...` committed → `/semantic-data-api/objects` total=135）PASS；ACC-003 降为 PARTIAL；A9 已 PASS（物化对象 source 含稳定 `batchId`，旧对象读取时按 mappingRunId/planDigest/inputDigest 派生；多类型/关系覆盖仍归 ACC-003）；bound-object published 快照缺 binding 单列 ACC-026 P2；`release-snapshot.json` 为首次 seed 过期证据，单列 ACC-027 P2；语义服务 >1000 对象且带 filter 时 total 可能低估，单列 ACC-029 P2。

## 合并策略

请勿在本 PR 通过独立验收前合并。下一轮应优先实现应用 authoring（D1/D2）、知识接入强制经数据中心（D3）、AI 员工本体版本绑定（F4）、旧消费方过渡（F5），并补 D4 的真实外部 provider/生产出网证据；由独立产品代理复验后再决定是否合并。

[![](https://img.shields.io/badge/powered_by-dsh-4D6BFE?style=flat-square&logo=deepseek&logoColor=white)](https://github.com/deepseek-ai/deepseek-harness)
