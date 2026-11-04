# 2026-10-27《HuntianOS 功能闭环缺口清单》复核（2026-11-04）

**被复核文档：** `C:\Users\houuu\Documents\xwechat_files\Bert001_c94a\msg\file\2026-10\HuntianOS 功能闭环缺口清单(1).docx`（@piterchen，2026-10-27，23 个问题 / 5 个 P0，状态列全部“待处理”）。
**复核基线：** 走查时生产 `b8458d44`（2026-10-27 11:25）→ 当前 `main` `85cebccf`、生产 `6bf19bbe`；之间 130 个提交（不含合并口径差异）。
**复核方式：** 只读核查（代码、契约、测试、git 历史、文档）+ 只运行纯单元测试/内存内 handler probe；未改代码、未写库、未重启实例、未连接生产私有配置。
**证据文件：** 本文件 + [数据中心 4 条](2026-11-04-gap-review-data.md) + [AI/前端/权限 11 条](2026-11-04-gap-review-ai-frontend.md)。8 条（P0 与本体/应用）由 Lead 直接核查，其余 15 条由两名只读核查员完成并经 Lead 抽查关键证据。

**修复交付（2026-11-04，均已合并 main）：**

| 批次 | 条目 | PR / 合并 |
| --- | --- | --- |
| 快速修复 | 14 AI runs 代理、10 对象查询失败原因、floating-input CI 去抖 | #14 `73ce743d` |
| 解析 | 17 Excel 日期序列号 | #15 `30eef4ae` |
| 建模/应用 UI | 16 内核建模属性、18 应用中心显示 | #16 `ffe5aca8` |
| 数据/应用 | 6 路径查询、12 执行策略引导、13 禁用原因 | #19 `2c9c1701` |
| 数据/宿主 | 5 绑定恢复、11 组合键身份、2 发布状态引导 | #20 `5e6857ea` |
| 本体内核 | 4 关系属性（模型/实例/映射/UI） | #21 `034e8478` |

最终统计：**已修复 12 / 部分修复 3 / 未修复 7 / 无法确认 1**；5 个 P0 中 1、4、5 已修复，2、3 部分修复。剩余条目均为产品/模型配置决策（7 审批 UI、8/9/20 Agent 数据范围与模型配置、15 SSO、19 A2A/MCP、21 轮询、22 官方插件标题）或需原场景数据复跑（3、2 的旧草稿迁移）。


## 1 结论统计

| 结论 | 数量 | 条目 |
| --- | --- | --- |
| **已修复** | 12 | 1（文件资产映射；预检已通，生产 apply 未复跑）、4（关系属性契约/存储/映射/UI，见 [修复记录](../development/2026-11-04-walkthrough-gap-4-relation-attributes.md)）、5（同账号重登恢复，见 [修复记录](../development/2026-11-04-walkthrough-gap-5-11-2.md)）、6（前台路径查询）、10、11（组合键身份，同上）、12、13（见 [修复记录](../development/2026-11-04-walkthrough-gap-6-12-13.md)）、14（快速修复）、17（Excel 日期解析）、16、18（建模 UI 与应用中心显示，见 [修复记录](../development/2026-11-04-walkthrough-gap-16-18-ui.md)） |
| **部分修复** | 3 | 2、3、22 |
| **未修复** | 7 | 7、8、9、15、19、20、21 |
| **无法确认** | 1 | 23（非本项目路由，只读无法复现） |

**5 个 P0：** 1、4、5 已修复（5 待生产账号会话复跑）、2 与 3 部分修复。
**关键判断：** 走查后的大部分提交集中在数据中心能力扩展（映射、聚合、度量、血缘、PG 连接器、数据中心 UI 重建）与 CI/宿主稳定性，**并非针对这 23 条逐项修复**；因此“已修/未修”与提交量不成正比。

## 2 总表（逐条）

