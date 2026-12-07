# round2 · published 夹具排查（fixture-published）

- 生成时间：2026-11-30（本地固定实例 3103/3104，`local-ontology`，head `auto-23`@r28，active `snapshot-5`@r6）
- 结论一句话：**本地 `mode=published` 0/28 不是夹具缺失，是读路径缺陷**——published 与 draft 共用同一份「内核 head 草稿」快照，而对象发布只写 active 的 published 记录。因此即使 active 里已有合法正式 release，published 查询仍 422。
- 夹具执行结果：**未执行**（无安全写入通道），已交可复跑脚本 + 用产品自身读路径做的离线证明（注入 release 后返回 3 行）。本次**未修改任何本地数据**。
- 关联：GitHub #94 / A-B-01（应用中心固定 published，故应用查询必然 422）。

---

## 1 实测证据

### 1.1 同一对象、同一份数据：draft 200、published 422

`partner`（3 个 inline binding，各 1 行）实测（`fixtures/evidence/fixture-published-status.json`）：

| 查询 | HTTP | 结果 |
| --- | --- | --- |
| `mode=draft` | **200** | `totalRows=3`，`rows=3` |
| `mode=published` | **422** | `code=BOUND_SOURCE_UNAVAILABLE`，`message=指定正式版本不可读取。` |
| `mode=published&version=1.1` | **422** | 同上（版本已指定仍不可读） |

### 1.2 关键异常：active 里明明有 `partner` 的正式 release

`GET /api/ontology/kernel/models`（经宿主 `/metaontoos-platform/ontology-kernel-api`）列出本工作区模型记录：

| version | revision | status |
| --- | --- | --- |
| `22` | 23 | published |
| `23.1` | 4 | published |
| `23.2` | 2 | draft |
| `auto-23` | **28** | **draft（head，被所有读取优先使用）** |
| `snapshot-4` | 5 | published |
| `snapshot-5` | **6** | **published（active 指针）** |

release 日志对比（`fixtures/evidence/release-visibility.json`、`fixture-published-status.json`）：

| 模型 | 对象数 | bindings | 带 objectId 的 release | 其中 `partner` |
| --- | --- | --- | --- | --- |
| head `auto-23` | 41 | 40 | 2（`object-poc-material:v1.0`、`object-create-ab7ec79e-…:1.0.0`；另有 1 条无 objectId 的 `1.0`） | **无** |
| active `snapshot-5` | 34 | 35 | 4（上面 2 条 + `partner:1.0`、`partner:1.1`） | **1.0、1.1（各 bindings=3、sources=5，`publication=formal`，`deleted=false`，publishedAt 2026-11-25T20:33:42Z / 20:36:10Z）** |

`partner` 的两条 release 是**正式 release**（`publication=formal`、`deleted=false`、`mappedObjectPresent=true`，与工作台「发布对象」产物一致），已成功写入 active 且 active 就是当前激活版本。但它们不在 head 草稿里，而 published 读只解析 head 草稿 → 422。这就是「有正式发布版本却读不到」的直接反证：**若夹具缺失，active 的 release 本应让 published 成功**。

### 1.3 离线复现（用产品自己的读函数，不经过 HTTP）

`fixtures/fixture-published.ts plan` 直接 `import` 产品模块 `backend/src/ontology/bound-data.ts`（`openBoundObjectReader`）与 `backend/src/ontology/object-query.ts`（`queryBoundObject`），喂入从内核取回的真实定义，用 stub tx（任何 `execute` 都会抛错，证明未碰数据库）：

| 输入模型 | 结果 |
| --- | --- |
| head `auto-23` 原样 | **失败**：无 partner release（工作树源码：`RELEASE_NOT_FOUND`/404；运行实例：`BOUND_SOURCE_UNAVAILABLE`/422） |
| active `snapshot-5` 原样 | **成功**：`resolved=2`、`rows=3`、`modelVersion=1.1` |
| head `auto-23` + 注入 1 条 `partner:1.2` 正式 release | **成功**：`resolved=1`、**`rows=3`**、`modelVersion=1.2`，来源为 3 个 inline binding 各 1 行 |

第三行就是「夹具长什么样、够不够」的证明：一份从 head 定义派生的 `partner` release（3 bindings / 3 sources，全部 inline，无文件资产依赖）足以让 `mode=published` 返回 200 语义与 3 行。**所以夹具本身没有问题，缺的是「写进去」和「读出来」两条链路。**

---

## 2 为什么本地造不出这个夹具（阻塞点）

