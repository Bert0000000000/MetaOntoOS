# Palantir 本体对标后的再裁决（2026-12-10）

状态：**Superseded（2026-12-10 晚）**。用户明确「Palantir 的本体就是 MetaOntoOS 里的对象类型」，本文件「整域 artifact=本体、对象类型=资源」的层级裁决作废；以 [ADR 0023](../adr/0023-object-ontology-and-publication-batch.md) 为准。保留本文件作为调研记录，不再作为产品基线。
输入：`2026-12-10-palantir-ontology-pm-d.md`、`2026-12-10-palantir-ontology-pm-e.md`、lead 一手核对。

## 0 一句话结论

**Palantir 的 Ontology 是「一个存储 Ontology resources 的整体 artifact」，1:1 对应一个 space；object type（对象类型）、link type、action type、interface、shared property、type group 都只是它里面的资源。所以：`local-ontology` 这个整体才是本体；首页一行一行的 310 个条目是对象类型，不是本体；`1.1` 是这个本体的平台发布快照，不是 Palantir 意义上的「Ontology version」。**

上一轮我们把「对象类型目录」命名为「本体列表」、把发布快照称为 Palantir 口径的「本体版本」，这是错的。整域发布权威、对象类型不单独发布、对象 release 不是版本这几条方向仍然成立。

## 1 官方定义（原文）

