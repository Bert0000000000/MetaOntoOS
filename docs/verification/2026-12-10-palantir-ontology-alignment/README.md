# Palantir 本体口径对齐 · 验证记录（2026-12-10）

> **2026-12-10 晚更新：Superseded。** 用户明确「Palantir 的本体就是 MetaOntoOS 里的对象类型」，本记录中「本体=整域 artifact、对象类型=资源」的映射作废；以 [对象类型=本体 验证](../2026-12-10-object-ontology-mapping/README.md) 与 [ADR 0023](../../adr/0023-object-ontology-and-publication-batch.md) 为准。本文件保留作为调研与可访问性清理证据。

## 1 结论

按 Palantir 官方定义修正了本体平台的层级命名：**本体 = `local-ontology` 整个 artifact；首页 310 行是对象类型（Ontology resources），不是本体。** 发布权威结论不变（整域本体唯一发布、对象类型不单独发布、对象 release 不是版本），但「对象类型目录 = 本体列表」和「发布快照 = Palantir Ontology version」两处命名错误已修正。

## 2 官方依据

> "An ontology is an artifact which stores ontological resources or entities, including the following: Object types, Link types, Action types, Interfaces, Shared properties, Object type groups. We call these resources **Ontology resources**. ... An ontology is mapped 1:1 with a space."
> — [Palantir Ontologies Overview](https://www.palantir.com/docs/foundry/ontologies/ontologies-overview/)

> "The Palantir **Ontology** is an operational layer for the organization... containing both the semantic elements (objects, properties, links) and kinetic elements (actions, functions, dynamic security)."
> — [Palantir Ontology Overview](https://www.palantir.com/docs/foundry/ontology/overview/)

> "An object type is the schema definition of a real-world entity or event."
> — [Palantir Object types](https://www.palantir.com/docs/foundry/object-link-types/object-types-overview/)

两份独立调研：[PM-D](../discussions/2026-12-10-palantir-ontology-pm-d.md)、[PM-E](../discussions/2026-12-10-palantir-ontology-pm-e.md)；再裁决：[readjudication](../discussions/2026-12-10-palantir-ontology-readjudication.md)。

## 3 修正前后

| 位置 | 修正前 | 修正后 |
| --- | --- | --- |
| 首页 h1 | 本体列表 | **对象类型** |
| 首页页头 | NEO4J · 本体定义 | **NEO4J · 本体 · 企业本体** |
| 首页摘要 | 共 310 个本体对象 | **共 310 个对象类型** |
| 筛选 | 筛选本体 | **筛选对象类型** |
| 对象页侧栏 | 本体对象 310 | **对象类型 310** |
| 创建/草稿箱 | 创建本体对象 | **创建对象类型** |
| 工作台返回 | 返回本体列表 | **返回对象类型** |
| 数据摘要理由 | 本体中心不保存业务事实 | **本体中心是定义面，不展示消费面行级事实** |
| 遗留组件 | 每个本体独立发布 | **对象类型不单独发布；发布单位是整域本体** |
| 平台首页统计 | 310 本体对象 / 2420 本体属性 | **310 对象类型 / 2420 对象属性** |
| 平台首页图谱 | 搜索本体名称、标识…；节点「本体：…」 | **搜索对象类型名称、标识…；节点「对象类型：…」** |
| 对象类型页 CTA | 新建本体（会创建新 model） | **打开本体工作台**（另建本体留待多本体 IA） |

保留：本体版本 1.1 / 内核修订 2 作为本体级上下文；对象状态「已随本体版本 1.1 发布」；8 个对象页签；数据摘要不显示实例值；版本页只有本体版本记录。

## 4 验证

| 项 | 结果 |
| --- | --- |
| 前端全量测试 | **773 / 773 通过** |
| 前端 typecheck | 0 error |
| 固定实例重建 | platformRunning/apiRunning = true；最终 clientSha `20d81145941183e3113fa35db41efdac89765fc12cfa10bf95bd38b1a3e8f165` |

浏览器实测（3103 真实 Chrome）：

- 首页出现「NEO4J · 本体 · 企业本体」「对象类型」「共 310 个对象类型」「筛选对象类型」；不再出现「本体列表」「本体对象」；
- 平台首页统计「310 对象类型 / 10 业务关系 / 2420 对象属性」；搜索「搜索对象类型名称、标识…」；不再出现「本体对象」；
- 平台首页可访问名称：「全部对象类型星图」「平台首页 · 全部对象类型」；空态「尚无对象类型」；
- 对象页侧栏「对象类型」；对象状态「已随本体版本 1.1 发布」；页签 8 个；
- 数据摘要仍只显示版本/总数/数据修订/样本来源，无实例值。

截图：`01-object-types-landing.png`、`02-object-type-detail.png`、`03-platform-home.png`、`04-object-types-landing-final.png`。

## 5 遗留（P1，不阻塞本次口径修正）

1. **「本体版本」改名**：当前保留为平台发布快照；Palantir 对应 branch/default branch version，不是用户命名的 Ontology version。可在下一轮改名「发布版本/发布快照」或加口径说明。
2. **对象类型 status**：Palantir object type 有 active/experimental/deprecated 等状态；本平台尚无该字段（PM-E 列为 P0，本轮因涉及契约/存储未做）。
3. **多本体 IA**：Palantir ontology 1:1 space；本平台一工作区一本体。首页「新建本体」仍创建新 model，需在下一轮明确多本体列表/入口，避免游离 model。
4. **branch/proposal**：Palantir 用 Global Branching；本平台用不可变发布快照，是更严格但不同的机制，需在 ADR 中保持口径说明。
5. 数据摘要来源仍只显示 UUID；数据中心血缘「无来源映射」与已映射实例并存的既有问题不在本轮范围。
