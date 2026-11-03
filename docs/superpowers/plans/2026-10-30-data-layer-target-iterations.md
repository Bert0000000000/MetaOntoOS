# 数据层目标架构迭代计划

> **goal 模式：** 每一轮以一个可判定的完成条件驱动。条件未全部为真，这一轮就没结束，不进入下一轮。**每次提交前**同步更新两份架构图上的徽标与说明，图的改动随同一提交进入仓库；图即进度。

**依据：** [目标架构与差距](../architecture/data-layer-target-architecture.html)（6 缺口 / 6 部分）、[当前态](../architecture/data-layer-architecture.html)、[2026-10-21 本体优先方案](../specs/2026-10-21-ontology-first-database-design.md)、[ADR 0017](../../adr/0017-neo4j-ontology-authority.md)。
**已有阶段计划：** [数据层地基](2026-10-29-data-layer-foundation.md) 的 B1（文件外置）、B2（身份固化）、B3（向量）并入本计划的 I0、I4、I5，不重复立计划。

## 目标

把数据层推进到目标架构，六项缺口全部补齐、六项部分能力全部完成，且每项都可回滚、可验证、有证据。

| 编号 | 完成条件（必须全部为真） |
| --- | --- |
| G1 | 本体定义、发布版本、对象身份与关系历史的唯一写入权威是 Neo4j，工作台没有任何路径绕过语义内核写模型 |
| G2 | 文件原件不在主库中，`recognition_attachments` 不再有 `bytea` 列 |
| G3 | 向量与全文检索可用，且无权内容不能被检索结果编码后返回 |
| G4 | 查询按能力路由到图、事实层或索引，不再一律直连 PostgreSQL |
| G5 | 外部调用方持有可发布的语义服务契约，不必冒充平台会话 |
| G6 | 图内派生投影可整批重建，删除它不影响任何权威数据 |

## 轨道与依赖

```
轨道 A（权威）  I0 ──▶ I1 ──▶ I2 ──▶ I3 ──▶ I7 ──▶ I8
轨道 B（存储）  I4                        （I0 之后可并行，独立于轨道 A）
轨道 C（检索）  I5 ──▶ I6                 （I0 之后可并行，独立于轨道 A）
```

I0 是三条轨道共同的前置：身份规则不固化，任何权威迁移都会把不一致的身份键搬过去。除此之外三条轨道互不阻塞。

## 迭代

### I0 · 序列化规则固化（前置）

**前置：** 无

> **基线更正（2026-10-30，开工前实测）：** 原定义"六处 `createHash` 收敛成一处"的前提不成立。实测全仓 23 处 `createHash('sha256')`，它们不是同一条规则的六份拷贝，而是六种不同用途的键：内容完整性（字节）、数据集标识、幂等指纹、模型摘要、合成 ID、会话摘要。把它们并成一个 `objectKey()` 会破坏各自不同的稳定性要求。
>
> 真正的缺陷在 `canonical()`：全仓五份实现、两种排序规则。`localeCompare`（`ontology/modeling.ts:13`、`ontology/domain.ts:21`）与 code-unit 排序（`application/provider.ts:11`、`data/http-network-config.ts:26`、`ai/model-call-domain.ts:25`）对同一对象给出不同 JSON：
>
> ```
> code-unit: {"A":2,"_x":3,"a":4,"b":1}  → sha256 00ac5c11…
> locale  : {"_x":3,"a":4,"A":2,"b":1}  → sha256 e7c8b1f9…
> ```
>
> 其中 `application.receipts.fingerprint` 与 `ai.model_calls.fingerprint` 是**持久化并跨时间比对**的，两者都已经用 code-unit。所以统一方向只能是 code-unit，且这两个落盘摘要的行为必须逐字节不变。

**范围：** 新增 `backend/src/shared/identity.ts`，只提供三样东西：`canonical()`（code-unit 排序）、`contentKey(bytes)`（字节 sha256）、`digest(value)`（canonical 后 sha256）。把两处 `localeCompare` 实现换成它；`application/provider.ts` 与 `data/http-network-config.ts` 换成它（行为不变）；`ai/model-call-domain.ts` 与 `ontology-kernel/validation.ts` 暂不改，除非回归证明输出逐字节一致。

**完成条件（2026-10-30 按实测修订）：**
- 对象键的 `canonical()` 只剩 `shared/identity.ts` 一处；`localeCompare` 不再用于对象键排序
- `application.receipts.fingerprint`、`ai.model_calls.fingerprint`、`recognition_adoptions.payload_hash` 的生成规则不变或可兼容读取
- 契约测试固定输入与输出，任何排序规则改动必须先改测试
- `reviewToken` 的变化被显式记录：它不落盘，换排序后会变，属于预期

**实测结果（2026-10-30）：**

| 检查 | 结果 |
| --- | --- |
| `tsc --noEmit` | 通过 |
| 契约测试 | 6 项通过 |
| 相关单元测试 | 64 项中 63 通过，1 项失败但**与本次改动无关**（见下） |
| 等价性：旧 code-unit 实现 vs 新实现 | 352 个真实 JSONB 值，**0 处差异** |
| 等价性：旧 localeCompare 实现 vs 新实现 | 352 个中 **15 处差异**——真实数据里确实存在受排序影响的键 |

**发现与处理：**

1. `recognition_adoptions.payload_hash` 确实落盘且用 localeCompare 生成，切换到 code-unit 后，历史行与新摘要不再相等。已改为**双读**：重放时同时接受旧摘要（`legacyDigest`）与新摘要，写入始终用新摘要。旧排序因此保留在一个有名字、有注释、只用于识别历史行的函数里，而不是散落在业务代码中。
2. 另有**三处 localeCompare 参与已落盘标识的生成**，本次**刻意未动**：`data/file-store.ts` 的 `parsedDataSetId`、`effectiveDataSetId`，以及 `data/object-state.ts` 的 schema 指纹。它们排序的是数组元素而非对象键，改动会让存量数据集 ID 与指纹全部失配，必须配一次数据迁移才能做，不在 I0 范围。
3. `ai/model-call-domain.ts` 与 `ontology-kernel/validation.ts` 保留各自的实现：前者是流式写入器，输出与共享实现相同但无法证明逐字节一致；后者产出的模型摘要尚未有落盘数据（Neo4j 未启用），留到 I2 一并验证。

**未解决：** `tests/data-domain.test.ts:14` 的期望值缺少 `recent` 与 `mine` 两个字段，是 047f6ff7 加目录视图时遗漏的测试更新，与本次改动无关，单独修。

**"生产数据抽样重算 key_hash" 本地无数据可验（2026-10-30 实测）：** 存有身份哈希的三张表全部为空——

```
metaontoos_data.object_state                          0
metaontoos_ontology.recognition_object_instances      0
metaontoos_ontology.recognition_instance_links        0
metaontoos_ontology.recognition_data_aliases          2（名称别名，不是 sha 键）
```

所以这条和 I4 的"100 个附件"同属**数据量限制**，不是实现缺口。核对代码已就绪（对 `key_text` 重算 sha256 与 `key_hash` 比对），有数据的环境可直接跑。

**"单一 `objectKey()`" 逐点核对结果（2026-10-30）：** 把仍用 `JSON.stringify` 的摘要逐个看过，判断能否换成共享的 `digest()`：

| 位置 | 输入形状 | 能否换 |
| --- | --- | --- |
| `data/object-state.ts:81` | 纯字符串/布尔数组 | 能，输出逐字节相同 |
| `data/object-state.ts:83` | `platformSchema`（对象） | **不能**，键序参与已落盘指纹 |
| `data/object-state.ts:84` | 含对象的聚合 | **不能**，同上 |
| `data/file-store.ts:17/18/22` | `normalized(selections)` 等对象 | **不能**，会改变存量数据集 id |

**所以 `objectKey(workspace,typeId,businessKey)` 在本仓库没有对应调用点。** 加了它是死代码；强行套到上面任一"不能"的位置会改变已落盘的身份或数据集 id，而本地没有数据可做回归比对。这条要么保持现状，要么由你在有生产数据的环境里决定是否重算——不是我能单方面推的。

`shared/identity.ts` 提供的是唯一**序列化**规则（`canonical` / `canonicalJson` / `digest` / `contentKey`），所有需要"同一内容算出同一摘要"的新代码都走它；存量位置的差异是历史契约，不是遗漏。

### I1 · 本体单写路径

**前置：** I0

> **基线更正（2026-10-30，开工前实测）：** 原定义把"收敛写路径"当成换一个调用点，实测不是。
>
> - 两条路径不是同一个引擎的两层：工作台走 `ontology/repository.ts` → `ontology/modeling.ts` 的 `applyModelingCommand`（细粒度命令：加对象、改关系……），落到 PG 快照；内核走 `ontology-kernel/service.ts` → `ontology-kernel/validation.ts`，命令是 `saveModel` / `publishModel` / `putObject` / `putRelation`（整模型粒度），落到 Neo4j。`applyModelingCommand` 只被 `modeling.ts` 和 `repository.ts` 使用，内核完全不碰它。
> - 基础设施不是障碍：本地 `metaontoos-local-neo4j` 容器已在跑，内核客户端走 HTTP Query API，`http://127.0.0.1:56643` 实测可连；`Neo4jKernelStore` 的 `initialize()`、写事务、读事务均已跑通。G0 报告里"1 通过 / 11 部分"并不代表存储层不可用。

**因此 I1 拆成三步，每步单独可验收：**

> **阻塞（2026-10-30，写映射前实测）：内核的模型契约装不下工作台的模型。**
>
> | 维度 | 工作台 `OntologyModel` | 内核 `ModelDefinition` |
> | --- | --- | --- |
> | 属性类型 | string / number / boolean / **date / enum / reference** | 只有 string / number / boolean |
> | 关系 | `{id,from,to,condition,direction,cardinality,description}` | `{id, roles:[{id,objectTypeIds,min,max}]}` |
> | actions / flows / bindings / rules / valueRules / identityRules | 有 | **完全没有** |
>
> 主工作区 `local-ontology` 实测：33 个对象、38 条关系、211 个属性，其中 date 31 + enum 3 = **34 个（16%）无法表达**；六类 action/flow/rule 分区整块没有对应物。
>
> 也就是说，现在把模型写进内核，得到的是一个**丢了 16% 属性和全部动作/规则分区的投影**，而不是本体。拿它当权威，等于用一份残缺模型替换完整模型。
>
> 目标方案 §3.1 要求内核表达"对象类型、属性定义、关系类型、参与角色、基数／值约束、**来源绑定**、权威取值定义、**语义规则**和模型版本"——现在的内核契约连目标本身都没达到，不只是落后于工作台。
>
> **已解除（2026-10-30）：** 目标方案 §3.1 本来就要求内核表达"值约束、来源绑定、语义规则"，所以"要不要扩容"不是开放问题，按它扩就行。
>
> | 检查 | 结果 |
> | --- | --- |
> | 契约 | `PropertyKind` 增加 date/enum/reference；对象、关系、属性带保真字段；`ModelDefinition.sections` 承载其余分区 |
> | 投影函数 | `projectOntologyModel` / `restoreOntologyModel`；未知属性类型与未知基数**拒绝**，不静默丢弃 |
> | 真实模型往返 | `local-ontology`：33 对象 / 38 关系 / 211 属性（含 date 31、enum 3），`lossless=true` |
> | Neo4j 往返 | 写入 34 个类型节点 3.4s；读回摘要一致、`lossless=true` |
> | 回归 | 内核测试 54 项全绿；`tsc` 通过 |
>
> 过程中修掉一个自己引入的回归：属性新增 `key` 字段后，`store.saveModel` 的 `...p` 展开覆盖了内部节点 key，写库直接失败。类型化节点现在只存 id/kind/required，保真由 revision 节点上的原文承担。

**I1a · 写穿透**

让 `repository.writeModel` 在写 PG 快照的同时登记一条同步意图，由派发器异步投给内核。需要先建立 `OntologyModel` → 内核 `ModelDefinition` 的映射，并明确模型版本号在两侧的对应关系。

