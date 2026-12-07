# #94 published 读路径修复（dev-published-read）

2026-11-30 · 分支 main（未 commit/stage）· 仅改 `backend/src/ontology/repository.ts` + 两个新增测试

## 1 结论

`mode=published` 的对象查询/预览/血缘/度量现在解析**语义内核的 active published 记录**；`mode=draft`/默认、写路径、kernel-less 部署仍解析 head（`auto-*` 草稿 → active → 旧镜像）。真实 #94 场景（head `auto-23` 无 `partner` release、active `snapshot-5` 有 formal 1.0/1.1）下，published 读取拿到含 release 的 active 模型，`openBoundObjectReader` 不再报 `RELEASE_NOT_FOUND`/`BOUND_SOURCE_UNAVAILABLE`，离线等价验证为 **3 行**（partner，release 1.0）。

本地固定服务未重启，因此 `http://127.0.0.1:3104/api/ontology/objects/query` 的线上进程仍是旧代码；重启后同一请求预期 200/3 行（依据见 §4）。

## 2 根因

`backend/src/ontology-kernel/service.ts:96-129` 的 `publishObjectRelease` 只写 published 记录 + `setActiveModel` 指针，**不写 `auto-*` 草稿**。而 `repository.ts:252-274` 的 `kernelModel()` 对所有查询固定先取 `internalDraft()`，再退到 `activeModelRecord()`，所有事务读共用这份快照（`:341`）。于是 published 查询拿到 head 模型：`backend/src/ontology/bound-data.ts:63-66` 在 `snapshot.model` 里找不到 `partner` 的 formal release → 404 `RELEASE_NOT_FOUND`（运行实例构建早于该 WIP，报 422 `BOUND_SOURCE_UNAVAILABLE`，语义相同）。head 里 `partner` release=0，active 里 release=1.0/1.1，所以 draft 200/3 行、published 0/28。

## 3 改动（`backend/src/ontology/repository.ts`，63+/17-）

1. `activePublishedRecord()`（`:191-199`）：`getActiveModel` → `getModel`；指针无记录 → 404 `MODEL_NOT_FOUND`；记录 `status!=='published'` → 409 `MODEL_NOT_PUBLISHED`。published 读不再接受「任意状态的 active 指针」。
2. `kernelModel(revision,snapshot,source:'head'|'published'='head')`（`:274-304`）：`source==='published'` 只走 active published 记录；**没有 active 时不回退 draft head**——除非 `snapshot.revision===revision` 的 bootstrap 窗口（与 head 的 bootstrap 同一窄条件，warn `KERNEL_PUBLISHED_BOOTSTRAP`），否则 404 `MODEL_NOT_ACTIVE`。head 分支顺序未变。
3. `transaction(fn,action,modelSource='head')`（`:350`）：`modelSource==='published'` 时用 `kernelModel(...,'published')` 构造快照（`:371-374`）；写事务 + published 抛 500 `INVALID_MODEL_SOURCE`。draft/default 保持 `source==='head'`。
4. `load(modelSource)`（`:420`）；`queryMeasure` 用同 mode 的快照取 measure 定义（`:478`，行与定义同版本）；`withBoundObjectReader` 由 `selection.mode==='published'` 派生（`:566-573`）；`lineage` published 同理（`:494+`）；`preview` 两个事务都按 `request.mode!=='local'` 选 published（`:626-641`），release 仍从当前模型取。

未改动 `backend/src/ontology-kernel/service.ts`（写路径）、`backend/src/data/**`、`backend/src/application/**`、`backend/src/identity/**`、`frontend/**`、`integrations/**`；保留工作树中他人对 `transaction` 读路径不加 `FOR UPDATE` 的改动（`:355-360`）。

## 4 测试证据

新增 `backend/tests/ontology-published-read.test.ts`（fake kernel，5 项，全部 pass）：

- published 选 active、head 选 internal draft；
- 无 active 不 fallback（404 `MODEL_NOT_ACTIVE`）；
- bootstrap 窗口（snapshot 就是该 revision）回退 snapshot；
- active 指针无记录 → 404 `MODEL_NOT_FOUND`；
- active 指针指向 draft → 409 `MODEL_NOT_PUBLISHED`。

新增 `backend/tests/object-query-published-kernel.test.ts`（一次性库 + 隔离 Neo4j namespace，真 `OntologyRepository.queryObject`）：head `auto-1`（2 行、无 release）、active `7`（含 formal release `1.0`、3 行）：

```
✔ published object queries read the active published model while draft reads the head
  published: matchingCount 3, modelVersion '1.0', rows Alpha/Beta/Gamma
  draft:     matchingCount 2, modelVersion null
  无 active 工作区（PG revision +1 模拟 kernel-only 指针移动）→ 404 MODEL_NOT_ACTIVE；draft 仍 2 行
```

回归（同一一次性库，全绿）：

- `tests/object-query.test.ts`（8 子项）→ **14 pass / 0 fail**（含上两项）
- `tests/registration-context.test.ts tests/object-state.test.ts tests/modeling-repository.test.ts` → **28 pass / 0 fail**
- `tests/bound-data.test.ts tests/repository.test.ts tests/round2-contract-http.test.ts tests/ontology-mirror-read.test.ts` → **28 pass / 0 fail**

命令（凭据只从私有 runtime config 读取，未落仓库）：

```
$env:METAONTOOS_NEO4J_ORIGIN=...; $env:METAONTOOS_NEO4J_NAMESPACE=p94-published-read3
node .local/scratch-db2.mjs "cd backend && node node_modules/tsx/dist/cli.mjs --test --test-concurrency=1 tests/object-query.test.ts tests/object-query-published-kernel.test.ts tests/ontology-published-read.test.ts"
# 14 pass / 0 fail
```

对 `partner` 是否有 200/3 行的判断：离线证据（`verification/prod-crosscheck-20261127/round2/agent-*.md`）已用 active 快照跑 `openBoundObjectReader/queryBoundObject` 得 3 行；本次改动就是让 published 走 active，且 e2e 证明 queryObject 在同样结构下返回 3 行。因此**重启后预期 200/3 行**；本次未重启，未做线上 HTTP 复测。

## 5 风险与边界

- **bootstrap 窗口**：kernel 刚启用/刚建工作区、PG 与 kernel revision 同步且尚无 active 时，published 读仍返回 PG 快照（与 head 的既有 bootstrap 一致）；active 一旦存在即强制 active。指针存在但记录缺失/非 published 是显式错误，不回退。
- **语义变化（符合预期）**：published 模式的 `lineage`/`preview`/`queryMeasure` 现在也读 active，前一版进程可能对「只在 head 的对象」的 published 预览返回过草稿内容，现在会 404/`unpublished`；这是发布权威边界的正确化。
- **状态读取**：`backend/src/data/object-state.ts:48-56` 的 published 状态会话从同一快照取 release；active 记录自带 release，`registration-context` 与 `object-state` 回归均通过。
- **typecheck**：`npm run typecheck --prefix backend` 当前因**其他 agent 并发修改**的 `backend/src/ontology-kernel/object-release.ts` 导致 `tests/object-release.test.ts`、`tests/ontology-kernel-object-release.test.ts` 报 `PropertyKind` 类型错误（与本任务无关）；本任务改动的 `repository.ts` 与两个新测试文件 0 error（错误清单中无它们）。
- 未做：`dev:restart`、commit/stage/push、`saveModel` 413 绕过、Neo4j 直写、真实 `partner` 的 HTTP 200 复跑（需重启）。
