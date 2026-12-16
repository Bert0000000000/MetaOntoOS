# 语义服务契约（对外）

日期：2026-10-30（2026-11-02 对齐限额、版本与限流）。状态：**契约已定稿；外部演练已在本地实例完成。**

面向外部系统（ERP、数据平台、Agent 宿主）调用平台语义能力的稳定接口。字段与错误码取自
`backend/src/ontology-kernel/controller.ts` 与 `backend/src/ontology-kernel/platform-service.ts` 的实际实现，
不是设计稿。

## 鉴权

> **勘误（2026-10-30，实测后更正）：** 本节初稿称外部系统"以自己的服务账号登录、拿平台会话后调用"。**实测不成立。**
>
> `backend/src/app.ts:209` 的全局守卫对**除 `GET /health` 以外的每个请求**要求：
>
> ```
> Authorization: Bearer <config.apiToken>
> ```
>
> 这是桌面宿主壳持有的令牌，不是服务账号凭证，也不是平台会话。缺它直接 `401 UNAUTHORIZED`（"请通过已授权宿主访问本地工作区"）。语义与本体内核控制器另外还要求同源 `Origin`。
>
> **决定（2026-10-30）：外部系统一律经宿主转发。** 不另开外部凭证通道。

### 因此，调用方只有一类

语义接口**不对外直接暴露**。外部系统要使用平台语义能力，走法是：

1. 外部系统把请求发给**宿主壳**（持有 `apiToken` 的那一方）；
2. 宿主壳以自己的令牌代发，语义接口据此识别来源是可信号主；
3. 若该请求需要某个具体人员的权限，宿主以该人员的**服务账号会话**（本文件下半部分的登录方式）发起。

这条设计把"谁能调用"收敛到一个可审计的边界——宿主。代价是外部系统不能自主直连，必须经由宿主；收益是不存在第二套外部凭证需要轮换、限流和审计。

外部系统**仍然不能**在请求里声明身份（`x-metaontoos-account` 等会被 `422 CALLER_IDENTITY_FORBIDDEN` 拒绝），身份只能来自服务账号会话。

```
POST /auth/v1/token?grant_type=password
{ "email": "<服务账号邮箱>", "password": "<密码>" }
```

拿到的会话按浏览器登录同样的方式携带（Cookie）。语义接口对身份头是**显式拒绝**的：

```
x-metaontoos-account / x-identity / x-workspace / … → 422 CALLER_IDENTITY_FORBIDDEN
```

这不是限制，是设计：身份只能来自平台会话，否则任何持有密钥的调用方都能冒充任意身份。
外部系统要区分业务来源，应在**服务账号**这一层区分，而不是在每个请求头里声明。

## 读接口