| # | 模块 / 问题 | 结论 | 一句话证据 |
| --- | --- | --- | --- |
| 1 | 数据中心·对象映射：文件资产无法映射为本体实例 | **已修复**（代码/预检） | 映射来源已含文件资产（`data-mapping/service.ts:49-50`），plan 支持 `assetId/assetRevision`（`validation.ts:44-50`），冻结工作表（`snapshot.ts:25-45`），UI 可选“文件数据”（`DataMappingPanel.tsx:42`）；本机真库预检 135 行 `ready`（计划 2026-11-03 第二十四轮；未执行 apply） |
| 2 | 本体中心：两套建模体系并存且不互通 | **部分修复** | 发布桥已打通（`POST /api/ontology/model/publish` + 按钮）；本轮补齐 `GET /mirror` 状态：未同步/非 Neo4j/pending 时显示“当前修订 N 尚未发布到语义内核，数据中心/应用中心暂不可见”并把发布按钮放在提示旁，发布后刷新；宿主白名单也补上 `GET /mirror` 与 `POST /model/publish`。两套 UI/草稿仍并存，旧草稿需手动发布，无自动迁移（见 [修复记录](../development/2026-11-04-walkthrough-gap-5-11-2.md)） |
| 3 | AI·对象查询：物料、MRP 查询持续失败 | **部分修复（未复跑）** | 工具已具备完整绑定行集读取与真实对象测试（`backend/tests/object-query.test.ts:166-175`）；周边根因修复：映射类型 `7060244a`、绑定列对齐 `e16226db`、映射缺口 `cb822ee3`；工具层仍统一错误文案（条目 10），502 场景未复跑 |
| 4 | 本体建模：BOM 无法表达（关系不能带属性） | **已修复（2026-11-04，关系属性契约/存储/映射/UI）** | `RelationType` 增加可选 `properties`（与对象属性同一 `PropertyDefinition`）；关系实例 `values` 经 `validateRelation` 校验并存 `valuesJson`；映射计划可按来源列转换关系属性，缺必填/转换失败记行问题；`RelationTypeEditor` 可编辑关系属性，关系详情显示值。BOM 170 行真实映射未执行，见 [修复记录](../development/2026-11-04-walkthrough-gap-4-relation-attributes.md) |
| 5 | 工作台：登录即 BINDING_CONFLICT 409，重试无效 | **已修复（2026-11-04，同账号重登）** | `bind` 先验证新 cookie；旧绑定存活且 cookie 不同时，只有 `user.id` 与 `user.principalId` 都相同才替换（abort 旧绑定并写新 cookie），异账号仍 409；过期/无权的新 cookie 不替换旧绑定；epoch/revocation 竞态保持（`recognition-native.mjs`）。宿主级单测覆盖同账号替换、异账号冲突、过期保留与撤销竞态；客户端仍不自动重试 409，需显式重试。见 [修复记录](../development/2026-11-04-walkthrough-gap-5-11-2.md) |
| 6 | 数据中心·数据运算：不支持聚合与路径查询 | **已修复（2026-11-04，前台路径查询）** | 聚合完整（`POST /api/data/assets/:id/query` + `DataQueryPanel` + 宿主白名单）；`SemanticDataExplorer` 新增路径查询：起点/终点对象（存在性与模型版本校验）、最大深度 1–4、最多路径、空/加载/错误码/截断态，展示节点、关系类型与跳数，经宿主 `/paths` 只读转发；当前契约无关系类型/方向参数，UI 不提供无效筛选；测试见 [修复记录](../development/2026-11-04-walkthrough-gap-6-12-13.md) |
| 7 | 数据中心·数据源：HTTP 目标审批入口缺失 | **未修复** | 批准只来自部署期私有 `RuntimeConfig.dataNetwork`（`config.ts:9,19`），无审批 UI/API；原提示仍在（`DataSourceManager.tsx:67`），只读展示已批准目标 |
| 8 | AI·智能问数：5 分钟/96 万 token、退化 shell | **未修复**（项目侧未改） | 走查后工具/提示词/skill 无 diff；`metaontoos-agent.json:34` 使用发起人模型；无问数 token/步数预算；shell 默认开启（`shared/domain.ts:66`） |
| 9 | AI·智能问数：BOM 明细表断言错误、数据范围受限 | **未修复** | Agent 仍只见“绑定对象预览 + 当前会话附件”（`metaontoos-chart-host.mjs:87-127`、`object-query-host.mjs:9`），无数据中心资产目录工具（`metaontoos-agent.json:50-69`） |
| 10 | AI·工具：对象查询失败仅通用文案 | **已修复（2026-11-04）** | 工具层保留统一标题、按 `code` 追加可执行原因并暴露 `reason`（`metaontoos-object-query-host.mjs`），不再透传后端调试文本；新增 `BOUND_FIELD_MISSING`/`BOUND_SOURCE_UNAVAILABLE`/`PERSONAL_ACCOUNT_UNAUTHORIZED` 用例 |
| 11 | 数据绑定：库存对象身份全部 missing，应支持组合键 | **已修复（2026-11-04，组合键契约与 UI）** | 计划新增 `identityColumnIds`（1–8 有序）并与 `identityColumnId` 互斥；组合 key 以 `\u001f` 连接，`keyDigest`/`objectId` 稳定且不同组合不同；空值/重复/未知列/IDENTITY 规则语义与单列一致；前端有序多选、历史单列回显、运行详情显示组合列。无迁移（计划存于既有 JSON）。未在真实库存 633 行/BOM 170 行上复跑 apply，真库存取交由 CI `test:db`。见 [修复记录](../development/2026-11-04-walkthrough-gap-5-11-2.md) |
| 12 | 应用中心：执行策略缺失时暴露错误码 | **已修复（2026-11-04）** | `capabilityGuidance` 把 `APPLICATION_POLICY_UNAVAILABLE` 转为“执行策略未发布或未覆盖当前动作”，技术码降为次级信息；`CapabilityBadge` 提供“前往共享配置 · 执行策略”入口（宿主 `selectPanel` + `#shared-policies` 定位页签）；无导航回调时只显示路径说明；后端判定不变（`application/authority.ts:20-22`） |
| 13 | 应用中心：动作无法执行、按钮禁用无原因 | **已修复（2026-11-04，原因提示）** | `proposeDisabledReason` + `ActionBar` 为“仅定义/未绑定数据/未开放/读取中”提供可见原因（`role="note"`），按钮以 `aria-describedby` 关联；`executable` 时不显示原因并保持可用；禁用语义与后端判定不变（`application/provider.ts:20`）；动作本身仍需执行方注册 `execution`，未在本项目新增 |
| 14 | AI 中心：任务与测评页 `/ai-api/runs?limit=30` 400 | **已修复（2026-11-04）** | 宿主白名单新增 `GET /runs`、`GET /runs/<uuid>` 与 `limit`（1–9999 单值）校验（`ai-api-host.mjs`），宿主测试断言 200 与上游路径；前端调用不变（`RunWorkspace.tsx:13`） |
| 15 | 权限：业务用户无法进工作台；SSO 未接入 | **未修复（设计内）** | 原生工作台准入=共享配置管理员（`account-webserver.mjs:90-96`、`account-auth-host.mjs:59-67,129-130`），测试与文档固化；SSO 文档标未接入 |
| 16 | 本体建模：属性类型与字段过少 | **已修复（2026-11-04，建模 UI）** | 既有建模本已支持 6 类属性（`contracts/ontology.ts:3`）；本次把内核契约对齐后端（六类 + 可选显示名/说明/来源），`ModelDefinitionEditor` 增加属性显示名/说明、对象类型显示名/说明与日期/枚举/对象引用选项；枚举取值范围仍来自既有语义定义 |
| 17 | 数据解析：日期按 Excel 序列号存储（46037） | **已修复（2026-11-04，解析层）** | XLSX 解析读取 `xl/styles.xml`（cellXfs/numFmts）区分日期/时间格式，1900/1904 序列号转 ISO（`46037`→`2026-01-15`，`46037.5`→`2026-01-15T12:00:00`，纯时间→`HH:mm:ss`），普通数值不变；存量已导入数据需重新解析 |
| 18 | 应用中心：列头显示内部 ID、精确合计 `{}` | **已修复（2026-11-04）** | `AppPage.tsx` 列头改为业务名（内部 id 放 `title`），空聚合隐藏、非空聚合以 `id=value` 文本输出；`application-rendering.test.mjs` 覆盖 |
| 19 | AI 中心：A2A/MCP 未开放；数字员工 0 个 | **未修复（A2A/MCP）** | `AiHubPage.tsx:13,16` 仍“暂未开放”，MCP 默认关闭；数字员工生产数量需 DB，无法确认 |
| 20 | AI·智能问数：思考区英文推理 | **未修复**（项目侧未改） | 提示词本为中文；思考语言由模型/CoT 翻译插件配置决定，走查后未改 |
| 21 | 前端：auth/session 轮询过频、反复重连 | **未修复** | 每 3000ms 轮询仍在（`personal-runtime-policy.mjs:165-166`），另 60s 登录门轮询；重连文案属官方 UI |
| 22 | 前端：底部对话框遮挡建模表单；标题偶发“未命名” | **部分修复** | 遮挡已修（`147bc5c2` + 滚动容器 CSS + CI 浏览器门禁）；“未命名”属官方 dsh 插件，本项目未改 |
| 23 | 前端：`/api/experimental-inspector/bootstrap` 405 | **无法确认** | 非本项目路由；官方 inspector 插件注册该路径，仓库仅在 bundle 白名单中出现；只读无法复现 |

