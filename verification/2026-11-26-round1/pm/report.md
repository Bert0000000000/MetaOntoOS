# 全链路本体管理评估 · 一页结论

**STATUS: DONE**

- 评估对象：MetaOntoOS 本体中心（分支 `audit/round1-2026-11-26`，实例 3103/3104，运行版本 `860e6ed3`）
- 评估基线：Palantir Foundry Ontology、Stardog/TopBraid/Neo4j、企业语义层治理（建模原语/生命周期/全链路/治理/变更/多角色/可观测/对外契约）
- 证据：必读文档 + 代码取证 + 只读实测（`probe-result.json`，脚本可复跑）
- 交付：`ontology-fullchain-design.md`（完整设计）、`gap-matrix.json`（16 项缺口）

## 一句话结论

**当前设计“内核够硬、产品层不够全”：模型版本化、对象级发布、语义读契约和影响摘要已具备工程底座，但缺少发布审批、兼容性/迁移门禁、发布代际、废弃退役、治理元数据与字段级权限、消费方契约治理，因此不足以支撑企业级全链路本体管理。**

## 现状证据（摘要）

- 内核可用：active `local-ontology@23.1`，revision 4，34 对象 / 39 关系 / 212 属性 / 35 绑定；保存/发布有 `revision+digest+operationId` 并发与幂等控制。
- 实例为空：active 与 v22 的对象/关系实例均为 0 条，语义读通路可用但“空结果”不等于“能力已验证”。
- 生命周期断点：发布可由编辑器直接触发，无变更单/评审/审批；回退只是 `activateModel` 切指针且无发布记录；版本目录混入 `auto-23` 草稿与其他 modelId。
- 日志口径不一致：active 模型 `sections.source.releases`=3，`sections.releases`=0（ADR-0021 以后者为权威）。
- 契约不一致：内部未知版本、未知对象返回 `200 null`，对外未知版本返回 `404 MODEL_NOT_FOUND`。
- 治理缺失：无 owner/分级分类；授权全有或全无（字段命中 hiddenFields 即拒整模型读）；无字段掩码与审计导出。

## Top 5 必须补的设计缺口

1. **P0-01 发布申请与审批门禁**：变更单 + 独立评审 + 四眼原则 + 证据快照；无审批发布返回 `APPROVAL_REQUIRED`，失败不推进版本/指针。
2. **P0-02 兼容性判定、影响分析与迁移门禁**：兼容/破坏矩阵覆盖对象/属性/关系/枚举/required/基数/动作/流程/绑定；影响报告纳入映射、动作、流程、数据服务、API 消费者；破坏性变更无获批迁移计划返回 `MIGRATION_REQUIRED`。
3. **P0-03 版本/代际/生效/回滚语义统一**：发布生成不可变 `releaseId` 代际；生效单独切指针；回滚生成新代际（`rollbackOf`）而非静默切指针；版本目录只显示同一本体；对象发布归属代际；`sections.releases` 为权威。
4. **P0-04 废弃与退役闭环**：对象/属性/关系/动作/绑定可宣布废弃、设日落时间与替代项、通知消费者、日落后阻断新使用、最终通过发布移除；API 返回 `Deprecation/Sunset` 头。
5. **P0-05 治理元数据、字段级权限与审计证据**：owner/steward/分级/术语；对象级 RLS + 字段掩码（返回 `maskedFields` 而非整对象 403）；审计只插不改，可按 release/actor/resource 查询导出。

## 本轮必须开发（Batch 1，2 周）

- **P0-01 + P0-02 + P0-03**：PG 新增变更单/评审/审批/发布代际/审计最小表；后端新增 `submitChangeRequest`、`reviewChangeRequest`、`approveChangeRequest`、`publishRelease`、`rollbackRelease` 命令与门禁；工作台新增变更单页、评审页、发布证据抽屉；版本目录/回滚/对象发布归属收口。
- **P0-05a 审计底座**：发布/审批/生效/回滚/废弃五类 append-only 事件，支持按 release 查询/导出（字段掩码在 Batch 2）。
- **验收**：设计文档 §3.9 的 A1–A7、A9、A13；真库/HTTP 用例 + 工作台组件测试 + 契约测试。

Batch 2（紧随）：P0-04 废弃/退役 + P0-05b 治理元数据与字段掩码（A8/A10/A11）。P1/P2 见设计文档第 4、5 节。

## 交付物（绝对路径）

- 设计文档：`D:\Hermes\Workspace\10_Projects\MetaPlatform-Ontology\verification\2026-11-26-round1\pm\ontology-fullchain-design.md`
- 缺口矩阵：`D:\Hermes\Workspace\10_Projects\MetaPlatform-Ontology\verification\2026-11-26-round1\pm\gap-matrix.json`
- 本报告：`D:\Hermes\Workspace\10_Projects\MetaPlatform-Ontology\verification\2026-11-26-round1\pm\report.md`
- 实测证据：`D:\Hermes\Workspace\10_Projects\MetaPlatform-Ontology\verification\2026-11-26-round1\pm\probe-result.json`（脚本 `probe.mjs`）

## 边界说明

本轮只做评估与设计，未修改产品代码/配置/数据库，未做 git 写操作，未启动子代理。设计中的表结构、命令、API 错误码均为建议落点，需在开发前按仓库质量门禁与 ADR 流程立项。
