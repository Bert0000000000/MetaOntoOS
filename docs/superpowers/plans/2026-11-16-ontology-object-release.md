# 本体对象版本发布（C 方案）— 后端第一阶段

日期：2026-11-16  
状态：后端、API、宿主与工作台对象发布入口已实现；固定实例（临时数据隔离）HTTP/UI 验收通过  
分支：`main`（`05f2b079`、`e8b92f44`、`573fa960`）

## 1 目标与不可退让的语义

产品已确认 C 方案：

- **对象版本是唯一发布单元**；一个对象发布时，只冻结该对象及其拥有的结构、起点关系、动作、编排、绑定、规则与语义引用。
- **整模型版本是派生的发布快照**，供数据中心、应用中心、AI 中心读取；它不是可编辑版本，也不允许绕过对象发布直接改。
- 历史不可变；回退通过“以历史对象版本内容创建新版本”完成，不移动旧版本。
- 迁移以当前已发布整模型为基线，不伪造更早的对象版本。

后端命令、校验、API、宿主契约与工作台对象页发布入口均已实现；固定实例（临时数据隔离）的 HTTP/UI 验收见 `docs/verification/2026-11-16-object-release.md`。

## 2 现有实现事实（必须兼容）

- 内核权威：`backend/src/ontology-kernel/`，Neo4j；`ModelRecord` 保存整模型 `ModelDefinition`，`saveModel`/`publishModel` 已有 CAS、幂等 operation、active 指针。
- 写事务有工作区级锁（`Neo4jKernelStore.transaction` 先递增 workspace 节点 `lockVersion`），因此对象发布、快照写入、active 指针移动可在**同一事务**内完成。
- 前端已有对象级发布快照工具：
  - `frontend/packages/workbench/src/services/object-publication.ts` 的 `objectDraftSnapshot`、`objectPublicationState`、`formalObjectReleases`。
  - `OntologyModel.releases` 类型与 `ObjectVersions.tsx` 只读归档 UI。
  - 内核投影 `frontend/packages/workbench/src/services/ontology-workbench-projection.ts:181` 固定 `releases: []`；本阶段由 `sections.source.releases` 镜像供工作台读取，未改投影层。
- 前端命令契约：`frontend/packages/workbench/src/contracts/ontology-kernel.ts`；HTTP 服务：`.../services/http-ontology-kernel-service.ts`；宿主代理白名单：`integrations/dsh-workbench/src/semantic-api-host.mjs`。
- 当前 `Command` 只有 `saveModel|publishModel|activateModel|adoptRecognitionCandidates|putObject|putRelation`。

## 3 设计：对象发布日志 + 整模型快照（不新增 Neo4j 节点）

不新增图节点类型、不做数据库迁移。对象发布历史保存在模型定义的 `sections.releases`（数组），并镜像到 `sections.source.releases`，因为工作台投影和 `ObjectVersions.tsx` 从 `OntologyModel.releases` 读取。

每次对象发布：

1. 读取 active 已发布快照与 source 草稿（同一工作区事务）。
2. 校验 source 相对 active **只改动了目标对象拥有的部分**；其余结构必须逐字节等价。
3. 取 active 的 release 日志（优先 `sections.releases`，不存在或为空时回退 `sections.source.releases`），追加一条新 release（对象版本、对象快照、发布时间、发布人、说明、`publication:'formal'`、`simulated:false`、快照版本/修订/摘要）。
   - **`publication:'formal'` 是必须字段**：工作台 `formalReleases` 只认 `publication==='formal'` 的条目；缺了它，发布日志会被当作非正式记录过滤掉，UI 仍显示“未发布草稿”。
   - **`simulated:false` 也必须写**：`formalReleases` 会排除 `simulated===true` 的条目，显式写 false 可避免旧客户端/旧记录造成歧义。
4. 生成新的整模型快照：
   - `modelId` 不变；
   - `version` 为下一个快照版本（当前 active 为 `22`，下一个为 `23`）；
   - `revision = active.revision + 1`；
   - `status = published`；
   - 内容为 source 的定义，但版本改为新快照版本、`sections.releases` 与 `sections.source.releases` 更新为新日志；
   - `sections.snapshot = {revision: newRevision, updatedAt: publishedAt}`（model-reader 用它报告快照时间，不能用旧草稿时间）。
   - `digest = canonicalDigest(definition)`。
