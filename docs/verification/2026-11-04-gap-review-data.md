# 数据中心走查条目 6/7/11/17 只读核查（2026-11-04）

**任务来源：** 共享任务板 task-1（《HuntianOS 功能闭环缺口清单》2026-10-27 走查中被标为“待处理”的 23 个问题中的 4 条）。
**核查方式：** 只读。本会话未修改代码、未提交、未运行 `migrate:*` / `dev:restart` / `dev:stop`、未写数据库、未启动或停止任何服务；唯一写入是本文件。
**证据边界记号：** 【代码】读当前 main 源码/契约；【单测】本会话实际运行的纯单元测试；【生产】生产未验证。

## 0 基线与环境

| 项 | 值 |
| --- | --- |
| 仓库 / 分支 | `D:\Hermes\Workspace\10_Projects\MetaPlatform-Ontology` / `main` |
| HEAD | `85cebccf`（2026-11-04 14:43:35 +08:00，docs(ops) 生产发布记录） |
| 生产版本 | `6bf19bbe`（2026-11-04 13:59:49，PR #13 merge） |
| HEAD 与生产代码是否相同 | `git diff 6bf19bbe..HEAD --stat` 仅 3 个 `docs/` 文件（+14 行发布记录）→ **代码内容与生产版本一致** |
| 2026-10-27 以来提交数 | `git rev-list --count --since=2026-10-27 HEAD` = **130**（125 非合并 + 5 合并）。任务说明记为 136，差异属统计口径（合并提交/日期边界），不影响逐条结论 |
| 本地固定实例 | `npm run dev:status`（只读）：`platformRunning:false`、`apiRunning:false`、`runningRevision=df205d1d`（早于 HEAD），因此本会话**无法做任何运行时验证** |
| 本地私有配置 | `D:/Hermes/Runtime/MetaOntoOS/development/backend-config.json` 存在，但**没有 `dataNetwork` 键**（只读取键名，未读任何凭据值） |
| 生产运行时 | 未验证。发布记录只核对 `/_metaontoos/release.json`、官网 `/` 与 `/login` 200、`verify-public`，不含数据中心功能核验（`docs/operations/2026-11-02-delivery-status.md` D 节） |

## 1 结论总表

| # | 条目 | 结论 | 最可靠证据（详见第 2 节） | 验证边界 |
| --- | --- | --- | --- | --- |
| 6 | 数据运算：不支持聚合与路径查询（页面注明“聚合与路径查询将在后续扩展”） | **部分修复** | 聚合已有后端 + 前端面板（`DataQueryPanel`）并有纯单测；度量查询后端已实现；路径查询后端/契约/宿主已实现并实测过 API，但**没有前端视图**；旧提示语已从页面删除 | 代码 + 纯单测（本会话 117 项通过）；路径查询无 UI、无生产验证 |
| 7 | 数据源：HTTP 目标审批入口缺失（提示“当前数据网络尚未批准任何 HTTP 目标”，界面找不到批准位置） | **未修复**（机制仍为部署期私有配置，产品内无审批 UI/API） | 同一条提示 `DataSourceManager.tsx:67` 仍在；批准只写入 `RuntimeConfig.dataNetwork`（`config.ts:9,19`），界面只能只读展示已批准目标；前端/后端均无批准写入口 | 代码 + 单测；生产 `dataNetwork` 实际内容无法确认，本地 dev 配置无该键 |
| 11 | 数据绑定：库存对象身份全部 missing（633 行；主键选了源表为空的“库存记录标识”列，应支持组合键 物料+仓库+批次） | **未修复**（组合键对象身份仍未实现；仅新增了“多键识别规则”的校验，不动对象身份） | `MappingPlan.identityColumnId` 仍是单个字符串（`contracts/data-mapping.ts:3`）；扫描/物化按单列取 key（`data-mapping/validation.ts:61,69-73`）；前端仍是单列 select（`DataMappingPanel.tsx:44`） | 代码 + 纯单测；633 行生产数据无法验证（需生产/真库数据） |
| 17 | 数据解析：日期按 Excel 序列号存储（MPS 交付日期显示 46037） | **未修复** | XLSX 解析器原样读取数值单元格 `cell.v`（`recognition/parser-worker.mjs:94-95`），不读 `xl/styles.xml`/`numFmt`，无 1900 日期系统换算；`date` 映射只做 `Date.parse` 校验，实测 `convertMappingValue('46037','date')` 返回 `"46037"` | 代码 + 离线运行探针；无 MPS 样本，生产未验证 |

