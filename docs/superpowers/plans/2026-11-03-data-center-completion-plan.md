# 数据中心能力补全与生产就绪迭代计划

日期：2026-11-03（更新至 2026-11-05）。状态：**R0a/R0b/R0b2 已合并；R2a/R2b 已上线生产（`6bf19bbe`）；2026-10-27 走查修复已全部合并 main（12 已修复/3 部分/7 未决）；R2c（`a6cbf0ae`）、R1b（`d70cf4d1`）、R2d（`e233a65e`）、R3a 数据契约（`83f0dedd`）、R3b 影响分析（`24de9c4c`）、R3c 质量规则（`679bb510`）、R3d SLO（`0b880ebf`）、R4a 运算工作区（`0e4f663c`）、R4b 列式多来源（`98f5e2dd`）、R4c 计算定义（`07131f6a`）、R4d 指标语义层（`e5712401`）、R4e 数据服务发布面（`126a785f`）、R5a 受控源操作（`d7f9e207`）、R5b 平台记录（`4a2816ec`）、R6a 内置调度执行器（`a90ff773`）、R6b 分区与回填（`9974a700`）、R6c OpenLineage 事件（`3fbfcde9`）均已按用户授权合并 main（本地全量验证通过，CI 待账单恢复）；R6d 告警通知与运行中心（迁移 0043，已合并 main `1e8d02d6`）、R3e 元数据变更治理（迁移 0044）已在 `feat-data-center-r3e` 完成本地验证，待合并。⚠️ GitHub Actions 因私有仓库账单/支出上限停摆，main CI 仍红，生产未发布新 main。**
依据：[目标差距分析](../discussions/2026-11-03-data-center-gap-analysis.md)、[功能架构 DATA-01–09](../architecture/functional-architecture-v0.1.md)、[目标数据库架构 0.2](../specs/2026-10-21-ontology-first-database-design.md)、[数据层目标迭代计划](2026-10-30-data-layer-target-iterations.md)、[生产 P0 清单](2026-11-03-data-center-production-p0.md)、[行业基线](../research/2026-11-03-data-platform-landscape.md)。
执行方式：Claude Code 按轮次开发，Lead 复核每轮证据；跨轮次不并行改同一文件。

## 0 目标与完成定义

**总目标：** 数据中心的 38 个功能点全部有正式实现与证据（不再有“部分/缺失”），且 D1–D8 生产验收全部为真，最终形成可持续的发布、备份、告警与迁移回退能力。

完成定义分三级，**三级全真才叫“可应用生产”**：

| 级别 | 判定 | 说明 |
| --- | --- | --- |
| L1 能力完成 | 38/38 功能点为“完全”；六工作区入口可用且与架构口径一致 | 当前 6 完全 / 21 部分 / 11 缺失 |
| L2 生产就绪 | D1–D8 全真；P2/P5 清单逐项有生产环境证据 | 当前 D4/D5/D7 不能为真，D8 部分 |
| L3 可持续 | CI 全绿为常态、备份/回滚演练常态化、告警生效、迁移与 UAT 有剧本 | 当前 CI 红、无告警、无迁移剧本 |

**非目标（明确不做）：**
- 不整体迁移图数据库；不引入 Trino/ClickHouse 集群；不自建目录产品替代品。
- 不把“业务写动作的组织”搬进数据中心（仍由应用中心组织，ADR 0009）。
- 不绕过宿主/语义契约新增对外直连入口；不用 mock 填充正式产品路径。
- 不在无真实数据/真实消费方时把本地等价验收写成生产就绪。

## 1 迭代总览

| 轮次 | 名称 | L1 | L2 | 依赖 | 状态 |
| --- | --- | --- | --- | --- | --- |
| **R0a** | 数据中心门禁修复（typecheck / 重复标记 / 关闭阻塞） | — | D6 | 无 | **完成（2026-11-03）** |
| **R0b** | 官方 dsh 浏览器门禁稳定化（6 个既有失败脚本） | — | D6 | R0a | **完成并合并（`5eff4ed2`）** |
| **R0b2** | 后续 CI 步骤稳定化（recognition-acceptance 等） | — | D6 | R0b | **完成（main CI 全绿）** |
| **R0c** | 合并 + 最新 main 上生产 | — | D6 | R0b2 + 用户批准 | **待发布批准** |
| **R1** | 生产基线：备份/回滚/可观测/权限/延迟 | — | D3/D4/D5/D6 | E6/E10/E11/E12（部分可在前） | **部分完成**：R1b 指标/告警已合并（本地），生产 Prometheus 未接入；备份/恢复演练、按对象 ACL、延迟与 P0 输入待续 |
| **R2** | 数据集成纵深：连接器/增量/漂移/映射变换/调度 | DATA-01/02/03 | — | 无（真实源 UAT 需 E7） | **完成（T2.1–T2.6 已实现）**：R2a/R2b 上线生产；R2c/R2d 已合并 main（本地验证，CI 待账单）；真实源 UAT 需 E7 |
| **R3** | 治理与契约：质量/契约/SLO/影响分析/元数据变更 | DATA-07/09.03 | — | R2 | **完成（2026-11-06）**：R3a 契约 `83f0dedd`、R3b 影响分析 `24de9c4c`、R3c 质量规则 `679bb510`、R3d SLO `0b880ebf` 均已合并；R3e 元数据变更治理（T3.5，迁移 0044）已在 `feat-data-center-r3e` 完成本地验证，待合并；CI 待账单恢复 |
| **R4** | 运算与服务：计算定义/指标语义层/服务发布 | DATA-04/06.04 | — | R3 | **完成（本地，2026-11-05）**：R4a 运算工作区 `0e4f663c`、R4b 列式快照多来源（迁移 0036）`98f5e2dd`、R4c 计算定义（迁移 0037）`07131f6a`、R4d 指标语义层（迁移 0038）`e5712401`、R4e 数据服务发布面（迁移 0039）`126a785f` 均已合并；T4.1/T4.3/T4.4/T4.5 完成；浏览器走查待实例更新 |
| **R5** | 平台记录与源操作 | DATA-05/08 | — | R4（与应用中心协同） | **进行中（2026-11-06）**：R5a 受控源操作（T5.3，payload 版）`d7f9e207`、R5b 平台记录命令（T5.1，内核写路径）`4a2816ec`、R5 T5.4 浏览器验收（2026-11-06，见 verification 记录）已完成；**T5.2 应用中心动作对接**需先完成本体中心收敛（另一会话，应用中心仍读旧冻结模型/对象状态），待协同后排期 |
| **R6** | 运行与调度：执行器/分区回填/事件/告警 | DATA-09 | — | R3/R5 | **完成（本地，2026-11-05）**：R6a 调度执行器 `a90ff773`、R6b 分区与回填（迁移 0041）`9974a700`、R6c OpenLineage 事件（迁移 0042）`3fbfcde9` 已合并；R6d 告警通知与运行中心（迁移 0043）在 `feat-data-center-r6d` 完成本地验证，待合并；T6.4/T6.5 完成 |
| **R7** | 迁移与 UAT | — | D7/D8/P3–P5 | E7/E8/E9/E12 + R0–R6 | 待输入 |

排序原则：**先让门禁与生产基线成立（R0/R1），再补能力纵深（R2–R6），最后做迁移与 UAT（R7）。**
R1 中不依赖用户输入的部分（备份演练脚本、回滚演练、告警规则、ACL 按对象拒绝、延迟优化）可在 R0 后立即开始；E6/E10/E11/E12 到位后再补真实执行证据。

## 2 逐轮计划

### R0a 数据中心门禁修复（2026-11-03，已完成）

**目标：** 清除数据中心自身的两个 CI 阻断，并修掉验证过程中暴露的真实缺陷。

**背景（2026-11-03 实测）：**
- `npm run typecheck --prefix backend` 失败：`tests/object-query.test.ts(55,45)`、`(57,45)` 两个 TS7006。
- CI run `41629588183`（HEAD `4b871ffa`）失败：`Source tests and builds`（上述 typecheck）+ `Browser (website and official dsh)`（`locator('[data-metaontoos-main="DATA"]') resolved to 2 elements`）。
- 生产 `54142d4d`，落后 main 20+ 提交；`TENCENT_DEPLOY_ENABLED=false`，部署工作流要求“当前 main + 同 SHA 成功 CI”。

**任务与结果（详见 §9）：**

| 编号 | 任务 | 结果 |
| --- | --- | --- |
| T0a.1 | 修后端 TS7006（修真实类型，不用 `@ts-ignore`/`any` 绕过） | ✅ `cd06fd97`：为 `lineage()` 补 `ObjectLineage` 返回类型 |
| T0a.2 | 修 `data-metaontoos-main` 重复：根归 `DataCenterPage`，`DataPage` 移除并补唯一性测试 | ✅ `ba4e4fac` |
| T0a.3 | 修被 typecheck 掩盖的 publication fixture 失败 | ✅ `d042c5ae`（`measures:[]`） |
| T0a.4 | 修 `ServiceCallLog.close()` 无界关闭导致全套件卡到超时的真实缺陷 | ✅ `beb40ca5`（`client.end({timeout:5})` + 回归测试；`Source` 门因此转绿） |
| T0a.5 | 命令路径的浏览器门禁期望对齐（DATA/APP 已是真实页面） | ✅ `1a9578d3`、`4bfe6d08`、`03fccd72`（`AppPage` 补 `data-metaontoos-main="APP"`） |

**完成条件：** 后端 typecheck 0 error；前端 539/539；`Source tests and builds` 转绿；PR 打开。（**已达成**）

### R0b 官方 dsh 浏览器门禁稳定化（下一轮）

**目标：** 让 `Browser (website and official dsh)` 转绿——这是生产部署工作流“同 SHA 成功 CI”的最后一道阻断。

**已定位的 6 个既有失败脚本**（均在 R0a 改动前就失败，非数据中心回归）：
1. `frontend/tests/website-browser.mjs` — 登录后 `platform-home` 15 s 不可见
2. `test-platform-browser.mjs` — 配置失败/重试流程中 `platform-home` 12 s 不可见
3. `test-ontology-persistence-browser.mjs` — 种子导入后 `+ 创建` 12 s 不可见
4. `test-floating-input-browser.mjs` — `[data-metaontoos-main="ONTO"]` 12 s 不可见
5. `test-ontology-modeling-browser.mjs` — “已保存的本体对象关系图” 15 s 不可见
6. `test-shared-service-browser.mjs` — 原生 `开始使用` 欢迎层 3 s 内未隐藏

**线索：** 1/2/6 共用 `dismissNativeSetup` 欢迎层关闭逻辑，可能同一根因；3/4/5 需单独排查。另 `test-orbit-home-browser.mjs` 的资源白名单只允许 `/ontology-api/model` 503，实际还会出现 `/ontology-kernel-api/models` 503（内核未配置时的预期状态），需按“预期不可用”显式放行。

**完成条件：** 上述脚本在 PR 上全绿；`CI` 聚合门 success。
**写范围：** `frontend/tests/*`、`integrations/dsh-workbench/scripts/*`、必要的宿主/页面标记（如 APP 已修）。**不碰**数据中心业务代码。

### R0c 合并与发布生产（需用户批准）

**目标：** PR 合并到 main（CI 全绿）→ 发布最新 main → 冒烟取证。

| 编号 | 任务 | 验收 |
| --- | --- | --- |
| T0c.1 | 合并 R0a/R0b 的 PR 到 main（**需用户批准**） | main CI 四门 success |
| T0c.2 | `TENCENT_DEPLOY_ENABLED=true` → `gh workflow run tencent-deploy.yml -f operation=deploy`（**需用户批准**） | 发布回执 success |
| T0c.3 | 生产冒烟 + 复核 | `release.json` == 发布 SHA；`/health` 200；`/metrics` 200；匿名工作台 303；登录/官网 200 |
| T0c.4 | 发布后把 `TENCENT_DEPLOY_ENABLED` 设回 `false` | 回执 |
| T0c.5 | 文档同步：交付状态、运行手册、本计划 §9 | 证据与边界 |

**完成条件：** 生产 `release.json` 等于合并 SHA；冒烟全过；证据落盘。
**回滚：** `tencent-deploy.yml -f operation=rollback`（保留数据库）；R0 无迁移变更，风险低。
**写范围：** 发布配置与 `docs/`；**不改**业务代码。

### R1 生产基线

**目标：** 让 D3–D6 的生产门槛逐项有证据，不再依赖“本地等价演练”。

| 编号 | 任务 | 验收 |
| --- | --- | --- |
| T1.1 | 生产备份/恢复脚本化：PG 17 关键表行数一致、Neo4j 停写冷拷贝节点计数一致、MinIO ≥100 对象哈希一致；回执写 `docs/verification/` | 生产实际执行 ≥1 次，回执可复跑 |
| T1.2 | 生产回滚演练：应用回滚（保留 DB）+ 数据库“向前修复”路径；记录回滚决策点 | 演练回执；`release.json` 可回切 |
| T1.3 | 监控告警：同步滞后、内核分歧、存储故障、限流、检索失败、资产新鲜度；Prometheus 抓取与告警规则入仓 | 规则文件 + 本地触发验证 |
| T1.4 | 平台 ACL 按对象 id 拒绝（当前只有字段隐藏与资源级授权） | 单测 + 真库用例：同一资源内对象 A 可读、B 拒绝 |
| T1.5 | 语义读延迟：授权快照缓存/批量预取；目标本地 p95 ≤1.5 s，生产复测 | 基准脚本前后对比 |
| T1.6 | 生产嵌入模型接入（E6）：配置注入 + ANN + 验收；未提供则显式保持不可用并记录 | 有 E6 时 `similar` 200；无 E6 时 422 与说明 |
| T1.7 | 限流共享计数器决策（单实例可接受 / 多实例用 PG）并落地 | 决策记录 + 实现或明确单实例前提 |

**完成条件：** P2 清单（P0 文档 §5）逐项“通过”或“显式未闭合+原因+负责人”，不允许模糊。
**回滚：** 各任务独立；备份/恢复演练在独立实例或生产只读路径进行，不动生产权威数据。

### R2 数据集成纵深

**目标：** DATA-01/02/03 从“部分”到“完全”。

| 编号 | 任务 | 验收 |
| --- | --- | --- |
| T2.1 | 连接器能力矩阵 + 操作注册表（`spec/check/discover/read` + `incremental/delete/upsert/writeOp` 能力声明、版本、限制） | 新迁移 + 领域对象 + API + UI；HTTP 连接器先接入 |
| T2.2 | PostgreSQL 只读连接器：结构发现（表/列/主键/类型）、有界分页读取、类型映射、凭据引用、网络策略 | 真实本地 PG 源：discover→建集→同步→读回；负例（无权限/超时/结构不符） |
| T2.3 | 增量同步：`cursorField`/`watermark`/`run.state`；删除语义仅在源能力声明后开放；重复提交不重复累计 | 增量运行两次不重复；检查点恢复；删除未声明时明确拒绝 |
| T2.4 | 结构漂移检测与影响报告（DATA-02.04）：结构快照 diff → 问题 → 受影响映射/消费者 | 构造字段删除/类型变化，产出报告并定位 |
| T2.5 | 映射扩展：单位换算、默认值、受控表达式/查找；不支持项明确拒绝 | 单测 + 真库映射，原值保留 |
| T2.6 | 调度到期执行：外部调度契约可被真实 cron 调用并幂等；或接 R6 执行器 | 到期槽位稳定 requestId；重复触发只执行一次 |

