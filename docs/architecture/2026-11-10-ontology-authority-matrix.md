# 本体/数据权威矩阵与跨存储边界（Phase 5 Slice 5）

日期：2026-11-10
状态：**文档与契约不变量测试已落地；生产未启用。**
适用分支：`feat/ontology-platform-phase5`

本文把“每个数据域只有一个写入权威、读取有明确 head”写成可核对矩阵，并记录当前代码中
kernel-first 与 legacy 两条内部写通道、`workspaceActive` 读投影、两套 revision 口径、归档只读边界，
以及启用顺序和回滚边界。矩阵描述**当前实现**；标注“目标/未启用”的条目尚未在生产验证。

依据：

- `docs/adr/0017-neo4j-ontology-authority.md`（Neo4j 本体权威）
- `docs/adr/0018-workspace-active-model-contract.md`（`workspaceActive` 契约）
- `docs/adr/0019-kernel-first-internal-model-changes.md`（kernel-first 内部写入）
- `docs/superpowers/specs/2026-10-21-ontology-first-database-design.md` §3–§5
- `docs/verification/2026-11-09-ontology-persistence-chain.md`
- Slice 1b/2A/2B/2C/3A/3B/4 验证与开发记录（见 §8）

## 1 总原则

1. **单一写权威**：每类数据只有一个可独立修改的权威存储；其他存储只保存引用、回执、审计或可重建投影。
2. **跨存储无全局事务**：采用“权威侧先提交 + 稳定 `operationId` + `expectedRevision` CAS + 幂等回执 + 可核对操作标记”，不用异步同步冒充强一致。
3. **读投影不是第二权威**：`workspaceActive`、semantic catalog、宿主 `/models/active`、归档快照都是读投影；任何消费方都不能借读投影反向写权威。
4. **失败不替换上一可用版本**：内核 conflict/rejected/unknown 时，PostgreSQL 业务记录不得显示“已生效”；旧读/归档不得被当成当前模型 fallback。
5. **正式产品路径不允许 mock 回退**：没有内核 head、没有 active、没有归档快照时都显式失败。

## 2 权威矩阵

“写权威”指唯一允许产生该数据新版本/新状态的存储或服务；“读投影/副本”只可重建或只读；
“跨存储事件/outbox”是当前允许的跨库协作方式；“禁止的双写”列出本阶段明确不允许的写法。