> "An ontology is an artifact which stores ontological resources or entities, including the following: Object types, Link types, Action types, Interfaces, Shared properties, Object type groups. We call these resources **Ontology resources**. ... An ontology is mapped 1:1 with a space."
> — [Ontologies Overview](https://www.palantir.com/docs/foundry/ontologies/ontologies-overview/)

> "The Palantir **Ontology** is an operational layer for the organization. The Ontology sits on top of the digital assets integrated into the Palantir platform (datasets, virtual tables, and models) and connects them to their real-world counterparts... containing both the semantic elements (objects, properties, links) and kinetic elements (actions, functions, dynamic security)."
> — [Ontology building Overview](https://www.palantir.com/docs/foundry/ontology/overview/)

> "An object type is the schema definition of a real-world entity or event."
> — [Object types](https://www.palantir.com/docs/foundry/object-link-types/object-types-overview/)

结论：**Ontology 是整体；Object type 是资源。** 这是 Palantir 文档中反复出现的两层，不是同一层。

## 2 Palantir 的层级与资源

```
Space (1:1)
└─ Ontology（artifact；semantic + kinetic operational layer）
   ├─ Object types（对象类型）
   │  └─ Properties（属性）
   ├─ Link types（关系类型）
   ├─ Action types（动作类型）
   ├─ Interfaces
   ├─ Shared properties
   └─ Object type groups
Data layer（Ontology 之下）
├─ backing datasources（数据集/虚拟表/模型）
├─ object instances（索引后的 ontology data）
└─ writeback / materialized datasets
```

- Object types 是 schema，不是 ontology。
- Object instances 是 ontology data，由 backing datasource 索引/物化；Palantir 的 Object Explorer / Object Views 是消费面。
- Ontology 不是「一个对象类型 + 它的属性」，而是整个组织的 semantic + kinetic 层。

## 3 Palantir 的版本/变更模型

| 概念 | Palantir 做法 | 不是 |
| --- | --- | --- |
| 保存 | Ontology Manager 中 Save → Review edits → 更新 Ontology；没有 publish 步骤 | 不是「发布一个编号版本」 |
| 历史/回退 | History tab + Restore changes；资源级 History | 不是对象类型独立版本 |
| 隔离开发 | Global Branching：branch（"a separate version of that Ontology"）→ proposal（类 PR）→ rebase → merge into main | 不是用户命名的 1.0/1.1 |
| API 版本指针 | `defaultBranchOntologyVersion`：default branch 上的最新版本，服务端自动推进 | 不是 release tag |
| 资源级版本 | Value type 有版本（约束不可变生成新版本）；Function 有 semver | Object type 没有独立版本；生命周期用 status（active/experimental/deprecated） |

结论：
1. **Ontology 整体有「当前状态/分支版本」，但没有用户命名的发布版本号。**
2. **Object type 没有独立版本**；它的成熟度用 status，不用 version。
3. 平台自创「不可变 1.0/1.1 发布快照」可以作为更严格的实现保留，但必须说明它是**平台口径的发布快照**，不能冒充 Palantir 的 Ontology version；Palantir 的对应物是 branch/default branch version。

## 4 数据边界

- Ontology 定义（object/link/action schema）不直接存原始事实；实例由 backing datasource 索引进 object databases，action 编辑落 writeback dataset，Funnel 周期性物化。
- Palantir 自己把实例叫 **ontology data**；所以「本体引擎能看数据」在 Palantir 是成立的。
- 真正的边界是**定义面（Ontology Manager）vs 消费面（Object Explorer / Object Views）**，不是「本体不存任何数据」。
- MetaOntoOS 的内核对象图对应「索引/物化层」；数据中心对应「来源/运行/消费面」。上一轮「本体中心不展示行级事实」的 UI 收敛仍成立，但理由应改写为「定义面不展示消费面行级数据」，而不是「本体不存数据」。

## 5 与 MetaOntoOS 对照

| 项 | 现状 | 按 Palantir 口径 | 裁决 |
| --- | --- | --- | --- |
| 本体单位 | `local-ontology` 整个 model | 整体 artifact | **正确** |
| 首页 | 310 行「本体列表」，每行一个对象类型 | 应是「对象类型目录」 | **错误，必须改** |
| 对象类型 | 被称为「本体对象/本体」 | Ontology resource | **错误，必须改称对象类型** |
| 1.0/1.1 | 叫「本体版本」 | 平台发布快照；Palantir 对应 branch/default version | **保留机制，补口径说明**（P1 可改名「发布版本」） |
| 对象级 release | 已降为审批记录 | 不是版本 | **正确** |
| 对象类型版本 | 无 | 无独立版本；应有 status | **方向正确；status 待补（P1）** |
| 数据 | 摘要 + 深链，不渲染行级值 | 定义面 vs 消费面 | **正确，改写理由** |
| 新建本体 | 首页按钮创建新 model | 多本体是 Palantir 支持的；单工作区一本体时入口需澄清 | **P1 多本体 IA** |

## 6 修正集

### P0（本轮立即改）

1. **首页标题/aria**：`本体列表` → `对象类型`；`本体对象列表` → `对象类型列表`；页头显示本体身份「本体 · 企业本体」。
2. **文案**：`本体对象` → `对象类型`（首页、对象目录侧栏、创建/草稿箱、工作台返回与提示）。
3. **数量/摘要**：`共 310 个本体对象` → `共 310 个对象类型`；保留「本体版本 1.1 · 内核修订 2」作为本体级上下文。
4. **遗留文案**：`ObjectVersions.tsx` 的「每个本体独立发布」改为「对象类型不单独发布；发布单位是整域本体」。
5. **数据理由**：把「本体中心不保存业务事实」改为「本体中心是定义面，不展示消费面行级事实；对象实例由内核对象图/数据中心消费面提供」。
6. **测试**：更新相关断言；新增「首页标题是对象类型、页头有本体身份、无『本体列表』」回归。

### P1（记录，不在本轮实现）

- 「本体版本」改名「发布版本/发布快照」，或明确标注「平台口径（OWL 2）」；版本目录单本体化。
- 对象类型补 status（experimental/active/deprecated/example/promoted）。
- 多本体 IA：本体列表 + 每本体对象类型；「新建本体」入口澄清。
- 引入轻量 branch/proposal（Palantir Global Branching 对应物）。
- 对象级 release 作为可查的变更/审批任务。

### P2

- 函数/接口/shared property 等 Palantir Ontology resources 的对应能力评估。
- 本体显示名/业务域字段。

## 7 对上一轮的修正声明

上一轮 [合并方案](2026-12-10-ontology-platform-merge.md) 与 [ADR 0022](../adr/0022-ontology-version-authority-and-data-summary.md) 的**发布权威**结论（整域唯一发布、对象类型不单独发布、对象 release 不是版本）继续有效；**错误在于层级命名**：把对象类型目录叫「本体列表」，把平台发布快照叫 Palantir 意义上的「本体版本」。本轮按 Palantir 官方定义修正命名与信息架构，并把版本口径降级为「平台发布快照」。

## 8 证据

- [Palantir Ontologies Overview](https://www.palantir.com/docs/foundry/ontologies/ontologies-overview/)
- [Palantir Ontology Overview](https://www.palantir.com/docs/foundry/ontology/overview/)
- [Object types](https://www.palantir.com/docs/foundry/object-link-types/object-types-overview/)
- [Ontology Manager: Save changes](https://www.palantir.com/docs/foundry/ontology-manager/save-changes/)
- [Review and restore changes](https://www.palantir.com/docs/foundry/ontology-manager/restore-changes/)
- [Branching the ontology](https://www.palantir.com/docs/foundry/ontologies/branching-ontology/)
- [Ontology branches (Legacy)](https://www.palantir.com/docs/foundry/ontologies/ontology-branches-legacy/)
- [Ontology architecture](https://www.palantir.com/docs/foundry/object-backend/overview/)
- 两份独立调研：[PM-D](2026-12-10-palantir-ontology-pm-d.md)、[PM-E](2026-12-10-palantir-ontology-pm-e.md)