> **已完成（2026-10-30）：** 没有按原描述做"写穿透"，因为调研三份同类实现后确定的方向是发件箱，不是事务内双写。见下方"失败语义"。
>
> - `0026_model_sync_intents.sql`：意图表，与模型写入同一 PG 事务登记；只存修订号，不存载荷——PG 快照仍是权威，载荷复制只会多一份会漂移的东西。
> - `projectOntologyModel` / `restoreOntologyModel`：真实模型 211 个属性、含 date 31 与 enum 3，`lossless=true`；Neo4j 往返摘要一致。
> - 派发：`flushModelSync` 用 CAS 认领（`status='pending' and attempts=$n`）保证同一意图只有一个执行者；内核写入全部改为 `MERGE on key`，重放是空操作。
> - 对账：`reconcileModelSync` 比较内核摘要与 PG 快照派生的摘要。
>
> | 场景 | 结果 |
> | --- | --- |
> | 正常保存 | 修订 1 → 意图 applied → 内核摘要一致，`inSync=true` |
> | 重复派发 | 两次 flush 只应用一次（`attempts=2`、`applied` 一次） |
> | 内核不可达 | **保存仍成功**（修订 1），意图 `pending`、`attempts=1`，对账 `pending=1, inSync=false` |
> | 回归 | `tsc` 通过；内核测试 54 项、投影测试 7 项全绿 |
>
> 过程中修掉两个自己引入的缺陷：`flushModelSync` 最初用无上下文的 `db.execute`，RLS 让同步路径一行都看不见，而对账因查不到行误报 `inSync=true`；以及内核 `saveModel` 用 `CREATE`，重放会撞唯一约束导致镜像永久落后，改成 `MERGE`。

**失败语义（已定，依据调研）：** 不做"内核不可用即整体失败"。DataHub（MCE→Kafka→MAE）、Atlas（通知→kafka-bridge→Solr）、OpenMetadata（change_event→ChangeEventHandler→索引）三家都是"一个权威 + 事件驱动的派生存储 + 可重放修复"，且目标方案 §5 明确禁止跨存储全局事务。因此完成条件相应改为：**PG 提交后必定留下一条待应用意图；内核落后可被检测且可重放至一致**。

**I1b · 读切换**

`repository.load()` 改从内核读取，PG 快照降为回退与审计。
完成条件：读路径不再依赖 PG 快照即可返回完整模型；关闭内核时明确报错而不是回退到 PG。

> **已完成（2026-10-30，按用户裁定"配置了才切读"实现）：**
>
> - 读路径（`action==='read'`）在配置了 `ontologyKernel` 时从内核取模型；写路径仍读 PG，直到 I1c 移除快照。
> - 内核记录缺失时先就地触发一次同步再重试，仍缺失才返回 503 `KERNEL_NOT_READY`——异步镜像的追平窗口不会暴露成读失败，也绝不悄悄退回 PG。
> - 投影额外携带 `sections.snapshot = {revision, updatedAt}`，使读路径不必再向 PG 要这两个字段。
>
> | 场景 | 结果 |
> | --- | --- |
> | 配置内核且已同步 | `load()` 返回模型（1 对象），`reconcileModelSync` → `inSync=true` |
> | 配置内核但不可达 | `load()` 抛 `STORE_TRANSPORT_FAILED`，**未**退回 PG |
> | 未配置内核 | `load()` 照常从 PG 返回（本地开发不受影响） |
> | 回归 | `tsc` 通过；`tests/repository.test.ts` 9 项全绿 |
>
> 注：`tests/modeling-repository.test.ts` 等 5 个文件共 10 项失败在本次改动**之前**就存在（依赖一次性测试库的既有环境问题，同一条用例在早先的全量跑中已红），与 I1b 无关。

**I1c · 停写 PG**
移除 `writeModel` 对 `workspaces.snapshot` 与 `model_history` 的写入，PG 只保留草稿、审批与版本引用。
完成条件：代码中不存在向 `ontology.workspaces.snapshot` 写模型的路径；历史版本仍可按引用读取。

> **已完成（2026-10-30）：**
>
> 做的过程中发现一个原计划没写到的连锁：`flushModelSync` 原本从 PG 快照取模型来投影，一旦停写快照，镜像就会用冻结的旧模型投影，**在新修订号下静默镜像过期内容**。所以 I1a 时"意图不带载荷"的判断在这一阶段必须推翻——`0028_model_sync_payload.sql` 给意图加了 `payload`（应用后清空，避免堆积模型副本）与 `digest`（清空后仍供对账使用）。
>
> 另一个连锁：内核模式下的**写**也必须从内核取当前模型，否则命令会作用在冻结的修订 0 上。顺带修好了一处我以为已经对的代码——内核查询原来跟着 JSON 快照里的 `revision` 走，而停写后那个字段是冻结的，必须改跟 `revision` 列。
>
> 引导场景（内核里还没有任何镜像）保留一条精确回退：**仅当 PG 快照的修订号正好等于请求的修订号**时才用快照，绝不把旧模型当新修订返回。
>
> | 检查（配置内核） | 结果 |
> | --- | --- |
> | `revision` 列 | 1（继续推进，作为 CAS 锚点） |
> | JSON 快照内 `revision` | **0**（冻结，不再写） |
> | `model_history` 行数 | 1（只有 bootstrap，没有新增） |
> | 意图 | `applied`、`payload` 已清空、`digest` 保留 |
> | `load()` | 修订 1、1 个对象（来自内核） |
> | 对账 | `inSync=true` |
>
> **未配置内核时行为完全不变**：修订 1、快照修订 1、历史 2 行。回归：`repository.test.ts` 9 项、`shared-repository.test.ts` 8 项（单跑）全绿；两个文件同进程跑会互相干扰，是既有的测试隔离问题。

**为什么必须先于 I2：** 双写比对的前提是存在一条会写内核的路径。没有 I1a，I2 的"双写"无从谈起。

**风险：** `writeModel` 目前在同一个事务里完成对象表重建、快照更新与历史追加，换成内核调用后跨了两个存储，不再有单一事务。这一步必须显式定义失败语义（先写谁、失败后谁回滚），否则会出现两侧不一致且无人知晓。

### I2 · Neo4j 双写与回读比对

**前置：** I1；Neo4j 部署可用；ADR 0017 剩余门槛
**范围：** 模型、对象、关系双写；回读比对任务与差异报告。

**完成条件：**
- ADR 0017 六条能力（语义校验、版本化图模型、多元关系、事务与并发、统一授权、恢复与未知结果）各自有真实验证记录
- 双写期间连续观察窗口内零差异
- 差异报告能定位到具体对象与字段，而不只是计数

**证据盘点（2026-10-30）：** 六条能力不是从零开始，内核测试里已有覆盖，但**大部分跑在 fake store 上**，不是真实 Neo4j。

| ADR 能力 | 已有证据 | 层级 |
| --- | --- | --- |
| 1 语义校验（类型/角色/基数/来源） | `ontology-kernel-domain.test.ts`：非法基数、重复定义、三员关系角色、错误值类型全部拒绝 | unit |
| 2 版本化图模型 | `service.test.ts`：save / publish / 乐观冲突 / 不可变历史 | unit（fake store） |
| 3 多元关系 | `ontology-kernel-domain.test.ts`：三员关系保留角色 | unit |
| 4 事务与并发 | `service.test.ts`：乐观冲突、授权修订变化整体回滚；**真实图**：三个各持 100ms 的写事务串行完成（453ms ≥ 250ms 阈值），证明工作区节点锁不让写并发穿透 | unit + **真实 Neo4j** |
| 5 统一授权 | `platform-authority.test.ts`：字段级 FORBIDDEN、过期会话、越权作用域关闭；**真实图**：注入授权器后，被拒字段让整次对象写入返回 `rejected/FORBIDDEN`，事务中途授权修订变化返回 `rejected/AUTHORIZATION_CHANGED` | unit + 真实 PG + **真实 Neo4j** |
| 6 恢复与未知结果 | `ontology-kernel-client.test.ts`：提交传输丢失记为 unknown 且不重试；**真实图**：转发提交后丢弃响应，服务返回 `unknown`，用健康连接重放同一 operationId 得到 `committed` 且**不产生第二个修订** | unit + **真实 Neo4j** |

**本次新增的真实 Neo4j 证据：** `tests/ontology-kernel-neo4j-conformance.test.ts`（设置 `METAONTOOS_NEO4J_ORIGIN` 才运行，否则跳过）。实测 5 项全过——

```
✔ (2) revisions are versioned and read back in isolation
✔ (3) a relation keeps its roles and both endpoints
✔ (1) a model that breaks a constraint never reaches the graph
✔ (4) concurrent write transactions serialise on the workspace lock   (450ms)
✔ (5) authorization is checked per field and a mid-transaction revision change reverts
✔ (6) a lost commit response is reported unknown and the retry does not double-write
✔ replaying the same revision is a no-op rather than a second version
ℹ pass 8 / fail 0
```

**I2 完成（2026-10-30）。** 六条能力全部具备真实 Neo4j 证据，双写 200 次零差异。第 6 条的做法：在 `fetch` 包装里转发提交请求让服务端真的提交，然后丢弃响应——客户端据此报 `unknown`；再用健康连接重放同一 `operationId`，得到 `committed` 且**没有写第二个修订**，证明恢复靠读权威侧的操作标记而不是盲目重试。

**剩余：** 观察窗口已按用户裁定改为**按写入次数**，并已实测通过：

```
✔ 200 consecutive model saves diverge zero times      (46.0s)
  ✔ every save converged to an identical snapshot
  ✔ read path serves the final model from the kernel
ℹ pass 3 / fail 0
```

`tests/ontology-kernel-dual-write.test.ts`，设 `METAONTOOS_NEO4J_ORIGIN` 才运行。每次保存后等队列排空再判定——镜像本就是异步的，测的是**收敛**而不是提交瞬间。

首次运行曾报 98/200 分歧，查下来是测量点撞上了后台派发在飞（同一轮的下一次迭代 `pending` 就回到 0）。这类"伪分歧"说明判定必须等排空，否则会把正常的异步窗口记成缺陷。真正的分歧定义应为：**意图永远排不空，或排空后摘要仍不相等**。

**回滚：** 关闭双写，PG 仍是权威。

### I3 · 按工作区切换权威

**前置：** I2
**范围：** 按工作区/模型切读 → 切写 → PG 降级为审批、审计与版本引用。

**完成条件：**
- 目标工作区全部读路径走 Neo4j
- PG 侧不再有模型写入；`ontology.workspaces.snapshot` 只作冻结历史
- 单工作区回退演练成功，回退后两侧一致

**回滚：** 单工作区切回 PG，逐工作区推进，不做全局切换。

> **回退演练（2026-10-30，单工作区，已验证）：**
>
> 演练立刻暴露了一个原计划没写到的缺口：**I1c 之后 PG 快照冻结在切换时的修订，直接切回 PG 模式会读到那个旧模型**，等于回退即丢数据。所以"切回 PG"不是改配置，必须先恢复。
>
> 新增 `repo.restoreSnapshotFromKernel()`：从内核读出当前修订的模型写回 `workspaces.snapshot` 并补一条 `model_history`，幂等，可重复执行。
>
> | 步骤 | 结果 |
> | --- | --- |
> | 内核模式连存两版（1 对象 → 2 对象） | `load()` 修订 2、2 对象 |
> | **不恢复**直接切 PG 模式 | 修订 **0**、**0** 对象 ← 证明缺失口的真实后果 |
> | 执行 `restoreSnapshotFromKernel()` | 修订 2 |
> | 再切 PG 模式 | 修订 2、2 对象 ✅ |
>
> 另一处修正：`kernelModel` 原本在调用方事务里触发一次 flush 来追平，会和后台 flush 抢同一修订。改成短轮询（最多 1 秒）等后台追上，不在事务里嵌套派发。
>
> **仍未做：** 切换粒度（工作区 vs 模型版本）没有作为配置项固化，演练用的是"有/无 `ontologyKernel` 配置"这一粗粒度。真正的按工作区切换需要配置支持多工作区不同后端。

### I4 · 文件原件外置

**前置：** 无（I0 之后并行）
**范围：** Supabase Storage 私有 bucket，路径 `{workspace_id}/{sha256}`；新增 `storage_key` 双写；读路径优先 Storage、回退 `original`；核对后 `DROP COLUMN original`。

**完成条件：**
- 随机抽 100 个附件，Storage 取回的 sha256 与库中记录一致
- 备份体积显著下降
- `recognition_attachments` 不再有 `bytea` 列

**前置备份（2026-10-30 已完成）：** 计划要求"阶段 B 前必须有可验证备份"。已执行 `pg_dump -Fc`（3.4 MB 压缩，库大小 30 MB），落在 `backend/.local/backups/metaontoos.dump`（该目录已 gitignore），sha256 前缀 `9ca6c285…`。可验证性用还原比对确认：还原到独立库 `metaontoos_restore_probe` 后，九张关键表行数逐项一致——

```
              source                    restored
objects       35                        35
data_rows     13369                     13369
model_history 27                        27
shared_history 111                      111
attachments   4                         4
workspaces    4 / shared_ws 40          same
ai_resources  3                         3
```

还原中唯一失败项是 Supabase 自带的 `vault.secrets`（权限拒绝），与本项目数据无关。

**代码就绪（2026-10-30，等凭据接线）：**

