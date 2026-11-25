# MetaOntoOS 全链路本体管理：现状评估与目标产品设计

- 文档版本：v1.0（评审稿）
- 日期：2026-11-26
- 作者：本体平台产品经理（PM）
- 仓库：`D:\Hermes\Workspace\10_Projects\MetaPlatform-Ontology`，分支 `audit/round1-2026-11-26`
- 范围：本体中心（模型、版本、发布、治理）+ 与数据中心（来源/映射/质量/对象/数据服务）的交接链路
- 约束：本轮只做评估与设计，不改产品代码、配置、数据库；不做 git 写操作；证据只写 `verification/2026-11-26-round1/pm`
- 实测环境：工作台 <http://127.0.0.1:3103/workbench>，API <http://127.0.0.1:3104>；实例运行版本 `860e6ed3`，源码 HEAD `fe794d58`

---

## 0. 结论先行

### 0.1 一句话判断

**当前设计“内核够硬、产品层不够全”：版本化模型内核、对象级发布、语义读契约和影响摘要已经具备工程底座，但缺少发布审批、兼容性/迁移门禁、发布代际、废弃退役、治理元数据与字段级权限、消费方契约治理这些“全链路管理”所必需的产品对象和流程，因此不足以支撑企业级全链路本体管理。**

### 0.2 已经具备的底座（不应推倒重来）

1. **单一模型权威**：模型/对象/关系以 Neo4j 语义内核为唯一权威，PG 只保留审批、审计、版本引用与交易（符合 CLAUDE.md 的写入权威边界）。
2. **不可变修订与摘要**：`ModelRecord={definition,revision,status,digest}`，已发布版本不可原地保存（`MODEL_IMMUTABLE`），保存/发布都有 `operationId + expectedRevision` 幂等与并发控制（`backend/src/ontology-kernel/service.ts:74-83`）。
3. **发布与生效的原子协调**：`publishModel` 在同一事务内将版本置为 `published` 并切换 active 指针；`activateModel` 只移动指针不新增修订，可用于回退（`backend/src/ontology-kernel/service.ts:79-95`）。
4. **对象级发布已跑通**：`publishObjectRelease` 以“目标对象外逐字节等价”+对象投影差异为门禁，把对象快照追加为新的已发布修订，并生成新的快照版本（`backend/src/ontology-kernel/service.ts:96-129`、`backend/src/ontology-kernel/object-release.ts`）。
5. **对外只读语义边界**：`/api/data/semantic/*` 只暴露已发布且当前生效版本，有 API 版本头、分页/路径/限流/2MiB 响应上限；外部调用只经宿主转发，拒绝调用方声明身份（`backend/src/ontology-kernel/controller.ts:15-32,57-80`）。
6. **影响分析种子**：已有只读 `POST /api/data/impact/model`，能基于已登记的映射运行、已发布模型中的动作/流程和语义查询，输出 `breaking/additive/consumers/incomplete`（`backend/src/data/impact-analysis.ts:384-531`）。
7. **工作台已有完整编辑器骨架**：对象目录、图谱、语义与口径、动作与编排、数据源绑定、版本与发布六个业务页，以及保存/校验/发布/新建版本/发布对象版本按钮（`frontend/packages/workbench/src/features/ontology/kernel/workbench/OntologyWorkbenchEditor.tsx`）。

### 0.3 关键缺口（Top 5，按“不补就不能算全链路”排序）

| # | 缺口 | 现状 | 为什么是 P0 |
|---|---|---|---|
| 1 | **没有发布申请与独立审批** | 编辑器点“发布版本”直接发 `publishModel`；无变更单、无评审人、无审批单、无证据快照；发布确认弹窗只有影响摘要注入位 | 无法做到“谁改、谁审、谁发、依据什么”的可追溯；不满足企业发布治理与职责分离 |
| 2 | **没有兼容性判定、迁移门禁和完整消费方清单** | 影响分析只扫已登记映射运行 + 已发布模型的动作/流程 + 泛化语义查询；只读、不阻断发布；不包含数据服务消费者/API 消费者/质量证据；`breaking` 仅覆盖对象类型/属性/关系被删或属性类型变化 | 破坏性变更可在无迁移、无通知的情况下直接生效，直接造成下游映射/应用/数据服务断裂 |
| 3 | **版本、修订、对象版本、发布代际语义混在一起** | `revision`（修订）、`version`（版本号）、对象 release（对象版本）、active 指针四者共用“版本”话术；发布即生效；回退只是静默切指针；版本目录把 `auto-23` 内部草稿和其他 modelId 混排；对象发布日志只写在 `sections.source.releases`，`sections.releases` 为空 | 业务用户/应用开发者无法回答“当前生效的是哪次发布、回退了哪次、对象版本属于哪次发布”；审计与回滚没有一等对象 |
| 4 | **废弃/退役只有“语义条目 deprecated 布尔值”** | 对象/属性/关系/动作/绑定没有废弃生命周期；无日落时间、无替代建议、无消费方通知、无新使用阻断、无移除发布 | 企业本体的“下线”与“上线”同等重要；只标记不治理会造成僵尸字段与隐性破坏 |
| 5 | **治理元数据、字段级权限、审计证据缺失** | 无 owner/steward、无分级分类、无术语绑定治理；授权是全有或全无（命中 hiddenFields 连 `model:read` 都整体拒绝），无 RLS/字段掩码投影；只有 operation marker，没有可查询/导出的审计与发布证据中心 | 数据分级、最小权限、合规审计是生产准入条件；当前字段隐藏会“整对象不可读”，产品上不可用 |

### 0.4 本轮必须补 vs 后续

**本轮（P0，必须在“全链路管理”验收前完成）**：P0-01 发布申请与审批门禁、P0-02 兼容性/影响/迁移门禁、P0-03 版本/代际/生效/回滚语义统一、P0-04 废弃/退役闭环、P0-05 治理元数据/字段级权限/审计证据。

**建议分两批开发**：

- **Batch 1（本轮开发，2 周）**：P0-01 + P0-02 + P0-03，外加 P0-05 的“审计事件底座”（发布、审批、生效、回滚、废弃五类事件先落 PG，可查询可导出）。
- **Batch 2（紧随其后，2 周）**：P0-04 + P0-05 的治理元数据与字段级掩码完整实现。
- P1（对象发布独立化/批量、建模原语、全链路血缘与质量门禁、多角色工作台、对外契约治理、发布可观测 UI）在 P0 验收后排期；P2（推理、分支、术语库、多本体、合规保留）进入下一阶段。

### 0.5 为什么不是“再加几个页面”就够了

本设计的核心不是 UI 补页，而是**把“发布”从一次状态位翻转升级为一次有申请、有证据、有批准、有代际、有迁移、有消费方确认、可回滚、可审计的发布事件**。只有这个事件成为一等对象，数据中心的质量/映射/服务、应用中心的动作/流程、AI 中心的知识接入才能围绕同一个 release 对齐。

---

## 1. 评估方法与证据

### 1.1 评估基线（8 项，逐项对照）

1. 建模原语：对象类型、属性、关系/链接、继承/接口、约束（基数/唯一/必填/值域）、动作与函数、对象实例。
2. 生命周期：草稿→评审→发布→生效→变更→废弃/回滚；模型版本 vs 实例版本 vs 发布代际；发布失败不推进。
3. 全链路：来源系统/数据绑定→映射→质量→计算→对象实例→数据服务/应用消费；血缘与影响分析。
4. 治理：命名/术语、所有权、分级分类、权限（RLS/字段掩码）、审计、合规。
5. 变更管理：破坏性变更检测、兼容性策略、迁移/回填、灰度/代际切换、回滚。
6. 多角色工作流：建模者、数据工程师、治理管理员、应用开发者、业务用户；职责边界与交接。
7. 可观测与可用性：发布证据、运行证据、失败可恢复、空态/错误态。
8. 对外契约：语义服务 API 的稳定性、版本化、分页/错误码/限流。

