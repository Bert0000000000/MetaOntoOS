# Neo4j 平台身份与数据中心入口 Implementation Plan

> **For agentic workers:** Use subagent-driven-development. Execute the already approved Neo4j design; no second product selection or architecture approval is needed.

**Goal:** 使实际平台登录身份和已发布共享权限控制 Neo4j 语义服务，并在数据中心提供真实的本体对象／关系浏览、查询和历史读回。

**Architecture:** 在现有 IdentityService、Shared RBAC 与语义内核之间增加服务端授权租约，持有 PostgreSQL 共享授权／会话读锁至 Neo4j 操作完成。新增受现有宿主和账号守卫保护的 HTTP API、严格宿主代理与前端客户端。验收使用独立 PostgreSQL 数据库、实际 GoTrue 测试账号和新 Neo4j namespace，不切换既有平台权威数据。

**Tech Stack:** 现有 TypeScript/Nest/Fastify、PostgreSQL/Drizzle、Neo4j Query API、React 与官方 dsh 工作台。无新增业务运行依赖。

**Spec:** ../specs/2026-10-23-semantic-store-contract.md；../../adr/0017-neo4j-ontology-authority.md；../../discussions/2026-10-21-platform-data-redesign-roadmap.md；../../verification/2026-10-23-neo4j-kernel/README.md。

## Global Constraints

- Neo4j 路线已确定；本批复用现有隔离工作区，从 fe883668 开始。主目录、现有 3103/3104、Supabase 服务／卷和业务数据保持不变。
- 不把整个 PostgreSQL 迁入图，不将派生数据变成第二份权威。数据中心负责数据浏览和执行，本体定义编辑仍属本体中心；本批前端只读，不提供任意 Cypher 或 JSON 调试控制台。
- 身份只来自服务端已验证账号及持久会话；不接受调用者提供 principal/workspace/role/tenant，不回退宿主所有者。新入口要求 account 模式，即使旧入口允许 preview。
- 授权基于已发布 Shared 状态，复用 evaluateAccess 和 assertPersistedCurrentSession。无默认允许；recordScope=own 因本批无所有权证据而拒绝，不能视为 all。
- 所有 Neo4j 查询按服务端 namespace/workspace 限定，字段权限逐项投影；关系与历史仍检查当前参与者权限。发布单独要求 ontology/publish。
- 元模型维护要求 ontology/write；平台对象／关系维护命令额外要求 data/write、data/manage 及 ontology/write，本批定位管理员维护，普通业务动作仍由应用中心组织。查询要求 ontology/read 与 data/read。
- Graph 操作前取得 PG Shared 工作区 FOR SHARE 和持久会话读锁，按现有一致锁序；提供方 token 校验在租约外。租约覆盖 Graph 完成，角色撤销／注销的支持路径由 Shared 锁排序；时间有效性在每次内核授权及提交前检查。
- 不声称跨数据库全局 ACID。Neo4j 已确认 committed 或 unknown 后，PG 只读租约提交／清理失败不能伪报 Graph 回滚、rejected 或自动重试；保留真实 Graph 回执。租约开始失败不能调用 Graph。
- 配置只在私有 RuntimeConfig 新增可选 ontologyKernel={provider:'neo4j',origin,username,password,namespace}。响应、日志、浏览器不含凭据／内部地址／namespace。未配置和不可用要有真实状态，不影响旧业务健康或启动。
- 预览用独立回环端口 56653/56654，先确认空闲；不停止已有服务。实际 Neo4j 验收先复用 G0 inspectRuntime 校验专用容器，全部使用新的测试 namespace。
- PostgreSQL 验收数据库使用现有 readConfig 支持的 metaontoos_personal_ai_<10hex> 名称及 NODE_ENV=test；只克隆 metaontoos_* schema，不复制业务数据，不修改集群角色／密码。测试管理员配置仅指向新库。
- 真 GoTrue 账号使用新生成的测试邮箱和密码；只管理本批创建的账号。凭据留在忽略目录，不进入提交或报告；保留测试资源和证据，禁止广泛清理。
- 正式模型转换、通用路径／聚合／检索、原生备份／硬故障和生产发布不在本批完成范围，不把浏览器或 HTTP 200 当成存储与授权证明。

## Shared HTTP/Frontend Contract

Create `frontend/packages/workbench/src/contracts/semantic-data.ts` (owned by Task 1). Define exported interfaces with these exact shapes; core records are structurally identical but frontend must not import backend source:

```ts
type SemanticModelRef={modelId:string;version:string;digest:string};
type SemanticObject={objectId:string;typeId:string;model:SemanticModelRef;revision:number;values:Record<string,string|number|boolean>};
type SemanticRelation={relationId:string;typeId:string;model:SemanticModelRef;revision:number;authority:{kind:'platform'};participants:Array<{roleId:string;objectId:string;objectRevision:number}>};
type SemanticStatus={engine:'neo4j';state:'ready'|'unconfigured'|'unavailable'};
type SemanticCatalog={engine:'neo4j';dataRevision:string;authorizationRevision:string;models:Array<{model:SemanticModelRef;active:boolean;objectTypes:Array<{id:string;propertyCount:number}>;relationTypes:Array<{id:string;roles:Array<{id:string;objectTypeIds:string[];min:number;max:number}>}>}>};
type SemanticQuery={modelId:string;version:string;typeId?:string;page?:number;pageSize?:number;dataRevision?:string};
type SemanticPage<T>={items:T[];model:SemanticModelRef;dataRevision:string;authorizationRevision:string;pagination:{page:number;pageSize:number;total:number;totalPages:number}};
interface SemanticDataService{
 status(signal?:AbortSignal):Promise<SemanticStatus>;
 catalog(signal?:AbortSignal):Promise<SemanticCatalog>;
 objects(query:SemanticQuery,signal?:AbortSignal):Promise<SemanticPage<SemanticObject>>;
 relations(query:SemanticQuery,signal?:AbortSignal):Promise<SemanticPage<SemanticRelation>>;
 object(id:string,revision?:number,signal?:AbortSignal):Promise<SemanticObject|null>;
 relation(id:string,revision?:number,signal?:AbortSignal):Promise<SemanticRelation|null>;
}
```

API reads `/api/data/semantic/status|catalog|objects|relations|objects/:id|relations/:id`；对象／关系详情只接受可选 revision，分页只接受 SemanticQuery。页大小默认20、最大50，页码上限1000000；标识长度1–128，版本摘要64hex。分页 dataRevision 绑定 Graph 写修订；批次开始／结束修订变化或旧页修订不符返回409 SEMANTIC_REVISION_CHANGED，不能声称混合数据完整。

Commands: `POST /api/ontology/kernel/commands`，只接收 operationId、expectedRevision、kind、payload，服务端注入 workspace。模型／操作读取为 `GET /api/ontology/kernel/models/:modelId/versions/:version?revision=`、`operations/:id`。禁止附加参数、重复参数和身份头。请求最大64KiB，响应最大2MiB；明确拒绝过大响应，不静默截断。结果保持原 CommandResult，提交 unknown 的业务含义不能被宿主代理改写成成功或确定失败。

Proxy prefixes: `/metaontoos-platform/semantic-data-api` → `/api/data/semantic`；`/metaontoos-platform/ontology-kernel-api` → `/api/ontology/kernel`。只转发服务端宿主 Bearer 与唯一平台 session cookie，固定路由、同源写入、无重定向，不转发调用者身份或任意上游地址。

## Task 1 — 后端身份授权、API 与可读目录

**Own files:** 新增 `backend/src/ontology-kernel/platform-authority.ts`、`platform-service.ts`、`controller.ts`、`backend/tests/ontology-kernel-platform*.test.ts`、共享 semantic-data.ts；修改 `backend/src/config.ts`、`app.ts`、kernel `contracts.ts/store.ts/service.ts` 的必要扩展和 `backend/package.json` 测试脚本。禁止修改旧本体模型及业务行为。

- [x] 先写断言级 RED：无身份／跨工作区／伪造头拒绝，publish 与 write 分离，own scope拒绝，隐藏字段，失效会话、租约失败不触图，已确认 Graph 写入后 PG 清理失败仍保留 committed／unknown。
- [x] 实现平台租约及纯权限映射。`createApp` 新路由纳入现有宿主 token、同源与账号守卫；现有 API 和配置缺省行为不变，关闭时不初始化 Graph。
- [x] 扩展 GraphTransaction 的内部只读目录／分页能力：发布模型与当前类型目录、对象／关系 ID 页、getDataRevision；保留现有 listRelations() 约束用途签名。平台服务通过内核 readObject/readRelation 执行投影和参与者授权，不能直接返回原始图属性。
- [x] 新配置 fail closed，Graph 初始化单次并发合并且失败可重试，status 不泄露内部配置或拖垮旧入口。
- [x] 新租约、协议和分页测试 GREEN，backend typecheck、既有21项内核回归通过。真实会话、撤权和 Graph 断言由 Task3 联合验收，不能用 mock代替该完成状态。
- [x] DTO 完成后立即通知控制方；完成后等待控制方协调提交时机，只 stage/commit 自己拥有的路径。

Example public command envelope for tests:
```ts
const command={operationId:'save-model',expectedRevision:0,kind:'saveModel',payload:{modelId:'supply',version:'1',objectTypes:[{id:'product',properties:[]}],relationTypes:[]}};
// Adding workspaceId/principalId must be422, missing authenticated session401.
```

## Task 2 — 数据中心真实浏览与宿主入口

