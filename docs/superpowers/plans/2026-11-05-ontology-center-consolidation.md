# 本体中心收敛：合并「本体模型 / 既有建模」并退役旧建模（2026-11-05 交接计划）

## 0 状态与目标

- 用户决定：**本体中心只保留一个入口**，把「既有建模」（PostgreSQL 旧建模）合并进「本体模型」（Neo4j 语义内核），**最终退役旧建模 UI 与写入路径**（方案 3）。
- 本文件是**新对话/新开发批次的任务书**：先做范围决策与迁移设计，再分阶段实施。本文不代表已完成任何代码。
- **2026-11-05 进度更新：Phase 0 已完成**。4 个决策已作答（见 §2 决策记录）；旧数据/深链接只读盘点见
  `docs/verification/2026-11-05-ontology-consolidation-inventory.md`；Phase 1–4 详细实施计划与迁移 dry-run 设计见
  `docs/superpowers/plans/2026-11-05-ontology-consolidation-phase1-4.md`。Phase 0 未写任何迁移写路径，也未改产品代码。
- 当前基线：`main` = `4189d2b8`（含既有建模空白热修 PR #39）；固定实例运行同版本；本地语义内核因 Windows 保留端口临时发布在 `127.0.0.1:56896`（运行配置/回执已同步；恢复 56643 需管理员 `net stop winnat && net start winnat` 后重建容器）。
- 依据（必读）：
  - `docs/superpowers/specs/2026-10-25-ontology-model-workspace-design.md`（双入口设计边界：不自动转换/合并/双写）
  - `docs/superpowers/plans/2026-10-25-ontology-model-workspace.md`（内核工作区接入）
  - `docs/development/2026-11-04-walkthrough-gap-5-11-2.md` §3（旧建模→内核发布的状态与引导，已知部分修复）
  - `docs/verification/2026-11-04-walkthrough-gap-recheck.md`（“两套 UI 并存”缺口记录）
  - `docs/superpowers/specs/2026-10-21-ontology-first-database-design.md`（权威存储与数据中心消费内核已发布模型）

## 1 现状盘点（2026-11-05 本地实测）

| 能力 | 「本体模型」（内核） | 「既有建模」（旧 PG） |
| --- | --- | --- |
| 模型定义 | Neo4j `local-ontology` v22，已发布/当前生效；模型版本、草稿、校验、发布、修订历史 | PostgreSQL 快照 `metaontoos_ontology.workspaces`（33 个业务对象、草稿、对象级 release、semantics 10 项） |
| 对象记录 | 内核 `OntoKernelObject` **2 个**（2026-11-05 盘点更正：19 是全 namespace 合计；当前 workspace 仅 2 个且属于验收模型，不属于 local-ontology）；数据中心平台记录/映射写入 | `metaontoos_ontology.objects`/`draft_history`/`model_history` 旧记录 |
| 识别 | 无（旧建模内） | `metaontoos_ontology.recognition_*`（数据集/行/附件/任务/采纳/别名/实例链接） |
| 图表 | 无（旧建模内） | 既有建模/图表对象抽屉，深链接 `#ontology-recognition=` 等路由旧页 |
| 消费方 | 数据中心、应用中心、平台记录（读内核已发布模型） | 只有工作台旧 UI；旧页草稿不发布则下游不可见 |
| 发布粒度 | **整模型版本**（不可变修订） | **对象级 release**（v1.0.0 等），与整模型版本语义不同 |

关键差异：内核是整模型版本 + 对象/关系记录；旧建模是对象级 release + 识别/图表。合并时必须先决定“对象级历史怎么落在整模型版本上”。

## 2 待用户/产品决策（Phase 0，先答再写代码）

1. **历史保留策略**
   - A（推荐）：旧对象级 release 仅作为**只读历史归档**保留在 PG（冻结、可从旧记录查看），迁移只保证**当前工作模型/草稿**进入内核并发布为下一内核版本；避免伪造对象级版本。
   - B：为内核增加对象级 release 能力（对齐旧语义，工作量大、影响内核契约）。
