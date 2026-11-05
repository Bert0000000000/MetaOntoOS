# 本体中心目标架构（2026-11-05）

**状态：目标态**（不代表已全部实现；实施进度见文末与 [Phase 1–4 计划](../superpowers/plans/2026-11-05-ontology-consolidation-phase1-4.md)）。

![本体中心目标架构](../assets/architecture/ontology-center-target-architecture.png)

- 可浏览版（分层/图例/流程完整）：[ontology-center-target-architecture.html](ontology-center-target-architecture.html)
- 高清图：[ontology-center-target-architecture.png](../assets/architecture/ontology-center-target-architecture.png)
- 依据：[交接计划决策记录](../superpowers/plans/2026-11-05-ontology-center-consolidation.md) · [Phase 0 盘点](../verification/2026-11-05-ontology-consolidation-inventory.md) · [数据中心设计对齐](../verification/2026-11-05-ontology-data-center-design-alignment.md) · ADR [0008](../adr/0008-ontology-data-responsibility-boundary.md) / [0014](../adr/0014-application-owned-flows-and-forms.md) / [0017](../adr/0017-neo4j-ontology-authority.md)

## 1 目标形态一句话

**本体中心只有一个入口：既有的对象主线本体工作台；只有一个模型权威：Neo4j 语义内核的不可变整模型版本（typed core + `sections.source` 无损原文 + active 指针）；用户模型写入只经内核命令；旧 PostgreSQL 建模数据只读归档，不再有用户写入路径；数据中心/应用中心/AI 工具只读已发布模型，本体工作区对数据事实只做跨中心只读消费。**

## 2 分层架构（Mermaid 源，便于评审/修改）

```mermaid
flowchart TB
  subgraph CALL["调用方与入口"]
    U1["dsh 官方工作台<br/>主面板 metaontoos-center-ONTO"]
    U2["数据中心<br/>数据目录·数据接入·业务对象·待处理·运行·数据服务"]
    U3["应用中心 / AI 中心<br/>提案与动作 / 图表·路径·查询工具"]
    U4["Agent 与外部系统<br/>只经宿主转发"]
  end

  subgraph HOST["宿主边界（严格同源 + 宿主令牌）"]
    H1["ontology-kernel-api"]
    H2["ontology-api（旧建模只读 + 识别）"]
    H3["semantic-data-api（数据中心语义数据只读）"]
  end

  subgraph UI["本体中心唯一入口（UI）"]
    W["对象主线本体工作台<br/>六业务导航页 + 九对象页签<br/>对象目录/图谱/语义/动作编排/绑定/版本发布"]
    R["识别工具面板（Phase 3）<br/>候选审核 → 采纳方案"]
    V["版本与发布<br/>校验/发布/历史/回退"]
    A["旧建模只读归档<br/>对象级 release / 快照历史"]
  end

  subgraph SVC["本体中心服务（后端）"]
    K["PlatformKernelService<br/>models/checkModel/command<br/>saveModel·publishModel·activateModel"]
    P["工作区状态 + 共享投影<br/>workbenchModel ⇄ ModelDefinition"]
    AP["采纳方案（只读 diff/digest）"]
    O["内部模型变更通道<br/>PG 发件箱意图 → saveModel(draft)"]
    IM["影响摘要 / 授权<br/>复用数据中心影响分析"]
  end

  subgraph STORE["权威与辅助存储"]
    N["Neo4j 语义内核（唯一模型写权威）<br/>Model/Revision（不可变）· Active 指针<br/>typed core（派生视图）· 对象/关系实例 · operation · lockVersion"]
    PG["PostgreSQL（辅助）<br/>工作区锁/CAS · model_sync_intents<br/>识别元数据 · 旧建模只读归档 · 审计"]
    OBJ["对象存储<br/>原始附件 / 数据集字节"]
  end

  subgraph DATA["数据事实侧（数据中心）"]
    D1["数据接入<br/>上传/解析/登记"]
    D2["业务对象 / 语义数据<br/>实例·关系·路径·血缘"]
    D3["映射 / 运行 / 质量 / 服务"]
  end

  U1 --> W
  U2 --> D1
  U3 --> H3
  U4 --> HOST
  UI --> HOST
  H1 --> K
  H2 --> O
  H3 --> D2
  W --> P
  R --> AP
  AP --> K
  P --> K
  K --> N
  O --> N
  N -->|"已发布 active 模型只读"| D2
  N -->|"只读"| U3
  D2 -.->|"跨中心只读：数据预览/实例计数/影响摘要"| W
  IM -.->|"同一影响分析口径"| D3
  N --- PG
  PG -.->|"导出/校验"| A
  N --- OBJ
```

## 3 分层说明