## 3 修复/部分修复条目明细（Lead 直接核查 + 后续修复）

### 1 文件资产无法映射为本体实例 —— 已修复（预检链路）
- **走查时：** 映射来源只有“完整 HTTP 副本”，已上传 Excel 无法物化，映射运行 0 次、发布后实例 0。
- **现在：**
  - 映射上下文返回 `sources:[...HTTP 数据集, ...assetSources(lease, config)]`，文件资产以 `kind:'asset'`、`assetId`、`assetRevision` 进入（`backend/src/data-mapping/service.ts:49-50`）。
  - 计划校验接受 `assetId/assetRevision` 且校验资产归属与快照身份（`backend/src/data-mapping/validation.ts:44-50`）；检查/物化用 `assetSnapshot` 冻结工作表（`snapshot.ts:25-45`）。
  - 前端来源下拉展示“文件数据”（`frontend/packages/workbench/src/features/data/DataMappingPanel.tsx:42`），并保留“先同步新版本再复检”的语义。
  - 走查后的专项修复：`2f177dee`（文件资产映射锁定冻结工作表）、`e16226db`（列对齐/列名归一）、`7060244a`（日期/枚举/引用映射）。
  - 实测边界：计划第二十四轮记录“本机真库文件资产预检（物料 135 行 × 14 列）HTTP 200，`ready`，`validRows 135`，`issueCount 0`”；但**只验证到预检，未执行 apply，生产未复跑**。
