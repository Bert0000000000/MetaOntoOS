# 走查条目 16/18：内核建模属性 UI 与应用中心显示（2026-11-04）

**背景：** [2026-10-27 走查复核](2026-11-04-walkthrough-gap-recheck.md)
- 条目 16：本体建模“属性类型与字段过少：只有文本/数字/布尔，无日期、枚举、引用；不能设显示名、描述”；
- 条目 18：应用中心“列头显示内部 ID（`订单编号 (engine_bd95bca9…)`）；精确合计：`{}`”。

## 1 条目 16：内核模型工作区补齐属性/对象元数据

**现状核对：** 后端内核契约本来就支持六类属性（`string|number|boolean|date|enum|reference`）与可选 `name/key/origin/description`、对象类型 `name/key/parentId/description`、关系类型名称/说明等；但前端契约 `contracts/ontology-kernel.ts` 落后于后端，建模编辑 UI 也只暴露三种类型与必填项。

**修改：**
1. `frontend/packages/workbench/src/contracts/ontology-kernel.ts` 与后端内核契约对齐：`PropertyKind` 六类、`PropertyDefinition` 可选 `name/key/origin/description`、`ObjectType` 可选 `name/key/parentId/description`、`RelationType` 元数据、`ModelDefinition.sections`。
2. `features/ontology/kernel/ModelDefinitionEditor.tsx`：
   - 属性行新增 **显示名**、**说明** 输入；
   - 属性类型下拉新增 **日期 / 枚举 / 对象引用**；
   - 对象类型新增 **显示名**、**说明** 输入。
3. 测试 `frontend/packages/workbench/tests/model-workspace-components.test.mjs` 增加字段断言与六类选项断言。

**边界：**
- 枚举的**取值范围**仍来自既有语义定义（`semantics` 快照，映射时校验），内核工作区本轮未新增取值编辑；
- “主键”在本平台是映射期身份列选择（条目 11），不是建模属性选项；
- 未改后端、未改迁移。

## 2 条目 18：应用中心查询结果显示

**修改：** `frontend/packages/workbench/src/features/application/AppPage.tsx`
- 列头只显示业务名称（`fieldHeaderName`：`name || id`），内部 id 放到 `title` 属性（悬停可见，不再出现在可见文本里）；
- 聚合为空时不再渲染 `精确合计：{}`；非空时渲染为 `精确合计：amount=220001；qty=12`（`sumsText`），不再输出 JSON。

**测试：** `frontend/packages/workbench/tests/application-rendering.test.mjs` 新增纯函数用例：有名称/无名称列头、空合计隐藏、非空合计文本。

## 3 验证记录

```bash
npm run typecheck --prefix frontend          # 0 error
node --test frontend/packages/workbench/tests/*.test.mjs  # 552/552 pass
npm run build --prefix frontend              # 通过
```

## 4 边界

- 前端契约对齐与 UI 补齐；后端行为不变（内核校验本来就接受这些字段）。
- 未跑真实浏览器截图；组件测试与 build 通过，平台浏览器套件在 CI 继续覆盖工作台渲染。
- 未动生产。