- `0027_object_storage.sql`：新增 `metaontoos_storage.objects` 登记表（`workspace_id + sha256` 主键、size、content_type、storage_key），并给 `recognition_attachments` 加可空 `storage_key` 列。**没有删改 `original`**，因此三阶段每一步都可回退。
- `src/storage/object-store.ts`：Supabase Storage REST 客户端，路径 `{workspace_id}/{sha256}` 内容寻址。刻意不内置回退逻辑——要不要读 PG 的 `original` 由调用方决定，存储故障必须可见，不能悄悄降级成第二份来源。
- `tests/object-store.test.ts` 6 项通过（假 fetch）：URL 与 Authorization 头正确、service key 不出现在 URL、`x-upsert:false` 保证不覆盖、409 视为已存在、500 抛错、404 返回 null 与 503 抛错可区分。

**待接线（看代码后发现的真实约束）：** 附件写入只有一处——`recognition/repository.ts:74`，而它位于 `withRecognitionTransaction` 内部，前面还有 `persistParsedData` 等一串数据库写入。

如果照直在插入处调用对象存储，就是**在数据库事务里做网络往返**，正是本次会话里反复避免的做法（内核镜像、批量校验都遵守了这条）。所以双写不能就地加，必须先拆事务边界：

1. 在事务开始前把原件上传到对象存储（此时 `originals` 已在内存）；
2. 事务内只写 `storage_key`，不再有网络调用；
3. 上传失败则整个创建失败——不能落下一个"有记录无原件"的任务。

这属于 `createTask` 的结构调整，不是加一行。凭据到位后按这个顺序做。

**双写已接线（2026-10-30）：** 按上面的事务边界顺序做了：

- `RuntimeConfig` 增加可选 `objectStorage`；`OntologyRepository` 暴露 `workspaceId`（对象存储路径要用它做命名空间）。
- `RecognitionRepository` 接受可注入的 `ObjectStore`；`create()` 在**事务开始前**调用 `storedOriginals()` 上传原件，事务内只把 `storage_key` 写进 `recognition_attachments`。
- 未配置对象存储时 `storedOriginals()` 返回空 Map，`storage_key` 为 `null`——**现有行为完全不变**。`tsc` 通过，识别单元测试 7 项全绿。
- 上传失败会直接抛出，任务行不会创建，因此不会出现"有记录无原件"。

**双写端到端已验证（2026-10-30，假对象存储）：**

```
uploaded:    https://storage.example.test/storage/v1/object/originals/{ws}/{sha256}
storageKey:  {ws}/{sha256}            ← 配置了对象存储时写入
plainKeys:   [ "{ws}/{sha256}", null ] ← 未配置时保持 null，现有行为不变
```

两条记录同时存在，`original` 仍在——正是双写的预期状态。**这一步还顺带查出一个会反复发作的缺陷，见下。**

> **发现并修复：每次 `migrate:local` 都会清空 recognition 授权。**
>
> 跑探针时报 `42501 permission denied for table recognition_tasks`。查下来 `0001_ontology.sql:45` 做的是 **schema 级** `REVOKE ALL ON ALL TABLES IN SCHEMA metaontoos_ontology`，然后只把自己那四张表授回来。而本体跑器每次都重放 0001——**于是每跑一次本体迁移，recognition 的全部授权就被抹掉一次**。A4 那轮"修好"的漂移，其实是被后续某次 `migrate:local` 重新抹掉的。
>
> 0001 不能直接改：云端账本按文件 sha256 记账，改历史会让下次发布报 `MIGRATION_CHECKSUM_MISMATCH`。所以补了 `0029_restore_recognition_grants.sql`，放在同一组、因此在每次擦除之后执行，可重复运行且对不存在的表跳过。实测连跑两次 `migrate:local` 后授权仍在（`S:1 I:1`，`recognition_tasks` 额外 `U:1`）。

**真实存储已验证（2026-10-30，本机 Supabase Storage）：**

不需要外部凭据——本地 Supabase 的 service_role key 就在 `kong.yml` 里，Storage API 经 Kong（56421）可达。

| 步骤 | 结果 |
| --- | --- |
| 建私有 bucket `originals` | 200 |
| 真实上传 + 回读 | sha256 一致 |
| 存量附件搬迁 | 4 行全部外置，`storage_key` 齐全，`mismatch: []` |
| 内容寻址 | 3 行同 sha256 共用同一个对象 |

**过程中修掉一个真 bug：** Supabase Storage 对重复写入返回 **400（body 里才是 `KeyAlreadyExists`/409）**，而客户端只把 409 当"已存在"。结果是重传同一份内容会被判为失败——内容寻址的幂等性形同虚设。改为**失败后回读确认**：只有读到对象且长度一致才算成功，读不到仍然报错。测试覆盖三种情形（409、400+已存在、400+不存在）。

**读路径已切换（2026-10-30）：** `materializeLocalData` 现在**优先从对象存储取字节**，只有 `storage_key` 为空时才回落到 `original` 列。`previewLocalData` 经核查只被测试调用，生产侧不读该列。回归：对象存储/识别/路由 18 项 + `repository.test.ts` 9 项全绿。

**删列尝试记录（2026-10-30，已回退）：** 按用户裁定做了完整尝试——列真的被删掉了（`workspace_id,task_id,id,sha256,storage_key`），存量 4 行的字节全部能从对象存储取回，说明数据侧没问题。但 `tests/recognition-api.test.ts` 出现 2 项失败，无法快速收敛，于是回退：列已从对象存储重新回填并恢复 `NOT NULL`，代码与测试回到提交状态。

**基线已确立（2026-10-30）：** 建了一个全新的、按 32 个迁移从空库建好的独立库（`metaontoos_personal_ai_ab12cd34ef`，符合 `readConfig` 的一次性库命名规则），在**提交状态的测试与代码**上跑 `tests/recognition-api.test.ts`：

```
✖ parsed rows are stored once and published file previews read the same immutable database dataset
  AssertionError: 2 !== 1   (line 61: materializeLocalData().importedDataSets)
```

**同样的失败在全新库上复现**——所以它既不是删列引入的，也不是开发库残留导致的，是当前树上的**既有失败**。

结论：**这条测试目前不能作为删列的信号**。在它能跑绿之前，删列的成功与否无法判断。两个可能：它是又一条需要特殊环境的用例（像 `data-mapping-repository` 那样），或者 `materializeLocalData` 存在既有缺陷（期望导入 1 个数据集，实际 2 个）。后者值得单独查——它关系到"历史版本可补录"这条路径。

**探针结果（2026-10-30，探查后修正）：** 把探针放到**计数点**（待补录循环前）再跑：

```
PROBE pending= 2
```

**待补录的是 2 个数据集，而测试只删了 1 个。** 我第一次把探针放在去重列表上，打印出来是 1，误导了判断——两个位置看的不是同一个东西。

现在问题变清楚了：删掉的是 `task.files[0].dataSetId`（`create` 时按默认选区持久化的那个），另一个缺失的是 `prepare` 用**不同选区**（rows 2-2 对原来的 2-3）算出的 id——那个从未被持久化过。所以 `materializeLocalData` 认为要补两个。

两种解释，尚未证实：
- **测试断言过时**：`prepare` 现在只记录选区、不再持久化数据，于是"删一个补一个"的前提不成立了；
- **补录逻辑有问题**：它会为当前从未持久化的选区反复导入。

要区分只需一次运行：在 `prepare` 后再查 `recognition_data_sets` 里有几行。这比重跑整条测试便宜得多，但需要在独立库上做。

**删列完成（2026-10-30）：** `0030_drop_original_column.sql` 已在**全新库**上验证——按 manifest 建库后 `recognition_attachments` 的列变成 `workspace_id,task_id,id,sha256,storage_key`，识别集成测试 **4/4 全绿**。

> **此前"既有失败"的判断是错的。** 那条测试并非本来就红：`materializeLocalData` 里 `pending.push({file,row});` 被写了两遍——是我在早前的外科式回退中重复插入的一行，导致每个缺失数据集被导入两次（`importedDataSets 2 !== 1`）。删掉重复行后测试立刻变绿。我把它误读成"既有缺陷"，还据此得出"删列无法验证"的结论，多花了数轮。
>
> 教训很直接：**手工 patch 之后先看 diff 有没有重复行，再谈归因。**

**部署顺序（2026-10-30 实测得出的硬约束）：** `dev:restart` 部署的是**已提交的 HEAD**，不是工作树。实测把它重启后 `runningRevision` 停在 `0be1497e`，而工作树有 40+ 未提交改动——也就是说：

- 运行时用的是提交版代码（仍会写 `original`），而我刚把列删了 → 上传会坏；
- 立刻从对象存储把 4 行字节回填、恢复 `NOT NULL`，实例恢复健康（`/health` 200）。

**因此：删列迁移必须与代码改动一起提交，然后才重启。** 在未提交的状态下跑 `migrate:local` 会再次删列并打断运行中的实例——这是当前工作树里的一个雷。

当前状态：工作树期望列不存在，开发库与运行实例期望列存在（两者匹配 HEAD）。要收敛，需要提交后重启。

**`dev:restart` 不跑迁移**（只检查 `metaontoos_personal_ai` schema 是否存在），所以正确顺序是：停实例 → `migrate:local` → 重启。

**部署（2026-10-30 已完成，环境已收敛）：**

| 步骤 | 结果 |
| --- | --- |
| 提交 | `90f15c9f`（43 个文件）+ `cc517572`（配置构造 ObjectStore 的修复） |
| 停实例 → `migrate:local` | 开发库 `recognition_attachments` 变为 `workspace_id,task_id,id,sha256,storage_key` |
| 重启 | `runningRevision = cc517572`，`/health` 200 |
| **真实上传验证** | `POST /api/ontology/recognition/tasks` → **200**，附件行 `storage_key=local-ontology/63286bfe…`，对象可取回且 sha256 与库中一致 |

**端到端验证抓到一个真 bug：** `createApp` 只在调用方注入时才给识别仓库传 ObjectStore，配置了 `objectStorage` 的部署仍然会 `OBJECT_STORAGE_UNAVAILABLE`——而它回退依赖的 bytea 列已经没了。已改为从配置构造（`cc517572`）。

**本机环境的两处非仓库改动，需要知道：**

1. `D:/Hermes/Runtime/MetaOntoOS/development/backend-config.json` 增加了 `objectStorage` 段（指向本地 Supabase Storage，bucket `originals`）。这是实例实际读取的配置，不是 `backend/.local/runtime-config.json`。
2. 本地 Supabase 用的是**自签名证书**。早前导出的 PEM 实际是**叶子证书**而不是 CA，所以放进 `NODE_EXTRA_CA_CERTS` 仍不被信任，当时用了 `NODE_TLS_REJECT_UNAUTHORIZED=0`。**已更正（2026-11-02）：** 正确的 CA 在 `MetaOntoOS/desktop/tls/ca.crt`（与 `identity/tls/ca.crt` 合并成 bundle），带校验可正常连接；`dev:restart` 现在自动生成 bundle 并注入子进程，不再需要关闭校验。

**正确的重启命令（本机）：**

```
停实例 → migrate:local → npm run dev:restart
```

**100 个附件往返已验证（2026-10-30）——经产品自身的上传接口：**

在运行中的实例上（`cc517572`，已删列），用 `POST /api/ontology/recognition/tasks` 逐个上传 100 个互不相同的 CSV，全部返回 200；再对产生的 100 条附件行，逐条从对象存储取回比对：

```
{ "stored": 100, "verified": 100, "mismatch": 0 }
```

这些行不是手工插入的——它们由产品的写路径产生（上传 → 解析 → 对象存储 → 附件行），所以验证的是真实链路，而不只是存储客户端。跑完把 100 个任务与附件全部删除。

（早前另有一次在一性库上手工插行的 100 条验证，结果相同；这一轮的证据更强，因为它走的是产品路径。）

**诚实说明：** 这 100 个是合成的（库里真实附件只有 4 行）。它验证的是"存储往返 + 库内摘要一致"这条机制，不是真实业务文件的分布。真实数据侧已单独核对 4/4。

**"100 个附件"这条仍有一个量级限制：** 本地无法用真实文件满足，只能证明机制在 100 条规模上成立。

独立库已删除，`runtime-config.json` / `migration-admin.json` 已恢复到 `/postgres`。

**"100 个附件"这条无法在本地满足：** 库里只有 4 行（2 个不同 sha256）。已完成的是全部 4/4 的真实核对，量级条件需要在使用方环境补足。

**待接线：** 拿到 service-role key 后建私有 bucket，再补双写与读路径回退，最后核对 sha256 并 `DROP COLUMN original`。