行业参照：Palantir Foundry Ontology（object types / link types / action types / interfaces / functions / 分支与发布）、Stardog（OWL/RDFS/SHACL、推理、版本化数据库）、TopBraid EDG（工作流、术语与治理）、Neo4j（约束与图模型）、企业语义层治理（发布/变更/影响/血缘/权限/审计/废弃）。

### 1.2 证据来源

- 必读文档：`CLAUDE.md`、`docs/superpowers/specs/2026-10-25-ontology-model-workspace-design.md`、`.../2026-10-23-semantic-store-contract.md`、`docs/superpowers/plans/2026-11-16-ontology-object-release.md`、`.../2026-11-05-ontology-consolidation-phase1-4.md`、`docs/api/2026-10-30-semantic-service-contract.md`、ADR-0007/0010/0011/0012/0017/0018/0019/0020/0021。
- 代码：`backend/src/ontology-kernel/*`、`backend/src/data/impact-analysis.ts`、`backend/src/data/dataset-quality.ts`、`backend/src/data/lineage-events.ts`、`frontend/packages/workbench/src/features/ontology/**`。
- 实测（2026-11-26 01:00-01:05，只读）：`verification/2026-11-26-round1/pm/probe-result.json`（脚本 `probe.mjs` 可复跑）。

### 1.3 实测关键事实

| 观测 | 结果 | 说明 |
|---|---|---|
| 当前 active | `local-ontology@23.1`，revision 4，published | `GET /api/ontology/kernel/models/active` |
| 模型规模 | 34 对象、39 关系、212 属性、35 绑定、1 动作、1 流程、3 规则、3 身份规则、9 值规则、10 语义条目、0 度量 | 生产 POC 规模已可检验 |
| 对象/关系实例 | active 版本与 v22 均为 **0 条** | 语义读通路可用，但当前无实例数据，不能把“空结果”当“能力已验证” |
| 版本目录 | 4 条：v22（published 未生效）、v23.1（active）、`auto-23`（draft，rev 27）、其他 modelId `本地初始化验收_20261026@1`（published） | 目录未按 ADR-0020 “只显示同一本体版本”收口 |
| 对象级发布日志 | `sections.source.releases` 有 3 条（1 条 simulated + 2 条 formal），`sections.releases` 为 **0** | 发布日志读取口径与 ADR-0021 的“sections.releases 权威”不一致，需核对 |
| 未知模型版本 | 内部 `GET .../versions/no-such-version` 返回 **200 null** | 与对外 `objects?version=99` 的 404 不一致，客户端难以区分“缺失/空” |
| 未知对象 | `GET /api/data/semantic/objects/does-not-exist` 返回 **200 null** | 对外契约需明确“资源不存在”的语义 |
| 影响分析 | `POST /api/data/impact/model` 可返回 breaking/additive/consumers，但只读且不在发布链路中 | 只是“报告”，不是“门禁” |

> 结论：现有实现已经证明“模型可被版本化、可发布、可读”，但没有任何实测证据证明“发布经过审批、破坏性变更被拦截、废弃会阻断使用、字段按角色掩码”。这些必须在目标设计中补成一等能力。

---

## 2. 现状能力矩阵

状态：● 完整可用；◐ 部分可用/有边界；○ 缺失。

| 能力域 | 能力项 | 现状 | 证据 | 缺口 |
|---|---|---|---|---|
| 1 建模原语 | 对象类型 | ● id/name/key/parentId/properties | `backend/src/ontology-kernel/contracts.ts:3-31`；实测 34 个 | key 唯一性、命名规范仅靠约定 |
| | 属性 | ● string/number/boolean/date/enum/reference + required | `contracts.ts:3`；实测 212 属性 | 无唯一、范围、正则、跨属性约束；enum 值域治理弱 |
| | 关系/链接 | ● roles、min/max、maxRelationsPerObject、cardinality、direction、关系属性 | `contracts.ts`；`validation.ts:314-324,335-357` | 无独立 link type 语义（关系即类型）；无派生链接 |
| | 继承/接口 | ○ 仅 `parentId` 组织层级，无接口/抽象类型/多继承 | `contracts.ts:3-31`；ADR-0012 明确只做父子树 | 无法表达“设备/工单共享一组属性”的接口抽象 |
| | 约束 | ◐ required、角色基数、流程/绑定引用校验 | `validation.ts:164-307,309-327` | 无 SHACL 类值域/唯一/跨字段约束；无推理闭包 |
| | 动作 | ◐ 参数、providerId、precondition、failureMeaning/unknownMeaning/compensationMeaning | 模型 `sections.source.working.actions` | 无函数/计算表达式/副作用声明/权限与审批绑定 |
| | 函数/计算 | ○ 仅 measure 聚合（sum/avg/count/min/max） | `contracts.ts` MeasureDefinition | 无派生属性、公式、跨对象计算 |
| | 对象实例 | ● putObject/putRelation + revision | `service.ts:130-142` | 实例级唯一性/跨字段校验/质量隔离缺失 |
| | 术语/语义条目 | ◐ semantics.items + `deprecated` 布尔 | `SemanticsPage.tsx` | 无术语生命周期、同义词、术语审批与引用完整性门禁 |
| 2 生命周期 | 草稿/保存 | ● revision++、digest、OCC | `service.ts:74-78` | 无变更单承载“这次改动的目的” |
| | 发布校验 | ◐ 只做结构/引用校验 | `validation.ts:309-327` | 无兼容性、影响、质量、治理元数据校验 |
| | 评审/审批 | ○ 无 | `controller.ts:57-80` 无 approvals/reviews 路由 | 无评审人、审批单、职责分离 |
| | 发布 | ● publishModel 原子置 published + active | `service.ts:79-83` | 发布即生效；无发布窗口/灰度 |
| | 发布失败不推进 | ● 单事务；失败即 rejected/conflict/unknown | `service.ts:54-154` | unknown 的可核对回执有，但 UI 无证据时间线 |
| | 生效/代际 | ◐ active 指针；无 release generation | `service.ts:84-95`；实测 v23.1 active | 无法表达“第 N 次发布”“本次发布了哪些对象” |
| | 对象级发布 | ◐ 单对象；整模型快照派生；无删除发布/批量 | `service.ts:96-129`；`object-release.ts` | 对象版本不是独立一等对象；快照膨胀 |
| | 回滚 | ◐ activateModel 静默切指针 | `service.ts:84-95` | 回滚无 release 记录、无原因、无审批 |
| | 废弃/退役 | ○（仅语义条目 deprecated 标记） | `SemanticsPage.tsx` | 全元素废弃生命周期缺失 |
| | 归档/历史 | ◐ 历史修订可读；旧 PG 归档只读 | `ReleasesPage.tsx`；ADR-0021 | 无统一“发布历史/证据”视图 |
| 3 全链路 | 来源目录 | ◐ 模型内 `sections.source.sources`（实测 5 个） | 模型定义 | 来源系统元数据、连接器、责任人不在本体侧 |
| | 数据绑定 | ◐ binding 含 objectId/sourceId/sourceEntity/mappings | `validation.ts` bindings | 绑定无质量阈值、无生效版本、无审批 |
| | 映射 | ◐ 数据中心映射计划固定 modelId/version/digest | `impact-analysis.ts:17-28` | 映射与本体发布无联动门禁 |
| | 质量 | ◐ 数据集质量规则/策略存在 | `backend/src/data/dataset-quality.ts` | 质量结果未进入对象发布证据；无对象级质量门禁 |
| | 计算 | ◐ measure 聚合 + 数据中心计算 | `contracts.ts`；`data/compute.ts` | 计算定义与对象属性/发布版本未绑定 |
| | 对象实例化 | ◐ 数据中心运行 + putObject；实测 0 实例 | `data/integration-runs.ts`；probe | 无实例化运行与 release 的关联证据 |
| | 数据服务 | ● 数据服务 draft/published/retired、版本、消费者、配额 | `frontend/.../contracts/data.ts:213-245` | 语义对象 API 无消费者注册与契约生命周期 |
| | 血缘 | ◐ 数据侧 lineage events/outbox | `backend/src/data/lineage-events.ts` | 无 source→binding→mapping→quality→object→service 的本体侧血缘图 |
| | 影响分析 | ◐ mapping runs + actions/flows + 泛化 semantic queries | `impact-analysis.ts:164-204,384-531` | 不阻断；不含数据服务/外部 API 消费者；不区分 complete/incomplete 的上限语义 |
| 4 治理 | 命名/术语 | ◐ identifier ≤200、id 唯一；语义条目 | `validation.ts`；`semantics` | 无命名规范、无术语库工作流、无同义词 |
| | 所有权 | ○ | 代码无 owner/steward 字段 | 对象/属性/关系无责任人 |
| | 分级分类 | ○ | 无 classification 字段/策略 | 无法按公开/内部/机密/受限分级 |
| | 权限 | ◐ 共享配置 `evaluateAccess`；要求 scope=all；hiddenFields 命中即拒 | `backend/src/ontology-kernel/platform-authority.ts:12-24` | 无对象级 RLS、无字段掩码投影；字段隐藏导致整模型不可读 |
| | 审计 | ◐ operation marker（principal/digest/result） | `service.ts:143-145` | 无审计事件查询/导出/UI；无审批与访问审计 |
| | 合规保留 | ○ | 无 retention/legal hold | 无法满足合规留存 |
| 5 变更管理 | 破坏性检测 | ◐ 仅映射计划视角：对象/属性/关系删除、属性 kind 变化 | `impact-analysis.ts:458-501` | 枚举值删除、required 变更、基数收紧、动作/流程/绑定破坏未覆盖 |
| | 兼容性策略 | ○ | 无 compatibility class/waiver | 无“兼容/破坏/新增”结论与策略 |
| | 迁移/回填 | ◐ 数据侧 backfill-store 存在 | `backend/src/data/backfill-store.ts` | 无迁移计划对象、无发布门禁、无回填证据 |
| | 灰度/代际切换 | ○ | 只有 active 指针 | 无按消费者/应用灰度、无代际 |
| | 回滚 | ◐ 指针回退 | `service.ts:84-95` | 无回滚发布记录/审批/原因/影响 |
| | 发布窗口 | ○ | 无 | 无变更日历/冻结期 |
| 6 多角色 | 工作台 | ◐ 单工作台六页签 | `OntologyWorkbenchEditor.tsx` | 角色差异不体现 |
| | 角色模型 | ○ | 无建模者/评审人/发布经理/治理管理员/应用开发者角色 | 职责边界无法落地 |
| | 职责分离 | ○ | 无 | 自建自审自发 |
| | 交接/待办 | ○ | 无 review inbox/assignment | 评审与整改靠线下 |
| 7 可观测 | 发布证据 | ○ | 发布确认弹窗是占位；无证据包 | 无法回答“依据哪些检查/影响/审批发布” |
| | 运行证据 | ◐ operation/receipt、影响报告 | `service.ts:143-145` | 无统一发布运行记录与失败原因展示 |
| | 失败恢复 | ◐ unknown → reconcile 查 operation marker | `workspace-state.ts:249-268` | 无重试/回滚建议/失败态页面 |
| | 空态/错误态 | ◐ 影响摘要未接入时明确不伪造 0；未知资源返回 200 null | `OntologyWorkbenchEditor.tsx`；probe | 错误语义不统一；缺“无实例/无权限/未发布”的区分 |
| 8 对外契约 | 鉴权边界 | ● 仅宿主转发；拒绝调用方身份头 | `controller.ts:15-16` | — |
| | API 版本 | ● `X-MetaOntoOS-Api-Version: 1` | `controller.ts`；实测响应头 | 仅文档承诺，无契约测试/兼容矩阵 |
| | 分页/限额/限流 | ● pageSize≤50、2MiB、120 req/min | `controller.ts:27-31`；契约文档 | 限流按调用方，无消费者级配额 |
| | 错误码 | ◐ 403/404/409/413/422/429/503 | 契约文档；probe 404 | 200 null 与 404 并存；无 `APPROVAL_REQUIRED` 等生命周期错误码 |
| | 消费者注册 | ○ | 无 | 无法通知/灰度/统计真实消费方 |
| | API 废弃策略 | ○ | 文档说“旧版至少保留一个发布周期” | 无 Deprecation/Sunset 头、无消费者迁移清单 |