## 2 逐条证据

### 条目 6 · 数据运算：聚合与路径查询

**结论：部分修复。** 资产按需查询的聚合已完整落地（后端 + 前端 + 宿主代理 + 测试）；对象度量与图路径查询已有服务端能力，但工作台没有路径查询视图；原页面提示语已随 2026-10-29 数据中心五工作区重建被删除。

| # | 证据 | 位置 / 提交 | 说明 |
| --- | --- | --- | --- |
| 1 | 路由 `POST /api/data/assets/:id/query` | `backend/src/data/controller.ts:36-39` | 查询请求体严格校验、拒绝附加查询参数 |
| 2 | 聚合类型 `count/sum/avg/min/max` 与校验 | `backend/src/data/domain.ts:56,80-87` | 白名单闭集；聚合列必填规则 |
| 3 | 聚合在过滤集合上的执行 | `backend/src/data/repository.ts:186,230-241` | 总数/聚合按过滤集合计算；非数值行单独报 `invalidRows`；>10 万行拒绝 |
| 4 | 前端聚合面板 | `frontend/packages/workbench/src/features/data/DataQueryPanel.tsx:7-8,23,47-49,54` | 过滤/排序/聚合 UI，结果行展示聚合值与无效行数 |
| 5 | 面板挂载位置 | `frontend/packages/workbench/src/features/data/DataPage.tsx:223` | 资产详情“数据”页签内 |
| 6 | 宿主代理放行 | `integrations/dsh-workbench/src/data-api-host.mjs:52,55` | `/assets/:id/query` → `kind:'query'` |
| 7 | 列式快照也支持聚合 | `backend/src/data/columnar.ts:77,96-131`；`frontend/.../DataColumnarPanel.tsx:12,40-43` | Parquet 快照查询的 count/sum/avg/min/max |
| 8 | 度量（measure）定义分区 | `backend/src/ontology-kernel/contracts.ts:23`；`backend/src/ontology/domain.ts:13`；`backend/src/ontology-kernel/validation.ts:183` | sum/avg/count/min/max 定义进入本体模型与发布校验 |
| 9 | 度量查询实现 | `backend/src/app.ts:185-191`（`POST /api/ontology/measures/query`）；`backend/src/ontology/repository.ts:262-283` | 对绑定来源对象执行度量；宿主白名单 `integrations/dsh-workbench/src/ontology-api-host.mjs:10` |
| 10 | 图路径查询 | `backend/src/ontology-kernel/controller.ts:57`（`GET /api/data/semantic/paths`）；`backend/src/ontology-kernel/path-query.ts:4,16-58`；`backend/src/ontology-kernel/platform-service.ts:106-133` | 深度 ≤4 / 返回 ≤20 / 展开 ≤2000；每个中间对象与关系逐点授权，任一不可读整条丢弃；修订漂移返回冲突 |
| 11 | 路径查询契约与前端客户端 | `frontend/packages/workbench/src/contracts/semantic-data.ts:11-22`；`frontend/packages/workbench/src/services/http-semantic-data-service.ts:40,77` | 客户端方法 `paths()` 已存在并逐字段校验 |
| 12 | 路径查询宿主代理 | `integrations/dsh-workbench/src/semantic-api-host.mjs:23,45,112` | `/paths` 固定白名单与参数前置校验 |
| 13 | **路径查询无前端视图** | `git grep "paths(" frontend/packages/workbench/src` 只命中 service 自身；`SemanticDataExplorer.tsx`（111 行，逐行核对）只有对象/关系分页、详情、血缘，无路径入口 | 与实测提交 074db4d0（2026-11-02）一致：只做服务端与契约 |
| 14 | 文档自认“没有前台路径视图” | `docs/superpowers/plans/2026-10-30-data-layer-target-iterations.md:950`（另见 934-944 的 API/真实 Neo4j/宿主实测记录、1209/1212 运行实例证据） | 路径查询只在 API/测试层验证；运行实例上因已发布模型无关系返回空列表；未在生产数据上验证 |
| 15 | 路径单测（本会话运行） | `backend/tests/ontology-kernel-paths.test.ts` 9 项；包含双向、环路、三元关系、预算截断、中间节点不可读整条丢弃、修订漂移 | 9/9 通过（见第 3 节） |
| 16 | 旧“聚合与路径查询将在后续扩展”提示语 | `git log -S"聚合与路径查询将在后续扩展" --oneline` → `eea22740`（2026-10-29 五工作区重建）、`af795612`；当前源码中不再出现，仅历史文档 `docs/verification/2026-10-25-neo4j-platform-entry/implementation-frontend.md:7` 保留原文 | 提示语删除 ≠ 路径查询有 UI |
| 17 | 相关提交 | `966dba1d`（2026-11-02 聚合）、`074db4d0`（2026-11-02 路径）、`b21903a8`（2026-11-02 宿主转发路径）、`cc696693`/`b58da1e0`/`4b871ffa`（2026-11-03 度量定义与查询路由）、`eea22740`（提示语移除） | 均由 `git log --grep` / `-S` 检索并逐提交核对 |