**完成条件：** DATA-01.01–04、02.01–04、03.01–04 全部“完全”，且真实 PG 源路径有证据。
**回滚：** 新连接器按源停用；迁移可回退（新增表/列，不删旧列）。

### R3 治理与契约

**目标：** DATA-07 与 DATA-09.03 补完，并补齐行业缺口 G2/G5。

| 编号 | 任务 | 验收 |
| --- | --- | --- |
| T3.1 | 质量规则引擎：`quality_rule`/`quality_run`/`quality_result`/`quality_issue`；规则类型缺失/重复/格式/范围/唯一/引用完整性；执行、问题处置、复检 | 真实数据运行；失败不冒充零问题；问题可定位到行/字段 |
| T3.2 | 数据契约：`dataset_contract`（列类型/非空/唯一/主键 + 版本 + `compat_policy`）；发布/同步前 diff 判 `BREAKING`/`COMPATIBLE`；破坏性变更需显式批准 | 契约发布/变更门禁测试；旧版本可读 |
| T3.3 | 资产级 SLO：`asset_slo`（freshness/volume/schema/quality）+ `slo_evaluation`；“未评估”与“通过”严格区分；联动告警 | 阈值触发/未触发两种用例；评估记录可查 |
| T3.4 | 影响分析：血缘遍历 API（资产→映射→对象/关系→消费者），返回受影响清单与依据 | 真实映射链路；列级定位 |
| T3.5 | 元数据变更事件双表（提案 + 变更日志，切面版本；异步投影索引，可全量重建） | 事件可重放；索引重建后一致 |

**R3a（2026-11-05）：** T3.2 已实现（payload 版，无迁移）；T3.1/T3.3/T3.4/T3.5 留到 CI 恢复后的 R3b。

**R3b（2026-11-05）：** T3.4 影响分析已实现（只读，无迁移）；已合并 `24de9c4c`。

**R3c（2026-11-05）：** T3.1 质量规则引擎已实现（payload 版，无迁移：规则/策略/最近评估存数据集 payload）；独立质量运行表与调度自动评估留 R3e。

**R3d-lite（2026-11-05，本轮）：** T3.3 资产级 SLO 已实现（payload 版，无迁移：配置/最近评估/最多 20 条历史存数据集 payload；breach 指标 + 告警 + 工作台详情/编辑）。独立 `asset_slo`/`slo_evaluation` 表与调度自动评估留 R3e；T3.5 事件仍待 CI 恢复。

**完成条件：** DATA-07.01–04 全部“完全”；G2/G5 有可发布制品与评估记录。
**回滚：** 新表 add-only；规则/契约停用即回退行为；事件投影可重建。

### R4 运算与服务

**目标：** DATA-04 补完，数据服务从只读摘要升级为可消费契约；补行业缺口 G3。

| 编号 | 任务 | 验收 |
| --- | --- | --- |
| T4.1 | 计算定义：保存的查询/表达式/join（输入资产+版本+分区）、执行、结果数据集、血缘、执行证据 | **完成（2026-11-05，R4c，迁移 0037）**：声明式查询/等值 join + 有界执行 + compute-result 结果快照/血缘/证据；保存→执行→结果复用、跨资产 join、来源/结果超限拒绝均真库验证；任意表达式/调用方 SQL 明确不做 |
| T4.2 | 数据运算独立工作区入口（与六工作区口径一致，不新建平行目录） | 前端入口 + 浏览器走查 |
| T4.3 | 指标语义层：measure/dimension/filter 定义 + 版本 + 服务端编译（注入 workspace 谓词与字段掩码），禁止调用方自带 SQL | **完成（2026-11-05，R4d，迁移 0038）**：声明式 measure/dimension/filter/grain + 不可变版本历史 + 服务端编译聚合（只允许声明列过滤/分组）+ 版本 diff（BREAKING/COMPATIBLE）+ 同输入一致性对比；真库验证 CRUD/CAS/历史不可变/查询/diff/一致性/停用/回滚探针；任意 SQL/表达式明确不做 |
| T4.4 | 数据服务发布面：契约发布、消费方注册、调用证据、配额 | **完成（2026-11-05，R4e，迁移 0039）**：只读契约草稿/发布/停用 + 不可变发布版本 + 消费方 pending/active/revoked + 每小时配额 + requestId 幂等 + 服务级调用证据；工作台服务目录页（发布/消费方审批/调用测试/调用记录/配额）；真库验证 CRUD/CAS/发布版本不可变/配额/幂等/失败证据/回滚探针；任意调用方 SQL/表达式明确不做 |
| T4.5 | 列式快照扩展：支持 dataset/mapping 结果来源；快照删除/重建；与源查询一致 | **完成（2026-11-05，R4b）**：多来源导出 + 一致性核对（迁移 0036） |

**完成条件：** DATA-04.01–04 全部“完全”；指标查询 API 有真实用例。
**回滚：** 计算定义/结果数据集可停用；指标版本可回退到上一版。

### R5 平台记录与源操作

**目标：** DATA-05、DATA-08 从“缺失”到“完全”；严格按 ADR 0009 与应用中心协同。

| 编号 | 任务 | 验收 |
| --- | --- | --- |
| T5.1 | 平台记录命令：创建/更新/删除（依据已发布模型；契约校验；并发 CAS；模型版本；读回） | **完成（2026-11-05，R5b，无迁移；删除明确不支持）**：创建/更新走内核 `putObject`、活动已发布模型唯一解析、`validateObject` 契约校验、revision CAS、operationId 幂等重放、写后读回、最近 ≤20 revision 历史；删除明确返回 `PLATFORM_RECORD_DELETE_UNSUPPORTED`（内核无删除命令，需 ADR）；工作台平台记录维护入口。已合并 `4a2816ec` |
| T5.2 | 与应用中心动作契约对接：应用组织授权/确认，数据中心实施并回执；不绕过应用 | 端到端动作用例（应用→数据中心→读回） |
| T5.3 | 源操作注册表：操作声明（输入/输出/幂等/限制）、调用、回执、未知结果核对、读回 | **完成（2026-11-05，R5a，payload 版无迁移）**：固定 origin+path 的 GET/POST 声明（扁平输入、幂等头、响应上限）+ requestId 回执冻结/读回 + unknown 不重试 + reconcile 明确不可用；工作台声明编辑与调用面板；真库验证重复请求/未知/淘汰/停用/未获准 origin；独立表与上游核对留 R5b |
| T5.4 | 前端：记录维护入口与回执/读回界面 | **完成（2026-11-05 R5b + 2026-11-06 浏览器验收）**：业务对象页平台记录面板（按活动模型生成表单、创建/更新、CAS 冲突、回执/读回、历史、删除不支持说明、无权限/错误态、窄屏单列）；2026-11-06 在固定实例以真实会话完成浏览器验收（运行中心/通知/事件/回填/数据集详情/元数据变更/既有建模回归），证据见 `docs/verification/2026-11-06-data-center-browser-acceptance/README.md`；验收中发现并修复元数据查询 422（`7b920100`） |

**完成条件：** DATA-05.01–05、DATA-08.01–05 全部“完全”；无真实源时用受控测试源并标注边界。
**回滚：** 写路径开关；失败不产生部分写入；回执保留。

### R6 运行与调度

**目标：** DATA-09 补完；补行业缺口 G4/G1 的事件与分区能力。

| 编号 | 任务 | 验收 |
| --- | --- | --- |
| T6.1 | 调度执行器：外部契约 + 内置轻量 worker（租约、并发上限、失败重试、取消）二选一或都支持 | **完成（2026-11-05，R6a，迁移 0040）**：外部幂等契约保持兼容 + 内置 worker 默认关闭（租约/SKIP LOCKED/并发上限/指数退避/取消/显式重试）；真库验证到期自动触发、两 worker 竞争只执行一次、租约回收复用 requestId；工作台调度执行区块与宿主白名单；CI 待账单 |
| T6.2 | 分区与回填：`partition_key` 进入运行唯一键；区间/单分区重跑；分区间独立状态 | **完成（2026-11-05，R6b，迁移 0041）**：日分区运行独立成功/失败，确定性分区 requestId（同请求重放不重复累计，不同请求是修订），分区读取只返回该日最新成功运行，≤31 天串行回填、失败分区显式重试、queued/running 取消，工作台分区/回填面板与宿主白名单；一次性库验证真实 PostgreSQL 3 天回填/空分区/幂等/重试/取消/回滚探针；已合并 `9974a700`，CI 待账单 |
| T6.3 | OpenLineage 兼容事件出口（run/job/dataset + facets），内部事件总线（outbox） | **完成（2026-11-05，R6c，迁移 0042）**：事务性 outbox 在同事务写 run START/RUNNING/COMPLETE/FAIL/ABORT、dataset 结构/契约变化与 backfill 事件；RunEvent/DatasetEvent + schema/dataSource/partition/dataQualityMetrics facets，payload ≤64 KiB 截断标记；确定性事件 id 去重；`GET events`（游标 ≤100，不含 payload）/详情/`export`（≤500，1.5 MiB 预算）/`replay`（≤3 次，attempts 不清零）；relay 默认关闭、受控 HTTP sink、租约 + `Idempotency-Key`、退避/终态/重放；一次性库验证事务原子性/回滚、9 项 relay/导出用例；工作台事件出口面板与宿主白名单；已合并 `3fbfcde9`，CI 待账单 |
| T6.4 | 告警与通知：运行失败、数据过期、质量失败三类接入现有通知/通道 | **完成（2026-11-05，R6d，迁移 0043）**：应用内通知收件箱；三类写入均在同一业务事务内，`notification=none` 全静默；run 失败按 runId 去重、同数据集 30 分钟合并计数；质量按规则/结构版本去重（通过不复位，版本变化再触发）；过期按 SLO freshness → 启用调度×2 判定、每 UTC 日一条，worker 默认关闭、每轮 ≤200；列表游标 ≤100、read/read-all/dismiss 幂等；真库 9 项用例覆盖触发/去重/合并/none/原子性/回滚 |
| T6.5 | 运行中心视图扩展：分区/回填/事件详情与关联 | **完成（2026-11-05，R6d）**：运行记录工作区新增只读运行证据（检查点/分区/质量/SLO/关联事件/回填）、跨数据集回填列表（取消/失败重试）、通知收件箱、事件跳转；复用既有入口与 R6a/R6b/R6c API；组件测试覆盖过滤/详情/动作/空/错误/无权限；浏览器走查待实例更新 |

**完成条件：** DATA-09.01–04 全部“完全”；G4 有真实回填证据。
**回滚：** 执行器可停用；分区为新增键，无破坏性迁移。

### R7 迁移与 UAT（依赖用户输入）

**目标：** D7/D8 与 P3–P5 真实验收。

| 编号 | 任务 | 依赖 |
| --- | --- | --- |
| T7.1 | G5 六域迁移：定义/发布历史、统一身份、权威关系、对象聚合、事实引用、服务与消费关系 | E8 |
| T7.2 | 双读核对 + 按工作区切换 + 单工作区回退演练 | E12 |
| T7.3 | 身份三处旧排序键迁移与回归 | E8 |
| T7.4 | 真实数据 UAT：文件上传→解析→映射→发布→查询→检索→动作回执 | E7 |
| T7.5 | 外部消费方验收：经宿主调用语义服务，权限拒绝路径留证 | E9 |
| T7.6 | 生产交付证据包：D1–D8、P5 清单、runbook 更新 | 全部 |

**完成条件：** D1–D8 全真；P5 清单全过；回滚与恢复演练有生产回执。

## 3 每轮固定动作

1. **开始前**：把该轮完成条件写成可执行检查（命令/断言），先跑一次基线并记录“当前为假”。
2. **进行中**：只改本轮写范围内的文件；跨轮改动单独成轮；不并行修改同一文件。
3. **结束时**：检查全绿才算完成；**同一提交**更新实现、测试、`docs/`（计划 §9 追加实测结果）；提交信息用 Conventional Commits（英文）。
4. **任一轮未达成完成条件**：不进入下一轮，不把“部分完成”记为完成；在 §9 记录阻塞原因与下一步。
5. **生产动作**：合并 main、发布生产、数据库操作、删除数据卷一律先取得用户明确批准。

## 4 用户输入依赖（E1–E12 → 轮次）

| 编号 | 事项 | 影响轮次 | 当前状态 |
| --- | --- | --- | --- |
| E1 部署形态 | 已由现有腾讯云主机回答 | R0 | 闭合 |
| E2 PostgreSQL | 自托管 Compose 实例已提供 | R1 | 闭合 |
| E3 Neo4j | Community 已部署；Enterprise/在线备份决策待给 | R1 | 部分 |
| E4 对象存储 | MinIO 单机已闭合；跨区/生命周期未配 | R1 | 部分 |
| E5 TLS/CA | Let's Encrypt IP 证书已闭合 | R0/R1 | 闭合 |
| E6 嵌入模型 | 未提供（提供方/base URL/模型/维度/度量/key/限流/是否允许外发文本） | R1 | **待输入** |
| E7 真实外部数据源 | 未提供（系统/协议/认证/限流/字段样例/负责人） | R2/R7 | **待输入** |
| E8 迁移数据副本 | 未提供（导出位置/脱敏/复制目标/窗口/回退点） | R7 | **待输入** |
| E9 身份与服务账号 | 外部消费方清单与负责人未给 | R7 | 部分 |
| E10 可观测性接收端 | 未提供（日志/指标/告警接收人与渠道） | R1 | **待输入** |
| E11 备份策略 | 未提供（RPO/RTO/保留/密钥保管/演练频率/批准人） | R1 | **待输入** |
| E12 发布回滚窗口 | 未提供（维护窗口/回滚决策人/审批流程） | R0/R7 | **待输入** |

## 5 风险与不做清单

| 风险 | 处置 |
| --- | --- |
| R0 的浏览器修复只在前端单元层验证、CI 仍红 | 以 PR 的 CI 结果为准；必要时本地构建 platform 复跑 `test-platform-browser.mjs` |
| 全量测试存在既有失败，被误判为回归 | 每轮先记录基线失败清单；只对“新增失败”负责 |
| 生产发布绕过门禁（历史做法） | 本计划不再绕过；CI 绿是发布前提 |
| 能力轮次改动面大、跨中心边界模糊 | 每轮先写清边界；平台记录/源操作必须与应用中心协同（ADR 0009） |
| 真实数据/消费方缺失导致“本地通过=生产就绪”误判 | 每轮边界栏强制写“未验证项”；D 级判定只在生产证据齐后改口 |
| 迁移不可回退 | 分域、可回退、停写窗口；先回退演练再切换 |

**不做：** 整体迁图、引入大数据集群、重造目录产品、绕过宿主直连、mock 填充正式路径、未经批准的生产变更。

## 6 排期（相对时间，依赖驱动）

| 轮次 | 预计 | 关键前置 |
| --- | --- | --- |
| R0 | 0.5–1 天 | 无（立即） |
| R1 | 3–5 天（不含 E6/E10/E11/E12 真实执行） | R0 + 用户输入 |
| R2 | 5–8 天 | R1 |
| R3 | 5–8 天 | R2 |
| R4 | 5–8 天 | R3 |
| R5 | 5–8 天 | R4 + 应用中心协同 |
| R6 | 3–5 天 | R3/R5 |
| R7 | 依赖输入 | E7/E8/E9/E12 + R0–R6 |

