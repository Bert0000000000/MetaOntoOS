# Palantir（Foundry / AIP）Ontology 定义独立对标，及 MetaOntoOS「哪个才是本体」再裁决（PM-E）

日期：2026-12-10
作者：PM-E（独立调研，未参考其他 PM 结论，未与其他 PM 通信）
证据口径：**官方文档优先**（`palantir.com/docs`，正文已抓取留档于 `.local/pm-e/palantir/`）；本仓代码 `file:line`；运行实例只读取证。
本轮**未**截图（见 §8 不确定项 5），运行证据为宿主代理只读 API 返回值（`.local/pm-e/runtime/`）。

---

## 1 一句话结论

**Palantir 的「本体」单位是"整个域的本体"（an ontology artifact，一个 space 对应一个），不是对象类型。**
对象类型（object type）只是这个本体内部的 **Ontology resource** 之一；本体由 object type / link type / action type / interface / shared property / type group 共同组成。

因此按 Palantir 口径：

| 本仓对象 | Palantir 里对应什么 | 是不是「本体」 |
| --- | --- | --- |
| `local-ontology`（`modelId` 容器 + 其整体版本 1.1） | **Ontology**（artifact / ontology resources 的容器） | ✅ **是本体** |
| 首页「本体列表」的 310 行 | **Object types** 目录页 | ❌ 是对象类型，不是本体 |
| `1.0` / `1.1` | Palantir 没有"用户命名的本体发布版本"；最接近的是 **branch（"a separate version of that Ontology"）** | ⚠️ 本体级版本，方向对；但机制属自创，不是 Palantir 口径 |
| 对象级 release（`sections.releases`） | Palantir 只有 per-resource **history + restore**，没有"对象发布版本"这个动作 | ❌ 两者都不是本体版本 |

**裁决用一句话**：本体是"整域本体"；首页那一列是对象类型目录；把整域 1.0/1.1 叫「本体版本」可以保留，但必须停止把它说成 Palantir 口径，并且要给对象类型补上 Palantir 真正的对象级治理维度——**status（experimental / active / deprecated / example / promoted）**，而不是"已发布/未发布"。

---

## 2 官方定义与原文引用（含 URL）

### 2.1 概念层：本体是"组织的数字孪生 / 运营层"

