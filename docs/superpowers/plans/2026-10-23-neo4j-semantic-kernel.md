# Neo4j 本体语义闭环 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans. This is one integrated task: contracts, validation and transaction storage must satisfy the same invariants.

**Goal:** 在隔离环境交付真实 Neo4j 支撑的模型定义、校验、发布、对象／多元关系写入、查询、修订历史及幂等读回闭环。

**Architecture:** 新增独立 `backend/src/ontology-kernel`，领域契约及校验不依赖现有 Drizzle 事务。Neo4j Query API 显式事务实现权威存储，工作区写锁协调检查与写入。服务要求注入授权提供方，操作标记与领域修改同事务提交。验收脚本只使用已验证的专用 G0 Neo4j 容器及合成 namespace。

**Tech Stack:** TypeScript、Node 26 内置 fetch/node:test、Neo4j Community 2026.10.0 Query API；无需新增第三方依赖。

**Spec:** ../specs/2026-10-23-semantic-store-contract.md；../../adr/0017-neo4j-ontology-authority.md。

**实施状态：** 本批隔离模块已实现并通过任务审查、修复复核及整包审查。代码 `2326efa`；专项 21/21、真实 Neo4j 14/14、类型检查通过，详见 [验收报告](../../verification/2026-10-23-neo4j-kernel/README.md)。完整 backend 回归因私有配置及显式变更开关缺失仍未验收；已记录其失败／句柄及不重复运行的原因，未借用正式配置。正式身份、工作台入口、通用查询和原生恢复不在本批已完成范围。

## Global Constraints

- 用户已批准目标设计并选择 Neo4j；本批在隔离工作区实现，不改正式 app.ts、旧 OntologyRepository、前端、配置或生产数据库。
- 账号、会话、凭据、事实行、原件和现有业务权威归属保持不变；不迁移数据。
- 验收只写 `metaontoos-g0-neo4j-20261023`，先通过 tools/ontology-g0/runtime.mjs 的容器／端口／卷／配额检查。使用新 namespace，不覆盖已有数据，不重启共享服务，不删除测试证据。
- Neo4j 保存一等模型类型／角色节点及有稳定身份的关系实例；不能只把完整模型作为 JSON 快照存入一个节点。
- 稳定对象身份不包含模型版本；历史修订固定原模型引用，关系参与链接固定 objectRevision。所有节点及查询带 namespace 与 workspaceId。
- 类型、参与角色、基数、来源权威、预期修订、历史和操作标记在权威事务内执行；并发不得绕过检查。首批按工作区串行写入，不能据此承诺吞吐。
- 平台内核必须有授权入口，无默认允许。服务不向调用者返回数据库语言或凭据；本批测试授权提供方不冒充正式平台账号接入。
- HTTP 202 必须检查 body errors；提交响应不确定返回 unknown，不盲目重试、不伪称回滚成功。
- 本批不宣称完成通用图查询／检索、正式身份接入、原生备份、硬故障、集群和升级；剩余门槛如实保留。

## Task 1: 实现并验证最小语义服务

**Files:**
- Create `backend/src/ontology-kernel/contracts.ts`：以下公共类型、存储及授权接口。
- Create `backend/src/ontology-kernel/validation.ts`：规范化摘要、模型／对象／关系校验及明确错误。
- Create `backend/src/ontology-kernel/neo4j/client.ts`：Query API 显式事务、结构化错误和未知提交。
- Create `backend/src/ontology-kernel/neo4j/store.ts`：模型定义图、身份与修订、角色链接、操作标记和工作区锁。
- Create `backend/src/ontology-kernel/service.ts`：统一命令、授权、发布与当前模型、版本／历史读取。
- Create `backend/tests/ontology-kernel-domain.test.ts`、`ontology-kernel-client.test.ts`、`ontology-kernel-service.test.ts`：有意义的纯领域／协议／服务失败测试。
- Create `tools/ontology-g1/verify.mjs`：真实引擎验收、真实提交连接丢失代理、来源指纹与结构化结果。
- Modify `backend/package.json`：把三个新增单测纳入 test 脚本，保留原有测试。
- Create `tools/ontology-g1/README.md`：运行方式、准确范围和剩余门槛。

### 统一接口

类型只使用可 JSON 序列化的 string/number/boolean；值必须有限。标识为非空、受长度限制的字符串，所有查询参数化。