5. `tx.saveModel(record)` + `tx.setActiveModel({modelId,version,digest})`。
6. 写 operation marker，返回 receipt。

这样：对象版本在 release 日志中是权威记录；整模型快照是发布产物；消费者继续只读 active 快照。

## 4 新命令契约

```ts
type PublishObjectReleasePayload = {
  modelId: string;
  objectId: string;
  version: string;                 // 对象版本，例如 "1.3"；不要带 v 前缀也行，保持原样
  source: {modelId:string;version:string;revision:number};
  release: {
    objectId: string;
    objectName?: string;
    objectKey?: string;
    version: string;
    note?: string;
    scope?: string;
    publication?: 'formal';          // 服务端强制写 'formal'
    snapshot: Record<string, unknown>; // 必须等于 objectDraftSnapshot 的 JSON
  };
};
```

命令：

```ts
{
  workspaceId: string;
  operationId: string;
  expectedRevision: number;        // active 快照的 revision，不是 source 的
  kind: 'publishObjectRelease';
  payload: PublishObjectReleasePayload;
}
```

receipt：

```ts
{kind:'publishObjectRelease', entityId:modelId, revision: activeRevision + 1}
```

成功后再 `auth.recheck()`。idempotency 复用现有 operation marker：相同 operationId + principal + digest 返回旧 receipt。

## 5 发布校验（后端必须做，不能只信前端）

### 5.1 source 与 active

- `tx.getActiveModel(modelId)` 必须存在；加载 active record，要求 `published`，`record.revision === expectedRevision`，否则 conflict。
- 加载 `source` record；要求存在、`status==='draft'`、`definition.modelId===modelId`、`record.revision===payload.source.revision`，否则 `SOURCE_NOT_DRAFT` / `SOURCE_OUTDATED` / `SOURCE_NOT_FOUND`。
- source 与 active 必须不同；目标对象在 source 中必须存在（新增对象也允许，版本从 `1.0` 开始由前端决定）。

### 5.2 只允许目标对象变化

实现一个规范化投影 `definitionOutsideObject(definition, objectId)`，它保留“所有不属于目标对象的内容”：

- `objectTypes`：去掉 `id===objectId` 的对象；其余按 id 排序。
- `relationTypes`：去掉 owner 为目标对象的关系；owner 规则：`relation.from`，否则 `relation.roles[0]?.objectTypeIds[0]`；其余按 id 排序（两端都排序，避免只读顺序差异造成误判）。
- `sections`：
  - 深拷贝；
  - 删除 `sections.snapshot`（顶层快照元数据，revision/updatedAt 会变）；
  - 删除 `sections.releases`；
  - 删除 `source.releases`；
  - 删除 `source.snapshot`（若存在）；
  - `source.working` 中每个数组先补齐为 `[]`（`objects/relations/actions/flows/bindings/rules/identityRules/valueRules/measures`），再删除 `objectId===objectId` 的条目；`relations` 按 `from` 删除；`objects` 按 `id` 删除；
  - `source.semantics` 缺失时按 `{items:[]}` 归一；不修改内容（第一阶段要求语义引用不变；若对象变更需要改语义，明确拒绝并提示后续阶段）。
- 其他 sections 原样保留。

要求：

```ts
canonicalDigest(definitionOutsideObject(source.definition, objectId)) ===
canonicalDigest(definitionOutsideObject(active.definition, objectId))
```

否则返回 `OBJECT_SCOPE_VIOLATION`（409 或 rejected，沿用命令错误风格），消息必须明确“一次只能发布一个对象；请拆分其他对象的修改”。

同时要求目标对象确实有变化；若投影相同且目标对象也相同，返回 `NO_OBJECT_CHANGES`。

### 5.3 release 校验

