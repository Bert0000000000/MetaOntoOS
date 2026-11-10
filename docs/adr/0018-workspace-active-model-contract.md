# ADR 0018：工作区当前本体版本的显式契约（workspaceActive）

日期：2026-11-09。状态：**已决定，Slice 1a/1b 与 Phase 5 Slice 5 不变量测试已在本分支实施（本地验证，未发布；生产默认仍未启用任何新写通道）。**

> 术语：本文的 `modelId` / `ModelRecord` 是内核兼容实现名；产品语义见 [ADR 0020](0020-ontology-version-terminology.md)：版本属于**本体版本**，`revision` 是内核**本体修订**，模型只是本体版本中的结构内容，本身没有版本。

## 背景

本体内核的 active 指针按 `modelId` 维护（`OntoKernelActiveModel`），因此**同一个工作区可以同时存在多个 active 模型**：每个 `modelId` 各自指向自己的已发布修订。平台真正消费的“当前模型”只有绑定工作区的那一个，即 `modelId === config.workspaceId`。

这个差异已经在真实链路中造成过误读：

- 宿主 `GET /models/active` 一直要求 `modelId === workspaceId`，所以它能拿到正确模型；
- 本体中心版本目录、数据中心/识别等目录消费方却常直接使用 `items.find(item => item.active)`，可能取到工作区里另一个 `modelId` 的 active 版本；
- 最近一次 UI 修复改为优先调用 `activeModel()`，但契约本身仍只有按 `modelId` 的 `active`，其他消费方没有可依赖的显式字段。

目标是把“平台当前模型”从隐含约定变成**目录契约字段**，同时不改变内核既有的 active 指针语义。

## 决定

### 1. 目录条目增加两个显式事实

`GET /api/ontology/kernel/models` 的每个 item 在原字段之外增加：

| 字段 | 含义 |
| --- | --- |
| `activeInModel: boolean` | 该 `(modelId, version, revision, digest)` 正是内核按 `modelId` 维护的 active 指针所指的已发布修订。 |
| `workspaceActive: boolean` | `activeInModel === true` **且** `item.modelId === config.workspaceId`。平台当前模型。 |

原有 `active` **保持原义不变**：它仍表示“该 `modelId` 的 active 指针匹配这个已发布修订”，等价于 `activeInModel`。不把 `active` 改成工作区语义，避免破坏既有内核消费方。

`GET /api/data/semantic/catalog` 的 `models[]` 是同一事实的加性投影：`active` 不变，并可选携带 `activeInModel` 与 `workspaceActive`。这样数据中心的业务对象、平台记录、数据服务页面不必再用 `models.find(item => item.active)` 推断工作区当前模型；字段缺失时仍按旧语义回退。

### 2. 不变量

- `workspaceActive === true` ⇒ `active === true` ⇒ `status === 'published'`。
- 单个目录页最多一个 `workspaceActive === true`。
- `workspaceActive` 只能由后端根据私有配置 `workspaceId` 计算，不能由浏览器查询参数、请求头或客户端排序推断。
- 目录分页时，`workspaceActive` 可能不在当前页；消费方不得因为当前页没有就改选其他 active 模型。

### 3. 无 active 行为

- 工作区没有任何已发布 active 模型时，所有条目 `workspaceActive === false`；目录本身仍可返回草稿/其他模型的 active 条目。
- 宿主 `GET /models/active` 返回 404，不回退到其他 `modelId`。
- 本体中心首屏不自动打开模型，保留版本目录；数据中心/识别等消费方给出明确“尚无已发布生效模型”，不得猜测。
- `activeModel()` 返回 `null` 是正常结果，不是“换一个 active 模型”的信号。

### 4. 消费方兼容规则

`workspaceActive` 是**加性可选字段**：

| 消费方 | 字段存在 | 字段缺失（旧后端） |
| --- | --- | --- |
| 宿主 `semantic-api-host` / `metaontoos-chart-host` | 只接受 `workspaceActive === true`，且仍校验 `modelId === workspaceId`、`active === true`、`status === 'published'` | 回退原有 `modelId === workspaceId` + `active` 选择 |
| 前端 HTTP 契约 | 若出现必须是严格 boolean；`true` 必须与 `active` 一致；单页最多一个 | 按旧目录结构接受 |
| 本体中心首屏 | 当前页有 `workspaceActive === true` 直接用；没有则回退 `activeModel()`；再不行才用旧 `find(active)` | 回退 `activeModel()` 或旧 `find(active)` |
| 版本目录“当前生效” | 优先 `item.workspaceActive` | 回退 `workspaceModel` / `item.active` |
| `loadActiveKernelModel`、识别采纳、图表工具 | 存在该字段时只认 `workspaceActive === true`，不拿其他 active 顶替 | 回退原有 active 查找 |
| semantic catalog 消费方（业务对象/平台记录/数据服务） | 字段存在时只认 `workspaceActive === true`；全部 `false` 时明确“无生效模型”，不自动读取其他 active | 回退 `models.find(item => item.active)` |

部署边界：新前端兼容旧后端；**旧前端不会兼容新后端**（旧目录校验是严格字段集合）。因此后端与工作台必须作为同一发布批次升级，宿主代理对两种形态都兼容。

### 5. 非目标

- 不改变内核 active 指针的存储、命令或权限语义；`activateModel` 仍按 `modelId` 移动指针。
- 不新增后端路由，不把 `workspaceActive` 作为写命令参数。
- 不在 PostgreSQL 建立第二份“当前模型”权威；`workspaceActive` 是读取投影，不是可独立修改的状态。
- 不解决 PG revision 与内核 revision 的口径差异（留给 Phase 5 Slice 3）。

## 迁移边界

- Slice 1 只改**读契约与消费方选择逻辑**，无数据库迁移、无生产库写入、无固定实例重启。
- 后端目录响应新增字段，属于加性变更；旧目录消费方若做严格字段校验需同批升级。
- 内核现有 active 语义、命令回执、历史修订和宿主白名单不变。

## 后果

- 所有目录消费方可以用一个字段区分“某个 modelId 的 active”与“平台当前模型”。
- 需要契约级测试覆盖：其他 active 模型排前面、`workspaceActive:false` 不误选、旧响应回退、无 active 明确失败、版本目录只有一个“当前生效”。
- 仍未解决的根因（跨存储 revision/CAS、内部写通道）见 `docs/superpowers/plans/2026-11-10-ontology-platform-phase5.md` 的 Slice 2–5。

## 依据

- `docs/superpowers/specs/2026-10-21-ontology-first-database-design.md` §3–§5
- `docs/adr/0017-neo4j-ontology-authority.md`
- `docs/verification/2026-11-09-ontology-persistence-chain.md`
- `docs/superpowers/plans/2026-11-05-ontology-consolidation-phase1-4.md` §2.1/§2.4