---

## 3. 目标设计

### 3.1 设计原则（不可违背）

1. **内核仍是唯一模型权威**：对象/关系/动作/绑定定义与 active 指针在 Neo4j；发布代际的“模型快照”也在内核，PG 只存审批、发布记录索引、审计、消费方注册等平台事实。
2. **发布 = 不可变代际；生效 = 指针**：任何发布产生一个 `ReleaseGeneration`，发布内容不可变；生效只是把 workspace 的 active 指针原子地指向某个 generation。
3. **先申请后发布**：不存在绕过变更单的发布通道；紧急通道（break-glass）也必须生成变更单与审计，只是审批人可事后补签。
4. **破坏性变更必须显式治理**：默认拒绝，只有“迁移计划已批准并执行/有期限的治理豁免”才放行。
5. **废弃不是删除**：先宣布、再日落、最后通过发布移除；全程可读、可通知、可回滚。
6. **权限到字段**：对象级 RLS + 字段级掩码/省略；字段不可读不应导致整个对象不可读（除非策略明确要求）。
7. **证据可复核**：每次发布都能导出“源修订+校验+影响+审批+发布+生效+回滚”证据包，任何结论都能追溯到 operation/receipt。
8. **跨存储不做全局事务**：审批在 PG、模型在内核，用 `releaseId` 关联 + outbox/意图 + 幂等 + 对账回执（符合 ADR 与 CLAUDE.md）。

### 3.2 核心概念与关系图（文字版）

```
Ontology (workspaceId, 名称, 本体标识)
  ├─1..n OntologyVersion (version, 状态: draft/in_review/approved/published/deprecated/retired)
  │     └─1..n Revision (revision, digest, 不可变)
  │           └─0..n ChangeRequest (变更单; 指向 sourceRevision + digest)
  │                 ├─1..n CheckRun (校验运行: validatorVersion, issues)
  │                 ├─1..n ImpactReport (影响报告: breaking/additive/consumers/completeness)
  │                 ├─1..n MigrationPlan (迁移计划: 回填运行/校验查询/回滚方案/负责人/截止)
  │                 ├─1..n Review (评审意见)
  │                 ├─0..n Approval (批准; reviewer, decision, evidenceDigest)
  │                 └─0..n ReleaseGeneration (发布代际; releaseId, scope, snapshotVersion, digest)
  │                       ├─1..n ObjectRelease (对象级发布日志: objectId, objectVersion, snapshot)
  │                       └─0..1 ActivePointer (workspaceId → releaseId; 单一生效)
  ├─1..n ObjectType / LinkType / ActionType / Function / Interface
  │     ├─1..n Property (owner, classification, glossaryTerm, deprecation)
  │     └─1..n Constraint (required/unique/range/regex/cross-field/cardinality)
  ├─1..n SemanticTerm (术语, 同义词, 状态)
  ├─1..n Policy (subject/role, resource, field, effect, mask)
  ├─1..n ConsumerRegistration (consumerId, kind: app/service/query/mapping, pinnedRelease, status)
  └─1..n AuditEvent (append-only: who/when/action/resource/releaseId/evidence)

数据中心协同:
Source → Binding → MappingPlan(modelRef=modelId@version#digest) → QualityPolicy/QualityRun
      → ObjectMaterializationRun → ObjectInstance/RelationInstance → DataService / 应用
```

关键关系与不变量：

- 一个 workspace **只有一个 active release**；`activeReleaseId` 必须指向 `status=published` 的 release。
- 一个 release 只对应一个 `snapshotVersion + digest`；发布后不可变；回滚生成新 release，不修改旧 release。
- 一个对象版本（objectVersion）必须属于唯一 release 代际；同一 release 内同一对象的版本唯一。
- 一个变更单只能产生一个正式 release（可重试但 operationId 幂等，重试不产生第二个 release）。
- 一个消费者必须固定 `releaseId` 或 `apiVersion` 之一；未注册消费者只能只读公共目录，不能读对象实例（可配置策略）。

### 3.3 版本与代际模型（术语统一）

