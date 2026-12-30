# MetaOntoOS 本体平台全量审查（2026-12-28）

> 范围：`backend/src/ontology-kernel`（内核权威）、`backend/src/application`（动作运行时）、`frontend/packages/workbench/src/features/ontology`（正式工作室工作台）、`integrations/dsh-workbench`（宿主代理）、`docs/` 相关计划/ADR/审查记录，以及本地固定环境。
> 方式：只读代码审查 + 定向自动化测试 + 本地 HTTP 探测。**本轮未修改产品代码、未提交、未重启任何固定实例。**
> 基线：HEAD `2fb1160d`（`main`）；运行中版本 `d7004e0a`（与 HEAD 差异仅在文档/README）。工作树中存在另一 Agent 未提交的应用中心 v2 改动，本报告已将其纳入运行时现状判断。

## 1. 结论摘要

正式平台已从原型收敛为 **「领域 = 本体容器（`ontology-*`，可容纳多对象类型） + 对象类型为唯一版本化单位（ADR 0024） + 生命周期工作室九页签」** 的结构化本体内核：可保存/校验/发布/激活/回滚定义，可写对象与关系，可提供语义数据面读取（对象、关系、路径、语义表）与单类型对象查询/聚合，并在内核之外接入了**一个受控的应用动作运行时**。

但距离「可执行、可治理、可被业务与 Agent 消费的完整本体平台」仍有明显缺口，集中在五类：

1. **执行力不足**：业务规则、函数、大多数动作只是定义与元数据；运行时只有一个 `platform-property-update@1` 提供方，流程仅 1–3 步线性。
2. **表达力不足**：接口/继承仅存在于前端 `sections.source` 快照，内核不感知；属性类型只有 6 种标量，无数组/嵌套/值类型/单位/精度语义；写入约束较浅。
3. **演进治理缺失**：无删除（领域/版本/草稿）、无导入、版本对比组件未接线、无模式变更影响分析与实例迁移/回填。
4. **消费面单薄**：对象查询仅单类型、单版本，过滤 5 个比较运算、无排序/OR/跨类型 join/图算法/推导关系；无面向本体的原生 MCP 或类型化 SDK。
5. **工程卫生**：数百 KB 原型死代码仍留在 `kernel/` 与 `studio/` 目录；多份审查/差距文档已滞后于实现。

## 2. 本地环境（已验证运行）

| 入口 | 地址 | 结果 |
| --- | --- | --- |
| 工作台/官网入口 | http://127.0.0.1:3103/ | HTTP 200，标题 HuntianOS |
| 静态站点路径 | http://127.0.0.1:3103/website/ | HTTP 200 |
| 业务 API 健康 | http://127.0.0.1:3104/health | HTTP 200，`{"ready":true,"scope":"local-development-workspace"}` |
| Supabase PostgreSQL | 127.0.0.1:56422 | 端口监听中 |
| Neo4j | 127.0.0.1:56643 | 端口监听中 |

本轮进入时固定实例**已在运行**，按 `CLAUDE.md` 约定未执行 `dev:restart`/`dev:stop`/迁移操作。

## 3. 本轮验证记录

| 检查 | 命令 | 结果 |
| --- | --- | --- |
| 实例/HTTP 探测 | `Invoke-WebRequest` 访问上表四个端点 + 端口监听检查 | 均可用（见第 2 节） |
| 内核平台测试 | `npm run test:ontology-kernel-platform --prefix backend` | exit 0；186 tests / 186 pass / 0 fail |
| 前端本体定向测试 | `node --test` 运行 lifecycle、studio-overview、collections、modeling-studio、theme、demo-bridge 等用例 | exit 0；61 tests / 61 pass / 0 fail（含版本回滚、导出规范化、九页签渲染） |
| 未执行 | 后端全量 `npm test` / `test:db`、宿主 `npm test`、typecheck/build、`quality-gate`、真实浏览器 E2E、远程 CI、生产验证 | **未验证**，不得写成通过 |

## 4. 已具备的能力与边界（避免误判）