- **结论口径：** 已修复（代码 + 预检）；端到端 apply 与 502 生产数据未复验。

### 2 两套建模体系不互通 —— 部分修复
- 数据中心/应用中心读的是内核“已发布模型”，而既有建模把镜像存成 draft，导致外部不可见（计划 §I1/I7 已记录该缺口）。
- 走查后新增：`POST /api/ontology/model/publish`（校验修订 → 确保镜像 → `publishModelVersion`，`model:publish` 权限，幂等）与工作台按钮（`OntologyPage.tsx:135-141`；`http-ontology-service.ts:87`；提交 `56355518`）。计划记录实跑“发布 local-ontology v22 → 200，内核修订 23”。
- 2026-11-04 批次 B 增量：工作台加载模型时并行读取 `GET /api/ontology/mirror`；当 `configured && (!inSync || source!=='neo4j' || pending>0)` 时显示 `role=status`“当前修订 N 尚未发布到语义内核，数据中心/应用中心暂不可见”，把发布按钮放在提示旁；发布成功后刷新状态并提示“已发布到语义内核（修订 N）”；只读账号可见原因无按钮；`!configured` 不显示。宿主白名单补 `GET /mirror` 与 `POST /model/publish`（后者此前缺失，按钮经宿主会 404）。见 [修复记录](../development/2026-11-04-walkthrough-gap-5-11-2.md)。
- 仍是两套 UI（“本体模型”内核工作区 / “既有建模”PostgreSQL 建模），走查里的旧草稿需要**手动**发布到内核，不自动迁移；Agent 侧数据范围未变（见条目 9）。
- **结论口径：** 互通桥已打通并有实测；发布状态与引导已补齐；体系融合未完成，故仍为部分修复。