**验证边界：** 【代码】完整；【单测】聚合校验、路径搜索、对象查询聚合本会话通过；`data-repository.test.ts` 中的聚合用例属真库用例（`npm run test:db`），**未运行**（会写库）；`ontology-kernel-paths-neo4j.test.ts` 需真实 Neo4j，**未运行**；前端聚合面板没有组件级测试（测试目录未挂载 `DataQueryPanel`）。【生产】未验证。**结论不等于“页面已可做路径查询”**——路径查询目前只有 API/契约/宿主，没有工作台入口。

### 条目 7 · 数据源：HTTP 目标审批入口

**结论：未修复。** 审批机制存在，但按设计是**部署期私有配置**（`RuntimeConfig.dataNetwork`），由运行环境管理员在仓库外的私有配置文件中声明；产品界面/API 没有批准入口，与 2026-10-27 走查时一致。R2a/R2b 之后新增的 PostgreSQL 目标白名单同样只走配置。

| # | 证据 | 位置 / 提交 | 说明 |
| --- | --- | --- | --- |
| 1 | 报告引用的提示语仍在 | `frontend/packages/workbench/src/features/data/DataSourceManager.tsx:67`：“当前数据网络尚未批准任何 HTTP 目标。连接可以登记，外部检查与读取需先获准。” | 文案与走查引用一致；同页 68 行有数据库目标版本 |
| 2 | 失败提示只指向“管理员在数据网络配置中批准” | `frontend/.../features/data/DataIntegrationViews.tsx:5`；`DataSourceEditor.tsx:50`；`DataPostgresSourceEditor.tsx:71` | 没有跳转/按钮到任何批准界面 |
| 3 | 审批数据来自私有运行时配置 | `backend/src/config.ts:9`（`dataNetwork?:DataNetworkPolicy`）、`:19`（启动校验）；`backend/src/data/http-network-config.ts:7-10`（策略结构）、`:16`（字段闭集校验） | 策略只从进程启动配置读入，不经 HTTP 写入 |
| 4 | 未批准目标在发送前被拒绝 | `backend/src/data/http-network.ts:41-57`，`:45` 抛 `DATA_ORIGIN_NOT_APPROVED`；`backend/src/data/http-transport.ts:139` 只读 POST 模板指纹未批准时拒绝 | 拒绝发生在解析/发送前 |
| 5 | 界面只能只读显示已批准目标 | `backend/src/data/integration-repository.ts:27,54`（`allowedOrigins`/`allowedPostgresTargets` 只读投影） | 无创建/修改 API |
| 6 | 后端没有批准路由 | `grep -n "批准\|approve" backend/src` 只命中校验/拒绝文案与注释，无写入口（对比 `backend/src/data/http-network-config.ts:44` 注释：*Runtime administrators approve…*） | 审批是运维动作，不是业务 API |
| 7 | 文档给出的操作方式仍是改私有配置 | `docs/development/2026-10-20-data-http-integration.md:25-28`（`RuntimeConfig.dataNetwork` → `allowedOrigins`，缺省为空；工作台填写地址不会自行批准） | 该流程早于走查报告，报告后未新增界面入口 |
| 8 | R2a 新增的数据库目标白名单仍为配置 | `docs/development/2026-11-04-data-connector-r2a.md:91-96,166,176`；`backend/src/data/postgres-transport.ts:21`（`DATA_POSTGRES_TARGET_NOT_APPROVED`） | 能力扩展，不是审批入口 |
| 9 | 本机私有配置无 `dataNetwork` 键 | 见第 0 节 | 与“当前数据网络尚未批准任何目标”的界面状态一致，但这是 dev 配置，不能代表生产 |
| 10 | 单测（本会话运行） | `backend/tests/data-http-transport.test.ts`（含 `DATA_ORIGIN_NOT_APPROVED` 拒发用例，见 114/125/228 行）；`backend/tests/config.test.ts` | 33/33 通过（见第 3 节），证明“未批准必拒”在代码层成立 |