2. **识别与图表归属**
   - A（推荐）：识别任务/附件与图表作为**数据中心/应用中心能力**保留（数据接入识别、资产图表），本体中心只保留“对象/属性/关系/规则/动作/编排”的模型定义；旧页深链接改路由到新位置。
   - B：识别/图表迁入内核模型中心，作为模型对象视图的一部分。
3. **旧页退役方式**
   - A（推荐）：迁移验收后移除「既有建模」tab，旧 PG 数据**只读冻结**保留一个发布周期；提供导出/回滚脚本。
   - B：直接删除入口（不推荐，无法回滚历史核对）。
4. **迁移范围**
   - 是否迁移 33 个对象对应的草稿、semantics、对象级 release 的**当前值**（不迁移历史 release 时以最新值为准）；识别附件是否保持原引用。

### 2.5 决策记录（2026-11-05，Phase 0 输出；证据见盘点报告）

> 依据：`docs/verification/2026-11-05-ontology-consolidation-inventory.md`。以下为**建议答案**；其中 D2 的“识别归属”与 3 个衍生决策需要用户确认（见 §2.6）。

| # | 决策 | 答案 | 代码/数据依据（摘要） |
| --- | --- | --- | --- |
| D1 | 历史保留策略 | **A（归档）** | 内核只有整模型 `ModelRecord{definition,revision,status,digest}` 与 4 种命令，无对象级版本载体（`backend/src/ontology-kernel/contracts.ts:25,26,36-42`）；旧 release 仅存 PG 快照/`model_history`，内核模式下快照自切点冻结（`backend/src/ontology/repository.ts:236-252`）。B 需新增对象级类型/命令/存储/API/外部契约，且内核连“列某版本全部修订”都不支持（`store.ts:61-63`）。 |
| D2 | 识别与图表归属 | **A（修正版，已按数据中心设计对齐）**：图表视图归 AI 中心/宿主（定义读内核已发布模型、实例/来源读数据中心）；识别的**数据接入/解析/登记**归数据中心（已有「添加数据」向导），**候选审核/采纳（写模型定义）归本体中心单一工作区**（数据中心页面不得写本体模型）。旧页深链接改为落本体工作区识别面板/对象定义。 | 图表是 Agent 工具运行时输出、无持久化（盘点 §2.6）；图表抽屉强依赖旧 `OntologySnapshot` + `/api/ontology/modeling/preview`（`chart-object-detail.mjs:41-111`；`client.tsx:172`）。识别采纳直接改 `working.objects/relations` 并经 `persistRecognitionModel → writeModel` 写模型（`recognition/repository.ts:197-217`；`ontology/repository.ts:326`）——这是模型写动作，按 CLAUDE.md 边界与 ADR 0008/0014 属本体中心写权威；数据中心设计明确“跨中心不改变其他中心状态”（`docs/superpowers/specs/2026-10-14-data-center-design.md:126`）。详见 [对齐评审](docs/verification/2026-11-05-ontology-data-center-design-alignment.md)。 |
| D3 | 旧页退役方式 | **A（分两阶段）**：先只读冻结一个发布周期（保留归档入口与导出/回滚），验收后移除「既有建模」tab、旧写 API 返回 410 `LEGACY_MODELING_RETIRED`；旧 PG 数据只读保留、不删除。 | 旧页已有 `readonly` prop（`OntologyPage.tsx:48`）与编辑态标记；后端 `DomainError(message,status,code)` 支持 410（`backend/src/ontology/domain.ts:8-10`）；缺全局写闸与归档页（需 Phase 1/3 新增，见 Phase 1–4 计划）。 |
| D4 | 迁移范围 | **当前工作模型 + semantics 当前值 + 旧模型未迁移分区原样随 `sections.source` 进入内核；历史对象级 release / 整模型历史 / 对象创建草稿 / 识别附件字节 / 图表 不迁移**（分别只读归档或保持原引用）。本地 `local-ontology` 当前修订已镜像并发布（`model_sync_intents` rev22 applied + 内核 v22 rev23 published），迁移工具在本地以“确认/补齐”为主，不再造新版本。 | 投影已无损（`model-projection.ts:85-103`）；`sections.source` 同时被数据中心映射/影响分析消费（`data-mapping/service.ts:23-37`；`data/impact-analysis.ts:168-187`）。草稿是 4 步对象创建流、不在模型快照内（`object-drafts.ts:3-7`；`repository.ts:480-506`）；识别附件是独立表 + 对象存储引用；图表无持久化。 |

