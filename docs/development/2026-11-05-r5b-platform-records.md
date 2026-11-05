# R5b · 平台记录命令（T5.1，内核写路径，无迁移）

**日期：** 2026-11-05
**分支：** `feat/r5b-platform-records`（基线 `main` = `617e8fab`，含 R5a 合并 `d7f9e207` 与其后文档；PR #35，待合并）
**范围：** T5.1 平台记录命令——按当前活动已发布模型创建/更新业务对象、契约校验、并发 CAS、模型版本引用、写后读回、最近修订历史；工作台「业务对象」页平台记录维护入口；宿主白名单。
**迁移：** **无。** 平台记录的事实权威在语义内核（Neo4j）；本轮只扩展内核 store 的可选历史读取方法与数据侧服务/路由，不新增 PG 表、不改已应用迁移。

## 1 设计边界

- 平台记录不是新的存储权威：对象与 revision 只由 `OntologyKernelService.execute({kind:'putObject'})` 写入 Neo4j。数据侧服务只做请求校验、活动模型解析、回执映射与读回，**不直接 appendObject、不写 Cypher、不写 PG 业务事实**。
- 写入目标模型由 `typeId` 在**当前活动模型**中唯一解析：遍历已发布模型，取 `getActiveModel` 指向且 digest 匹配的版本；0 个 → `404 PLATFORM_OBJECT_TYPE_NOT_FOUND`；多个活动模型都声明该类型 → `409 PLATFORM_OBJECT_TYPE_AMBIGUOUS`（不猜测目标模型）。
- 值必须通过内核 `validateObject`：属性必须已声明、类型匹配、必填存在、关系字段按内核规则；未知属性/错误类型/缺必填都在写事务前拒绝。更新是**整条替换**：未提交的非必填字段会从新 revision 中消失，与内核 `putObject` 语义一致。
- 来源物化对象（`source` 存在）由映射写入，内核以 `SOURCE_OBJECT_READ_ONLY` 拒绝普通覆盖；工作台同时标记只读。
- 字段级授权沿用内核 `object:write`；删除该字段的权限、隐藏字段、会话/授权修订变化都由 `OntologyKernelService` 的授权 lease 检查。审计失败/授权失败不产生 operation marker 或 revision（内核事务回滚）。
- **删除暂不支持**：内核 `Command` 尚无删除语义。`DELETE /api/data/records/:typeId/:objectId` 在核验 `object:write` 后返回 `501 PLATFORM_RECORD_DELETE_UNSUPPORTED`，不伪造删除、不直接改 store。补齐删除需要内核命令扩展与 ADR（tombstone、关系处理、历史保留）。
- 不新增跨存储事务；回执即内核回执 + 内核读回。平台记录不是 PG 审计表，operation marker 仍在内核。

## 2 内核历史读取扩展（M1）

`KernelTransaction` 新增**可选**方法：

```ts
objectRevisionIds?(objectId: string, limit: number): Promise<number[]>
```

- Neo4j 实现按 `(:OntoKernelObject)-[:HAS_REVISION]->(:OntoKernelObjectRevision)` 倒序返回 revision 号，`ORDER BY r.revision DESC LIMIT $limit`；对象 ID 经 `key` 参数化，不拼接进语句。
- `limit` 必须在 1..50，否则 `INVALID_REQUEST`（在发送历史查询前拒绝）；行中的 revision 必须是 ≥1 的安全整数，否则 `STORE_PROTOCOL_FAILED`。
- `getObject` 语义不变（仍返回当前 revision 或指定 revision）。
- 其它 store/测试 fake 不实现该方法时，服务层返回 `503 HISTORY_UNAVAILABLE`，**不伪造历史**。实现方的单元测试用注入 fetch 固定查询形状（见 §7）；真实 Neo4j 端到端为 opt-in，本轮未在固定实例上运行。

## 3 API 合同

所有路由在 `api/data` 下，经官方 dsh 的 `data-api` 宿主转发；调用者不能声明身份。

### 3.1 写入/更新

`POST /api/data/records/:typeId`

```json
{
  "objectId": "device-1",
  "values": {"name": "设备一", "amount": 2, "enabled": true},
  "expectedRevision": 0,
  "operationId": "6b1d4a3e-..."
}
```

- 严格 shape：只允许这四个键；未知键、缺失键、非对象 values、超过 200 个字段、非 string/number(finite)/boolean 值、超过 64 KiB 都返回 `422 INVALID_PLATFORM_RECORD`。
- `expectedRevision=0` 表示创建；对象已存在 → `409 REVISION_CONFLICT`。`>0` 表示更新；当前 revision 不等于它 → `409 REVISION_CONFLICT`。
- 成功返回：