排期是相对量级，不是承诺；每轮结束时按实测更新。

## 7 验收命令速查

```bash
# 后端
npm run typecheck --prefix backend
npm test --prefix backend
npm run test:db --prefix backend
npm run test:recognition --prefix backend
# 前端
npm run typecheck --prefix frontend
node --test frontend/packages/workbench/tests/*.test.mjs
npm run build --prefix frontend
# 宿主
npm run typecheck --prefix integrations/dsh-workbench
node --test integrations/dsh-workbench/test/*.test.mjs
# 启动脚本
npm run dev:test
# CI
gh run list --limit 5
gh run view <run-id> --log-failed
# 生产
curl -s https://192.144.136.178/_metaontoos/release.json
gh workflow run tencent-deploy.yml -f operation=deploy   # 需批准
```

## 8 执行交接（Claude Code）

- 每轮开始：读 `CLAUDE.md` + 本文件对应轮次 + `docs/discussions/2026-11-03-data-center-gap-analysis.md` 相关小节。
- 每轮交付：分支（`fix/<round>` 或 `feat/<round>`）→ 提交 → 推送 → PR → CI 全绿 → 报告（分支、PR URL、提交、命令与真实输出、CI 状态、未解问题、边界）。
- 禁止：`dev:restart`/`migrate:*`/`dev:stop`、改生产、push main、改已应用迁移、`@ts-ignore` 绕过、未记录证据就宣称通过。
- Lead 复核：读 diff、复跑关键命令、核对证据、更新本文件 §9 与交付状态；生产动作另行批准。

## 9 执行记录

### R0a（2026-11-03，已完成）

执行方：Claude Code（版本 2.1.302 → **2.1.317**；执行时模型后端由 ARK 切换为 DeepSeek Anthropic 兼容端点）。
基线：`main` = `4b871ffa`；后端 typecheck 2 个 TS7006；CI run `41629588183` 失败；生产 `54142d4d`。

**提交（均已推送；第一批经并发会话合入 `origin/main`）**

| SHA | 提交 | 内容 |
| --- | --- | --- |
| `cd06fd97` | `fix(ontology): type the lineage response shape` | `ObjectLineage` 返回类型，消除两个 TS7006 |
| `ba4e4fac` | `fix(workbench): keep a single DATA main marker on the page root` | `DataPage` 移除重复标记并补唯一性测试 |
| `d042c5ae` | `test(workbench): include the measures partition in the publication fixture` | 修被 typecheck 掩盖的 fixture 失败 |
| `beb40ca5` | `fix(observability): bound service-call log shutdown` | `client.end({timeout:5})`；修全套件卡到超时的真实缺陷 |
| `1a9578d3` / `4bfe6d08` | `test(dsh): expect the live data center / application center in the platform browser gate` | 门禁期望对齐真实页面 |
| `03fccd72` | `fix(application): expose the APP center main marker` | `AppPage` 补 `data-metaontoos-main="APP"` |

**本地验证（Claude 实测，Lead 复核关键项）**

| 命令 | 结果 |
| --- | --- |
| `npm run typecheck --prefix backend` | 0 error（Lead 复跑通过） |
| `METAONTOOS_ACCEPTANCE_MUTATIONS=true npm test --prefix backend` | 380 tests / 378 pass；2 fail 为 `native-credentials` 环境守卫（与改动无关） |
| `node --test frontend/packages/workbench/tests/*.test.mjs` | 539/539 |
| `npm run typecheck --prefix frontend` / `npm run build --prefix frontend` | 通过 |
| `npm run typecheck --prefix integrations/dsh-workbench` / `npm run dev:test` | 通过 / 35/35 |

**CI（PR #10 <https://github.com/Bert0000000000/MetaOntoOS/pull/10>）**

| 门 | 结果 |
| --- | --- |
| `Workflow validation` | ✅ success |
| `Source tests and builds` | ✅ **success**（本轮关键突破） |
| `Browser (prototype-ontology / application / ai / data-shared)` | ✅ success |
| `Browser (website and official dsh)` | ❌ failure：6 个既有脚本（见 R0b） |

**结论：** R0a 的两个指定失败与两个额外真实缺陷已修复；`Source` 门转绿。`Browser (website and official dsh)` 仍有 6 个与数据中心无关、在 R0a 之前就存在的失败，因此 R0c（合并 + 发布生产）尚不满足，按计划拆出 R0b。

**边界与异常：**

- 执行期间另一个并发 Claude 会话切换了分支、把 `fix/ci-green-data-center` 合入本地 main 并向 `origin/main` 推送了 `df205d1d`（含两个前端 UI 提交）；Claude 未执行 push main。**多代理同工作区并发写入需要显式协调**，已在 CLAUDE.md 记录约定。
- `backend/scripts/rehearse-g5-models.ts` 是会话前既有的未跟踪文件，未纳入提交。

### R0c 合并记录（2026-11-03）

- **PR #10 已合并**：`gh pr merge 10 --merge`，merge commit **`ea89f741188675783cedd9b40f8c5d57672adb11`**，PR 状态 `MERGED`。
- `origin/main` = `ea89f741`（本地 main 已 fast-forward 并核对一致；`git push` 返回 everything up-to-date）。
- 合并后 main 触发 CI run `41645151707`（push，in progress）；预期 `Browser (website and official dsh)` 仍失败，需 R0b 处理。
- **生产未发布**：仍为 `54142d4d`；等 R0b 全绿 + 用户批准后按 R0c 发布。

### R0b 记录（2026-11-04，已完成并合并）

**执行方式：** Claude Code 首轮跑 1h50m 未提交（本地复现浏览器门禁，改动已落工作树）；Lead 停掉会话、审查并接管验证/提交/CI 迭代。

**分支：** `fix/dsh-browser-gate` → **PR #11 已合并**，merge commit **`5eff4ed2`**。

**提交（4 个）：**
- `5b95bafb` `fix(dsh)`：native welcome 关闭按 dialog 作用域 + 重试；新增 `openPlatformHome`；DATA/APP 真实页面期望；内核 503 预期白名单。
- `147bc5c2` `fix(workbench)`：AppPage / 本体模型工作区补 composer 感知滚动容器；数据中心声明 input bounds。
- `dcd292b8`/`831d1420`/`003c0836`/`ee2a49b9`/`bed10e92`：ONTO 入口先点「既有建模」、overlay 后重试 home、关系图用 dispatch dblclick、拓扑 ARIA 对齐（group / path[marker-end]）、workspace 菜单文本匹配、shell 登录层重进。

**CI 结果（合并前最后一次 run `41680526278`）：**
- ✅ `Browser (website and official dsh)` — **平台浏览器回归步骤全绿**（此前 6 个失败脚本全部通过）
- ✅ `Source tests and builds`、4 个 prototype 套件、`Workflow validation`
- ❌ **`Verify isolated document recognition and review`**：`保存草稿并关闭` 后 `ontology-recognition` 对话框 20s 未隐藏（44 次仍可见）→ 新开 R0b2

**边界：** 本轮修复的是测试/宿主期望，不改变业务语义；每处白名单都限定具体 503 路径并写注释；未动生产、未改迁移。

### R0b2（2026-11-04，已完成，main CI 全绿）

**目标：** 让 `Verify isolated document recognition and review` 及其后的 CI 步骤通过。

**根因与修复（6 个提交）：**

| SHA | 修复 |
| --- | --- |
| `de6412bb` | recognition-acceptance fixture 自建 loopback S3 兼容对象存储（0030 后原件外置，fixture API 无存储导致 `OBJECT_STORAGE_UNAVAILABLE`）；浏览器流程在 dialog/reload 后重新进入「既有建模」；最终读回改为校验 `storage_key` + `metaontoos_storage.objects` 登记 |
| `78f2935f` | 三个 platform 浏览器套件（data-registration / link / application）注入内存对象存储 |
| `6362e30f` | 个人运行时与员工验收的 `loginOwner` 在 alpha.5 登录后先关预览弹层、再 `openPlatformHome` 选「平台首页」；`goto('/')` 同样处理 |
| `7544d18c` | 过期登录实际跳 `/login`（测试只等 `/website/login`）；清理时先删 ontology workspace 根 |
| `2dac5fcb` | 清理按 FK 顺序删除非级联子表（model_history/drafts/objects/mapping_runs/recognition_tasks）再删两个根 |
| `23988f5a` | AI 中心现有 4 个区域（新增知识库），任务区已是真实运行工作台而非「暂未开放」；对齐员工验收断言 |

**本地验证：** recognition acceptance 19/19 通过（`recognition-acceptance.mjs --fixture`）；三个平台浏览器套件各 1/1；AI 员工验收 `ai-acceptance.mjs --employees` EXIT=0。

**CI 结果（`23988f5a`，run `41761405746`）：全部 8 个 job success** —— `Workflow validation`、`Source tests and builds`、4 个 prototype 浏览器套件、`Browser (website and official dsh)`（含平台浏览器、识别验收、平台浏览器套件、个人运行时、AI 员工验收）、`CI` 聚合门。

**意义：** 生产部署工作流要求的“当前 main + 同 SHA 成功 CI”首次在近期的 main 上满足（此前长期靠绕过门禁发布）。

**边界：** 本轮仍只修测试/fixture/验收脚本与宿主等待逻辑，未改业务语义；未发布生产，未改迁移；生产仍为 `54142d4d`（落后 main 37 个提交）。

### R0c（待用户批准）

**目标：** 把 `23988f5a` 发布到生产。

**执行记录（2026-11-04，已成功）：**

1. `TENCENT_DEPLOY_ENABLED=true` → `gh workflow run tencent-deploy.yml -f operation=deploy`（run `41763614451`）。
2. **第一次失败**：GitHub runner 到腾讯主机上传 bundle 超过 `ci_client.py` 的 900s 超时（`transport_or_poll_timeout_no_resubmission`）。控制器 `status` 返回 `unknown`，确认服务端未创建 job（`started.json` 不存在），可安全重试。
3. **根因**：仓库提交里包含约 150 MB 历史验收截图，bundle 达 **158 MB**；GitHub runner → 腾讯主机吞吐不足 900s。
4. **第二次从本机直连控制器**（跳过 GitHub runner 的慢链路上传，同一条受限命令）：`release 23988f5a <sha256>` 上传 31s → 服务端 `release.sh` 运行 → **`status: success`**，`revision=23988f5a`，`previous_revision=54142d4d`，`exit_code=0`，耗时约 139s。
5. **生产验证**：`/_metaontoos/release.json` = `23988f5ace730fd326482215395417014ba2731a`；官网 `/` 200、`/login` 200；`python infra/tencent/ci_client.py --verify-public` 通过（“Public frontend and revision verified: 23988f5a…”）；服务端 release.sh 内置 `verify.mjs` 随成功回执通过。
6. `TENCENT_DEPLOY_ENABLED` 已设回 `false`。
7. **后续修复**：`infra/tencent/ci_client.py` 的 `UPLOAD_TIMEOUT` 900 → 3600，避免自动发布再次因 158 MB bundle 超时；bundle 体积治理（验收截图是否继续入库）列入后续清理项。

**回执文件：** `.local/deploy-receipt.json`（本机，不入库）。






### R2a（2026-11-04，后端完成，待 PR）

**分支：** `feat/data-connector-r2a`（基线 `main` = `908f3a5c`）。范围：T2.1 能力矩阵 + T2.2 PostgreSQL 只读连接器；不实现增量/删除/upsert/写回/漂移检测。

**实现：**
- `connector-capabilities.ts`：file/http-json/postgresql 三类显式 8 项操作、分页方式、上限；来源持久化 `connector` + `capabilities` 快照；未声明能力一律 false。
- `postgres-domain.ts` / `postgres-transport.ts`：配置只接受凭据引用；内部生成 `SELECT`；只读事务 + 5 s 连接/5 s 语句/1 s 锁超时；check 验证只读与权限并发现表/列/类型/主键；keyset 分页、主键必须存在、每页/行/字节上限。
- `integration-{repository,service,controller,store,records,runs}.ts`：PG 来源/检查/发现、数据集表选择、run 分支复用既有 `integration_runs` 检查点与失败不替换版本；PG 只允许 `copy`。
- `http-network-config.ts`：`dataNetwork.allowedPostgresTargets` 默认拒绝，私有/回环需固定 `addresses`。
- 宿主白名单与宿主测试、契约类型；**未新增迁移**（复用 `http_sources.payload`）。

**验证（真实运行）：**
- `npm run typecheck --prefix backend` 0 error。
- `npm test --prefix backend` 365 tests / 348 pass；17 fail 全为既有环境守卫（Dedicated database / workspace opt-in），新增用例全过。
- 真库一次性 schema/角色：transport 7/7、integration 4/4（discover、有限分页、未批准目标、错误密码、权限撤销、锁超时、运行证据与失败保留版本、密钥不泄漏）。
- 宿主 `data-api-host` 26/26；前端 539/539；frontend build、dsh typecheck 通过。

**边界：** UI 未接入（PG 源/数据集暂不出现在 HTTP 列表）；PG 仅 copy；增量/删除/upsert/写、结构漂移未做；无主键表拒绝读取；生产网络策略需显式配置。详见 `docs/development/2026-11-04-data-connector-r2a.md`。

### R2b（2026-11-04，工作台接入完成，待 PR）

**分支：** `feat/data-connector-r2b`（基线 `main` = `32409710`）。范围：把 R2a 的 PostgreSQL 只读连接器接入正式工作台；不改后端语义与迁移。

**实现：**
- `http-data-integration-service.ts` 补齐 `connectors/postgresSources/spec/create/save/check/discover` 传输与严格读回；数据集输入支持 `postgres` 选择，PG 仅 `copy`。
- 数据接入页支持 HTTP/PostgreSQL 类型选择；新增 PG 来源表单、检查/发现、能力矩阵、发现表列表与从主键表建集；只读态与失败态按服务端原因呈现。
- PG 数据集进入数据目录与资产详情；资产详情/运行记录/数据集面板按来源连接器显示“数据库来源 / 数据库数据集运行”，PG 数据集用数据库表单编辑。
- `DataPostgresCheck` 契约补齐服务端已有的 `capabilities`。宿主白名单与宿主测试复用 R2a，无需改动。

**验证：**
- 前端 typecheck 0 error；`node --test frontend/packages/workbench/tests/*.test.mjs` **551/551**；`npm run build --prefix frontend` 通过；宿主 typecheck 通过、宿主测试 **26/26**。
- 真实 API（当前工作树在 3105 临时进程，固定 3104 未重启）：spec → create → check（`17.6`、只读、可读、发现 `orders` 主键 `id` 与无主键 `imports`）→ discover → 建集（keyset、pageSize 2）→ sync 成功（3 页/5 行）→ 读回保持 `0/''/null/false/numeric` 文本。
- 负例：无主键建集 422 `DATA_POSTGRES_KEY_REQUIRED`；未批准目标 422 `DATA_POSTGRES_TARGET_NOT_APPROVED`；错误凭据 422 `DATA_POSTGRES_AUTH_REJECTED`。
- 一次性 schema/角色、临时凭据、来源/数据集/运行记录均已清理。