```ts
type ModelKey = { modelId: string; version: string };
type ModelRef = ModelKey & { digest: string };
type PropertyDefinition = { id: string; kind: 'string'|'number'|'boolean'; required: boolean };
type ObjectType = { id: string; properties: PropertyDefinition[] };
type RoleDefinition = { id: string; objectTypeIds: string[]; min: number; max: number; maxRelationsPerObject?: number };
type RelationType = { id: string; roles: RoleDefinition[] };
type ModelDefinition = ModelKey & { objectTypes: ObjectType[]; relationTypes: RelationType[] };
type ModelRecord = { definition: ModelDefinition; revision: number; status: 'draft'|'published'; digest: string };
type ObjectInput = { objectId: string; model: ModelRef; typeId: string; values: Record<string,string|number|boolean> };
type ObjectRecord = ObjectInput & { revision: number };
type RelationInput = { relationId: string; model: ModelRef; typeId: string; participants: Array<{roleId:string;objectId:string}>; authority:{kind:'platform'} };
type RelationRecord = Omit<RelationInput,'participants'> & { revision:number; participants:Array<{roleId:string;objectId:string;objectRevision:number}> };
type Command = { workspaceId:string; operationId:string; expectedRevision:number } & (
  | {kind:'saveModel';payload:ModelDefinition} | {kind:'publishModel';payload:ModelKey}
  | {kind:'putObject';payload:ObjectInput} | {kind:'putRelation';payload:RelationInput});
type Receipt = {kind:Command['kind'];entityId:string;revision:number};
type CommandResult =
  | {state:'committed';operationId:string;receipt:Receipt}
  | {state:'rejected';operationId:string;code:string}
  | {state:'conflict';operationId:string;code:string;actualRevision?:number}
  | {state:'unknown';operationId:string;reconciliationRequired:true};
type OperationRecord = {operationId:string;principalId:string;digest:string;result:Extract<CommandResult,{state:'committed'}>};
type Actor = {principalId:string};
type AuthorizationRequest = Actor & {workspaceId:string;action:'model:read'|'model:write'|'object:read'|'object:write'|'relation:read'|'relation:write'|'operation:read';resourceId?:string;field?:string};
type Authorizer = (request:AuthorizationRequest)=>Promise<{revision:string}>;
```

`KernelError(code,message,actualRevision?)` 表达确定拒绝／冲突，错误不得包含请求正文或凭据。`StoreOutcomeUnknown` 只表示提交结果不能确认；普通查询错误不得默默改成成功。`canonicalDigest(value)` 递归排序对象键、保留数组顺序并计算 SHA-256，拒绝不可序列化值。

存储构造：`new Neo4jKernelStore({origin,username,password,namespace})`，`initialize()` 只建自有标签唯一约束。`transaction(workspaceId,write,callback)` 向 callback 提供 `KernelTransaction`：

```ts
interface KernelTransaction {
  getModel(key:ModelKey,revision?:number):Promise<ModelRecord|null>;
  saveModel(record:ModelRecord):Promise<void>;
  getActiveModel(modelId:string):Promise<ModelRef|null>;
  setActiveModel(ref:ModelRef):Promise<void>;
  getObject(objectId:string,revision?:number):Promise<ObjectRecord|null>;
  appendObject(record:ObjectRecord):Promise<void>;
  getRelation(relationId:string,revision?:number):Promise<RelationRecord|null>;
  appendRelation(record:RelationRecord):Promise<void>;
  listRelations():Promise<RelationRecord[]>;
  getOperation(operationId:string):Promise<OperationRecord|null>;
  saveOperation(record:OperationRecord):Promise<void>;
}
```

`new OntologyKernelService(store,authorizer)` 暴露 `execute(actor,command)` 及 `readModel(actor,{workspaceId,key,revision?})`、`readObject(actor,{workspaceId,objectId,revision?})`、`readRelation(actor,{workspaceId,relationId,revision?})`、`readOperation(actor,{workspaceId,operationId})`。查询结果明确不存在或拒绝；读取历史也经过当前授权，不能用历史版本绕过撤权。

### 校验与事务行为

