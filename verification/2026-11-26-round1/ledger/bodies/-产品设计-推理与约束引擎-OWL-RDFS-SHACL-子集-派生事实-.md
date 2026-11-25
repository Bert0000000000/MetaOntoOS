## P2 产品设计缺口 · 推理与约束引擎（OWL/RDFS/SHACL 子集、派生事实）

> 来源：PM 全链路本体管理设计评估。此项尚未实现，不代表当前代码已有该能力。

### 用户故事
作为建模者，我希望能声明类公理、属性传递/对称、SHACL 约束并得到推理闭包，而不只是结构校验。

### 当前缺口
无 OWL/RDFS 公理、无 SHACL、无推理闭包；约束仅 required/角色基数/引用完整性。

### 期望能力
SHACL 子集（类/属性/基数/值域/唯一/跨字段）与可配置推理（子类、传递、对称、逆）；推理结果标注 derived 并可重建；约束可解释、可关闭。

### 验收标准
- 约束违规返回可定位的节点/属性/原因
- 推理结果可重建且与增量更新一致
- 关闭推理不影响显式事实读取
- 目标规模下推理/校验性能达标

### 行业参考
Stardog OWL/RDFS 推理与 SHACL 校验；TopBraid EDG 约束；Neo4j 图约束

### 建议落点
- `backend/src/ontology-kernel/validation.ts`
- `backend/src/ontology-kernel/（新增 reasoning 模块）`
- `docs/adr/0023-reasoning-and-constraints.md`

---
来源：P2-01 · verification/2026-11-26-round1/pm/ontology-fullchain-design.md。