# 走查条目 4：关系属性（BOM 单台用量）修复记录

**日期：** 2026-11-04
**分支：** `fix/gap-4-relation-attributes`（基线 `main` `5e6857ea`）
**结论：** 关系类型可以声明属性、关系实例可以保存属性值、对象映射可以从来源列填充这些值、工作台可以编辑与查看。BOM 的“单台用量”不再需要中间对象绕行。

## 1 改了什么

### 1.1 模型契约：关系类型属性（M1）

- `backend/src/ontology-kernel/contracts.ts`：`RelationType` 增加可选 `properties?: PropertyDefinition[]`，与对象属性同一类型（`string|number|boolean|date|enum|reference` + `name/key/origin/description`）。
- `backend/src/ontology-kernel/validation.ts`：对象与关系属性共用 `propertyDefinition` 校验；关系属性同样要求唯一 `id`、合法 `kind`、布尔 `required`。发布校验（`validateModel(definition,true)`）覆盖关系属性。
- `backend/src/ontology-kernel/neo4j/store.ts`：模型写入时为关系类型属性建 `HAS_PROPERTY` 节点（键前缀 `relationProperty`，避免与对象属性同 id 冲突）；`getModel` 的旧版节点重组路径也读回关系属性；`definition` 整体快照路径天然保留。
- `backend/src/ontology-kernel/model-projection.ts`：工作台模型的关系 `properties` 进入内核投影；`restoreOntologyModel` 通过 `sections.source` 原样恢复。
- 前端 `contracts/ontology-kernel.ts` 与 `services/model-contract-validation.ts` 同步；`RelationTypeEditor.tsx` 增加关系属性编辑（标识/显示名/类型/说明/必填/移除），沿用对象属性编辑样式。

### 1.2 关系实例值（M2）

- `RelationInput` / `RelationRecord` 增加可选 `values?: Record<string,string|number|boolean>`。
- `validateRelation` 复用对象值校验：只允许关系类型已声明的属性；`required` 必须提供；值的类型必须与 `kind` 一致；未知属性、非对象 values、超限（>200 项）均拒绝。错误码区分对象侧与关系侧：
  - `INVALID_RELATION_VALUES`
  - `REQUIRED_RELATION_PROPERTY`
  - `UNKNOWN_RELATION_PROPERTY`
  - `RELATION_PROPERTY_TYPE`
- Neo4j 关系修订节点新增 `valuesJson`（JSON 字符串），`getRelation` / `listRelations` 读回并解析；历史修订各自保留当时的值。
- 平台关系写入（`putRelation`）无需新路由；值随命令与修订一起提交。
- 前端 `contracts/semantic-data.ts` 的 `SemanticRelation` 增加可选 `values`，HTTP 服务校验其形状。

### 1.3 对象映射：关系属性列（M3）

- `MappingRelationBinding` 增加可选 `values?: {propertyId,columnId,conversion}[]`。
- 计划校验（`validateMappingPlan`）检查形状、唯一属性、合法转换。
- `relationBindings` 结合模型检查：属性必须由目标关系类型声明、`conversion` 与属性 `kind` 一致、所有 `required` 关系属性必须映射、无属性的关系类型不得提供 `values`。
- 预检扫描（`DataMappingService.check`）按冻结行与列值调用 `convertMappingValue`，复用枚举集合；缺必填值或转换失败产生行问题 `RELATION_REQUIRED_VALUE` / `RELATION_VALUE_INVALID`，该行不物化，不静默丢弃。
- 行问题去重为“一行一条”，`validRows + issueCount = totalRows` 保持成立；关系属性失败行不会掩盖同行的对象字段问题。
- `mapping/context` 返回关系类型 `properties`，供界面渲染来源列选择。
- 宿主 `semantic-api-host.mjs` 的 `validMappingCheck` 对齐当前计划：支持组合主键、规则选择、关系绑定与关系属性 `values`（此前只接受单列、无规则的旧形状）。