| 概念 | 标识 | 可变性 | 权威存储 | 用户文案 | 说明 |
|---|---|---|---|---|---|
| 本体 | `ontologyId`（当前即 `modelId`/workspaceId） | 不可变 | 内核 | “本体” | 身份稳定 |
| 本体版本 | `version`（如 `23.1`） | 只能新建，不能改名 | 内核 | “本体版本” | 人类可读；同一本体下唯一 |
| 本体修订 | `revision`（整数） | 单调递增、不可变 | 内核 | “修订 r4” | 每次保存/发布产生新修订 |
| 发布代际 | `releaseId`（如 `rel-20261126-001`） | 不可变 | 内核 + PG 索引 | “发布代际 R-…” | 一次发布事件；含 scope/证据/审批 |
| 对象版本 | `objectVersion`（如 `1.0.0`） | 不可变 | 发布日志 | “对象版本” | 只在对象级发布出现 |
| 实例修订 | `revision`（对象/关系） | 单调递增 | 内核 | “实例修订” | 与模型修订分离 |
| API 契约版本 | `X-MetaOntoOS-Api-Version` | 单调递增 | 契约 | “语义 API v1” | 破坏性变更才递增 |

规则：

- **V1**：已发布修订不可修改；任何修改必须 `createVersion` 复制为新草稿（现状已约束 `MODEL_IMMUTABLE`）。
- **V2**：发布代际 ID 全 workspace 唯一、单调；release 内容 = `{modelId, version, revision, digest, scope, objectReleases[], approvalRef, checksDigest, impactDigest}`。
- **V3**：`publishModel`/`publishObjectRelease` 不再直接改变“当前版本”语义，而是产出 release；active 指针单独由 `activateRelease`/发布流程最后一步切换。
- **V4**：回滚 = 从历史 release 的快照创建一个新的 rollback release（`kind=rollback, rollbackOf=releaseId`），再切指针；禁止只切指针不留发布记录。
- **V5**：对象级发布必须落在某个 release 代际下；同一 release 可包含一个或多个对象（P1 支持批量），但对象快照之外必须与基线逐字节等价。
- **V6**：版本目录只显示同一本体标识的版本；`auto-*` 内部草稿和 `本地初始化验收_*` 等其他 modelId 不得混入（ADR-0020）。
- **V7**：发布日志唯一权威为 `sections.releases`（或独立 release 注册表）；`sections.source.releases` 只作兼容镜像，读取以权威为准；上线前需核对现状 3 条日志归属。
- **V8**：破坏性变更必须提升 minor/major 语义版本并保留旧版本至少一个发布周期；API 契约破坏性变更提升 `X-MetaOntoOS-Api-Version`。
- **V9**：消费者固定 releaseId 或 apiVersion；发布新代际不自动把消费者切到新代际（灰度需显式迁移）。
- **V10**：任何“当前生效”答案必须唯一：`GET /status`/`/catalog`/对象读取都返回 `releaseId`，不得出现“两个 active 都能读”的歧义。

### 3.4 生命周期状态机

#### A. 变更单（ChangeRequest）

```
draft → submitted → checking → in_review → approved → scheduled → publishing → published
  ↑         │           │           │           │            │            └→ failed（不推进版本/不切指针）
  └─────────┴───────────┴───────────┘           └→ rejected → draft（可修改后重提）
                                      └→ cancelled（申请人/治理管理员）
```

门禁：

- `submitted` 需要：sourceRevision+digest 固定、标题/目的/影响范围、变更类型（兼容/破坏/新增）。
- `checking` 自动跑：结构校验、兼容性判定、影响分析、质量证据、治理元数据完整性；任一“阻断项”未解决不得进入 `in_review`。
- `in_review` 需要至少 1 名非作者的评审人；破坏性变更需要 2 名（含治理管理员）。
- `approved` 后锁定 sourceDigest；若源修订变化则退回 `checking`（防止“审的不是要发的”）。
- `publishing` 只允许发布经理/治理管理员；失败进入 `failed`，必须保留失败证据；重试生成新的 attempt，不产生第二个 release。

#### B. 本体版本 / 发布代际

```
draft → in_review → approved → published(gen N) → active(gen N) → superseded(gen N+1)
                                         │                │
                                         └→ failed        └→ rolled_back(gen N+1 rollback)
  active → deprecated（宣布废弃）→ sunset（停止新使用）→ retired（通过发布移除）
```

不变量：

- `published` 必须对应不可变快照；`active` 必须是 `published` 的子集且唯一。
- `failed` 不改变任何版本状态，也不切指针；失败后仍可读取上一 active 代际。
- `rolled_back` 是某一代际的状态，不是把历史抹掉；回滚后旧代际仍可读。

#### C. 废弃（Deprecation）

```
active → announced(deprecatedAt, sunsetAt, replacement, migrationPlan)
       → sunset（到期：新绑定/新动作/新查询拒绝；已有消费者只读宽限）
       → retired（通过发布从 active 模型移除；历史保留）
       → cancelled（治理管理员撤销，需审计）
```

#### D. 消费者注册

```
pending → active → grace（收到废弃通知）→ blocked（日落仍调用）→ revoked
```

### 3.5 关键流程

#### F1 建模（草稿）

1. 建模者从 active release 或指定版本“新建版本/复制到草稿”。
2. 编辑器只允许修改草稿；保存产生新 revision+digest；历史只读。
3. 保存前展示“未保存/已保存/已发布只读/历史修订只读”状态（现状已有）。
4. 保存不产生 release、不影响消费方。

#### F2 发布（核心流程，P0-01/02/03）

| 步骤 | 角色 | 动作 | 门禁/证据 | 失败处理 |
|---|---|---|---|---|
| 1 | 建模者 | 提交变更单，固定 sourceRevision+digest | 标题/目的/范围/变更类型 | 缺字段 422 |
| 2 | 系统 | 结构校验 | `checkModel` 结果 + validatorVersion | 校验失败阻断 |
| 3 | 系统 | 兼容性判定 | `compatibility` 结论（compatible/additive/breaking） | 未知类型阻断 |
| 4 | 系统 | 影响分析 | 消费方清单（mapping/action/flow/API/service）+ completeness | incomplete 必须显式确认/阻断高风险 |
| 5 | 系统 | 质量与治理检查 | 质量阈值、owner/classification、术语引用 | 缺 owner 可豁免但需治理批准 |
| 6 | 评审人 | 评审 diff/证据 | 至少 1 人；破坏性 2 人；作者回避 | 拒绝退回 draft |
| 7 | 发布经理 | 创建 release 并发布 | 校验 approvalRef+evidenceDigest+sourceDigest 一致 | 失败不推进；证据留档 |
| 8 | 系统 | 内核原子写新 revision/snapshot + release 记录 | operationId=releaseId 幂等；reconcile | unknown → 对账后再决定 |
| 9 | 系统 | 切 active 指针（可立即或按窗口） | 单活不变量；旧 release 保留 | 切换失败保持旧 active |
| 10 | 系统 | 写审计/通知消费方 | 证据包可导出 | 通知失败不阻塞发布但告警 |

**发布失败的定义**：任何一步未提交成功都不得把版本标记为 published、不得移动 active 指针、不得写“成功”发布记录；允许写 `failed` release attempt 供重试。现状内核事务已满足“失败不推进”，但产品层没有 failed 记录与证据，需补。

#### F3 变更与迁移

1. 变更分类：
   - **兼容（compatible）**：新增可选属性、新增对象/关系、枚举新增值、放宽 required/基数、新增动作/流程。
   - **破坏（breaking）**：删除对象/属性/关系/动作/绑定、属性类型收窄或变更、枚举删值、required 由 false→true、基数收紧、角色 objectTypeIds 收窄、流程入口/步骤变更、语义条目下线。
2. 破坏性变更必须填写 `MigrationPlan`：受影响消费者、回填运行 ID、校验查询、双写/灰度窗口、回滚方案、负责人、截止时间。
3. 发布前校验迁移计划状态：`approved` 且（已执行或已排期且有治理豁免）；未满足返回 `MIGRATION_REQUIRED`。
4. 回填结果作为 release 证据的一部分（运行 ID、行数、失败数、校验通过率）。
5. 灰度（P1）：按 consumer group 切读新代际；全量后再把 workspace active 指针切到新代际。

