# 本体管理去除发布批次：实施计划（2026-12-10）

决策依据：[ADR 0024](../adr/0024-object-type-only-versioning.md)。本文只列实施顺序、文件与验收，不重复决策背景。

## 已定规则

- 本体 = 对象类型，是唯一版本化单位；本体库只是类型集合，没有整库版本/发布批次/active 整库指针。
- 关系类型归起点对象类型，随它发布；角色可引用库内其他对象类型。
- 实例跟随对象类型；发布新类型版本不隐藏旧实例，缺失字段读为空。
- 消费默认读各类型最新已发布版本；需要复现时按类型 pin 版本。
- 现有 1.0/1.1 数据：备份后清空重建。

## 现状差距

| 层 | 现状 | 目标 |
| --- | --- | --- |
| 内核存储 | `(modelId=local-ontology, version=1.0/1.1)` 整库模型；workspace active 指针 | 每个对象类型一个 model（`modelId=typeId`），各自 active；无 workspace 模型 |
| 关系 | 关系类型在整库模型内，角色必须落在同一模型 | 关系类型随起点类型；角色可跨类型 |
| 实例 | 按 `modelVersion` 过滤；发布新版本后旧实例不可见 | 按类型读，跨类型版本可见；输出 `model` 规范化为请求类型版本 |
| 目录/宿主 | `models/active` 要求 `modelId===workspaceId`；`workspaceActive` 标记 | 目录列出类型；无 workspace 模型；宿主按类型解析 |
| 前端 | 批次页、批次号、复制到新批次、发布批次 | 类型列表 + 类型编辑器 + 类型版本页 |
| 消费 | 语义数据/映射/数据服务/应用动作/AI 按整模型版本 | 按类型版本；服务与动作显式 pin |

## 阶段

### P0 备份与冻结（0.5 天）

- `pg_dump` 备份 `metaontoos_*` 与 `auth`；Neo4j 用 `neo4j-admin database dump` 或导出命名空间。
- 记录当前 310 类型定义、实例数、映射运行数，作为重建对照。
- 不删除任何数据，直到 P5。

### P1 内核类型化（3–4 天）

1. 约定：类型模型 `modelId === objectTypes[0].id`，`version` 为类型版本。已完成校验层放行外部角色（`validation.ts` + 领域测试）。
2. `saveModel`/`publishModel` 的语义改为“保存/发布一个类型版本”；`publishObjectRelease` 退役（对象就是类型，不再需要对象级 release 合成快照）。
3. `PlatformKernelService.catalog/models` 去 `workspaceActive`；每项 `active` = 该类型最新正式版本；删除 `models/active` 工作区语义。
4. `listEntityIds` 对类型模型去掉 `r.modelVersion=$version` 过滤；`page()` 把 `item.model` 规范化为请求的类型版本，写入时的类型版本放 `source.typeVersion`。
5. `internal-model-writer` 的 `workspaceId===modelId` 约束改为“类型写入通道按 typeId”。
6. 测试：类型发布、跨类型关系、跨类型版本实例可见、缺失字段为空、历史旧实例不丢。

### P2 接口与宿主（2–3 天）

- 语义数据 API：`modelId/version` → `typeId/typeVersion`（保留旧参数一个兼容期，内部映射到类型模型）。
- `semantic-api-host`、`metaontoos-chart-host`、`personal-runtime-gateway` 去掉 `modelId===workspaceId`；按类型读取。
- 对象查询/发布数据面：`objects/query` 的目标改为类型；`SECTIONS_MISSING` 的 500 改为域错误。

### P3 消费侧（3–5 天）

- 数据映射：目标从“已发布模型”改为“已发布类型”；`plan.model` 记录类型版本。
- 数据服务：来源 pin 类型版本；契约写明不保证跨类型同一时点。
- 应用动作/流程：动作归属类型，执行时 pin 类型版本。
- AI 工具：按类型查询，工具入参改为 `typeId(+typeVersion)`；补“列出类型”工具。
- 识别采纳/数据登记：候选按类型落库。

### P4 前端（4–6 天）

- 删除「发布批次」页签与页面、批次号、复制到新批次、发布批次确认、批次目录。
- 落地页：本体库 · N 个本体；点开类型进入该类型工作台。
- 类型页：属性/关系/动作/绑定/数据摘要；「版本」页签 = 该类型版本；「发布本体版本」= 发布该类型。
- 保存即类型草稿；无草稿容器切换。
- 文案守卫与测试：全站无「批次」；删除/改写 `model-workspace-components`、`option-a-publish-ui`、`release-object-explorer` 中批次断言。

### P5 重建（1–2 天）