| 通道 | 结果 |
| --- | --- |
| `POST /api/ontology/kernel/commands` `{kind:"saveModel"}` | **HTTP 413「请求超过 256 KiB。」**。head 定义 291,464 B，加 release 后命令体 **294,360 B** > 上限 **262,144 B**。宿主代理先拦（`integrations/dsh-workbench/src/semantic-api-host.mjs:240`），后端对 `/api/ontology/kernel/` 设同样的 bodyLimit（`backend/src/app.ts:382`），**直连 3104 也绕不过** |
| `POST /api/ontology/kernel/commands` `{kind:"publishObjectRelease"}` | 必拒：`backend/src/ontology-kernel/service.ts:111` 要求 source draft 与 active 除目标对象外摘要一致；head 41 对象 vs active 34 对象 → `OBJECT_SCOPE_VIOLATION`。**而且它成功也只写新的 published 记录并切 active（`:124-128`），读路径仍优先 head 草稿 → 写了也读不到**（1.2 的实测就是它写过之后的现状） |
| `POST /api/ontology/model/publish`（legacy） | 会把 head 草稿永久变 published 并切 active（不可撤销），且不新增 release → 拒绝 |
| `PUT /api/ontology/model`、`modeling/command`、`import` 等 legacy 写 | `assertLegacyWritable()`（`backend/src/ontology/repository.ts:314-316`，默认 `retired`）→ 410 `LEGACY_MODELING_RETIRED` |
| 直接写本地 Neo4j（127.0.0.1:57443） | **不做**：绕过内核不变式、与其他 agent 并发取证冲突、回滚不属受支持路径 |

结论：在不改读路径、不直写图数据库的前提下，本实例**没有**能创建「可见 published release」且可安全回滚的官方通道，按任务约定「无法安全回滚就不执行，只交脚本与阻塞说明」。

---

## 3 最小复现（3 步，0 写入）

```powershell
cd D:\Hermes\Workspace\10_Projects\MetaPlatform-Ontology
# 1) 现状：head/active 的 release、draft vs published 的实测差异
backend\node_modules\.bin\tsx.cmd verification\prod-crosscheck-20261127\round2\fixtures\fixture-published.ts status
# 2) 离线证明：head 失败 / active 成功 / head+release 成功（含行数）
backend\node_modules\.bin\tsx.cmd verification\prod-crosscheck-20261127\round2\fixtures\fixture-published.ts plan
# 3) 记录写入被拒的证据（413，不产生任何写入）
backend\node_modules\.bin\tsx.cmd verification\prod-crosscheck-20261127\round2\fixtures\fixture-published.ts apply
```

期望：`status` 输出 `live.published.status=422`、`activeReleasesForTarget=['1.0','1.1']`、`headReleasesForTarget=[]`；`plan` 输出 `verdict.fixtureSufficientOffline=true`、`verdict.liveFailureIsMissingRelease=true`；`apply` 输出 `response.status=413`、`applied=false`。

HTTP 等价复现（直连 3104，需 `backend-config.json` 的 `apiToken`）：

```bash
TOKEN=<apiToken>
curl -s -o /dev/null -w '%{http_code}\n' -X POST http://127.0.0.1:3104/api/ontology/objects/query \
  -H "authorization: Bearer $TOKEN" -H 'content-type: application/json' \
  -d '{"request":{"objectId":"partner","mode":"draft","page":1,"pageSize":3}}'        # 200
curl -s -X POST http://127.0.0.1:3104/api/ontology/objects/query \
  -H "authorization: Bearer $TOKEN" -H 'content-type: application/json' \
  -d '{"request":{"objectId":"partner","mode":"published","page":1,"pageSize":3}}'    # 422 BOUND_SOURCE_UNAVAILABLE
```

---

## 4 夹具设计（脚本已实现，未执行写入）

- 目标对象：**`partner`**（复用现有 3 个 inline binding/source，不新建业务目录、不动资产）。
- 夹具内容：在 head 定义（`auto-23`@r28）的 `sections.releases` 与 `sections.source.releases` 各追加 1 条 `publication:"formal"`、`version:"1.2"` 的 release；`snapshot` 由产品函数 `objectDraftSnapshot(headModel,'partner')` 生成（与工作台发布同源），字段为 `objectId/objectName/objectKey/version/note/scope/publication/publishedAt/snapshot`——读路径只依赖 `version`、`snapshot`、`deleted`、`boundFilePins`，而 `partner` 走 inline 来源、无需 `boundFilePins`。
- 写入命令形态：`POST /api/ontology/kernel/commands`，`{kind:"saveModel", expectedRevision:28, payload:{definition: head+release}}`（约 294 KB → 被 413 拒）。经宿主代理 `/metaontoos-platform/ontology-kernel-api/commands` 提交（直连 3104 的 `/api/ontology/kernel/commands` 上限相同）。
- 为什么必须整模型保存：内核没有「只加一条 release」的命令；`publishObjectRelease` 又要求 source 与 active 除目标对象外一致且只写 active。
- `plan` 的三段离线读已证明：**同一份 release 若出现在读路径解析到的模型里，published 立即返回 3 行**。

