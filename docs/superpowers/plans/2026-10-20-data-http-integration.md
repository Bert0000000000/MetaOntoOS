# 独立建集与 HTTP 数据集成实施计划

> **For agentic workers:** 使用 subagent-driven-development 实现独立任务，任务复核和整体验证由主代理负责。保留并行工作；按测试先行实施，不在未核验的基础上声称完成。

**Goal:** 在正式数据中心独立导入文件、管理 HTTP 来源、创建同步或按需数据集，真实获取、保存和按版本分页读取。

**Architecture:** 扩展现有数据域和固定契约；来源、逻辑数据集、运行、检查点和运行行独立保存。HTTP 读取由获准网络策略与共享凭据驱动，文件复用现有规范数据集。DataRepository 在同一资产目录中显示当前 HTTP 版本与既有文件，旧 ID 和引用保留。

**Tech Stack:** React、TypeScript、WorkbenchUI、NestJS/Fastify、Drizzle、现有 PostgreSQL、Node HTTP/HTTPS。

**Spec:** `docs/superpowers/specs/2026-10-20-data-http-integration-design.md`；总体范围为 `docs/discussions/2026-10-20-data-center-platform-capabilities.md`。

## Global Constraints

- 保留既有文件数据、账号、本体、发布、个人运行时与官方 dsh 核心。
- 既有来源路径不替换；新增独立数据入口不触发本体识别。
- 真实业务路径无 Mock 回退，不自动批准网络目标，不在浏览器或日志返回凭据。
- 来源／运行／请求为 UUID，逻辑数据集为 64 位十六进制；身份和工作区来自受信宿主。
- HTTP 10 秒／2 MiB，每运行 20 页／2000 行／8 MiB／60 秒，工作区并发 2，恢复最多 3 次。
- 数据文件 1–4 个、单个 8 MiB、总共 16 MiB；宿主独立导入请求上限 24 MiB。
- 使用 `contracts/data-integration.ts` 中的固定字段与服务签名；不得由各任务自行更名。
- 新功能经主代理审阅、测试、合入 main 后更新固定 3103/3104；测试库只清理本轮 UUID 或新建专库。

## Task 1: HTTP 契约验证与实际传输

**Files:** 新建 `backend/src/data/http-domain.ts`、`http-network.ts`、`http-transport.ts`、`backend/tests/data-http-domain.test.ts`、`data-http-transport.test.ts`。

**Interfaces:**

```ts
validateHttpConfig(value:unknown):DataHttpConfig;
validateSourceInput(value:unknown):DataHttpSourceInput;
validateDatasetInput(value:unknown):DataDatasetInput;
dataPointer(value:unknown,path:string):unknown;
discoverHttpFields(records:unknown[]):DataHttpField[];
projectHttpRecords(records:unknown[],fields:DataHttpField[],startRow?:number):{columns:DataColumn[];rows:{row:number;values:string[]}[]};
readHttpPage(config:DataHttpConfig,input:{policy?:DataNetworkPolicy;position:{index:number;cursor:string|null};secret?:string;signal:AbortSignal}):Promise<{records:unknown[];nextCursor:string|null;done:boolean;bytes:number}>;
```

`DataNetworkPolicy` 可与已有模型网络策略结构相同，但缺省允许列表为空；导出 `validateDataNetworkPolicy`。DomainError 保持固定错误码和安全中文说明，HTTP 错误不包含源正文。

- [x] 先写真实 HTTP 服务测试，验证原模块缺失导致失败。示例断言：

```ts
assert.deepEqual(page.records,[{id:'A1',amount:0}]);
assert.equal(page.done,false);
await assert.rejects(readHttpPage(config,{policy:{allowedOrigins:[]},position:{index:0,cursor:null},signal}),e=>e.code==='DATA_ORIGIN_NOT_APPROVED');
```

