# Palantir 本体口径对齐（2026-12-10）

## 1 背景

上一轮把「对象类型目录」命名为「本体列表」、把整模型发布快照称为 Palantir 意义上的「本体版本」。用户指出理解不对，要求两位产品经理调研 Palantir 的本体定义后重新审视「哪个才是本体」。

## 2 调研结论

两位 PM 独立核对 Palantir 官方文档，结论一致：

- **本体 = 整个 artifact**：官方原文 "An ontology is an artifact which stores ontological resources... Object types, Link types, Action types, Interfaces, Shared properties, Object type groups... mapped 1:1 with a space."
- **对象类型是 Ontology resource**，不是本体；对象类型没有独立版本，生命周期用 status。
- **版本/变更**：Ontology Manager 用 Save/History/Restore + Global Branching（branch/proposal/merge）；没有用户命名的 Ontology 版本号。API 的 `defaultBranchOntologyVersion` 是 default branch 最新指针，不是 release tag。
- **数据边界**：定义面（Ontology Manager）vs 消费面（Object Explorer/Object Views）；实例由 backing datasource 索引/物化，Palantir 称之为 ontology data。

详见 [再裁决](../discussions/2026-12-10-palantir-ontology-readjudication.md)、[PM-D](../discussions/2026-12-10-palantir-ontology-pm-d.md)、[PM-E](../discussions/2026-12-10-palantir-ontology-pm-e.md)。

## 3 修正

| 位置 | 修正 |
| --- | --- |
| 本体中心首页 | h1「对象类型」；页头「NEO4J · 本体 · 企业本体」；摘要「共 310 个对象类型」；筛选「筛选对象类型」 |
| 对象页 | 侧栏「对象类型」；搜索「搜索对象类型」；返回「返回对象类型」 |
| 创建/草稿箱 | 「创建对象类型」「对象类型创建草稿箱」 |
| 平台首页 | 统计「对象类型 / 对象属性」；搜索「搜索对象类型名称、标识…」；节点 aria「对象类型：…」 |
| 对象类型页 CTA | 「新建本体」→「打开本体工作台」（避免在对象类型页误建新 model） |
| 数据摘要 | 理由改为「本体中心是定义面，不展示消费面行级事实」 |
| 遗留组件 | 「每个本体独立发布」→「对象类型不单独发布；发布单位是整域本体」 |

保留：整域本体版本唯一发布权威；对象类型不单独发布；对象 release 是审批记录；数据摘要 + 深链；8 个对象页签。

## 4 验证

- 前端全量：**773 / 773 通过**；`npm run typecheck --prefix frontend` 0 error。
- 固定实例重建：platformRunning/apiRunning = true；最终 clientSha `20d81145941183e3113fa35db41efdac89765fc12cfa10bf95bd38b1a3e8f165`。
- 浏览器：首页/平台首页/对象页文案均为「对象类型」，无「本体列表」「本体对象」；对象状态、8 页签、数据摘要无值泄漏正常。
- 质量门禁：29 / 29 通过（LINT-04b 锚点同步为「返回对象类型」）。
- 两位 PM 复验：PM-E PASS；PM-D 首轮指出平台首页与 CTA 残留，第二轮指出两处 aria 残留，均已修复；最终以 PM-D 的 aria 确认作为收尾证据。

## 5 遗留

- P1：对象类型 status（active/experimental/deprecated）、「本体版本」改名「发布版本/发布快照」、多本体 IA、branch/proposal、对象级 release 审批任务化。
- P2：数据摘要来源 UUID 名称、数据中心血缘「无来源映射」矛盾、对象树逐行重复状态、对象页 h1「本体工作台」层级表述。