### 1.4 工作台（M4）

- `DataMappingPanel`：选中关系类型后，若声明了属性，逐项显示“来源列”下拉；必填属性标记“必填”，未选择时禁用“保存并预检”；无属性的关系不显示属性区块。提交的 `plan.relations[].values` 仅包含已选择列，`conversion` 取属性 `kind`。
- `SemanticDataExplorer`：关系详情在有值时显示“关系属性”区块；无值时不渲染空区块。
- 现有工作台没有“创建/编辑平台关系实例”的入口（未找到 `putRelation` 的前端调用）。本轮关系属性值通过映射写入；未新造关系实例编辑入口。

## 2 兼容性

- 旧模型（无 `properties`）、旧映射计划（无 `values`）、旧关系修订（无 `valuesJson`）全部保持可读、可运行；字段均为可选。
- 旧关系修订重组路径只在存在关系属性节点时输出 `properties`，否则保持历史形状。
- 未新增迁移：模型/计划/运行均存于既有快照或 JSON；关系值写入 Graph 修订节点。

## 3 真实验证

在仓库根执行（2026-11-04）：

```bash
npm run typecheck --prefix backend          # 0 error
npm run typecheck --prefix frontend         # 0 error（website + workbench）
npm run build --prefix frontend             # vite build 成功
npm run typecheck --prefix integrations/dsh-workbench  # 0 error
```

测试：

```bash
# backend 专项（真实运行）
npx tsx --test tests/ontology-kernel-projection.test.ts tests/ontology-kernel-service.test.ts
#   18 pass / 0 fail
npx tsx --test tests/data-mapping-validation.test.ts tests/data-mapping-service.test.ts
#   22 pass / 0 fail

# 前端工作台全量
node --test frontend/packages/workbench/tests/*.test.mjs
#   567 pass / 0 fail

# 宿主全量
node --test integrations/dsh-workbench/test/*.test.mjs
#   568 pass / 0 fail / 1 skipped
```

`npm test --prefix backend` 本机结果：354 pass / 17 fail。失败均为需要真实 PostgreSQL/一次性工作区 opt-in 的既有用例（例如 `recognition-link-database.test.ts` 报 `Disposable-workspace mutation opt-in required`），与本次改动无关；本次涉及的 `ontology-kernel-*`、`data-mapping-*` 用例全部通过。真实库用例由 CI `test:db` 覆盖。

Neo4j 真库一致性用例（`ontology-kernel-neo4j-conformance.test.ts`、`data-mapping-relations-neo4j.test.ts`）是 opt-in：未设置 `METAONTOOS_NEO4J_ORIGIN` 时跳过；本次未启动或改动本机固定实例，也未连接真实集群。新增的“(7) relation type properties and relation instance values round-trip”子用例已写入该文件，需在有 Neo4j 的环境运行。

## 4 边界与未验证

1. **BOM 170 行真实映射未执行。** 本机没有对该资产执行 `check/apply`，也没有生产复跑。要真正落地 BOM，需要业务侧：在已发布模型中定义 BOM 关系类型及 `单台用量`（number，可 required）属性 → 发布 → 在对象映射中选择该关系、外键列、目标标识列与用量来源列 → 预检 → 显式物化。本轮验证的是能力与单元/组件行为，不是该数据集的物化结果。
2. **无关系实例创建/编辑 UI。** 本轮不新增入口；关系实例（含属性值）通过对象映射写入，或经现有内核 `putRelation` 命令由服务端调用。
3. **真实 Neo4j 集群未运行。** `valuesJson` 与关系属性节点的读写逻辑有代码与 fake-store/服务测试，真库往返留给 opt-in/CI。
4. **关系属性权限。** 关系值的读写沿用关系级授权（`relation:write` / `relation:read`）与参与者对象读取检查；没有为关系属性单独引入字段级掩码语义。