#### F4 废弃与退役

1. 治理管理员对对象/属性/关系/动作/绑定发起废弃：填替代项、原因、日落日期、迁移指引。
2. 系统计算受影响消费者并通知（站内信/邮件/Webhook 可配置）；API 响应加 `Deprecation`/`Sunset` 头。
3. 日落前：允许读，禁止新建绑定/新动作/新查询引用（按策略可警告或拒绝）。
4. 日落后：新使用返回 `DEPRECATED`（410 或 422，需契约定义）；已有消费者进入 `grace`，到期 `blocked`。
5. 最终通过一次发布从 active 模型移除；历史 release 仍可读；审计完整。

#### F5 消费（对外契约）

1. 外部系统只经宿主转发；宿主注入调用方身份与消费者 ID。
2. 消费者注册：`consumerId`、类型（应用/数据服务/查询/映射）、owner、固定 releaseId/apiVersion、配额。
3. 读接口返回 `releaseId`、`model{modelId,version,digest}`、`dataRevision`、`authorizationRevision`；字段按策略掩码/省略，并返回 `maskedFields` 元数据。
4. 未注册消费者只能访问 `/status` 与 `/catalog`（可配置），对象读取返回 `CONSUMER_NOT_REGISTERED`。
5. 契约版本：新增字段/枚举值不升版本；删除/改语义升 `X-MetaOntoOS-Api-Version`；旧版至少保留一个发布周期，并提供迁移清单与 sunset 日期。
6. 错误语义统一：未知资源 404；未发布/未生效 409/422 明确码；禁止 200 null 表达“不存在”。

#### F6 数据链路（与数据中心协同）

```
来源系统 → Source(连接器/凭据/责任人)
        → Binding(对象/属性/关系 ↔ sourceEntity/sourceField)
        → MappingPlan(固定 modelRef=modelId@version#digest)
        → QualityPolicy/QualityRun(完整性/唯一性/值域/新鲜度)
        → MaterializationRun(对象/关系实例, 批次/幂等/回执)
        → ObjectInstance/RelationInstance(实例修订)
        → DataService / 应用 / AI 知识接入
```

要求：

- 每个 MappingPlan 固定 `modelRef`；发布新代际后旧映射不会“自动漂移”，需显式升级。
- 质量结果按 `objectType + releaseId` 归档；发布证据引用质量运行 ID。
- 血缘边：`source→binding→mapping→qualityRun→materializationRun→objectInstance→dataService/consumer`；影响分析沿边双向遍历。
- 对象实例的 `modelRef` 指向发布代际，不指向“当前 latest”，避免读新模型读旧实例。

### 3.6 角色与权限

| 角色 | 核心职责 | 关键权限 | 明确禁止 |
|---|---|---|---|
| 建模者 modeler | 建对象/属性/关系/动作/绑定，提变更单 | 草稿读写、提交评审、查看影响 | 审批自己的变更、发布 |
| 数据工程师 data_engineer | 来源接入、映射、质量、回填 | 绑定/映射/质量/回填、查看模型 | 改本体定义（除绑定建议） |
| 治理管理员 governor | 术语、owner、分级、策略、废弃、豁免 | 治理元数据、策略、废弃、豁免（有期限） | 代替评审人批准自己的变更 |
| 评审人 reviewer | 独立评审变更 | 查看 diff/证据、批准/拒绝 | 修改模型、发布 |
| 发布经理 release_manager | 组织发布、窗口、灰度、回滚 | 创建 release、发布、切指针、回滚 | 批准变更（除非同时具备 reviewer 且非作者） |
| 应用开发者 app_developer | 动作/流程/服务消费 | 读已发布模型、注册消费者、读对象 | 改本体定义 |
| 业务用户 business_user | 查对象/关系/路径 | 按 RLS/掩码读 | 建模、发布 |
| 审计员 auditor | 审计与合规 | 只读审计/证据导出 | 修改任何业务对象 |
| 平台管理员 admin | 身份、配额、应急 | 应急 break-glass | 日常建模/审批（应分离） |

**职责分离（SoD）硬规则**：

- 变更作者 ≠ 审批人；高风险（breaking）审批人 ≥2 且至少 1 名治理管理员。
- 审批人 ≠ 发布人（高风险）；同一人不得同时担任作者/审批/发布三个角色。
- 紧急通道：平台管理员可 break-glass 发布，但必须自动生成变更单、记录原因、24h 内补签，否则进入审计告警。

**授权模型**：

- RBAC：角色 → 权限动作（`model:read/write/submit/review/approve/publish/deprecate/govern/audit`，`object:read`，`relation:read`）。
- ABAC/策略：`Policy{subject(role/user), resource(objectType/property/relation), field, effect(allow/deny), mask(none/partial/hash/null), condition}`。
- 字段策略在语义 API 投影层执行：`maskedFields` 返回元数据，不返回原值；对象仍可读。
- 所有策略变更写审计；策略修订号参与授权租约（现状 `authorizationRevision` 已有，扩展策略后继续使用）。

### 3.7 建议数据模型（落点，不在本轮实现）

**PG（平台事实，append-only 优先）**：

- `ontology_change_requests(id, workspace_id, model_id, source_version, source_revision, source_digest, title, purpose, change_type, risk, status, created_by, created_at, updated_at)`
- `ontology_reviews(id, change_request_id, reviewer_id, decision, comment, evidence_digest, created_at)`
- `ontology_approvals(id, change_request_id, approver_id, decision, evidence_digest, expires_at, created_at)`
- `ontology_releases(id, workspace_id, model_id, version, revision, digest, kind(whole/object/rollback), scope_json, approval_id, checks_digest, impact_digest, status, published_by, published_at, rollback_of)`
- `ontology_release_objects(release_id, object_id, object_version, snapshot_digest)`
- `ontology_migration_plans(id, change_request_id, status, backfill_run_ids, validation_query, rollback_plan, owner, due_at)`
- `ontology_consumers(id, kind, name, owner, pinned_release_id, api_version, quota_per_hour, status, created_at)`
- `ontology_deprecations(id, element_kind, element_id, model_id, reason, replacement, deprecated_at, sunset_at, status, created_by)`
- `ontology_policies(id, subject_type, subject_id, resource_type, resource_id, field, effect, mask, condition_json, revision, created_by)`
- `ontology_audit_events(id, workspace_id, actor_id, action, resource_type, resource_id, release_id, detail_json, evidence_digest, created_at)`（只插入，不更新）
- `ontology_release_evidence(release_id, kind, ref, digest, payload_json)`（或直接存对象存储，PG 存引用）

**内核（模型权威）**：

- `ModelRecord` 增 `releaseId`（可选）与 `releaseKind`；`sections.releases` 增 `releaseId/generation/kind/scope/approvalRef`。
- 新增 `ActiveRelease{workspaceId, releaseId, modelId, version, digest}` 节点/属性；`getActiveModel` 仍兼容返回 `modelRef+releaseId`。
- 对象发布日志与 release 关联；`sections.source.releases` 只读镜像并标注 `legacy`。

**迁移策略**：现有已发布版本无 release 记录，上线时生成“baseline release”（`kind=baseline`，审批人=系统，证据=迁移脚本摘要），避免历史版本不可回滚；现有 3 条对象发布日志按 `publication/objectId/publishedAt` 归属到 baseline 或下一 release，冲突时以 `sections.releases` 为准并记录差异。

### 3.8 对外契约演进（v1 → v1.1/v2）