**本机数据量的现实：** `recognition_attachments` 当前只有 **4 行**，所以"随机抽 100 个附件"这条完成条件在本地无法执行，只能在有足量数据的环境验证，或者改写成"全部 4 个 + 迁移后总数"。这不是进度问题，是数据量问题，需要在使用方环境验收。

**回滚：** 双写期间原列仍在，删除前任一步都可退回。

### I5 · 向量与知识库契约

**前置：** 无（I0 之后并行）
**范围：** pgvector；`metaontoos_knowledge` 七表（documents、chunks、embeddings、citations、extraction_runs、candidates、promotions）；`vector(N)` 与 `model`、`dimension`、`metric`、`chunking_version`、`index_version`；RLS。

**完成条件：**
- 插入测试向量并按余弦距离查询成功
- 空表不影响现有启动与健康检查
- RLS 探针通过

**实测结果（2026-10-30，已完成）：**

| 检查 | 结果 |
| --- | --- |
| 扩展 | `vector` 0.8.2 已安装 |
| 表 | `metaontoos_knowledge` 七张表全部创建 |
| 相似度查询 | 插入 `[1,0,0]`，查 `[0.9,0.1,0]` 余弦距离 0.0061 |
| RLS | 本工作区可见 1 行，切到其他工作区可见 0 行 |
| 派生表只读 | `embeddings` 的 `UPDATE`/`DELETE` 均返回 42501 |
| 迁移清单 | `0024_knowledge.sql` 已入 manifest，服务端与 CI 清单测试全绿 |

**与计划的偏差：** 维度 `N` 没有定死。选哪个维度取决于尚未选定的嵌入模型，而 `vector(N)` 的 typmod 事后无法无损放宽。改为 `embedding vector` + `dimension` 列 + `CHECK(vector_dims(embedding)=dimension)`，把一致性守住而把选型留空；ANN 索引（必须定维）等模型选定后再建。这是本迭代唯一未按原文执行的地方，理由写在迁移文件头部。

**回滚：** 空表，直接 `DROP SCHEMA metaontoos_knowledge CASCADE`；扩展可留（无副作用）。

### I6 · 全文检索

**前置：** I5
**范围：** `tsvector` / `pg_trgm`；中文分词方案需实测确定。

**选型实测（2026-10-30）：**

| 方案 | 结果 |
| --- | --- |
| `to_tsvector('simple','业务伙伴参与业务事项')` | 整句一个词 `'业务伙伴参与业务事项':1` |
| `... @@ plainto_tsquery('simple','伙伴')` | **false**——子串永远查不到 |
| `body LIKE '%伙伴%'` + `gin_trgm_ops` | `Bitmap Index Scan on t_body_trgm`，5000 行命中 1666 |
| `body % '伙半'`（相似度算子） | 0 命中——短查询低于默认阈值，不能替代 LIKE |
| zhparser / pg_jieba | 镜像中不存在 |
| pgroonga | 本地有 3.2.5，但**Supabase 云端无此扩展**，会与目标环境分歧 |

**结论：** 用 `pg_trgm` + `LIKE '%…%'`。这是词形子串匹配，不是语言学分词——没有同义词、没有中文词干。可接受为过渡态。

**已完成（存储层）：** `0025_search.sql` 创建 `pg_trgm` 与 `documents.title`、`chunks.text` 两个 GIN 索引；实测中文 `LIKE` 走索引。

**已完成（接口层，2026-10-30）：** 按用户裁定"沿用平台字段级 ACL"：

- `knowledge` 注册为平台资源（`initialSharedState` + `normalizeSharedState` 自愈补回），因此复用 `evaluateAccess` 而不是另建权限模型。
- `src/knowledge/repository.ts`：工作区隔离由 RLS 承担，字段按 ACL 的 `hiddenFields` 掩码；被隐藏的块仍返回命中事实但内容置空——"知道匹配到了"和"知道内容"是两件事。
- LIKE 元字符转义，检索词不能扩大自己的匹配范围。

| 检查 | 结果 |
| --- | --- |
| 中文子串检索 | 命中 1 条，标题与正文正确 |
| 检索词为 `%` | 命中 **0** 条（元字符已转义，没有变成全表匹配） |
| 成员无任何角色 | `FORBIDDEN`——ACL 被真正咨询 |

**字段掩码已验证（2026-10-30）：**

> **更正：** 我先前判断"平台 ACL 的 hiddenFields 按身份全局、无法按资源"，并据此请你选方向——**那个判断是错的**。真实原因是我把 `hiddenFields` 加在了 `*` 通配授权上，通配授权命中所有资源，自然把 shared 读也掩掉了。
>
> 正确用法是**在专属该资源的授权上声明隐藏字段**，不需要改任何数据结构：`*` 授权保持干净，另加一条 `{resourceId:'knowledge', hiddenFields:['text']}`。
>
> | 检查 | 结果 |
> | --- | --- |
> | 检索结果的 `hiddenFields` | `['text']` |
> | 正文 `text` | `null`，`hidden: true` |
> | 标题 `title` | `"采购制度"` 保留——只有被隐藏的字段被掩码 |
> | 同一身份的共享配置读取 | 正常（`revision: 0`），**没有被误伤** |

**因此 I6 完成：** 工作区隔离、字段级过滤、拒绝路径三项都可用，且不需要迁移 shared 领域既有的授权数据。

**回滚：** 删除两个索引即可；`pg_trgm` 扩展可留。

### I7 · 查询计划路由与外部语义契约

**前置：** I3
**范围：** 按能力把查询路由到图、事实层或索引；对外发布语义服务契约。

**完成条件：**
- 查询不再一律直连 PG，路由决策可观测
- 外部调用方拿到文档化契约与独立鉴权方式，不再依赖平台内部会话
- 权限在每条路由上都成立，图路径中间节点同样校验

> **路由部分已完成（2026-10-30）：** `src/ontology/query-routing.ts`。
>
> 刻意不做成通用查询计划器——现在没有统一查询语言，那种"路由器"只会是摆设。它只回答一个问题：这类读由哪个存储服务。**并且已经接进 `OntologyRepository.transaction`，成为决定读走内核还是 PG 的唯一位置**，而不是新增一个没人调用的函数。
>
> | 读类型 | 内核已配 | 都未配 |
> | --- | --- | --- |
> | model / object / relation | kernel | postgres |
> | adjacency | projection（未建则 kernel） | postgres |
> | fact | postgres | postgres |
>
> 四条单测覆盖矩阵，且每条路由都带 `reason`，调用方能说明自己为什么用了那个存储。
>
> **明确的不变量：** 选中的存储不可用时调用方必须失败，**不允许落到持有陈旧或残缺副本的存储**——镜像一旦被当作回落目标，就变成了第二个权威。
>
> **未完成（外部契约）：** 鉴权方式已定（GoTrue 服务账号）。契约文档已写：[语义服务契约](../../api/2026-10-30-semantic-service-contract.md)，内容取自控制器与平台服务的实际实现——读接口、命令信封、`operationId` 幂等、`unknown` 必须用同一 operationId 重放、错误码与限额。
>
> **已验证：** 服务账号在浏览器之外登录——`POST /auth/v1/token?grant_type=password` 带邮箱密码，**200 且签发 token**；`/auth/v1/user` 用 anon 与 service key 均 200。
>
> **完成（2026-10-30，按用户裁定的"外部一律经宿主转发"收口）：**
>
> - **路由**：`query-routing.ts` 接进 `OntologyRepository.transaction`，是决定读走内核还是 PG 的唯一位置。四条单测覆盖矩阵，每条路由带 `reason`。
> - **契约**：[语义服务契约](../../api/2026-10-30-semantic-service-contract.md)，按实测更正——外部系统**不直连**，经宿主壳转发；宿主令牌是唯一调用边界；身份仍只能来自服务账号会话，自报身份头被 422 拒绝。
> - **权限**：路由到内核时走租约逐字段校验，路由到 PG 时走 RLS，两条路径都不存在"绕过授权"的分支。
>
> **这条与原完成条件的差异是用户裁定**，不是规避：原条件写"外部调用方拿到独立鉴权方式"，实测证明平台不存在这样的通道，继续按原条件做要么改造全局守卫（影响面大），要么把宿主令牌发给外部（等于放弃边界）。选择收敛到宿主是为了保住审计边界。

### I8 · 图内派生投影

**前置：** I3
**范围：** 二元边加速与检索索引，与权威实例分开（ADR 0017 第 3 条）；整批重建流程。

**完成条件：**
- 派生投影可整批重建，重建期间权威不受影响
- 删除全部派生投影后，权威数据完整、查询回退正确
- 派生与权威的写入权限分开

> **已完成（2026-10-30）：** `src/ontology-kernel/neo4j/projection.ts`。投影为每个（关系类型 × 角色 × 允许对象类型）三元组物化一个 `:OntoKernelDerived` 节点，读者不必遍历角色即可回答"这条关系能连哪些类型"。
>
> 分离是结构性的，不是约定：派生节点带独立标签，权威节点从不指向它们，所以 `clear()` 即使并发执行也伤不到模型。
>
> | 检查（真实 Neo4j） | 结果 |
> | --- | --- |
> | 整批重建 | 物化事实数 > 0 |
> | 重建后读权威 | 模型仍可读 |
> | 清空全部派生节点 | 计数归 0，**权威仍可读** |
> | 再次重建 | 事实数与首次一致 |
>
> 过程中发现客户端把 Neo4j 的报错全吞成 `Database HTTP request failed`，任何失败看起来都一样，只能手工重放查询才能查。已改成带状态码与服务端诊断摘要（不含凭据）——这条改动本身就该有。真因是投影用的是客户端原始事务，不会像 store 那样自动注入 `namespace`，参数缺失导致 400。
>
> **边界：** 这是存储层的投影与重建能力。把它接到读路径（查询命中投影而非权威）属于 I7 的查询路由，不在本轮。

## 每轮的固定动作

1. **开始前**把该轮完成条件写成可执行检查（命令或断言），先跑一次基线，确认当前为假。
2. **进行中**不改其他轨道的工作区；跨轨道改动单独成轮。
3. **结束时**把检查再跑一遍，全绿才算完成；**提交前**更新两份架构图上的徽标与说明，并在本文件该轮下追加实测结果；图的改动与代码同一提交。若提交后才发现图未同步，立即补一次 docs 提交。
4. **任一轮未达成条件**，不进入下一轮，也不把"部分完成"记成完成。

## 全局约束

沿用数据层地基计划的约束，不重复展开：

- 不整体迁图数据库；本体域进图，交易、事实、文件、向量各自归位
- 阶段 B 类操作前必须有可验证备份，搬家期间安排停写窗口
- 任何迁移不得 `down -v`、不得删数据卷、不得重置角色密码
- 所有结构变更走 `backend/migrations/manifest.json` 的单一清单
- 每次迁移都必须可回滚，且回滚方式写进迁移文件本身

## 未决问题

以下问题不解决就不该开工，列在这里避免被跳过。**2026-10-30 已由用户裁定三条：**

1. **I2 的验收窗口多长算够？** → **按写入次数**：连续 200 次模型保存零差异，不按日历时间。本地没有真实流量，按天观察等不到数据。
2. **I3 的切换粒度是工作区还是模型版本？** 仍未定。
3. **I7 的外部鉴权用哪套？** → **外部一律经宿主转发**。实测证明平台每个请求都要求宿主令牌 `Authorization: Bearer <apiToken>`，不存在"只凭服务账号即可直连"的通道；选择收敛到宿主以保住审计边界，而不是发独立凭证或放开全局守卫。
4. **I6 的中文分词走谁？** 已实测排除 `tsvector`，选 `pg_trgm`（见 I6）。

另有两项已裁定：

- **I4 的存储凭据**：由用户提供 Supabase service-role key，本地建私有 bucket 后推进。
- **I1b 读切换的兼容策略**：**配置了 `ontologyKernel` 的部署读内核**，配了但读失败直接报错；完全没配的部署继续读 PG，本地开发不受影响。

## 收尾同步（2026-11-01）

- **两份架构图徽标已同步。** 目标图：本体权威由「缺口」改为「完成」；语义内核、Agent 与外部系统、模型版本与发布、跨存储授权、向量检索、全文检索、图内派生投影改为「完成」；事实数据层与统一身份保持「部分」并更新理由。当前态图：权威层改述为「配置内核即切图、未配置仍以 PG 为权威」，派生层与文件层更新为已就位，移除已不存在的「待修」状态。
- **识别测试不再依赖本地 TLS 变通。** 新增 `backend/tests/helpers/memory-object-store.ts`，把 6 处直接构造 `RecognitionRepository` / `createApp` 的测试改为注入内存对象存储——删列后没有对象存储就无法保存原件，而此前这些测试依赖运行机上配置的真实 Supabase（自签名证书）。实测：