**验证边界：** 【代码】完整；【单测】通过。【生产】生产实例的 `dataNetwork` 实际批准内容无法从仓库确认（私有配置在仓库外，本会话未接触生产）；本地 dev 配置无该键。**按“产品内是否提供批准入口”验收口径 = 未修复；若按“审批是否只能由部署管理员完成”的设计口径，则属有意为之，需产品确认是否接受该设计。**

### 条目 11 · 数据绑定：库存对象身份 missing / 组合键

**结论：未修复（核心诉求“物料+仓库+批次”组合键未实现）。** 当前映射仍要求选**单个**业务主键列，对象 ID 由该单列值派生；空/重复主键会逐行报问题，但无法用多列组合构成对象身份。报告期基线（`b8458d44`）与当前 main 在这一点上相同。

| # | 证据 | 位置 / 提交 | 说明 |
| --- | --- | --- | --- |
| 1 | 映射计划契约只有一个 `identityColumnId` | `frontend/packages/workbench/src/contracts/data-mapping.ts:3` | `identityColumnId:string`，没有 `identityColumnIds`/`keyColumns` |
| 2 | 计划校验只接受单列 | `backend/src/data-mapping/validation.ts:46,53` | `shape(...)` 字段含 `identityColumnId`；`publicSemanticId(input.identityColumnId)` |
| 3 | 扫描按单列取 key | `backend/src/data-mapping/validation.ts:61`（`keyIndex=columns.findIndex(c=>c.id===plan.identityColumnId)`）、`:65-71`（空/重复校验）、`:73`（`mappingObjectId(datasetId,typeId,key)` 单值） | 一个对象 ID = 单列值；无法表达多列组合 |
| 4 | 前端仍是单列 select | `frontend/packages/workbench/src/features/data/DataMappingPanel.tsx:44`：“业务主键列”单列下拉；`:26,30` 校验与计划组装 | 没有多选/组合键 UI |
| 5 | 映射运行详情只展示单列 | `frontend/packages/workbench/src/features/data/MappingRunPanel.tsx:28`（`<dt>主键列</dt><dd>{value.plan.identityColumnId}</dd>`） | — |
| 6 | 全仓库无组合键代码 | `grep "identityColumnIds\|identityColumns\|compositeKey\|组合主键\|联合主键"` 仅命中历史计划文档 | 未实现 |
| 7 | 报告期基线同样单列 | `git show b8458d44:backend/src/data-mapping/validation.ts`（2026-10-27 前后基线）已有 `identityColumnId` 单列与 `INVALID_IDENTITY`/`DUPLICATE_IDENTITY` 逐行问题 | 走查后未改变对象身份口径，只新增了规则校验 |
| 8 | 新增“多键识别规则”校验（相邻改进，不等于组合键） | `backend/src/ontology-kernel/contracts.ts:21`（`IdentityRuleDefinition.keys?:string[]`）；`backend/src/ontology-kernel/validation.ts:169`；`backend/src/data-mapping/rules.ts:14,19,30-42`；映射可勾选规则 `DataMappingPanel.tsx:43` | 规则可声明多个关键属性，映射会校验这些属性已映射、非空、组合唯一，且所选主键列属于规则 keys；但**对象 ID 仍只取单列** |
| 9 | 提交 | `cb822ee3`（2026-11-01，`rules.ts` 与映射规则绑定）、`7060244a`（2026-11-03）、`459e0408`（2026-11-03） | 均未引入组合键身份 |
| 10 | 单测（本会话运行） | `backend/tests/data-mapping-validation.test.ts` 7 项（58-69 行为规则校验用例） | 通过；但测试本身也只用单列 `identityColumnId`（如 20、36、50、61 行） |

**验证边界：** 【代码】完整；【单测】7 项通过。【生产】走查中的 **633 行**库存对象、以及“主键列源表为空”的实际数据无法在只读代码核查中验证（需生产/真库数据；本会话按约束未连库、未写库）。**结论仅覆盖能力口径：即使重新映射，也无法选择 物料+仓库+批次 作为对象身份；只能用其中一列，其余列只能作为普通属性并由识别规则校验组合唯一性。**

### 条目 17 · 数据解析：Excel 日期序列号