- [x] 实现 JSON Pointer、字段投影、URL/分页/认证/结构校验与网络策略，覆盖嵌套路径、0/false/null、缺失字段、危险目标、DNS 地址固定和回显凭据拒绝。
- [x] 实现每页真实 HTTP，覆盖页码、偏移、游标、空页、401/403/429/5xx、超时、取消、内容类型及字节限制；不替换 fetch。
- [x] 运行上述两测试文件和后端类型检查，记录红绿验证。

## Task 2: 数据持久化、运行与公共资产访问

**Files:** 新建 `backend/migrations/0015_data_integration.sql`、`backend/src/data/integration-repository.ts`、`integration-service.ts`、`integration-controller.ts`、`backend/tests/data-integration-repository.test.ts`；修改 `config.ts`、`app.ts`、`data/repository.ts`、迁移与 CI 清单。

**Interfaces:** 使用 `DataIntegrationService`；数据源配置、检查、数据集、运行的公开结构由该契约确定。HTTP 资产使用 `assetIdentity(dataset.id,'table','接口记录')`，`DataAssetDetail.integration` 指向逻辑数据集；行页读取相同成功运行。live 查询快照不累计为同步副本统计。

- [x] 先建数据库行为测试，断言全新 UUID 工作区中独立文件导入不创建识别任务，重复 requestId 与内容不重复统计；HTTP 成功运行、重启仓储读回、末页一致。
- [x] 迁移新增 sources/datasets/runs/run_rows/file_imports/file_import_files，强制工作区 RLS；配置 CAS、请求指纹与唯一请求关联在数据库保障。
- [x] 实现管理与数据读取权限、共享凭据与版本核验；源／数据集停用、撤权与轮换阻止后续页和版本提交。
- [x] 实现后台运行、每页持久检查点、取消／中断／显式恢复和预算；成功原子切换当前版本，失败保留上一可用版本。测试断言：

```ts
assert.equal((await service.getRun(run.id)).status,'succeeded');
assert.equal((await service.rows(dataset.id,{pageSize:20,page:3})).rows.length,15);
assert.equal((await service.getDataset(dataset.id)).dataset.currentRunId,successfulRun.id);
```

- [x] 资产目录合并现有文件与 HTTP 数据集；结构／字段隐藏／启停覆盖新来源，原件与来源显示真实独立导入证据。
- [x] 应用注册新路由及关闭生命周期、私有 dataNetwork 验证、导入 24 MiB 路由预算。迁移本机前核对固定目标，不修改已有事实。
- [x] 运行新增真实库测试、原资产/文件回归、授权与 HTTP API 测试、类型检查。专库验证与本机固定目标的 guard 分别记录。

## Task 3: 正式建集、来源和获取界面

**Files:** 新建 `frontend/packages/workbench/src/services/http-data-integration-service.ts`、`features/data/DataCenterPage.tsx` 及按职责拆分的来源／建集／运行组件；修改现有 DataPage/Views/CSS；新增服务、竞态与关键界面测试。

**Interfaces:** `DataCenterPage({service:DataService,integration:DataIntegrationService})` 为宿主正式入口，保留原 DataPage；读取固定契约。目录内 HTTP 资产可进入数据集详情和运行，导入成功返回真实资产 ID 并刷新目录。

- [x] 先测试服务参数、响应验证、账户切换、旧请求取消与迟到响应拒绝；示例断言：

```ts
assert.equal(view.findByText('旧账号数据').length,0);
assert.equal(requests.at(-1).path,'/integration/datasets/'+id+'/runs');
```

- [x] 新建文件/API 入口；来源列表、新建/编辑/测试、凭据选择与 JSON Pointer 字段配置；数据集的 copy/live、源修订和字段核对。
- [x] 展示真实运行状态、进度与错误、取消／恢复、范围与历史结果；重试沿原请求 ID 核对，不重复创建资源或累计记录。
- [x] 来源或字段失效、权限不足、409、空数据与未运行分别呈现；配置失败保留输入。治理、运算等未实现功能明确显示未开放。
- [x] 使用当前组件、主题、桌面独立滚动和窄屏前后切换；浏览器业务缓存不作权威。运行前端测试及类型检查。

## Task 4: 宿主传输、整合与实际验收

