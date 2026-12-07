# Issue #96 · 单对象发布：根因、合并语义与验证证据

工作分支/工作树：当前并发工作树（未 commit / stage / push，未重启固定实例）。
修复文件：`backend/src/ontology-kernel/object-release.ts`、`backend/src/ontology-kernel/service.ts`、新增 `backend/tests/object-release.test.ts`、改写 `backend/tests/ontology-kernel-object-release.test.ts`。
未触碰：`backend/src/ontology/repository.ts`（#95）、`backend/src/app.ts`、`integrations/**`、`frontend/**`、`backend/src/data|application|identity/**`。

## 1 根因

`publishObjectRelease` 原先把**草稿 head 全模型**（`sourceRecord.definition`）当发布基底，并要求它与 active 快照除目标对象外逐字节一致：

- `backend/src/ontology-kernel/service.ts:111`（修复前）：`canonicalDigest(definitionOutsideObject(source))!==canonicalDigest(definitionOutsideObject(active))` → `KernelError('OBJECT_SCOPE_VIOLATION','一次只能发布一个对象；请拆分其他对象的修改。')`。
- 该规则来自 `docs/superpowers/plans/2026-11-16-ontology-object-release.md:36`（“其余结构必须逐字节等价”）。

真实后台的 head 是**累积草稿**，远领先 active：`verification/prod-crosscheck-20261127/round2/fixtures/evidence/head-sections.json` 中 head `local-ontology@auto-23` 有 41 个对象，active `local-ontology@snapshot-5` 只有 34 个对象（9 个对象定义有差异，另 7 个是 head 新建对象）。因此**任何**对象的发布都会先在 scope 检查处失败——正常编辑流程下“发布单个对象”完全不可用（正常编辑 = head 持续累积，不会恰好只改一个对象）。这不是校验太严，而是快递给发布器的基底错了：它把“发布什么”和“从哪份定义发布”混为一谈。

## 2 修复：从 active 出发，只合并目标对象的投影

新增纯函数 `backend/src/ontology-kernel/object-release.ts:102-123`：

```ts
mergeOwnedObjectProjection(activeDefinition: ModelDefinition, sourceDefinition: ModelDefinition, objectId: string): ModelDefinition
```

- 投影取自 `ownedObjectProjection(sourceDefinition, objectId)`：目标 `objectType`；owner 为目标对象的关系定义（owner 规则 `relation.from`，否则 `roles[0]?.objectTypeIds[0]`，与 `definitionOutsideObject` 一致）；`sections.source.working` 中属于该对象的条目（objects 按 `item.id`、relations 按 owner、其余 collection 按 `item.objectId`）。
- 以 **active** 为基底：保留 `modelId/version/snapshot/sources/semantics/releases`；只把 `objectTypes`、`relationTypes`、`sections.source.working.*` 里属于目标对象的条目替换为 head 投影（`replaceOwnedEntries`，`:81-87`：替换位置沿用 active 中第一个 owned 条目，其余 active 条目顺序不变；active 无该对象时追加，支持对象首次发布）。
- 除目标对象以外的 active 内容**逐字节不动**；head 中其他未发布编辑不会进入结果。
- 无法安全合并时明确冲突：source 无该对象 → `OBJECT_NOT_FOUND`；active 没有工作台 sections → `SECTIONS_MISSING`；合并后仍有悬空引用 → `validateModel(definition,true)` 抛出具名错误（实测 `UNKNOWN_OBJECT_TYPE`、`UNKNOWN_SOURCE`），不会静默丢弃编辑。

`publishObjectRelease`（`backend/src/ontology-kernel/service.ts:96-132`）变为：

1. 原有前置守卫不变：model 存在/激活、`expectedRevision` 对 active、source 存在且 draft、revision 匹配、`SOURCE_SECTIONS_MISSING`、目标对象必须在 source（`OBJECT_NOT_FOUND`）、必须真有变化（`NO_OBJECT_CHANGES`）、版本去重（`OBJECT_VERSION_EXISTS`，对 `activeReleaseLog(active)`）。
2. `:126` `const merged=mergeOwnedObjectProjection(activeRecord.definition, sourceRecord.definition, payload.objectId)`；
3. `:127` `applyObjectRelease({source: merged, releases: activeReleaseLog(active), release, nextVersion, nextRevision})` —— release 日志与快照元数据仍沿用 **active**；
4. `:128` 对合并结果跑 `validateModel(definition,true)`，再 `saveModel(status:'published')` + `setActiveModel`。
5. 删除了“source 与 active 除目标外完全一致”的硬拒绝；`OBJECT_SCOPE_VIOLATION` 在后端已无引用。

关于版本：`nextSnapshotVersion` 逻辑未改，仍从 active 版本递增。真实 active 是 `snapshot-5`，发布后得到 `snapshot-6`，agents/前端无需改。

## 3 测试证据（本机 Node v26.3.0）

新增 `backend/tests/object-release.test.ts`（纯函数，7 项）：投影精确性；merge 只替换目标投影、保留 active 其他对象与顺序、不泄漏 head 新建对象、head-only 对象首次发布追加；`OBJECT_NOT_FOUND`/`SECTIONS_MISSING`；head-only 引用导致 `UNKNOWN_OBJECT_TYPE`；`applyObjectRelease` 的 releases/source.releases/source.snapshot/snapshot.revision 行为；`activeReleaseLog` 双回退。