**结论：未修复。** 文件导入（预览/保存/映射展示）使用的 XLSX 解析器不识别日期格式，数值单元格原样转成字符串；`date` 映射只做 `Date.parse` 校验，而 `"46037"` 恰好能被 `Date.parse` 解析为“公元 46036 年”，因此序列号会被当作合法日期值原样存入。没有 1900 日期系统（serial − 25569 / 1899-12-30 基准）换算。

| # | 证据 | 位置 / 提交 | 说明 |
| --- | --- | --- | --- |
| 1 | XLSX 单元格按原始 `cell.v` 转字符串 | `backend/src/recognition/parser-worker.mjs:94-95` | 日期单元格（数值 + 样式）与普通数字无法区分，`values[c]=String(value)` 得到 `"46037"` |
| 2 | 解析器不读样式/数字格式 | 全仓库 `grep "xl/styles\|numFmt\|cellXfs"` 无命中 | 无法判断某数值单元格是日期格式 |
| 3 | 列类型推断把序列号判为 number | `backend/src/recognition/parser-worker.mjs:57`（`/^[+-]?(?:\d+\.?\d*|\.\d+)$/→'number'`）；`date` 仅按 `YYYY-MM-DD` 文本识别 | 46037 归为 number，不会转日期 |
| 4 | 解析器自 2026-10-27 后未改动 | `git log --since=2026-10-27 -- backend/src/recognition/parser*.mjs` 为空 | 走查报告后无相关提交 |
| 5 | `date` 映射只做 `Date.parse` 校验 | `backend/src/data-mapping/validation.ts:35-43`，`:41`（`if(kind==='date'&&Number.isFinite(Date.parse(value)))return value;`） | 只判断“能否解析”，不转换 |
| 6 | **运行探针（本会话）** | `tsx -e "convertMappingValue('46037','date')"` → `"46037"`；`Date.parse('46037')` → `1390620240000000`（ISO `+046036-12-31T16:00:00.000Z`）；Excel 1900 系统下 46037 应为 **2026-01-15** | 序列号会被当作合法日期文本原样物化，显示仍是 46037 |
| 7 | `date/enum/reference` 映射提交仅放宽类型 | `7060244a`（2026-11-03，commit message 原文：*date is validated as a parseable string*） | 是“能映射 date 属性”的前置能力，不是序列号换算 |
| 8 | 相邻路径（不改变本条结论） | `engines/reverse-ontology/portable_ontology/core.py:182-218,282-283` 用 openpyxl 读取，日期单元格会 `isoformat()`；但该引擎是 AI 逆向发现路径，不是文件预览/数据映射路径 | 若未来把该引擎用于导入，可另评 |
| 9 | 复现方式 | 见第 3 节命令；`backend/tests/recognition-parser.test.ts:8` 的合成 XLSX fixture 只覆盖文本/数字，无日期序列号用例 | 现有测试不能证明已修复 |

**验证边界：** 【代码】完整；【运行探针】离线验证了映射层不换算序列号。【生产】没有 MPS 原始文件样本，无法在真实数据上复验；生产未验证。

## 3 本会话实际运行的只读验证

| 命令 | 结果 | 说明 |
| --- | --- | --- |
| `cd backend; .\node_modules\.bin\tsx.cmd --test --test-concurrency=1 tests/ontology-kernel-paths.test.ts tests/data-domain.test.ts tests/object-query-domain.test.ts tests/data-mapping-validation.test.ts` | **28/28 通过，0 失败**（约 1.4s） | 路径搜索 9 项 + 数据查询校验/授权 + 对象查询语法与五类聚合 + 映射校验 |
| `cd backend; .\node_modules\.bin\tsx.cmd --test --test-concurrency=1 tests/data-http-transport.test.ts tests/config.test.ts` | **33/33 通过，0 失败**（约 12.6s） | 含未批准 origin 拒发（`DATA_ORIGIN_NOT_APPROVED`）、地址固定、启动配置校验 |
| `cd backend; .\node_modules\.bin\tsx.cmd --test --test-concurrency=1 tests/rule-semantics.test.ts tests/ontology-kernel-sections.test.ts` | **7/7 通过，0 失败** | 含“度量必须命名真实对象与数值属性”等发布校验 |
| `cd frontend/packages/workbench; node --test tests/data-page.test.mjs tests/semantic-components.test.mjs tests/mapping-components.test.mjs` | **49/49 通过，0 失败**（约 0.3s） | 数据中心页/语义浏览/映射面板组件测试（含替换后的“实际查询入口”断言，`semantic-components.test.mjs:33-35`） |
| `cd backend; .\node_modules\.bin\tsx.cmd -e "convertMappingValue('46037','date')"` | 输出 `"46037"` | 条目 17 的运行探针（只读） |
| `npm run dev:status`（仓库根） | `platformRunning:false`、`apiRunning:false`、`runningRevision:df205d1d` | 只读状态查询；固定实例未运行 |