### 3 对象查询工具持续失败 —— 部分修复（原场景未复跑）
- 工具与真实对象查询链路有测试（`backend/tests/object-query.test.ts:166-175` 真实工具执行成功、403/401 拒绝；宿主测试含 64 项）。
- 周边根因类修复：日期/枚举/引用映射（`7060244a`）、绑定列对齐（`e16226db`）、语义契约与映射缺口（`cb822ee3`）、度量/血缘路由（`4b871ffa`、`c790787c`）。
- 但工具层仍返回统一文案（条目 10），且没有证据表明 502 的 MPS/MRP 绑定对象已复跑通过。
- **结论口径：** 代码路径可用性提升；原场景未复验。

### 5 登录即 BINDING_CONFLICT —— 已修复（同账号重登）
- 现状：旧绑定存活且 cookie 不同时，`bind` 无条件 409；同账号重登的新 cookie 也被视为冲突，客户端又把 409 当终态，导致“重试绑定”无法恢复。
- 现在：`bind` 先验证新 cookie（过期/无权/不可用按原 401/503 语义，不替换旧绑定）；旧绑定存活且 cookie 不同时，仅当 `user.id` 与 `user.principalId` 都相同才 `abort` 旧绑定并写入新 cookie；异账号仍 409。`epoch`/`revoke` 与 `live(agent)` 约束不变，`require` 的身份一致性校验不变。
- 测试：同账号替换、异账号冲突、过期/未知 cookie 保留旧绑定、验证期间撤销竞态；客户端仍不自动重试 409。
- **结论口径：** 同账号重登恢复已修复；跨账号安全边界保持。未在生产账号会话复跑。

### 11 库存对象组合键身份 —— 已修复（契约与 UI）
- 现状：映射只有单列 `identityColumnId`，物料+仓库+批次无法表达。
- 现在：计划支持 `identityColumnIds`（1–8，顺序即组合顺序），与 `identityColumnId` 互斥；组合 key 以 `\u001f` 连接，`keyDigest=canonicalDigest(join)`、`objectId=mappingObjectId(datasetId,typeId,join)`；空值/重复/未知列/IDENTITY 规则与单列同语义；前端有序多选并回显历史单列，运行详情显示组合列。
- 边界：无迁移；未在真实库存/BOM 数据上复跑 apply；真库存取由 CI `test:db` 覆盖。
- **结论口径：** 组合键能力已实现并有单元/前端测试；生产数据未复验。

### 4 BOM 无法表达（关系不能带属性） —— 已修复（契约/存储/映射/UI）
- 内核 `RelationType` 增加可选 `properties`（与对象属性同一 `PropertyDefinition`，支持 string/number/boolean/date/enum/reference、required、显示名/说明）。发布校验覆盖关系属性；Neo4j 模型修订以 `HAS_PROPERTY` 保存并读回。
- 关系实例 `RelationInput`/`RelationRecord` 增加 `values`；只允许声明属性、必填必须提供、kind 必须一致；Neo4j 关系修订保存 `valuesJson`，历史修订各自保留。
- 对象映射 `MappingRelationBinding.values` 可按来源列 + conversion 填充关系值；关系类型属性在 `mapping/context` 暴露，`DataMappingPanel` 渲染每个属性的来源列选择；必填缺失/转换失败记 `RELATION_REQUIRED_VALUE`/`RELATION_VALUE_INVALID`，该行不物化。
- `SemanticDataExplorer` 关系详情显示“关系属性”；无值时不显示空区块。
- 边界：真实 BOM 170 行未执行映射/物化；当前工作台无“创建关系实例”入口，本轮关系值通过映射写入；真实 Neo4j 往返用例为 opt-in。详见 [修复记录](../development/2026-11-04-walkthrough-gap-4-relation-attributes.md)。

### 12 执行策略缺失暴露错误码 —— 已修复
- 后端仍会返回 `APPLICATION_POLICY_UNAVAILABLE`（`application/authority.ts:20-22`），判定未改。
- `capabilityGuidance` 将其转成“执行策略未发布或未覆盖当前动作”，`CapabilityBadge` 以可执行说明为主文案、技术码为次级信息；策略缺失时显示“前往共享配置 · 执行策略”入口（宿主 `selectPanel` + `#shared-policies` 打开执行策略页签），无导航回调时显示路径说明。
- 组件与渲染测试见 [修复记录](../development/2026-11-04-walkthrough-gap-6-12-13.md)。