**对交接计划早期假设的更正（均以盘点为准）**：

1. “内核当前不支持 rules/actions/flows/bindings 的完整定义”（§6）**已过时**：内核 `ModelDefinition.sections.source` 逐字携带整个旧模型，`validateSections` 对 actions/flows/bindings/rules/identityRules/valueRules/measures/semantics 做引用校验（`backend/src/ontology-kernel/validation.ts:60-217`）；数据中心影响分析已在消费这些分区（`backend/src/data/impact-analysis.ts:168-187`）。真正的缺口是**前端内核工作区拒绝 `sections` 且命令预检 64 KiB < 当前定义 185 KiB**（`frontend/.../services/model-contract-validation.ts:19-20,52-55`）与**编辑 UI 未覆盖这些分区**，而不是契约装不下。
2. “`OntoKernelObject` 19 个”（§1）更正为当前 workspace **2 个**，且属于验收模型 `本地初始化验收_20261026`，不属于 `local-ontology`；对象实例主要由数据中心平台记录/映射写入。
3. “图表对象抽屉”之外还有**底层旧读依赖**：AI 图表/实例/对象查询工具、首页星图、应用中心提案、数据中心血缘仍读旧模型/旧预览接口（盘点 §4.4）；其中应用中心还直接读 PG 冻结快照并在对象级 release 上解析 actions/flows（`backend/src/application/repository.ts:38`；`provider.ts:13-19`）。这些必须在关闭旧读接口前迁移。
4. “本地内核端口 56896 为临时方案”（§6）保持不变；所有脚本/工具只读运行配置 `ontologyKernel.origin`，不硬编码端口。

### 2.6 衍生决策状态（2026-11-05 用户指示后）

> 用户 2026-11-05 指示：“**UI 按照之前的设计，底层按照架构底层来弄**”。据此锁定：
> - **D6 编辑能力（已确认）**：单一入口沿用既有对象主线本体工作台设计（六业务导航页 + 九对象页签 + 四步创建/草稿箱/发布核对等既有交互），在其上补齐 actions/flows/bindings/rules/semantics 全量编辑；不新建通用编辑器、不缩水、不保留双入口。
> - **D7 内部写入通道（已确认）**：用户模型写只走内核命令；识别采纳/数据登记等内部变更走“PG 发件箱意图 → 内核 `saveModel` draft”（CLAUDE.md 允许的跨存储 outbox 机制），不再是旧建模 UI 写路径。
> - **D8 回滚（已确认）**：按架构 active 指针语义，新增内核 `activateModel` 命令（只切 active、不产生新修订），Phase 1 Task 1.5 实施并更新外部契约文档。
> - **D9 读依赖顺序（已确认）**：Phase 1 迁读源 → Phase 3 冻页面/关用户写 → Phase 4 关只读旧接口。
>
> 识别归属已按数据中心设计对齐（2026-11-05）：数据中心的“数据接入/添加数据”保留上传/解析/登记；识别候选审核与采纳放到本体中心单一工作区（写模型定义的动作），数据中心页面只提供跨中心链接、不写本体模型。详见 [对齐评审](docs/verification/2026-11-05-ontology-data-center-design-alignment.md)。

## 3 目标架构（建议）