**边界：** PG 仅同步副本；增量/删除/upsert/写与漂移检测未做；无主键表拒绝建集；未新增浏览器 e2e。详见 `docs/development/2026-11-04-data-connector-r2b.md`。

### R2 发布记录（2026-11-04）

- R2a（PR #12，merge `32409710`）与 R2b（PR #13，merge `6bf19bbe`）合并后 main CI 全绿（run `41782628330`）。
- 已发布生产：`revision=6bf19bbe`、`previous_revision=23988f5a`、`release_status=success`、`exit_code=0`（本机直连受限控制器，bundle 166,247,687 B / `sha256 de9fac25…`，上传约 31s、服务端约 92s）。
- 生产核对：`/_metaontoos/release.json` = `6bf19bbe`、官网 `/` 与 `/login` 200、`ci_client.py --verify-public` 通过。
- 边界：PostgreSQL 增量/删除/写入/结构漂移尚未实现；生产无嵌入模型、真实 UAT 与 G5 迁移仍未做。

### R2c（2026-11-05，实现完成，待 PR / CI 待账单恢复）

**分支：** `feat/data-connector-r2c`（基线 `main` = `a8614261`，即 `2bccbe49` 之后的仅文档提交）。范围：T2.3 增量同步 + T2.4 结构漂移检测与影响报告（DATA-02.04）；**不加迁移**，增量状态、结构基线与漂移报告放入既有 dataset/run payload JSON；前端仅契约/服务最小改动（无 UI）。

**实现：**
- `postgresql` 能力矩阵 `incremental: true`，显式 `incrementalMode: 'watermark'`、`deleteDetection: 'none'`；`delete/upsert/write` 仍 false。旧来源持久化快照保持 false，需重新保存来源。
- 数据集可选 `incremental:{column,kind,initialValue,tieBreaker}`：按已发现结构校验（存在、非空、类型匹配、`tieBreaker` 是主键列），只允许 PG copy 数据集；保存在 `integration_datasets.payload`，与服务端 `schema`/`checkpoint` 同 JSON。
- `readPostgresIncrementalPage`：`(watermark, key...) > (lastValue, lastKey...)` 有界分页；水位/键以 `::text` 别名读出、`$n::text::<udt>` 回投，避免日期时区往返偏移。
- 运行生命周期：检查点与 `current_run_id/current_count` 同一事务提交；失败/取消不推进；`requestId` 幂等；同一数据集单运行约束沿用；增量运行只存 delta，`rows()` 沿 `baseRunId` 链读取历史行；可用版本在运行期间变化时拒绝提交。
- 结构漂移：每次 PG 同步先重新 discover，与数据集固定基线 diff；主键/增量列/选中列删除或类型变化、表消失始终阻断；其他删除/类型变化/新增非空列需 `acknowledgeDrift:true`；仅新增可空列放行。阻断返回 `SCHEMA_DRIFT_BLOCKING`，报告存 `run.drift` 并由 `GET /runs/:id`、`GET /datasets/:id` 回显。

**验证（真实运行）：**
- 真实 PG 临时 schema/角色：`tests/data-postgres-incremental.test.ts` 10/10（首次/二次/零新增、重复 requestId、更新行拒绝、四种漂移阻断/放行、删除不检测、主键/水位关键漂移即使确认也阻断）。
- `npm run typecheck --prefix backend` 0 error；`npm test --prefix backend` 380 tests / 363 pass，17 fail 全为既有环境守卫；transport+capabilities 10/10；postgres integration 4/4；data-integration-repository 17/17（一次既有的租约恢复时序抖动，复跑通过）。
- 前端 typecheck 0、工作台测试 567/567、build 通过；宿主 typecheck 0、宿主测试 568 pass / 1 skip / 0 fail。
- CI 未运行（GitHub Actions 账单停摆），PR 门禁待恢复。

**边界：** 删除未检测（`delete:false`）；不做 upsert（已物化行再次出现以 `DATA_SOURCE_KEY_DUPLICATE` 失败）；要求水位单调，晚到行不重读；增量列非空；在既有全量数据集上启用增量会从 `initialValue` 重新建立基线；不做定时调度（T2.6）与 UI；未在真实生产源/客户库验证。详见 `docs/development/2026-11-05-data-connector-r2c.md`。

### CI 停摆记录与合并方式（2026-11-05）

- main 最后一次可执行 CI：PR #21 merge 前（`41861277514` 全绿，47m47s）。
- 自 `034e8478` 起所有新 job 0 步失败，annotation 明确为 **GitHub Actions 私有仓库账单/支出上限**（“recent account payments have failed or your spending limit needs to be increased”）；非代码问题。
- **2026-11-05，经用户明确授权**，在账单恢复前合并两批已本地全量验证的分支（用户名：“先做合并，并推送到main，后续再修复账单”）：
  - PR #22（R2c 增量与漂移）→ merge `a6cbf0ae`；
  - PR #23（R1b 可观测与告警，基于 #22）→ merge `d70cf4d1`；
  - main 当前 head = `d70cf4d1`；该 head 的 main CI 会因账单**继续红**，账单恢复后需重跑确认。
- **合并前在合并后的 main 上复跑的证据（Lead，2026-11-05）：** backend typecheck 0；`npm test` 391 tests / 374 pass / 17 fail（均为既有环境守卫，与 PR 记录一致）；真实 PG 增量+传输 **17/17**；metrics/alerts/API **12/12**；frontend typecheck 0、**567/567**、build 通过；宿主 typecheck 0、**568 pass / 0 fail / 1 skip**。
- 恢复 Billing & plans 后：重跑 main CI → 若有红再修 → 生产发布（需用户批准）。生产仍 `6bf19bbe`。

### R2d（2026-11-05，已合并 `e233a65e`，PR #24；CI 待账单恢复）

**分支：** `feat/r2d-mapping-schedule`（基线 `main` = `6f03b86e`）。范围：T2.5 映射扩展（默认值 / 受控查找 / 显式数值换算 / 不支持项拒绝）与 T2.6 到期调度执行（外部 cron 可调用且幂等）；**不加迁移**。

**实现：**
- 映射 plan 的 `fields[]` 与 `relations[].values[]` 新增可选 `defaultValue` / `lookup` / `unitScale`；旧 plan 完全兼容。应用顺序：来源为空 → 默认值；否则基础转换 → 受控查找（未命中用默认值或 `LOOKUP_UNMATCHED`）→ number `value*factor+offset`。关系属性同规则。
- 校验 code 区分结构/边界错误 `INVALID_MAPPING` 与不支持项 `UNSUPPORTED_MAPPING_TRANSFORM`；前端契约/读回同步接受并校验；`DataMappingPanel` 新增可折叠“高级变换”，解析错误可见并禁用提交，未使用的变换不进入 payload。
- `datasetSchedules` 新增 `slot` / `dueAt` / 确定性 `requestId`（`canonicalDigest([datasetId, slot])` 格式化为 UUID 形状）；新增 `POST /api/data/integration/schedules/run`：重算到期、`SCHEDULE_DISABLED` / `SCHEDULE_SLOT_STALE` / `SCHEDULE_NOT_DUE` 明确拒绝、到期以稳定 requestId 复用幂等 `startRun`，同槽重复触发只产生一个运行。
- 宿主 `data-api-host.mjs` 放行新路由并补宿主测试；文档给出外部 cron 契约（GET 列表 → 对 due 项 POST → 安全重试）。

**验证（真实运行）：** backend typecheck 0；`npm test` 395 tests / 378 pass / 17 fail（全部既有环境守卫）；映射/调度单测 26/26；真实库 `data-schedules` 3/3、`data-integration-schedule` 1/1（同槽幂等、异槽新运行、未到期/停用/过期槽拒绝）；frontend typecheck 0、工作台 570/570、build 通过；宿主 typecheck 0、570 tests / 569 pass / 1 skip / 0 fail。

**边界：** 单位换算为显式 factor/offset 与审计标签，非单位注册表；查找仅精确匹配；调度器仍为外部 cron（未接 R6 内置执行器）；仅 `sync`；CI 待 GitHub Actions 账单恢复后重跑。详见 `docs/development/2026-11-05-r2d-mapping-schedule.md`。

**合并：** PR #24 → merge `e233a65e`（经用户授权，在账单停摆期间合并）；Lead 在 PR 分支与 main 内容一致（仅文档随后追加）上复跑：backend 395/378 pass、映射 26/26、真实库调度 4/4、frontend 570/570、宿主 569 pass/0 fail/1 skip。

### R3a（2026-11-05，已合并 `83f0dedd`，PR #25；CI 待账单恢复）

**分支：** `feat/r3a-dataset-contract`（基线 `main` = `d820d3bf`；PR #25）。范围：T3.2 数据契约（结构基线 + 版本 + `compatPolicy` + `BREAKING`/`COMPATIBLE`/`UNCHANGED` diff + 破坏性变更显式批准 + 旧版本可读）；**不加迁移**，契约与有界历史存 `integration_datasets.payload`。T3.1 质量、T3.3 SLO、T3.4 影响分析、T3.5 事件留 R3b。

**实现：**
- 新增 `backend/src/data/dataset-contract.ts`：PostgreSQL 快照（列名 id、`udtName` 类型、可空、主键即唯一）与 HTTP 快照（JSON Pointer 为 id、类型 `unknown`、无主键）；`createContract` / `advanceContract` / `contractHistoryAfter`（保留最近 10 个）；`compareContract` 分类删除/类型变化/可空收窄/主键变化/改名/非空新增为 BREAKING，新增可空列/放宽可空/唯一约束变化/策略变化为 COMPATIBLE；`strict` 对新增列记 `noted` 提醒，`additive` 自动纳入。
- 数据契约在创建/首次保存时生成 v1；保存时结构或策略变化升版并把旧版移入历史；破坏性变更默认 422 `CONTRACT_BREAKING_REQUIRES_APPROVAL`（message 附变更明细），`acknowledgeBreakingContract:true` + `contractApprovalReason`（≤240）才允许并写入 `approvedAt`/`approvalReason`；缺原因 `CONTRACT_APPROVAL_REASON_REQUIRED`；请求 `contract` 只接受 `compatPolicy`，未知键拒绝。
- 同步门禁：`createRun` 先用数据集固定结构比较契约（BREAKING → 409，不创建运行）；PG 同步执行前重新 discover，漂移报告与契约比较分别写入 `run.checkpoint.drift` / `run.checkpoint.contract`，契约 BREAKING 在读取任何行前失败；运行快照固定当次契约。无契约旧数据集完全跳过。
- `GET /datasets/:id` 返回 `contract`、`contractCheck` 与完整 `contractHistory`（≤10）；列表仅返回头部契约与比较。运行 `GET /runs/:id` 新增 `contract` 比较。
- 工作台：数据集详情新增契约区块（版本/策略/最新比较+明细/历史数/最近批准）与运行级比较摘要；HTTP 与 PG 编辑弹窗在破坏性错误时显示错误码与变更明细，必须输入批准原因后才可「确认破坏性变更」；常规保存不发送任何新键。宿主无新增路由，无需白名单变更。

**验证（真实运行，2026-11-05）：** backend typecheck 0；`METAONTOOS_ACCEPTANCE_MUTATIONS=true npm test --prefix backend` 432 tests / 430 pass / 2 fail（均为 `native-credentials` 专用验收库守卫，与本轮无关）；新增契约逻辑 **9/9**；新增真实库 `data-integration-contract` **14/14**（HTTP 版本/门禁/批准/历史/旧数据集；PG 契约 vs 漂移并存、非空新增阻断、批准恢复、删除列保存门禁、存储结构不匹配拒绝创建运行）；既有真实库 repository+postgres integration+incremental **31/31**；frontend typecheck 0、工作台 **576/576**、build 通过；宿主 typecheck 0、**569 pass / 1 skip / 0 fail**。CI 未运行（账单停摆）。

**边界：** payload 版非独立 `dataset_contract` 表，历史固定 10 个版本且不能跨数据集查询；只做结构契约，不做业务数据质量（T3.1）；HTTP 列为 `unknown` 类型、无主键，类型级门禁仅 PG；批准只能经 `PUT /datasets/:id`，`startRun` 不接受批准参数；新增数据集创建即 v1，R2c 漂移套件显式移除契约以继续覆盖旧数据集路径；未接真实生产源、未做浏览器走查；CI 待账单恢复。详见 `docs/development/2026-11-05-r3a-dataset-contract.md`。

**合并：** PR #25 → merge `83f0dedd`（经用户授权，账单停摆期间合并）；Lead 在合并内容上复跑：backend 432 tests / 430 pass（2 个既有专用库守卫）、契约域 9/9、真库契约+repository 31/31、frontend 576/576 + build、宿主 569 pass/0 fail/1 skip。

### R3b（2026-11-05，已合并 `24de9c4c`，PR #26；CI 待账单恢复）

**分支：** `feat/r3b-impact-analysis`（基线 `main` = `826c16d6`；PR #26）。范围：T3.4 影响分析（只读血缘遍历 API + 工作台资产详情区块）；**无迁移、无写路径**。T3.1 质量、T3.3 SLO、T3.5 事件仍待 CI 恢复。

**实现：**
- `backend/src/data/impact-analysis.ts`：纯函数 `buildImpactAnalysis`（资产/数据集/映射/对象属性/关系/模型/消费者/warnings 固定形状）、`impactRunScope`（资产或数据集 + 可选模型版本过滤）、`impactRequest` / `impactServiceRequest`（参数校验）；只读 `DataImpactService` 走既有 `PlatformAuthority` 租约，先 `dataPermission(...,'read')` 再校验 `model:read`/`object:read`。
- 列级定位：HTTP 来源按 plan `sourceRunId` 读 `integration_runs.checkpoint|snapshot.columns`，缺失回退数据集当前列并 warning；文件资产读工作表列，资产修订变化给 warning；找不到列名返回空字符串并给 `COLUMN_NAME_UNAVAILABLE`，不编造。数据字段掩码命中时列名不返回。
- 消费者：已发布模型 `sections.source.working.actions/flows`（按 objectId/actionId）、已发布模型经语义对象/关系端点的暴露、同模型同类型的其他映射运行；明确排除 AI 员工、外部消费方、未发布草稿与跨工作区。
- 路由 `GET /api/data/assets/:id/impact`（`id` 可为资产身份或 64 位数据集标识）；宿主白名单仅放行该 GET 与 `modelId`/`version` 查询；前端 `DataService.impact` + `DataImpactPanel` 挂在资产详情「业务关联」页。
- 跨存储失败显式 warning（`KERNEL_UNAVAILABLE`、`APPLICATION_SCAN_UNAVAILABLE`），映射事实仍返回。

**验证（真实运行，2026-11-05）：** backend typecheck 0；新增纯函数用例 **6/6**；`npm test --prefix backend` 410 tests / 393 pass / 17 fail（全部为既有验收库/`METAONTOOS_ACCEPTANCE_MUTATIONS` 环境守卫，与本轮无关）；frontend typecheck 0、工作台 **582/582**、build 通过；宿主 typecheck 0、**570 pass / 1 skip / 0 fail**。未执行 `dev:restart`，新路由未在运行实例上直播验证；CI 未运行（账单停摆）。