```json
{
  "state": "committed",
  "operationId": "...",
  "receipt": {"kind": "putObject", "entityId": "device-1", "revision": 1},
  "model": {"modelId": "supply", "version": "1", "digest": "..."},
  "record": {"objectId": "device-1", "typeId": "device", "model": {}, "revision": 1, "values": {}},
  "replayed": false
}
```

- 幂等：同一 `operationId` + 同一内容重放返回同一回执（`replayed=true`），不产生第二 revision；同一 `operationId` + 不同内容 → `409 OPERATION_CONFLICT`。重放时从该操作创建的不可变 revision 重建原 payload，因此活动模型之后变化也能返回原回执。
- 内核结果未知（提交响应丢失）→ `503 PLATFORM_RECORD_COMMIT_UNKNOWN`；响应明确要求用同一 operationId 重试或读回核对，不自动重试。
- 内核拒绝（字段/模型/来源只读/授权）→ 映射为 403/409/422，code 保留内核 code（如 `UNKNOWN_PROPERTY`、`REQUIRED_PROPERTY`、`PROPERTY_TYPE`、`SOURCE_OBJECT_READ_ONLY`、`FORBIDDEN`）。

### 3.2 读回

`GET /api/data/records/:typeId/:objectId`

- 通过内核 `readObject` 读取当前 revision，含 `objectId/typeId/model/revision/values`，有来源时含去掉 `keyDigest` 的 `source`。
- 对象不存在、或对象当前类型与 `:typeId` 不一致 → `404 PLATFORM_RECORD_NOT_FOUND`；无 `object:read` → 403。

### 3.3 历史

`GET /api/data/records/:typeId/:objectId/history[?limit=1..20]`

- 默认 20，最大 20；重复/未知参数 → `422 INVALID_PLATFORM_RECORD`。
- 返回 `{objectId, typeId, limit, truncated, revisions:[{revision,typeId,model,values,source?}]}`，revision 倒序。
- `truncated=true` 表示达到了请求上限，可能还有更早版本；不表示历史完整。
- store 不支持 `objectRevisionIds` → `503 HISTORY_UNAVAILABLE`；某版本读不到 → 同样明确失败，不跳过、不续造。

### 3.4 删除

`DELETE /api/data/records/:typeId/:objectId`

- 核验当前身份的 `object:write` 后返回 `501 PLATFORM_RECORD_DELETE_UNSUPPORTED`。
- 该入口保留用于明确暴露内核缺口；不会返回假的 `deleted:true`。

## 4 权限与宿主

- 后端所有请求仍要求宿主令牌与平台会话；`PlatformAuthority` 生成授权 lease，内核逐字段检查 `object:read/object:write`。
- 宿主 `data-api` 新增固定路由白名单：
  - `POST /records/:typeId`
  - `GET|DELETE /records/:typeId/:objectId`
  - `GET /records/:typeId/:objectId/history`
- type/object 段沿用 `validSemanticId`（≤128、无控制字符/`%`/反斜杠、非 `.`/`..`）；未知路径 404，非白名单方法 405；GET 不接受任何查询参数（history 的 `limit` 也由后端处理，宿主只允许无查询的 history 路由）；POST 体上限 64 KiB，仍拒绝身份头/身份字段。
- 不提供任意 Cypher/SQL、任意 URL 或绕过应用中心的业务写动作入口。

## 5 工作台

「数据中心 → 业务对象」在已发布模型列表下方新增「平台记录」面板（`PlatformRecordsPanel`）：

- 使用目录中标记为当前版本的活动模型；通过内核模型读取接口加载属性定义（名称/属性 ID/kind/必填），据此生成表单，不手写字段。
- 创建/更新共用表单：对象 ID、按属性输入（number 用 decimal 键盘、boolean 必须明确选择是/否、date 用日期输入），显示提交修订；读取已有记录后预填并按其 revision 更新。
- 提交后显示内核回执、operationId、读回值、是否重放；`REVISION_CONFLICT`/`OPERATION_CONFLICT` 显示“其他写入已更新该记录”，提供重新读取；未知结果显示“可能已提交、用同一操作标识重试或读回核对”。
- 历史按钮读取 ≤20 个 revision，按修订展示模型与字段值；超过上限明确“可能还有更早版本”。
- 删除按钮始终可见并附“内核暂不支持删除平台记录”的说明；点击后展示 501 code，不隐藏缺口。
- 来源物化记录显示只读提示并禁用提交；无权限/模型定义不可读/历史不可用都显示明确错误态。
- 窄屏（≤760px）单列布局；表格/字段使用 `overflow-wrap:anywhere` 避免横向溢出。

## 6 与 T5.2/T5.4 的边界

