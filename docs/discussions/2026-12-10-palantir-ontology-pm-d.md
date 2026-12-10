# Palantir Ontology 官方定义对标与 MetaOntoOS 再裁决（PM-D）

日期：2026-12-10。作者：PM-D。状态：**独立调研结论，供产品裁决。**
范围：只回答「Palantir 口径下哪个才是本体」，并据此审视 MetaOntoOS 的命名、信息架构与版本粒度；不改代码。

方法与证据边界：

- 定义只取 `palantir.com/docs` 官方文档；检索中出现的 Zenodo/SSRN 论文、GitHub 研究笔记、社区问答只作线索，**未作为定义依据**。
- 官方文档正文通过抓取页面 HTML 后抽取正文核对（抓取时间 2026-12-10），引用保留英文原句并附可点击 URL；不把第三方转述当原文。
- 本仓证据以 `file:line` 为准；`3104 /health` 实测 `{"ready":true}`，`3103 /workbench` 未登录返回 401，故本轮未截 UI 图，运行实例的页面计数待登录后二次核对。
- 结论独立得出；未采用其他 PM 的论证作为依据。

---

## 1 一句话结论

**Palantir 的「本体」单位不是对象类型，而是「一个本体产物（ontology artifact）」：它把一个 space 内的 object types、link types、action types、interfaces、shared properties、object type groups 等资源组织成一个整体语义与动能层，1:1 映射到一个 space。**

对象类型只是这个产物里的资源；Palantir 没有「编号化的 Ontology 版本」这种发布物，变更隔离由 Global Branching（branch → proposal → rebase → merge）加资源级保存历史承担。**因此按 Palantir 口径：MetaOntoOS 里 `modelId=local-ontology` 的整个本体才是「本体」；首页每一行只是「对象类型」，`1.0/1.1` 是这个本体的一个发布快照，不是「Ontology 的版本」。**

---

## 2 官方定义与原文引用

### 2.1 什么是 Ontology