- **九页签工作室**：`OntologyLifecycleStudio.tsx:53` 定义 `overview | objects | interfaces | relations | actions | rules | semantics | bindings | versions`。这是 UI 分区，不等于九类资产都在内核中有对等能力。
- **类型化内核**：`contracts.ts:3-25` 的 `ModelDefinition = { objectTypes, relationTypes, sections? }`；注释明确 `sections` 承载的是类型化内核**不建模**的分区（actions、flows、bindings、rules）。`validateSections` 仅做 `sections.source.working` 内的结构/引用校验，且不覆盖 `interfaces`、`functions`、`semantics` 条目。
- **生命周期**：保存、发布、激活历史版本（回滚）、对象级发布（`publishObjectRelease`）、模型目录与投影重建。`OntologyLifecycleStudio.tsx:491,1178` 的激活弹窗即版本回滚；旧审查 `docs/quality/2026-12-22-ontology-lifecycle-audit.md` 的 C-02「无回滚」**已部分过时**。
- **导出**：`OntologyStudioCollections.tsx:192-237` 导出规范 JSON 快照（含 `working-draft`/`published` 状态），无凭证。**没有导入**。
- **数据面**：`GET/POST /api/ontology/kernel/*` 与 `/api/data/semantic/*`（`controller.ts:113-124`）提供模型、校验、命令、投影、对象、关系、路径、语义表。对象查询契约见 `contracts/object-query.mjs:2-20`。
- **应用运行时**（2026-12-25/26 起，位于 `backend/src/application`，不属于内核）：唯一提供方 `PROVIDER='platform-property-update@1'`（`provider.ts:9`）；执行前校验正式归档、`exact-tuple` 身份规则、来源可用、动作执行定义；`precondition` 非空直接 `APPLICATION_PRECONDITION_UNSUPPORTED`（422，`provider.ts:72`）；仅允许 `origin==='platform'` 且非 `reference` 类型属性的赋值。这是「受控平台属性更新」而非通用动作运行时。
- **权限**：`platform-authority.ts:20-37`：模型读/写/发布走共享 `evaluateAccess`；对象读写按 `object:<id>` 授权并支持字段 `hiddenFields` 掩码；`relation:read` 只要拥有任意对象授权即放行。

## 5. 缺口分级清单

### P0 — 决定平台能否成为「可执行、可演进的业务语义底座」

| 编号 | 缺口 | 现状证据与影响 |
| --- | --- | --- |
| P0-1 | **规则与函数不可执行** | 业务规则以自由文本保存，界面明示「自由文本·定义已保存，不在内核中执行」（`OntologyStudioCollections.tsx:291`）；函数「当前内核只保存与校验定义，不提供函数体执行器」（同文件函数区说明），投影 `executable` 为 `false`；身份/值规则仅在数据映射校验、对象查询与应用运行时中被有限读取。结果：无法用本体规则推导关系、校验实例一致性或做业务决策。 |
| P0-2 | **动作编排与运行时能力单一** | 仅 `platform-property-update@1`；流程只支持 `start? → action → end?` 的 1–3 步线性结构，禁止 `condition/inputs/outputs/endCondition/exceptionPath`；无分支、并行、定时、重试、通用补偿图、外部系统调用、建关系动作。结果：绝大多数业务写动作无法用本体描述并执行。 |
| P0-3 | **本体演进缺少治理闭环** | 无领域/版本/草稿删除，无导入，无模式变更影响分析、兼容性检查、实例回填或迁移工具；ADR 0024 规定类型升级后缺失字段读为空，但没有任何工具保证历史实例仍满足新约束。属性改名/删除/类型收窄可能产生静默空洞。 |
| P0-4 | **数据消费面不足以支撑真实业务** | 对象查询仅单对象类型、单版本；过滤仅 `eq/gt/gte/lt/lte`（无 `contains/!=/in/OR/嵌套`），无排序参数，聚合仅 `count/sum/avg/min/max`（`object-query.mjs:2-20`）；路径查询只做点对点；无跨类型联合查询、推导/传递闭包关系、时间有效关系、图算法；无本体原生 MCP server 或类型化 SDK，Agent/外部消费依赖自定义宿主代理与 REST。 |

