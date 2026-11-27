# Round 1 全链路审核与修复：四中心交付

## 结论

- 独立产品验收 **53/53 PASS**：53 PASS / 0 PARTIAL / 0 BLOCKED / 0 FAIL，blocking findings = 0。
- 总体验收为 **通过（有条件）**：功能与运行态验收全部通过；唯一外部阻断是 GitHub Actions 因 Billing 在 0 steps 失败，不能声称远程 CI 全绿。用户已明确“不处理 CI”，本地/运行态门禁按本仓库标准全绿。
- PR #76 可进入合并流程；合并后 main 为 53/53 验收状态。

## 覆盖范围

- 本体中心：A1/A3/A8/A9/A10/A11；对象级授权、版本对比、批次追溯、影响分析、发布幂等。
- 数据中心：C1–C10；语义数据服务、分页、字段掩码、质量规则、运算复现、运行证据、来源追溯。
- 应用中心：D1/D2；应用/流程/表单/任务 authoring、发布校验、提案执行、回执与显式补偿。
- AI 中心：D3/D4；知识接入强制经数据中心、AI 员工本体版本绑定、故障码/超时/限流/密钥/出网策略。
- DSH/共享配置：B2/B6、E4、G6/G7；历史字段级 before/after、DSH 配置回滚、健康检查、仓库卫生与 issue 映射。
- 跨中心：F1–F6；同版本消费、旧消费方受控过渡、影响分析与运行态证据。

## 关键实现与修复

- 语义数据服务 source（F3/C7）：固定 `modelVersion`+`typeId`，经 `PlatformKernelService.semanticTable` 单 lease 读取已发布对象，按 `object:read` + 字段掩码；支持 `page/pageSize`、`total/totalPages`，越界/超服务上限/混用 `limit` 均 422，replay 冻结分页。
- 对象级授权（A11/C8）：`object:<id>` grant 进入 shared 授权；内核 `object()`/`paths`/`readRelation` 逐节点校验；字段掩码在投影前剔除；不存在对象与无权对象同 403 同文案。
- 应用 authoring（D1）：`metaontoos_application.apps` + 6 条 API；发布校验 active 模型、对象/动作/流程、线性流程、表单平台属性；`appId` 为可选严格校验。
- 补偿（D2）：仅成功提案/同确认账号；digest/revision/complete scan/CAS 恢复 before；compensated 状态、审计与幂等回执。
- AI 员工版本绑定（F4）：`EmployeeConfig.ontology` 发布强制绑定；active 或历史已发布版本均可校验；运行时不随 active 漂移。
- 知识接入（D3）：必须带数据中心 `source{kind,id}`；来源不存在/停用/冲突分别 422/409；文档保存 `source_id/source_digest`。
- 旧消费方过渡（F5）：克隆旧服务、新服务绑新快照、同一 consumer 新旧并存；退役后 410 `SERVICE_RETIRED`，新服务保持可用，支持以旧定义重建恢复。
- DSH AI 解析：broker 放行有界只读 kernel/semantic GET；binding key 纳入 `identity.expiresAt`；图表工具支持 `objectIds` 精确过滤；Chrome 实测返回设备清单与实例来源。
- 共享 workspace 锁：授权读 `FOR SHARE` → `FOR KEY SHARE`，写事务 `FOR UPDATE` → `FOR NO KEY UPDATE`；新锁 25ms 通过，旧锁 2s 超时；LOCK-01。
- 启动日志：`scripts/log-prefix.cjs` 为 `api.log`/`platform.log` 每行加 UTC 时间戳。
- 工作台维护页：personal runtime 不可用时返回 503 HTML 维护页并自动刷新，不暴露裸 JSON。
- 图表错误分类：401/403 与 503/超时区分；`object_instances` 返回 samples/files，`object_query` 的 `BOUND_SOURCE_UNAVAILABLE` 明确引导。

## 验证

- 独立验收：53/53 PASS；报告 `verification/2026-11-26-round1/acceptance/report.md`（§36，1298 行，`STATUS: DONE`）。
- 覆盖矩阵：`acceptance/coverage.json`（53/53/0/0）。
- 问题清单：`acceptance/findings.json`（47 条，blocking = []）。
- 全量 backend（一次性库）：583 tests / 574 pass / 0 fail / 9 skip。
- DSH：589 tests / 588 pass / 0 fail / 1 win32 skip。
- workbench：749/749。
- 质量门：28/28 PASS。
- 固定实例：3103/3104 healthy；产品运行态 `f405c4af`，证据 HEAD `bac3d504`。
- 内置 Chrome：登录、工作台、数据中心、运行记录、应用 authoring、DSH 设备查询均有截图/结果。
- GitHub：40 条 ledger，21 closed / 19 open；剩余 open 为 #50/#54/#55 与 #60–#75 产品设计缺口，不是验收阻断。

## 外部与残余边界

- 远程 CI 仍因 GitHub Actions Billing 0-step 失败；不伪造绿，需账户恢复 Billing 后重跑。
- D4 生产安全组/防火墙/代理与真实外部 provider 属部署环境前置项，不在 D4 验收原文内；本地网络策略、故障注入与密钥不回显已独立验证。
- D2 补偿仅成功提案的显式补偿；不覆盖失败提案/部分补偿。
- F4 切换窗口内未主动查询应用；应用绑定取自已发布记录，AI 员工绑定不漂移。
- 应用发布后不可直接编辑，需退役后新建；forms/tasks 为内嵌最小定义。
- 生产部署、发布与 main 保护策略不由本 PR 自行改变。