> "An Ontology is a categorization of the world. In Foundry, the Ontology is the digital twin of an organization, integrating the organization's digital assets (datasets and models) into a coherent whole. The Foundry Ontology creates a complete picture of an organization's world by mapping datasets and models to object types, properties, link types, and action types."
>
> —— [Ontology building · Core concepts](https://www.palantir.com/docs/foundry/ontology/core-concepts/)

> "The Palantir Ontology is an operational layer for the organization. The Ontology sits on top of the digital assets integrated into the Palantir platform (datasets, virtual tables, and models) and connects them to their real-world counterparts... In many settings, the Ontology serves as a digital twin of the organization, containing both the semantic elements (objects, properties, links) and kinetic elements (actions, functions, dynamic security) needed to enable use cases of all types."
>
> —— [Ontology building · Overview](https://www.palantir.com/docs/foundry/ontology/overview/)

> "The heart of Palantir's architecture is the Ontology system. The Ontology integrates an enterprise's data, logic, action, and security policies into an intuitive representation that both humans and AI agents can wield."
>
> —— [Architecture Center · Overview](https://www.palantir.com/docs/foundry/architecture-center/overview)

### 2.2 本体的「单位」：一个 artifact，装一组资源

这是回答「哪个才是本体」最直接的一段官方定义：

> "An ontology is an artifact which stores ontological resources or entities, including the following: [Object types, Link types, Action types, Interfaces, Shared properties, Object type groups]. We call these resources Ontology resources."
>
> —— [Ontologies · Overview](https://www.palantir.com/docs/foundry/ontologies/ontologies-overview/)（方括号内为原文列表的转写，非原文标点）

> "An ontology is mapped 1:1 with a space. When a new space is created, a corresponding ontology with the same name is simultaneously created with the same organization markings as the space."
>
> —— [Ontologies · Overview](https://www.palantir.com/docs/foundry/ontologies/ontologies-overview/)

> "Several teams share this single ontology: the operational consumers who use the application, the application developers who build it, and the pipeline developers who maintain its backing data. Working with other teams is not a reason to create a second ontology."
>
> —— [Ontologies · Overview](https://www.palantir.com/docs/foundry/ontologies/ontologies-overview/)

这三段合起来给出了单位：**本体是「装资源的 artifact」，不是资源之一**；一个组织/空间通常只有一个本体，团队多不是再建一个本体的理由。对象类型多、团队多，都不改变本体单位。

### 2.3 资源各自的官方定义

| 资源 | 官方定义（原文） | URL |
| --- | --- | --- |
| Object type | "An object type is the schema definition of a real-world entity or event." | [Object types · Overview](https://www.palantir.com/docs/foundry/object-link-types/object-types-overview/) |
| Property | "A property of an object type is the schema definition of a characteristic of a real-world entity or event." | [Core concepts](https://www.palantir.com/docs/foundry/ontology/core-concepts/) |
| Shared property | "A shared property is a property that can be used on multiple object types in your ontology." | [Core concepts](https://www.palantir.com/docs/foundry/ontology/core-concepts/) |
| Link type | "A link type is the schema definition of a relationship between two object types." | [Link types · Overview](https://www.palantir.com/docs/foundry/object-link-types/link-types-overview/) |
| Action type | "An action type is the schema definition of a set of changes or edits to objects, property values, and links that a user can take at once. It also includes the side effect behaviors that occur with action submission." | [Action types · Overview](https://www.palantir.com/docs/foundry/action-types/overview/) |
| Interface | "An interface is an Ontology type that describes the shape of an object type and its capabilities." | [Interfaces · Overview](https://www.palantir.com/docs/foundry/interfaces/interface-overview/) |
| Function | "A function is a piece of code-based logic that takes in input parameters and returns an output. Functions are natively integrated with the Ontology..." | [Core concepts](https://www.palantir.com/docs/foundry/ontology/core-concepts/) |
| Value type | "Value types are semantic wrappers around a field type comprised of metadata and constraints..." | [Types reference](https://www.palantir.com/docs/foundry/object-link-types/type-reference/) |
| Object type group | "Object type groups are a classification primitive that helps users better search and explore their ontology." | [Types reference](https://www.palantir.com/docs/foundry/object-link-types/type-reference/) |

**易混点：object type vs object instance。** 官方把两者明确分开，并把实例称为 "ontology data"：

> "Object type definitions, sometimes just referred to as 'object types', refer to type-level information about ontology entities such as object types, link types, and action types... Metadata does not refer to the actual data or values of an object type's properties or primary key; these are considered ontology data."
>
> "Object instances, sometimes just referred to as 'objects', are the actual primary key and property values for specific instances of an ontology entity."
>
> —— [Types reference](https://www.palantir.com/docs/foundry/object-link-types/type-reference/)

### 2.4 官方与第三方的区分

本文所有定义性引文均来自 `palantir.com/docs`。检索结果中常见的「Palantir 本体是语义层/数字孪生」类博客、论文（如 Zenodo/SSRN 的 ontology governance 论文、GitHub 上的 Palantir study）**没有**被引用为定义；它们最多只能作为解释性材料，不能用来裁决产品口径。

---

## 3 组成资源与关系图

### 3.1 资源清单（按「本体产物」归类）

| 层 | 资源 | 说明 |
| --- | --- | --- |
| 容器 | Ontology | 一个 space 对应一个本体产物；持有下列资源 |
| 语义（名词） | Object type、Property、Shared property、Value type、Interface、Object type group | 类型/属性/值类型/抽象接口/分组 |
| 关系（名词） | Link type | 两个 object type 之间的双向关系定义；跨本体不支持 |
| 动能（动词） | Action type、Function | 动作定义与其背后的代码逻辑；动作编辑对象/属性/链接 |
| 实例（数据） | Object instance、Link instance | 官方称为 "ontology data"；由 backing datasource 索引或由 action 写入 |
| 运行配置 | Object View 等 | 面向应用的展示配置，不属于 Ontologies 资源清单的核心六类 |

### 3.2 文字关系图

```text
Space (1) ──1:1── Ontology artifact (1)
                        │ contains
                        ├── Object type (n)
                        │      ├── Property (n)
                        │      ├── Shared property (reuse across types)
                        │      ├── implements ──> Interface (n:m)
                        │      └── grouped by ──> Object type group (n:m)
                        ├── Link type (n)  ── two sides ──> Object type A / Object type B
                        ├── Action type (n)
                        │      ├── edits ──> Object type / Property / Link type
                        │      ├── parameters / rules / submission criteria / side effects
                        │      └── may call ──> Function (n)
                        ├── Function (n)  ── code-based logic, versioned separately
                        ├── Interface (n) ── abstract; implemented by Object type
                        └── Shared property (n)
Object type ──backed by──> Datasource (dataset / restricted view / stream)
                                 │ indexed by Funnel
                                 ▼
                           Object database (Object Storage v2)
                                 │ holds
                                 ▼
                     Object instances + Link instances ("ontology data")
```

关键关系约束（官方原文）：

- 链接不能跨本体：**"Links between object types across different Ontologies are not supported. In this case, you may prefer to leverage a shared Ontology."**（[Link types](https://www.palantir.com/docs/foundry/object-link-types/link-types-overview/)）——这从反面证明本体是链接的边界容器。
- 接口是抽象的、不能被实例化：**"Interfaces are abstract; they have schemas defined by interface properties, are not backed by datasets, and cannot be instantiated directly but must be instantiated as a specific object type."**（[Interfaces](https://www.palantir.com/docs/foundry/interfaces/interface-overview/)）
- 对象类型可以没有 backing datasource、完全由 action 创建：**"If every object will be created through actions, you can instead create the object type without a backing datasource."**（[Object types](https://www.palantir.com/docs/foundry/object-link-types/object-types-overview/)）

---

## 4 版本 / 发布 / 分支模型

### 4.1 先给结论

本次核对覆盖 Ontologies Overview、Branching、Review proposals、Legacy branches、Ontology Manager 的 Save/History/Restore、Object type metadata、Value type versions、Function versioning 等页面；**没有任何一页把 Ontology 本身描述成带版本号、可发布、可激活的「Ontology version」资源**。官方页面里 "version" 的出现集中在四类：branch（"separate version of that Ontology"）、history restore（"older version"）、value type version、function version。

| 问题 | 结论 | 依据 |
| --- | --- | --- |
| Palantir 有没有「Ontology 版本」这个资源/编号？ | **没有。** 官方没有把 Ontology 描述成带版本号、可发布的不可变对象；Ontology 是 artifact，变更在 main 上保存，隔离靠 branch/proposal | Ontology 是 artifact（Ontologies Overview）；变更管理是 save/history（Ontology Manager）；隔离是 Global Branching（Branching the ontology） |
| 那「版本」在 Palantir 指什么？ | **branch 是「本体的一份分离版本」**（legacy 官方措辞），proposal 像 PR；另有资源级 history/restore | "A branch on the Ontology is a separate version of that Ontology"（Legacy）；"An ontology proposal is analogous to a Pull Request"（Review proposals） |
| 对象类型有没有独立版本？ | **没有独立发布版本。** object type 元数据里没有 version 字段；状态是 active/experimental/deprecated，另有 index status、writeback | [Object type metadata](https://www.palantir.com/docs/foundry/object-link-types/object-type-metadata/) |
| 对象类型有没有「历史版本」？ | 有**编辑历史**和「restore to an older version」，但这是历史回退点，不是版本号/版本发布 | [Review and restore changes](https://www.palantir.com/docs/foundry/ontology-manager/restore-changes/) |
| 哪些资源明确有版本？ | **Value type 有版本**（约束不可变，改约束生成新版本）；**Function 有 semver 版本**（发布者选择，版本不可变） | [Value type versions](https://www.palantir.com/docs/foundry/object-link-types/value-types-versions/)；[Function versioning](https://www.palantir.com/docs/foundry/functions/functions-versioning/) |

### 4.2 分支 / 提案 / 合并（官方模型）

> "The ontology integrates with Global Branching to enable safe, isolated development of ontology resources."
>
> "Ontology proposal: When you create a Global Branching proposal on a branch that includes ontology changes, an ontology proposal is automatically created to track the ontology-specific changes. The ontology proposal contains metadata such as reviews, name, and descriptions of the ontology changes being merged into `main`."
>
> —— [Branching the ontology](https://www.palantir.com/docs/foundry/ontologies/branching-ontology/)

> "An ontology proposal is analogous to a Pull Request in a version control system. Proposals serve as a mechanism for reviewing and approving changes made in a separate branch before they are integrated into main."
>
> —— [Review ontology proposals](https://www.palantir.com/docs/foundry/ontologies/review-ontology-proposals/)

> "Each ontology resource is considered an individual task."
>
> "While ontology entities are treated as separate resources in Global Branching, they are grouped under a single local ontology proposal."
>
> —— [Branching the ontology](https://www.palantir.com/docs/foundry/ontologies/branching-ontology/)

> "Branch: A branch on the Ontology is a separate version of that Ontology, derived from the main version, designed to enable experimentation and changes without impacting the main branch."
>
> —— [Ontology proposals [Legacy]](https://www.palantir.com/docs/foundry/ontologies/ontology-branches-legacy/)（**Legacy 页，已被 Global Branching 取代，但官方确实用 "version" 称呼 branch**）

合并与回退的边界：

- rebase 把 main 的新变更合进 branch；冲突按资源解决（use main / keep branch / custom change）。
- 合并后生效于 main；**"Proposals cannot be reverted automatically. To undo a proposal, you must undo the different changes within it."**（Legacy 页）
- 也就是说，Palantir 的「生效」是 **merge into main**，不是「激活某个编号版本」。

**粒度结论：**

1. **编辑粒度 = 资源级**：object type、link type、action type、interface、shared property 各自保存、各自成为 proposal 里的 task。
2. **隔离粒度 = branch**：一个 branch 可以包含多个资源的变更；受保护资源必须走 branch。
3. **生效粒度 = 一个 proposal 整体 merge 到 main**（不是逐个资源发布，也不是 ontology 整体打版本号）。
4. **没有「object type 发布版本」这一级，也没有「ontology version」这一级**；只有资源级 task 审批 + branch/proposal + main。

### 4.3 保存 / 历史 / 回退（不是版本号）

> "Any changes you make in the Ontology Manager are stored locally in a work-in-progress state. For these Ontology changes to be available for others and reflected in user-facing applications, you must save your changes."
>
> —— [Save changes to the Ontology](https://www.palantir.com/docs/foundry/ontology-manager/save-changes/)

> "Each entry in the edits history corresponds to a single instance of a user saving changes."
>
> "Follow the steps below to restore an object type to an older version... After restoring an object type to a previous version, any changes that were made after the entry you selected will be undone. The changes will be added to your working state and you will need to save your changes to the Ontology for your restore to take effect."
>
> —— [Review and restore changes](https://www.palantir.com/docs/foundry/ontology-manager/restore-changes/)

这两段说明：Palantir 的「版本」在日常操作里是**保存点/历史条目**，回退是「把旧内容放回工作态再保存」，不是发布一个不可变版本号。

### 4.4 对象类型没有独立发布版本（关键回答）

官方 object type 元数据字段完整清单里**没有 version**：

> "An object type is represented in the Ontology by the following metadata: ID; RID; Icon; Display name; Plural display name; Description; Groups; API name; Visibility; Status; Index status; Writeback."
>
> —— [Object type metadata](https://www.palantir.com/docs/foundry/object-link-types/object-type-metadata/)

其中：

- **Status** 是 "active, experimental, or deprecated"，是**生命周期状态**，不是版本。
- **Index status** 是 "success, failed, or not started"，是**索引状态**，不是版本。
- **Writeback** 是是否有回写数据集，不是版本。

唯一容易被误读为「对象类型版本」的是 Actions 的一致性机制：

> "The Ontology includes mechanisms for checking version consistency of both object types and object instances, with differing behaviors between Object Storage v1 (Phonograph) and Object Storage v2."
>
> —— [How user edits are applied · Ontology entity version control](https://www.palantir.com/docs/foundry/object-edits/how-edits-applied/)

这是**事务一致性用的实体版本（entity version）**，用于避免把 Action 应用到错误版本的对象，不是用户可见的发布版本。不要拿它证明「对象类型有版本」。

### 4.5 对照表：Palantir 的版本词汇

| 概念 | Palantir 官方叫法 | 是否有编号/不可变发布物 | 备注 |
| --- | --- | --- | --- |
| 本体整体 | Ontology (artifact) | 否 | 1:1 space；main 是活的 |
| 变更隔离 | Branch | 否（branch 是「separate version」的比喻） | 从 main 拉出；可 rebase |
| 评审/合并 | Ontology proposal | 否 | 像 PR；按资源拆 task |
| 生效 | Merge into main | 否 | 不是 activate 版本号 |
| 资源历史 | History / restore | 否 | 保存点；回退后仍需 save |
| Object type | Object type | **否** | Status 是 active/experimental/deprecated |
| Value type | Value type version | **是** | 约束变更新版本；不可变 |
| Function | Function version (semver) | **是** | 发布者选版本；不可变 |

---

## 5 数据边界：定义、数据集、实例

### 5.1 定义（metadata）与实例（ontology data）分开

- 定义：object types、link types、action types 等 schema/metadata，由 **Ontology Metadata Service (OMS)** 管理。
  > "The Ontology Metadata Service (OMS) is an overarching service that defines the set of ontological entities that exist. This definition includes the metadata of object types, the link types that describe any relationships between object types, the action types that can modify object data in a structured and controlled way, and more."
  >
  > —— [Ontology architecture](https://www.palantir.com/docs/foundry/object-backend/overview/)
- 实例：官方称 "ontology data"，由 object databases 存储索引后的对象数据。
  > "Object databases are the services responsible for storing the indexed object data in the Ontology and are designed to provide fast data querying and query computation for user applications."
  >
  > —— [Ontology architecture](https://www.palantir.com/docs/foundry/object-backend/overview/)

### 5.2 数据从哪来：backing datasource + Funnel 索引

> "The Object Data Funnel ('Funnel') is a microservice in the Object Storage v2 architecture responsible for orchestrating data writes into the Ontology. Funnel reads data from Foundry datasources (such as datasets, restricted views, and streaming datasources) and user edits (from Actions) and indexes these data into object databases. Funnel also ensures that indexed data is kept up-to-date as the underlying datasources update."
>
> —— [Ontology architecture](https://www.palantir.com/docs/foundry/object-backend/overview/)

> "The Foundry Ontology is backed by multiple services that work together to index, store, query, and manipulate objects in the Ontology."
>
> —— [Ontology architecture](https://www.palantir.com/docs/foundry/object-backend/overview/)

对象类型的属性值来自 backing datasource：

> "Backing datasource: The source of the data used as property values for objects of this type."
>
> —— [Create an object type](https://www.palantir.com/docs/foundry/object-link-types/create-object-type/)

Action 产生的用户编辑会进入 writeback dataset：

> "The most up-to-date version of object data with user edits incorporated will be captured in an object type's writeback dataset."
>
> —— [Action types](https://www.palantir.com/docs/foundry/action-types/overview/)

### 5.3 Ontology 存不存数据？

**存。** 官方把 Ontology 描述成快速访问的存储/索引层：

> "Foundry's Ontology is a fast-access storage layer that allows you to bind object definitions to interactive data for queries, links, scenarios, and actions. Data in the Foundry Ontology is indexed for fast access and for safe edits by multiple simultaneous editors."
>
> "Ontology volume is a measure of the total size of the indexed object sets and their links with each other."
>
> —— [Ontology volume usage](https://www.palantir.com/docs/foundry/ontologies/volume-usage/)

但要精确区分三层：

1. **定义/元数据**（OMS）：类型、属性、链接、动作。
2. **索引/实例数据**（object databases）：从 backing datasource 和 action edits 索引来的对象/链接，用于查询与编辑。
3. **权威源数据**（datasource / writeback dataset）：datasource-backed 对象类型的属性值仍来自 backing datasource；action 编辑落到 writeback dataset。

所以更准确的说法是：**Ontology 是一个带索引对象数据的操作层；它不是脱离 datasource 的新的业务事实账本（对 datasource-backed 类型而言），但它确实拥有/存储索引后的对象数据。** 不能简单说「本体不存数据」。

### 5.4 权限也证明 schema 与 data 是两条边界

> "Migrating to projects affects only the permissions for ontology resources (the schema), not the permissions for object and link instances (the data). For datasource-backed object types, users need permissions on both the object type and the backing datasource to see object instances."
>
> "Object types without backing datasources must be saved in projects and use project-based permissions. They also require an object security policy to determine who can view their objects."
>
> —— [Ontology permissions](https://www.palantir.com/docs/foundry/object-permissioning/ontology-permissions/)

这给出一个很强的产品结论：**类型可见 ≠ 实例可见**；实例可见性由 backing datasource 权限或对象/属性安全策略决定。

### 5.5 治理：Ontology Manager、权限、提案/评审/合并、生效方式

Palantir 的治理不是一个「发布按钮」，而是多层机制叠加：

| 治理层 | 机制 | 官方原文/URL |
| --- | --- | --- |
| 编辑入口 | **Ontology Manager**（OMA）统一创建/维护 object type、link type、action type、function 等；工作区是 WIP，需 Review edits → Save | "Any changes you make in the Ontology Manager are stored locally in a work-in-progress state... you must save your changes." [Ontology Manager](https://www.palantir.com/docs/foundry/ontology-manager/overview/)、[Save changes](https://www.palantir.com/docs/foundry/ontology-manager/save-changes/) |
| 并发/冲突 | Save 时若他人已保存，先 Update 合并；冲突逐资源解决；破坏性变更需输入实体名确认 | 同上（Handle updates and merge conflicts / Respond to a warning message） |
| 权限 | schema 用 Compass 项目权限；实例用 backing datasource 权限或 object/property security policy；二者分开授予 | "Migrating to projects affects only the permissions for ontology resources (the schema), not the permissions for object and link instances (the data)." [Ontology permissions](https://www.palantir.com/docs/foundry/object-permissioning/ontology-permissions/) |
| 变更评审/合并 | 受保护资源必须走 branch；创建 proposal；按资源拆 task 审批；rebase 解决冲突；merge 到 main | "Once protection is enabled, you must make changes on a separate branch and create a proposal to merge them into the main branch." [Branching](https://www.palantir.com/docs/foundry/ontologies/branching-ontology/)、[Review proposals](https://www.palantir.com/docs/foundry/ontologies/review-ontology-proposals/) |
| 生效方式 | Save 后对他人/应用可见（main）；branch 需 merge 才生效；无「activate 某个版本号」步骤 | "For these Ontology changes to be available for others and reflected in user-facing applications, you must save your changes."；merge 语义见 Branching |
| 回退 | 资源级 History → restore（放回 working state）→ 再 Save；proposal 不能自动 revert | [Review and restore changes](https://www.palantir.com/docs/foundry/ontology-manager/restore-changes/)；Legacy 页 "Proposals cannot be reverted automatically" |

对 MetaOntoOS 的直接映射：

- 已有：Ontology Manager 等价物（本体工作台）、save/check/publish、active 指针、版本对比、对象级审批记录。
- 缺失：**proposal/评审/合并**这一层；**schema 权限与实例权限分离**；**资源级历史/restore**（现在只有整域版本回退）。
- 不应照搬：Palantir 的「save 即生效」在 MetaOntoOS 被替换为「save → check → publish → activate」，这是更强的发布控制，属于产品选择，不必为了对齐而放弃。

---

## 6 对照 MetaOntoOS：哪个才是本体、哪些口径不符

### 6.1 当前实现的事实（先列证据）

| 事实 | 证据 |
| --- | --- |
| 首页一行一个对象类型，页面标题叫「本体列表」，行数据来自当前生效 model 的 `objectTypes` | `frontend/packages/workbench/src/features/ontology/kernel/OntologyModelWorkspace.tsx:123`（aria-label="本体列表"）、`:125`（h1「本体列表」）；`ObjectTypeDirectory.tsx:23-27`（注释：one row per 本体对象）、`:39`（aria-label="本体对象列表"）、`:53-57`（逐对象渲染） |
| 顶部摘要写「本体版本 {version} · 内核修订 {revision} · 共 {N} 个本体对象」（N 来自当前生效快照） | `ObjectTypeDirectory.tsx:42` |
| 版本目录按 `modelId` 分组，标题默认「本体版本」，组内写「N 个版本」 | `ModelVersionDirectory.tsx:54`（`heading='本体版本'`）、`:79`（aria-label)、`:94`（组内「N 个版本」）、`:95`（「版本 X · 修订 Y」） |
| 版本与发布页声明「对象发布记录不是本体版本」 | `ReleasesPage.tsx:35`、`:53`（heading「本体的版本记录」） |
| 对象级发布仍有 legacy 组件与「每个本体独立发布」旧文案（已不在主工作台渲染，但代码仍在） | `ObjectVersions.tsx:31-35`（注释：legacy surface）、`:44`（「每个本体独立发布」）、`:47`（「核对并发布本体」） |
| 对象页签已无「版本」，数据页改名「数据摘要（数据中心只读）」 | `record-templates.ts:11`；`ObjectDirectoryPage.tsx:96`、`:104-108` |
| 一个工作区只有一个本体：`workspaceActive` 要求 `modelId === config.workspaceId` | `backend/src/ontology-kernel/contracts.ts:36`；`internal-model-writer.ts:79,97`（`workspaceId!==modelId` 直接拒绝） |
| 内核模型定义只含 `objectTypes`/`relationTypes`/`sections`，实例不在 ModelDefinition 里 | `frontend/packages/workbench/src/contracts/ontology-kernel.ts:9` |
| 但内核对象图仍存对象/关系实例（Neo4j），平台可读 | `backend/src/ontology-kernel/platform-service.ts:154-160`（readObject）、`service.ts:164-179`（object/relation 读写） |
| 首页「新建本体」实际是新建一个 model（`modelId` 空、`version:'1'`） | `workspace-state.ts:133-134` |

### 6.2 按 Palantir 口径裁决：哪个是本体？

**本体 = 整个 `local-ontology`（`modelId` 标识的 artifact），不是首页每一行。**

理由：

1. Palantir 说 "An ontology is an artifact which stores ontological resources"；object type 只是 resources 之一（[Ontologies Overview](https://www.palantir.com/docs/foundry/ontologies/ontologies-overview/)）。
2. Palantir 说一个组织/空间通常一个本体，"Working with other teams is not a reason to create a second ontology"；MetaOntoOS 的 `modelId=workspaceId` 正是这个模型。
3. link type 是 object type 之间的关系定义，且官方明确不能跨 ontology；把每个对象类型叫「本体」会让「链接/动作/接口属于谁」失去容器边界。

**`1.0/1.1` 不是「本体」，也不是 Palantir 意义上的 Ontology version。** 它是这个本体的一个**发布快照/生效状态**。Palantir 的对应物更接近 `main` 的某个已合并状态，而不是一个编号版本对象。

**对象级 release 也不是版本。** 它更接近 Palantir 的 per-resource history + proposal task（变更审批记录）。现在把它降为审批记录，方向是对的。

### 6.3 哪些命名 / IA / 版本粒度不符

| # | 现状 | Palantir 口径 | 问题级别 |
| --- | --- | --- | --- |
| 1 | 首页标题「本体列表」，一行一个对象类型 | 这是 object type directory；Ontology 是容器。Palantir 的对应落地页是 Ontology Manager 的 Discover（展示 object types），不叫「ontology list」 | **必须改**（直接造成「哪个是本体」的歧义） |
| 2 | 行文案「本体对象」「共 N 个本体对象」 | 官方术语是 **object type**（类型）与 **object / object instance**（实例）；「本体对象」不是 Palantir 术语 | **必须改**（术语可检索性/一致性） |
| 3 | 顶部「本体版本 1.1」、版本页「本体版本」 | Palantir 没有编号化 Ontology version；「版本」在官方语境是 branch（separate version）、history restore point、或 value type/function 的版本 | **应该改**（保留发布快照概念，但改叫「发布版本/发布快照」，不要暗示 Palantir 有 Ontology version） |
| 4 | 对象级 release 叫「对象发布记录」（已降级） | Palantir 的资源级 review task / history，不是 version | **保持**（已对齐） |
| 5 | 首页「新建本体」按钮（在对象类型列表上） | 单本体工作区里，这个 CTA 语义错位；Palantir 在 Ontology Manager 里新建的是 **object type**，新建 ontology 是 space 级别的事 | **必须改**（应改为「新建对象类型」；多本体入口移到 P2/管理台） |
| 6 | 版本目录可出现多个 `modelId`，每组叫「本体」、「N 个版本」 | 单本体工作区不应把多个 model 混排成「本体列表」；多本体未产品化 | **应该改**（单本体时只显示本体的发布记录；多本体时单独做本体切换） |
| 7 | 对象状态二值「已发布/未发布」 | Palantir 用 Status = active/experimental/deprecated + Index status + Writeback，不是发布二值 | **应该改**（补生命周期状态；「随发布版本生效」只作为发布态） |
| 8 | 文档/文案里「本体不存数据，事实只在数据中心」的绝对表述 | 官方：Ontology 是 fast-access storage layer，存索引对象数据；但 datasource-backed 类型的源数据仍在 datasource | **必须改**（改为「本体中心不展示行级事实；内核对象图是查询/物化层」，不要否认存储） |

补充：`ObjectVersions.tsx:44` 仍写「每个本体独立发布。正式历史不可修改，恢复只生成该本体的新草稿。」虽然该组件是 legacy、主工作台不再渲染（注释 `:31-35` 自述），但代码与文案仍在仓库里，容易被后续引用/reintroduce。这是**必须清理的术语债务**。

### 6.4 MetaOntoOS 已经对齐的部分（不要改回去）

1. **整域本体作为唯一发布门**：`publishModel` 发布整模型快照，`activateModel` 只移动指针（`ADR 0022` §1，`docs/adr/0022-ontology-version-authority-and-data-summary.md:29-33`）。这比对象级发布更接近 Palantir 的「main + merge」变更控制，也避免跨对象关系/动作无法原子生效。
2. **对象类型不单独拥有版本**：代码注释与文案已明确（`ObjectTypeDirectory.tsx:23-27`；`OntologyModelWorkspace.tsx:125`）。与 Palantir 一致。
3. **对象级 release 不是版本**：`ReleasesPage.tsx:35`、`ADR 0022:31-32`。与 Palantir 的 per-resource history/task 一致。
4. **数据摘要 + 深链、不在本体中心渲染行级事实**：`ObjectDirectoryPage.tsx:104-108`。这是产品边界选择；Palantir 会在 Object Explorer/Workshop 展示对象实例，所以这不是「Palantir 对齐」，但对 MetaOntoOS 的「事实归数据中心」是自洽的。
5. **一个工作区一个本体**：`modelId=workspaceId`（`internal-model-writer.ts:79,97`）。与 Palantir「一个 space 一个 ontology」同构。

### 6.5 一句话给裁决

> **本体是 `local-ontology` 这个整体；`1.1` 是它的发布快照；首页那些行是对象类型。**
> 现在把「对象类型目录」叫「本体列表」、把「发布快照」叫「本体版本」，正好把 Palantir 的两个层级（ontology vs object type）和 MetaOntoOS 的第三个概念（release）混在了一起。

---

## 7 必须改 / 应该改 / 可以保留

### 7.1 必须改（P0，直接影响「哪个是本体」的认知）

| # | 改动 | 证据 | 验收方式 |
| --- | --- | --- | --- |
| M1 | 首页标题/aria 从「本体列表」改为「对象类型」；页面顶部单独显示「本体：local-ontology · 当前发布版本 1.1」 | `OntologyModelWorkspace.tsx:123,125`；Palantir [Ontologies Overview](https://www.palantir.com/docs/foundry/ontologies/ontologies-overview/) 与 [Object types](https://www.palantir.com/docs/foundry/object-link-types/object-types-overview/) | 页面快照/组件测试断言：h1 为「对象类型」，顶部出现本体标识；全局 grep 不再有「本体列表」作为对象类型页标题 |
| M2 | 行术语「本体对象」→「对象类型」；「共 N 个本体对象」→「共 N 个对象类型」 | `ObjectTypeDirectory.tsx:39,42,53-57`；Palantir 的 object type/object 区分见 [Types reference](https://www.palantir.com/docs/foundry/object-link-types/type-reference/) | 术语守卫测试；页面走查无「本体对象」指代类型 |
| M3 | 首页「新建本体」改为「新建对象类型」；多本体创建入口移出（P2/管理台） | `OntologyModelWorkspace.tsx:126`；`workspace-state.ts:133-134`；单本体约束 `internal-model-writer.ts:79,97` | 点击后在当前本体创建 object type，不产生新 `modelId`；无游离 model |
| M4 | 清理 legacy `ObjectVersions` 的「每个本体独立发布」文案/组件（或明确标为只读归档且不可达） | `ObjectVersions.tsx:31-35,44,47` | 全局 grep 无「每个本体独立发布」；无对象级发布入口；组件测试覆盖 legacy 路由 410/只读 |
| M5 | 把「本体不存数据/事实只在数据中心」改为「本体中心不展示行级事实；内核对象图是查询/物化层；事实权威在数据中心」 | `ObjectDirectoryPage.tsx:96,104-108`；官方 [Ontology volume usage](https://www.palantir.com/docs/foundry/ontologies/volume-usage/)；内核 `platform-service.ts:154-160` | 文案走查 + ADR/架构图同步；不再出现绝对化「不存数据」 |

### 7.2 应该改（P1，向 Palantir 口径靠拢）

| # | 改动 | 证据 | 验收方式 |
| --- | --- | --- | --- |
| S1 | 「本体版本」改称「发布版本/发布快照」，或在术语表明确「这是 MetaOntoOS 的 release，不是 Palantir 的 ontology version」 | `ModelVersionDirectory.tsx:54,79,94,95`；`ReleasesPage.tsx:53`；Palantir 无 Ontology version（见 §4） | 版本页标题、目录标题、API 文案统一；术语 ADR 补充「release vs version」 |
| S2 | 对象类型增加生命周期状态（active/experimental/deprecated）与 index/绑定状态，不再只有「已发布/未发布」 | `ObjectTypeDirectory.tsx:42`；Palantir [Object type metadata](https://www.palantir.com/docs/foundry/object-link-types/object-type-metadata/) | 对象类型元数据/详情页出现 Status；发布态与生命周期分离 |
| S3 | 引入「变更提案/评审」概念（branch/proposal 的轻量版）：整域发布前可评审、可比较、可回退提案；对象级 release 作为提案内的 per-resource task 呈现 | 官方 [Branching](https://www.palantir.com/docs/foundry/ontologies/branching-ontology/)、[Review proposals](https://www.palantir.com/docs/foundry/ontologies/review-ontology-proposals/)；当前 `ReleasesPage` 只有 save→check→publish | ADR + 交互稿；至少支持「提案-评审-合并-回退」状态机；不在本轮强行实现 |
| S4 | 版本目录在单本体工作区只显示「本体的发布记录」，不再按多个 `modelId` 分组叫「本体」；多本体时单独做本体切换 | `ModelVersionDirectory.tsx:64-76,94`；`backend` 的 `workspaceActive` 约束 `contracts.ts:36` | 单本体页面不出现「N 个本体」；多本体入口有明确产品开关 |
| S5 | 对象级 release 从「隐藏」改为「变更记录/审批任务」可查（谁、何时、审了哪个资源），与 Palantir per-resource task 对齐 | `ADR 0022:31-32`；官方 "Each ontology resource is considered an individual task." | 对象历史页/审计页可查 release；不叫版本、不移动 active |

### 7.3 可以保留（不要为了「像 Palantir」而改坏）

| # | 保留项 | 理由 |
| --- | --- | --- |
| K1 | 整域本体版本作为唯一发布/生效权威，单一 active 指针 | Palantir 的 main + merge 也是整体生效；整域发布避免跨对象关系/动作半生效。`ADR 0022:29-33` |
| K2 | 对象类型没有独立版本；对象 release 不是版本 | 与 Palantir 一致（object type metadata 无 version；per-resource history/task）。 |
| K3 | 已发布版本不可变 + 回退切指针 | Palantir main 是可变 + history，MetaOntoOS 更强审计；这是产品选择，保留但不要叫「Palantir ontology version」。`ADR 0022:29-31` |
| K4 | 本体中心只展示数据摘要 + 深链，不渲染行级事实 | 与 MetaOntoOS「事实归数据中心」边界自洽；但要在文档中说明这是**产品边界**，不是 Palantir 定义。`ObjectDirectoryPage.tsx:104-108` |
| K5 | 一个工作区一个本体（`modelId=workspaceId`） | 与 Palantir「一个 space 一个 ontology」同构；多本体留 P2。`internal-model-writer.ts:79,97` |

### 7.4 建议的落地顺序

1. **P0（本轮）**：M1/M2/M3/M4/M5 —— 只改 IA/文案/入口，不动存储与契约。
2. **P1**：S1/S2/S4/S5 —— 术语、状态、目录与审批可见性；S3 另立 ADR，不夹带。
3. **P2**：多本体产品化、branch/proposal 完整实现、内核对象图与数据中心事实账本拆分评估。

---

## 8 不确定项与需要二次核实的点

1. **Palantir API/OSDK 是否暴露 ontology 级版本标识**：本次核对的是 Ontology 产品文档，未逐页核对 API Reference / OSDK 生成物；OSDK/Functions 自身有版本（SDK 2.0、function semver），不能据此推断「Ontology 有版本」。需要时再查 API Reference 的 `OntologyIdentifier`/`ontologyRid` 语义。
2. **Global Branching 的可用性与 Legacy 迁移状态**：官方同时存在 Branching 与 Legacy 页；Legacy 页明确在 sunset。需要确认目标客户环境是否已启用 Global Branching，否则「branch/proposal」只能作为目标态。
3. **一个 enrollment 是否允许多个 ontology**：官方说 ontology 1:1 space，私有/共享 space 各自有 ontology；因此一个部署可以有多个 ontology（按 space），但不是「一个对象类型一个 ontology」。MetaOntoOS 当前单工作区单本体是简化，不等于 Palantir 只有单本体。
4. **对象类型「restore to an older version」的准确交互**：官方措辞是 restore 到 older version 后放回 working state 再 save；这进一步说明它是 history 而非版本发布。但 UI 中「version」字样是否出现在对象类型历史页，需要登录 Foundry 或看截图确认。
5. **Ontology 是否对 datasource-backed 类型「拥有」事实**：官方说 datasource 是 property values 的来源、Funnel 索引到 object databases、writeback dataset 承接 action edits。严格的所有权/一致性边界（索引与源数据不一致时以谁为准）需要更细的官方文档（如 Object Storage v2 consistency）确认。
6. **本仓运行实例的 UI 证据**：`3104 /health` ready；`3103 /workbench` 未登录 401。本轮未完成登录截图，页面计数（是否仍为 310 个对象类型）与「本体列表」实际渲染需登录后补一张截图存 `.local/pm-d/`。
7. **`modelId` 非 workspaceId 的写入路径**：`internal-model-writer` 强制相等，但通用 kernel `saveModel` 是否也强制，需要再核对 `service.ts` 的校验；当前从代码看通用命令未显式校验，存在「首页新建本体 → 产生工作区不可见 model」的风险，建议 M3 直接收口。
8. **术语「本体对象」的历史来源**：本仓多处使用「本体对象」指 object type（如 `ObjectTypeDirectory.tsx`），而 Palantir 的 object 是实例。需要一次全局术语盘点，避免只改首页、其他页面继续混用。

---

## 附：本文引用的官方页面清单

- [Ontology building · Core concepts](https://www.palantir.com/docs/foundry/ontology/core-concepts/)
- [Ontology building · Overview](https://www.palantir.com/docs/foundry/ontology/overview/)
- [Ontology building · Why create an Ontology?](https://www.palantir.com/docs/foundry/ontology/why-ontology/)
- [Ontologies · Overview](https://www.palantir.com/docs/foundry/ontologies/ontologies-overview/)
- [Ontologies · Branching the ontology](https://www.palantir.com/docs/foundry/ontologies/branching-ontology/)
- [Ontologies · Review ontology proposals](https://www.palantir.com/docs/foundry/ontologies/review-ontology-proposals/)
- [Ontologies · Ontology proposals [Legacy]](https://www.palantir.com/docs/foundry/ontologies/ontology-branches-legacy/)
- [Object and link types · Types reference](https://www.palantir.com/docs/foundry/object-link-types/type-reference/)
- [Object and link types · Object types overview](https://www.palantir.com/docs/foundry/object-link-types/object-types-overview/)
- [Object and link types · Object type metadata](https://www.palantir.com/docs/foundry/object-link-types/object-type-metadata/)
- [Object and link types · Link types overview](https://www.palantir.com/docs/foundry/object-link-types/link-types-overview/)
- [Object and link types · Value type versions](https://www.palantir.com/docs/foundry/object-link-types/value-types-versions/)
- [Action types · Overview](https://www.palantir.com/docs/foundry/action-types/overview/)
- [Interfaces · Overview](https://www.palantir.com/docs/foundry/interfaces/interface-overview/)
- [Functions · Function versioning](https://www.palantir.com/docs/foundry/functions/functions-versioning/)
- [Ontology Manager · Overview](https://www.palantir.com/docs/foundry/ontology-manager/overview/)
- [Ontology Manager · Save changes to the Ontology](https://www.palantir.com/docs/foundry/ontology-manager/save-changes/)
- [Ontology Manager · Review and restore changes](https://www.palantir.com/docs/foundry/ontology-manager/restore-changes/)
- [Object permissioning · Ontology permissions](https://www.palantir.com/docs/foundry/object-permissioning/ontology-permissions/)
- [Ontology architecture](https://www.palantir.com/docs/foundry/object-backend/overview/)
- [Ontology volume usage](https://www.palantir.com/docs/foundry/ontologies/volume-usage/)
- [Object edits · How user edits are applied](https://www.palantir.com/docs/foundry/object-edits/how-edits-applied/)
- [Architecture Center · Overview](https://www.palantir.com/docs/foundry/architecture-center/overview)