**未运行（边界）：** `npm run test:db --prefix backend`（真库用例，会读写数据库）——其中包含 `data-repository.test.ts` 的聚合用例与 `data-mapping-repository.test.ts`；`ontology-kernel-paths-neo4j.test.ts`（需真实 Neo4j）；`npm test --prefix backend` 全量（含环境依赖用例）；任何浏览器/生产验证。

## 4 无法确认项

1. **生产运行时表现（4 条都涉及）**：生产 `6bf19bbe` 的发布验证只覆盖发布版本号、官网首页/login 与 public verify，未做数据中心功能核验；本地固定实例当前未运行且运行版本为 `df205d1d`。因此“生产上这 4 条是否仍可复现”只能按“代码与生产版本一致”推断，**不能算已验证**。
2. **条目 11 的 633 行数据**：库存对象的实际身份值、重新映射后的 missing 数量无法确认（需要生产/真库数据；本会话按只读约束未连库）。
3. **条目 7 的生产 `dataNetwork` 内容**：生产环境批准了哪些 HTTP/PG 目标不在仓库内；本会话只确认了本地 dev 配置无 `dataNetwork` 键。
4. **条目 6 路径查询的真实非空链路**：文档记录运行实例上因已发布模型无关系返回空列表，非空链路只在真实 Neo4j 服务层测试验证过（`docs/superpowers/plans/2026-10-30-data-layer-target-iterations.md:950`）；本会话未起服务、未连 Neo4j，无法复验。
5. **条目 17 的 MPS 文件**：没有原始 XLSX 样本，无法在生产数据上复现 46037；仅通过代码与离线探针证明“序列号不会被换算”。
6. **条目 6 度量（measure）的前端入口**：后端 `POST /api/ontology/measures/query` 与宿主白名单存在，但本会话未找到任何工作台组件调用它；是否存在外部/后续消费者不在本次只读范围证据内。

## 5 只读边界与工作树说明

- 本会话只新增本文件；`git status --short` 中另有既有未跟踪文件 `backend/scripts/rehearse-g5-models.ts`（**非本任务产出**）。按 `CLAUDE.md` 多代理约定：不触碰、不回滚、在此报告。
- 未执行 `git add/commit`、未切换分支、未运行迁移/重启/服务启停命令。
- 所有结论可复核：提交用 `git log --oneline --since=2026-10-27 --grep=<关键词>` / `git log -S"<字符串>" --oneline --since=2026-10-27 -- <路径>` 检索；代码位置均为当前 HEAD `85cebccf` 的行号；测试命令见第 3 节。

## 6 关键提交索引

| 提交 | 日期 | 与本核查的关系 |
| --- | --- | --- |
| `966dba1d` | 2026-11-02 | 资产过滤/排序/聚合 + 前端查询面板 + 宿主放行（条目 6） |
| `074db4d0` | 2026-11-02 | 图路径搜索与逐点授权（条目 6） |
| `b21903a8` | 2026-11-02 | 路径查询经宿主代理转发（条目 6） |
| `cc696693` | 2026-11-03 | 度量分区与完整聚合类型（条目 6） |
| `b58da1e0` | 2026-11-03 | 命名度量对绑定来源对象的计算（条目 6） |
| `4b871ffa` | 2026-11-03 | 宿主放行 measure/lineage 路由（条目 6） |
| `eea22740` | 2026-10-29 | 数据中心五工作区重建；删除“聚合与路径查询将在后续扩展”提示（条目 6） |
| `cb822ee3` | 2026-11-01 | 语义从图提供 + 映射缺口；identity/value 规则校验（条目 11） |
| `7060244a` | 2026-11-03 | date/enum/reference 映射（日期仅校验 `Date.parse`，条目 11/17） |
| `98873eb1` / `ad296f3e` / `09585a09` | 2026-11-04 | PostgreSQL 只读连接器与工作台接入；网络目标仍走配置（条目 7） |
| `6bf19bbe` | 2026-11-04 | 生产版本（代码与 HEAD 相同） |
