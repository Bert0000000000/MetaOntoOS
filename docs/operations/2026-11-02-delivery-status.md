# 数据中心交付状态（2026-11-02）

本文件是当前交付的最终核对表。**结论：本地能力与等价环境演练已完成；2026-11-03 首次生产发布完成（`54142d4d`），真实业务 UAT 与生产回滚演练仍未完成，D1–D8 不能全部为真。**

依据：[目标方案 §3–§6/§9](../superpowers/specs/2026-10-21-ontology-first-database-design.md)、[目标架构](../architecture/data-layer-target-architecture.html)、[P0 清单](../superpowers/plans/2026-11-03-data-center-production-p0.md)、[迭代计划](../superpowers/plans/2026-10-30-data-layer-target-iterations.md)、[运行手册](2026-11-02-production-runbook.md)。

## D1 能力

| 条款 | 状态 | 证据 |
| --- | --- | --- |
| 模型、草稿、发布、版本 | 本地完成 | 内核测试、发布演练、真实 Neo4j |
| 动作 / 编排 / 绑定 / 规则契约 | 本地完成 | `tests/ontology-kernel-sections.test.ts` 5/5；真实模型通过 |
| 对象 / 关系 / 路径 / 过滤 / 聚合 / 组合检索 | 本地完成 | 路径单测 9/9、真实 Neo4j 3/3；对象查询与聚合；组合检索 3/3 |
| 数据资产 / 集成 / 治理 / 运算 / 运行 / 服务 | 本地完成（接口与页面已接，UI 未逐屏点击） | 运行中心、治理、组合检索、调用证据、列式快照的接口与前端类型检查 |
| 六工作区职责 | 本地可完成 | 数据中心导航六入口；治理/运行/服务页新增面板（2026-11-05 R4a 起导航增加第 5 项“数据运算”，六项能力域不变，见计划 §9 R4a） |

## D2 权威

- 代码中每个域只有一个写入权威：本体模型/身份/平台关系 → Neo4j；交易/授权/回执 → PostgreSQL；原件与大批量不可变事实快照 → 对象存储；索引可重建。
- 生产发布栈已加入 MinIO（loopback、内容寻址、发布前建桶校验）；2026-11-03 首次生产发布（`54142d4d`）完成建桶与一次写入/读回校验。
- 表资产可导出 Parquet 列式快照到对象存储，清单在 `metaontoos_data.columnar_snapshots`；本地 9,980 行与源聚合一。
- `0030` 删列前会回填原件并逐字节校验，演练通过。

## D3 查询与权限

- 对象、关系、多跳路径、过滤、排序、聚合、组合检索均可用。
- 图路径的每个中间对象与关系逐点授权；任一不可读则整条路径不返回。
- 隐藏字段在结果、聚合与检索中掩码；路径与组合检索沿用同一 ACL。
- 未在生产多租户授权数据上验证；平台 ACL 目前没有按对象 id 的拒绝能力。

## D4 检索

| 要求 | 状态 |
| --- | --- |
| 模型 / 维度 / 度量 / 切分 / 索引版本可追溯 | 本地完成：真实 MiniLM 384/余弦；`embeddingIndexVersion`、切片版本 |
| ANN 已建 | **本地已建**：`knowledge_embeddings_ann_384_cosine`、`_1024_cosine`，EXPLAIN 使用；发布脚本以 `CREATE INDEX CONCURRENTLY` 建索引并在模型切换时按定义重建（本地真库验证）；2026-11-03 生产发布的索引步骤按预期跳过（未配置嵌入），**生产未建**（待生产模型） |
| 结果回到获授权原文 | 本地完成（引用偏移 + 字段掩码） |
| 无模型时明确不可用 | 完成（`EMBEDDING_NOT_CONFIGURED`，组合检索明示） |

**D4 生产仍不能为真：生产已部署，但尚未配置嵌入模型，也没有生产 ANN。**