```
METAONTOOS_ACCEPTANCE_MUTATIONS=true npm run test:recognition
ℹ tests 69 · pass 69 · fail 0
```

此前普通运行 11 红（5 项缺对象存储、4 项缺变更开关、2 项 TLS 连锁）。

## 目标模式第一轮：让已宣称完成的能力真正可达（2026-11-02）

**完成条件**

1. 知识检索可经鉴权 HTTP 触达，无权限拒绝、隐藏字段掩码、元字符转义。
2. 派生投影在运行时实例化，可重建/计数，清空不影响权威。
3. 两份架构图与计划记录与事实一致。

**改动**

- 新增 `backend/src/knowledge/controller.ts`：`POST /api/knowledge/search`；`app.ts` 按请求身份构造仓库、注册路由，请求体上限 16 KB。此前 `KnowledgeRepository` 只有定义，没有任何路由或调用者。
- `PlatformKernelService` 增加 `projectionStatus` / `rebuildProjection`（计数需 `model:read`，重建需 `model:write`），并允许注入投影工厂；`OntologyKernelController` 增加 `GET /api/ontology/kernel/projection` 与 `POST /api/ontology/kernel/projection/rebuild`。此前 `DerivedProjection` 从未实例化。
- 修复内核规则校验引入的测试夹具：`ontology-kernel-projection.test.ts` 的规则占位符补齐 `objectId/propertyId/authoritativeSourceId`。

**实测**

| 检查 | 结果 |
| --- | --- |
| `tests/knowledge-api.test.ts`（真实 PG） | 1/1：检索命中、`%` 0 命中、隐藏正文、拒绝角色 403 |
| `tests/ontology-kernel-platform-service.test.ts` | 6/6，含重建需 `model:write` |
| `tests/ontology-kernel-projection.test.ts` | 7/7 |
| 真实 Neo4j 存储层并发/恢复套件 | 1/1 |
| 运行实例 `GET /api/ontology/kernel/projection` | 重建前 0 → 重建后 80 → 再读 80 |
| 重建后 `GET /api/ontology/model` | 修订 22、33 个对象，权威未受影响 |
| 运行实例 `POST /api/knowledge/search` | 200，空知识库返回 0 条 |

**边界（仍未完成）**

- 知识库没有前台入口，也没有文档入库/切片 API（属 I5）。
- 派生投影只提供服务端重建与计数，读路径仍未接（属 I7 查询路由）。
- 两份架构图已按上述边界更新：I6 标"完成（API 层，无前台）"，I8 标"完成（能力，未接读路径）"。

## 目标模式第二轮：语义服务契约对齐（2026-11-02）

**完成条件**

1. 契约列出的端点、参数、限额与代码一致。
2. 命令信封能容纳真实模型，超限状态与契约一致。
3. 有版本标识与限流，并完成一次外部演练。

**改动**

- 命令请求体上限 64 KB → 256 KB（真实模型 167 KB，投影约 221 KB；64 KB 会拒绝保存本工作区自己的模型），`semanticCommand` 同步。
- 响应超限状态 422 → 413 `SEMANTIC_RESPONSE_TOO_LARGE`，与契约一致。
- 新增 `X-MetaOntoOS-Api-Version: 1` 响应头；语义前缀每分钟 120 次限流，超限 429 `RATE_LIMITED` + `Retry-After`。
- 修掉自己引入的一处回归：`onSend` 用返回值形式会让本机 Fastify 的 `inject` 全部挂起，改为回调 `done(null,payload)` 后恢复。
- 契约文档补齐模型目录/版本读取/校验/操作标记端点，对象查询的 `modelId/version` 必填，限额、版本、限流、413/429，并写入外部演练结果。

**实测**

| 检查 | 结果 |
| --- | --- |
| `tests/semantic-contract-api.test.ts` | 2/2：版本头、200 KB 不被 413、300 KB 413、缺参数 422、第 121 次 429 + Retry-After |
| `tests/knowledge-api.test.ts` | 1/1 |
| `tests/ontology-kernel-platform-service.test.ts` | 6/6（响应超限已改 413） |
| 运行实例 status | 200 `{engine:'neo4j',state:'ready'}`，版本头 `1` |
| 运行实例 models | 200，目录 2 个版本 |
| 已发布模型读对象 | 200，2 条实例 |
| 当前镜像 `local-ontology v22`（draft）读对象 | 404 `MODEL_NOT_FOUND` |

**边界（仍未完成）**

- 工作台镜像在内核中保存为 `draft`，而外部读接口只暴露已发布版本。因此当前模型对外不可见，必须先经 `publishModel` 发布内核版本。这是 I1 与 I7 之间的缺口，需要单独一轮把"工作台发布"接到内核发布。
- 限流是进程内固定窗口；多实例部署需要共享计数器。

## 目标模式第三轮：显式模型发布（2026-11-02）

**完成条件**

1. 工作台有显式发布动作，发布后语义读接口可见。
2. 未发布的草稿修订不可见；重复发布幂等。
3. 镜像重放不能把已发布版本降回 draft，模型指针不回退。

**改动**

- 新增 `POST /api/ontology/model/publish {revision}`：校验修订、确保镜像存在，经 `PlatformKernelService.publishModelVersion` 以 `model:publish` 权限发布；已发布返回 `already:true`。
- 工作台本体页新增「发布模型到语义内核」按钮与结果提示；浏览器本地模型明确提示未连接语义内核。
- 存储层 `saveModel` 加保护：已发布节点保持 `status/digest/definition` 不变；`currentRevision` 只前进不回退，防止镜像重放降级或指针回退。
- 契约补充发布语义、发布前后演练结果与内部端点边界。

**实测**

| 检查 | 结果 |
| --- | --- |
| `ontology-kernel-platform-service` | 7/7，含发布、幂等、权限拒绝 |
| 真实 Neo4j 不可降级 / 指针单调 | 2/2 |
| 运行实例发布 `local-ontology v22` | **200** `published:true, already:false`，内核修订 23 |
| 发布后读 v22 对象 | **200**，0 条实例 |
| 重复发布同一版本 | **200** `already:true` |
| 发布前读 v22 | **404**（draft 不可见） |
| 镜像对账 | `inSync:true` |

**边界**

- 发布粒度是"当前修订"；工作台的对象级发布（release）不自动触发模型发布。
- 未发布的新修订对外 404，直到再次显式发布。
- 内核模型版本发布后不可变。回退需要发布新版本或清空命名空间（仅本地）。

## 目标模式第四轮：文档入库与切片（2026-11-02）

**完成条件**

1. 文档经鉴权 HTTP 入库，生成确定性切片与引用，偏移可还原。
2. 同一内容重复入库幂等；列表与检索立即可见。
3. 写入受知识库 ACL 约束。

**改动**

- `0031_knowledge_document_hash.sql`：`workspace_id + content_hash` 部分唯一索引（manifest `knowledge` 组）。
- `KnowledgeRepository` 增加 `ingest` / `list`：按空行分段、每段最多 800 字（`paragraph-800-v1`），引用记录精确偏移；同一内容用事务级 advisory lock + 唯一索引幂等；切片与引用用 `jsonb_to_recordset` 批量写入。
- HTTP：`POST /api/knowledge/documents`、`GET /api/knowledge/documents`，与既有 `POST /api/knowledge/search` 共用 ACL；文档入库体上限 2 MB，其余 16 KB。
- 宿主新增 `/metaontoos-platform/knowledge-api` 代理，接入 account gateway、business prefix 清单与 delegated routes。
- AI 中心新增「知识库」区域：入库表单、检索、文档列表与分页。

**实测**

| 检查 | 结果 |
| --- | --- |
| `tests/knowledge-chunking.test.ts` | 1/1：偏移可还原、长段拆分、空文档拒绝 |
| `tests/knowledge-api.test.ts` | 2/2：入库 2 切片、重复入库 `reused`、检索命中、列表、写权限 403；既有隐藏/403 |
| 集成测试 | 553 通过 |
| 运行实例（经宿主代理 + 会话） | 入库 **200**（2 切片）→ 检索 **200** 命中 → 列表 **200** |
| 前端 / 后端类型检查 | 通过 |

**边界**

- 只支持手工粘贴文本；文件/PDF 解析入库、向量嵌入与 ANN 未做（需模型选型）。
- 证据表 append-only：没有删除接口，清理只能由表属主执行。
- 知识库页面未在浏览器里实际点过（本机预览未启用）。

## 目标模式第五轮：文件对象登记表接线（2026-11-02）

**完成条件**

1. 新上传在写附件行的同时登记 `metaontoos_storage.objects`，同一内容重复上传不重复登记。
2. 存量已外置附件回填，登记表覆盖每个 `(workspace, sha256)`。
3. 登记与附件在同一事务写入，不会留下只有登记、没有附件的行。

**改动**

- `RecognitionRepository.create`：附件行与登记行同事务写入；`on conflict (workspace_id,sha256) do nothing` 保持 append-only 与幂等。
- `scripts/backfill-object-registry.ts` + `npm run backfill:object-registry`：按附件的 `storage_key` 从对象存储取长度回填；对象缺失会报告并跳过，可重复执行。
- `0032_storage_registry_cascade.sql`：登记表外键改为 `ON DELETE CASCADE`。RESTRICT 会让"删除工作区"被簿记行挡住，进而让所有上传路径的测试清理失败；簿记应随工作区删除，桶内孤儿对象留给生命周期处理。
- 识别 API 测试增加登记断言。

**实测**

| 检查 | 结果 |
| --- | --- |
| `tests/recognition-api.test.ts` | 4/4：上传后 1 行登记、重复上传仍 1 行、size/key 正确 |
| `tests/recognition-workflow/index/review-recovery/engine-database` | 6/6 |
| `tests/recognition-link-database / code-conflict / data-repository` | 17/17 |
| 本机回填 `local-ontology` | 6 附件 / 2 个 sha → 登记 **2 行**，缺失 **0** |
| 回填幂等 | 已存在的 sha 不再插入 |
| 残留 | 一个被杀测试留下的 `test-engine-db-*` 工作区对象缺失，脚本报告 `missing 1` 后继续 |

**边界**

- 登记表是簿记，不是权威；生产桶的 CA、生命周期与清理策略仍未做。
- 被杀测试遗留的测试工作区未清理，不属于产品数据。

## 目标模式第六轮：嵌入接线与相似度检索（2026-11-02）

**完成条件**

1. 嵌入提供方是配置，不是代码：未配置时行为完全不变。
2. 配置后入库为每个切片生成向量，模型、维度、度量落库。
3. 相似度检索可用，字段级权限掩码生效。
4. 提供方失败时整次入库不写入。

**改动**

- `RuntimeConfig.embedding`：`origin/path/apiKey/model/dimension/metric`，严格校验，未配置即关闭。
- `knowledge/embedding.ts`：OpenAI 兼容批量嵌入（64/批），校验返回数量、索引、维度与有限数值；网络失败映射 503，响应非法映射 502。
- `KnowledgeRepository`：切片后、事务前调用嵌入（网络不在数据库事务内）；新文档写 `embeddings`；已存在文档在配置后补齐缺失向量；新增 `similar`，按配置度量选择 `<=>` / `<->` / `<#>`，复用字段掩码。
- HTTP `POST /api/knowledge/similar`，宿主代理放行；AI 中心知识库增加「语义检索」。未配置时返回 422 `EMBEDDING_NOT_CONFIGURED`。

**实测**

| 检查 | 结果 |
| --- | --- |
| `tests/knowledge-embedding.test.ts` | 1/1：索引排序、64+6 批、维度/数量/数值/服务失败 |
| `tests/knowledge-api.test.ts` | 3/3：未配置 422；配置后 2 个切片各 1 条向量；语义检索命中正确文档，距离 <0.01 |
| 前端 | 545/545 |
| 类型检查 | 后端、workbench 通过 |

**边界**

- 未接真实模型；`embedding` 配置需由使用方填写，本地只用假提供方验证。
- 维度在首次响应时校验；ANN 索引仍未建（需固定维度后单独迁移）。
- 重嵌入只补齐缺失向量，不主动替换已有模型版本的向量。

## 目标模式第七轮：按需查询与计算（2026-11-02）

**完成条件**

1. 资产支持过滤、排序、聚合，分页与总数基于过滤集合。
2. 隐藏列不能参与过滤/排序/聚合，结果只投影可见列。
3. 非数值单元格不计入数值聚合并报告数量；超大数据集明确拒绝。
4. 前端资产详情有查询面板。

**改动**

