# ADR 0020：本体版本术语（本体 / 本体版本 / 本体修订 / 模型）

日期：2026-11-10。状态：**已决定并已应用于用户可见文案；内部 `ModelRecord` 等实现名暂不重命名。**

## 背景

产品界面曾把内核实现名 `ModelRecord` / `modelId` / `version` 直接呈现为「模型版本」。这会让使用者以为“模型”自身拥有版本，混淆了三层概念：

- 本体（稳定的语义资产）；
- 本体版本（一次正式发布的不可变快照）；
- 本体修订（内核用于并发/幂等的内部 revision）；
- 模型（某个本体版本中的结构内容或编辑工作副本）。

OWL 2 标准把 ontology IRI 与 version IRI 分开定义，同一 ontology series 只有一个 current version；OBO Foundry 的版本原则要求每个正式发布拥有唯一 version IRI，且发布物不可变。Apache Atlas 的 `typeVersion` 也挂在类型定义（schema）上，而不是运行时“模型对象”上。参见：

- [W3C OWL 2 §3.1 Ontology IRI and Version IRI](https://www.w3.org/TR/owl2-syntax/#Ontology_IRI_and_Version_IRI)
- [W3C OWL 2 §3.3 Versioning of OWL 2 Ontologies](https://www.w3.org/TR/owl2-syntax/#Versioning_of_OWL_2_Ontologies)
- [OBO Foundry Principle 4: Versioning（GitHub）](https://github.com/OBOFoundry/OBOFoundry.github.io/blob/master/principles/fp-004-versioning.md)
- [Apache Atlas Model（`typeVersion`）](https://cwiki.apache.org/confluence/display/ATLAS/Atlas+Model)

## 决定

### 1. 领域术语

| 术语 | 定义 | 不是 |
| --- | --- | --- |
| 本体（Ontology） | 稳定的语义资产身份；同一本体跨多个版本 | 不是一次编辑 |
| 本体版本（Ontology Version） | 正式发布、不可变的语义快照；可被 active 指针选中 | 不是内部草稿 |
| 本体修订（Ontology Revision） | 内核每次写入递增的 revision，用于 CAS、幂等读回 | 不是用户发布的版本号 |
| 模型（Model） | 某个本体版本中的结构内容（对象、属性、关系、规则等）或当前编辑工作副本 | **没有独立版本** |

用户可见文案统一使用「本体版本」；不得使用「模型版本」「整模型版本」「模型修订」指代发布物或内核 revision。

### 2. 固定映射

- `模型版本` → `本体版本`
- `整模型版本` → `本体版本` / `整个本体版本`（按句子自然度）
- `模型修订` → `本体修订`（或明确写“内核修订”）
- `已发布模型`（指发布物时）→ `已发布本体版本`
- `当前生效模型` → `当前生效本体版本`
- 对象级历史归档继续叫「对象级版本」，它不等于本体版本。

### 3. 内部实现名边界

为保持内核契约兼容，本次**不重命名**：

- `ModelRecord`、`ModelDefinition`、`modelId`、`version` 字段；
- `activeInModel`、`workspaceActive` 等已发布字段。

这些是历史实现名。API 文档与 ADR 中必须说明：`modelId` 是本体的稳定标识兼容字段，`version` 是本体版本标识，`revision` 是内核修订；不得由字段名反推“模型有版本”。

### 4. 版本创建逻辑

版本目录和“新建版本”操作必须遵守以下规则：

- **新建本体**：首次创建稳定本体标识，版本从 `1` 开始；这是本体身份创建，不是版本创建。
- **新建版本**：本体标识保持不变，只输入新的版本标识；内容从当前生效版本或当前编辑版本复制。不得让用户为“新版本”填写新的本体/模型标识。
- 版本目录显示的是**同一个本体的版本**；不得把不同本体标识的条目混排成“模型版本”列表。
- 内核存储键 `(modelId, version)` 在当前实现中对应 `(本体标识, 本体版本)`；后续内部重命名见下节，不改变该语义。

### 5. 内部重命名边界

后续如需内部重命名（如 `OntologyVersionRecord`），必须单独做契约迁移，不能在文案修复中夹带。

### 4. 防回归

前端增加术语守卫测试：用户可见源码中不得再出现「模型版本」等错误短语。历史 ADR/验证记录保留原文时不强制改写，但新文档必须使用本 ADR 的术语。

## 2026-12-10 补充：本体映射与哪些不是本体版本

见 [ADR 0023](0023-object-ontology-and-publication-batch.md)。本平台按用户口径把**对象类型称为本体**；`local-ontology` 是本体库；对象级正式版本是本体的版本；整库 `1.0/1.1` 是发布批次。以下概念不得再被用户可见文案称为「版本」：

| 概念 | 正确叫法 | 说明 |
| --- | --- | --- |
| `sections.releases` 中的对象级 release | 本体版本 | 每个本体自己的不可变版本 |
| `auto-*` 内核草稿 | 内部工作副本 | 识别采纳/数据登记的工作副本 |
| 语义 `items[].versions[]` | 语义固定副本 | 随本体版本冻结，不单独发布 |
| 内核 `revision` | 内核修订 | 并发/幂等/历史读 |
| `dataRevision` / `batchId` | 数据修订 / 数据批次 | 只属于数据域 |
| 整库 `modelId/version` 快照 | 发布批次 | 整库消费快照，不是本体版本 |

## 后果

- UI、宿主错误提示和数据中心语义页面统一为「本体版本」；
- 既有 API 字段与持久化结构不变，无需迁移；
- 新成员和后续 Agent 以本 ADR 为术语基线。