**检索可观测性（本地代码已具备，生产待验证）：** HTTP 指标已按路由模板导出状态计数与耗时 histogram，可观察检索路由的失败率与延迟；但没有专用的“检索失败原因”指标，语义失败仍需结合日志与响应判断。生产 Prometheus 抓取与告警未接入。

## D5 运营

| 要求 | 状态 |
| --- | --- |
| PostgreSQL 备份 + 还原 | 本地演练：17 张关键表行数一致 |
| Neo4j 备份 + 还原 | 本地演练：冷拷贝后节点计数一致 |
| 对象存储备份 + 还原 | 本地演练：100/100 对象哈希一致 |
| 跨存储恢复后核对 | 本地核对权威与派生计数；生产未做 |
| 未知结果用同一 operationId 核对 | 内核与映射均有真实/单元证据 |
| 回滚演练 | 单工作区回退演练通过；生产回滚未执行；数据库已前移，回滚到 `b8458d44` 会在验收探针撞共享根外键 |
| 指标与告警 | **本地代码已具备，生产待验证**：`/metrics` 已有 HTTP 与数据运行 histogram、鉴权失败计数；`ops/prometheus/` 有抓取示例与 9 条规则。生产 Prometheus/Alertmanager 未接入，无实际触发证据 |

## D6 部署

| 要求 | 状态 |
| --- | --- |
| 生产构建可复现 | 发布脚本固定依赖、镜像摘要；同一 SHA 两次 bundle 字节级一致（`2a8d7cc4…`，3298 文件）；CI `Source tests and builds` 通过 |
| 配置与密钥不落仓库 | 满足；`shared/` 私有文件、0600、属主保留；嵌入配置由 `shared/embedding.env`（root/0600）发布时注入，仓库仅 `.example` |
| TLS 受信 CA | 生产为 Let's Encrypt IP 证书（SAN=192.144.136.178）；`sslip.io` 域名被 DNSPod 拦截 |
| 迁移作为发布步骤 | `release.sh` 两阶段迁移 + 回填；`manifest.json` 单一清单 |
| 健康/就绪、日志、指标 | `/health`、`/metrics`（宿主令牌）、journald/Compose 日志 |
| 发布与回滚 runbook | [运行手册](2026-11-02-production-runbook.md) |

**生产已于 2026-11-03 部署 `54142d4d`**：经受限控制器直接发布（GitHub CI 门禁因浏览器任务失败未放行，按用户要求绕过）。切换后核对：`/_metaontoos/release.json` 为 `54142d4d`、官网/登录/auth-config 200、匿名工作台 303 跳登录、`/metrics` 与数据库探针通过、对象存储建桶与往返校验通过。上一版本为 `b8458d44`。

**生产已于 2026-11-04 部署 `23988f5a`（main CI 首次全绿后的常规发布）**：main CI run `41761405746` 全绿（8/8 job，含平台浏览器、识别验收、平台浏览器套件、个人运行时与 AI 员工验收）。GitHub 工作流首次尝试因 158 MB bundle 上传超时（`UPLOAD_TIMEOUT=900s`）失败且控制器未创建任务；改为本机直连受限控制器上传（31 秒）后成功：`release_status=success`、`exit_code=0`、`previous_revision=54142d4d`。生产核对：`/_metaontoos/release.json` 为 `23988f5a`、官网 `/` 与 `/login` 200、`ci_client.py --verify-public` 通过、服务端 `verify.mjs` 随回执通过。`UPLOAD_TIMEOUT` 已提高到 3600s（bundle 体积治理另列）。