- **唯一权威**：Neo4j 语义内核的模型版本（整模型不可变修订），旧 PG 数据仅作为迁移来源与只读归档。
- **单一入口**：本体中心 = 唯一「本体模型」工作区（对象/属性/关系/角色 + actions/flows/bindings/rules/semantics 分区编辑 + 版本历史/发布状态/发布校验）；不再保留第二个建模 tab。
- **识别/图表**：图表视图归 AI 中心/宿主（定义读内核已发布模型，实例/来源读数据中心）；识别的数据接入/解析/登记归数据中心（已有「添加数据」向导），候选审核/采纳归本体中心单一工作区；数据中心页面不写本体模型；旧深链接做重定向映射。
- **写入路径**：所有模型定义写入只走内核命令（`saveModel/publishModel`）；旧 PG 建模写入在迁移完成后关闭（API 返回 410/只读错误）。
- **数据中心/应用中心影响**：数据中心已消费内核已发布模型的 `sections.source`（映射规则/影响分析）；应用中心仍读 PG 冻结快照与对象级 release，必须先迁移读源（见 Phase 1–4 计划 §3）。契约/影响分析确认新版本兼容后即可切换。
- **版本口径**（Phase 1 固定）：`modelId = workspaceId` 稳定；内核 `version` 为人类可读语义版本（新版本由用户/迁移命名，不再绑定 PG revision）；已发布 `local-ontology@22` 作为迁移基线，不伪造对象级 release 版本。

## 4 分批实施建议（详细任务见 Phase 1–4 计划）

> 以下为阶段摘要；可执行的任务分解、文件清单、测试、迁移 dry-run 报告字段与验收证据在
> `docs/superpowers/plans/2026-11-05-ontology-consolidation-phase1-4.md`。

### Phase 0 决策与盘点（无代码）——**已完成（2026-11-05）**
- 产出：本文件 §2.5 决策记录；`docs/verification/2026-11-05-ontology-consolidation-inventory.md`（旧表行数、对象/草稿/识别/图表清单、深链接清单、内核盘点、映射缺口）。
- 验收：用户确认 §2 四个问题 + §2.6 三个衍生决策；确认前不进入 Phase 1 写路径。

### Phase 1 内核能力补齐与读源迁移（实施前必须先做）
- 前端内核工作区兼容 `sections`（放宽精确 shape、64 KiB→256 KiB 预检），否则迁移后无法用新 UI 打开/保存旧模型；
- 单一工作区补齐旧页的建模分区编辑（actions/flows/bindings/rules/semantics/对象级 release 归档视图），模型写入只经内核命令；
- 修复版本口径与 active/revision 语义；补“按版本回退”能力（`activateModel`/前向回滚二选一，见 §2.6）；
- 迁移旧读依赖：应用中心改读内核定义、图表/AI 工具/首页星图/数据中心血缘改读内核已发布模型或语义数据面。
- 测试：内核契约/校验/投影往返单测 + 一次性库真库用例（`.local/scratch-db2.mjs`）+ 内核真库 opt-in 用例。

### Phase 2 迁移工具（一次性脚本 + 报告；本期只做 dry-run 设计与脚本骨架，不写生产写路径）
- 新增 `backend/scripts/migrate-ontology-legacy-to-kernel.ts`（或等价），默认 dry-run；只读运行配置（不硬编码端口）；
- 幂等：稳定 `operationId`（如 `consolidate:<workspace>:<revision>:saveModel`），重复运行不产生重复模型版本；
- 只经内核命令（`saveModel`/`publishModel`）写入，不直接写 Neo4j；先判“已迁移/待发布/待镜像/冲突”四态再决定是否写；
- 失败中止且不产生部分发布；保留 PG 原数据与旧内核版本，回滚按版本（Phase 1 能力）；
- 真库验证：一次性库 harness + 隔离内核 namespace（不得写入固定实例工作区）；迁移后计数/摘要/发布状态核对报告；
- 在 local 固定实例上只允许 **dry-run**（只读）并记录报告；生产执行须用户明确批准 dry-run 报告后另行开闸。

### Phase 3 单一入口与只读归档
- 前端：`OntologyCenterPage` 移除「既有建模」tab；旧页保留只读归档入口（`?legacy=readonly` / 显式“历史归档”）；识别/图表深链接按映射表重定向；
- 后端：旧建模写入 API 加全局只读开关（配置），写请求返回 410 `LEGACY_MODELING_RETIRED`；识别路由/白名单补缺或明确关闭；识别页迁至数据中心、采纳写模型经内核命令；
- 浏览器验收：单一入口可完成对象/属性/关系/规则/动作/编排/版本/发布；旧深链接不空白；数据中心读新版本正常。