- `release.objectId === objectId`，`release.version === payload.version`。
- 对象版本必须匹配 `^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(\.(0|[1-9][0-9]*))?$`，长度 ≤32；否则 `INVALID_OBJECT_RELEASE`。该规则与 `frontend/packages/workbench/src/services/object-publication.ts:7` 的 `publicationVersionPattern` 一致，保证前端能显示。
- `payload.version` 不得与日志中同一 `objectId` 的既有版本重复（比较时去掉可选的前导 `v`/`V`，因为旧记录可能有 `v1.0`）；重复返回 `OBJECT_VERSION_EXISTS`。
- `release.snapshot` 必须是普通 JSON 对象，≤256 KiB 总请求内；第一阶段只做结构边界校验，不深校验快照内容（前端 `objectDraftSnapshot` 已保证形状）。记录其 `canonicalDigest` 作为 `release.snapshotDigest`。
- `source.definition.sections.source` 必须是对象；否则 `SOURCE_SECTIONS_MISSING`（前端对象发布必须沿用工作台模型，不能从裸内核定义发布）。
- 写入的 release 必须补 `publication:'formal'`（服务端强制，忽略客户端值）；`publishedAt` 由服务端生成（ISO），`publishedBy` 由 actor.principalId 写入；不要信任客户端时间。
- 日志顺序：active 日志在前，新 release 追加在后；返回时可按时间倒序展示，但存储保持追加顺序。

### 5.4 快照版本

- 从 active 的 `version` 解析十进制整数；下一个为 `n+1`。
- **必须跳过已占用的版本**：工作台通常已创建一个草稿版本 `n+1`（例如 active 22、草稿 23），此时对象发布的新快照要用 24；检查 `tx.getModel({modelId,version})` 以及 `source.version`，冲突则继续递增（有界循环，最多 100 次）。不要写入/覆盖 source 草稿版本。
- 若 active 不是数字版本，使用 `snapshot-<active.releases.length+1>` 或递增到未占用；同样跳过已占用版本。
- 新快照 `revision = active.revision + 1`；同一事务内写入。

## 6 代码改动点

### 6.1 后端

- `backend/src/ontology-kernel/contracts.ts`
  - 新增 `PublishObjectReleasePayload`；
  - `Command` 增加 `publishObjectRelease`；
  - `Receipt['kind']` 自动覆盖新 kind（若联合类型需要显式加）。
- `backend/src/ontology-kernel/validation.ts`
  - 新增 payload 校验函数（严格 shape、ID、版本、source、release、snapshot JSON 可序列化）；
  - 复用 `canonicalDigest`、`identifier`、`shape`。
- `backend/src/ontology-kernel/service.ts`
  - `actions` 映射新 kind → `model:publish`；
  - 在事务内实现 `publishObjectRelease`；
  - 复用 `tx.getOperation` 幂等、`tx.saveModel`、`tx.setActiveModel`、`tx.saveOperation`；
  - 错误码：`MODEL_NOT_ACTIVE`、`SOURCE_NOT_FOUND`、`SOURCE_NOT_DRAFT`、`SOURCE_OUTDATED`、`SOURCE_SECTIONS_MISSING`、`OBJECT_SCOPE_VIOLATION`、`NO_OBJECT_CHANGES`、`OBJECT_VERSION_EXISTS`、`INVALID_OBJECT_RELEASE`。
- `backend/src/ontology-kernel/platform-service.ts`
  - `command` 的 kind 白名单/映射接受新命令；
  - 保留现有 `publishModelVersion` 不动；后续阶段再决定是否对 workspace 模型关闭整模型发布。
- `backend/src/ontology-kernel/controller.ts`
  - `semanticCommand` 的 kind/payload 白名单加入新命令；
  - `visit` 只按现有规则校验 ID/digest；**跳过 `snapshot` 键**（对象快照是任意冻结 JSON，含语义版本/ID，不应被当作命令信封字段校验）。同时保留对 `release.objectId/version` 等外层字段的校验。
- `integrations/dsh-workbench/src/semantic-api-host.mjs`
  - `validCommand` 允许 `publishObjectRelease`；
  - `validCommandResult` 对该 kind 校验 `receipt.kind`、`entityId===payload.modelId`、`revision===expectedRevision+1`；
  - 不改路由（仍走 `/commands`）。
- 前端契约（仅类型，不改 UI）：
  - `frontend/packages/workbench/src/contracts/ontology-kernel.ts` 增加新 kind/payload 类型，保证 typecheck。

### 6.2 文档