- 所有读响应增加 `releaseId`、`model.releaseId`；`/status` 返回 `activeRelease`。
- 增加消费者注册与配额：宿主注入 `x-metaontoos-consumer`（内部头，不对外暴露），服务端校验注册状态。
- 废弃：响应头 `Deprecation: true`、`Sunset: <HTTP-date>`、`Link: <replacement>; rel="successor-version"`；错误码 `DEPRECATED`（410）、`CONSUMER_NOT_REGISTERED`（403）、`MIGRATION_REQUIRED`（422）、`APPROVAL_REQUIRED`（422）。
- 未知资源统一 404：`MODEL_NOT_FOUND`/`OBJECT_NOT_FOUND`/`RELATION_NOT_FOUND`，禁止 200 null。
- 分页响应统一 `pagination{page,pageSize,total,totalPages}` + `completeness(complete|partial)` + `stopReason`（对象页已有 pagination，补 completeness）。
- 契约测试：对每个错误码、分页边界、限流、版本头、废弃头写自动化契约用例；OpenAPI 由契约文档生成/校验。
- 版本策略：v1.1 为兼容增量；字段掩码与消费者注册若改变既有响应语义，升 v2 并保留 v1 一个发布周期。

### 3.9 验收标准（可直接转测试用例）

| ID | 场景 | 通过标准 |
|---|---|---|
| A1 | 草稿保存 | 保存后 revision+1、digest 变化；未保存不可发布；历史只读 |
| A2 | 无审批发布 | `publishRelease` 无有效 approvalRef 返回 422 `APPROVAL_REQUIRED`；版本状态不变、指针不变 |
| A3 | 职责分离 | 作者审批自己的变更返回 403 `SOD_VIOLATION`；同一人审批+发布高风险返回 403 |
| A4 | 正常发布 | 审批通过后发布生成唯一 `releaseId`；active 指针指向它；`GET /status` 返回该 releaseId |
| A5 | 发布失败 | 注入内核失败；版本仍为 draft/published 状态不变、指针不变；产生 failed attempt 与证据；可重试且不重复 release |
| A6 | 破坏性变更 | 删除属性被判定 breaking；无 migrationPlan 返回 422 `MIGRATION_REQUIRED`；有已批准计划可发布 |
| A7 | 影响分析 | 影响报告包含 mapping/action/flow/API/service 五类消费方；completeness=partial 时前端显式提示且高风险发布默认阻断；不伪造 0 |
| A8 | 废弃 | 宣布废弃后 API 返回 Deprecation/Sunset；日落后新绑定被拒；消费者收到通知；移除只能通过发布 |
| A9 | 回滚 | 回滚生成新 release（rollbackOf 指向旧 release）；active 指向新 release；旧 release 仍可读；审计含原因与操作人 |
| A10 | 字段权限 | 受限字段对无权限角色返回 null/掩码 + `maskedFields`，对象其他字段仍可读；catalog 的 propertyCount 与可见字段一致 |
| A11 | 审计导出 | 一次发布可导出完整证据包：变更单、校验、影响、审批、发布、生效、通知、回滚；不可篡改（hash 链/只插不改） |
| A12 | 对外契约 | 未知版本/对象返回 404；分页越界 422；限流 429；版本头存在；废弃头符合 RFC 8594；契约测试全绿 |
| A13 | 版本目录 | 只显示同一本体版本；`auto-*` 草稿与其它 modelId 不混入；对象发布显示所属 release 代际 |
| A14 | 空态/错误态 | 无实例、无权限、未发布、内核不可用四种状态文案与操作不同；不把“部分结果”显示为完整 |

### 3.10 与行业最佳实践对照

| 做法（行业） | 本项目现状 | 建议 |
|---|---|---|
| Foundry：object/link/action/interface/function 作为一等原语；动作执行有权限与审计 | 对象/关系/动作有；接口/函数/继承无 | P1 补接口/抽象类型、派生属性与函数；动作绑定权限与审计 |
| Stardog/TopBraid：OWL/RDFS 推理 + SHACL 约束（值域/唯一/跨字段） | 仅结构校验 + required/角色基数 | P1 引入约束 DSL（先唯一/范围/正则/跨字段），P2 推理闭包 |
| Foundry：分支/提案/评审后合并；发布有审批与影响 | 线性版本、无审批、直接发布 | P0 审批与发布代际；P2 分支/沙箱 |
| TopBraid/Collibra：术语库、owner/steward、分级分类、策略 | 仅语义条目，无 owner/分级 | P0 治理元数据 + P1 术语工作流 |
| 企业语义层：发布/变更/影响/迁移/废弃全生命周期 | 发布有，变更/迁移/废弃弱 | P0 变更单+迁移门禁+废弃闭环 |
| 数据治理：血缘（OpenLineage）、质量门禁、影响分析 | 数据侧有质量/血缘；本体侧无 | P1 全链路血缘与质量证据入发布 |
| API 治理（Apigee）：消费者注册、配额、Deprecation/Sunset、契约版本 | 有版本头/限流；无消费者注册/废弃头 | P1 契约治理；v1.1 先加 releaseId/404/废弃头 |
| 安全治理：RLS/字段掩码/最小权限/审计 | 全有或全无；无审计导出 | P0 字段策略与审计证据 |
| 可观测：发布证据、运行证据、可恢复 | operation marker + 影响占位 | P0 发布证据中心 + P1 运行时间线/重试 |

---

## 4. 设计缺口清单（P0/P1/P2）

> 每项含：用户故事、边界、验收标准、建议落点。完整机器可读版本见 `gap-matrix.json`。

### P0-01 发布申请与审批门禁（Release Request & Approval）

- **用户故事**：作为治理管理员，我希望任何发布都必须先提交变更申请并获得独立评审人批准，从而做到“谁改、谁审、谁发、依据什么”全程可追溯，且无法自批自发。
- **现状缺口**：`publishModel` 可由编辑器直接发出；无变更单/评审/审批路由与页面；发布确认只有影响摘要占位；operation marker 不能替代审批记录。
- **边界**：包含变更单、评审、审批、职责分离、证据快照、发布前门禁；不包含分支/合并、灰度（P1）。
- **验收**：A2/A3/A4/A5/A11；无审批发布 422；作者自批 403；审批后 sourceDigest 变化则退回；失败不推进；证据包可导出。
- **建议落点**：`backend/src/ontology-kernel/contracts.ts`（ChangeRequest/Approval/Release 类型）、`service.ts`（publishRelease 命令与门禁）、`controller.ts`（CR/评审/审批/release 路由）、`platform-service.ts`（投影与证据）、新增 PG 迁移、`frontend/packages/workbench/src/features/ontology/kernel/workbench/`（变更单页/评审页/发布中心）、`workspace-state.ts`、`contracts/semantic-data.ts`、`docs/api/2026-10-30-semantic-service-contract.md`。

### P0-02 兼容性判定、影响分析与迁移门禁

- **用户故事**：作为发布经理，我希望发布前自动判定变更是否破坏兼容性，并列出所有受影响的映射、动作、流程、数据服务和 API 消费者；破坏性变更没有获批迁移计划时禁止发布。
- **现状缺口**：影响分析只读、仅扫已登记映射运行/已发布模型动作流程/泛化语义查询；无兼容性分类；无迁移计划对象；无发布阻断；不包含数据服务与外部消费者。
- **边界**：包含兼容矩阵、影响报告扩展、迁移计划、门禁、豁免（有期限+审计）；不包含自动回填执行器（复用数据侧 backfill）。
- **验收**：A6/A7；breaking 判定覆盖对象/属性/关系/枚举/required/基数/动作/流程/绑定；completeness=partial 时高风险默认阻断；消费者清单来自注册表而非猜测；豁免需治理管理员+到期时间。
- **建议落点**：`backend/src/ontology-kernel/validation.ts`（新增 `compatibility.ts` 或独立模块）、`backend/src/data/impact-analysis.ts`（扩展消费者/服务/质量）、`service.ts`、`controller.ts`、`platform-service.ts`、PG 迁移、`frontend/.../ModelImpactSummary.tsx`/`DataImpactPanel.tsx`、`contracts/data-impact.ts`。

### P0-03 版本/代际/生效/回滚语义统一

