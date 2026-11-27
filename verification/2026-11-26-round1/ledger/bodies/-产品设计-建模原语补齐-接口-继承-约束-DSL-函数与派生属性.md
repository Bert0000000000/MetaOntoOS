## P1 产品设计缺口 · 建模原语补齐：接口/继承、约束 DSL、函数与派生属性

> 来源：PM 全链路本体管理设计评估。此项尚未实现，不代表当前代码已有该能力。

### 用户故事
作为建模者，我希望能定义接口/抽象类型、跨字段约束和派生属性/函数，而不是为每个对象重复属性或把校验写在外围系统。

### 当前缺口
仅 parentId 组织树，无接口/抽象类型/多继承；无唯一、范围、正则、跨字段约束；无函数/派生属性；无值类型与单位治理；动作只有 providerId 与参数，无计算表达式。

### 期望能力
接口与实现对象、单继承（与组织树分离）；约束 DSL（required/unique/range/regex/cross-field/cardinality）在保存、发布、实例写入三处生效；派生属性/函数只读、可解释、可缓存；值类型/单位引用；旧模型兼容迁移。

### 验收标准
- 接口属性被实现对象继承，冲突/覆盖可检测并在发布时阻断
- 唯一/范围/正则/跨字段约束在实例写入时返回明确错误码
- 派生属性不可写，读取时返回计算结果与解释信息
- 旧模型无接口/约束时行为不变，迁移脚本可回滚

### 行业参考
Palantir Foundry interfaces/functions；Stardog OWL/RDFS 与 SHACL；TopBraid EDG 的 class/interface 建模；Neo4j 约束

### 建议落点
- `backend/src/ontology-kernel/contracts.ts`
- `backend/src/ontology-kernel/validation.ts`
- `frontend/packages/workbench/src/features/ontology/schema/OntologySchemaGraph.tsx`
- `frontend/packages/workbench/src/features/ontology/kernel/ModelDefinitionEditor.tsx`
- `docs/api/2026-10-30-semantic-service-contract.md`

---
来源：P1-02 · verification/2026-11-26-round1/pm/ontology-fullchain-design.md。