| 层 | 目标内容 | 关键约束 |
| --- | --- | --- |
| 调用方与入口 | dsh 官方工作台（ONTO 主面板）、数据中心、应用中心/AI 中心、外部系统 | 调用方只引用语义对象与版本；不直连 SQL/Cypher；外部只经宿主 |
| 宿主边界 | `ontology-kernel-api`、`ontology-api`（只读 + 识别）、`semantic-data-api` | 同源 + 宿主令牌 + 平台会话；浏览器不能提交 workspace/principal/地址 |
| 唯一 UI 入口 | 既有对象主线本体工作台（六业务导航页 + 九对象页签）；版本与发布/回退；识别工具；旧建模只读归档 | 不再有「本体模型 / 既有建模」双 tab；数据预览/实例只做跨中心只读；不得隐式丢弃 `sections` 分区 |
| 本体中心服务 | PlatformKernelService；工作区状态与共享投影；采纳方案；内部发件箱通道；影响摘要与授权 | 用户写只有内核命令（operationId + expectedRevision）；保存→校验→显式发布；unknown 只核对不重发 |
| 模型权威 | Neo4j 内核：不可变模型修订、active 指针、typed core 派生节点、对象/关系实例、operation、workspace lockVersion（dataRevision） | 只有一个模型写权威；typed core 可重建；sections 原文保真 |
| 辅助存储 | PG：锁/CAS 锚点、同步意图、识别元数据、旧建模只读归档、审计；对象存储：附件/数据集 | 不承载第二份模型权威；旧 PG 建模只读、不删除 |
| 数据事实侧 | 数据中心：数据接入、业务对象/语义数据、映射、运行、质量、服务 | 数据中心不编辑业务语义、不写本体模型；资产主键 ≠ 统一对象标识 |
| 横切能力 | 身份授权、发布/回退、迁移与归档、深链接映射、证据与门禁 | 跨存储无全局事务：发件箱意图 + 幂等 + 可核对回执 |

## 4 关键流程

```mermaid
sequenceDiagram
  autonumber
  participant U as 本体工作台
  participant H as 宿主 ontology-kernel-api
  participant K as PlatformKernelService
  participant N as Neo4j 内核
  participant DC as 数据中心

  U->>H: saveModel(operationId, expectedRevision, ModelDefinition)
  H->>K: 转发（宿主令牌 + 平台会话）
  K->>N: 事务：幂等标记 + validateModel + 保存 draft 修订
  N-->>K: committed(receipt.revision)
  U->>H: checkModel(modelId, version, expectedRevision)
  H->>K: 只读校验（validateModel publish=true）
  U->>H: publishModel(operationId, expectedRevision)
  H->>K: 发布
  K->>N: 增加 published 修订 + active 指针切换
  DC->>N: 读 active 已发布模型（语义目录/对象查询）
  Note over U,DC: 回退：activateModel(上一已发布版本) 或 restoreSnapshotFromKernel + 切 PG 读模式
```

**识别采纳（跨中心）**：数据中心上传/解析/登记 → 识别任务与候选（只读）→ 本体工作区审核并生成采纳方案（只读 diff/digest）→ 用户显式确认 → 内核 `saveModel` → `checkModel` → `publishModel` → 数据中心业务对象页读新版本。数据中心页面只提供跳转，不写本体模型。

**数据预览/图表**：定义部分读内核已发布模型；实例/来源/数量读数据中心语义数据/平台记录并标注归属；不合成“完整/实时”结果。

## 5 不变量与边界

1. 本体域只有 Neo4j 内核一个模型写入权威；模型版本不可变，发布只切 active；已发布版本不可再编辑。
2. 用户模型写入只经 `POST /api/ontology/kernel/commands`；`operationId` 幂等、`expectedRevision` 乐观并发；`unknown` 只核对同一 operationId。
3. `sections.source` 逐字保真：UI 编辑、迁移、投影都不得隐式删除未编辑分区。
4. 跨存储无全局事务：PG 发件箱意图 + 幂等消费 + 可核对回执；失败不产生半发布。
5. 数据中心不编辑业务语义；本体中心不建第二套事实数据面；应用中心组织业务动作但不拥有共享本体定义。
6. 旧 PG 建模只读归档、可导出/校验/恢复；旧写 API 最终返回 410；不删除旧数据。
7. 发布/回退前必须展示同一口径的消费者影响摘要（复用数据中心影响分析）。

## 6 实施状态（截至 2026-11-05）

| 目标元素 | 状态 | 证据/下一步 |
| --- | --- | --- |
| 内核整模型版本 / active / sections 保真 | 已有 | Phase 0 盘点：`local-ontology@22` published rev23 active、digest `d4c5652b82eb…` |
| 前端契约兼容 sections + 256 KiB 预检 | 已完成 | commit `af055124`；真实活动定义预检通过 |
| 工作模型 ⇄ ModelDefinition 共享投影 | 已完成 | commit `fd33e6f7`；真实定义往返 digest 一致 |
| 唯一工作台 UI（既有设计全量编辑） | 迁移中 | Phase 1 Task 1.3 |
| 内部单写通道统一 | 迁移中 | Phase 1 Task 1.4 |
| `activateModel` 回退 | 待做 | Phase 1 Task 1.5（外部契约文档同步） |
| 消费方读源迁移（应用中心/图表/星图/数据中心血缘） | 待做 | Phase 1 Task 1.6 |
| 只读归档开关/页面 | 待做 | Phase 1 Task 1.7 + Phase 3 |
| 迁移工具 dry-run / apply | 设计中 | Phase 2（默认 dry-run；apply 需批准） |
| 旧页退役、写 API 410、旧数据归档 | 待做 | Phase 3–4 |

## 7 关联文档

- [本体中心收敛交接计划](../superpowers/plans/2026-11-05-ontology-center-consolidation.md)
- [Phase 1–4 实施计划与迁移 dry-run 设计](../superpowers/plans/2026-11-05-ontology-consolidation-phase1-4.md)
- [Phase 0 只读盘点](../verification/2026-11-05-ontology-consolidation-inventory.md)
- [本体中心收敛 vs 数据中心设计对齐](../verification/2026-11-05-ontology-data-center-design-alignment.md)
- [目标数据库架构（T1–T6）](data-layer-target-architecture.html) · [数据层架构](../superpowers/specs/2026-10-21-ontology-first-database-design.md)