### 13 动作无法执行、按钮禁用无原因 —— 已修复
- 执行仍要求动作已注册 `execution`（`application/provider.ts:20` → `APPLICATION_DEFINITION_ONLY`），后端判定未改。
- `proposeDisabledReason`/`ActionBar` 为“仅定义、未绑定数据、未开放、读取中”提供可见原因（`role="note"`），按钮用 `aria-describedby` 关联；`executable` 时无原因且保持可用。
- 三种能力状态与原因文案均有渲染测试，见 [修复记录](../development/2026-11-04-walkthrough-gap-6-12-13.md)。

### 16 属性类型与字段过少 —— 部分修复
- 既有建模：属性编辑器支持文本/数值/布尔/日期/枚举/对象引用六类，以及属性名称、属性编码、必填、说明、示例（`contracts/ontology.ts:3`、`PropertyEditor.tsx:34-42`）；浏览器门禁有“单位/枚举/时间/指标类型专属结构化表单真实保存并 API 读回”。
- 内核模型工作区：`ModelDefinitionEditor.tsx:19` 的属性类型下拉**仍只有文本/数字/布尔**，且无 key/显示名/说明编辑（`19-21`）——这是当前主推建模路径的残留缺口。
- “设主键”在本平台是映射期身份列选择（条目 11），不是建模属性选项；对象级有统一标识（`identifier`）。

### 18 列头内部 ID、精确合计 `{}` —— 未修复
- `AppPage.tsx:82` 仍渲染 `{f.name} ({f.id})` 与 `精确合计：{JSON.stringify(result.sums)}`；未改显示口径。

## 4 建议优先处理（按性价比）

| 优先 | 条目 | 说明 |
| --- | --- | --- |
| ✅ 已完成 | 14、10、17 | 2026-11-04 快速修复（宿主 `/runs` 放行；对象查询失败原因分类；Excel 日期解析） |
| ✅ 已完成 | 5 | 同账号重登自动替换旧 cookie 绑定；异账号仍冲突；过期/无权不替换旧绑定（2026-11-04，见 [修复记录](../development/2026-11-04-walkthrough-gap-5-11-2.md)） |
| P1 | 17 ~~Excel 日期~~ | ✅ 已完成（2026-11-04，解析层；存量数据需重新解析），见 [修复记录](../development/2026-11-04-walkthrough-gap-17-excel-dates.md) |
| ✅ 已完成 | 4 | 关系属性契约/存储/映射/UI（2026-11-04，见 [修复记录](../development/2026-11-04-walkthrough-gap-4-relation-attributes.md)）；BOM 170 行真实映射未执行 |
| ✅ 已完成 | 11 | 组合键对象身份（物料+仓库+批次）：1–8 有序身份列、稳定 objectId/keyDigest、前端有序多选与回显（2026-11-04，见 [修复记录](../development/2026-11-04-walkthrough-gap-5-11-2.md)）；真实库存/BOM apply 未复验 |
| 🟡 部分完成 | 2 | 发布状态与引导、宿主发布路由已补（2026-11-04）；旧草稿自动迁移/统一 UI 与 Agent 数据范围（与 9 一起）仍未做 |
| ✅ 已完成 | 16、18 | 内核建模属性/对象元数据 UI、应用中心列头与合计显示（2026-11-04），见 [修复记录](../development/2026-11-04-walkthrough-gap-16-18-ui.md) |
| ✅ 已完成 | 6、12、13 | 路径查询 UI、执行策略引导、禁用原因（2026-11-04），见 [修复记录](../development/2026-11-04-walkthrough-gap-6-12-13.md)；动作注册仍属执行方能力，未在本项目新增 |

## 5 复核边界

1. 未连接生产运行态：生产只验证过 `release.json`/官网/登录；本报告结论为“当前 main 代码事实”，不等于“生产 UI 已如此”。
2. 未跑 Playwright 浏览器套件、未查生产数据库；条目 8/9/20 的行为归因受模型/个人配置影响，仅判断项目代码未改。
3. 走查提到的 502 数据（BOM 170 行、库存 633 行、MPS/MRP 绑定）未在生产复跑；条目 1/3/11/17 的“修复”均带此边界。