改写 `backend/tests/ontology-kernel-object-release.test.ts`（10 项）：原先期望 `OBJECT_SCOPE_VIOLATION` 的用例改为“head 改了 thing+other，发布 thing 成功、other 的编辑不进入 active”；新增 layered 夹具（active 3 对象/1 条 release vs head 4 对象/多个跨对象编辑）：

- 发布 alpha 后 active 版本 `3`、`objectTypes=['alpha','beta','gamma']`（无 head 新建 delta）、beta/gamma 与发布前完全一致、beta 的 binding 与 action/rule 改动不泄漏、alpha 的 binding/action/rule/valueRule/relation 变化生效、release 日志为 `['1.0','1.1']`（seed 的 `snapshotVersion '0.9'`/`publishedBy 'seed'` 不变）、`sections.source.releases` 镜像、`sections.source.snapshot` 被移除、`snapshot.revision=3`、`canonicalDigest(definition)===store.activeOf(...).digest`、`setActiveModel` 指向 `'3'`；
- 发布 `'1.0'` → `OBJECT_VERSION_EXISTS`（去重基于 active 日志）；发布引用了 active 缺失对象的对象 → `UNKNOWN_OBJECT_TYPE` 且 active 与版本历史不变。

回归（backend 目录，`tsx --test`）：

| 命令（文件） | 结果 |
| --- | --- |
| `tests/object-release.test.ts` | pass 7 / fail 0 |
| `tests/ontology-kernel-object-release.test.ts` | pass 10 / fail 0 |
| 上述 + `ontology-kernel-service`、`-sections`、`-platform-model-save`、`-model-workspace` | pass 54 / fail 0 |
| `tests/ontology-kernel-platform-http.test.ts`、`tests/ontology-kernel-platform-service.test.ts` | pass 19 / fail 0 |
| `npm run typecheck --prefix backend` | 0 error |

真实夹具端到端校验（临时脚本在 `%TEMP%`，不落仓库；直接 import 修复后的 `object-release.ts`/`validation.ts` 读 `round2/fixtures/evidence/head-sections.json`）：

- active `snapshot-5`@34 对象、`validateModel(active,true)` 通过；head `auto-23`@41 对象，9 个对象定义有差异。
- 逐对象 merge + `validateModel`：4 个可发布（`partner`、`engine_ebbb526f…`、`engine_4fdf150c…`、`engine_498e4938…`），5 个被明确拒绝为 `UNKNOWN_SOURCE`（`engine_528b7038…`、`engine_59e9cc21…`、`engine_6d77f0b9…`、`engine_048f6c4b…`、`engine_88e29f97…`）——这些 head 新对象引用了 head 才有的 source，属于真实冲突，必须显式失败而不是“看似发布成功”。
- 真实发布 `partner`：active → `snapshot-6`、对象仍 34 个、releases 6 条、digest `2e62d80d0581…`、其余 33 个对象**逐字节一致**、head-only 对象未泄漏。

## 4 风险与后续

1. **跨对象引用只能靠校验兜住**：目标对象在 head 里引用了 head 才有的对象/关系/source 时，合并结果仍会缺引用。当前由 `validateModel` 以 `UNKNOWN_OBJECT_TYPE` / `UNKNOWN_SOURCE` 拒绝（真实夹具 5/9 即此情况）；需要用户先发布/补齐被引用对象。这是期望行为（“明确冲突”），但错误码对前端是通用兜底文案（`model-messages.ts` 未知 code 回退），提示不够具体，后续可加友好文案。
2. **校验缺口（既有，非本次引入）**：`validateModel` 只检查 `relationTypes[].roles[].objectTypeIds`，不检查关系定义里的 `from`/`to` 是否存在于 `objectTypes`（`backend/src/ontology-kernel/validation.ts:316-326`；已实测 `from:'c'` 配 `roles[].objectTypeIds:['b']` 通过）。修复前 scope 硬拒掩盖了它；现在合并会让“目标对象的关系指向 active 缺失类型”的场景更常见。建议后续在 validation 补 `from/to` 完整性校验（该文件不在本任务允许改动范围）。
3. **计划文档已过时**：`docs/superpowers/plans/2026-11-16-ontology-object-release.md:36` 的“其余结构必须逐字节等价”规则被本修复取代，需要文档 owner 更新（本任务未改 docs/）。
4. **前端 mock 不受影响**：`frontend/packages/workbench/tests/object-release-workspace.test.mjs:24,40` 仍 mock `OBJECT_SCOPE_VIOLATION` 用于错误展示测试，与后端语义无关。
5. **未处理**：413（`saveModel` 294 KB > 256 KiB）属 #97；`repository.ts` 读路径混合 head/active 属 #95；两者都在其它路径上，本修复完成后单对象发布不再被 scope 规则卡住，但读路径修好前 UI 仍可能显示“未发布”。
6. **性能**：合并是 O(model) 克隆 + 一次 `validateModel`，与原先的两次 `definitionOutsideObject` 摘要相当；单对象发布无需额外扫描 head 其他对象。