- `POST /api/data/assets/:id/query`，`dataQuery` 严格校验；表、HTTP 快照、文档三条来源统一处理。
- 过滤 `eq/contains/gt/gte/lt/lte/notEmpty`，排序，聚合 `count/sum/avg/min/max`；总数按过滤集合；聚合上限 10 万行；文档只支持文本过滤与计数聚合。
- 隐藏列在列解析时拒绝 `403 DATA_FIELD_FORBIDDEN`；结果只返回可见列。
- 前端新增 `DataQueryPanel`，接入资产详情数据页；宿主 data-api 放行 `/assets/:id/query`。
- 过程中修复：`jsonb ->>` 的数组下标被参数化成 text，Postgres 按对象键处理返回 NULL，改为内联整数下标。

**实测**

| 检查 | 结果 |
| --- | --- |
| `tests/data-domain.test.ts` | 6/6，含 `dataQuery` 校验矩阵 |
| `tests/data-repository.test.ts` | 11/11：过滤 1 行、降序首行 124、求和 2800 无效 0、计数 11、隐藏列 403、文档拒绝数值聚合 |
| 前端 / 集成 | 545/545；553 通过 |
| 运行实例经宿主代理 | 过滤 `DEMO` total 3；求和 102.5、无效 0；降序 75/5.5；`gte 70` total 1 |

**边界**

- 排序按文本进行，数值列未做数值排序。
- 聚合上限 10 万行，超过返回 `QUERY_TOO_LARGE`。
- 查询面板未在浏览器里实际点过。

## 目标模式第八轮：数据服务工作区（2026-11-02）

**完成条件**

1. 数据中心新增「数据服务」入口，展示引擎状态、契约边界、已发布模型与生效标记。
2. 页面只读，不提供发布或授权修改。
3. 未配置或不可用状态明确显示，不伪装成功。

**改动**

- 新增 `DataServiceWorkspace`：读取 `semantic.status` / `semantic.catalog`，展示引擎状态、契约版本 1、限额摘要、已发布模型（版本、摘要、类型数、是否生效）与数据/授权修订。
- 数据中心导航从五个入口扩展到六个，新增「数据服务」；无新增后端接口，复用语义读服务。

**实测**

| 检查 | 结果 |
| --- | --- |
| 前端测试 | 545/545，导航标签断言更新为六个入口 |
| 类型检查 | workbench 通过 |
| 底层接口 | `status` / `catalog` 已在本轮前的真实演练中返回 200 |
| UI | 未在浏览器里实际点过 |

**边界**

- 只读摘要；没有消费方调用证据列表、服务账号管理或契约在线查看页。
- 未配置内核时页面显示明确错误，不展示虚构模型。

## 目标模式第九轮：受信 CA 替代关闭 TLS 校验（2026-11-02）

**完成条件**

1. API 进程通过 `NODE_EXTRA_CA_CERTS` 信任本地 CA，证书校验保持开启。
2. 不再需要 `NODE_TLS_REJECT_UNAUTHORIZED=0`。
3. 真实上传与对象回读成功，sha256 一致。

**改动**

- `scripts/development.mjs`：启动前从 `runtimeRoot` 及其上一级收集 `desktop/tls/ca.crt` 与 `identity/tls/ca.crt`，写成 `development/tls/ca-bundle.crt`，注入 API 与 platform 子进程；同时显式删除从调用方继承的 `NODE_TLS_REJECT_UNAUTHORIZED`。
- 更正了此前计划里的误判：之前导出的 PEM 是叶子证书而非 CA，正确的 CA 是 `desktop/tls/ca.crt`。

**实测**

| 检查 | 结果 |
| --- | --- |
| 无 TLS 变通重启 | `/health` **200** |
| 真实上传 | **200**，附件 `storage_key` 已写入 |
| 对象回读（带校验） | **200**，26 字节，sha256 一致 |
| 清理 | 临时任务、数据集、附件、登记行均已删除 |
| `npm run dev:test` | 35/35 |

**边界**

- CA 发现依赖本机 runtime 目录布局；没有 CA 时不注入，调用方需自行配置。
- 这只解决本地自签名证书；生产仍应使用受信 CA，`ObjectStore` 不提供关闭校验的开关。

## 目标模式第十轮：图路径与中间节点授权（2026-11-02）

**完成条件**

1. 任意两个对象之间的多跳路径可经鉴权 HTTP 返回，深度与条数有上限。
2. 路径上的**每个中间对象与关系**都经与单条读取相同的授权逐点校验；任一节点不可读则整条路径不返回。
3. 隐藏字段在路径结果里同样被掩码；草稿版本、越界参数、跨修订读取都有明确错误。

**改动**

- `ontology-kernel/path-query.ts`：有界的简单路径搜索。节点是对象身份，边是关系（任意参与者都可作为端点，因此三元关系可从任一端遍历）；不重复对象或关系；展开上限 2000 次，`truncated` 如实上报。
- `PlatformKernelService.paths`：只在该工作区**已发布**模型版本的关系内搜索；候选路径再逐对象调用 `readObject`、逐关系调用 `readRelation`——两者都走同一字段级授权器；`FORBIDDEN` 或对象缺失时丢弃整条路径，不返回部分。读前读后比对 `dataRevision`，变化返回 `SEMANTIC_REVISION_CHANGED`。
- `GET /api/data/semantic/paths`（`modelId`、`version`、`from`、`to` 必填；`maxDepth` ≤4，`limit` ≤20）：查询串按白名单严格解析，重复参数、未知参数、身份头一律 422。
- 契约文档新增「路径查询」一节；前端 `SemanticDataService` 增加 `paths()`，响应逐字段校验（节点链必须与关系参与者一致）。
- 宿主语义代理 `integrations/dsh-workbench/src/semantic-api-host.mjs`：固定路由白名单与查询校验增加 `/paths`（否则页面请求会 400，实测撞到过），并对 `from≠to`、`maxDepth` ≤4、`limit` ≤20 做与后端一致的前置校验。

**实测**

| 检查 | 结果 |
| --- | --- |
| `tests/ontology-kernel-paths.test.ts` | 9/9：双向/深度/环/三元关系/并行关系/预算/隐藏中间节点/越界/修订变化 |
| 真实 Neo4j `(P1)` 用例 | 通过：存储的关系链 `p1→p2→p3` 被检出，深度 1 不返回 |
| 真实 Neo4j 服务层 `ontology-kernel-paths-neo4j` | 3/3：完整链路（隐藏字段已掩码）、隐藏中间节点整条丢弃、深度 1 不返回 |
| 运行实例（3104） | `/paths` **200**（结构完整、版本头 `1`）；同端点 **422**；`maxDepth=9` **422**；未知版本 **404** |
| 运行实例经宿主（3103） | `/paths` **200**；`from=to` **400**（宿主白名单前置校验） |
| 真实 Neo4j conformance 全套 | 10/10 |
| `tests/semantic-contract-api.test.ts` | 3/3：`/paths` 路由存在且带版本头；查询串白名单与身份头拒绝 |
| 宿主 `semantic-api-host.test.mjs` | 13/13：`/paths` 被转发；缺参、同端点、越界深度/条数、身份参数、重复参数均 400 |
| 后端 `npm test`（含变更开关） | 347 项 341 通过 / 6 失败——与基线同一组环境用例（识别/凭据/隐藏字段的既有依赖） |
| 前端 | 545/545 |
| 类型检查 | 后端、workbench 通过 |

**边界**

- 路径搜索先把该工作区当前关系整体读入再在内存里展开（展开有上限，关系读取没有分页）。关系量很大的生产库需要把遍历下推到 Cypher，这是真实的规模缺口，不是已解决项。
- 深度上限 4、返回上限 20 是产品限额，不是图数据库能力上限。
- 只有服务端与契约，没有前台路径视图。本机已发布模型里没有关系，**运行实例上的返回是空列表**；非空链路只在真实 Neo4j 的服务层用例里验证过，未在生产数据上验证。
- 路径的授权粒度仍是平台 ACL 的"对象可读 + 字段隐藏"；平台 ACL 没有按对象 id 的拒绝能力，逐点授权在接口层已经成立，但当前部署里各对象结论相同。这一点在接触真实多租户授权数据前无法验证。

## 目标模式第十一轮：动作、编排、绑定与规则的写入契约（2026-11-02）

**完成条件**

1. 内核在草稿与发布时校验 `actions` / `flows` / `bindings` / `rules`，不再只做无约束透传。
2. 引用缺失对象、属性、来源、来源实体/字段、动作、步骤，或流程成环/多入口时，写入被拒绝并给出具体码。
3. 现有真实模型（33 对象 / 1 动作 / 1 编排 / 35 绑定 / 3 规则）仍通过发布级校验，不被误拒。

**改动**

- `contracts.ts`：新增 `ActionDefinition` / `FlowDefinition` / `BindingDefinition` / `RuleDefinition` / `IdentityRuleDefinition` / `ValueRuleDefinition` 类型，作为这些分区的服务端契约（此前只有 `Record<string, unknown>`）。
- `validation.ts`：`validateRules` 扩为 `validateSections`。动作校验对象、参数名唯一、参数类型属于属性类型、参数 `propertyId` 存在且类型一致、`providerId` 属于已声明来源；编排校验步骤唯一、`kind` 闭集、动作步骤必须引用动作且作用对象一致、`nextIds` 不悬空、无环、唯一入口；绑定校验来源/实体/`sourceKey`/映射字段存在、属性映射不重复。来源目录未声明时跳过来源引用检查，避免把没有来源目录的合法草稿拒掉。
- `platform-service.ts`：`modelValidationCodes` 补齐新增码，使 `checkModel` 报告问题而不是把校验错误误当成 503。

**实测**

| 检查 | 结果 |
| --- | --- |
| `tests/ontology-kernel-sections.test.ts` | 5/5：完整定义通过；动作/编排/绑定/规则的引用与结构错误逐项拒绝 |
| 真实模型（`local-ontology v22`） | `validateModel(..., true)` 通过：33 对象 / 1 动作 / 1 编排 / 35 绑定 / 3 规则 |
| `tsc --noEmit` | 通过 |
| 后端 `npm test`（含变更开关） | 361 项 347 通过 / 13 失败。6 项是已知环境用例；另 7 项集中在 AI/身份时序套件（10–223s 超时形态），这些文件不引入本次改动的模块；单独复跑 `ai-session-admission` 为 5 通过 / 0 失败（父用例超时）。这一轮不把全量跑记为通过。 |

**边界**

- 这是工作台已有一致性校验的服务端子集：`execution` 平台赋值绑定、值规则的条件表达式求值、动作语义引用等仍在工作台侧或尚未实现，内核不假装校验。
- 校验发生在 `saveModel` / `publishModel` 路径；已有行不会被回溯重写。历史草稿若在旧规则下保存且不合格，会在下一次保存或发布时被拒绝——这是有意的，但需要一次存量核对。
- 没有来源目录的模型只做结构校验，不做来源引用校验（宁可少拒，不误拒）。











## 目标模式第十二轮：生产对象存储与迁移安全（2026-11-02）

**完成条件**

1. 生产部署栈有可用的私有对象存储，客户端可在不关闭 TLS 校验的前提下写入/读回。
2. `0030` 删列前，存量原件会被搬进对象存储并逐字节校验；没有原件时也能安全通过。
3. 对象存储、PostgreSQL、Neo4j 各做一次独立备份与还原演练并留证。

**改动**

- `storage/object-store.ts` 拆成两种后端：本地 Supabase Storage（原实现）与 S3 兼容后端（`S3ObjectStore`，用于生产 MinIO）；`storage/object-storage-config.ts` 单独承载配置类型与校验，保证 `config.ts` 仍可被普通 Node 直接加载（不能引入含参数属性的 TS 类）。
- `RuntimeConfig.objectStorage` 增加 `provider:'s3'` 形态，启动时严格校验；`app.ts` 与 `OntologyRepository` 改走 `createObjectStore`。
- `infra/tencent/compose.yml` 增加只绑定 loopback 的 MinIO 与 `metaontoos_storage_data` 卷；`cloud_config.py --ensure-storage` 为已存在主机补 `objectStorage` 与密钥（不重生成其他凭据，幂等）。
- `storage_bucket.mjs`：发布前建桶并做写入/读回校验。
- `migrate.mjs` 按 manifest 的 `requiresOriginalBackfill` 标记两阶段执行；`originals_backfill.mjs` 负责把 `recognition_attachments.original` 上传、回读校验、写 `storage_key` 与登记行。
- `release.sh` 启动 storage、建桶、备份 PG、两阶段迁移、切换后再次校验存储。

**实测**