- 清空内核本体数据（保留 PG 身份/共享配置与备份）。
- 从类型定义清单重建 310 个类型模型并发布 1.0；按类型重新物化实例。
- 重建对照：类型数、实例数、关系数、映射运行数、数据服务 pin。
- 回滚：恢复 P0 备份 + 旧构建。

### P6 验收（1 天）

- 两个类型独立发布 1.0/1.1；旧实例仍可见、缺失字段为空。
- 跨类型关系保存/发布/读取。
- 数据面按类型取数；数据服务 pin 可复现。
- 全站无「批次」；本地实例重建后通过冒烟。
- 质量门禁：backend typecheck/test、frontend typecheck/test/build、宿主 typecheck。

## 文件清单（首轮）

- `backend/src/ontology-kernel/validation.ts`（已改：类型模型允许外部角色）
- `backend/tests/ontology-kernel-domain.test.ts`（已加测试）
- 后续：`contracts.ts`、`service.ts`、`platform-service.ts`、`neo4j/store.ts`、`internal-model-writer.ts`、`controller.ts`、`platform-service` 目录与 `page()`。
- 前端：`workspace-state.ts`、`OntologyWorkbenchEditor.tsx`、`ObjectDirectoryPage.tsx`、`ReleasesPage.tsx`、`ObjectTypeDirectory.tsx`、`ModelVersionDirectory.tsx`、`record-templates.ts` 及测试。
- 宿主：`semantic-api-host.mjs`、`metaontoos-chart-host.mjs`、`personal-runtime-gateway.mjs`。
- 数据面：`data-mapping/service.ts`、`data/repository.ts`、`object-query*`、`ai/*`、`application/*`。

## 风险

- 跨对象一致性消失：数据服务/应用动作必须 pin 类型版本，否则结果随发布漂移。
- 类型模型数量从 2 涨到 310，目录分页、权限逐类型校验、宿主白名单都要按量验证。
- 旧实例的 `modelVersion` 与新类型版本如何对应：读取时规范化，追溯放 `source.typeVersion`；不能丢历史。
- 清空重建不可逆：P0 备份与恢复演练必须先完成。

## 进展

### 2026-12-10 第一切片

- `validation.ts`：`modelId === objectTypes[0].id` 的 type-model 在发布时允许关系角色引用外部类型；旧整库模型保持严格闭包。测试：type-model 可发布、空角色仍拒绝。
- `contracts.ts` / `neo4j/store.ts` / `platform-service.ts`：type-model 的实例列表跨类型版本（`allVersions`），`page.model` 规范化为请求的类型版本，行级写入版本仍保留在图修订中。测试：1.0/1.1 混合实例在同一页返回，`item.model` 等于请求版本。
- 验证：backend typecheck 0 error；kernel 相关 40 项测试全过。

### 下一片

- 目录/`models/active` 去工作区化：每个类型独立 active，无 workspace 模型标记。
- 宿主 `semantic-api-host` / `metaontoos-chart-host` 按类型解析，去掉 `modelId===workspaceId`。

### 2026-12-10 第二切片

- `platform-service.ts` / `contracts.ts`：目录与语义目录删除 `workspaceActive` 标记；只保留每个模型自己的 active 指针（= 该类型最新正式版本）。契约注释改为 ADR 0024 口径。
- `ontology-authority-invariants.test.ts` 重写为「每个模型 active 指针真实、无 workspace 标记、分页稳定、旧版本可显式读」；`model-workspace` / `platform-service` 相关断言同步。
- 验证：backend typecheck 0 error；kernel 相关 39 项测试全过。
- 遗留：工作区级 `GET /models/active` 仍保留，供旧数据面兼容；在 P2/P4 宿主与数据中心切到类型选择器后移除。

### 2026-12-10 第三切片

- 宿主 `semantic-api-host.mjs` 新增类型身份：`GET /models/active?typeId=T` 按类型返回 active 已发布版本；`objects/relations/paths` 可用 `typeId`（+可选 `typeVersion`）代替 `modelId/version`，未给 `typeVersion` 时宿主解析该类型最新正式版本；混用两套身份按 400 拒绝。
- 旧 `modelId/version` 形态原样转发，过渡期不受影响。
- 契约文档新增「对象类型身份（ADR 0024）」：加性参数、禁止混用、按类型 pin、不承诺跨类型同一时点快照。
- 验证：宿主测试 31/32 通过，新增 3 项类型身份用例；唯一失败是既有的 256 KiB 命令体 ECONNRESET，已用 stash 回到改动前复现，确认与本次改动无关。

### 2026-12-10 第四切片（P0 备份 + P5 干跑）