**边界：** 只读当前影响面，不是变更前后 diff；同工作区、已发布模型、已有映射；文件资产无法还原历史工作表列名；字段掩码用户可能因 `model:read` 完整权限要求被拒绝；消费者不含 AI 员工/外部调用方。详见 `docs/development/2026-11-05-r3b-impact-analysis.md`。

**合并：** PR #26 → merge `24de9c4c`（经用户授权，账单停摆期间合并）；Lead 在合并内容上复跑：backend typecheck 0、纯函数 6/6、全量 410/393 pass（17 个既有环境守卫）、frontend 582/582 + build、宿主 570 pass/0 fail/1 skip。

### R3c（2026-11-05，已合并 `679bb510`，PR #27；CI 待账单恢复）

**范围：** T3.1 质量规则引擎（规则模型、执行、行/字段定位、复检、同步门禁、工作台最小 UI）；**无迁移、无业务数据写入**。规则/策略/最近一次评估存 `integration_datasets.payload`；独立 `quality_rule`/`quality_run`/`quality_result`/`quality_issue` 表留 R3d。

**实现：**
- 数据集 payload 新增可选 `qualityRules`（0–50）与 `qualityPolicy`（`off`/`warn`/`block`，默认 `off`）。规则类型：缺失、重复、格式（日期/数字/服务端白名单正则）、范围（数字闭区间/日期）、唯一、引用完整性；列使用契约列 id（HTTP 为 JSON Pointer，PG 为列名）。按类型严格校验参数、未知键拒绝、列/类型存在、引用目标存在且启用；`block` 至少需要一条启用规则。
- `unique` 报告重复组中的每一行；`duplicate` 只报告首次出现后的额外行，差异有单测。空值由 `missing` 负责，唯一/重复/引用检查跳过空值。
- `POST /api/data/integration/datasets/:id/quality-checks`（`{revision}` CAS）：读取当前可用完整运行的全部已提交行（≤2000），执行启用规则；输出 `status`/`evaluatedAt`/`runId`/`scope`/`rowCount`/`rules[]`/`issueCount`/`truncated`/`comparison`；问题只含行号、契约列 id 与固定文案，不回显单元格值。最多保留 100 条问题样本（`issueCount` 保持完整），结果 ≤50 KiB，超出拒绝。
- 复检按 `ruleId + row + columnIds` 返回 `resolved`/`remains`/`new`（任一截断则 `partial:true`）。`qualityCheck` 记录 `ruleVersion` 与 `structureVersion`；规则或结构变化后摘要标记 `stale`。从未评估时 `GET /datasets/:id` 返回 `qualityCheck:null`。
- `GET /datasets/:id/quality-checks` 返回含问题样本的完整最近评估；列表/详情只返回摘要。同步门禁：`block` 且最近评估缺失/过期 → 409 `QUALITY_NOT_EVALUATED`；最近评估失败 → 409 `QUALITY_GATE_FAILED`；`warn`/`off` 不阻断，旧数据集行为不变。
- 工作台数据集详情新增「数据质量」区块（状态、规则启停/删除、结构化新增规则、运行评估、前 20 条问题定位、复检差异、错误码）；HTTP 与 PG 数据集编辑弹窗可设置质量策略。宿主白名单新增 `GET/POST .../quality-checks`。

**验证（真实运行，2026-11-05）：** backend typecheck 0；新增规则/评估单测 **10/10**；真库质量用例 **7/7**（保存校验、引用目标、评估定位、数据变化后的复检、150 条截断、block 门禁与重新评估放行、无配置数据集行为不变）；`tests/data-quality-domain.test.ts + tests/data-integration-repository.test.ts` **27/27**；`npm test --prefix backend` **420 tests / 403 pass / 17 fail**（全部为既有验收库/`METAONTOOS_ACCEPTANCE_MUTATIONS` 环境守卫）；frontend typecheck 0、工作台 **587/587**、build 通过；宿主 typecheck 0、**571 tests / 570 pass / 1 skip / 0 fail**。未执行 `dev:restart`，新路由未在运行实例上直播验证；未做浏览器走查；CI 未运行（账单停摆）。

**边界：** payload 版没有独立质量运行/结果/问题表，不能跨数据集查询历史，只保留最近一次且问题样本最多 100 条；无调度自动评估；同步门禁覆盖上一可用版本，新同步取回的数据仍需再次评估；引用完整性仅同工作区、目标启用且当前结构存在目标列；正则白名单为保守启发式，长于 256 字符的值不执行匹配；warning 问题不影响整体通过。详见 `docs/development/2026-11-05-r3c-quality-rules.md`。

**合并：** PR #27 → merge `679bb510`（经用户授权，账单停摆期间合并）；Lead 在合并内容上复跑：backend typecheck 0、质量域 10/10、真库质量+契约+repository 38/38、全量 448/446 pass（2 个既有专用库守卫）、frontend 587/587 + build、宿主 570 pass/0 fail/1 skip。

### R3d-lite（2026-11-05，已合并 `0b880ebf`，PR #28；CI 待账单恢复）

**分支：** `feat/r3d-slo`（基线 `main` = `5ef7b412`）。范围：T3.3 资产级 SLO（freshness / volume / schema / quality 配置、评估、最近结果与有界历史、breach 指标与告警、工作台详情与编辑弹窗）；**无迁移**。SLO 配置与最近评估/历史存 `integration_datasets.payload`；独立 `asset_slo` / `slo_evaluation` 表留 R3e。

**实现：**
- 数据集 payload 新增可选 `slo`：`freshness.maxAgeMinutes`（1–525600）、`volume.minRowsPerRun`（0–1e9）/ `maxDropPercent`（0–100）、`schema.maxBreakingChanges`（0–1000）、`quality.maxIssueCount`（0–1e9）；四类至少一项，未知键/类型/非整数/越界拒绝，空配置返回 `SLO_CONFIG_EMPTY`。无配置的旧数据集完全跳过。
- `POST /api/data/integration/datasets/:id/slo-evaluations`（`{revision}` CAS）：freshness 取最近完整成功运行完成时间；volume 比较最近/上一次成功运行行数与下降百分比（无上一成功运行 → 子项 `unknown`）；schema 取最近一次运行的契约 BREAKING 数与漂移阻断（无运行或无比较 → `unknown`）；quality 取最近一次质量评估的状态/问题数（从未评估、规则或结构变化 → `unknown`）。总体 `fail > unknown > pass`；每项含稳定 code、依据摘要、来源 runId 与数值证据。
- 结果保存 `sloEvaluation`（最近一次）与 `sloHistory`（≤20，newest-last）；返回与上次比较的 `newFailures` / `resolved`（只有 fail→pass 才算 resolved）与 `datasetRevision`。`GET .../slo-evaluations` 返回 `{latest,history}`；列表/详情返回配置与 `sloEvaluation` 摘要（含阈值变化后的 `stale`）。
- 新增 `metaontoos_data_slo_breaches_total{kind}`（four-kind closed set，仅评估 fail 计数）；`ops/prometheus/metaontoos-alerts.yml` 新增 `MetaOntoOSDataSloBreach`（warning，`increase(...[1h]) > 0`），告警测试引用清单同步。
- 宿主白名单新增 `GET/POST .../slo-evaluations`；前端契约/HTTP 服务严格校验配置、评估、历史与 latest/history 一致性。
- 工作台数据集详情新增「资产级 SLO」区块（配置摘要、最近状态、逐项证据、历史条数、与上次比较、运行/重新评估、错误码；`unknown` 显示原因）；HTTP 与 PG 编辑弹窗新增四类可选阈值编辑器，非法值保留输入并报错，无配置时不带 `slo` 键；质量规则保存保留已有 SLO 配置；窄屏单列。

**验证（真实运行，2026-11-05）：** backend typecheck 0；`tests/data-slo-domain.test.ts + tests/observability-alerts.test.ts` **13/13**；真库 `tests/data-integration-slo.test.ts` **8/8**（无配置跳过、全 unknown、首次成功运行 volume/quality unknown、质量通过后 pass、行数下降 fail + breach 指标、阈值变化 stale 与 resolved、历史 5 条、CAS 冲突）；`npm test --prefix backend` **432 tests / 415 pass / 17 fail**（全部为既有验收库/`METAONTOOS_ACCEPTANCE_MUTATIONS` 环境守卫）；frontend typecheck 0、工作台 **595/595**、build 通过；宿主 typecheck 0、**571 tests / 570 pass / 1 skip / 0 fail**。未执行 `dev:restart`，新路由未在运行实例上直播验证；未做浏览器走查；CI 未运行（账单停摆）。

**边界：** payload 版没有独立 SLO/评估表，只保留最近一次 + 20 条历史，不能跨数据集查询或做长期趋势；无调度自动评估，运行/质量/契约变化后需显式重评；摘要 `stale` 只反映阈值变化；schema 不向前回退到更早运行；freshness 不使用数据集 `updatedAt`；volume 使用运行物化总行数；SLO 不阻断同步（阻断仍由 qualityPolicy 与契约门禁负责）；`unknown` 不产生 breach 指标。详见 `docs/development/2026-11-05-r3d-slo.md`。

**合并：** PR #28 → merge `0b880ebf`（经用户授权，账单停摆期间合并）；Lead 在合并内容上复跑：backend typecheck 0、SLO 域+告警 13/13、真库 SLO 8/8、全量 460/458 pass（2 个既有专用库守卫）、frontend 595/595 + build、宿主 570 pass/0 fail/1 skip。

**提交：** `fb71a564`（配置）、`154f84fe`（评估/指标/告警）、`e361e3e8`（工作台）、`f6f91ecc`（文档）。**PR #28** 待合并；CI 待账单恢复。

### R4a（2026-11-05，已合并 `0e4f663c`，PR #29；CI 待账单恢复）

**分支：** `feat/r4a-data-operations-entry`（基线 `main` = `0d4b3e37`）。范围：T4.2 数据运算独立工作区入口（与六工作区口径一致，不新建平行目录）；**纯前端**，不改后端、宿主白名单或迁移。计算定义/指标语义层/结果数据集留 R4b 及后续。

**实现：**
- 新增 `frontend/packages/workbench/src/features/data/DataOperationsWorkspace.tsx`：只读列式快照工作区。读取 `service.columnar()` 列表（服务端上限 100 条，一次返回，不假造分页），展示来源资产、行数、列数、创建时间与内容摘要；按来源资产过滤、客户端每页 10 条分页。
- 选中快照后用 `service.queryColumnar()` 做过滤/排序/聚合（复用 `DataQueryInput` 与既有服务端限制：过滤 ≤20、值 ≤200 字符、pageSize ≤100）；空结果、加载、401/403/失败、服务未接入分别有独立文案；成功读取在刷新失败时保留上一可读列表（401/403 除外），不把瞬时错误显示成“没有快照”。
- 「打开来源资产」复用现有导航：回调 `DataCenterPage` 的 `setWork('catalog') + refresh(assetId)`，回到目录并打开该资产详情（列式面板所在页），不新增路由。
- 计算定义/指标语义层只显示“属于后续版本（R4b）”说明，不提供伪入口或 mock 数据；本页不提供快照生成/删除/重建。
- 数据中心任务入口新增第 5 项「数据运算」（数据目录/数据接入/业务对象/待处理/**数据运算**/运行记录/数据服务），其余入口行为不变；样式复用 `moo-data-workspace`/`moo-dc-panel`/`moo-dc-run-list`/`moo-dc-pager` 与设计令牌，窄屏查询区改单列。

**验证（真实运行，2026-11-05）：** frontend `npm run typecheck` 0 error；`node --test frontend/packages/workbench/tests/*.test.mjs` **601/601**（含新增 `data-operations.test.mjs` **6/6**）；`npm run build --prefix frontend` 通过；`npm run typecheck --prefix integrations/dsh-workbench` 0 error。未执行 `dev:restart`，未在运行实例或浏览器中走查；CI 未运行（账单停摆）。

**边界：** 列式快照只读且不随原表变化；列表分页与来源过滤在客户端完成（服务端一次返回 ≤100 条）；来源资产名取自目录第一页（pageSize 50），未命中时显示短 id，不影响快照读取；无计算定义、指标语义层、结果数据集与血缘；无快照删除/重建；列式来源扩展到 dataset/mapping 结果留 R4b；组件事件测试不渲染嵌套函数组件，导航用例验证入口与 `onOpenAsset` 接线而非子组件内部点击。详见 `docs/development/2026-11-05-r4a-data-operations-entry.md`。

**合并：** PR #29 → merge `0e4f663c`（经用户授权，账单停摆期间合并）；Lead 复跑 frontend typecheck 0、工作台 **601/601**、build 通过、宿主 typecheck 0。

### R4b（2026-11-05，已合并 `98f5e2dd`，PR #30；CI 待账单恢复；迁移 0036）

**分支：** `feat/r4b-columnar-sources`（基线 `main` = `7eee71f3`）。范围：T4.5 列式快照来源扩展——`asset` / `dataset` / `mapping-result` 三种来源、删除清单、从源重算的一致性校验；**R4 的首个迁移** `0036_columnar_sources.sql`（manifest `data` 组，按全局顺序排在 0035 之后）。不改已应用迁移。

**实现：**
- 迁移 0036（add-only）：`source_kind` CHECK 放宽为 `asset`/`dataset`/`mapping-result`；新增 `verified_at`、`verified_sha256`（命名 CHECK）；应用角色补 `DELETE` 与列级 `UPDATE(verified_at,verified_sha256)`；RLS/`workspace_scope` 不变；旧行内容不变。回滚注释含恢复旧 CHECK（`NOT VALID`，避免新来源阻塞回滚）、撤销授权与删除新增列；Parquet 对象不参与回滚/删除。
- `POST /api/data/columnar` 通用创建：asset 等价原行为；dataset 读取 `integration_datasets` 当前成功运行的完整行（checkpoint 列、递归 `baseRunId` 增量链、10 万行上限、未完成/空结果/行数不一致明确拒绝）；mapping-result 读取已提交映射运行的 `plan.expected` 对象（kernel store 批量 `getObjects`，列取 `plan.fields.propertyId`；内核缺失/不可用/对象缺失一律 `COLUMNAR_SOURCE_UNAVAILABLE`，不降级）。保留 `POST /api/data/assets/:id/columnar`。
- `DELETE /api/data/columnar/:id` 只删 manifest（对象内容寻址保留），重复删除 404；`POST /api/data/columnar/:id/verify` 从源重算摘要与行数，返回 `{match,storedSha,recomputedSha,rowCount,checkedAt}`，仅 `match:true` 写回校验回执；源不可读为明确错误。列表返回来源类型/来源名/校验时间并支持 `sourceKind` 过滤。
- 宿主白名单放行 `POST/DELETE/verify` 与 `sourceKind` 查询；前端 `DataOperationsWorkspace` 新增创建/删除（行内确认）/校验，资产详情列式面板同步展示来源与校验状态并提供按权限操作；映射服务/内核不可用显示明确原因。HTTP 服务严格校验新响应形状。