- **用户故事**：作为应用开发者，我需要明确知道当前生效的是哪个发布代际、它包含哪些对象版本、如何回滚，并且历史版本永不被覆盖。
- **现状缺口**：revision/version/object release/active 指针话术混用；发布即生效；回滚只切指针无记录；目录混排 `auto-23` 与其他 modelId；对象发布日志只在 `source.releases`（实测 sections.releases=0）。
- **边界**：包含 release 代际、active 指针、回滚发布、目录收口、对象发布归属；不包含分支/多活/灰度（P1）。
- **验收**：A4/A5/A9/A13；publish 生成 `rel-*`；回滚生成新 release 且 `rollbackOf` 正确；目录只显示同本体；对象发布显示所属 release；`sections.releases` 为权威并完成现状 3 条日志归属核对。
- **建议落点**：`contracts.ts`（ReleaseGeneration/ActiveRelease）、`service.ts`（publish/activate/rollback）、`object-release.ts`、`platform-service.ts`、`controller.ts`、`workspace-state.ts`、`ReleasesPage.tsx`/`ModelVersionDirectory.tsx`/`ModelDefinitionEditor.tsx`、PG 迁移、新 ADR（发布代际与回滚）。

### P0-04 废弃与退役闭环

- **用户故事**：作为治理管理员，我要能宣布对象/属性/关系/动作/绑定废弃、设定日落时间、通知消费方，并在到期后阻止新使用，最后通过发布移除。
- **现状缺口**：只有语义条目 `deprecated` 布尔；无对象/属性级废弃；无日落/替代/通知/阻断/移除发布；无历史保留策略。
- **边界**：包含废弃对象、生命周期、通知、API 头、使用阻断、移除发布；不包含自动代码迁移（只给指引与校验）。
- **验收**：A8；废弃后 API 头正确；日落后新绑定/动作/查询被拒；消费者进入 grace/blocked；移除需已批准变更单；历史 release 仍可读。
- **建议落点**：`contracts.ts`（Deprecation）、`service.ts`（deprecate/sunset/retire 命令或 CR 类型）、`validation.ts`（发布时禁止新引用已日落元素）、`platform-service.ts`（读投影与头）、`impact-analysis.ts`（消费者通知清单）、PG 迁移、工作台废弃向导、`docs/api`。

### P0-05 治理元数据、字段级权限与审计证据

- **用户故事**：作为治理管理员/审计员，我需要为每个对象/属性维护 owner、分级分类、术语，按角色做字段掩码，并导出完整的发布/审批/访问审计。
- **现状缺口**：无 owner/steward/classification/glossary 治理字段；授权全有或全无，hiddenFields 命中即拒整模型读；无对象级 RLS/字段掩码投影；无审计查询/导出；只有 operation marker。
- **边界**：包含治理元数据、策略模型、字段掩码投影、审计事件与导出；不包含自动分级识别、法律留存（P2）。
- **验收**：A10/A11；对象/属性 owner 与分级可维护；无权限字段返回掩码+`maskedFields` 而非整对象 403；catalog propertyCount 与可见字段一致；审计只插不改、可按 release/actor/resource 查询导出；策略变更留痕。
- **建议落点**：`contracts.ts`、`platform-authority.ts`、`platform-service.ts`、`backend/src/shared/domain.ts`（策略求值）、PG 迁移（governance/audit/policy 表）、`frontend/.../GovernancePanel.tsx`、`SemanticDataExplorer.tsx`、`docs/api`、测试。

### P1-01 对象级发布独立化、批量与删除发布

- **用户故事**：作为建模者，我希望一次发布可以包含多个对象，能发布“删除对象”，并且对象版本历史不依赖整模型快照膨胀。
- **现状缺口**：一次只能一个对象；整模型快照派生；无删除发布；发布日志口径不一致。
- **边界**：对象版本独立存储/组合视图、批量、删除发布；不改变“目标对象外等价”的安全门禁。
- **验收**：多对象一次 release；删除对象生成 release 且消费方读不到；对象版本历史独立可查；整模型快照仍可重建；体积/性能在 1000 对象规模可接受。
- **建议落点**：`object-release.ts`、`service.ts`、Neo4j store、`contracts.ts`、工作台对象版本页。

### P1-02 建模原语补齐：接口/继承、约束、函数

- **用户故事**：作为建模者，我希望能定义接口/抽象类型、跨字段约束和派生属性/函数，而不是为每个对象重复属性。
- **现状缺口**：仅 `parentId` 组织树；无接口/继承；无唯一/范围/正则/跨字段约束；无函数/派生属性；无值类型/单位治理。
- **边界**：先做接口 + 单继承（与组织树分离）、约束 DSL（唯一/范围/正则/跨字段）、派生属性只读计算；推理留 P2。
- **验收**：接口属性被实现对象继承且冲突可检测；约束在保存/发布/实例写入三处生效；派生属性不可写、可解释；旧模型兼容迁移。
- **建议落点**：`contracts.ts`、`validation.ts`、`OntologySchemaGraph.tsx`、对象/属性编辑器、语义 API 投影。

### P1-03 全链路血缘与质量门禁

- **用户故事**：作为数据工程师/治理管理员，我希望能从对象属性一键追到来源字段、映射、质量运行和数据服务消费者，并在发布时看到质量证据。
- **现状缺口**：数据侧有质量/血缘，本体侧无；影响分析不沿全链路；质量结果不进发布证据。
- **边界**：血缘图存储与查询、质量阈值入发布门禁、证据引用；不包含自动修复。
- **验收**：给定对象属性返回完整上下游链路；质量低于阈值时发布阻断/豁免；发布证据含质量运行 ID 与通过率；影响分析沿血缘边完整遍历。
- **建议落点**：`data/lineage-events.ts`、`data/dataset-quality.ts`、`impact-analysis.ts`、新增 `ontology-lineage` 服务、工作台血缘视图。

### P1-04 多角色工作台与交接

- **用户故事**：作为评审人，我希望有一个待办收件箱看到分配给我的变更、上下文和截止时间，而不是靠线下通知。
- **现状缺口**：单工作台、无角色视图、无评审 inbox、无交接状态。
- **边界**：角色视图、待办、分配、通知、SLA；不包含复杂 BPMN 引擎。
- **验收**：变更提交后评审人收到待办；超时提醒；交接留痕；角色看不到无权页面/按钮（后端仍强校验）。
- **建议落点**：`shared/domain.ts`、`identity`、工作台壳层、`notifications`、`ReviewPanel`。

### P1-05 对外契约治理（消费者注册、废弃头、OpenAPI）

- **用户故事**：作为应用开发者，我需要注册我的消费者、锁定 API 版本、在废弃前收到通知，并按契约测试保证升级不破坏我。
- **现状缺口**：无消费者注册；无 Deprecation/Sunset 头；无 OpenAPI；200 null 与 404 混用；限流无消费者配额。
- **边界**：注册、配额、版本协商、废弃头、OpenAPI/契约测试；不包含网关级计费。
- **验收**：A12；未注册消费者被拒；废弃头符合 RFC 8594；OpenAPI 与实现一致；契约测试覆盖所有错误码；旧版本保留一个发布周期。
- **建议落点**：`docs/api/2026-10-30-semantic-service-contract.md`、`controller.ts`、`platform-service.ts`、`integrations/dsh-workbench/src/*-host.mjs`、契约测试。

### P1-06 发布可观测与失败恢复 UI

- **用户故事**：作为发布经理，我希望看到每次发布的检查、影响、审批、耗时、失败原因和重试入口，而不是只有一个成功/失败 toast。
- **现状缺口**：无发布证据中心/时间线；unknown 只能靠代码 reconcile；无失败重试 UI。
- **边界**：发布详情、证据包、运行时间线、失败重试、告警；不包含全链路 APM。
- **验收**：A5/A11；发布详情可展开每一步证据；失败可重试且幂等；unknown 有明确“核对中”状态与结果；空态/错误态可区分。
- **建议落点**：`ReleasesPage.tsx`、新增 `ReleaseDetailPage`、`workspace-state.ts`、`platform-service.ts`（operation/evidence 查询）。

### P2-01 推理与约束引擎（OWL/RDFS/SHACL、派生事实）

- **用户故事**：作为建模者，我希望能声明类公理、属性传递/对称、SHACL 约束并得到推理闭包，而不只是结构校验。
- **边界**：先做 SHACL 子集与物化策略；推理结果标注 derived；不改变内核权威。
- **验收**：约束可解释、可关闭；推理结果可重建；性能在目标规模达标。
- **建议落点**：`validation.ts`、新推理服务、Neo4j projection。