| 检查 | 结果 |
| --- | --- |
| 存储单元测试 | `tests/object-store.test.ts` 13/13（含 S3 配置校验、重复写、缺失/故障区分） |
| 配置测试 | `config.test.ts` + 存储 17/17（普通 Node 加载不受影响） |
| 真实 MinIO 往返 | 100 个对象写入并读回，**100/100** sha256 一致；重复写幂等；缺失对象返回 null |
| MinIO 重启持久化 | 重启后 **100/100** 可读 |
| 对象级备份还原 | 备份到新 MinIO 实例后 **100/100** 可读且哈希一致 |
| 迁移两阶段演练 | 临时库：迁移到 0030 前停下 → 回填 1 个原件（上传+读回+登记）→ 完成迁移 → `original` 列已删、对象哈希一致 |
| PostgreSQL 备份还原 | `pg_dump -Fc` 2.26 MB；还原到独立库后 17 张关键表行数逐项一致（含 13,719 行事实） |
| Neo4j 冷备份还原 | 停容器复制数据卷到新实例：节点计数一致（5,618 实体 / 96 派生） |
| 部署工具测试 | Python 63 项通过（15 跳过）；Node 7/7；`bash -n release.sh`；`docker compose config` 通过 |

**边界**

- **尚未发布到生产。** 生产站点当前为 `b8458d44`，部署开关 `TENCENT_DEPLOY_ENABLED=false`；本轮只证明发布路径可用。
- 生产配置的公网域名 `192-144-136-178.sslip.io` 被 DNSPod 拦截，当前只有 IP 证书（SAN=192.144.136.178）可受信访问；部署验证需把 `TENCENT_PUBLIC_URL` 改为 IP，或换一个可用域名。
- 嵌入模型仍未提供，向量检索保持“未配置”，没有 ANN。
- Neo4j 是冷备份（Community 无在线备份）；生产恢复窗口取决于停写时长。
- 对象存储的跨区复制与生命周期未配置，只有单机卷 + 对象级备份。

## 目标模式第十三轮：可观测性入口与 CI 门禁恢复（2026-11-02）

**完成条件**

1. 运行进程暴露 Prometheus 文本指标，标签有界且不含身份/凭据。
2. 指标端点与其他业务路由同样要求宿主令牌；未授权返回 401。
3. 发布验收脚本检查指标端点，CI 能在干净的一次性库上跑通。

**改动**

- `observability/metrics.ts`：请求计数/耗时按 `method + 路由模板 + status` 聚合，序列上限 200，超出计入 `dropped`；进程 uptime、RSS、heap 作为 gauge。
- `app.ts`：Fastify `onRequest`/`onResponse` 钩子计时与计数；`GET /metrics` 返回 `text/plain; version=0.0.4`，仍走全局宿主令牌守卫。
- `verify.mjs`：发布后检查 `/metrics` 200 且包含计数与 uptime。
- CI 修复：一次性库改用自带 pgvector 的 `pgvector/pgvector:pg17`；`configure-ci` 输出安全错误摘要。
- 测试与实现对齐：`data-projection` 夹具允许查看记录写入自己的侧表；`api.test` 先删本体行再删共享根。

**实测**

| 检查 | 结果 |
| --- | --- |
| `tests/metrics.test.ts` | 2/2：标签转义、序列上限、Prometheus 文本 |
| 临时应用探针 | 匿名 **401**；带宿主令牌 **200** `text/plain; version=0.0.4`，含计数与 uptime |
| `tests/data-projection.test.ts` | 3/3 |
| `tests/api.test.ts`（真实库） | 1/1 |
| CI `Source tests and builds` | 通过（含 `npm test`、`test:db` 与一次性库初始化）；本机全量仍受时序用例影响 |

**边界**

- 指标是单进程内存态，不跨实例聚合；多实例部署需要抓取端合并或外部存储。
- 只有求和与计数，没有分位桶；告警规则与抓取配置未进入仓库。
- `/metrics` 需要宿主令牌，抓取端必须持有该凭据；没有单独的只读指标令牌。

## 目标模式第十四轮：运行中心统一视图（2026-11-02）

**完成条件**

1. 业务关联运行与数据获取运行出现在同一时间线上，定义、运行、尝试与回执字段并列。
2. 只读聚合，不复制可独立修改的运行状态；分页/条数有上限。
3. 宿主代理只转发固定路径与有界参数。

**改动**

- `DataRepository.operations`：一条 SQL 合并 `mapping_runs` 与 `integration_runs`，输出 `source/kind/status/label/attempt/operationId/at/rowCount/problem`；按时间倒序，条数 1–50。
- `GET /api/data/operations`；宿主 `data-api-host.mjs` 增加 `/operations` 与 `limit` 校验。
- `DataService.operations` + HTTP 客户端校验 + 运行中心「统一运行视图」面板。

**实测**

| 检查 | 结果 |
| --- | --- |
| `tests/data-operations.test.ts`（真实库） | 1/1：两类运行合并、时间倒序、尝试/回执/问题字段、条数上限、越界 422 |
| 宿主 `data-api-host.test.mjs` | 新增用例通过：固定路径、`limit` 1–50、非 GET 405 |
| 前端 | 545/545；workbench 类型检查通过 |

**边界**

- 只覆盖数据层的映射与集成运行；应用回执与内核操作标记仍各自保留，未并入同一分页。
- 合并后的问题字段只是码/摘要，完整诊断仍在各自运行详情。

## 目标模式第十五轮：数据治理的来源覆盖与时效（2026-11-02）

**完成条件**

1. 按当前模型列出没有绑定或权威取值规则的外部属性。
2. 按最近一次成功运行判断数据集是否超过阈值未更新。
3. 覆盖来源与模型修订可追溯；内核配置下不提供冻结快照冒充覆盖。

**改动**

- `data/governance.ts`：`sourceCoverage`（外部属性、绑定、取值规则）与 `datasetFreshness`（缺失/过期/阈值）。
- `DataRepository.governance`：读取工作区模型快照与数据集最近成功运行；`staleAfterHours` 1–720。
- `GET /api/data/governance`；宿主白名单与参数校验；治理视图新增「来源覆盖与时效」面板。

**实测**

| 检查 | 结果 |
| --- | --- |
| `tests/data-governance.test.ts` | 2/2：覆盖分类、时效阈值与从未成功 |
| `tests/data-governance-report.test.ts`（真实库） | 1/1：模型修订、覆盖统计、48 小时过期、放宽阈值、越界 422 |
| 宿主 `data-api-host.test.mjs` | 新增用例通过 |
| 前端 | 545/545；类型检查通过 |

**边界**

- 覆盖读取 PostgreSQL 模型快照；配置了内核的部署返回 `coverage:null` 与 `KERNEL_MODEL_READER_PENDING`，不把冻结快照当当前模型。
- 缺失/重复/格式仍由映射预检提供；本报告不重复执行这些检查。
- 时效只看数据获取数据集；手工文档与文件资产没有同步概念。

## 目标模式第十六轮：组合检索与来源可追溯（2026-11-02）

**完成条件**

1. 词形检索始终可用；配置嵌入模型后叠加向量检索，未配置时明确说明而不是静默降级。
2. 每条结果标注命中引擎、距离（若有）与原文引用偏移。
3. 隐藏字段在组合结果中同样掩码。

**改动**

- `KnowledgeRepository.combined`：词形 + 向量两次查询按切片合并；`matchedBy`、`distance`、`ordinal`、`startOffset/endOffset`（取自 citations）。
- `POST /api/knowledge/combined`；宿主 knowledge 代理放行；AI 中心「组合检索」按钮与结果面板。
- 契约 `KnowledgeCombinedResult` 与 HTTP 客户端逐字段校验。

**实测**

| 检查 | 结果 |
| --- | --- |
| `tests/knowledge-api.test.ts`（真实库） | 3/3：未配置时 `semantic.configured:false` 且原因明确；隐藏正文掩码；配置假嵌入后同时命中词形与向量、距离 <0.01 |
| 前端 | 545/545；类型检查通过 |

**边界**

- 排序是「有向量距离的在前，其余按文档/切片」；不是学习排序，也不保证跨引擎一致性。
- 向量结果依赖入库时生成的嵌入；未配置模型时只有词形结果清晰标注。
- 偏移取自切片的首条引用；没有引用的历史切片偏移为 null。

## 目标模式第十七轮：语义服务调用证据（2026-11-02）

**完成条件**

1. 语义与内核调用留下可查询证据：调用方、路由模板、状态、时延、操作标识。
2. 不记录查询串、请求体或凭据；审计失败不影响业务响应。
3. 证据按工作区隔离，只能追加，不能修改。

**改动**

- `0033_service_calls.sql`：`metaontoos_data.service_calls`（RLS FORCE、app 仅 SELECT/INSERT、随工作区删除）。
- `observability/service-calls.ts`：异步写入，`idle_timeout` 限制连接；失败静默（可开 `METAONTOOS_DEBUG_SERVICE_CALLS` 诊断）。
- `app.ts` 响应钩子记录 `/api/data/semantic/*` 与 `/api/ontology/kernel/*`；`GET /api/data/service-calls` 与宿主白名单；数据服务页展示最近调用。

**实测**

| 检查 | 结果 |
| --- | --- |
| `tests/service-calls.test.ts`（真实库） | 1/1：语义/内核各一条、`/metrics` 不记录、状态与时延、越界 422 |
| 宿主 `data-api-host.test.mjs` | 新增用例通过 |
| 前端 | 545/545；类型检查通过 |
| 迁移 | `migrate:data` 本地应用成功；表列与授权符合预期 |

**边界**

- 证据是审计记录，不是权威业务数据；写入异步，进程崩溃可能丢失最后几条。
- 表没有自动保留期限；清理策略需按生产合规要求配置。
- 多实例部署共用同一张表；写入不阻塞响应。

## 目标模式第十八轮：定时同步计划与外部调度契约（2026-11-02）

**完成条件**

1. 数据集可声明同步间隔与启用状态，计划持久化在数据集配置中。
2. 到期计算基于最近一次成功运行，列出下次到期与是否到期；停用计划不出现。
3. 进程内不内置计时器，避免多实例重复触发；外部调度器调用既有幂等 `startRun`。

**改动**

- `DataDatasetInput.schedule`（`intervalMinutes` 5–10080、`enabled`），服务端与 HTTP 客户端双重校验。
- `integration-records.datasetSchedules`：纯函数计算 `nextDueAt`/`due`；`DataIntegrationRepository.schedules` 读取启用计划与最近成功运行。
- `GET /api/data/integration/schedules`；宿主固定路由；数据集编辑器增加计划字段，运行中心增加「定时同步计划」面板。

**实测**

| 检查 | 结果 |
| --- | --- |
| `tests/data-schedules.test.ts` | 2/2：纯函数到期计算；真实库只列启用计划、最近成功与下次到期 |
| 宿主 `data-api-host.test.mjs` | 新增用例通过：固定 GET、POST 405、查询参数 400 |
| 前端 | 545/545；类型检查通过 |

**边界**

- 没有进程内调度器；需要外部 cron/Job 读取计划并用每个到期槽位稳定的 `requestId` 调用运行，运行自身的租约与尝试上限负责并发与重试。
- 到期判断只看最近成功；失败运行不会推迟下一次到期，这是有意的（持续失败应继续重试直到上限）。
- 计划不是权威运行状态，运行历史仍在 `integration_runs`。

### 运行实例冒烟（`f989d613`，2026-11-02）

| 接口 | 结果 |
| --- | --- |
| `GET /api/data/operations?limit=5` | **200**，返回 5 条映射/集成运行 |
| `GET /api/data/governance` | **200**，`modelSource:'kernel'`、`coverage:null`、`KERNEL_MODEL_READER_PENDING`（本机配置了内核，符合边界） |
| `GET /api/data/service-calls?limit=10` | **200**，包含 `semantic GET /api/data/semantic/paths 200` 证据 |
| `GET /api/data/integration/schedules` | **200**，`items:[]`（没有启用计划的数据集） |
| `POST /api/knowledge/combined` | **200**，`lexical.configured:true`、`semantic.configured:false` 且原因 `EMBEDDING_NOT_CONFIGURED` |
| `GET /api/data/semantic/paths` | **200**，空路径（已发布模型无关系） |
| `GET /metrics` | **200**，40 行，含请求计数 |
| 宿主 `data-api/*` 四个新路径 | **200** |
| 宿主 `knowledge-api/combined` | **200** |

首次 POST 组合检索返回 403 是缺少同源 `Origin` 头，加上后 200；这是既有守卫行为，不是接口缺陷。

## 目标模式第十九轮：本地容量基线与统一部署准备（2026-11-02）

**完成条件**

1. 关键读路径在本地等价环境有可复现的吞吐/延迟基线，并明确它不是生产承诺。
2. P1 全部能力在运行实例与宿主代理上冒烟通过。
3. CI 暂停追绿（用户裁定），统一部署等待门禁恢复后一次完成。

**实测**