**验证（真实运行，2026-11-05）：** backend typecheck 0；一次性库 `tests/columnar-sources.test.ts` **2/2**（asset/dataset/mapping-result 导出与源查询一致、增量链、幂等去重、行数不匹配拒绝、校验匹配/源变化不匹配、删除只删清单、重复删除 404、0036 回滚探针）；`tests/columnar.test.ts` **5/5**；宿主 **28/28**；frontend typecheck 0、工作台 **607/607**、build 通过；宿主 typecheck 0；`npm test --prefix backend` 434 / 417 pass / 17 fail（全部为既有 `METAONTOOS_ACCEPTANCE_MUTATIONS` 环境守卫）。未执行 `dev:restart` / `migrate:*`；未做浏览器走查；CI 未运行（账单停摆）；完整 `test:db` 未在本地运行（scratch harness 只覆盖迁移与定向用例）。详见 `docs/development/2026-11-05-r4b-columnar-sources.md`。

**边界：** 数据集来源只覆盖 `integration_datasets`（连接器物化），文件上传仍用 asset 来源；映射结果依赖本体内核，真库用例使用注入的 fake kernel store，真实 Neo4j 端到端导出未在运行实例直播验证；“重建”通过来源变化后再次创建新清单实现，不提供原地覆盖同一快照 id；列表来源名为当前来源名，来源删除后回退短 id；10 万行上限仅由单元用例覆盖，未做大数据量实测。

**提交：** `300e9409`（迁移 0036）、`6457fb70`（后端/契约/宿主）、`915005e0`（工作台）；文档随 R4b 记录提交。

**合并：** PR #30 → merge `98f5e2dd`（经用户授权，账单停摆期间合并）；Lead 在合并内容上复跑：backend typecheck 0、columnar 单元 5/5、一次性库迁移+多来源 2/2（含 0036 回滚探针）、宿主 data-api 28/28、frontend 607/607 + build、宿主 570 pass/0 fail/1 skip。

### R4c（2026-11-05，已合并 `07131f6a`，PR #31；CI 待账单恢复；迁移 0037）

**分支：** `feat/r4c-compute-definitions`（基线 `main` = `730c59c2`，含 R4b 合并 `98f5e2dd`）。范围：T4.1 保存的计算定义（单来源查询/2–4 来源等值 join）、服务端编译与有界执行、compute-result 结果快照、血缘与执行证据；工作台最小入口；宿主白名单；迁移 `0037_compute_definitions.sql`（manifest `data` 组，排在 0036 之后）。不改已应用迁移；不提供任意表达式或调用方 SQL。

**实现：**
- 迁移 0037（add-only）：新增 `compute_definitions`（revision/CAS、definition JSON、digest、active/disabled）与 `compute_runs`（pending/running/succeeded/failed、request_digest 幂等唯一索引、result_snapshot_id/row_count、error_code、evidence、definition FK `ON DELETE RESTRICT`）；两表 RLS FORCE + workspace 策略；列式 `source_kind` 再放宽加入 `compute-result`；回滚注释完整。
- 定义严格校验：未知键/上限（字段 50、过滤 20、排序 5、分组 10、连接 3、数量/行数上限）、来源形态、列存在性、值类型、join 连通性与左深顺序；`digest=sha256(规范化 JSON)`，PUT 带 revision CAS；无运行可删，有运行只能停用。
- 执行：来源读取有界（资产 20,000 行；数据集读当前成功运行/增量链且行数核对）；join 在内存左深等值合并，超过 50,000 行显式失败；过滤→聚合→排序→limit；结果写 `columnar_snapshots(source_kind='compute-result', source_id=runId)` 与内容寻址 Parquet，运行写证据（输入摘要、编译摘要、输出摘要、耗时）；失败只写 error_code/evidence，不产生结果快照；重复 requestId 返回同一运行（含并发）。
- 血缘与复用：运行记录定义 id/revision/digest 并把定义快照冻结到 evidence；结果可用既有列式查询 API 复用；列式列表把来源名解析为“定义名 · 计算结果”；计算结果校验核对对象摘要/行数而非重执行。
- 工作台：数据运算工作区新增计算定义列表/创建（查询/连接、字段/过滤/排序/聚合/分组/limit）/执行/运行记录/证据/停用/删除；连接列下拉、无任意表达式输入；错误码、超限、无权限、停用态齐全。宿主白名单新增定义 CRUD、执行、运行列表/详情与严格查询校验。

**验证（真实运行，2026-11-05）：** backend typecheck 0；`tests/compute.test.ts` **7/7**；一次性库 `tests/compute-definitions.test.ts` **2/2**（定义 CRUD+CAS、单源执行→结果快照/证据/列式复用、requestId 幂等与并发重复、双源 join、数据集来源、失败无结果、停用/删除约束、250×250 连接超限拒绝、0037 回滚探针）；宿主 **29/29**；frontend typecheck 0、工作台 **611/611**、build 通过；宿主 typecheck 0；`npm test --prefix backend` 441 / 424 pass / 17 fail（全部为既有环境守卫）。未执行 `dev:restart`/`migrate:*`；未做浏览器走查；CI 未运行。

**边界：** 来源只支持表资产与 `integration_datasets`；join 固定左深等值连接，不支持非等值/交叉/多键；空值按空字符串匹配；定义 revision 覆盖同一行 JSON，旧 revision 通过运行 evidence 中的定义快照解释；执行在请求内同步完成，未接后台任务/重试队列；10 万级数据量耗时未实测；harness 与固定实例环境存在差异。详见 `docs/development/2026-11-05-r4c-compute-definitions.md`。

**提交：** `516dd67d`（迁移 0037）、`98b98342`（后端/契约/宿主）、`0c67633c`（工作台）；测试与文档随 R4c 记录提交。

**合并：** PR #31 → merge `07131f6a`（经用户授权，账单停摆期间合并）；Lead 在合并内容上复跑：backend typecheck 0、compute 单元 7/7、一次性库迁移+计算定义 2/2（含回滚探针）、宿主 data-api 29/29、frontend 611/611 + build、宿主 571 pass/0 fail/1 skip。

### R4d（2026-11-05，已合并 `e5712401`，PR #32；CI 待账单恢复；迁移 0038）

**分支：** `feat/r4d-metric-layer`（基线 `main` = `40251892`，含 R4c 合并 `07131f6a` 与其后文档）。范围：T4.3 指标语义层——声明式 measure/dimension/filter/grain 定义、不可变版本历史、服务端编译聚合、版本 diff 与同输入一致性对比；工作台指标定义入口；宿主白名单；迁移 `0038_metric_definitions.sql`（manifest `data` 组，排在 0037 之后）。不改已应用迁移；不提供调用方 SQL/表达式。

**实现：**
- 迁移 0038（add-only）：`metric_definitions`（revision/CAS、definition JSON、digest、active/disabled）与 `metric_definition_versions`（PK `(workspace, definition, revision)`、FK 定义 `ON DELETE RESTRICT`）；两表 RLS FORCE + workspace 策略；定义表应用角色 `SELECT/INSERT/UPDATE`，版本表仅 `SELECT/INSERT`，并加 `BEFORE UPDATE OR DELETE` 触发器拒绝任何角色改写历史；回滚注释含撤销授权、删触发器/函数/两表。
- 定义严格校验：未知键/上限（度量 10、维度 20、过滤 20、`in` 100）、来源形态、度量/维度标识、保留 `time`、grain 单位；列必须存在于当前（已按身份隐藏字段过滤的）来源结构；`sum/avg` 仅数值列、`min/max` 非布尔、大小比较仅数值列、`contains` 仅文本列；`digest=sha256(规范化 JSON)`。PUT 带 `revision` CAS，每次更新 revision+1 并追加不可变版本；无物理删除（`status` 停用）。
- 查询编译：输入只允许 `revision`（缺省当前）、`filters`（只能引用已声明 dimension/measure 列或 grain 列）、`groupBy`（已声明 dimension id 子集，grain 存在时可含保留 `time`）、`limit`（≤1000）、`timeRange`（仅 grain 存在，YYYY-MM-DD，起点含、终点不含）；服务端读取来源（资产 20,000 行上限，隐藏字段剔除）后编译过滤→分组/时间桶→聚合→稳定排序→截断；返回 rows/totals 与证据 `{definitionRevision,digest,sourceDigest,rowCount,matchedRowCount,groupCount,truncated,generatedAt}`；分组数超过 limit 时 `truncated=true`，不伪装成完整结果。
- 版本 diff：source/measure/dimension/filter/grain 的新增/删除/修改；新增度量/维度或仅改名称 = `COMPATIBLE`；删除、改类型/列/分组/过滤/来源/时间粒度 = `BREAKING`。
- 一致性：同一查询输入分别以版本 a/b 执行，比较行数、维度分组集合、逐组度量与合计；返回 `consistent` 与 `onlyInA/onlyInB/rows/totals` 差异样本，不做“假装一致”。
- 工作台：数据运算工作区新增“指标定义”面板——列表、创建/编辑（度量/维度/过滤/时间粒度）、版本历史、版本 diff、按版本查询（过滤/分组/limit）、一致性对比；不提供任意表达式；停用/无权限/超限/未知列/类型不符均有明确状态。宿主白名单新增指标 CRUD、版本、diff、查询与一致性路由，GET 不接受查询参数。

**验证（真实运行，2026-11-05）：** backend typecheck 0；`tests/metric.test.ts` **6/6**；一次性库 `tests/metric-layer.test.ts` **2/2**（CRUD/CAS、版本历史与不可变触发器、当前/历史版本查询、过滤/分组/时间桶/时间范围/截断、未声明列/未知维度/超限拒绝、版本 diff、一致性同/异结果、停用后不可查询但历史可读、0038 回滚探针）；宿主 **30/30**；frontend typecheck 0、工作台 **615/615**、build 通过；宿主 typecheck 0；`npm test --prefix backend` **447 / 430 pass / 17 fail**（全部为既有 `METAONTOOS_ACCEPTANCE_MUTATIONS` 环境守卫）。未执行 `dev:restart`/`migrate:*`；未做浏览器走查；CI 未运行（账单停摆）；完整 `test:db` 未在本地运行（scratch harness 只覆盖迁移与定向用例）。

**边界：** 来源只支持表资产与 `integration_datasets`；单来源、无 join；grain 只支持 day/week/month 文本日期列，时间范围按 UTC 日粒度（起点含、终点不含）；count 计数分组行数（含空值行），sum/avg 跳过空值并统计非数值单元格；`time` 为保留维度标识；版本 diff 只比较定义，不比较名称/状态；停用后所有查询/一致性被拒绝，历史与 diff 仍可读；指标查询不持久化运行记录（只返回证据）；10 万级数据量耗时未实测；harness 与固定实例环境存在差异。详见 `docs/development/2026-11-05-r4d-metric-layer.md`。

**提交：** `ae2ce424`（迁移 0038）、`a811b51f`（后端定义/版本/编译查询）、`b8091704`（宿主白名单）、`6cd7b122`（工作台）；测试与文档随 R4d 记录提交。

**合并：** PR #32 → merge `e5712401`（经用户授权，账单停摆期间合并）；Lead 在合并内容上复跑：backend typecheck 0、metric 单元 6/6、一次性库迁移+指标 2/2（含回滚探针）、宿主 data-api 30/30、frontend 615/615 + build、宿主 572 pass/0 fail/1 skip。

### R4e（2026-11-05，已合并 `126a785f`，PR #33；CI 待账单恢复；迁移 0039）

**分支：** `feat/r4e-data-services`（基线 `main` = `bd4403a4`，含 R4d 合并 `e5712401` 与其后文档）。范围：T4.4 数据服务发布面——只读契约草稿/发布/停用、不可变发布版本、消费方注册与批准、每小时配额、幂等调用与调用证据、工作台服务目录页；宿主白名单；迁移 `0039_data_services.sql`（manifest `data` 组，排在 0038 之后）。不改已应用迁移；不提供调用方 SQL/表达式。

**实现：**
- 迁移 0039（add-only）：`data_services`（revision/CAS、definition JSON、digest、draft/published/retired、published_at）与不可变 `data_service_versions`（PK `(workspace, service, revision)`、触发器拒绝任何角色改写）；`data_service_consumers`（pending/active/revoked、`quota_per_hour` 0–1,000,000，0=不限）；`data_service_invocations`（succeeded/failed/denied/quota_exceeded、唯一 `(workspace,service,consumer,request_id)` 幂等、`(workspace,service,at desc)` 索引、evidence JSON）；四表 RLS FORCE + workspace 策略；回滚注释完整。
- 定义严格校验：未知键/上限（列 50、过滤 20、`in` 100、`maxRows` 1–1000、说明 500）；来源 `asset/dataset/metric/compute`，指标/计算可固定版本；列必须存在于当前（已按身份掩码）来源结构，指标来源列=已声明度量/维度标识，计算来源列=编译输出列；过滤只能引用可读来源/契约输出列；无调用方 SQL/表达式。
- 生命周期：POST 草稿 r1；PUT 带 revision CAS，草稿 r+1，已发布修改生成新草稿并清空 `published_at`，停用后拒绝修改；publish 校验来源仍可用并写不可变版本；retire 幂等且历史保留。版本触发器即使 admin 也不能 UPDATE/DELETE。
- 消费方与调用：注册默认当前身份、非创建者只能注册自己；approve/revoke 仅创建者；仅 published + active 可调用；消费方行 `FOR UPDATE` 后统计最近 60 分钟成功调用，超限写 `quota_exceeded` 并返回 429；requestId 幂等（重复返回冻结结果/同一错误、不重复计数）；失败写 `failed`/`denied` 证据，不伪装成功。
- 工作台：数据服务页新增服务目录面板（列表/创建编辑草稿/发布停用/消费方注册批准撤销/配额用量/调用测试/调用记录分页/错误态/空态），不提供任意表达式；宿主白名单新增服务、消费方、调用与记录路由并严格校验查询参数。

**验证（真实运行，2026-11-05）：** backend typecheck 0；`tests/service-catalog.test.ts` **6/6**；一次性库 `tests/data-services.test.ts` **2/2**（迁移+回滚探针、CRUD/CAS、发布不可变版本、消费方状态、调用成功/幂等/未发布/未批准/超配额/失败证据、并发同 requestId 只落一条与配额竞争不超上限、指标与计算来源、调用记录分页与时间过滤、只读消费方历史隔离）；宿主 data-api **31/31**；frontend typecheck 0、工作台 **621/621**、build 通过；宿主 typecheck 0；`tests/http-data-service.test.mjs` **13/13**（新增 2）；`npm test --prefix backend` **453 / 436 pass / 17 fail**（全部为既有验收库环境守卫）。未执行 `dev:restart`/`migrate:*`；未做浏览器走查；CI 未运行（账单停摆）；完整 `test:db` 未在本地运行（scratch harness 只覆盖迁移与定向用例）。详见 `docs/development/2026-11-05-r4e-data-services.md`。

**边界：** 来源沿用 R4c 的 `asset`/`integration_datasets`、指标与计算定义；真实 Neo4j/HTTP 来源未在运行实例直播验证；配额是滑动 60 分钟而非自然小时，只统计 succeeded；调用结果冻结在 evidence（≤1 MiB，列表不返回正文）；未发布/未批准在写记录前拒绝，`denied` 用于执行期 403；指标契约列是度量/维度标识，过滤仍引用来源列；计算来源只能固定当前修订；调用请求内同步执行，10 万级数据量耗时未实测；harness 与固定实例环境存在差异。

**提交：** `79cb12e1`（迁移 0039）、`71255e5e`（后端/契约/宿主/单元与 HTTP 测试）、`98ca61dd`（工作台与组件测试）、`a06eddba`（调用事务隔离）、`902561c8`（配额窗口收敛）、`21e60c77`（一次性库真库用例）；文档随 R4e 记录提交。

