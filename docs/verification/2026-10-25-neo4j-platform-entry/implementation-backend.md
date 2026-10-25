# Task 1 — 平台身份、授权租约与语义 HTTP

状态：实现与聚焦验证完成；经控制方授权已提交 `f138bf3cad1170cce775db9f2451be1f6842e724`，仅13个 Task1 own paths。报告在忽略的 .superpowers 工作目录保留，不强制加入版本控制。真实平台链路由 Task3 联合验收中。

## 实现

- 新增 `platform-authority.ts`：只接受含私有 sessionId 的实际账号证据，显式复制不可枚举 sessionId；PG 按 Shared workspace FOR SHARE → persisted session FOR SHARE 顺序，复用 assertPersistedCurrentSession；provider 验证继续由既有 app 身份守卫在租约外完成。
- 映射已发布 Shared RBAC：saveModel=ontology/write；publishModel=ontology/publish；对象／关系维护=ontology/write+data/write+data/manage；查询=ontology/read+data/read。own scope 拒绝，不伪造 ownerId。字段读取逐项授权；模型原始定义及 operation 读取含隐藏字段时保守拒绝。
- 租约覆盖 Graph 操作。内核每次授权及提交前 recheck 时间有效性；不在 Graph commit 后另行过期检查。PG 清理失败保留已知 committed／unknown，读操作失败关闭；不自动重试，不宣称跨数据库 ACID。
- 新 `PlatformKernelService`：可选 Neo4j 初始化并发合并、失败可重试；无配置不初始化 Graph。status 只有 ready/unconfigured/unavailable，不输出配置。
- 扩展真实 `neo4j/store.ts`（brief 的 store.ts 实际路径）：只读 getDataRevision、已发布目录、稳定 ID 分页。所有查询以服务端 namespace/workspace 限定；保留 listRelations 约束接口。
- 分页在批次起止读 Graph workspace lockVersion；旧 revision 或期间变化返回409 SEMANTIC_REVISION_CHANGED。对象／关系通过内核 readObject/readRelation 投影和参与者授权，不直接返回图原始属性。目录上限1000，超限明确报错；响应上限2MiB，不截断。
- 新 controller 与 createApp 守卫接入：host Bearer、实际 account session、写入同源、身份头拒绝；read DTO、命令 envelope、额外／重复参数、页码／大小／revision 校验。64KiB 请求限制。统一拒绝 x-(metaontoos-)?principal/workspace/role 等身份头。
- 共享 DTO `frontend/.../contracts/semantic-data.ts` 已在实现初期通知 Task2。
- HTTP 标识宽度按控制方最终澄清采用 JS string.length 1–128 UTF-16 units，拒绝首尾空白、控制、孤立 surrogate、斜杠、反斜杠、百分号、单独 . 与 ..；64 emoji 合法，128 emoji 拒绝。旧 kernel 200 限制不改。dataRevision=0 或无前导零1–20位十进制。
- 空页 totalPages=1，page 超出 totalPages 明确422 SEMANTIC_PAGE_OUT_OF_RANGE；默认20、最大50、页码上限1000000。

## TDD 证据

命令均在隔离 worktree 的 backend 执行，不运行主目录服务、不触碰现有3103/3104。

1. `npx tsx --test tests/ontology-kernel-platform-authority.test.ts`：初始4项 assertion RED，缺失平台函数；实现后4/4 GREEN。之后增加真实 production class 无session在无效DB地址下 fail-closed，5/5 GREEN。
2. `npx tsx --test tests/ontology-kernel-platform-service.test.ts`：初始2项 assertion RED；实现后2/2 GREEN。授权失败仍初始化Graph的测试 RED（1!=0）、空页总页数 RED（0!=1）后修复，4/4 GREEN。目录字段计数、批次修订变化、响应预算补充后5/5 GREEN。
3. `npx tsx --test tests/ontology-kernel-platform-http.test.ts`：初始2项 assertion RED；路由接入前 RED（404!=401）、未校验配置 RED（Missing expected rejection）；实施后4/4 GREEN。
4. Task3 实际 HTTP 暴露 namespaced 身份头缺口：先添加 `x-metaontoos-*` guard assertion RED（503!=422），扩展共享 regex 后4/4 GREEN，已通知 Task2 同步 proxy。
5. 自审异常 kind object：assertion RED（TypeError 没有422），补 typeof kind 后4/4 GREEN。
6. `npm run test:ontology-kernel-platform`：35/35 PASS（14新测试+21既有内核回归）。`npm run typecheck` PASS。`git diff --check` PASS（只有既有行尾转换提示，无diff错误）。后续若联合验收带来修复，在下方补记。

## 自审／限制

- 单测使用 transaction fixture 的部分只证明授权映射、HTTP协议和投影／修订检测控制流；真实 PostgreSQL 锁、实际 GoTrue 账号、真实 Neo4j 目录／写入必须以 Task3 证据为准。
- 未运行完整旧 npm test；控制方统一在独立验收库跑一次，避免并发修改同库。
- 未改旧本体模型、业务行为、生产配置／数据／容器；未改前端 UI、proxy 或验收 harness。
- 查询仅当前对象／关系目录分页与显式历史读回。通用路径、聚合、检索、模型迁移和生产恢复均不在本批。
- 读模型定义要求完整字段可见，目录 propertyCount 仅计入可见字段。目录不提供编辑入口。
- 原始 Graph 操作回执保留 committed／unknown；前置身份／授权未准入返回401/403，进入内核后的领域结果维持原 CommandResult。

## 联合验收补记

Task3 已反馈：三真实 GoTrue 账号，model publish／objects／relation／history／current revoke／logout／own／权限分离／独立 Neo4j readback／自身 backend restart 通过；真实阻塞 Neo workspace 锁后，HTTP 写持 PG 租约，并发 role revoke 与 logout 阻塞至 Graph commit 后生效，2/2 通过。此处为联合任务反馈，最终以 Task3 原始 receipt 和控制方报告为准。namespaced 身份头修复已由 Task3 复测。unknown 实际故障代理验收仍在进行。