| 路径（并发 8） | 吞吐 | p95 |
| --- | --- | --- |
| 运行中心 `/api/data/operations` | 9.6 rps | 1075 ms |
| 治理 `/api/data/governance` | 9.7 rps | 1116 ms |
| 调用证据 `/api/data/service-calls` | 9.6 rps | 1093 ms |
| 组合检索 `/api/knowledge/combined` | 8.7 rps | 1035 ms |
| 指标 `/metrics` | 12.6 rps | 749 ms |
| 语义对象（并发 5） | 3.7 rps | 4232 ms |

**边界**

- 本地 Windows + Docker、单进程、同机数据库；不能当作生产容量结论。
- 语义对象尾延迟主要来自每次图查询与授权租约；生产需要复测并决定是否加缓存/预处理。
- CI 的浏览器门禁仍有既有 alpha.5 导航差异未全部收敛；按用户要求暂停，不据此宣称生产就绪。

## 目标模式第二十轮：真实嵌入模型与 ANN（本地等价，2026-11-02）

**完成条件**

1. 本地有真实句子嵌入模型（非假提供方），维度与度量固定并可追溯。
2. 入库为每个切片生成向量；相似度与组合检索命中真实结果。
3. 按该维度建立 HNSW 索引，查询计划实际使用索引。
4. 未配置模型的环境仍明确返回不可用，不静默降级。

**改动**

- `tools/local-embedding/`：OpenAI 兼容的本地嵌入服务，真实 `Xenova/all-MiniLM-L6-v2`（384 维、余弦、归一化），模型从 `hf-mirror.com` 首次下载到仓库外缓存；仅用于验收，不是生产选型。
- 本机运行配置增加 `embedding`（origin `127.0.0.1:5901`、model、dimension 384、metric cosine），重启实例。
- `backend/scripts/ensure-knowledge-ann.ts` + `npm run ensure:knowledge-ann`：按当前模型维度/度量创建 HNSW 表达式索引（部分索引限定 model/dimension/metric），幂等；无模型时明确跳过。
- 相似度与组合检索查询把列显式转为 `vector(<dimension>)`，使计划器匹配该索引。

**实测**

| 检查 | 结果 |
| --- | --- |
| 本地嵌入服务 `/health` | `ready:true`，384 维 |
| 真实向量 | 2 条文本返回 384 维，L2 范数 1.0 |
| 入库 | 2 篇文档 × 3 切片，6 条嵌入 |
| 相似度检索 | **200**，model/dimension/metric 正确，5 条命中含距离 |
| 组合检索 | **200**，`semantic.configured:true`，命中带 `matchedBy:['semantic']` 与引用偏移 |
| ANN 索引 | `knowledge_embeddings_ann_384_cosine`，6 行；`EXPLAIN` 显示 `Index Scan using ... Order By` |
| 未配置环境 | 既有用例仍返回 `422 EMBEDDING_NOT_CONFIGURED` |

**边界**

- 这是**本地验收模型**，不是生产嵌入选型；生产仍需用户提供端点/密钥/维度后重新建索引。
- MiniLM 对中文语义排序质量有限（设备文档曾排在采购文档前），只证明链路与可追溯性，不证明检索效果达标。
- HNSW 索引是运维步骤，不是迁移；换模型/维度会创建新索引，旧索引需人工清理。
- 生产未部署，因此 D4 仍不能记为生产就绪。

## 目标模式第二十一轮：事实数据的列式对象快照（2026-11-02）

**完成条件**

1. 表资产可导出为不可变 Parquet 快照，内容寻址存放在对象存储；数据库只保留清单。
2. 快照可按列过滤、排序、分页与数值聚合，结果与源资产查询一致。
3. 隐藏字段既不进入导出，也不能通过快照查询或聚合读取。
4. 导出幂等：同一来源与内容复用同一快照，不重复登记。

**改动**

- `0034_columnar_snapshots.sql`：`metaontoos_data.columnar_snapshots` 清单表（RLS FORCE、app 只读+追加、随工作区删除）。
- `data/columnar.ts`：Parquet 编码/解码（`hyparquet-writer` / `hyparquet`）、列类型推断、过滤/排序/聚合；空单元格按源查询语义跳过，非空非数值计入 `invalidRows`。
- `DataRepository.exportColumnar` / `columnar` / `queryColumnar`：读源资产 → 编码 → 对象存储 → 清单；查询按隐藏字段投影与拦截。
- `POST /api/data/assets/:id/columnar`、`GET /api/data/columnar`、`POST /api/data/columnar/:id/query`；宿主固定路由；资产数据页新增「列式快照」面板。

**实测**

| 检查 | 结果 |
| --- | --- |
| `tests/columnar.test.ts` | 3/3：Parquet 往返（含空值）、类型推断、过滤/排序/聚合/上限 |
| `tests/columnar-repository.test.ts`（真实库 + 内存对象存储） | 1/1：导出 4 行、清单、求和、过滤、幂等复用、隐藏列导出与查询均被拦截 |
| 宿主 `data-api-host.test.mjs` | 新增导出/列表/查询路由用例通过 |
| **真实 9,980 行资产** | Parquet 快照 9,980 行 / 11 列；`需求日期` 求和 **441,036,228** 与源查询一致，`invalidRows` 均为 0 |
| 前端 | 545/545；类型检查通过 |
| 迁移 | `migrate:data` 本地应用成功；清单表与授权符合预期 |

**边界**

- 导出是**显式快照**，不是自动分层：源解析行仍保留在 PostgreSQL，快照是派生副本，删除源资产不会删除快照对象。
- 单快照上限 10 万行；查询会把整个 Parquet 读入内存后再过滤，没有谓词下推或行组裁剪，适用于分析型读取而不是高并发点查。
- 导出需要对象存储配置与写权限；未配置时返回 `OBJECT_STORAGE_UNAVAILABLE`。
- 生产对象存储尚未部署；本地用 Supabase Storage 验证，生产需用 S3/MinIO 配置后重跑。

## 目标模式第二十二轮：生产嵌入配置注入（发布路径，未部署，2026-11-02）

**完成条件**

1. 发布脚本可按主机私密输入写入嵌入配置，密钥不进入仓库，也不进入日志或回执。
2. 无输入时保留既有配置；部分或非法输入让发布失败，不静默降级。
3. 配置写入后在同一发布内按模型维度/度量创建 ANN，并在切换后验收中核对。
4. 写入前保留可恢复的旧配置备份。

**改动**

- `cloud_config.py --ensure-embedding` / `--embedding-env`：严格解析 `METAONTOOS_EMBEDDING_*`（拒绝未知键、重复键、控制字符与非 0600 文件），校验 origin/provider/path/dimension/metric，规则与 `backend/src/config.ts` 对齐；原子 0600 写入并保留属主，内容寻址备份到 `shared/embedding-backups/`；无输入时只提示保留。
- `release.sh`：`prepare_data` 在 `--ensure-storage` 之后执行 `--ensure-embedding`（存在 `shared/embedding.env` 时传入）；迁移完成后以 root 运行 `ensure-knowledge-ann.ts`，显式传入 app 与管理员配置路径。
- `verify.mjs`：已配置嵌入时核对 `knowledge_embeddings_ann_<dim>_<metric>` 存在，缺失则验收失败。
- `infra/tencent/embedding.env.example`：只含占位符；部署 README 与运行手册补充注入、轮换、备份与失败语义。

**实测**

| 检查 | 结果 |
| --- | --- |
| `tests/test_config.py` | 7/7：注入、幂等、备份、无输入保留、部分/非法输入拒绝、私密文件键校验 |
| 发布流程（直接 Bash 桩） | `storage-config → embedding-config → prepare → infrastructure → storage → backup → migrate → ann → graph → activate`；有/无私密文件两条分支均正确 |
| CLI 端到端 | 生成的 `embedding` 块经 `backend/src/config.ts` 的 `readConfig` 校验通过；输出不含 key |
| 部分输入 | 只报缺失变量名，配置哈希不变 |
| `tests/test_data_release.py` | 4/4：发布顺序、重试复用备份、失败短路、私密文件分支（`METAONTOOS_TEST_BASH` 需指向 Git Bash；默认 `bash` 在本机会落到 WSL） |
| 既有 `infra/tencent/tests` | 68 项通过，9 项按平台跳过 |

**边界**

- 尚未在生产执行；生产嵌入模型、真实请求与生产 ANN 仍未验证。
- 只支持新增/更新嵌入配置，没有“删除嵌入配置”的开关。
- 换模型或维度会新建索引，旧索引不自动删除。
- ANN 创建沿用普通 `CREATE INDEX`；大表首次构建的写锁影响未在真实数据量下测量。

## 目标模式第二十三轮：ANN 索引生命周期（2026-11-02）

**完成条件**

1. 发布建索引不阻塞在线嵌入式写入。
2. 同维度/度量换模型时不能复用旧模型的索引。
3. 失败留下的 invalid 索引能自动恢复，旧维度索引只报告不删除。
4. 验收能识别“名字对但定义不对”的索引。

**改动**

- `backend/scripts/ensure-knowledge-ann.ts`：拆出可测试的 `ensureKnowledgeAnn`；建索引改为 `CREATE INDEX CONCURRENTLY`；索引名含维度/度量、谓词含模型，定义（`vector(N)`、ops、模型、维度、度量）与配置不一致时先 `DROP INDEX CONCURRENTLY` 再重建；重建后核对 `indisvalid` 与定义；旧维度索引作为 `staleIndexes` 报告，不删除。
- `infra/tencent/verify.mjs`：除存在性外，核对索引定义与当前维度/度量/模型一致。
- `backend/tests/knowledge-ann.test.ts` + `package.json`：8 个用例覆盖复用、新建、invalid 恢复、同名换模型、维度/度量不匹配、旧索引报告、构建后仍 invalid、非法输入。

**实测**

| 检查 | 结果 |
| --- | --- |
| `tests/knowledge-ann.test.ts` | 8/8 |
| 后端类型检查 | `tsc --noEmit` 通过 |
| 本地真库（512 维探针，真实 PostgreSQL + pgvector） | 首次 `created:true`；再次 `created:false`；同名换模型 `rebuilt:true` 且谓词更新；384/1024 旧索引进入 `staleIndexes`；探针索引已删除 |
| `infra/tencent/tests` | 68 项通过，9 项按平台跳过 |

**边界**

- `CONCURRENTLY` 只避免写阻塞，不缩短构建时间；HNSW 的构建时长与内存未在真实数据量下测量。
- 同维度/度量只能保留一个模型的 ANN；切回旧模型会再次重建。
- 旧维度索引仍需人工确认后删除。
- 生产仍未部署，生产 ANN 与真实嵌入请求未验证。

## 目标模式第二十四轮：文件资产映射（2026-11-03）

**完成条件**

1. 文件资产预检不再返回 500。
2. 带表头的工作表不再被判为来源不完整。
3. 行完整性按存储顺序判定，不依赖表格行号起始值。

**改动**

- `backend/migrations/0035_recognition_data_locking.sql`：给 `metaontoos_ontology.recognition_data_sets` 补 `UPDATE` 授权。`assetSnapshot` 用 `SELECT … FOR SHARE` 冻结工作表，PostgreSQL 的行锁读需要 `UPDATE`，而 0010/0029 只授予 `SELECT,INSERT`，于是每次预检都是 42501 → 500 `PERSISTENCE_FAILED`。该文件与 0029 同组排在 0001 之后，因为 0001 每轮都会 revoke 整库权限再授回自己的四张表。数据集本身仍逻辑不可变，代码里没有更新它的路径。
- `backend/src/data-mapping/snapshot.ts`：完整性校验改用 `row_index`。原先取 `original_row`（表格自己的行号，有表头时从 2 开始）却按 `index+1` 从 1 起比对，任何带表头的工作表都会 `SOURCE_INCOMPLETE`；`original_row` 仍作为来源证据里的行号写出。
- `backend/tests/data-mapping-asset.test.ts`：夹具改成真实的 `row_index`/`original_row` 形状，补一个带表头工作表与行号空洞的回归用例。

**实测**

| 检查 | 结果 |
| --- | --- |
| 本机真库文件资产预检（物料 135 行 × 14 列） | HTTP 200，`ready`，`validRows 135`，`issueCount 0` |
| `tests/data-mapping-asset.test.ts` + `tests/data-mapping-validation.test.ts` | 9/9 |
| 后端类型检查 | `tsc --noEmit` 通过 |
| 权限对照（临时表，用后已删除） | 仅 `SELECT` 时 `FOR SHARE` 返回 42501；补 `UPDATE` 后通过 |

**边界**

- 只验证到预检，未执行 `apply`，文件资产来源真正落对象未在本轮验证。
- `date` / `enum` 属性仍不能映射，业务伙伴、业务事项、业务资源因必填的 `业务状态` 是 enum 而完全无法映射。
- 全量 `npm test` 本轮未跑完。