脚本命令：

| 命令 | 行为 | 是否写入 |
| --- | --- | --- |
| `status` | 内核 head/active、release 计数、draft vs published 实测 | 否 |
| `plan` | 拉定义 → 离线读 head/active/head+release → 体积与通道判定 → 写 `evidence/fixture-published-plan.json` | 否 |
| `apply` | 预检后发官方命令；被拒（413 等）只落证据，不重试、不绕过 | 尝试（本次被拒，服务端无写入） |
| `rollback` | 需 `evidence/fixture-published-state.json`；`saveModel` 写回 `previousDefinition`（`expectedRevision=appliedRevision`） | 仅 apply 成功后 |

---

## 5 已执行 / 未执行、修改前后数据、回滚方式

### 5.1 执行状态

| 项 | 状态 |
| --- | --- |
| `status` / `plan` | 已执行（只读），证据：`fixtures/evidence/fixture-published-status.json`、`fixture-published-plan.json` |
| `apply`（写夹具） | **已执行但被拒绝**：HTTP 413，`applied=false`；证据：`fixtures/evidence/fixture-published-apply.json` |
| 数据写入 | **零**：未产生 `evidence/fixture-published-state.json`；`kernel head revision` 前后均为 28，active 均为 6，release 日志条数不变 |
| `rollback` | 未执行（无 state 文件可回滚，也没有需要回滚的数据） |

### 5.2 修改前后数据

| 数据 | 修改前 | 修改后 |
| --- | --- | --- |
| head `auto-23` | revision 28，draft，41 objects / 40 bindings | 不变（28，41/40） |
| active `snapshot-5` | revision 6，published，34 objects / 35 bindings | 不变 |
| release 日志 | head 2 条带 objectId、active 4 条 | 不变 |
| 业务数据（138 份资产 / 13,604 条） | — | 未触碰 |
| 工作区/模型 | — | 未新增版本、未改 active 指针 |

### 5.3 若有官方通道可用，回滚方式

`apply` 成功时会写 `evidence/fixture-published-state.json`（`previousDefinition`、`previousRevision`、`appliedRevision`），`rollback` 用 `saveModel` + `expectedRevision=appliedRevision` 写回原定义。**注意**：内核只增不改 revision，回滚后 head revision 会变成 30（不是 28），版本名仍是 `auto-23`；`saveModel` 保留历史 revision，但**没有「撤销一次草稿写入」的语义**，回滚只是写回等价内容。所以即便通道放开，也只建议在本地一次性取证后立刻回滚并复测 0/28 现象是否恢复。

---

## 6 根因与产品缺陷判定

### 6.1 读路径（已确证）

- `backend/src/ontology/repository.ts:252-260`：`kernelModel()` 顺序是 **① `internalDraft()`（`auto-*` draft）→ ② `activeModelRecord()` → ③ PG 旧镜像**；`:257-260`：
  ```ts
  const draft=await this.internalDraft();
  if(draft)return restoreOntologyModel((await this.waitForChannelRecord(draft.version,revision)).definition);
  const active=await this.activeModelRecord();
  if(active)return restoreOntologyModel(active.definition);
  ```
- `:341`：所有模型读取（含 `queryObject`）都用这份快照：`snapshot=route.target==='kernel'?{...workspace.snapshot,revision:liveRevision,model:await this.kernelModel(...)}:…`
- `backend/src/ontology/bound-data.ts:64-66`：`mode=published` 只在这个快照的 `releases` 里找 release，找不到就 422（工作树 WIP 版本为 404 `RELEASE_NOT_FOUND`，语义相同）。

### 6.2 写路径（已确证）

- `backend/src/ontology-kernel/service.ts:96-129` `publishObjectRelease`：source 必须是 draft（`:106`）、且与 active 除目标对象外摘要一致（`:111`）；生成 `nextVersion=nextSnapshotVersion(...)`（`:115`），`applyObjectRelease({source: sourceRecord.definition, releases: activeReleaseLog(activeRecord.definition), ...})`（`:124`），最后 `tx.saveModel({definition,revision,status:'published'})` + `tx.setActiveModel(...)`（`:127-128`）。
- 即：**对象发布只写一条新的 published 记录并切 active 指针，永远不写 `auto-*` 草稿**。
- `frontend/packages/workbench/src/features/ontology/kernel/workspace-state.ts:225-245` 调用正是它；`frontend/packages/workbench/src/features/application/AppPage.tsx:124` 应用查询固定 `mode:'published'`。