> 术语：`modelId` / `ModelRecord` 是内核兼容实现名。产品语义以 [ADR 0020](../adr/0020-ontology-version-terminology.md) 为准：版本属于**本体版本**，`revision` 是内核**本体修订**；模型只是某个本体版本中的结构内容，本身没有版本。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/data/semantic/status` | 引擎状态：`{engine:'neo4j', state:'ready'\|'unavailable'\|'unconfigured'}` |
| GET | `/api/data/semantic/catalog` | 已发布本体版本与类型目录，字段级权限已投影 |
| GET | `/api/data/semantic/objects` | 对象分页；`modelId`(必填)、`version`(必填)、`page`、`pageSize`(≤50)、`typeId`、`search`、`dataRevision` |
| GET | `/api/data/semantic/relations` | 关系分页，参数同上 |
| GET | `/api/data/semantic/objects/:id` | 单个对象；可选 `revision`、`typeId`（按对象类型消除同名歧义） |
| GET | `/api/data/semantic/relations/:id` | 单个关系；可选 `revision`、`ownerTypeId`（按归属类型消除同名歧义） |
| GET | `/api/data/semantic/paths` | 两个对象之间的多跳路径；`modelId`、`version`、`from`、`to` 必填，`maxDepth`(≤4，默认 3)、`limit`(≤20，默认 10)、`dataRevision` |
| GET | `/api/ontology/kernel/models` | 本体版本目录；`page`、`pageSize`(≤50)、`dataRevision` |
| GET | `/api/ontology/kernel/models/active` | 工作区当前 active 本体版本；与目录中的 `workspaceActive` 同源 |
| GET | `/api/ontology/kernel/models/:modelId/versions/:version` | 单个本体版本；可选 `revision` |
| POST | `/api/ontology/kernel/models/:modelId/versions/:version/check` | 只读校验；body `{expectedRevision}` |
| GET | `/api/ontology/kernel/operations/:id` | 读取幂等操作标记，`unknown` 后用它核对 |

读接口只暴露**已发布**的本体版本；已发布但未被工作区 active 指针选中的历史版本仍可被显式 `version` 读取，草稿、未发布版本不在对外范围内。

对象实例以 `(workspace, typeId, objectId)` 为身份，关系实例以 `(workspace, ownerTypeId, relationId)` 为身份，修订再追加 `revision`。只提供 `:id` 且同一可见范围内存在多个类型命中时，详情接口返回 HTTP 409（`code` 分别为 `OBJECT_ID_AMBIGUOUS`、`RELATION_ID_AMBIGUOUS`），不挑选其中任意一行；同时提供 `typeId` / `ownerTypeId` 时只在该类型内查找，类型不匹配返回 404。分页、详情和内核写命令均适用这一身份规则；历史单键数据通过内核迁移工具一次性迁移。

`GET /api/ontology/kernel/models` 的条目包含 `active`（该 `modelId` 的 active 指针是否指向此已发布修订）、`activeInModel`（同义显式字段）与 `workspaceActive`（`activeInModel` 且 `modelId` 等于绑定工作区）。`workspaceActive` 是加性字段；旧后端可省略，消费方此时回退原有 `active` 选择。单个目录最多一个 `workspaceActive === true`，且它必然同时 `active === true`。

`GET /api/data/semantic/catalog` 的 `models[]` 使用同一组事实：

| 字段 | 含义 |
| --- | --- |
| `active` | 该 `model` 的 active 指针是否指向这个已发布版本。仍是**按 `modelId`** 的事实，不是工作区当前模型。 |
| `activeInModel?` | `active` 的同义显式字段；出现时必须是严格 boolean 且与 `active` 相等。 |
| `workspaceActive?` | 平台当前模型：`activeInModel` 且 `model.modelId` 等于宿主私有绑定的工作区。单个目录最多一个 `true`。 |

两个显式字段都是**加性可选字段**：旧后端可省略，前端/宿主此时回退旧 `active` 选择；一旦后端声明了 `workspaceActive`（即使全部为 `false`），消费方只认 `workspaceActive === true`，不得用其他 `modelId` 的 `active` 顶替。`workspaceActive === true` 必然同时 `active === true`。数据中心的业务对象、平台记录与数据服务页面按此规则选择默认模型；目录顺序不参与选择。

> 2026-12-10 起（ADR 0024）：新后端目录**不再发出** `workspaceActive`，工作区默认版本随之退役。类型身份与读取规则见本文末「对象类型身份（ADR 0024）」；上两段保留为过渡期兼容说明。

### 版本选择、激活与两个数据面（2026-11-30）

- **默认读取哪个版本**：目录中 `workspaceActive === true` 的唯一条目就是工作区默认本体版本；没有该标记时不存在默认工作区版本，消费方不得按目录顺序、其他 `modelId` 的 `active` 或“最新发布”自行推断。`GET /api/ontology/kernel/models/active` 返回同一事实。分页接口 `objects`/`relations`/`paths` 始终要求显式 `modelId` + `version`，服务端不会替调用方改选默认版本。
- **发布后如何激活**：`publishModel` 发布并激活该整模型版本；`publishObjectRelease` 在生成新的整模型派生快照后同样把 active 指针移到新快照。`activateModel` 是唯一的显式切换/回退动作，可把 active 指针切到任意已发布版本。发布幂等、回退可审计；两者都只移动指针，不改写历史版本内容。一个版本可以“已发布但未生效”（例如回退后），此时它仍可被显式 `version` 读取。
- **默认语义面与对象发布读取面不是同一数据面**：`/api/data/semantic/objects` 读取内核对象实例，实例按 `(modelId, version)` 存储；激活新快照不会复制旧快照的实例。新快照下某类型 `total=0` 只表示该版本没有内核实例，不能据此判断对象发布版本（release）没有数据。对象发布版本的数据通过对象发布读取面（`POST /api/ontology/objects/query` 的 `mode=published` + release `version`）按冻结来源行读取，两者版本轴不同；默认页显示 `workspaceActive` 版本，不等于“已发布 release 的最新版本”。

### 路径查询（2026-11-02）

`GET /api/data/semantic/paths` 返回 `{engine, model, dataRevision, authorizationRevision, paths, truncated, limits}`，
每条路径是 `{objects:[...], relations:[...]}`，`objects[i]` 与 `objects[i+1]` 由 `relations[i]` 相连。

- 深度按**关系**计；`maxDepth` 上限 4，`limit` 上限 20，搜索展开上限 2000 次。
- 只搜索请求的**已发布本体版本**内的关系；其他版本的关系不参与。
- **每个中间对象与关系都按单条读取的同一授权逐点校验**；返回的对象同样做字段掩码。
  任一中间节点或关系不可读，**整条路径被丢弃**——不返回"可读的那一段"，因为那会同时暴露
  该节点的存在与它在路径中的位置。调用方看到的是"没有可读路径"，不是"某处被拒绝"。
- `truncated:true` 表示搜索在达到 `limit` 或展开预算时停止，**不代表**返回的路径就是全部。
- 起点与终点相同、或 `maxDepth`/`limit` 越界，返回 `422 INVALID_PATH_QUERY`。

### 关系属性（2026-11-04）

- 模型 `RelationType` 可声明可选 `properties`，与对象属性使用同一 `PropertyDefinition`（`string|number|boolean|date|enum|reference`，含 `required`、显示名与说明）；发布校验覆盖关系属性。
- `GET /relations`、`GET /relations/:id` 以及路径查询中的关系可返回可选 `values: { [propertyId]: string|number|boolean }`；没有值时不出现该字段，旧关系保持原形状。
- `putRelation` 的 payload 可带可选 `values`：只接受该关系类型已声明的属性，`required` 属性必须提供，值类型必须与属性 `kind` 一致。拒绝码：`INVALID_RELATION_VALUES`、`REQUIRED_RELATION_PROPERTY`、`UNKNOWN_RELATION_PROPERTY`、`RELATION_PROPERTY_TYPE`。
- 关系属性描述关联本身（例如 BOM 单台用量），不是任一参与对象的字段；权限仍按关系级与参与对象读取校验，不引入关系属性的字段级掩码。

> **发布语义（2026-11-02）：** 工作台镜像在内核中以 `draft` 保存（`flushModelSync`），发布是显式动作：工作台「发布模型到语义内核」调用 `POST /api/ontology/model/publish {revision}`，把该修订置为 `published` 并设为活动版本；外部调用方也可用 `/api/ontology/kernel/commands` 的 `publishModel`。发布幂等：已发布的版本再次发布会返回 `already:true`。后续草稿修订不会自动对外可见。本地 `local-ontology v22` 已于 2026-11-02 发布。

## 写接口

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | `/api/ontology/kernel/commands` | 唯一写入入口，见下 |

命令信封：

```json
{ "kind": "saveModel|publishModel|activateModel|putObject|putRelation",
  "operationId": "<调用方生成的稳定标识>",
  "expectedRevision": 0,
  "payload": { } }
