# 本体存储契约基线

日期：2026-10-23。状态：G0 实施产物，继承已批准的目标架构 0.2。用户已选择 Neo4j，见 [ADR 0017](../../adr/0017-neo4j-ontology-authority.md)。以下领域接口由 Neo4j 适配器和平台语义内核共同实现，尚未接入平台服务；探针不能代替该实现。

当前已实现独立 `OntologyKernelService` 及 Neo4j 存储，覆盖本契约的首批模型、对象、关系、历史和操作标记能力，[真实验收记录](../../verification/2026-10-23-neo4j-kernel/README.md)单列其范围；SourceResolver、RecoveryStore、通用查询与正式平台身份仍未完整实现。

## 权威与身份

本体模型、统一身份、平台拥有的关系由本体域负责。领域交易、外部事实和文件各自有权威提供方；向量、全文、血缘投影为可重建数据。关系必须标记 `authoritative` 或 `derived`，不能靠所在数据库推断其权威。

稳定身份使用 `workspaceId + objectId/relationId`，版本引用另列。G0 fixture 的版本化 key 只用于测试隔离；正式身份不因发布新模型而重新生成。底层 elementId、行号和源业务主键均不能直接成为平台统一身份。

```ts
type ModelRef = { modelId: string; version: string; digest: string };
type Scope = {
  workspaceId: string;
  model: ModelRef;
  principal: TrustedPrincipal;
  authorizationRevision: string;
};
type Authority =
  | { kind: 'platform'; domain: 'ontology'; revision: string }
  | { kind: 'source'; sourceId: string; sourceRecordId: string; sourceRevision: string };
type Relation = {
  relationId: string;
  workspaceId: string;
  model: ModelRef;
  relationTypeId: string;
  participants: Array<{ roleId: string; objectId: string }>;
  authority: Authority;
  mode: 'authoritative' | 'derived';
  provenance: Array<{ evidenceId: string; mappingVersion: string }>;
  revision: string;
};
```

`TrustedPrincipal` 由服务端认证／授权上下文创建，禁止由客户端填字段获得权限。模型定义角色参与类型、基数及属性约束，多元关系保留完整参与角色，不能退化成无意义的任意二元边。

## 领域接口

| 接口 | 输入与返回 | 必须执行的检查 |
| --- | --- | --- |
| ModelStore | 读取模型；创建草稿；校验变更；发布不可变版本；切换服务版本 | 类型与角色闭合、约束和实例影响、预期修订、发布证据及权限；发布版本内容不可原地改写 |
| IdentityStore | 根据稳定 ID／来源身份查找；提出合并／分离并实施 | 范围、身份唯一性、来源冲突、引用修复及历史；推断匹配不能自行批准合并 |
| RelationStore | 按类型和角色读写权威关系，获取修订及历史 | 参与类型、基数、对象可见性、权威归属、预期修订；派生重建不能清除平台关系 |
| ObjectQuery | 属性选择、过滤、排序、分页、聚合 | 模型解释、当前授权、明确游标与快照；不能静默返回任意 JSON 字段 |
| RelationQuery | 正反向、多元角色、多层路径、路径过滤 | 每个节点／关系／属性授权、范围、时间、预算与完整性；隐藏中间节点不能被路径绕过 |
| SourceResolver | 解析来源身份、权威字段与事实引用 | 来源和映射版本、删除／过期／不可用状态；禁止覆盖源端权威字段 |
| CommandStore | 固定请求 ID、载荷摘要、预期修订和命令；操作读回 | 同权威事务内写操作标记与领域变更；冲突、未知和确定拒绝分别返回 |
| RecoveryStore | 固定版本导出、恢复与独立读回验证 | 模型、schema、身份、全部属性、关系角色、历史和操作标记；逻辑导出与原生备份分别验收 |

这些接口不接收 Drizzle 事务、数据库连接、Cypher 或 TypeQL。引擎适配器可以原生执行检查，也可以调用共同语义验证器；缺少关键能力时明确拒绝启用，不能默默省略约束。

## 查询结果与写入结果

```ts
type QueryResult<T> = {
  items: T[];
  model: ModelRef;
  dataRevision: string;
  authorizationRevision: string;
  completeness: 'complete' | 'partial';
  stopReason?: 'depth-limit' | 'row-limit' | 'time-limit';
  cursor?: string;
};
type CommandResult =
  | { state: 'committed'; operationId: string; revision: string; receipt: string }
  | { state: 'rejected'; operationId: string; code: string }
  | { state: 'conflict'; operationId: string; actualRevision: string }
  | { state: 'unknown'; operationId: string; reconciliationRequired: true };
```

查询不能把预算内结果默认称完整；游标固定模型、授权修订、过滤和数据快照，授权变化时重新验证。路径返回权限允许的节点与边；统计、聚合和检索也必须经过同一授权约束。

相同请求 ID 与相同载荷重复提交只实施一次；不同载荷复用请求 ID 返回冲突。连接丢失、提交响应丢失或清理失败时，保留原始阶段和错误，无法确认提交即返回 `unknown`。先读权威侧操作标记和修订，再决定是否重试；清理失败不能被解释为业务已回滚。

## 发布、跨域及恢复

草稿校验绑定具体变更摘要、基础修订和实例范围。发布版本与服务生效指针在同一权威内原子协调；撤回仅变更服务准入，不删除历史定义。不同版本的实例解释和不兼容变更必须真实验证，不能只存两份 version 属性。

一个业务聚合只设置一个写入权威。跨域动作使用明确的操作关联、outbox／消费去重及补偿；不能声称多个数据库共享本地事务。原始事实保持不可变，来源变化生成新修订并触发冲突处理；派生图、向量和全文索引按授权与版本重新发布。

恢复验收同时核对 schema 与所有权威记录，保存恢复版本和不可恢复范围。硬故障、并发写入时备份、升级及旧版本恢复均单列演练。G0 当前仅证明部分逻辑导出、事务与重启能力，尚未完成这些服务保证。

## 后续实施门槛

产品已确定为 Neo4j。接下来在隔离环境实现 ModelStore／RelationStore 等服务与平台语义校验，并用同一契约补齐版本发布、权限撤销、路径完整性、未知提交读回和备份恢复门槛，形成“定义 → 校验 → 发布 → 合法实例写入 → 非法拒绝 → 查询 → 修订／历史读回”链路。验收通过后再接入正式平台；数据中心六工作区经该服务统一管理生命周期，不直接暴露数据库写入接口。

## 2026-10-25 来源物化扩展

来源快照对象增加可选的修订来源引用，旧平台对象结构仍可读取。内部保存主键摘要和来源所有权；公共读取投影移除主键摘要，字段继续执行当前权限。来源对象的常规 putObject 覆盖被拒绝。

HTTP 物化通过专用受控入口读取平台完整快照，以一个 Graph 事务写入批次对象／来源历史／操作标记。四种公开内核 Command 不增加客户端提交来源值的通道；回执额外支持 `materializeObjects`，其核对通过保存原授权范围的专用 mapping 路径完成。PG 运行计划和回执不成为第二个对象权威，已确认 Graph 结果在 PG 回执异常时保留。详见 [来源映射设计](2026-10-25-source-object-mapping-design.md) 与 [实际验收](../../verification/2026-10-25-data-mapping-governance/README.md)。路径、聚合、检索和原生恢复仍不是本批完成状态。