| # | 数据类别 | 唯一写权威 | 读投影/副本 | 允许的跨存储事件/outbox | 禁止的双写 |
| --- | --- | --- | --- | --- | --- |
| 1 | 模型定义、不可变修订、草稿/发布状态 | **Neo4j 语义内核**：`OntoKernelModelRevision`，经 `saveModel`/`publishModel` 命令事务 | 内核目录 `GET /api/ontology/kernel/models`、版本读 `.../versions/:version`、semantic catalog；前端只读投影 | 内核 `operationId` 操作标记用于跨存储幂等与恢复；PG 只记录业务回执（见 #8） | PG `workspaces.snapshot` 与内核模型并列为可写模型；同一逻辑变更同时走 PG outbox 与 kernel-first |
| 2 | 当前 active 指针（按 `modelId`） | **Neo4j** `OntoKernelActiveModel`，只由 `publishModel` / `activateModel` 移动 | 目录 `active` / `activeInModel`；平台当前模型 `workspaceActive`（`modelId === config.workspaceId`） | 发布/激活命令回执；无 outbox | 在 PG 建第二份“当前模型”并独立修改；把 `workspaceActive` 当写字段 |
| 3 | 内部 `auto-*` 草稿（识别采纳、数据登记） | **Neo4j**：`InternalModelWriter.saveInternalDraft` → 内核 `saveModel` | 内核目录/head；`registrationContext` 返回唯一 `auto-*` draft 或 active published | 内核 operation marker；PG 只写 immutable receipt / task 推进（#8） | 写 PG `workspaces.snapshot`、`model_sync_intents`；自动 publish；同一 `operationId` 换新 key |
| 4 | 统一对象身份、平台原生对象与关系 | **Neo4j** 对象/关系修订（`putObject`/`putRelation`，引用已发布模型与对象类型） | 语义对象/关系/路径读；数据中心对象目录 | 对象/关系命令回执；来源引用（#5/#6） | 外部源属性被平台物化值覆盖；同一强一致对象按字段拆到两个写库 |
| 5 | 外部业务事实、原始解析行、接口快照、数据集与运行证据 | **数据中心事实层**：PostgreSQL 原始行/快照/运行记录 + 对象存储大对象；外部 ERP/CRM 等仍由源系统权威 | 数据中心页面、对象物化、血缘/质量/运行证据；内核只存稳定身份、来源引用与必要物化 | 数据集/运行/血缘事件 outbox（数据域自有）；对象身份引用内核 | 把原始事实写进内核图当第二账本；用内核图覆盖源系统权威值 |
| 6 | 文件、图片、附件原件 | **私有对象存储**；PG 只存元数据、sha256、大小、来源与权限引用 | 归档只记录对象引用，不复制字节；数据中心文件元数据 | 文件登记/解析事件；`recognition_attachments` 仅保留引用 | 把大对象字节塞进图或模型；在归档中复制原件字节 |
| 7 | 识别任务、候选、审核决策 | **PostgreSQL 识别域**：`recognition_tasks`、候选/数据行/数据集、附件元数据 | 识别面板、数据中心待处理；模型影响只经 #3 写入 | 识别任务工作流与候选决策记录；采纳命令（内核） | 候选直接改内核模型；任务状态与模型已提交混为一谈 |
| 8 | 识别采纳回执、数据登记回执 | **PostgreSQL 业务回执**（`recognition_adoptions`、任务内登记回执），仅在内核 `committed` 后写 | 任务/接收面板读回执；运维按 `operationId` 对账内核 | 内核 operation marker ↔ PG receipt 对账；PG applied 失败保持 pending/unknown | 在 PG 存模型内容作为第二权威；内核已提交但 PG 未 applied 时显示“已生效” |
| 9 | 应用流程、表单、业务任务 | **应用中心 PostgreSQL** | 应用工作台；本体只被引用，不被应用修改 | 应用任务/流程事件；本体定义引用 | 应用拥有/改写共享本体定义；应用直接写数据存储 |
| 10 | 身份、会话、授权策略、凭据、公共参数 | **共享配置 PostgreSQL** | 后端 `evaluateAccess`/`platformAuthorizer` 读决策；内核只接收授权检查结果 | 授权修订号；会话/审计记录 | 把凭据复制进图/向量；前端隐藏代替后端授权 |
| 11 | AI 模型/方法、数字员工、知识库组织 | **AI 中心 PostgreSQL** | AI 工作台、宿主 AI 代理；知识来源连接归数据中心 | 评测/运行记录；知识接入事件由数据中心发起 | AI 中心直接写业务事实或本体模型；把知识接入来源权威搬到 AI 中心 |
| 12 | 向量、全文、相似度、派生图、查询加速 | **可重建派生索引**（非权威） | 检索/语义查询；派生投影 | 以模型版本/输入版本/规则为重建依据 | 把派生索引当唯一事实；手工修改派生结果并反写权威 |
| 13 | 旧 PG 模型快照、草稿历史、`model_sync_intents` | **历史归档/legacy 通道**；只读或冻结，不再是当前模型权威 | `GET /api/ontology/archive/model`（只读冻结快照）、`GET /drafts`（只读列表） | legacy `writeModel` → `model_sync_intents` → `flushModelSync`（仅 legacy 通道） | 归档读作为当前模型 fallback；新内部变更继续写快照/outbox；删除历史数据未获发布窗口 |

### 2.1 关键判定

- **模型内容不在 PostgreSQL 作为第二权威存在。** `workspaces.snapshot` 是旧建模/归档快照；默认 `legacyModeling.mode='retired'` 下普通
  `GET /api/ontology/model` 返回 `410 LEGACY_MODEL_READ_RETIRED`，归档页只读 `GET /api/ontology/archive/model`。
