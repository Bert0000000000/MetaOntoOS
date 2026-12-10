# ADR 0021：对象级发布日志与派生发布快照

日期：2026-11-16。状态：**Accepted（2026-12-10 恢复，见 [ADR 0023](0023-object-ontology-and-publication-batch.md)）。** 用户确认对象类型=本体，对象级版本是本体版本；整库版本是发布批次。ADR 0022 的「整域本体版本唯一发布权威」被取代，本 ADR 的对象级发布日志继续有效。

## 背景

2026-10-15 的产品规则明确：对象目录中的每个本体对象分别发布版本，未发布的编辑是草稿；发布只冻结所选对象及其属性、起点关系、动作、编排、绑定和规则。该规则取代“整个模型一起发布”。

但内核当前只有整模型 `ModelRecord{definition,revision,status,digest}`，没有对象级版本载体。11-05 的本体中心收敛因此把旧 PG 对象级 release 归档，并以 `local-ontology@22` 作为整模型基线；工作台展示的 `local-ontology / 22` 是整模型版本，不是用户记忆中的对象版本。这造成了产品语义与实现的冲突。

C 方案的结论是：**对象级版本是唯一发布权威；整模型版本是发布后由内核组合出的只读派生快照，不是第二套编辑权威。** 数据中心的映射/影响分析、应用中心的流程、AI 中心的工具仍消费整模型快照，因此不能只保留对象级版本，也不能让每个消费方自行拼接对象版本。

## 决定

### 1. 发布单元

- 发布以对象为单元；一次命令只允许一个对象发生变化。
- 对象版本标识由调用方给出，格式为 `major.minor[.patch]`，同一对象内唯一；历史记录的前导 `v` 仅用于比较兼容，不写入新版本。
- 对象版本不可变；回退通过“以历史内容创建新版本”完成，不移动或改写历史。
- 对象发布日志是权威记录；整模型快照是发布日志与当前对象内容组合出的派生结果。

### 2. 存储

第一阶段不新增 Neo4j 节点，也不新增数据库迁移。发布日志存放在 `ModelDefinition.sections`：

- `sections.releases`：对象发布日志（权威记录）；
- `sections.source.releases`：同一日志的镜像，供工作台 `OntologyModel.releases` 读取。

读取时以 `sections.releases` 非空优先，否则回退 `sections.source.releases`；每次发布都把“旧日志 + 新记录”同时写回两个位置，保证镜像一致。历史旧日志（包括无 `objectId` 的整模型记录）原样保留，不伪造、不删除。

每条记录至少包含：

```ts
{
  objectId, objectName?, objectKey?, version, note?, scope?,
  publication: 'formal', simulated: false,
  publishedAt, publishedBy,
  snapshotVersion, snapshotRevision, snapshotDigest,
  snapshot: { objects, relations?, actions?, flows?, bindings?, rules?, references, semantics, sources }
}
```

`publication:'formal'` 与 `simulated:false` 是工作台 `formalReleases` 的过滤条件；缺一不可。`snapshot` 与前端 `objectDraftSnapshot` 同形，表示发布时冻结的对象内容。

### 3. 发布事务

`publishObjectRelease` 在现有 Neo4j 工作区事务内完成：

1. 校验 active 快照存在、已发布、digest 与 `expectedRevision` 一致；
2. 校验 source 是 draft、`modelId` 一致、revision 匹配，且有 `sections.source`；
3. 校验目标对象存在；
4. 把 source 与 active 都投影为“目标对象之外的内容”，要求 digest 相同；否则拒绝并提示拆分其他对象的修改；
5. 要求目标对象的 owned 投影确有变化；
6. 追加对象发布日志、生成新的整模型快照、移动 active 指针、写 operation marker。

任一步失败，事务不提交；不会出现“日志已写、快照未生成”或“指针已动、内容不完整”的半成品。快照版本从 active 版本递增，跳过已占用版本（包括 source 草稿版本）；不自引用整模型 digest，`snapshotDigest` 只记录对象快照摘要。

### 4. 消费与回退

- 数据中心、应用中心、AI 中心继续读取 `workspaceActive` 指向的整模型快照；不需要理解对象版本日志。
- 快照本身不可编辑；回退通过发布一个内容来自历史版本的新对象版本完成。
- 旧 PG 对象级 release 继续只读归档，不迁入内核；迁移基线由当前 active 内容生成，不伪造对象级历史。

### 5. 边界

- 本阶段已实现后端命令、校验、API、宿主白名单、前端契约类型与工作台对象页发布入口；对象页只允许从已保存的草稿发布，已发布快照只读，需先创建版本草稿。
- 不做真实消费方影响统计；响应中不返回伪造的消费方数量。
- 不支持删除对象的发布；删除语义需单独设计。
- 一次只发布一个对象；多对象变更必须拆成多次发布。

## 后果

正面：

- 恢复“对象独立发布”的产品语义，同时保持整模型快照对现有消费方稳定；
- 发布日志可审计，旧日志保留；
- 事务边界清晰，失败不暴露半成品；
- 不需要数据库迁移，回滚成本低。

代价与后续：

- 发布日志和整模型快照会在 `ModelDefinition` 内重复对象内容，快照体积随对象变化增长；
- “目标对象之外不变”的投影比较必须持续覆盖 `sections` 的新字段，否则会误报或漏报；
- 当前 source 仍是整模型草稿，工作台需要先创建草稿版本才能发布对象；UI 已把“对象发布”与“整模型版本”分成两个入口，并在固定实例（临时数据隔离）走查“新建版本 → 修改对象 → 保存 → 发布对象”顺序；真实使用中仍需观察用户对“先建草稿再发布对象”的理解成本；
- 后续如需对象级版本索引、跨对象批量发布或独立存储，可在保持日志契约的前提下迁移到专用节点，不在本 ADR 内夹带。