**合并：** PR #33 → merge `126a785f`（经用户授权，账单停摆期间合并）；Lead 在合并内容上复跑：backend typecheck 0、service-catalog 单元 6/6、一次性库迁移+数据服务 2/2（含回滚探针）、宿主 data-api 31/31、frontend 621/621 + build、宿主 573 pass/0 fail/1 skip。

### R5a（2026-11-05，已合并 `d7f9e207`，PR #34；无迁移）

**分支：** `feat/r5a-source-operations`（基线 `main` = `cd2afb3b`，含 R4e 合并 `126a785f` 与其后文档）。范围：T5.3 源操作注册表（payload 版，无迁移）——固定 origin+path 的 GET/POST 操作声明、扁平输入/幂等/响应上限、requestId 幂等调用与有界回执、未知结果核对与读回；工作台来源声明编辑与调用面板；宿主白名单。不改已应用迁移；独立 `source_operation`/`source_operation_run` 表留 R5b。

**实现：**
- 操作声明存 `metaontoos_data.http_sources.payload.operations`（≤20 条）：`{id,name,method,path,input?,idempotency,maxResponseBytes?,description?}`；`path` 相对来源 origin、以 `/` 开头，禁止协议/主机/`?`/`#`/`\`/空白/`%`/空段/`.`/`..`；输入只支持扁平键（≤20，string/number/boolean，单值 ≤1024 字节，可选 required/enum/maxLength）；未知键/重复 id/超限/非法方法一律 `422 INVALID_DATA_SOURCE_OPERATIONS`。旧来源无 operations 完全跳过；普通保存保留回执。
- `POST /api/data/integration/sources/:id/operations/:opId/invoke`（source revision CAS）：按 requestId 查找既有回执直接冻结返回（`replayed=true`，不同输入 `409 DATA_SOURCE_OPERATION_REQUEST_CONFLICT`）；否则写 `unknown/OPERATION_IN_FLIGHT` pending 回执（revision+1）后受控调用；`idempotency=requestId` 发送固定 `Idempotency-Key`，`none` 不发送但 requestId 仍用于本地核对；超时 ≤15 秒、不跟随重定向、响应按声明上限（默认 256 KiB）有界读取、凭据在 `beforeSend` 重新校验且不进入回执/日志。
- 回执存 `payload.operationReceipts`（≤20 条、单条 ≤32 KiB 预览 + sha256 摘要 + 状态码 + 起止时间 + requestId）；超过按最旧淘汰并累计 `receiptsEvicted`。成功 2xx=`succeeded`；3xx/4xx/5xx=`failed` 且有稳定 code；超时/丢响应/连接中断/超大响应/JSON/UTF-8 解析失败/认证值回显=`unknown`，不重试。落回执失败返回 `503 DATA_SOURCE_OPERATION_RECEIPT_UNAVAILABLE`，pending unknown 仍可读。
- `GET .../operations/:opId/receipts`（page/pageSize ≤20）、`GET .../receipts/:requestId`、`POST .../reconcile`（仅 unknown；payload 版无声明式上游回读时返回 `UPSTREAM_RECONCILE_UNAVAILABLE`，禁止重试写操作）。`sourceView` 只返回 `operationSummary`，不回执正文。
- 工作台来源编辑器新增操作声明（名称/方法/固定路径/幂等/响应上限/说明/扁平输入 JSON），来源详情新增「源操作」面板：按声明生成输入、requestId、调用、回执/未知展示、按 requestId 读回、核对；只读用户可看不可调用；不提供任意 URL/方法/请求头编辑。宿主新增四条路由、回执分页校验与 64 KiB 调用体上限。

**验证（真实运行，2026-11-05）：** backend typecheck 0；`tests/source-operations.test.ts` + `data-http-domain.test.ts` + `data-http-transport.test.ts` **49/49**；一次性库 `tests/data-integration-source-operations.test.ts` **1/1**（声明保存/读回、成功回执、同 requestId 重放不重复请求、不同输入冲突、新 requestId 新调用、陈旧 revision 拒绝、列表/单条读回、断连 unknown、reconcile 不重试、未知重放、302 failed、超大响应 unknown、未获准 origin 无 pending 回执、停用拒绝、非法声明拒绝、普通保存保留回执、21 次调用淘汰到 20 条）；frontend typecheck 0、工作台 **628/628**、build 通过；宿主 typecheck 0；宿主 data-api **32/32**；`npm test --prefix backend` **453 / 436 pass / 17 fail**（全部为既有 `METAONTOOS_ACCEPTANCE_MUTATIONS` 环境守卫）。未执行 `dev:restart`/`migrate:*`；未做浏览器走查；CI 未运行（账单停摆）；完整 `test:db` 未在本地运行（scratch harness 只覆盖定向用例）。

**边界：** payload 回执容量 20 条、单条预览 32 KiB，无独立表/跨来源查询/后台重试/上游声明式核对（R5b）；未知结果只保留本地证据，核对不重发写操作；跨进程同 requestId 并发靠来源行锁 + revision CAS + pending 回执，缺唯一索引兜底；POST 操作是声明内业务动作，不复用只读 POST 模板指纹；真实外部系统 UAT、跨进程压力、浏览器走查、生产发布均未做；T5.1 平台记录命令、T5.2 应用中心动作对接、T5.4 完整记录维护入口留后续。详见 `docs/development/2026-11-05-r5a-source-operations.md`。

**提交：** `5a9fcf1f`（后端/契约/宿主/单元与真库测试）、`d5a1de20`（工作台与组件测试）、`a429386c`（文档、计划与架构图）、`c515e8d4`（boolean 输入必须显式选择）、`0af3cdfe`（回执 message 500 字上限）；PR #34。

**合并：** PR #34 → merge `d7f9e207`（经用户授权，账单停摆期间合并）；Lead 在合并内容上复跑：backend typecheck 0、源操作/HTTP 单元 49/49、真库源操作 1/1、宿主 data-api 32/32、frontend 628/628 + build、宿主 574 pass/0 fail/1 skip。

### R5b（2026-11-05，已合并 `4a2816ec`，PR #35；无迁移）

**分支：** `feat/r5b-platform-records`（基线 `main` = `617e8fab`，含 R5a 合并 `d7f9e207` 与其后文档）。范围：T5.1 平台记录命令——按当前活动已发布模型创建/更新对象，`validateObject` 契约校验、revision CAS、operationId 幂等重放、写后读回、最近修订历史；工作台业务对象页平台记录维护入口；宿主白名单。不改已应用迁移；不新增 PG 表。

**实现：**
- 内核 `KernelTransaction` 新增可选 `objectRevisionIds(objectId, limit)`：Neo4j store 按 `HAS_REVISION` 节点倒序返回 revision 号，limit 1..50 预检、身份参数化、坏行失败；`getObject` 语义不变。不实现的 store 返回 `503 HISTORY_UNAVAILABLE`，不伪造历史。
- `POST /api/data/records/:typeId`：严格四键 body（objectId/values/expectedRevision/operationId）；活动模型唯一解析（0 个 404、多个 409 歧义）；`validateObject` 拒绝未声明/缺必填/类型错误；写入只经内核 `putObject`（字段级 `object:write` 授权，不直接写 Neo4j/PG）；成功返回内核回执 + 最新读回 + 模型引用。同一 operationId 从原 revision 重建 payload，重放返回同一回执且不产生第二 revision；不同内容 409 `OPERATION_CONFLICT`；旧 expectedRevision 409 `REVISION_CONFLICT`；未知结果 503 `PLATFORM_RECORD_COMMIT_UNKNOWN`。
- `GET /api/data/records/:typeId/:objectId`：内核读回（字段投影、来源对象只读标记）；不存在/类型不符 404。`GET .../history?limit=1..20`：最近 ≤20 revision 倒序值/模型；超出上限 `truncated=true`；历史不可用明确 503。
- `DELETE /api/data/records/:typeId/:objectId`：核验 `object:write` 后返回 `501 PLATFORM_RECORD_DELETE_UNSUPPORTED`；内核 `Command` 尚无删除语义，禁止 fake 删除或直接改 store。
- 工作台「业务对象」新增平台记录面板：按活动模型定义生成属性表单（必填/类型提示）、创建/更新、CAS 冲突与重新读取、回执/读回/重放状态、历史修订、删除不支持说明、无权限/模型定义不可用错误态、窄屏单列。宿主新增三条固定路由（POST/ GET|DELETE / GET history），身份/查询/方法/64 KiB 上限白名单校验。

**验证（真实运行，2026-11-05）：** backend typecheck 0；`tests/platform-records.test.ts` **10/10**；`tests/ontology-kernel*.test.ts` **81 tests / 78 pass / 0 fail / 3 skip**（skip 为未设置 `METAONTOOS_NEO4J_ORIGIN` 的真库套件）；宿主 data-api **33/33**；frontend typecheck 0、工作台 **639/639**、build 通过；宿主 typecheck 0；`npm test --prefix backend` **453 / 436 pass / 17 fail**（全部为既有 `METAONTOOS_ACCEPTANCE_MUTATIONS` 环境守卫）。未执行 `dev:restart`/`migrate:*`；真实 Neo4j 历史端到端、浏览器走查、生产发布均未做；CI 未运行（账单停摆）。

**边界：** 删除未支持（需内核命令扩展与 ADR）；历史读取是可选 store 能力，Neo4j 实现以注入 transport 验证、未跑固定实例端到端；活动模型解析依赖 `listPublishedModels`（>1000 版本拒绝）且多活动模型歧义时明确拒绝；更新是整条替换而非 patch；关系记录、跨记录查询、PG 审计未做；T5.2 应用中心动作对接、T5.4 完整入口与浏览器截图待续。详见 `docs/development/2026-11-05-r5b-platform-records.md`。

**提交：** `8a46cc63`（内核历史读取）、`c9b8386a`（后端服务/路由/宿主/单元测试）、`2a58a82b`（工作台/HTTP 服务/组件测试）、`7ec4a4cb`（重放探测前先核验写权限）、`956b8ee6`（冲突提示使用稳定 code）；文档随本记录提交。**PR #35。**

**合并：** PR #35 → merge `4a2816ec`（经用户授权，账单停摆期间合并）；Lead 在合并内容上复跑：backend typecheck 0、平台记录单元 10/10、内核套件 78 pass/0 fail/3 skip、宿主 data-api 33/33、frontend 639/639 + build、宿主 575 pass/0 fail/1 skip。

### R6a（2026-11-05，已合并 `a90ff773`，PR #36；迁移 0040）

**分支：** `feat/r6a-scheduler-worker`（基线 `main` = `c1741d4a`，含 R5b 合并 `4a2816ec` 与其后文档）。范围：T6.1 调度执行器——在既有外部幂等契约（`GET /schedules` + `POST /schedules/run`）之上增加内置轻量 worker（租约、并发上限、失败重试、取消）；工作台运行中心调度执行区块；宿主白名单。**本轮唯一迁移 0040，add-only、可回滚。**

**实现：**
- 迁移 `0040_schedule_dispatches.sql`：`schedule_dispatches(workspace_id,dataset_id,slot,request_id,state,attempt,max_attempts,lease_owner,lease_expires_at,run_id,error_code,next_attempt_at,created_at,updated_at)`；`PK(workspace_id,dataset_id,slot)` + `UNIQUE(workspace_id,request_id)`；领取索引与最近索引；RLS FORCE + workspace 策略；仅 `SELECT/INSERT/UPDATE`；回滚 `REVOKE` + `DROP TABLE`。
- `backend/src/data/scheduler-store.ts`：入队 `ON CONFLICT DO NOTHING`、`FOR UPDATE SKIP LOCKED` 原子领取（`attempt+1` 与租约）、过期租约恢复、成功/失败/取消/显式重试、分页列表（含 worker 配置）。
- `backend/src/data/scheduler-worker.ts`：读取既有 `datasetSchedules` 到期列表（每轮 ≤500），全局并发上限 + 同一数据集 ≤1，成功以既有 `runSchedule` 的幂等 `requestId` 触发并记录 `run_id`；失败按 `backoffMs*2^(attempt-1)` 退避（上限 24h），`attempt>=max` 终态；`app.ts` 只构造一个 worker，默认 `enabled=false`，Nest shutdown + Fastify onClose 双停机。
- 接口：`GET /schedules/dispatches`（page/pageSize/datasetId/state）、`POST /schedules/:datasetId/cancel`（可选 slot/requestId；批量只取消 pending/可重试 failed，运行中返回 skipped 或 409）、`POST /schedules/dispatches/retry`（仅 failed，重置 attempt）。宿主新增三条白名单与查询/体校验。
- 工作台运行中心新增「调度执行」：dispatch 列表、尝试/下次重试/错误码、运行链接、取消、重新排队、分页、空/错误态、worker 未启用提示。
- worker 默认关闭；开启后运行中心显示已启用参数。外部 cron 契约完全兼容。

**验证（真实运行，2026-11-05）：** backend typecheck 0；`scheduler-worker.test.ts` 8/8（含默认关闭/边界、到期入队、两 worker 竞争、退避到上限、租约回收、终态过期租约、并发与每数据集上限、停机）；一次性库 `scheduler-dispatches.test.ts` 6/6（真实入队→幂等运行、两 worker 只执行一次、跨实例每数据集仅一个在途、失败/取消/重试、租约回收同 requestId、0040 回滚探针）；一次性库 `scheduler-worker + data-integration-schedule` 9/9；宿主 data-api 34/34、全宿主 576 pass/0 fail/1 skip；frontend typecheck 0、工作台 643/643、build 通过；宿主 typecheck 0。未执行 `dev:restart`/`migrate:*`；CI 未运行（账单停摆）；生产未发布。

**边界：** worker 默认关闭且未在生产/多实例环境实测；dispatch 的 `succeeded` 表示运行请求已被接受/复用，数据运行结果仍以运行中心为准；失败重试不自动恢复已创建的失败数据运行；运行中 dispatch 不能在此中止（批量取消如实计入 skipped，显式目标 409）；每轮到期项上限 500；dispatch 历史清理策略未做。详见 `docs/development/2026-11-05-r6a-scheduler-worker.md`。

**合并：** PR #36 → merge `a90ff773`（经用户授权，账单停摆期间合并）；Lead 在合并内容上复跑：backend typecheck 0、worker 单元 8/8、一次性库 dispatch 账本 6/6（含两 worker 竞争与 0040 回滚探针）、宿主 data-api 34/34、frontend 643/643 + build、宿主 576 pass/0 fail/1 skip。


### R6b（2026-11-05，已合并 `9974a700`，PR #37；迁移 0041）

**分支：** `feat/r6b-partitions`（基线 `main` = `6cc7f5ca`）。范围：T6.2 分区与回填——`partition_key` 进入运行模型，区间/单分区重跑，分区间独立状态；工作台分区/回填面板与宿主白名单。**本轮唯一迁移 0041，add-only、可回滚。**

**实现：**
- 迁移 `0041_run_partitions_backfills.sql`：`integration_runs.partition_key text NULL`（格式约束）+ `(workspace_id,dataset_id,partition_key,started_at DESC)` 索引；新表 `backfill_requests`（`PK(workspace_id,id)`、`UNIQUE(workspace_id,request_id)`、`plan/summary` ≤31、状态 queued/running/succeeded/failed/cancelled、RLS FORCE、SELECT/INSERT/UPDATE）；回滚 `REVOKE`/`DROP TABLE`/`DROP INDEX`/`DROP COLUMN` 并在一次性库事务内探针。
- `backend/src/data/dataset-partition.ts`：严格日期键与半开窗口、≤31 天计划、`partitionRequestId(datasetId,key,attempt)` 确定性 UUID、日期值过滤（无法解析失败关闭）、列类型校验（PG date/timestamp/timestamptz；HTTP `unknown` 拒绝）。
- dataset payload 新增可选 `partitioning:{columnId:'column-N',unit:'day'}`；创建/保存校验列存在与类型；分区与增量互斥；旧数据集无该键时行为不变。数据库数据集编辑器新增分区列选择。
- `createRun` 接受 `partitionKey`：未配置分区拒绝；快照/检查点记录分区窗口；执行前按投影后分区列过滤，记录 kept/dropped，0 行仍成功并标记 `emptyPartition`；同一 requestId 重放返回同一运行，不同 requestId 保留为同分区修订。
- 读取：`GET /datasets/:id/rows?partition=YYYY-MM-DD` 返回该分区最新成功运行；`GET /datasets/:id/partitions` 返回每分区最新成功运行与最新尝试（分页 ≤100）；运行列表/详情返回 `partitionKey`。不传分区时沿用既有最新运行/增量链行为。
- 回填：`POST /datasets/:id/backfills`（requestId 幂等、revision CAS、≤31 天）→ 逐日计划、串行调用既有幂等运行路径；`GET /backfills/:id`、`GET /datasets/:id/backfills`；`POST /backfills/:id/retry` 仅重试失败分区（attempt+1，新确定性 requestId）；`POST /backfills/:id/cancel` 取消 queued 并调用既有运行取消处理 running。失败分区不会阻断后续分区，成功分区保留。
- 宿主新增 5 条固定路由与 `rows?partition` 查询白名单；工作台新增「分区与回填」面板（分区列表/创建回填/回填详情/取消/重试/未配置/空/错误/无权限态），运行记录显示分区键。

**验证（真实运行，2026-11-05）：** backend typecheck 0；`dataset-partition.test.ts` 6/6；一次性库 `partition-backfill.test.ts` 6/6（真实 PostgreSQL 单分区运行与重放、3 天串行回填、空分区、重复回填不新增运行、失败分区重试、queued 取消、非分区行为不变、0041 回滚探针）；宿主 data-api 35/35、全宿主 577 pass/0 fail/1 skip；frontend typecheck 0、工作台 649/649、build 通过；宿主 typecheck 0。未执行 `dev:restart`/`migrate:*`；未写固定实例库；CI 未运行（账单停摆）；未做浏览器走查/生产发布。

**边界：** 默认视图仍取最新运行（分区并集视图留 R6b2）；仅日粒度、仅 PostgreSQL 日期/时间列（HTTP JSON 类型未知禁止）；≤31 天；串行执行、单实例进程内推进（无跨实例租约）；来源读取整表后过滤（未做谓词下推）；无时区 timestamp 按 UTC 归属；真实来源长运行取消时序未走查；未在生产验证。详见 `docs/development/2026-11-05-r6b-partition-backfill.md`。

**合并：** PR #37 → merge `9974a700`（经用户授权，账单停摆期间合并）；Lead 在合并内容上复跑：backend typecheck 0、分区单元 6/6、一次性库分区+回填 6/6（含 0041 回滚探针）、宿主 data-api 35/35、frontend 649/649 + build、宿主 577 pass/0 fail/1 skip。

### R6c（2026-11-05，已合并 `3fbfcde9`，PR #38；迁移 0042）

**基线/分支：** `main` = `33496f65`；`feat/r6c-openlineage`。范围：T6.3 OpenLineage 兼容事件出口（run/job/dataset + facets）与内部事件总线（outbox relay）。

**实现：**
- 迁移 `0042_openlineage_event_outbox.sql`：`event_outbox`（确定性事件 id、OpenLineage payload ≤64 KiB、pending/delivered/failed、attempts/replays、退避、短租约、RLS FORCE、SELECT/INSERT/UPDATE）与只追加的 `event_delivery_attempts`；回滚 `REVOKE` → `DROP attempts` → `DROP outbox`，一次性库事务探针验证。
- `lineage-events.ts` 纯映射：RunEvent START/RUNNING/COMPLETE/FAIL/ABORT、DatasetEvent（结构/契约变化）、backfill RunEvent；schema/dataSource/partition/dataQualityMetrics/errorMessage facets；不写原始行值/凭据；超限按 1000→200→50→10→0 列截断并标记 `_truncated:true`。
- 同一事务发射：`createRun` START、`execution` RUNNING、`succeed` COMPLETE、`fail`/`recoverExpiredRuns` FAIL/ABORT、`cancel` ABORT；数据集创建/结构或契约版本变化 DATASET；回填创建/终结/取消 START/COMPLETE/FAIL/ABORT。事件 id 由 workspace + requestId/dataset revision + 状态确定，`ON CONFLICT DO NOTHING` 去重。
- API：`GET /api/data/events`（游标 ≤100、类型/聚合/状态过滤、列表不含 payload）、`GET /api/data/events/:id`、`GET /api/data/events/export`（≤500、1.5 MiB 预算）、`POST /api/data/events/:id/replay`（仅 delivered/failed、≤3 次、attempts 保留、每次重放追加一个 maxAttempts 投递窗口）。
- Relay（默认关闭）：`events.relay` 配置严格校验；受控 HTTP sink 经 `dataNetwork` 批准并固定解析地址；`FOR UPDATE SKIP LOCKED` + 租约领取，`Idempotency-Key: <event id>`；成功/失败 attempt 证据、指数退避、超限终态；无 sink 时明确为内部 no-op 总线。
- 宿主新增 4 条固定路由（list/export/detail/replay）与有界查询白名单；工作台运行中心新增「事件出口」面板（最近事件、OpenLineage JSON 只读详情/折叠、重放、relay 未启用/无 sink 提示、空/错误/无权限态）。

**验证（真实运行，2026-11-05）：** backend typecheck 0；`lineage-events.test.ts` + `lineage-relay.test.ts` 13/13；一次性库 `openlineage-outbox.test.ts` 9/9（同事务原子性/回滚、START/RUNNING/COMPLETE/FAIL/ABORT、数据集事件只在结构/契约变化时产生、列表/详情/导出游标、relay 首投/退避/终态/replay/并发 claim、0042 回滚探针）；宿主 data-api 36/36；frontend typecheck 0、工作台 653/653、build 通过；宿主 typecheck 0。未执行 `dev:restart`/`migrate:*`，未写固定实例库；CI 因账单停摆未运行。

**边界：** 仅映射现有 run 字段可表达的 facets；sink 为受控 HTTP（无 Kafka/外部 OpenLineage 服务实测）；relay 默认关闭，无跨实例投递压力测试；导出为单页 JSON 数组而非 NDJSON；调度 dispatch 不映射事件、分区运行无 backfill parent facet；未在生产验证。详见 `docs/development/2026-11-05-r6c-openlineage.md`。

**合并：** PR #38 → merge `3fbfcde9`（经用户授权，账单停摆期间合并）；Lead 在合并内容上复跑：backend typecheck 0、lineage 单元 13/13、一次性库 outbox 9/9（含 0042 回滚探针）、宿主 data-api 36/36、frontend 653/653 + build、宿主 578 pass/0 fail/1 skip。

### R6d（2026-11-05，分支 `feat-data-center-r6d`，待合并；迁移 0043）

**基线/分支：** `main` = `e73603e7`；`feat-data-center-r6d`。范围：T6.4 应用内告警通知与 T6.5 运行中心扩展。**本轮唯一迁移 0043，add-only、可回滚。**

**实现：**
- 迁移 `0043_notifications.sql`：`notifications`（kind/severity/title ≤200/detail ≤8 KiB/dataset_id/run_id/dedupe_key/status/read_at；`UNIQUE(workspace_id,dedupe_key)`；收件箱与合并窗口索引；RLS FORCE；SELECT/INSERT/UPDATE）；回滚 `REVOKE` → `DROP TABLE`，一次性库事务探针验证。
- `notifications.ts` 纯模块：通知模式（仅显式 `in-app` 写入）、三类确定性去重键、标题/详情构造与截断、SLO 优先的过期阈值、严格列表查询与游标。`notification-writes.ts` 在调用方事务内写入；`notifications-store.ts` 提供收件箱与有界过期扫描。
- 写入接入：`DataIntegrationRunStore.fail()`（失败/中断，排除取消）与 `recoverExpiredRuns()`（租约恢复中断）同事务写 `run-failed`；`runQualityCheck()` 写结果同事务写 `quality-failed`；`StaleNotificationWorker`（默认关闭）写 `dataset-stale`。`notification='none'` 时三类全部不写。
- 去重/合并：同一 runId 只通知一次；同一数据集 30 分钟内失败合并计数并更新最近证据，超窗新建。质量失败按 `(rulesVersion,structureVersion)` 去重，复检通过不删除/不复位，规则或结构版本变化才再次通知。过期每个数据集每个 UTC 日一条。
- API：`GET /api/data/notifications`（limit ≤100、status/kind/cursor）、`POST :id/read`、`POST read-all`、`POST :id/dismiss`；读取用数据读权限、确认用写权限。新增只读 `GET /api/data/integration/runs/:id/evidence`（运行/数据集/检查点/质量/SLO/关联事件/回填聚合）与 `GET /api/data/integration/backfills`（跨数据集回填）。
- 宿主新增 6 条固定路由与有界查询白名单；运行记录工作区新增通知收件箱、运行证据详情、跨数据集回填（取消/失败重试）与事件面板的关联跳转。

**验证（真实运行，2026-11-05）：** backend typecheck 0；`notifications.test.ts` 7/7；一次性库 `notifications-db.test.ts` 9/9（0043 回滚探针、失败一次/30 分钟合并/超窗新建、质量版本去重与版本变化再触发、SLO 优先的过期判定与每日一条、`none` 三类抑制、列表过滤/游标/read/read-all/dismiss、事务原子性）；宿主 data-api 37/37；frontend typecheck 0、工作台 662/662、build exit 0；宿主 typecheck 0；相关后端单元 21/21。未执行 `dev:restart`/`migrate:*`，未写固定实例库；CI 未运行（账单停摆）。

**边界：** 仅应用内通知（无邮件/Webhook/SMS/IM）；过期 worker 默认关闭且未在多实例/生产实测；质量通知通过复检不重新武装；未做通知保留期清理；运行中心为只读聚合；未做浏览器走查、未发布生产。全量宿主 572 pass/5 fail/3 skip，5 个失败均为 worktree 环境既有问题（缺 `.local/prototypes` 与 junction 构建路径），`data-api-host` 全绿。详见 `docs/development/2026-11-05-r6d-notifications-run-center.md`。

**合并：** 待 PR 与合并；提交见分支 `feat-data-center-r6d`（迁移 0043、通知模型、写入/API/宿主、运行中心）。

### R3e（2026-11-06，分支 `feat-data-center-r3e`，待合并；迁移 0044）

**基线/分支：** `main` = `1e8d02d6`（含 R6d 迁移 0043）；`feat-data-center-r3e`。范围：T3.5 元数据变更事件双表——提案 + 只追加变更日志（切面版本）+ 可全量重建的投影索引，以及事件重放。**本轮唯一迁移 0044，add-only、可回滚。**

**实现：**
- 迁移 `0044_metadata_change_governance.sql`：`metadata_change_proposals`（target_kind/target_id/base_revision/change ≤16 KiB closed-key/digest/status 状态机/reviewed/rejected/applied 字段），`metadata_change_log`（每 target 从 1 递增的 version、`UNIQUE(workspace,target_kind,target_id,version)`、proposal_id 部分唯一、append-only 触发器拒绝 UPDATE/DELETE），`metadata_change_projection`（每 target 只存最新版本，可从日志全量重建，DELETE 仅用于派生索引）；三表 RLS FORCE + workspace 策略；回滚注释完整并经一次性库事务探针验证。
- `backend/src/data/metadata-changes.ts`：closed-key 变更校验（name/description/contract/partitioning/qualityRules/qualityPolicy/slo，拒绝未知键/业务行/超 16 KiB）、声明/结果/摘要摘要计算、直接保存变化检测、payload→保存入参还原、日志+投影+outbox 同事务写入、确定性 event/replay id、游标与 checksum 纯函数。
- `backend/src/data/metadata-change-store.ts` + `metadata-changes-controller.ts`：提案创建/列表/详情/批准/拒绝/应用（apply 以提案 id 幂等、`base_revision` CAS、数据集行锁串行化）、日志/投影列表、`rebuild`（≤5000 targets、dryRun checksum、重建幂等）、`log/:id/replay`（≤3 次、不改日志/投影）。
- 写入路径：`saveDataset` 重构为 `saveDatasetInTransaction`；保存行为/CAS/契约/质量校验不变，仅在元数据摘要变化时同事务追加 `direct-save` 版本并刷新投影；提案 apply 走同一保存函数并写 `proposal-apply` 版本。两条路径共享版本序列。
- 事件：每次日志写入同事务向 R6c `event_outbox` 写一条 `DATASET`/`dataset` 事件（aggregate_id=target_id），metadata 切面在 payload `_metaontoos`（logId/proposalId/version/changeKind/before-after digest/changedKeys/summary）；超 60 KiB 截断并标记，仍低于 0042 的 64 KiB 上限。
- 宿主新增 8 条固定路由与有界查询白名单（提案创建体 24 KiB）；前端契约/HTTP 服务严格校验提案/日志/投影/重建/replay 响应；工作台数据集详情新增「元数据变更」区块（字段化提案表单、批准/拒绝原因/应用、日志、投影一致性/重建），窄屏单列。

**验证（真实运行，2026-11-06）：** backend typecheck 0；`metadata-changes.test.ts` **11/11**；一次性库 `metadata-changes-db.test.ts` **11/11**（0044 回滚探针与权限矩阵、提案状态机与幂等 apply、直接保存版本共享、CAS 冲突、同基线并发只成功一个、拒绝、日志不可改写、dryRun/重建一致性/幂等、replay ≤3、5000 targets 上限）；宿主 `data-api-host` **38/38**；frontend typecheck 0、工作台全量通过（新增组件用例 **4/4**）、build 通过；宿主 typecheck 0。未执行 `dev:restart`/`migrate:*`，未写固定实例库；CI 未运行（账单停摆）。

**边界：** target 仅 dataset 元数据；提案只覆盖固定白名单字段（不含 fields/sourceId/mode/status/schedule）；投影只存最新版本且列表不返回日志 event payload；直接保存仍可改元数据（追加 direct-save 版本）；rebuild 上限 5000 targets；replay 为每次一槽（确定性 id 只防并发重复），没有请求级操作 id 幂等；事件复用 DATASET 类型并以 payload facet 区分；未接真实生产源、未做浏览器走查、未做多实例 relay 压测。详见 `docs/development/2026-11-05-r3e-metadata-changes.md`。

**合并：** 待 PR 与合并；提交见分支 `feat-data-center-r3e`（迁移 0044、纯函数/存储/API、宿主、工作台、文档）。