**Files:** 修改 `integrations/dsh-workbench/src/data-api-host.mjs`、`client.tsx` 及现有测试；必要时补个人运行时策略。主代理负责实际浏览器和交付记录。

**Routes:** 前缀 `/metaontoos-platform/data-api/integration`；sources GET/POST，sources/:uuid PUT，sources/:uuid/inspect POST；datasets GET/POST，datasets/:hex64 GET/PUT，datasets/:hex64/runs POST，datasets/:hex64/rows GET；runs/:uuid GET，runs/:uuid/cancel、resume POST；imports POST。配置请求 16 KiB、imports 24 MiB、响应 2 MiB。仅允许 rows 的 runId/page/pageSize 查询；无身份输入／任意路径转发。

- [x] 先测试同源、账号 Cookie、身份伪造拒绝、方法/路径/参数、导入大包与响应边界。
- [x] 实现受限路由转发与真实 DataCenterPage 挂载；保留官方 dsh 版本、主工作台和个人 home。
- [x] 整体审阅接口、源配置/凭据快照、数据去重及失败结果；运行受影响前后端、宿主、类型和构建。
- [x] 在本轮测试范围验证真实 HTTP 服务到数据库及读回，数据库测试仅清理自己的数据。
- [x] 合入 main、推送、核对精确提交的 CI 与限制、更新固定开发环境，验收正式 3103 新建、来源、获取、行页与窄屏，保存截图。
- [x] 更新 README、开发记录与本计划状态，向用户展示模块 1，明确通用连接器与真实企业接口的验收范围。

代码已合入 main（实现提交 `9e2248c`，布局修复 `8692180`、`4932b3c`），固定 3103／3104 已更新。用户恢复正常登录后，正式页面完成来源检查、独立建集、55 条三页同步／按需快照、失败版本保持、检查点恢复、取消、文件重复导入与桌面／手机验收。验收样例清理后，14 张相关表的行摘要恢复基线，原 2 个文件数据集、26 个资产、13,369 行及本体修订 21 保持。截图、数据库断言、最终提交／运行版本和 CI 限制保存在交付目录；账号账单限制导致 CI 未执行，不能计为通过。本轮不宣称已接入具体企业系统或完成治理、运算与调度模块。

## 进度与裁定

- Ruling: 采用同库模块化数据域，先交付总方案模块 1 — 用户已确认整体方案并选择 HTTP；后续治理／运算不在本模块伪装完成 — 若企业接口特殊，则增加适配器而不更改公共数据身份。
- Ruling: 在当前会话执行独立任务与交叉审阅，不另建用户会话 — 已授权推进，避免重复确认 — 所有修改可经 Git 审阅与回退。
- Ruling: 取消针对同一稳定运行 ID 接受进度更新前的非未来修订，源／数据集配置 CAS 和恢复仍严格校验 — 页提交会推进运行修订，不能令正常取消持续冲突；发起人、当前权限与运行 ID 仍需一致 — 取消作用于同一逻辑运行及其恢复尝试。
- Ruling: 集成仓储的纯数据库事务对序列化／唯一键竞争最多重试 2 次，外部 HTTP 不放入重试事务 — 避免运行启动、进度与取消正常竞争导致假失败；配置修订冲突不会自动覆盖 — 额外成本仅为有界数据库事务重试。
- Ruling: POST 使用运行环境批准的固定读取模板，绑定 URL、固定query/body、认证引用及分页 — 来源管理员声明不能授予外部业务写能力 — 复杂 RPC 需先核验具体读取契约。
- Ruling: 硬崩溃没有可信停机时刻，恢复观察时保守结算绝对截止；已过预算的新建运行而非重置旧预算 — 保留上个可用版本与历史检查点 — 长停机后的旧短任务可能不能恢复。
- Ruling: live 查询快照保留原／当前来源凭据范围，copy 副本按 DATA 权限共享；真实业务会话在每个数据事务内持锁与最终检查 — 数据中心导入不绕过账号会话 — 运维只读盘点保持独立受信操作员范围。