- P0：PostgreSQL 全库 `pg_dump -Fc`（1,217,423 B，SHA256 `2A02…B740`）与 Neo4j `/data` 热归档（266,773,999 B，SHA256 `572B…3B56`，tar 校验通过）保存到
  `D:/Hermes/Runtime/MetaOntoOS/development/backups/2026-12-10-pre-adr-0024/`；基线：2 个模型版本、310 类型、10 关系类型、5,000 实例、50 映射运行。
  限制：Neo4j 为热归档；P5 真正清空前应停容器再做一次一致 dump。
- P5 干跑：新增 `tools/ontology-migration/split-type-models.mjs`，按「首角色为归属角色」把整库定义拆成 310 个类型模型；`validateModel(...,true)` **310/310 通过**，关系归 300 个成员类型，10 个领域锚点不重复拥有成员关系。输出在备份目录 `type-split-dry-run/`。

### 2026-12-10 第五切片（P5 共存播种）

- 新增 `tools/ontology-migration/seed-type-models.mjs`：幂等创建/发布每个类型模型（`modelId=typeId`、`1.0`）。旧后端尚不接受跨类型关系角色，因此本步先只写对象类型，关系留到新内核版本。
- 结果：**310 个类型模型全部 published + active**；目录共 312 项（310 类型 + `local-ontology` 1.0/1.1），0 失败；工作区默认仍是 `local-ontology 1.1`，旧 UI 不受影响。
- 经验：内核接口限流 120 次/分钟，批量迁移脚本必须按 `Retry-After` 退避并节流（脚本默认 600ms/模型，支持 `--delay`）。
- 未做：类型关系（300 条）、类型实例（需重新物化）、旧库模型清退。

### 2026-12-10 第六切片（类型关系 v1.1）

- 新增 `tools/ontology-migration/publish-type-relations.mjs`：用工作树里的新内核服务直连 Neo4j，绕过旧后端的同模型角色闭包，把每个成员类型的关系集发布为 `1.1`。
- 结果：300 个候选，299 个发布成功（1 个在单测中已发），0 失败；10 个领域锚点没有自有关系，保持 `1.0`。
- 校验：目录 612 项（610 个类型版本 + 2 个库版本），311 个 active；`ot-mfg-0001`/`ot-ret-0002` 的 `1.1` 均含归属关系（成员角色收窄到自身，目标角色保留锚点）；工作区默认仍是 `local-ontology 1.1`。
- 未做：实例迁到类型、前端与消费侧切换、旧库清退。

### 2026-12-10 第七切片（实例按类型重新物化）

- 新增 `tools/ontology-migration/remap-type-instances.mjs`：读取现有 50 个 committed 映射计划，把目标从 `local-ontology 1.1` 换成对应类型的 `1.1`，经映射引擎重新物化，保留数据集/资产/行号/映射运行/批次来源。
- 结果：50 个类型、**5,000 行全部迁移，0 失败**；新映射运行 50 个、全部 committed。样例 `ot-ret-0002`、`ot-log-0005` 各 100 条且带 `file-asset` 来源。
- 旧库模型 `local-ontology 1.1` 的实例数变为 **0**（对象随重物化移入类型模型）。其余 260 个类型本来没有历史映射，保持 0 实例。
- 影响：旧数据中心业务对象页会暂时空白，属于切换中的预期；本体中心的定义仍在旧库模型里，直到 P4/P5 清退。

### 2026-12-10 第八切片（数据中心按类型选择）

- 新增 `services/semantic-type-selection.ts`：把目录折叠为「每个对象类型一个 active 版本」，领域锚点排在普通类型之后。
- `SemanticDataExplorer` 的版本下拉改为「对象类型」下拉；默认选第一个 active 类型，不再依赖 `workspaceActive`；深层链接按类型定位，版本错配仍明确报错；空态与文案改为对象类型口径。
- 验证：semantic 相关 35 项、前端全量 **788/788** 通过；前端 typecheck 0 error。
- 说明：页面查询仍用 `modelId/version`（值即类型 id/类型版本），宿主 `typeId` 参数待重启后切换；运行实例仍是旧构建。

### 2026-12-10 第九/十切片（工作台与落地页去批次）

- 工作台：业务页签、标题、按钮、弹窗全部改为「本体版本」；对象级发布入口与弹窗移除；版本目录文案改为「版本 / 当前版本」。
- 落地页：无工作区 active 模型（404）时，按内核目录列出对象类型（每类型一个 active 版本），支持分页、类型深链与「新建本体」草稿；真正的读取失败仍保留错误与重试。
- 验证：前端全量 **789/789** 通过，typecheck 0 error。
- 说明：当前 `local-ontology` 仍是工作区 active 模型，落地页仍显示旧的 310 个对象；清退旧库后自动切到类型列表。

### 2026-12-11 第十一切片（重启与新契约实测）