- **事实与身份分离。** 外部属性权威仍在源系统；内核保存统一身份、平台确认关系、来源绑定与必要物化值。
- **回执不是模型内容。** PG 回执只保存 `operationId / modelId / version / revision / digest / kernel receipt` 与失败原因，模型内容以内核修订为准。

## 3 写入通道矩阵

| 通道 | 入口/触发 | 第一写入 | PostgreSQL 角色 | 默认状态 | 启用/回滚 | 证据 |
| --- | --- | --- | --- | --- | --- | --- |
| 用户建模命令 | 内核命令 `saveModel` / `publishModel` / `activateModel`；宿主 `ontology-kernel-api` 白名单路由 | Neo4j 事务：校验 + CAS + 修订 + operation marker | 无模型内容写入 | 始终可用（需 `model:write` / `model:publish` 授权） | 无 flag；回滚用内核 `activateModel` 指回旧版本 | `backend/src/ontology-kernel/service.ts`、`backend/tests/ontology-kernel-service.test.ts` |
| kernel-first 识别采纳 | 识别采纳命令，经 `KernelFirstRecognitionAdoption` | 内核 `saveInternalDraft` → `saveModel` 写 `auto-kf-*` draft | 只写 immutable adoption receipt 与 task 推进 | **legacy**（服务端 env 缺省） | `METAONTOOS_RECOGNITION_ADOPTION_CHANNEL=kernel-first`；移除/设为 `legacy` 回滚 | Slice 2B/2C/3A；`backend/tests/recognition-kernel-first-adoption*.test.ts` |
| kernel-first 数据登记 | 数据登记命令，经 `KernelFirstParsedFileRegistration` | 内核 `saveInternalDraft` → `saveModel` 写 `auto-reg-*` draft | 只写登记回执与 task revision | **legacy**（服务端 env 缺省） | `METAONTOOS_DATA_REGISTRATION_CHANNEL=kernel-first`；移除/设为 `legacy` 回滚；kernel-first 缺内核配置启动失败 | Slice 3B；`backend/tests/data-registration-kernel-first*.test.ts` |
| legacy 内部通道 | `OntologyRepository.writeModel` + `model_sync_intents` + `flushModelSync` | PG `workspaces.snapshot` + intent，再异步镜像内核 draft | 同时保存模型快照与 outbox | legacy 通道的当前行为 | 新内部变更迁移到 kernel-first 后只作归档/兼容；不得在同一变更上双写 | `backend/src/ontology/repository.ts`、Slice 2/4 记录 |
| 归档读 | `GET /api/ontology/archive/model` | **无写入**；只读 PG 冻结快照 | 只读 `workspaces.snapshot` | 始终只读 | 无 flag；无快照返回 `404 ARCHIVE_SNAPSHOT_UNAVAILABLE` | Slice 4；`backend/tests/api.test.ts`、`integrations/dsh-workbench/test/ontology-api-host.test.mjs` |

通道选择只能由服务端环境决定；浏览器请求、命令 payload、工作台页面都不能选择通道。

## 4 `active`、`workspaceActive` 与两套 revision

### 4.1 目录字段

| 字段 | 含义 | 是否可写 |
| --- | --- | --- |
| `active` | 该 `(modelId, version, revision, digest)` 正是内核按 `modelId` 维护的 active 指针所指的已发布修订；保留原义 | 否，读投影 |
| `activeInModel` | 与 `active` 相同事实的显式名称；两者必须相等 | 否，读投影 |
| `workspaceActive` | `activeInModel === true` 且 `modelId === config.workspaceId`；平台当前模型 | 否，由后端按私有 `workspaceId` 计算 |

不变量：

- `workspaceActive === true` ⇒ `active === true` ⇒ `status === 'published'`。
- 单个目录页 / semantic catalog 最多一个 `workspaceActive === true`。
- 其他 `modelId` 的 active 条目仍然可见，但永远不是 `workspaceActive`；目录顺序不能用于选择当前模型。
- 声明了 `workspaceActive` 字段但全部为 `false` 时，消费方必须显示“尚无已发布生效模型”，不得回退到其他 active。
- 目录分页时 marker 可能不在当前页；消费方不得因为当前页没有就改选其他 active。宿主适配器已有有界分页（≤10 页 × 50）。