### P1 — 影响正确性、可信度与可运营性

| 编号 | 缺口 | 说明 |
| --- | --- | --- |
| P1-1 | **写入约束不完整** | `validation.ts:170-183` 的 `propertyValues` 只校验「必填存在、字段已声明、标量类型兼容」；字符串类属性（`date`/`enum`/`reference`）不做日期格式、枚举成员、引用目标存在性校验。属性无范围/正则/唯一性/默认值/精度/单位。 |
| P1-2 | **接口与继承只是前端约定** | `backend/src` 中无 `interfaces` 处理；接口定义只存在于 `sections.source.working.interfaces`。实现接口时前端把接口属性复制到对象（`origin='interface:<id>'`），接口后续变更需前端重新同步；内核无接口多态、接口级校验、接口版本化或按接口查询。`parentId` 只是父子归属，不继承属性与动作。 |
| P1-3 | **生命周期运维缺口** | 仅导出、无导入；无删除；`ModelVersionCompare.tsx`/`version-compare.ts` 只被测试引用、正式界面无入口（版本对比未接线）；无变更影响分析、无草稿差异审阅。 |
| P1-4 | **授权粒度较粗** | 仅模型级 + 对象级/字段级；无接口、关系类型、动作、规则、函数级别的独立授权；无数据驱动的动态策略。 |
| P1-5 | **原型死代码仍在正式目录** | `features/ontology/kernel/` 与 `studio/` 下并存 `OntologyKernelStudio.tsx`、`demo-bridge.ts`、`studio-document.ts`、单行约 402 KB 的 `demo-document.ts` 等原型资产；增加维护成本与首次加载风险。 |
| P1-6 | **文档与实现脱节** | `docs/research/2026-12-21-metaontoos-ontology-gap-analysis.md` 为 12-21 快照，早于多对象容器、九页签与应用运行时；`docs/development/2026-12-22-demo-capability-parity.md` 仍称「不运行任何规则/动作/函数」，已被受限应用运行时部分更新；12-22 审查的 C-02 已部分修复但文档未更新。 |

### P2 — 表达力与体验增强

- 属性类型仅 `string|number|boolean|date|enum|reference` 六种标量：无数组/多值、嵌套对象/结构体、值类型（Value Type）、度量单位与精确小数语义（查询层已有精确十进制注释，但定义层未暴露精度/单位）。
- 无属性派生/计算属性、只读标注、正则/范围/跨属性约束、条件必填。
- 本体自身缺多语言标签、同义词、作者/变更说明、本体级检索（仅有目录浏览）。
- 无标准格式导入导出（OWL/RDF、JSON Schema、OpenAPI/GraphQL 等）、无代码/SDK/文档生成。
- 无草稿自动保存/协作编辑冲突提示的说明（未见相关实现）。

## 6. 建议优先级

1. **先把约束做实（成本低、收益高）**：补齐枚举成员、日期格式、引用目标存在性校验，并提供变更校验/影响分析；新增对应回归测试与质量门禁。
2. **明确「可执行」的下一档**：要么把规则/函数设计成受限可执行模型（编译到内核可校验的表达式），要么在文档中清晰定位为「声明层」，避免界面暗示可执行；扩展动作 provider 与条件流。
3. **补生命周期闭环**：导入（与导出对称）、版本对比接线、草稿到发布的差异审阅、删除策略。
4. **补数据消费表达力**：排序、更多算子/OR、跨类型查询或明确由数据服务承担；评估本体原生 MCP/SDK。
5. **清理原型死代码并同步文档**，把本报告纳入 `docs/quality/` 持续跟踪。

## 7. 本轮未验证项

- 后端全量测试、真库用例、宿主测试（历史记录存在 1 个既有失败与 28 skip，本轮未复跑）。
- 前后端 typecheck/build、`quality-gate`、真实浏览器端到端。
- 生产环境与远程 CI 状态。
- 应用中心 v2 工作树改动的编译/测试与「属性更新」以外的运行时能力。