### Phase 4 退役与验收
- 关闭旧写入、旧页转为只读归档/下线 UI，旧表归档（不删除）、导出/回滚脚本、更新文档与运维手册；
- 验收清单：迁移前后对象/属性/关系/分区计数差异报告 0 未解释项；内核新版本发布并 active；数据契约/影响分析无 BREAKING；浏览器走查通过；回滚演练（只读归档恢复 / 按版本回退 / PG 快照恢复）成功。

## 5 验收标准（合并完成定义）

- 本体中心侧边栏**只有一个建模入口**；不存在需要用户判断“该去哪个页面维护”的双入口。
- 当前旧建模工作模型/草稿可迁移为内核模型新版本并发布；未迁移项有明确清单与所有权说明。
- 识别/图表功能仍可用（迁移到明确归属页面），旧深链接重定向正确。
- 旧 PG 数据只读冻结、可导出/回滚；数据中心的已发布模型消费与影响分析通过。
- 本地与 CI（账单恢复后）验证：typecheck、一次性库真库、前端/宿主测试、浏览器走查；生产迁移脚本 dry-run 报告经用户确认后才执行。

## 6 风险与边界

- **版本语义不对齐**（对象级 release vs 整模型版本）是最大风险；建议 1A 归档而非伪造。已核实：内核无对象级版本载体，且镜像版本号当前绑定 `String(PG revision)`，两者不能互相冒充（盘点 §5.3）。
- **真正的内核缺口是“工作区入口”而不是“契约装不下”**：`ModelDefinition.sections.source` 已逐字承载 actions/flows/bindings/rules/semantics，且被数据中心影响分析消费；但前端内核工作区拒绝 `sections`、命令预检 64 KiB < 当前定义 185 KiB，且没有这些分区的编辑 UI。迁入内核不需要新增对象级契约，但**必须**在 Phase 1 修前端校验/上限并补编辑能力；不可在迁移脚本里绕过 UI 校验“偷偷塞入”。
- **旧读依赖面比交接计划最初列的大**：除 `#ontology-recognition=`/图表对象抽屉外，AI 图表/实例/对象查询工具、首页星图、应用中心提案、数据中心血缘仍读旧模型或旧预览接口；应用中心还直接读 PG 冻结快照与对象级 release。先迁读源、再拆页面/关写接口（盘点 §4.4）。
- **单入口 = 能力不能缩水**：旧页的动作/编排/绑定/规则/语义/对象级发布与草稿箱编辑能力，在退役前必须有明确去向（迁入内核工作区 / 只读归档 / 归属于应用中心或数据中心），否则“合并双入口”会变成“丢功能换入口”（§2.6 衍生决策 2）。
- 旧识别/图表深链接分散在前端多处；需要全量清单 + 重定向测试（已产出 11 条导航入口、33 条旧路由清单；Phase 3 按映射表实施）。
- 本地内核端口来自运行配置（当前为临时方案，生产/CI 不同）；所有脚本/工具不得硬编码端口（只读运行配置 `ontologyKernel.origin`）。
- 迁移工具必须默认 dry-run，任何生产执行需用户明确批准；不允许删除旧数据。本地验证只用 `.local/scratch-db2.mjs` 一次性库 + 隔离内核 namespace，不写固定实例工作区。

## 7 给新对话的启动提示（可直接粘贴）

> 目标：按 `docs/superpowers/plans/2026-11-05-ontology-center-consolidation.md` 实施本体中心收敛（合并双入口、退役旧建模，方案 3）。先完成 Phase 0：回答计划 §2 的 4 个决策并建立旧数据/深链接清单（只读盘点），然后给出 Phase 1–4 的详细实施计划与迁移 dry-run 设计；暂不写迁移写路径。遵守 CLAUDE.md（分支、迁移 manifest、禁止生产/固定实例库写入、记录真实证据），本地数据库验证用 `.local/scratch-db2.mjs`，内核连接读运行配置（本地当前 127.0.0.1:56896），不要硬编码端口。