### 4.2 两套计数器

| 计数器 | 存储 | 用途 | 典型值（本地实测） |
| --- | --- | --- | --- |
| PostgreSQL `workspaces.revision` | PG 工作区快照/业务元数据 | legacy 登记 CAS、旧建模快照、`registrationContext.revision`（兼容别名）/`workspaceRevision` | 22 |
| 内核模型 revision | Neo4j `(modelId, version)` 维度修订号 | kernel-first 的 `expectedRevision`、head 的 `modelRevision`、目录/版本读 | 23 |

`registrationContext` 同时返回：

- `workspaceRevision`（以及兼容别名 `revision`）：PostgreSQL 工作区计数；
- `modelRevision` / `modelVersion` / `modelDigest`：内核 head 的修订、版本与摘要；
- `source: 'internal-draft' | 'active-published'`：head 来源。

前端按通道比较正确的计数器：kernel-first 使用 `modelRevision` + `modelDigest`；legacy 使用
`workspaceRevision`（旧输入仍可只传 `modelRevision`）。不得把 PG revision 当内核模型 revision，
也不得把“版本 22 / 修订 23”显示成两份数据。证据：`backend/tests/registration-context.test.ts`（真库 4/4）、
`frontend/packages/workbench/tests/registration-context.test.mjs`、`data-registration.test.mjs`。

## 5 归档只读边界

- `GET /api/ontology/archive/model` 只读 PostgreSQL `workspaces.snapshot`：不经过内核投影/head、不 bootstrap、不写表；快照的 `revision` 是冻结修订，不是实时 PG revision。
- 无快照或形状无效 → `404 ARCHIVE_SNAPSHOT_UNAVAILABLE`，不伪造空归档。
- 归档页保留原 legacy 数据完整授权检查（记录范围/隐藏字段/legacy data mask），不扩大可见性。
- 普通 `GET /api/ontology/model` 在 `retired`/`readonly`（默认）返回 `410 LEGACY_MODEL_READ_RETIRED`；仅显式 `writable` 回滚模式可读。
- 宿主 `ontology-api-host` 只代理 `/archive/model` 与只读 `/drafts`、登记上下文、对象/度量查询、识别任务；旧 `/model`、`/import`、`/model/publish`、`/modeling/(command|check)`、草稿写路由在宿主层 404 且不触达后端。
- 后端旧写控制器与表未删除；真正删除需要单独发布窗口批准。归档快照与内核 active 的 digest 对账属于离线证据（`archive:ontology:verify`），不在正常会话隐式触发。

## 6 启用顺序与回滚边界

### 6.1 启用顺序（生产，尚未执行）

1. **只读契约先发布**：后端目录/catalog 加性字段 + 工作台同批升级（旧前端严格字段校验不兼容新字段）。此步无数据库迁移。
2. **对账**：确认 `model_sync_intents(status <> 'applied')` 无未处理积压；内核目录无多个 `auto-*` draft；active head 与 `registrationContext`/页面一致。
3. **单工作区启用 kernel-first**：先识别采纳或数据登记之一，设置对应服务端 env 为 `kernel-first`，重启服务加载配置；观察 receipt、conflict、unknown 与任务推进。
4. **扩大范围**：稳定后再启用第二条通道；两条通道可以按工作区/部署分别启用，但**同一逻辑变更只能走一条**。
5. **旧写路由删除**：只有在发布窗口批准、宿主/脚本/消费方确认清零后，才删除控制器旧写路由与 legacy 写通道；不把 410 当成已删除。

### 6.2 回滚边界