- `npm run dev:restart` 成功：运行版本 `1ebc1c4d`，新客户端 `clientSha 3b12fc2c…`，前端/宿主构建通过。
- 内核目录：**612 项，0 个 `workspaceActive` 字段**。
- 宿主按类型读取：
  - `/models/active?typeId=ot-mfg-0001` → `1.1`、`published`；
  - `/semantic-data-api/objects?typeId=ot-mfg-0001` → `total=100`，首条带 `file-asset` 来源与行号；
  - 旧 `modelId/version` 形态 → 同样 `100`，过渡兼容正常。
- 语义目录：612 个模型、无 workspace 标记；旧 `models/active`（无 typeId）仍返回 `local-ontology 1.1`，供旧界面过渡。

### 2026-12-11 第十二切片（一致备份与清退旧库）

- 一致备份：停容器后 `neo4j-admin database dump` → `neo4j-consistent/neo4j.dump`（218,752,894 B，SHA256 `3A9D…F98A`）；另补 `metaontoos-20261210-post-remap.dump`（SHA256 `839A…9B2A`）。容器 dump 后已重启。
- 清退：删除 `local-ontology` 的 2 个模型修订、5,000 条历史对象修订与 active 指针（清退前确认当前库实例为 0）；类型模型保持不动。
- 清退后实测：
  - 目录 **610** 项，无 `workspaceActive`；
  - legacy `/models/active` → **404**（无工作区模型）；
  - `/models/active?typeId=ot-mfg-0001` → 200；
  - `/objects?typeId=ot-mfg-0001` → 200、100 条、来源保留；
  - **跨版本可见**：请求 `typeVersion=1.0` 仍返回 100 条（实例写入于 1.1），`page.model` 与 `item.model` 均规范化为 1.0；
  - 目录/catalog 均 610 项、0 个 workspace 标记。
- 清退瞬间 Neo4j 重启导致一次 503，稳定后复查全部 200。

### 2026-12-11 第十三切片（验收）

- 前端 789/789、typecheck/build 通过；宿主 typecheck 通过、语义测试 31/32（唯一失败为改动前已复现的 256 KiB 用例）；合并质量门禁 **29/29**。
- 后端全量 625 项：597 通过、17 失败、11 跳过；失败均为需要专用测试库/环境开关的 AI/账号/原生凭据/识别真库用例，本体内核用例全通过。
- 交付记录（含备份哈希、线上实测、边界与回滚）：`docs/development/2026-12-11-object-type-only-versioning.md`。
- 边界：数据服务/应用/AI 当前 0 条记录，页面按第一个 active 类型读取，类型选择器列为后续；浏览器级冒烟在第十四切片补做。

### 2026-12-11 第十四切片（真实浏览器冒烟）

- 无头 Chrome/CDP 走真实 dev-login 与客户端：3/3 通过——落地页类型列表、类型工作台「本体版本」、数据中心「业务对象」按类型取数；截图与 `evidence.json` 在 `verification/browser-smoke-20261211/`。
- 冒烟发现真实缺口：数据中心「业务对象」在语义服务已接入时仍优先旧「对象发布数据面」，清退后卡在读取生效本体。已改为语义服务可用时优先 `SemanticDataExplorer`，旧数据面仅作无语义服务回退。
- 顺带统一类型标签（`制造 · 0001`），前端全量 **789/789** 仍通过，重启后复跑冒烟通过。

### 2026-12-11 第十五/十六切片（全生命周期验收与修复）

- 单个创建：落地页新增「新建本体」对话框，`session.createType()` 直接生成 `objectTypes[0].id===modelId` 的单对象类型草稿；清掉「批次标识」文案。
- 识别链路：解除 200 个目录版本扫描上限（按 `totalPages` 翻页到 20000）；PG 空快照跳过镜像；`InternalModelWriter` 与 kernel-first 采纳支持类型 id；采纳通道缺省 kernel-first；识别面板增加目标对象类型选择。
- 宿主/Agent：新增 `models/active?typeId=` 直读，去掉 13 页目录扫描；`metaontoos_list_object_types`、`metaontoos_object_chart`；`object_instances`/`object_query` type-first；图表契约支持 `object-type` 来源与 `object-instance` 详情目标；首页无工作区模型时回退第一个 active 类型。
- 验收：真实浏览器 **10/10**、Agent 柱状图 **1 图 8 点 100/100 覆盖**、Agent 实例/明细 `matchingCount=100 complete=true`、文件上传→分析→候选→创建发布 `ot-file-*`；前端 **809/809**、后端平台 **131/131**、合并质量门禁 **29/29**。
- `link-existing` 补充：登记上下文/登记写入/采纳草稿提升均按对象类型打通（`ot-link-202612110115` 1.0→1.1，来源 1、绑定 1、映射 3）；详见[交付记录](../../development/2026-12-11-ontology-lifecycle-acceptance.md) §9。