**Own files:** `frontend/packages/workbench/src/services/http-semantic-data-service.ts`；`features/data/SemanticDataExplorer.tsx`、`semantic-data.css`、`DataCenterPage.tsx`；对应 `frontend/packages/workbench/tests/semantic-*.test.mjs`；`integrations/dsh-workbench/src/semantic-api-host.mjs`、`host.mjs`、`client.tsx` 及对应宿主测试。共享 DTO 只消费 Task1 的文件，不编辑。

- [x] 先写 RED：严格同源／路由／身份拒绝，响应模型和ID读回匹配、大小／取消，服务切换／迟到响应不泄露旧账号数据，空态／故障／分页／历史选择可操作。
- [x] 客户端实现 Shared Contract，credentials=same-origin，无身份字段或内部凭据。校验 DTO 与模型／分页／请求 ID 一致性，不吞掉401/403/409/503。
- [x] 复用正式 DataCenterPage：数据资产内新增“文件与接口／本体数据”切换，原文件／HTTP流程保持；“查询与计算”可显示本批实际支持的对象／关系查询，明确聚合与路径仍待扩展，不放模拟计算按钮。
- [x] 本体数据页有 Neo4j 权威存储状态、已发布模型／版本、对象／关系切换和类型过滤、真实分页、详情与修订读取。显示角色与固定对象修订；历史也遵守当前授权。隐藏字段不出现值列；无 localStorage缓存。模型编辑不放数据中心，无 JSON／Cypher编辑器。
- [x] 接入正式 dsh client service生命周期及宿主注册。service／身份变化清空旧数据，异步读取有 AbortController／generation保护；复用现有控件、紧凑列表和手机布局。
- [x] 新组件／客户端／宿主测试、frontend/integration typecheck 和构建；旧数据组件及代理回归。完成后等待控制方协调提交，只提交自己路径。

## Task 3 — 隔离配置、实际账号与端到端证据

**Own files:** 新增 `tools/ontology-platform-acceptance/environment.mjs`、`verify.mjs`、`README.md` 及安全边界测试；忽略目录 `.local/ontology-platform-acceptance`。不要修改 Task1/2 代码，缺陷交回原实现者。

- [x] 先写环境 guard RED/GREEN：拒绝正式库、错角色／容器、非本机、未 opt-in、同名已存在资源与3103/3104。私有配置从 main 的 development.json/runtimeRoot 读取，仅内存使用；输出只含脱敏元数据。
- [x] 先编写 provision helper，首次 CREATE DATABASE 前通知控制方检查安全边界。新库严格10hex名称，使用容器pg_dump复制 metaontoos_* schema-only/no-owner，不复制行、不执行角色更改；目标 psql 始终 -d 新库。仅在本隔离工作区生成指向新库的 backend/.local/runtime-config.json 与 migration-admin.json，不覆盖已有私有文件。
- [x] 生成独立 UI 配置：port56654/origin56653、实际 GoTrue配置但全新bootstrap邮箱／token／vault、受验证 Neo4j 新 namespace。所有凭据保留忽略目录；无需用户提供密码。前后记录正式工作区行数／摘要和服务身份。
- [x] 后端完整回归先在新库、NODE_ENV=test、METAONTOOS_TEST_DATABASE_NAME 和显式变更开关下执行，记录真实结果；不把缺配置再当永久跳过理由。基准配置 auth关闭兼容旧测试，UI配置独立使用真实账号。
- [x] 等 Task1/2 ready后构建隔离官方工作台，绑定56653/56654；实际 GoTrue初始化和登录，HTTP建模／发布／实例写入，浏览器从数据中心读取。至少管理员、字段受限读者和无权账号三组，不伪造会话或依赖已过期主工作台登录。
- [x] 实际验证伪造头／workspace body拒绝，缺登录／退出拒绝，发布权限与写权限分离，own scope拒绝，字段投影、历史与跨工作区读取；注销／角色变更与待处理 Graph 写入按租约锁顺序，以及提交未知结果读回不重复。
- [x] 用真实 API关闭／重建本次自有后端实例后读回同一数据，验证配置可恢复；不停止共享服务。保存桌面和手机截图、控制台错误、执行日志、精确源码／资源指纹及读回结果；失败记录不能被后来成功覆盖。
- [x] 提供可交互预览与私有测试账号文件供控制方 UI 验收。仅管理自己创建的进程／账号，数据库、namespace和证据保留；没有广泛清理。完成后协调独立提交。

## Controller verification and review

使用本计划独立 ledger、任务报告和明确路径的 diff package 做任务审查及限定修复复核，最后整包审查。任务间的接口在本 Shared Contract；并发工作者不能同时操作索引，控制方协调提交。保留任何已有基线失败与新缺陷，不宣称本批完成全部 G0／G1 生产门槛或迁移。浏览器成功必须与 API、当前权限及真实存储独立读回一起成立。