```

`operationId` 是幂等键：同一个 `operationId` 重放返回同一结果，不会产生第二次写入。
`expectedRevision` 是乐观并发控制，不匹配返回冲突而不是覆盖。

### 模型回退（2026-11-05）

- `activateModel` 把 active 指针切回一个**已发布**的本体版本，用于回退；它不新增模型修订、不修改历史定义，payload 为 `{ "modelId": "<id>", "version": "<已发布版本>" }`，`kind` 为 `"activateModel"`。
- `expectedRevision` 固定的是**当前 active 模型记录**的修订号：不匹配返回 `conflict/REVISION_CONFLICT`（带 `actualRevision`），防止并发发布被回退静默覆盖。
- 成功回执：`{state:'committed', operationId, receipt:{kind:'activateModel', entityId:modelId, revision:<目标版本已发布修订号>}}`。注意回执 `revision` 是**目标版本修订号**，不等于 `expectedRevision+1`。
- 拒绝码：`MODEL_NOT_FOUND`（目标版本不存在）、`MODEL_NOT_PUBLISHED`（目标未发布）、`MODEL_NOT_ACTIVE`（当前无 active 记录）、`FORBIDDEN`（缺 `model:publish`）。
- 回退是显式、可审计操作：operation 标记保留 principal/digest/result；重复同一 `operationId` 幂等，不产生第二个回执。

### 模型分区校验（2026-11-02）

`saveModel` 与 `publishModel` 不只校验对象/关系核心，也校验 `sections.source.working` 中的动作、编排、绑定与规则：

| 码 | 触发条件 |
| --- | --- |
| `UNKNOWN_OBJECT_TYPE` / `UNKNOWN_PROPERTY` | 动作、编排、绑定或规则引用了模型里不存在的对象或属性 |
| `UNKNOWN_SOURCE` | 动作的 `providerId` 或绑定的 `sourceId` 不在已声明来源目录中 |
| `UNKNOWN_SOURCE_ENTITY` / `UNKNOWN_SOURCE_FIELD` | 绑定的来源实体、`sourceKey` 或映射字段不在该来源结构中 |
| `UNKNOWN_ACTION` | 编排步骤引用了不存在的动作 |
| `FLOW_CYCLE` / `FLOW_ENTRY` | 编排成环，或入口不唯一（含孤立步骤） |
| `INVALID_ACTION` / `INVALID_FLOW` / `INVALID_BINDING` | 参数类型/必填、步骤类型、动作与流程作用对象不一致等结构错误 |

被拒绝时返回 `state:'rejected'` 与具体码，不写入任何内容。模型未声明来源目录时只做结构校验，不因缺少来源信息而拒绝绑定。

## 错误语义

| 状态 | 码 | 含义 | 调用方应做什么 |
| --- | --- | --- | --- |
| 403 | `FORBIDDEN` | 当前身份无该资源/字段权限 | 不要重试，联系管理员调整授权 |
| 409 | `REVISION_CONFLICT` | `expectedRevision` 不匹配 | 重新读取后重试 |
| 409 | `MODEL_NOT_ACTIVE` | 引用的本体版本未生效 | 重新读取发布状态 |
| 422 | `MODEL_NOT_PUBLISHED` | `activateModel` 的目标版本尚未发布 | 先发布该版本，或选择已发布版本回退 |
| 413 | `SEMANTIC_RESPONSE_TOO_LARGE` | 读取结果超出上限 | 缩小 `pageSize` 或范围，不要重试原请求 |
| 422 | 各自具体码 | 请求形状或语义不合法 | 修正请求，不要重试 |
| 429 | `RATE_LIMITED` | 超出调用频率 | 等待 `Retry-After` 秒后重试 |
| 503 | `KERNEL_NOT_READY` | 镜像尚未追平当前修订 | **可重试**，指数退避 |
| — | `state:'unknown'` | 提交结果未知 | 用**同一个 `operationId`** 重放；不要当作失败重新生成 |

最后一条是最容易做错的地方：`unknown` 不等于失败。用新 `operationId` 重试会造成重复写入。

## 限额

- `pageSize` ≤ 50；`page` ≥ 1
- 检索词 ≤ 100 字符
- `saveModel` 整模型命令 JSON ≤ 4 MiB；其他命令（`putObject`、`promptObject` 等）≤ 256 KiB。本工作区的投影模型约 221 KB，因此 64 KiB 会拒绝保存自己的模型
- 命令响应体上限 2 MiB，超限返回 `413 SEMANTIC_RESPONSE_TOO_LARGE`，不截断
- 每个调用方每分钟 120 次请求（按会话 Cookie 计数；无会话时按宿主令牌）。超限返回 `429 RATE_LIMITED`，并带 `Retry-After` 秒数

## 版本

所有 `/api/data/semantic/*` 与 `/api/ontology/kernel/*` 响应带：

```
X-MetaOntoOS-Api-Version: 1
```

破坏性变更递增这个版本号，旧版本至少保留一个发布周期。

`GET /api/ontology/kernel/projection` 与 `POST /api/ontology/kernel/projection/rebuild` 是运维接口，不在对外契约内。

## 不在契约内

- 本体草稿的编辑与校验（`/api/ontology/*`）属于工作台内部接口，不对外
- 工作台的 `POST /api/ontology/model/publish` 是内部发布动作；外部发布用 `publishModel` 命令
- 知识库入库与检索（`/api/knowledge/*`）属于 AI 中心内部接口，不在此契约
- 数据中心的资产、集成、运行接口不在此契约
- 图查询语言（Cypher）不对普通调用方开放

## 外部演练

### 2026-11-02 本地实例（服务账号会话 + 宿主令牌）

| 步骤 | 结果 |
| --- | --- |
| 平台登录取得会话 + 宿主令牌 | **200** |
| `GET /api/data/semantic/status` | **200** `{engine:'neo4j',state:'ready'}`，版本头 `1` |
| `GET /api/ontology/kernel/models` | **200**，目录 2 个版本 |
| 发布前读当前镜像 `local-ontology v22`（draft） | **404** `MODEL_NOT_FOUND`——只暴露已发布版本 |
| `POST /api/ontology/model/publish {revision:22}` | **200** `published:true, already:false`，内核修订 23 |
| 发布后读 `local-ontology v22` 对象 | **200**，0 条实例 |
| 重复发布同一版本 | **200** `already:true`，不产生第二个版本 |
| 已发布版本 `本地初始化验收_20261026 v1` 读对象 | **200**，2 条实例 |
| `GET /api/data/semantic/objects` 缺 `modelId/version` | **422** `INVALID_REQUEST`，版本头仍在 |
| 200 KB 命令信封 | 未被 413 拒绝（自动化测试 `semantic-contract-api`） |
| 300 KB 命令信封 | **413**（同上） |
| 每分钟第 121 次请求 | **429** `RATE_LIMITED` + `Retry-After`（同上） |

结论：外部经宿主转发 + 服务账号会话可正常读取；工作台显式发布后，当前模型对读接口可见，重复发布幂等。

### 2026-11-02 路径查询（同一实例，重启到 `074db4d0`/`b21903a8`）

| 步骤 | 结果 |
| --- | --- |
| `GET /api/data/semantic/paths`（两个真实对象，该已发布模型内无关系） | **200**，`paths:[]`、`truncated:false`、`limits:{maxDepth:3,limit:10}`、版本头 `1` |
| 同端点 `from=to` | **422** `INVALID_PATH_QUERY` |
| `maxDepth=9` | **422** `INVALID_PATH_QUERY` |
| 未发布/不存在的 `version=99` | **404** `MODEL_NOT_FOUND` |
| 经宿主 `/metaontoos-platform/semantic-data-api/paths` | **200**，与直连一致 |
| 经宿主 `from=to` | **400**，宿主白名单前置拒绝 |

非空链路在真实 Neo4j 的服务层用例（`tests/ontology-kernel-paths-neo4j.test.ts`）中验证：`p1→p2→p3` 返回一条路径、隐藏 `p2` 后返回空、`maxDepth=1` 不返回。本机已发布模型没有关系，所以运行实例上只能验证空结果与错误路径。

### 2026-10-30 探测（历史）

已尝试的完整链路（独立端口 3199，account 模式，当时代码）：

| 步骤 | 结果 |
| --- | --- |
| account 模式实例启动 | `/health` **200** |
| GoTrue 直连登录 | **200，签发 token** |
| GoTrue 用户校验（anon / service key） | 均 **200** |
| 经平台 `/api/auth/login` | **401**——原因是宿主令牌守卫，不是凭据 |

结论：服务账号能在浏览器之外认证，但平台 API 边界只接受宿主令牌。**已按此把契约定为"外部一律经宿主转发"**。

探测用的实例、临时配置与进程均已清理，未改动 3103/3104。

## 对象类型身份（ADR 0024，2026-12-10）

ADR 0024 取消整库发布批次：**本体 = 对象类型**，版本属于对象类型；本体库不是版本化实体。对宿主边界而言，下列参数是**加性**的，旧参数在过渡期继续可用。

| 接口 | 新参数 | 规则 |
| --- | --- | --- |
| `GET /objects`、`/relations` | `typeId`（替代 `modelId`）、`typeVersion`（替代 `version`，可选） | `typeId` 单独出现时，宿主解析该类型**最新已发布版本**；没有则 404。给 `typeVersion` 则按该版本读取。 |
| `GET /paths` | 同上，另需 `from`、`to` | 同上；路径只在所请求的类型版本内搜索。 |
| `GET /models/active?typeId=T` | `typeId` | 返回类型 T 的 active 已发布版本；不带 `typeId` 时保留工作区旧行为一个过渡期。 |

- 同一请求不得混用身份：`typeId` 与 `typeVersion` 不能与 `modelId`/`version` 交叉出现（同时出现按 400 拒绝）。旧 `modelId + version + typeId(过滤)` 形态保持原义。
- 目录不再发出 `workspaceActive`；每个模型只暴露自己的 `active`（= 该类型最新正式版本）。
- 消费方默认读各类型最新已发布版本；需要可复现时按类型 pin `typeVersion`。**不承诺跨类型同一时点快照**，跨类型一致性由消费方固定各类型版本负责。
- 过渡期结束后移除工作区级 `models/active` 与 `workspaceActive` 术语；旧参数在数据中心与 AI 工具迁移完成后下线。

### 类型模型形状与采纳补强（2026-12-15）

- **一个类型版本只含一个对象类型**：`modelId = T` 且 `T` 出现在 `objectTypes` 中时，`objectTypes` 必须恰为 `[T]`。`saveModel`/`publishModel` 对违反者返回稳定领域码 `TYPE_MODEL_HAS_EXTRA_OBJECT_TYPES`；`checkModel` 将其作为 issue 返回。`modelId` 不属于自身对象类型的历史 library 容器仍可读取迁移，但不能经 `typeId` 通道冒充类型版本。
- **识别采纳新建对象**：文件识别中的新建对象候选不得追加到已有类型。`adoptRecognitionCandidates` 的新建路径为 `payload.modelId = candidate.definition.id`、`expectedModelRevision = 0`、`command.expectedRevision = 0`，且只能包含一个 `decision=adopt, mode=create` 的对象候选；其余候选须显式 `skip`。内核写出的 `auto-kf-*` 草稿只含该对象类型，发布后首个用户版本为 `1.0`。
- **已有类型采纳**：`link-existing` 对象候选与关系/语义候选仍以已发布类型的 `modelId` 和审核到的修订为准；向已有 canonical 类型追加 `create` 对象候选返回 `NEW_OBJECT_REQUIRES_OWN_TYPE`；新建路径多选/非对象/link-existing 返回 `NEW_TYPE_REQUIRES_SINGLE_OBJECT`。
- **内部草稿消耗**：采纳草稿提升为用户版本后，通过普通 `saveModel` 在草稿 `sections.internalDraft` 写入 `{status:'promoted',promotedVersion,promotedAt}`；后续采纳/登记 head 解析忽略该草稿，继续以当前 active 已发布版本为基线。草稿本身保留在不可变内核历史中。
- **平台记录**：前端按 semantic catalog 全部 `active=true` 条目展开全部对象类型供选择；`/api/data/records/:typeId/...` 的请求/响应形状不变。
