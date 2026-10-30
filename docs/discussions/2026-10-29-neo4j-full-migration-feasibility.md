# Neo4j 整体迁移可行性评估

日期：2026-10-29。状态：**评估结论，不是决定，也不改变任何现有实现。**

评估对象：把平台底层存储整体换成图数据库（Neo4j），即让图库承担当前 PostgreSQL 的全部职责。

结论先行：**不做整体迁移。** 技术上不是"绝对不可能"，但在这个代码库里它是季度级重写，并且会丢掉三样现有系统依赖的能力。真正值得推进的是把图存储的开头打开、限定在本体域——这条路已经写好了代码、验收过两次，只差配置。

## 1 现状事实

先摆事实，以下都可以直接在仓库里核对。

### 1.1 当前实际运行的是 PostgreSQL

`infra/tencent/compose.yml` 里 `db` 服务是 `supabase/postgres:17.6.1.136`，`auth` 服务是 `supabase/gotrue:v2.196.0`。后端所有持久化走 drizzle + postgres.js，没有任何一处业务代码直连其他数据库。

`backend/.local/runtime-config.json`（本地开发，端口 3106）里只有 `databaseUrl`、`apiToken` 等字段，**没有 `ontologyKernel` 段**。按 `backend/src/ontology-kernel/platform-service.ts:29`，未配置时语义内核接口直接返回 503 `SEMANTIC_UNCONFIGURED`。

**但云端不是未配置。** `infra/tencent/ontology_cloud.py:239-261` 在发布流程里先备份原 `backend-config.json`，再用原子替换写入 `ontologyKernel`（namespace `metaontoos_cloud`、origin `http://127.0.0.1:56643`）。所以腾讯云实例的语义服务是接通的，本地开发配置没有接。图存储的"开关"分两处看：云端已开，本地未开。

### 1.2 规模

| 项目 | 数量 |
| --- | --- |
| PostgreSQL schema | 7（ontology / shared / identity / ai / personal_ai / data / application） |
| 迁移文件 | 19 |
| 表 | 约 43 |
| 启用 RLS 的表 | 19 个迁移文件全部启用（`ENABLE` + `FORCE`），用 `FOREACH` 循环覆盖到 schema 下每一张表 |
| 已实现的 Neo4j 适配 | `backend/src/ontology-kernel/neo4j/store.ts` 一个文件，覆盖模型、对象、关系、历史 |

### 1.3 图存储现状

ADR 0017 定的是「本体权威存储用 Neo4j + 平台语义内核」，职责划分写得很清楚：类型、属性、关系角色、语义约束、对象身份、平台确认的关系进图；账号、凭据、审批、账本、原始解析行、接口快照、文件留在关系库和对象存储。这条链已经在两个隔离环境验收过（`docs/verification/2026-10-23-neo4j-kernel`、`2026-10-25-neo4j-platform-entry`）。

## 2 硬阻塞

这三条不是"成本高"，是"按现在的架构做不到"。

### 2.1 认证服务只认 PostgreSQL

GoTrue 通过 `GOTRUE_DB_DRIVER: postgres` 和 `GOTRUE_DB_DATABASE_URL: postgres://...@db:5432/postgres` 工作，没有图数据库后端。`backend/src/identity/provider.ts` 是它的 HTTP 客户端，打的是 `/auth/v1/`。

要移除 PostgreSQL，就得先换掉 GoTrue。可选的是自研认证、Keycloak、Auth0 之类，无论选哪个，都要重新实现：口令校验、会话签发与撤销、刷新令牌、每个请求的身份校验，以及现有 `metaontoos_identity.sessions` 那套 cookie digest + envelope 加密（`shared/vault.ts` 的封套加密）。

这不是"顺手改一下"，是平台安全边界重建。

### 2.2 两类数据不是图的形态