**生产已于 2026-11-04 部署 `6bf19bbe`（R2a + R2b 数据中心能力批次）**：内容包括连接器能力矩阵、PostgreSQL 只读连接器（spec/check/discover/有界 keyset read、目标白名单、只读事务与超时上限）及其数据接入页 UI。main CI run `41782628330` 全绿；本机直连受限控制器发布（bundle 166,247,687 B、上传 31 秒、服务端 92 秒），`release_status=success`、`previous_revision=23988f5a`、`exit_code=0`。生产核对：`/_metaontoos/release.json` 为 `6bf19bbe`、官网 `/` 与 `/login` 200、`verify-public` 通过。**边界：** PostgreSQL 增量/删除/写入/结构漂移尚未实现（能力矩阵如实标 false）；生产仍未配置嵌入模型，真实 UAT 与 G5 迁移仍未做。



## D7 迁移（G5）

- 本地模型权威已切到 Neo4j；PG 快照冻结。
- **未做**：真实数据的分域迁移、身份键迁移（三处旧排序键）、并行核对、按工作区切换与回退。
- 本地无足够真实数据，必须在持有迁移副本的环境执行。

## D8 验收

- 未使用真实业务数据与真实外部消费方做 UAT。
- 2026-11-03 已完成生产公共面冒烟（官网/登录/匿名工作台/`release.json`）与发布内验证；限流、权限拒绝、故障恢复与生产回滚演练仍未做。
- 本地冒烟：运行中心/治理/调用证据/组合检索/路径/指标与宿主代理均为 200（见迭代计划）。

## D9 本体中心收敛（Phase 1–4，2026-11-06，本地实现状态）

- Phase 1（唯一内核本体工作台、单内部写通道、activateModel、消费方读源、只读开关、门禁）已实现并提交；应用内浏览器隔离验收 **9/9 PASS**（含 sections 模型编辑保存→发布→消费方读新版本→activateModel 回退），期间修复宿主代理 64 KiB→256 KiB 命令体缺陷。
- Phase 2 迁移工具 dry-run 已交付（状态机/报告/CLI），固定实例只读 dry-run = `already-consolidated`（revision 22，digest `d4c5652b…`，writesPerformed=0）；`--apply` 未实现，需用户批准后另开写路径。
- Phase 3 单一入口已落地：legacy tab 移除、单工作台唯一入口、显式 `#ontology-archive` 只读归档；**最终隔离浏览器验收 8/8 PASS**（单入口/深链接/归档/采纳 create/影响摘要/页面健康）；识别审核+采纳走内核命令（outbox→`auto-*` draft，不隐式发布），**create 与 link-existing 均已有隔离 E2E 与浏览器实际提交证据**（link-existing: intents applied、唯一 auto-1 draft、bindings 35→36、active 不变）；图表实例/抽屉与对象数据预览切数据中心语义契约；模型级影响摘要 `POST /api/data/impact/model` 已实现（真实 DB 4/4）并接工作台。
- Phase 4 退役与清理：`legacyModeling.mode` 缺省 **retired**（旧写 API 410、读/归档/内部通道保留）；旧数据只读归档导出/校验脚本已交付并固定实例只读验证（14 表，文件 sha256/表 digest/内核 active digest 全一致）；R1/R2/R3 回滚演练隔离 **5/5 PASS**；旧 `preview`/`lineage` 路由与宿主管道删除、旧建模页/dead code 删除（workbench 656→658 随迁移）、legacy 前端 service 收缩为 archive-only、DataCenter/AppPage 模型读取迁内核 active、`DataRegistrationPanel` 注册读取契约迁移（非 archive legacy load 消费方清零）。
- **未完成**：固定实例未重启/重建（仍运行旧版本，需用户批准后 `dev:restart`/生产发布）；CI 四门待账单恢复；完整 `npm run test:db` 仍有基线既有/本地环境失败；`/mirror`、`/modeling/local-sources` 等无 UI 旧路由与旧写 410 路由待一个发布周期后删除；link-existing 多来源/绑定冲突/身份重复拒绝分支、relation/semantic 候选、AI 工具影响消费者范围、archive 长期读取方案、生产回滚/归档演练未完成；`--apply` 未实现需用户批准。
- **生产发布（2026-11-06，手动绕过 CI）**：`main@a2b0ea96` 已推送并部署到腾讯云（上一版 `6bf19bbe…`）；因 CI 账单停摆且用户明确跳过 CI，经既有受限 SSH 接收器手动发布，回执 `success`；公网 `release.json` revision 一致，官网/登录/网站 200、未登录工作台 401。详见 [发布记录](../verification/2026-11-06-tencent-production-deploy.md)。CI 未参与本次发布，数据库迁移已执行且应用回滚不会自动回退迁移。
- 证据入口：[Phase 1](../development/2026-11-05-ontology-consolidation-phase1.md)、[Phase 2](../development/2026-11-06-ontology-consolidation-phase2.md)、[Phase 3](../development/2026-11-06-ontology-consolidation-phase3.md)、[Phase 4](../development/2026-11-06-ontology-consolidation-phase4.md)、[浏览器 E2E](../verification/2026-11-06-ontology-consolidation-e2e/report.md)。