1. 模型：拒绝空／重复定义、未知类型引用、非法属性类型、基数非整数／负数／max<min 和非法跨关系限额；草稿允许保存结构合法但语义未闭合的定义，发布必须完整验证。每次保存追加修订；发布追加不可变修订并切换生效指针。已发布版本禁止原地修改；新版本发布不覆盖旧定义。
2. 对象：新建 expectedRevision=0；更新核对当前修订并追加历史。写入要求当前生效的已发布模型及摘要准确，typeId 存在、值类型与必填匹配、无未声明字段。旧模型实例继续按原引用读取；不自动迁移到新模型。
3. 关系：拒绝未知角色、同角色重复对象、参与类型错误、跨范围／缺失对象、模型不匹配及 min/max 违规。`maxRelationsPerObject` 在同一 modelId/version/typeId/roleId 内约束当前关系实例数，更新时排除本 relationId；并发两条不同关系争同一个受限参与者最多一条成功。首批仅接受 platform 权威写入，其他 authority 明确拒绝。
4. 授权：所有公开方法必经 authorizer；关系读写检查参与对象读权限。对象字段逐项投影，只有明确 FORBIDDEN 可被视为隐藏字段，其他错误向上失败。写前与提交前核对授权修订；撤权或修订变化回滚。普通调用方不能自行选择 namespace。
5. 幂等：授权在重放时重新执行；同工作区 operationId＋同载荷＋同 principalId 返回原回执，不重复写。不同载荷返回 OPERATION_CONFLICT，不同主体不能读／复用他人的标记。标记与领域写入同事务。未知结果只返回 unknown，调用者经 readOperation 核对后再重放。
6. 图表示：静态自有标签（以 OntoKernel 开头）、参数化 ID；模型修订下有 ObjectType／PropertyDefinition／RelationType／RoleDefinition 节点和类型链接。对象身份和对象修订分开；关系身份和关系修订分开，角色链接带 roleId 与 objectRevision；保存与读取不得丢失字段或靠不稳定 elementId 跨事务定位。
7. 写事务先获取该 namespace/workspace 的同一写锁，再读修订、基数和操作标记；模型发布、对象和关系写入使用同一锁序。回调错误显式回滚；提交请求失败保留未知结果语义，不能被清理异常覆盖。

### TDD 与真实验收步骤

- [x] 先创建三个测试文件，运行并保存 RED：`node --import tsx --test tests/ontology-kernel-*.test.ts`（backend 目录）。至少覆盖合法模型、非法角色引用／基数、对象值错误、关系角色与三元关系、摘要稳定、202 body error、commit transport loss、rollback、授权缺失／变化、幂等冲突及历史。
- [x] 实现最小领域、客户端、图存储和服务，使 GREEN 通过；测试不直接复制实现算法作为 oracle。
- [x] 验收脚本要求 `METAONTOOS_G1=1`，调用 G0 inspectRuntime 验证专用容器；生成新 namespace 并拒绝占用。通过服务创建产品／物料／供应商、BOM 二元及供货三元模型，保存草稿、拒绝非法发布、修正并发布。
- [x] 用真实服务写合法对象／关系，拒绝错误类型／角色／基数及来源权威；两个并发受限关系写入至多一个 committed，并通过独立 Cypher 读回实际实例数。读取字段投影、拒绝另一个工作区和被撤权主体。
- [x] 修改对象／关系并核对旧修订；发布第二版本并证明旧模型与旧实例仍可解释、草稿未污染已发布内容。新建 store/service 后读回同一持久状态，独立查询证明类型／角色不是仅保存 JSON。
- [x] 创建本机临时 HTTP 代理，仅转发至已校验的专用 Neo4j；在收到真实 commit 响应后断开客户端连接，执行得到 unknown。新连接读回操作标记与领域修改，重复请求不能重复实施。结束时关闭自己创建的代理，不清理数据库证据。
- [x] `npm run typecheck`；运行新增三个单测及原 G0 20 项测试。完整 backend 回归只需在最终实现后跑一次；记录本批修改前的已有失败／环境问题，不能把它们当成新增模块通过，也不能隐瞒。
- [x] 提交实现，报告写入本计划独立 ledger 目录。独立审查 spec 与质量，修复后真实脚本只在改动影响现有证据时复跑。原有 G0 结果不改写；新报告分列本批通过与剩余正式身份／通用路径／原生恢复门槛。

## 参考与自查

Query API 的事务地址及 202 body error 规则来自 [Neo4j 官方事务文档](https://neo4j.com/docs/query-api/current/transactions/)。此适配器首批只验证单实例，不宣称集群路由支持。

接口由 contracts.ts 单一导出；client 只负责协议；store 只负责参数化图读写；service 使用领域校验及授权。一个集成任务避免类型／事务语义跨任务漂移。验收依赖以上服务，独立 Cypher 只用于读回核对；不修改旧平台入口。