**表格事实。** `metaontoos_ontology.recognition_data_rows` 的结构是 `(workspace_id, dataset_id, sheet, row_index, original_row, values jsonb)`，`values` 是整行的列值数组。这是典型的行×列明细，要分页、要计数、要按列聚合。放进图里会变成每行一个节点、每列一个属性，`count(*)`、`order by`、`skip/limit` 全部退化为节点扫描。图擅长的是"从一个实体走到另一个实体"，不是"把一张表翻到第 5000 页"。

**二进制原件。** `metaontoos_ontology.recognition_attachments.original` 是 `bytea`，上限 8 MiB。图库不是放原始文件的地方，这块无论如何要挪到对象存储，跟"用不用图"无关。

### 2.3 多租户隔离靠数据库，不靠应用

这是最容易低估的一条。19 个迁移里几乎每张表都是：

```sql
ALTER TABLE ... ENABLE ROW LEVEL SECURITY;
ALTER TABLE ... FORCE ROW LEVEL SECURITY;
CREATE POLICY workspace_scope ... USING (workspace_id = current_setting('metaontoos.workspace_id', true) ...)
```

每个事务开头 `set_config('metaontoos.workspace_id', ...)`，之后所有查询自动被限制在当前工作区。**隔离由数据库执行，应用就算写漏了 `where workspace_id = ...` 也读不到别人的数据。**

这一层之外还有权限清单：每个迁移结尾都是 `REVOKE ALL ON ALL TABLES IN SCHEMA ... FROM app` 再逐表 `GRANT SELECT,INSERT,UPDATE`，`recognition_attachments` 这类原件表只给 `SELECT,INSERT`，连运行角色都不能改。**隔离和最小权限都是数据库层的事实，不是应用层的约定。**

Neo4j Community 没有 RLS，也没有 RBAC 和细粒度数据库授权（`docs/superpowers/specs/2026-10-21-data-center-database-design.md:75` 已经写明这一点）。换成图库，等于把"数据库保证"降级为"每个 Cypher 都记得加 workspace 谓词"——而这种约定在几十个读写入口上是守不住的。

### 2.4 许可与运维

Neo4j Community 是 GPLv3，单实例，没有在线备份、没有集群、没有细粒度授权。当主库用意味着要么接受单点 + 冷备份，要么买企业版。现网这个容器的规格是 384m heap、128m pagecache、1.5 CPU——当语义服务够用，当主库远远不够。

## 3 工作量

如果强行推进，需要动的是：

| 工作项 | 说明 |
| --- | --- |
| 重写仓储层 | `backend/src` 下 ontology、data、data-mapping、ai、personal-ai、application、identity、shared、recognition 全部数据访问 |
| 重建隔离 | 用服务层谓词替代覆盖全部表的 RLS 与逐表 GRANT 清单，并为每个查询写测试证明隔离成立 |
| 替换认证 | GoTrue 换实现，会话与凭据链路重做 |
| 重建迁移体系 | 19 个 SQL 迁移换成图 schema 与索引管理 |
| 迁移数据 | 43 张表的数据搬迁 + 一致性核对，含 JSONB 聚合快照的重新建模 |
| 重建备份恢复 | 从 `pg_dump` 语义换成 Neo4j 的备份方式（Community 无在线备份） |
| 重跑验收 | `tools/` 下五个验收工具链（g0、g1、model、mapping、platform）和前端测试全部需要重做基线 |

这是季度为单位的工作量，期间平台不能正常迭代。而且它换来的收益并不明确——因为大部分表存的本来就是 JSONB 聚合快照（`workspaces.snapshot`、`shared.workspaces.state`、`ai.runs.record`、`personal_ai.configs.state`），这类数据放进图库并不会变快，只是换了个地方存文档。

## 4 支持迁移的因素

公平地说，有几件事确实降低了迁移难度，不该漏掉：