## 遗留风险

1. CI 浏览器门禁未全绿，生产发布工作流因此不会自动放行。本次为绕过门禁的直接发布；GitHub 部署密钥已补齐，但需 CI 转绿后工作流才会自动发布。
2. 生产主机到 `registry-1.docker.io` 的 manifest/referrers 接口不可达；MinIO 镜像按已验证 digest（`sha256:9535594…`）在本机导出、校验 sha256 后 `docker load` 导入，compose 以固定 release tag 引用。重建主机时需重新导入该镜像。
3. 语义对象读取本地 p95 约 4.2 s（并发 5）；生产需要复测并决定缓存/预处理。
4. 生产没有真实嵌入模型与 ANN；本地验收已用 MiniLM + HNSW 验证链路。发布脚本已能按主机私密文件注入嵌入配置并在迁移后建索引，但本次未提供嵌入输入。
5. 生产 Neo4j Community 只有冷备份，恢复窗口等于停写时长。
6. 对象存储单机卷，无跨区复制与生命周期策略。
7. 统一身份的三处旧排序键需要数据迁移。
8. 生产数据库已向前迁移；回滚到 `b8458d44` 时旧版验收探针不建共享工作区根，会因 `workspaces_shared_root_fk` 失败。当前应向前修复，不轻易回滚。
9. GitHub Actions 因私有仓库账单停摆，PR CI 目前 0 步失败。**2026-11-05 经用户授权，在账单恢复前合并了本地全量验证通过的 PR #22（R2c）与 #23（可观测性）**；合并后 main 上复跑 backend 391 tests / 374 pass（17 个既有环境守卫失败）、真实 PG 增量 17/17、metrics 12/12、frontend 567/567、宿主 568 pass。main CI 需在账单恢复后重跑确认。

## 回滚方式

- 应用：`gh workflow run tencent-deploy.yml -f operation=rollback`（恢复 `previous`，保留数据库）。
- 数据库：发布前 `pg_dumpall` 备份在 `/srv/metaontoos/backups/pre-<sha>.sql`；按运行手册还原。
- 内核：单工作区切回 PG 前先 `restoreSnapshotFromKernel()`（I3 演练已证明不恢复会读到冻结模型）。
- 对象存储：对象级 `mc mirror` 备份/还原；Neo4j 冷拷贝回滚。

## 运维交接

- [生产运行手册](2026-11-02-production-runbook.md)：拓扑、发布、回滚、备份、冒烟、故障处理、凭据轮换、容量基线。
- [P0 清单](../superpowers/plans/2026-11-03-data-center-production-p0.md)：环境字段、权威矩阵、密钥证书、迁移窗口、P2–P5 验收。
- [语义服务契约](../api/2026-10-30-semantic-service-contract.md)：外部调用边界、路径查询、错误码、限额。
- 迭代计划：I0–I8 与目标模式 1–19 轮的改动、证据与边界。