- 新增 `docs/adr/0021-object-release-log.md`：对象版本权威、快照派生、日志存储、回滚、迁移边界。
- 更新 `docs/verification/` 或 `docs/operations/` 的交付记录（本阶段记录命令契约与验证证据）。
- 不修改已应用迁移；本方案无 DB migration。

## 7 测试要求

后端：

- `backend/tests/ontology-kernel-service.test.ts`（或新增 `ontology-kernel-object-release.test.ts`，优先新文件）：
  1. 成功：active 22 + source 草稿 23 只改一个对象 → 新快照 24（跳过草稿占用的 23），revision+1，active 指向 24，release 日志追加，release 版本正确，receipt 正确。
  2. 其他对象改动 → `OBJECT_SCOPE_VIOLATION`，active 不变。
  3. source 非 draft / modelId 不符 / revision 不符 → 对应错误。
  4. active revision 冲突 → conflict。
  5. 重复 operationId + 相同 payload → 返回同一 receipt，不新增快照。
  6. 重复对象版本 → `OBJECT_VERSION_EXISTS`。
  7. release 日志在 `sections.releases` 与 `sections.source.releases` 一致，且每条 release 含 `publication:'formal'`，可被 `formalReleases` 读到；active 原有日志继续保留（不丢历史）。
  8. `sections.snapshot` 被更新为新快照 revision/发布时间；`sections.snapshot` 的差异不会触发 `OBJECT_SCOPE_VIOLATION`。
- `backend/package.json`：现有 `test` 脚本是显式文件列表，新增的 `tests/ontology-kernel-object-release.test.ts` 必须登记，否则 `npm test` 不会执行它。
- `backend/tests/ontology-kernel-platform-http.test.ts`：
  - POST `/commands` 接受新 kind；非法 payload 400/422；响应 receipt 结构。
- `backend/tests/ontology-kernel-neo4j-conformance.test.ts`（需要真库时）：
  - 真实 Neo4j 写入后重新读取 active/release 日志；没有条件时用现有 skip 机制。
- `integrations/dsh-workbench/test/*.test.mjs`：
  - 新命令通过宿主白名单；receipt 校验；非法 kind 仍拒绝。

前端契约：

- `frontend/packages/workbench/tests/*.test.mjs` 中若有命令白名单/契约测试，补充新 kind；第一阶段不要求 UI 行为测试。

质量门禁：

```bash
npm run typecheck --prefix backend
npm test --prefix backend
node --test integrations/dsh-workbench/test/*.test.mjs
npm run typecheck --prefix frontend
```

如真实库测试需要环境，按现有测试的 skip 条件处理，不得为了通过而删除断言。

## 8 明确不做（第一阶段）

- 不改工作台 UI、不加发布按钮、不改 `ObjectVersions.tsx`。
- 不做数据中心/应用中心/AI 中心的消费方影响统计；release 中可留空，后续接入真实消费方，不得伪造。
- 不迁移旧 PG 对象级 release；旧记录继续只读归档。
- 不删除/重写历史快照；回退由第二阶段“以历史对象版本创建新版本”实现。
- 不支持对象删除发布；删除先保持草稿/拒绝，后续单独设计。

## 9 交付与提交

- 在 `feat/ontology-object-release` 分支工作；不要切到其他分支。
- 只提交本阶段实现、测试、文档；不要提交：
  - `docs/prototypes/ontology-versions.html`（未跟踪原型，除非明确要求）
  - `backend/scripts/rehearse-g5-models.ts`
  - `scripts/verify-phase5-local.ps1`
  - 任何秘密/本地配置。
- 提交信息用 Conventional Commits：`feat(ontology): add object release publishing`。
- 最终报告必须包含：改动文件、命令契约、测试命令与结果、已知边界、下一步前端建议。

## 10 验收标准

- 新命令在真实内核事务中原子完成“校验 + 快照 + active 指针 + operation marker”。
- 一次发布只允许一个对象的变化；其他对象逐字节不变。
- active 快照仍可被现有目录、catalog、registration-context 正常读取；`workspaceActive` 逻辑不变。
- 所有现有后端/宿主测试通过；新增测试覆盖成功、作用域拒绝、冲突、幂等、重复版本、日志镜像。
- 没有新增 DB 迁移，没有修改既有迁移文件。