### P2-02 分支/沙箱/并行变更与合并

- **用户故事**：作为建模者，我希望在分支上试错、评审后合并，不阻塞主线发布。
- **验收**：分支隔离、diff、冲突检测、合并生成变更单；主线不受影响。
- **建议落点**：内核版本模型、工作台分支切换、合并服务。

### P2-03 术语库/词汇治理与自动语义映射

- **用户故事**：作为治理管理员，我希望维护企业术语、同义词、层级和引用关系，并自动建议对象/属性映射。
- **验收**：术语生命周期、引用完整性、同义词检索、建议可采纳/拒绝并留痕。
- **建议落点**：语义条目模型、`SemanticsPage.tsx`、检索服务。

### P2-04 多本体/跨本体联邦与引用

- **用户故事**：作为平台管理员，我希望多个本体之间可以引用对象/关系，而不是把所有对象塞进一个 modelId。
- **验收**：跨本体引用可解析、权限可组合、影响可跨本体；发布不产生环。
- **建议落点**：内核 model graph、`platform-service.ts`、契约。

### P2-05 合规保留、自动分级与审计分析

- **用户故事**：作为合规官，我希望按法规保留审计与版本、自动识别敏感字段并生成合规报告。
- **验收**：retention/legal hold 可配置；敏感识别建议可审核；审计报表可导出。
- **建议落点**：审计存储、策略引擎、报表服务。

---

## 5. 交付路线与本轮范围

### 5.1 本轮（Batch 1，2 周，必须开发）

1. **P0-01 发布申请与审批**：PG 迁移（CR/review/approval/release/audit 最小集）、3 个命令（submit/approve/publishRelease）、工作台变更单+评审页、发布证据抽屉。
2. **P0-02 兼容性与迁移门禁**：兼容矩阵 v1（对象增删、属性增删/类型、required、枚举、关系、动作/流程/绑定）、影响报告扩展、`MIGRATION_REQUIRED` 门禁、豁免。
3. **P0-03 发布代际与回滚**：releaseId/activeRelease、publish 生成代际、rollback 生成新代际、目录收口、对象发布归属代际。
4. **P0-05a 审计底座**：发布/审批/生效/回滚/废弃五类事件 append-only、按 release 查询/导出；字段掩码在 Batch 2。
5. **测试**：A1-A7、A9、A13 的真库/HTTP 用例；契约测试更新；工作台组件测试。

### 5.2 Batch 2（2 周）

- P0-04 废弃/退役全流程（含 API 头与通知）。
- P0-05b 治理元数据 + 字段级策略/掩码（含 catalog propertyCount 一致性）。
- A8/A10/A11 验收；生产迁移脚本与 baseline release 生成。

### 5.3 P0 验收后再排

P1-01..06；P2-01..05。P1 的顺序建议：先 P1-05 契约治理（对外风险最高），再 P1-03 血缘/质量（全链路闭环），再 P1-01/02（建模能力），最后 P1-04/06（体验）。

### 5.4 明确不做（本轮）

- 不做分支/合并（P2）。
- 不做 OWL 推理（P2）。
- 不做自动回填执行（复用数据侧 backfill，只做计划与证据）。
- 不做多本体联邦（P2）。
- 不改现有语义 API 的 v1 读语义（新增字段兼容；掩码若改变语义则走 v2）。

### 5.5 完成定义（DoD）

- 所有 P0 验收项有自动化测试与真实 HTTP/真库证据；工作台有对应空态/错误态；文档/ADR/契约同步更新；无“未验证即生产就绪”的表述。

---

## 6. 风险与开放问题

1. **审批数据放 PG、模型放内核的跨存储一致性**：采用“批准先行 + releaseId 幂等 + operation 对账”的最终一致；必须定义“审批已过但内核失败”“内核成功但 PG 未落”的对账任务与告警。
2. **现有已发布版本无 release 记录**：必须生成 baseline release，否则历史版本无法按新模型回滚；需核对 3 条对象发布日志（1 simulated + 2 formal）与 `sections.releases` 空值的差异。
3. **单 operator 开发环境的职责分离**：本地只有 `local-operator`/dshAdmin，需要种角色与多主体测试数据；生产需接入企业身份与角色同步。
4. **字段掩码改变 catalog/对象读取语义**：需要 API 版本策略与前端契约同步；不能只改后端。
5. **影响分析上限（runs/consumers 200）**：大规模工作区需要异步影响作业与快照，避免发布时同步扫描超时。
6. **“发布即生效”与业务窗口冲突**：P0 先支持“发布后立即生效”与“手动生效”两种模式；灰度在 P1。
7. **对象级发布的快照膨胀**：P0 接受现状；P1 必须独立对象版本存储或增量组合，否则 1000 对象规模不可持续。
8. **API 消费者注册的冷启动**：无法立即枚举所有外部调用方；先用宿主日志回填 + 宽限期，再强制注册。

---

## 7. 附录：证据与实测记录

### 7.1 代码证据索引

- `backend/src/ontology-kernel/contracts.ts:3`（PropertyKind）、`:81-95`（Command/CommandResult）、对象/关系/动作/发布类型。
- `backend/src/ontology-kernel/service.ts:74-83`（save/publish）、`:84-95`（activate 回退）、`:96-129`（对象发布）、`:130-142`（实例写入）。
- `backend/src/ontology-kernel/validation.ts:164-307`（sections 校验）、`:309-327`（模型结构校验）、`:335-357`（实例/关系基数）。
- `backend/src/ontology-kernel/platform-service.ts:82-94`（catalog）、`:95-103`（对象分页）、`:139-145`（model/activeModel）、`:173-189`（checkModel）。
- `backend/src/ontology-kernel/controller.ts:15-32`（请求边界）、`:57-80`（路由全集，含无审批/审计路由的事实）。
- `backend/src/ontology-kernel/platform-authority.ts:12-24`（全有或全无授权）。
- `backend/src/data/impact-analysis.ts:164-204`（消费者枚举）、`:384-531`（模型影响分析）。
- `frontend/packages/workbench/src/features/ontology/kernel/workbench/OntologyWorkbenchEditor.tsx`（六页签/按钮/状态）。
- `frontend/packages/workbench/src/features/ontology/kernel/workbench/sections/ReleasesPage.tsx`（版本/发布页）。
- `frontend/packages/workbench/src/features/ontology/kernel/workspace-state.ts:91-93,199-216,249-268`（可发布/发布/对象发布/对账）。

### 7.2 实测快照（`probe-result.json` 摘要）

- active：`local-ontology@23.1`，revision 4，published，digest `ab894e…886d`。
- 规模：34 objectTypes / 39 relationTypes / 212 properties / 35 bindings / 1 action / 1 flow / 3 rules / 3 identityRules / 9 valueRules / 0 measures / 10 semanticsItems。
- 版本目录 4 条：v22、v23.1、auto-23（draft）、其他 modelId v1。
- catalog 3 个已发布模型（v22、v23.1、本地初始化验收 v1），v23.1 为 workspaceActive。
- 实例：v22/v23.1 的对象与关系 total 均为 0。
- 发布日志：`sections.source.releases`=3（1 simulated、2 formal），`sections.releases`=0。
- 错误态：内部未知版本 200 null；对外未知版本 404 `MODEL_NOT_FOUND`；未知对象 200 null；catalog 带查询参数 422 `INVALID_REQUEST`。

### 7.3 复跑方式

```powershell
cd D:\Hermes\Workspace\10_Projects\MetaPlatform-Ontology\verification\2026-11-26-round1\pm
node probe.mjs
```

脚本只读：dev-login 获取会话 → 直连 3104 → 读 active/catalog/objects/relations/check/错误态；不打印 token，不写产品库。

---

**最终判断**：当前设计足以支撑“单团队、小规模、人工把关”的本体建模与发布；**不足以支撑“多角色、可审计、可回滚、可迁移、可废弃、可消费治理”的全链路本体管理**。按本设计补齐 P0 五项后，才具备生产级全链路管理的产品条件。
