# ADR 0022：本体版本唯一发布权威与数据摘要边界

日期：2026-12-10。状态：**Superseded（2026-12-10 晚，见 [ADR 0023](0023-object-ontology-and-publication-batch.md)）。** 用户确认对象类型=本体、对象级版本=本体版本；本 ADR 的「整域本体版本唯一发布权威」与层级命名作废。数据边界与「对象 release 不是整库批次」的部分保留。

## 背景

用户指出：「本体管理包含本体、语义、关系、动作、数据 这几层。而现在的平台本体的版本管理有问题，存在一种非本体的版本。数据落在数据中心，但是在本体引擎中是可以查看数据中心里的数据的。」

实测与代码盘点确认：

- 首页把每个对象类型称为「本体」（310 个），但同一页面顶部显示的是 `local-ontology` 的整模型版本 `1.1`；
- 已发布版本 `1.1` 下，对象树与对象详情全部显示「未发布草稿」，因为对象状态由 `sections.releases`（对象级正式版本）推导；
- 顶栏同时存在「发布对象版本」与「发布版本」两个发布门；对象页「版本」页签标题写「本体版本」，内容却是对象级归档；
- `publishObjectRelease` 会把单对象变更合成为新的整模型快照并移动 active，产生 `1.2`、`snapshot-N` 这类非本体版本；
- 识别采纳/数据登记写入 `auto-*` 内部草稿，这些草稿与用户版本同列在版本目录；
- 对象「数据预览」在内嵌面板渲染数据中心实例的行级值。

三位产品经理独立分析后，两人（PM-B/PM-C）主张整域本体版本唯一发布，一人（PM-A）主张对象级发布。裁决采纳前者，理由：

1. 一个域本体包含数百对象类型；若按对象发布，跨对象关系、动作、绑定无法原子生效。
2. OWL 2 与 [ADR 0020](0020-ontology-version-terminology.md) 的版本口径是 ontology series + version IRI；对象类型是版本内 TBox 内容。
3. 用户此前「本体和本体对象是一个层次」约束的是**入口层级**（不再先列容器再点对象），不是把发布权威下沉到对象。
4. 对象级发布造成的「已发布版本内全部对象未发布」是当前最直接的错误观感，必须消除。

## 决定

### 1. 发布权威

- **整域本体版本是唯一发布单位**：`publishModel` 发布一个不可变的整模型快照；`activateModel` 只移动 active 指针。
- 同一本体只有一个当前生效版本；发布后不可编辑；修改必须复制新版本。
- 对象类型、语义、关系、动作、数据绑定都是该版本内的内容，不单独发布。
- 对象级 release 降为**内容审批记录**：不得移动 active、不得生成快照版本、不得决定对象「已发布/未发布」状态。本轮先移除前端入口与版本语义，后端命令保留弃用窗口（P1 处理）。
- `auto-*` 是内部工作副本，不是用户版本；不得出现在用户版本列表。

### 2. 用户可见术语

| 概念 | 名称 | 规则 |
| --- | --- | --- |
| `(modelId,version)` 已发布快照 | 本体版本 | 唯一可称「版本」的对象 |
| `revision` | 内核修订 | 必须带「内核」限定 |
| `sections.releases` | 对象发布记录 | 不是版本；本轮不展示 |
| `auto-*` | 内部工作副本 | 不是版本；默认隐藏 |
| 语义 `versions[]` | 语义固定副本 | 不叫版本 |
| `dataRevision`/`batchId` | 数据修订/数据批次 | 只在数据中心语境出现 |

### 3. 对象状态

对象状态由所属本体版本推导：已发布版本内显示「已随本体版本 vX 发布」；草稿版本显示「草稿 · 未随本体版本发布」。不得再用对象级 release 判断。

### 4. 数据边界

- 事实、实例、数据集、批次、映射运行归数据中心。
- 本体中心只保留数据绑定定义，以及**数据摘要**：已发布版本、实例总数、来源数据集、最近映射运行/批次、深链。
- 本体中心不得渲染行级实例值，不提供数据写入口。
- 内核对象图是数据中心的语义物化/查询层，不是本体版本内容；其长期拆分列入 P1 评估。

### 5. 入口

- 首页仍一行一个对象类型，不恢复 `local-ontology` 容器层级。
- 对象页签移除「版本」；顶栏移除「发布对象版本」。
- 「版本与发布」页只保留本体版本记录、版本对比、发布/回退、消费者影响，不再出现对象级归档。

## 后果

- 消除「已发布版本内对象全部未发布」的错误状态；
- 版本列表只显示用户版本，`auto-*` 与对象 release 不再混称；
- 数据事实留在数据中心，本体中心只显示摘要与跳转；
- 现有 18 个 `publishObjectRelease` 后端测试保留（命令仍在），但前端不再调用；P1 需决定命令 410 或改为纯审批；
- ADR 0021 标记为 Superseded，历史实现与数据不删除。

## 关联

- [合并方案](../discussions/2026-12-10-ontology-platform-merge.md)
- [ADR 0020](0020-ontology-version-terminology.md)、[ADR 0021](0021-object-release-log.md)
- [本体中心目标架构](../architecture/ontology-center-target-architecture.md)

## 2026-12-10 补充：Palantir 对标后的层级修正

Palantir 官方定义（[Ontologies Overview](https://www.palantir.com/docs/foundry/ontologies/ontologies-overview/)）：

> "An ontology is an artifact which stores ontological resources or entities, including the following: Object types, Link types, Action types, Interfaces, Shared properties, Object type groups. We call these resources **Ontology resources**. ... An ontology is mapped 1:1 with a space."

据此修正本 ADR 的层级命名（发布权威结论不变）：

1. **本体 = `local-ontology` 整个 artifact**（语义 + 动能层），不是对象类型。
2. **对象类型是 Ontology resource**，不是本体，不单独拥有版本；首页一行一行的是对象类型目录。
3. **`1.0/1.1` 是平台口径的整本体发布快照**，不是 Palantir 意义上的 Ontology version；Palantir 的对应物是 Global Branching 的 branch/proposal 与 `defaultBranchOntologyVersion`。
4. **对象级 release 仍是内容审批记录**，不是版本。
5. **数据边界改为「定义面 vs 消费面」**：本体中心是定义面，不展示消费面的行级事实；实例由内核对象图/数据中心消费面提供。Palantir 自己把索引后的实例叫 ontology data，因此「本体引擎能看数据」本身不越界。

UI 已把首页标题改为「对象类型」，页头显示「本体 · 企业本体」；「本体版本」保留为平台发布快照术语。详见 [Palantir 再裁决](../discussions/2026-12-10-palantir-ontology-readjudication.md)。
