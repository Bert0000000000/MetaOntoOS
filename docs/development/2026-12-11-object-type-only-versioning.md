# ADR 0024 对象类型独立版本化 · 交付记录

日期：2026-12-11
关联：`docs/adr/0024-object-type-only-versioning.md`、`docs/superpowers/plans/2026-12-10-object-type-only-versioning.md`

## 结论

本体管理已移除「发布批次 / 整库快照」层级：310 个对象类型各自持有不可变版本，关系归起点类型，实例在类型版本间可见，数据中心与宿主按类型取数。旧库 `local-ontology 1.0/1.1` 已从内核清退，5,000 条实例按类型重建并保留来源。备份、实测与已知边界见下。

## 代码改造

- 内核：type-model（`modelId === objectTypes[0].id`）发布允许关系角色引用外部类型；`page()` 对 type-model 传 `allVersions` 并规范化返回模型；目录输出每个模型自己的 `active`，删除 `workspaceActive`。
- 宿主：`/models/active?typeId=T` 按类型取 active 版本；`objects/relations/paths` 支持 `typeId`（可选 `typeVersion`），未给版本时解析该类型最新正式版本；旧 `modelId/version` 形态保留兼容。
- 前端：数据中心版本下拉改为「对象类型」（每类型一个 active 版本，领域顺序，锚点靠后）；工作台页签/按钮/弹窗改「本体版本」，移除对象级发布入口；无工作区 active 模型时落地页列类型、支持分页/类型深链/新建类型草稿。
- 数据中心「业务对象」：语义服务可用时优先渲染类型化 `SemanticDataExplorer`；旧发布数据面只在语义服务未接入时回退。此前该页在语义服务已接入时仍优先旧数据面，清退后会卡在「正在读取生效本体定义…」，由真实浏览器冒烟发现并修复。
- 类型标签统一为领域可读名（如「制造 · 0001」），不再显示 `ot mfg 0001`。
- 迁移工具：`split-type-models.mjs`（干跑 310/310）、`seed-type-models.mjs`、`publish-type-relations.mjs`（299 类型、0 失败）、`remap-type-instances.mjs`（50 类型、5,000 行、0 失败）。

## 数据重建

- 310 个类型模型，`modelId = typeId`；每个 `1.0`，299 个成员类型另发 `1.1`（含归属关系），10 个锚点仅 `1.0`。
- 目录共 610 个类型版本（清退旧库后）。
- 50 个类型重物化 5,000 条实例，来源（数据集/资产/行号/映射运行/批次）保留；旧库实例为 0。
- 清退：删除 `local-ontology` 的 2 个模型修订、5,000 条历史对象修订与 active 指针；类型数据不动。

## 备份（回滚点）

目录：`D:/Hermes/Runtime/MetaOntoOS/development/backups/2026-12-10-pre-adr-0024/`

- `neo4j-consistent/neo4j.dump`：停容器一致 dump，218,752,894 B，SHA256 `3A9D4FD2D19DB255EDAF9FCA7DE5E74ECF8C74AB5D702B521A855216A8C8F98A`。
- `metaontoos-20261210-post-remap.dump`：重物化后 PG 全库，SHA256 `839A5FD1C895C5B46C7629D1FF30B73C486F47E687AADD76BF934C714A019B2A`。
- 早期 dump/热归档与 `BASELINE.md` 仍在同目录。

## 验证矩阵

| 检查 | 结果 |
| --- | --- |
| 前端工作台测试 | **789/789** 通过 |
| 前端 typecheck / build | 0 error；构建成功（190.40 kB JS） |
| 宿主 typecheck | 0 error |
| 宿主语义测试 | 31/32；唯一失败为既有「256 KiB 命令体 ECONNRESET」，已在改动前复现 |
| 后端全量单测 | 625 项：597 通过、17 失败、11 跳过；失败均为需要专用测试库/环境开关的 AI/账号/原生凭据/识别真库用例，本体内核用例全部通过 |
| 合并质量门禁 | **29/29** 通过 |
| 实例重启 | `dev:restart` 成功；最新客户端包含数据面路由与类型标签修复 |
| 真实浏览器冒烟 | **3/3** 通过（无头 Chrome/CDP）：类型列表、类型工作台、数据中心按类型取数；截图与文本见 `verification/browser-smoke-20261211/` |

### 线上实测（重启并清退后）

- 目录：610 项、0 个 `workspaceActive`。
- `GET /ontology-kernel-api/models/active?typeId=ot-mfg-0001` → 200、`1.1`、`published`。
- `GET /semantic-data-api/objects?typeId=ot-mfg-0001` → 200、`total=100`、`file-asset` 来源保留。
- `GET /semantic-data-api/objects?typeId=ot-mfg-0001&typeVersion=1.0` → 200、`total=100`；`page.model` 与 `item.model` 均为 `1.0`（实例写入于 1.1，跨版本可见）。
- `GET /ontology-kernel-api/models/active`（无 typeId）→ **404**，落地页据此切换类型列表。
- 语义目录：610 个模型、0 个 workspace 标记。

### 真实浏览器冒烟（无头 Chrome/CDP）

脚本：`verification/browser-smoke-20261211/smoke.mjs`（走真实 dev-login、渲染真实客户端，只读点击）。

1. 本体中心落地页：显示「共 610 个版本 · 本页 10 个对象类型」，类型列表可读，无「发布批次/整库快照」。
2. 打开「农业 · 0010」类型：进入本体工作台，页签含「本体版本」，顶栏「新建本体版本草稿 / 发布本体版本」，无批次文案。
3. 数据中心 → 业务对象：默认「制造 · 0001 · 1.1 · 当前版本」，显示对象/关系、数据修订与记录行，无批次文案。

截图与文本：`verification/browser-smoke-20261211/`（`03-ontology-landing.png`、`04-type-workbench.png`、`05-data-center.png`、`evidence.json`）。

## 边界与后续

- 数据服务、应用、AI 中心当前均为 0 条记录；页面按目录中第一个 active 类型读取，尚无按类型选择器。真实业务接入前需补这三个消费面的类型选择与 pin 展示。
- 旧 `models/active` 兼容端点保留给旧界面过渡；确认无消费者后可删除。
- 对象级发布命令仍在内核 API（历史兼容），前端入口已移除；后续清理时一并评估。
- 本次改动在当前工作树未提交；验收通过后再按仓库提交约定分批提交。
- 浏览器冒烟为只读：未点击保存/发布，未覆盖写入路径；发布与回滚仍以单测和 API 证据为准。

## 回滚

1. 停实例与 Neo4j 容器，恢复 `neo4j-consistent/neo4j.dump`（或热归档）与 PG dump。
2. 回退代码到 `1ebc1c4d`（注意当前工作树有未提交改动）。
3. 重启并验证旧库 `local-ontology 1.1` active。