- 关闭/移除 `METAONTOOS_RECOGNITION_ADOPTION_CHANNEL` 或 `METAONTOOS_DATA_REGISTRATION_CHANNEL`（或设为 `legacy`）即回到旧通道，无需数据迁移。
- 已写入的 `auto-*` draft、内核 operation marker、PG receipt **不删除、不发布**；未发布 draft 不影响 active/`workspaceActive`。
- advisory lock 是会话级协调状态，进程退出自动释放；回滚不需要清理。
- 回滚前先对账 `pending/unknown`：内核已 committed 的用同一 `operationId` 补记 applied；未 committed 的保留可重试状态；`RECONCILIATION_REQUIRED` 必须人工核对目录，不得盲目重放。
- 回滚读契约时后端与工作台需同批回退（旧前端不兼容新字段）；归档端点与只读边界可保留。
- **不得**通过删除数据卷、清空内核 namespace、重置角色密码来“回滚”。

## 7 可执行不变量与测试映射

| 不变量 | 测试 |
| --- | --- |
| 目录/catalog：`active === activeInModel`；`workspaceActive ⇒ activeInModel ⇒ active`；workspaceActive 条目必须 published；单页/单目录最多一个；其他 modelId active 不是 workspaceActive；draft 不是 workspaceActive；分页跨页唯一 | `backend/tests/ontology-authority-invariants.test.ts` |
| 目录 `active` 仍按 modelId 原义；工作区模型即使排在后面也能被显式标记 | `backend/tests/ontology-kernel-model-workspace.test.ts`、`backend/tests/ontology-kernel-platform-service.test.ts` |
| 宿主 `/models/active` 与前端首屏、semantic catalog 在误导顺序下选择同一 workspaceActive 修订；声明但全 false 时三处一致失败；旧目录保留回退 | `frontend/packages/workbench/tests/workspace-model-selection-consistency.test.mjs` |
| 宿主目录/active 适配器的字段校验、分页、404/502、无猜测 | `integrations/dsh-workbench/test/semantic-api-host.test.mjs` |
| catalog marker 的宿主校验（boolean、`activeInModel === active`、最多一个 true） | `integrations/dsh-workbench/test/semantic-api-host.test.mjs` |
| 登记上下文区分 `workspaceRevision` 与内核 `modelRevision/modelDigest`；读上下文不写库/图 | `backend/tests/registration-context.test.ts`（真实一次性库 + 隔离 Neo4j） |
| 归档只读冻结快照、普通 `/model` 410、旧写路由宿主 404 且不触达后端 | `backend/tests/api.test.ts`、`integrations/dsh-workbench/test/ontology-api-host.test.mjs` |
| kernel-first 采纳/登记不写 PG snapshot/`model_sync_intents`、不 publish、不二次写内核；隔离真库 E2E | `backend/tests/recognition-kernel-first-adoption-channel.test.ts`、`backend/tests/data-registration-kernel-first-channel.test.ts`、对应 fake 单测 |

## 8 已知边界与未验证项（截至 2026-11-10）

1. **生产未启用**：默认仍是 legacy 通道；本分支未合并 `main`、未部署生产。启用是独立发布决定。
2. **双通道混跑未验证**：同一工作区不同时启用两条内部通道；但 legacy `flushModelSync`、用户 `saveModel`、kernel-first 采纳/登记之间的竞争仍由内核 CAS/head 复核暴露，advisory lock 只覆盖 kernel-first 写入者。
3. **浏览器端到端未走查**：宿主 + 固定实例的完整浏览器验收未在本切片执行；组件/HTTP 契约测试通过不等于浏览器验收。
4. **宿主全量套件可能超时**：本切片只记录 focused 宿主测试结果；全量套件不在验收证据内。
5. **旧写路由未删除**：控制器与数据仍在，需发布窗口批准；当前只收紧宿主白名单与默认 410。
6. **归档与内核 active 的对账是离线证据**：`archive:ontology:verify` 可重复运行，但正常会话不隐式核对；归档快照可能滞后于内核 active，这是设计而非当前模型 fallback。
7. **PG revision 与内核 revision 仍会同时展示**：界面必须标注“版本/修订”含义；两套计数器不合并、不互相替代。

## 9 变更影响

- 新增本矩阵与 Slice 5 不变量测试，不改变存储、迁移、路由或生产开关。
- 后续若发现第二个写权威，先出 ADR/计划，不在文档切片直接改存储。