[Core concepts](https://www.palantir.com/docs/foundry/ontology/core-concepts)：

> "An Ontology is a categorization of the world. In Foundry, the Ontology is the digital twin of an organization, integrating the organization's digital assets (datasets and models) into a coherent whole."
>
> "The Foundry Ontology creates a complete picture of an organization's world by mapping datasets and models to object types, properties, link types, and action types."

[Ontology building · Overview](https://www.palantir.com/docs/foundry/ontology/overview/)：

> "The Palantir **Ontology** is an operational layer for the organization. The Ontology sits on top of the digital assets integrated into the Palantir platform (datasets, virtual tables, and models) and connects them to their real-world counterparts…"
>
> "In many settings, the Ontology serves as a digital twin of the organization, containing both the semantic elements (objects, properties, links) and kinetic elements (actions, functions, dynamic security) needed to enable use cases of all types."

要点：本体同时包含**语义（semantic）**与**动能（kinetic）**两类要素；对象类型只是语义要素里的一个类型，不是本体的同义词。

### 2.2 容器层：本体是一个"制品（artifact）"，1:1 对应一个 space

[Ontologies](https://www.palantir.com/docs/foundry/ontologies/ontologies-overview)：

> "An ontology is an artifact which stores ontological resources or entities, including the following: **Object types / Link types / Action types / Interfaces / Shared properties / Object type groups**"
>
> "We call these resources **Ontology resources**."
>
> "An ontology is mapped **1:1 with a space**. When a new space is created, a corresponding ontology with the same name is simultaneously created…"

同一页对"要不要再建一个本体"的口径也很关键：

> "Several teams share this single ontology: the operational consumers who use the application, the application developers who build it, and the pipeline developers who maintain its backing data. **Working with other teams is not a reason to create a second ontology.**"

要点：本体是**组织/空间级**的单位，粒度远大于对象类型；多团队不是一个团队一个本体。

### 2.3 类型层：对象类型是"实体的 schema 定义"

[Types reference](https://www.palantir.com/docs/foundry/object-link-types/type-reference/)：

> "**Ontology types** are used to model a real-world domain into an Ontology. … The following types are available to build and define your Ontology."（其后列举 object type / property / shared property / link type / action type / object type groups / interfaces / value types）

[Object types](https://www.palantir.com/docs/foundry/object-link-types/object-types-overview/)：

> "An **object type** is the schema definition of a real-world entity or event."
>
> "An **object** or object instance refers to a single instance of an object type…"
>
> "Rather than being an abstract data model, the Foundry Ontology maps each ontological concept to an organization's actual data…"

要点：官方从未把 object type 称为 ontology；它是"用来构建本体的类型"。

### 2.4 治理层：Ontology Manager 是唯一本体编辑面

[Ontology Manager · Overview](https://www.palantir.com/docs/foundry/ontology-manager/overview/)：

> "Ontology Manager (sometimes called the Ontology Management Application, or OMA) enables you to build and maintain your organization's Ontology."

要点：本体的"管理对象"是整域本体（可切换 ontology、可切 branch），不是对象类型详情页。

---

## 3 组成资源与关系（文字关系图）

```
Space  ──1:1──  Ontology（artifact：apiName / displayName / rid）
                  │
                  ├─ Object type ──── Property（本地属性）
                  │                 ├─ Shared property（跨对象类型复用）
                  │                 ├─ Struct type / Value type（值语义与约束）
                  │                 ├─ 主键 / 标题键 / backing datasource（数据来源映射）
                  │                 └─ status（experimental/active/deprecated/example；对象类型另有 promoted）
                  │
                  ├─ Link type ─────── 两个 Object type + foreign key（外键属性）
                  │
                  ├─ Action type ───── 参数 + 提交条件 + 规则 + 副作用 + 编排
                  │                   （可 function-backed；修改 object / link / property）
                  │
                  ├─ Interface ─────── 抽象形状（无 backing dataset、不可直接实例化）
                  │                   └─ 被多个 Object type 实现（多态）
                  │
                  └─ Object type group（分类/检索原语）

  邻接但不算 Ontology resource：
    · Function        —— 在 Functions 代码仓库里编写与发布；Ontology Manager 只引用其版本
    · Value type      —— 官方明确"associated with a space and are not ontological resources"
    · Object View / Object Explorer / Workshop —— 本体的消费面（应用），不是本体定义
  运行时（不是定义）：
    · Object instance —— backing datasource → 索引（Object Storage v2）→ 可查询副本
```

关系要点（逐条都有官方依据）：

1. **Object type 是容器内一等资源**，property 挂在 object type 上；shared property 可跨 object type 复用（[Types reference](https://www.palantir.com/docs/foundry/object-link-types/type-reference/)）。
2. **Link type 由两个 object type + 外键属性定义**，status 会随两端 object type 与 foreign key 联动（[Statuses](https://www.palantir.com/docs/foundry/object-link-types/metadata-statuses/)）。
3. **Action type 是"写"的 schema**："An action type is the schema definition of a set of changes or edits to objects, property values, and links that a user can make all at once. It also includes the side effect behaviors…"（[Core concepts](https://www.palantir.com/docs/foundry/ontology/core-concepts)）。
4. **Interface 是抽象类型**："Object types are concrete… and can be instantiated as objects. By contrast, interfaces are abstract; they have schemas defined by interface properties, **are not backed by datasets, and cannot be instantiated directly** but must be instantiated as a specific object type."（[Interfaces](https://www.palantir.com/docs/foundry/interfaces/interface-overview/)）
5. **Function 不算 Ontology resource**：官方 resources 清单里没有 function；且"Changes to Functions can only be made in the Functions repository, and not in the Ontology Manager."（[Save changes](https://www.palantir.com/docs/foundry/ontology-manager/save-changes/)）但 core-concepts 把 Functions 列为与本体的集成能力。→ 结论：**Function 是本体"引用"的能力，不是本体的组成资源**，权限与生命周期在 Functions 侧。
6. **Value type 不属于本体**："Value types are associated with a space and are not ontological resources, so you cannot migrate them to another ontology."（[Migrating ontological resources](https://www.palantir.com/docs/foundry/ontologies/ontology-migration/)）——这条对 MetaOntoOS 的"语义层归谁"极有参考价值。

---

## 4 版本 / 发布 / 分支模型

### 4.1 有没有「本体版本」这个概念？—— 有，但不是用户命名的发布物

三档证据必须分开看，混起来就会得出错误结论：

| 层面 | 事实 | 证据 |
| --- | --- | --- |
| 产品/编辑面 | 官方文档中**未见**"发布本体版本 / 用户命名版本号 / 切换 active 指针"这类交互（属"文档未描述"的否定证据，见 §8 第 1 条）。实际提供的是 Save（保存后即对他人与面向用户的应用生效）、Discard、Update（合并他人已保存改动）、History、Restore | [Save changes](https://www.palantir.com/docs/foundry/ontology-manager/save-changes/)、[Review and restore changes](https://www.palantir.com/docs/foundry/ontology-manager/restore-changes/) |
| 变更隔离面 | 版本化的单位是 **branch**：`"A branch on the Ontology is a separate version of that Ontology, derived from the main version"`；评审单位是 **proposal**（"analogous to a Pull Request"）；合入靠 merge | [Ontology proposals \[Legacy\]](https://www.palantir.com/docs/foundry/ontologies/ontology-branches-legacy)、[Branching the ontology](https://www.palantir.com/docs/foundry/ontologies/branching-ontology/) |
| API 面 | 整域本体有服务端维护的版本标识：`OntologyV2.defaultBranchOntologyVersion`（string），含义是"the latest version of the Ontology on its default branch" | [API: Get Ontology](https://www.palantir.com/docs/foundry/api/v2/ontologies-v2-resources/ontologies/get-ontology)；字段语义见官方生成的 SDK 参考 [OntologyV2](https://github.com/palantir/foundry-platform-python/blob/949d1cf68464cc70ac9b1e3b46187fce117ac575/docs/v2/Ontologies/models/OntologyV2.md) |

**结论**：Palantir 的"本体版本"是**服务端自动推进的整本体版本**（跟着每次保存/branch 走），不是用户命名、不可变、需要显式发布的制品。用 Git 类比：它是 commit-ish 的内部指针，不是 release tag。MetaOntoOS 的 `1.0 / 1.1`（用户命名 + 不可变 + 唯一 active）**在 Palantir 里没有直接对应物**，对应物是 `branch + proposal + merge`（"release tag"意义上的版本 Palantir 不提供）。

关键的"保存即生效"原文：

> "Any changes you make in the Ontology Manager are stored locally in a work-in-progress state. **For these Ontology changes to be available for others and reflected in user-facing applications, you must save your changes.**"

多人并发时也是以"最新版本"为基线做合并，而不是发新版本号：

> "You can choose between keeping the changes in the **latest version of the Ontology** or overriding them with the changes in your working state."

### 4.2 「对象类型有没有独立版本？」—— 明确回答：没有

| 判据 | 官方事实 | 结论 |
| --- | --- | --- |
| 概念 | 官方对 object type 的定义里没有任何版本字段；版本化的是 `Ontology`（整域）与 `Branch` | 无独立版本 |
| 变更历史 | 对象类型只有 **History + restore to an older version**，且 restore 之后"you will need to save your changes to the Ontology for your restore to take effect" | 是历史/回滚，不是版本 |
| 生命周期 | 对象类型用 **status** 表达成熟度（Promoted/Active/Experimental/Deprecated/Example），并据此限制操作（"The API name of an active resource cannot be changed."） | 是 status，不是版本 |
| 独立发布 | 不存在"发布某个对象类型"的动作；改动随 Save/merge 进入本体 | 无对象级发布 |

**Palantir 里真正"有版本"的资源只有两类**，而且都带兼容契约：

- **Value type**："If you choose to update the constraints of a value type, **a new version of the value type is created**."（[Value type versions](https://www.palantir.com/docs/foundry/object-link-types/value-types-versions/)）
- **Function**："Versions for function releases are chosen by their publishers and are **immutable after creation**."（[Function versioning](https://www.palantir.com/docs/foundry/functions/functions-versioning/)）

> ⚠️ 命名陷阱：官方有一节叫 ["Ontology entity version control"](https://www.palantir.com/docs/foundry/object-edits/how-edits-applied/)，讲的是 Action 执行期间 object / object instance 的**运行时并发版本**（StaleObject 冲突），与语义发布版本完全无关。引用时不得混用。

### 4.3 分支模型：branch → proposal → checks → review → merge

[Branching the ontology](https://www.palantir.com/docs/foundry/ontologies/branching-ontology/) 原文：

> "The ontology integrates with **Global Branching** to enable safe, isolated development of ontology resources."
>
> "**Ontology proposal:** When you create a Global Branching proposal on a branch that includes ontology changes, an ontology proposal is automatically created to track the ontology-specific changes. The ontology proposal contains metadata such as reviews, name, and descriptions of the ontology changes being merged into `main`."
>
> "You can only branch from the **main** ontology, also known as main branch."
>
> "**While ontology entities are treated as separate resources in Global Branching, they are grouped under a single local ontology proposal.** Adding a reviewer to one ontology resource effectively adds that reviewer across all ontology resources."

即：**评审粒度是"单资源 task"，但被收进同一个本体提案**——这正好是"整域本体是顶层单位、资源是内容单位"的官方背书。

[Global Branching core concepts](https://www.palantir.com/docs/foundry/global-branching/core-concepts/) 还给出本体相对其他 Foundry 资源的特殊地位：

> "However, creating or deleting Foundry resources on a branch will affect `main`. **This does not apply to ontology resources: you can create, modify, or delete entities on the branch without affecting the `main` branch.**"
>
> rebase 定义："merge the changes from `main` into your branch and reapply your previously saved branch changes on top."

合并门槛：checks（冲突/rebasing/依赖环）+ approval policy（受保护资源需要指定 reviewer）+ merge。合并时可以选择是否触发 build。

### 4.4 治理：权限、评审、发布后生效方式

| 机制 | 官方事实（含 URL） |
| --- | --- |
| 编辑面唯一性 | 本体改动只能经 Ontology Manager（或分支上的 Ontology Manager）保存；函数改动只能去 Functions 仓库（[Save changes](https://www.palantir.com/docs/foundry/ontology-manager/save-changes/)） |
| 权限模型 | 本体角色在 **本体级或单资源级**授予（[Core concepts · Roles](https://www.palantir.com/docs/foundry/ontology/core-concepts)："Roles can be granted on the Ontology level or the individual resource level."）；接口等资源通过 Ontology roles 授权（[Interfaces](https://www.palantir.com/docs/foundry/interfaces/interface-overview/)） |
| 资源保护 | 受保护资源（object/action/link/interface/shared property）必须"在分支上改 + 提提案 + 合并"（[Branching · Resource protection](https://www.palantir.com/docs/foundry/ontologies/branching-ontology/)） |
| 评审 | "Once the policy requirements are met, approved resources change from `In Progress` to `Approved`."；proposal 可整体或按资源批准/拒绝 |
| 合并后生效 | merge 即进入 `main`；已保存的层次上"立即对其他人可见 / 反映到面向用户的应用"（save 的官方表述），**没有二次"发布"步骤** |
| 回滚 | 全局 History + 单资源 History + restore（restore 后仍需 Save）；合并后的 branch 为终态（"Merged branches are terminal"）（[Global Branching · lifecycle](https://www.palantir.com/docs/foundry/global-branching/core-concepts/)） |

---

## 5 数据边界：定义 / 数据集 / 实例

| 层 | Palantir 的事实 | 原文 |
| --- | --- | --- |
| 定义（schema） | 本体定义是可以导出导入的 JSON；不含实例值 | "**Ontology schema definitions are stored in a JSON file.**"（[Export, edit, and import](https://www.palantir.com/docs/foundry/ontology-manager/export-import/)） |
| 定义 vs 数据 | 官方显式区分 | "**Object type definitions** … refer to type-level information… Metadata does not refer to the actual data or values of an object type's properties or primary key; these are considered **ontology data**."（[Types reference](https://www.palantir.com/docs/foundry/object-link-types/type-reference/)） |
| 数据集（事实来源） | 对象类型必须挂 backing datasource，或完全由 action 产生 | "Objects are created and displayed in user applications by **adding backing datasources** or configuring actions that create objects"（[Object types](https://www.palantir.com/docs/foundry/object-link-types/object-types-overview/)）；主键/唯一性/索引约束见 [Create an object type](https://www.palantir.com/docs/foundry/object-link-types/create-object-type/) |
| 实例（索引/物化） | 实例进对象数据库索引，并周期性落成 Foundry datasets（Funnel 管理） | "…immediately applied to the **index in the object databases** and periodically flushed into a **persistent store** in the form of Foundry datasets owned and managed by Funnel."（[How user edits are applied](https://www.palantir.com/docs/foundry/object-edits/how-edits-applied/)） |

**回答"本体是否存数据"**：

- **本体（定义/元数据）不存事实**：定义是 schema + 映射 + 动作契约，导出物是 JSON。
- **但 Palantir 的本体层确实"拥有"实例的可查询副本**（OSv2 索引 + 物化到 Funnel 管理的 datasets）。所以"本体引擎能看见数据中心的数据"在 Palantir 语境下是**成立且被设计成这样的**。
- 真正的边界是**职责/界面边界**：**Ontology Manager = 定义面**（不展示实例清单）；**Object Explorer / Object Views / OSDK / Workshop = 消费面**（展示并操作实例）。

> 对 MetaOntoOS 的直接含义：本仓"本体中心不渲染行级实例值"**结论可保留，但理由要改写**。正确理由不是"本体不能持有实例视图"，而是"**定义面（Ontology Manager 类比）不渲染实例；实例展示属于消费面（Object Explorer 类比）**"。这条差别会在 §7 影响深链目标的设计。

---

## 6 对照 MetaOntoOS：哪个才是本体，哪些命名 / IA / 版本口径不符

### 6.1 运行实例只读取证（2026-12-10，宿主代理 API）

以只读会话调用 `GET /metaontoos-platform/ontology-kernel-api/models/active` 与 `?page=1&pageSize=50`（原始响应留档 `.local/pm-e/runtime/active.json`、`directory.json`）：

```
版本目录（total = 2）
  local-ontology  1.0  published  active=false  workspaceActive=false
  local-ontology  1.1  published  active=true   workspaceActive=true
生效本体（models/active）
  modelId=local-ontology  version=1.1  revision=2  status=published
  objectTypes=310  relationTypes=10
  actions=0  flows=0  bindings=0  rules=0  identityRules=0  valueRules=0
  semantics.items=0
  definition.sections 无键（sections.releases 不存在，source.releases 不存在）
```

结论：**实例里只有一个本体（`local-ontology`）+ 2 个整域版本，310 个对象类型全在这一个本体里**；"五层"中的动作、编排、绑定、规则、语义当前**都是 0**。这意味着：如果把"本体"这个词挂到 310 行对象类型上，用户看到的本体实际上只有"语义骨架"，而这恰恰是 Palantir 明确说"不只是 schema/目录"的那部分。

### 6.2 逐项对照

| # | Palantir 口径 | MetaOntoOS 现状（证据） | 判定 |
| --- | --- | --- | --- |
| 1 | Ontology = 整域 artifact（§2.2） | `local-ontology` + 其 1.1；「版本与发布」页是唯一的版本门 | ✅ 这才是本体（**但名字被首页占用了**） |
| 2 | Object types 是一个独立目录页 | 首页 `<h1>本体列表</h1>`，一行一个对象类型；`aria-label="本体列表"`（`OntologyModelWorkspace.tsx:123,125`）；目录 `aria-label="本体对象列表"`（`ObjectTypeDirectory.tsx:39`）；表头文案"本体版本 1.1 · 内核修订 2 · 共 310 个本体对象"（`ObjectTypeDirectory.tsx:42`） | ❌ **命名错误**：这是对象类型目录，Palantir 叫 Object types，不叫 Ontology |
| 3 | 组件注释已自认"一行一个对象类型=语义单位" | `OntologyModelWorkspace.tsx:38-41`："lists 本体对象 (one row per object type) … object types are the semantic units inside the current ontology version; the center has no version-record level at all." | ⚠️ 认知正确，但**文案仍叫"本体列表"**，实现与命名自相矛盾 |
| 4 | 本体级版本 = branch（服务端自动） | 用户命名 + 不可变 + 唯一 active：1.0/1.1，`publishModel`/`activateModel` | ⚠️ **本体级版本方向对，机制不是 Palantir**（对 OWL 2 可辩护，见 §7 保留项） |
| 5 | 对象类型无独立版本，靠 status | 对象无 status 字段（`active.json` 中 objectType 只有 `id/name/key/description/properties`）；对象状态由本体版本派生（`ObjectVersions.tsx:21-23`、`ADR 0022 §3`） | ❌ **缺治理维度**：只有"发布/未发布"二元，缺 experimental/active/deprecated |
| 6 | 变更隔离 = branch + proposal + merge | 无分支、无提案；只有对象发布记录（`sections.releases`，实例为空）与整域版本 | ⚠️ 缺"变更集/评审/合并"层（`ADR 0021` 被取代后这块是空白） |
| 7 | 对象级 release 不存在 | `publishObjectRelease` 降为审批记录；前端已移除对象"版本"页签（`record-templates.ts:11` 的 `objectTabs` 无 `versions`）；顶栏只剩一个「发布版本」（`OntologyWorkbenchEditor.tsx:261`） | ✅ **方向完全正确**，且比 Palantir 更严格（Palantir 连"对象发布"这个动作都没有） |
| 8 | 定义面 vs 消费面分离 | 「数据摘要（数据中心只读）」页签，不渲染行级值（`ObjectDirectoryPage.tsx:104-108`；`ReleasesPage.tsx:35`） | ✅ 结论对，**理由需改写**（§5） |
| 9 | 语义是 property/type 的元数据，不单独成"层"；value type 属 space 不属本体 | 「语义与口径」独立业务页（`record-templates.ts:13`）+ `semantics.items[].versions[]`（`ObjectDirectoryPage.tsx:67`、`ADR 0020 §1`） | ⚠️ **自创层**：Palantir 无对应物；可保留但必须标"平台扩展" |
| 10 | 死代码风险：第二套"本体列表" | `ModelVersionDirectory.tsx:79` 在 `groupByOntology` 时 `aria-label='本体列表'`，按 `modelId` 分组（`:65-76`），但**全仓无调用方**（`grep groupByOntology` 仅命中定义与自身） | ❌ 两处都叫"本体列表"，且一个没接上 |

### 6.3 明确回答「哪个才是本体」

> **本体 = `local-ontology`：一个整域本体（含 310 个对象类型、10 个关系类型，以及可以继续加入的属性/动作/绑定/语义）。**
> **它的当前状态 = 本体版本 1.1（唯一 active）。**
> **首页那一列 310 行 = 对象类型（本体对象）目录，不是本体列表。**
> **对象级 release = 审批记录，不是版本，也不是本体。**

补充一句产品裁决要点：**"整域版本"和"对象类型"这两件事在 Palantir 里都存在，只是层级不同**——Palantir 用"整域本体 + 分支/提案"管发布，用"对象类型 status"管单个资源的成熟度。本仓把两件事压成了"整域版本 + 对象发布记录"，丢掉了 status 这一层。

---

## 7 必须改 / 应该改 / 可以保留

### 7.1 必须改（P0，口径错误，会误导用户与后续 Agent）

| # | 改什么 | 证据 | 验收方式 |
| --- | --- | --- | --- |
| M1 | 首页标题与 aria-label 由「本体列表」改为「**对象类型**」（或「本体对象目录」）；全站"本体"字样只允许指整域本体 | 官方：object types 是独立目录页（[Object types](https://www.palantir.com/docs/foundry/object-link-types/object-types-overview/)）；本仓：`OntologyModelWorkspace.tsx:123,125`；运行实例 310 行对象类型、仅 1 个本体 | 文案走查：页面/无障碍标签中"本体列表"零命中；新增术语守卫测试（`本体列表` → `对象类型`）；人工点检 `/workbench` 首页标题与浏览器无障碍树 |
| M2 | 删除或明确关闭第二套「本体列表」：`ModelVersionDirectory` 的 `groupByOntology` 分支 | 本仓：`ModelVersionDirectory.tsx:54,65-76,79`；`grep groupByOntology` 无调用方 | 组件参数与分支删除；或加测试断言"全仓仅一处'本体列表'文案"；`node --test frontend/packages/workbench/tests/*.test.mjs` 通过 |
| M3 | 给对象类型补 **status（experimental / active / deprecated / example，对象类型可 promoted）**，替代"已发布/未发布"作为成熟度表达；对象目录行与对象详情显示 status | 官方：[Statuses](https://www.palantir.com/docs/foundry/object-link-types/metadata-statuses/)（"Every object type, property, link type, action, or interface in the Ontology has a status"）；本仓：`active.json` 对象类型无 status 字段；`ObjectDirectoryPage.tsx:125` 只有版本派生的发布标签 | 契约 `OntologyObject` 增 `status`；对象目录每行可见；默认新对象为 `experimental`；`active` 时禁改 key（对齐官方"API name of an active resource cannot be changed"）；契约测试 + 真库用例 |
| M4 | 「本体版本」机制必须在产品内标注来源：它是**平台自定的版本模型（OWL 2 series + version IRI 口径）**，不是 Palantir 的发布模型；同时把 Palantir 的对应物（branch/proposal）写进"版本与发布"页说明 | 官方：[Ontology proposals \[Legacy\]](https://www.palantir.com/docs/foundry/ontologies/ontology-branches-legacy)（branch = "a separate version of that Ontology"）、[Save changes](https://www.palantir.com/docs/foundry/ontology-manager/save-changes/)（无发布步骤）；本仓：`ADR 0020` 引 OWL 2、`ReleasesPage.tsx:35` | 「版本与发布」页帮助文案含"本机制为平台版本模型；Palantir 对应 branch/proposal"；文档同步修订 ADR 0020/0022 相关段落 |

### 7.2 应该改（P1，能力缺口）

| # | 改什么 | 证据 | 验收方式 |
| --- | --- | --- | --- |
| S1 | 补"变更集/提案"层：把对象级 release 记录作为**变更集内容**（谁改了什么、谁批了），提供"按资源看历史 + restore"视图（Palantir 回滚粒度是**单资源**，本仓是整版本切指针） | 官方：[Review and restore changes](https://www.palantir.com/docs/foundry/ontology-manager/restore-changes/)（"restore an object type to an older version"）；[Branching](https://www.palantir.com/docs/foundry/ontologies/branching-ontology/)（提案按资源评审、合并为一个本体提案）；本仓：`sections.releases` 为空 | 有"资源历史"面板可回到某对象历史状态（生成新草稿而非移动 active）；有提案视图聚合多资源改动；测试覆盖"restore 不改 active" |
| S2 | 语义层明确标为"平台扩展"并停止用 `versions` 命名（`frozenCopies`/`snapshots`） | 官方无对应资源（resources 清单见 [Ontologies](https://www.palantir.com/docs/foundry/ontologies/ontologies-overview)）；本仓 `ADR 0022 §2` 已要求改名为"语义固定副本"，`ADR 0022` P1 待办 | 契约字段改名 + 文案走查；`semantics.items[].versions` 不再出现在用户可见文案 |
| S3 | 「数据摘要」的深链目标从"数据中心目录"改为**对象浏览/实例消费面**，并按"定义面 vs 消费面"重写说明 | 官方：定义面（Ontology Manager）不展示实例，消费面（Object Explorer / Object Views）展示（[Ontology Manager](https://www.palantir.com/docs/foundry/ontology-manager/overview/)、[Core concepts · Object Views](https://www.palantir.com/docs/foundry/ontology/core-concepts)）；本仓 `ObjectDirectoryPage.tsx:104-108` | 文案改为"实例在消费面查看"；深链至少指向"业务对象"而非"数据目录"；无伪造实例数 |
| S4 | 动作类型按 Palantir 口径补齐**契约要素**（参数、提交条件、规则、副作用）并在对象页与"动作与编排"页体现；当前实例 actions=0，UI 有入口但无任何动作 | 官方：[Action types](https://www.palantir.com/docs/foundry/action-types/overview/)、[Core concepts](https://www.palantir.com/docs/foundry/ontology/core-concepts)；本仓 `active.json`：actions=0 | 至少 1 个真实 action 类型（含参数/提交条件）在生效版本中可用；接口契约与前端表单一致 |

### 7.3 可以保留（含"不是 Palantir 但要留"）

| # | 保留项 | 理由与证据 |
| --- | --- | --- |
| K1 | **整域不可变版本 + 唯一 active 指针**（1.0/1.1） | 不是 Palantir 机制，但与 [OWL 2 ontology series + version IRI](https://www.w3.org/TR/owl2-syntax/#Ontology_IRI_and_Version_IRI) 对齐，且解决"跨对象关系/动作原子生效"（`ADR 0022 §1`）。保留，但按 M4 标注来源 |
| K2 | **对象级 release 降为审批记录**（不移动 active） | 比 Palantir 更严格：Palantir 连"对象发布"都不存在（§4.2）。保留作审计无害，符合 `ADR 0022 §1` |
| K3 | **对象类型不单独发布** | 与官方一致（"no object-level publish" 由 §4.2 四条判据支撑） |
| K4 | **一行一个对象类型的入口层级**（不恢复容器层级） | IA 目标正确（避免"先点容器再点对象"）；只改标题（M1），不改层级 |
| K5 | **`auto-*` 内部工作副本隐藏 + 显式标注"非版本"** | 与 Palantir"工作态（work-in-progress）不是版本"一致：[Save changes](https://www.palantir.com/docs/foundry/ontology-manager/save-changes/) "stored locally in a work-in-progress state" |
| K6 | **本体中心不渲染行级实例值** | 结论与 Palantir 定义面一致（§5）；只改理由与深链（S3） |

---

## 8 不确定项与需要二次核实的点

1. **`OntologyVersion` 的语义精度未证**。官方 API 只暴露 `defaultBranchOntologyVersion`（string），概念文档未说明"版本号何时递增、是否可冻结、能否按版本读取本体定义"。需查 `Get Ontology` 是否有版本参数、以及 Ontology 相关 endpoint 对 `version`/`branch` 的支持面。
2. **"能否按版本读本体"**：官方 Code Workspaces 文档只说"New Ontology SDKs require a package name and **an associated Ontology**"，并允许 SDK 自身多版本（[Code Workspaces](https://www.palantir.com/docs/foundry/code-workspaces/ontology)），**未描述"SDK pin 到某个 ontology 版本号"**。第三方博客（AKOS）称 OSDK 按版本/分支生成，属未证说法。若"消费侧只 pin branch 不 pin 版本"成立，可进一步证明"Palantir 的版本是内部指针，不是用户发布物"。需核实 Developer Console / OSDK 文档。
3. **Function 是否算 Ontology resource**：概念页把 Functions 列入本体要素，`Ontology resources` 清单与迁移清单都不含 function，且 function 只能在 Functions 仓库改。本报告采信后者的"资源清单"口径，建议二次确认（影响 S4 的边界）。
4. **多本体场景未验证**：本仓只有一个 `modelId`（`local-ontology`），"本体列表应显示 1 行还是 N 行"没有真实数据可验；Palantir 侧的多本体（private/shared，1:1 space）只在文档层面确认。若后续做多本体，M1 的标题会影响 IA（"对象类型目录"需带本体上下文）。
5. **本轮无 UI 截图**：环境具备登录条件，但取证走的是宿主代理只读 API（结果同上 §6.1）+ 源码，未驱动浏览器截图。若需要"页面现状"证据，建议补一张 `/workbench` 首页（标题「本体列表」+ 表头"共 310 个本体对象"）与「版本与发布」页截图，存 `.local/pm-e/`。
6. **未覆盖 AIP 侧表述**：AIP（Agent/Logic/Evals）是否另有"ontology version"提法未逐一核查；本轮只结论 Foundry 侧。

---

### 附：引用分级说明

- **官方文档（本报告结论依据）**：`palantir.com/docs/foundry/**`（core-concepts、ontology/overview、ontologies/ontologies-overview、object-link-types/*、interfaces、action-types、ontology-manager/*、ontologies/branching-ontology、global-branching/core-concepts、object-edits/how-edits-applied、functions/functions-versioning）；`palantir.com/docs/foundry/api/**`（Get Ontology）。
- **官方生成的 SDK 参考（仅用于字段语义补充）**：`github.com/palantir/foundry-platform-python` 的 `OntologyV2` 模型页。
- **未采用为定义依据**：第三方博客与社区帖（如 AKOS "Pick the Ontology version"、腾讯云社区文章、Strata 架构研究）。它们对"OSDK pin 版本"等说法有参考价值，但**不能当官方定义**，仅列入 §8 待核实。