### 6.3 缺陷（可直接开 issue）

> **published 读取与对象发布使用不同的模型记录**：只要工作区存在 `auto-*` 内部草稿（编辑中的常态），`mode=published` 就只能看到草稿里恰好带有的 release（本工作区是 3 条 legacy PG 镜像产物），看不到任何通过工作台「发布对象」写入 active 的正式 release。表现为「对象有正式版本、active 也是它，但 published 查询 422」，并且应用中心固定按 published 读 → 应用查询全部 422（A-B-01 / #94）。**这是产品缺陷，不是验收夹具缺失。**

### 6.4 候选修复方向（供 owner 选型，本次不改代码）

1. **读侧合并**：`mode=published` 时 release 从 active published 记录解析，working 数据仍取草稿；或把 active 的 release 日志（按 objectId+version 去重）合并进读快照。最小、风险最低，能直接救应用中心。
2. **写侧同步**：`publishObjectRelease` 之后把 release 也追加进 head 草稿（或让草稿重建时从 active 继承 release 日志）。
3. **诊断兜底**：release 日志分叉时返回可区分错误码（如 `RELEASE_NOT_IN_HEAD`）并在工作台提示「需重新保存草稿」，避免把「发布成功但读不到」静默成 422。

附带问题（同批证据）：draft 查询成功时响应 `modelVersion` 仍为 `null`（status 证据），published 成功时也无法从响应判断实际读取的版本号——不利于「明白读了哪个版本」，建议一并在读路径修复。

### 6.5 代码/运行漂移提示

- 运行实例返回 `BOUND_SOURCE_UNAVAILABLE`/422，而工作树源码（含他人未提交 WIP）是 `RELEASE_NOT_FOUND`/404。`git show HEAD:backend/src/ontology/bound-data.ts` 与实例一致（422/`BOUND_SOURCE_UNAVAILABLE`），**结论不受影响**；但报告/复现需注明实例构建早于工作树。
- 本代理未修改 `backend/src/**`、`frontend/**`；工作树中的 `M backend/src/ontology/bound-data.ts`、`M backend/src/ontology/object-query.ts`、`?? backend/tests/object-query-decimal.test.ts` 为**他人未提交改动**，未 stage、未回滚。

---

## 7 产物清单

| 文件 | 说明 |
| --- | --- |
| `verification/prod-crosscheck-20261127/round2/fixtures/fixture-published.ts` | 主脚本（`status`/`plan`/`apply`/`rollback`），tsx 运行，复用产品读函数 |
| `…/fixtures/lib/local-api.mjs` | 本地 API 封装（配置读取、dev-login、宿主代理、对象查询） |
| `…/fixtures/probe-release-visibility.mjs` | head/active release 可见性对照探测 |
| `…/fixtures/evidence/fixture-published-status.json` | §1.1 的实测证据（draft vs published、head/active release 计数） |
| `…/fixtures/evidence/fixture-published-plan.json` | 离线三档读的证明 + 体积/通道判定 |
| `…/fixtures/evidence/fixture-published-apply.json` | 413 拒绝证据（无写入） |
| `…/fixtures/evidence/release-visibility.json` | head vs active release 日志全量对照 |
| `…/fixtures/{inspect-state,probe-kernel-head,probe-head-sections}.mjs` + `evidence/{inspect-state,archive-model,kernel-head,head-sections}.json` | 先期只读探测（archive 快照、内核 head/active 定义与计数） |

复跑要求：`backend/node_modules/.bin/tsx.cmd`（tsx 4.23.15），Node 26；实例在线；**不要**在没有 lead 决策前对生产/其它工作区执行 `apply`。

---

## 8 未解决 / 需 lead 决策

1. 需产品侧修读路径（6.4 方案 1/2），否则应用中心 published 永远 422；本代理不改产品代码。
2. 若必须在本机造出可见夹具取证，只能选：a) 授权直接写本地 Neo4j（绕过内核不变式，需接受回滚不受支持）；b) 先在读路径修复分支上验证；c) 临时把应用中心改 draft 读压测（会泄露未发布语义，不建议作为验收结论）。
3. `publishObjectRelease` 的 `OBJECT_SCOPE_VIOLATION` 前置条件（head 与 active 必须只差目标对象）本身可能过严：正常编辑中 head 会领先 active 多个对象，导致「发布对象」对这类工作区不可用——建议产品一并评估（这是本次无法用该命令造夹具的直接原因）。