- **前端不直连数据库。** `frontend/packages/workbench/src` 里没有任何 `@supabase/*` 或 `createClient` 调用，全部经后端 HTTP。所以迁移只需要改一层，不是前后端同时改。
- **内核适配器已存在。** Neo4j 的模型/对象/关系读写已经实现并验收，不是从零开始。
- **实例关系已经是图结构。** `recognition_object_instances` + `recognition_instance_links`（`from_key_hash` / `to_key_hash` / `relation_id`）本质就是"节点 + 边 + 关系类型"，这是迁移到图最自然的一块。
- **架构文档早有预案。** `technology-stack.md` §8 把图数据库列为"按需引入"，触发条件是"实际多跳路径、影响分析等查询成为主要负载，PostgreSQL 方案经验证不足"。

## 5 路径比较

| 方案 | 内容 | 判断 |
| --- | --- | --- |
| 整体迁移 Neo4j | 图库承担全部存储 | 不采纳。认证、行式事实、RLS 三条硬阻塞，收益不抵成本 |
| 打开本体域的图存储 | 配好 `ontologyKernel`，本体域走 Neo4j，PG 继续管认证、交易、明细 | **建议采纳**。代码和验收都在，风险最小 |
| PG + Apache AGE | 在同一个 PostgreSQL 里用扩展支持 openCypher，单库单备份单事务 | 值得做探针。生态和性能不如原生 Neo4j，但省掉双库协调 |
| 只把派生索引做成图投影 | `object_instances` / `instance_links` 迁成可重建图投影，权威行仍在 PG | 中期方向。符合 ADR 0017 的"权威与派生分开" |

注意最后一条与 ADR 0017 的关系：ADR 里已经说了 Neo4j 存"统一对象身份、来源身份映射、平台确认关系及关系历史"，而 `recognition_*` 那三张表是"从不可变解析行派生的索引"。这两者边界清楚，不冲突。

## 6 建议路线

**阶段一（现在可做，一周内）：** 在 `runtime-config.json` 加 `ontologyKernel` 段，指向现网 Neo4j，跑通语义服务的健康检查与真实读写。这一步就能验证"图存储到底能带来什么"，成本几乎为零，且完全可回退（删掉配置即恢复 503）。

**阶段二（按需）：** 把派生实例索引投影到图，PG 保留权威行与运行依据。观察多跳查询的实际延迟和运维负担。

**阶段三（需重新评审）：** 只有当多跳路径、影响分析成为主要负载，且有实测数据证明 PG 方案不足时，才按 `data-center-database-design.md` §3.2 提到的"将来单独评审具体对象的权威归属"逐域讨论。**默认不迁移全部数据。**

### 进入阶段三的门槛

建议先把门槛量化，不达标就不推进：

1. 阶段二的图投影已稳定运行，且有连续的真实查询负载数据。
2. 多跳查询（≥3 跳）占读请求的显著比例，且 p95 延迟在全量数据规模下超过目标值。
3. 认证替代方案已完成独立验证，会话与凭据链路有对等测试覆盖。
4. 租户隔离有可执行的证明方式（不是"记得加谓词"，而是查询构造器级别强制）。
5. 备份恢复在目标数据规模下演练通过，RPO/RTO 达到平台要求。

五条全部满足才谈整体迁移。现在一条都不满足。

## 7 未验证事项

这份评估基于代码与文档静态核对，以下没有验证，需要时另行实测：

- Neo4j 在真实数据规模（百万级对象、千万级关系）下的查询与写入表现。
- 把 RLS 换成查询构造器强制谓词后，性能损失是否可接受。
- Neo4j 企业版的许可成本与采购条件。
- Apache AGE 的扩展维护状态、备份兼容性和性能。

## 8 参考

- [ADR 0017：采用 Neo4j 承载本体权威存储](../adr/0017-neo4j-ontology-authority.md)
- [目标架构：本体优先的数据库设计 §3.2 备选与选择](../superpowers/specs/2026-10-21-ontology-first-database-design.md)
- [数据中心数据库设计 §3.2/§3.3](../superpowers/specs/2026-10-21-data-center-database-design.md)
- [技术栈 §8 按需引入的组件](../architecture/technology-stack.md)
- [Neo4j 内核验收](../verification/2026-10-23-neo4j-kernel/README.md)
- [Neo4j 平台接入验收](../verification/2026-10-25-neo4j-platform-entry/README.md)