- T5.1 只解决**平台记录的直接维护**。应用中心的授权/确认动作对接（T5.2）仍未实现；平台记录面板不组织业务写动作，也不替代应用中心。
- T5.4 只完成了“记录维护入口与回执/读回/历史界面”的部分；完整浏览器走查、截图与生产发布仍未做。

## 7 验证（真实运行，2026-11-05）

```text
npm run typecheck --prefix backend                         # 0 error
npx tsx --test tests/platform-records.test.ts              # 10/10 pass
npx tsx --test tests/ontology-kernel*.test.ts              # 81 tests, 78 pass, 0 fail, 3 skip
                                                           #   （skip 为未设置 METAONTOOS_NEO4J_ORIGIN 的真库套件）
node --test integrations/dsh-workbench/test/data-api-host.test.mjs  # 33/33 pass
npm run typecheck --prefix frontend                        # 0 error
node --test frontend/packages/workbench/tests/*.test.mjs   # 639/639 pass
npm run build --prefix frontend                            # 通过
npm test --prefix backend                                  # 453 tests, 436 pass, 17 fail
                                                           #   （全部为既有 METAONTOOS_ACCEPTANCE_MUTATIONS 环境守卫）
```

新增覆盖：

- `tests/platform-records.test.ts`（10 项）：创建/更新 + 读回；同 operationId 重放不产生第二 revision；不同 operationId + 旧 revision 冲突；未声明/缺必填/类型错误/非法 shape；活动模型不存在/多活动模型歧义；活动模型切换后重放仍返回原回执；字段级写授权拒绝且无 marker；历史倒序/上限/`HISTORY_UNAVAILABLE`；删除明确 501 且不改对象；类型不匹配/缺失 404。
- `tests/ontology-kernel-history-neo4j.test.ts`（3 项）：注入 fetch 固定 `objectRevisionIds` 的倒序、参数化、limit 1..50 预检和坏行失败；不替代真实 Neo4j 端到端。
- `integrations/dsh-workbench/test/data-api-host.test.mjs` 新增 1 项：固定路由/方法/身份/查询/64 KiB 上限与 409/501 透传。
- `frontend/.../platform-records-components.test.mjs`（8 项）：创建 payload（类型转换 + expectedRevision 0）、更新 payload（revision 预填）、冲突与重新读取、历史/失败态、删除不支持、无权限/模型定义不可用、业务对象入口挂载、窄屏单列。
- `frontend/.../http-platform-records-service.test.mjs`（3 项）：固定同源路径与请求体、404→null、错误 code 保留、回执/降序/2xx 删除等不一致响应拒绝。

未执行：`dev:restart`、`migrate:*`、真实 Neo4j 端到端（`METAONTOOS_NEO4J_ORIGIN` 未设置）、浏览器走查/截图、生产发布；CI 仍因 GitHub Actions 账单停摆未运行。

## 8 未解决与边界

- **删除未支持**：需要内核 `Command` 扩展与 ADR；本轮只返回 `PLATFORM_RECORD_DELETE_UNSUPPORTED`。
- **历史接口可选实现**：`objectRevisionIds` 只有 Neo4j store 实现；不实现的 store 返回 `HISTORY_UNAVAILABLE`，不伪造历史。真实 Neo4j 历史查询本轮以注入 transport 验证，未在固定实例跑端到端。
- **活动模型解析依赖 `listPublishedModels`**：超过 1000 个已发布版本时 store 会拒绝（既有上限）；多活动模型包含同一类型时明确歧义，不在 UI 猜测。
- **更新是整条替换**，不是字段级 patch；非必填字段未提交即从新 revision 移除。
- **无独立平台记录表/跨记录查询/PG 审计**：事实在内核，按对象读回；列表检索仍走既有语义目录/客体查询。
- **关系记录未纳入**：T5.1 只写对象；关系维护需要单独契约与 UI。
- **应用中心协同（T5.2）未做**；平台记录不组织业务写动作。
- **模型定义读取依赖内核模型读接口**：无 `model:read` 或内核不可用时，表单不可用并明确报错。
- CI 待账单恢复；本轮未修/未重跑 CI，未合并 PR，未发布生产。

## 9 提交

- `8a46cc63` `feat(kernel): add bounded object revision history read`
- `c9b8386a` `feat(data): add platform record commands over the kernel write path`
- `2a58a82b` `feat(workbench): maintain platform records with CAS and history`
- `7ec4a4cb` `fix(data): authorize before platform record replay probe`（先核验 `object:write` 再探测 operation marker）
- `956b8ee6` `fix(workbench): expose platform record conflict codes`（冲突提示使用稳定 code，而非字符串匹配）
- 文档随本记录提交。
