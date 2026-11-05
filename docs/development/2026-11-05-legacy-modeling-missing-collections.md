# 既有建模空白：旧快照缺少定义集合（2026-11-05 热修）

## 现象

在固定实例 3103 工作台 → 本体中心 → 点击「既有建模」后内容区空白；浏览器控制台出现：

```
TypeError: Cannot read properties of undefined (reading 'filter')
    at objectDraftSnapshot (.../object-publication.ts)
    at objectPublicationState
    at OntologyPage
slot entry crashed in 'metaontoos.main.ONTO'
```

本体模型（新内核页）正常，仅既有建模受影响。

## 根因

`definitionCollections` 现有 9 个集合（objects/relations/actions/flows/bindings/rules/identityRules/valueRules/measures），而本地 `local-ontology` 的旧持久化快照（`/api/ontology/model`，2026-10 保存）**没有 `measures` 数组**。`objectDraftSnapshot` 等视图函数直接 `model.working[key].filter(...)`，对该旧快照抛 TypeError，React 错误边界使整个既有建模页空白。

Linux/CI 的新工作区使用当前种子模型，因此自动化用例未覆盖这条旧数据路径。

## 修复

- 新增 `normalizeOntologyModel(model)`：对 9 个定义集合中缺失/非数组的项补 `[]`（复制对象，不修改调用方数据）；
- `http-ontology-service` 的 `snapshot()` 在**校验前**归一化 `model`，因此所有读取（load/save/command）得到的模型都是完整集合；
- 防御性修复：`objectDraftSnapshot` 先归一化再遍历；`definitionDependencies`、发布回读 `commandReadback` 对缺失集合使用 `?? []`，避免其他旧接口路径再次崩溃；
- 测试：新增 2 条（快照加载归一化、旧模型快照/依赖检查不崩溃），`frontend/packages/workbench/tests/modeling-http.test.mjs`、`object-publication.test.mjs`。

## 验证

- `npm run typecheck --prefix frontend` 0；
- 工作台测试 **655/655**（含新增 2 条）；
- `npm run build --prefix frontend` 通过；
- 重启固定实例后，Playwright 以真实会话点击「既有建模」：页面正常渲染（见 `.local/legacy-after-fix.png`），控制台无 TypeError。

## 边界

- 修复在**前端读取边界**归一化，不改写后端旧快照；旧模型被再次保存时会自然带上空集合。
- 未覆盖旧快照缺少其他字段（semantics/releases 等）的损坏输入——这些仍按原有校验拒绝。
- CI 账单停摆，未运行在线 CI；本记录依据本地构建与浏览器验证。
