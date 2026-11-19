# 数据中心生产运行手册

日期：2026-11-02。适用：腾讯云生产主机 `192.144.136.178`（nginx + systemd + Docker Compose）。
发布入口：[`.github/workflows/tencent-deploy.yml`](../../.github/workflows/tencent-deploy.yml)；构建顺序见 [`infra/tencent/release.sh`](../../infra/tencent/release.sh)。

## 1 拓扑

| 组件 | 形态 | 位置 |
| --- | --- | --- |
| 官网与工作台 | 静态构建 + Node 网关，systemd | `/srv/metaontoos/current`，`127.0.0.1:9080` |
| 业务 API | NestJS/Fastify，systemd | `127.0.0.1:3104`，配置 `/srv/metaontoos/shared/backend-config.json` |
| PostgreSQL / Auth | Docker Compose | `127.0.0.1:56422` / `56421` |
| Neo4j | Docker Compose | `127.0.0.1:56643` |
| 对象存储（MinIO） | Docker Compose | `127.0.0.1:59000`，卷 `metaontoos_storage_data` |
| TLS | Let's Encrypt，SAN 为 IP `192.144.136.178` | nginx `:443` |

所有数据服务只绑定 loopback；公网只暴露 nginx。发布控制器为受限 SSH 命令（`metaontoos-ci`），只接受
`release SHA SHA256`、`status SHA`、`rollback`。

## 2 发布

1. `main` 上 CI 通过（workflow-validation、source、prototype-browser、platform-browser、quality-gate 五门全绿）。
2. 把仓库变量 `TENCENT_DEPLOY_ENABLED` 设为 `true`。
3. 手动触发：`gh workflow run tencent-deploy.yml -f operation=deploy`。
4. 工作流会：核对当前 main 与同 SHA 的成功 CI → 只打包已提交对象 → 走受限 SSH 控制器 → 服务器上依次执行
   `cloud_config --ensure-storage` → `cloud_config --ensure-embedding`（存在 `shared/embedding.env` 时读取）→
   `ontology_cloud prepare` → 启动 db/auth/storage → 建桶并校验 → `pg_dumpall` 备份 → 两阶段迁移（0030 前回填原件）→
   `ensure:knowledge-ann` → 启动 Neo4j → 切换 `current` → 重启 API/网关 → `verify.mjs`（已配置嵌入时核对 ANN）→
   写入 `state/current-release.json`。
5. 发布完成后工作流检查公网 `/_metaontoos/release.json` 与 HTML；`TENCENT_PUBLIC_URL=https://192.144.136.178`。
6. 发布结束把 `TENCENT_DEPLOY_ENABLED` 设回 `false`，避免下次 CI 自动发布。

**失败语义：** 迁移在事务内执行；0030 在仍有未外置原件时拒绝执行。切换前失败不会改动 `current`；
切换后验证失败会自动切回 `previous`（应用回滚，不自动回滚数据库）。

**2026-11-03 首次生产发布：** 目标 `54142d4d`，经受限 SSH 控制器直接发布（CI 门禁因浏览器任务失败未放行，按用户要求绕过；GitHub 部署密钥已补齐）。回执 `success`，`/_metaontoos/release.json` 与之一致。发布中发现并修复三个问题：`/metrics` 在账户体系下被身份守卫误拦、验收探针未先建共享工作区根、未填关系基数被误判。MinIO 镜像因主机到 Docker Hub 不通，改为本机按已验证 digest 导出、`docker load` 导入。

**2026-11-04 第二次生产发布：** 目标 `23988f5a`（main CI 首次全绿，run `41761405746`）。
- GitHub 工作流首次尝试失败：bundle **158 MB**，GitHub runner → 腾讯主机上传超过 `ci_client.py` 的 `UPLOAD_TIMEOUT=900s`，报 `transport_or_poll_timeout_no_resubmission`；控制器 `status` 返回 `unknown` 且 `started.json` 不存在，确认未创建任务，可安全重试。
- 改为**本机直连受限控制器**上传（31 秒），服务端 `release.sh` 运行约 139 秒：`release_status=success`、`revision=23988f5a`、`previous_revision=54142d4d`、`exit_code=0`。
- 生产验证：`/_metaontoos/release.json` = `23988f5a…`，官网 `/` 200、`/login` 200，`python infra/tencent/ci_client.py --verify-public` 通过，服务端 `verify.mjs` 随成功回执通过。
- `UPLOAD_TIMEOUT` 已提高到 3600s；bundle 体积主要来自入库的历史验收截图（约 150 MB），后续需治理。

**2026-11-04 第三次生产发布：** 目标 `6bf19bbe`（R2a 连接器能力矩阵 + PostgreSQL 只读连接器，与 R2b 数据库来源工作台）。main CI run `41782628330` 全绿后，仍走**本机直连受限控制器**：bundle 166,247,687 B / `sha256 de9fac25…`，上传约 31 秒、服务端 `release.sh` 约 92 秒，回执 `release_status=success`、`previous_revision=23988f5a`、`exit_code=0`。生产验证：`/_metaontoos/release.json` = `6bf19bbe…`、官网 `/` 200、`/login` 200、`ci_client.py --verify-public` 通过。



## 3 回滚

```
gh workflow run tencent-deploy.yml -f operation=rollback
```

- 只恢复上一个已验证应用与 `previous` 指针，保留现有数据库。
- 数据库迁移**不会**自动回退。若迁移不向后兼容，先评估并用 `pre-<sha>.sql` 恢复（见 §4）。
- 回滚后再次发布同一个旧 SHA 会被拒绝；需要新的 main 提交。
- 当前生产数据库已前移；回滚到 `b8458d44` 会在验收探针撞 `workspaces_shared_root_fk` 而失败。当前策略是向前修复，不轻易回滚。

### 3.1 本体中心模型回滚（Phase 4，2026-11-06）

本体中心收敛后，模型定义回滚不再是应用回滚的附带效果，按层级执行：

1. **退役/只读层（R1）**：`legacyModeling.mode` 缺省已为 `retired`（Phase 4）。只读归档仍可通过 `#ontology-archive` 查看；旧写 API 返回 410。需要临时恢复旧写入时，仅在隔离/回滚窗口显式配置 `{mode:'writable'}`，**不要**在生产缺省配置里长期保留。
2. **模型版本回滚（R2）**：用内核 `activateModel` 把 active 指回上一已发布版本（不产生新修订、幂等；需要 `model:publish` 权限与当前 active 修订作 `expectedRevision`）。回滚后消费者（数据中心/应用中心/图表）读取旧 active；发布前影响摘要（`POST /api/data/impact/model`）应显示 breaking 清单。
3. **PG 快照回滚（R3）**：仅在确实要切回 PostgreSQL 权威时，先运行 `ontologyRepository.restoreSnapshotFromKernel()` 用内核 active 重建 PG 快照与 `model_history`（幂等），再切换读模式；不恢复会读到冻结的旧模型。
4. **演练**：`backend/tests/ontology-rollback-drill.test.ts` 是 R1/R2/R3 的可复跑隔离证据（需一次性库 + 隔离 namespace，禁止固定实例），本地等价运行 5/5 通过；生产演练需备份窗口与用户批准。
5. **边界**：R3 恢复的是当前 active 模型，不重建历史 release 快照；历史以只读归档与导出清单为准。

## 4 备份与恢复

| 权威 | 备份 | 位置 |
| --- | --- | --- |
| PostgreSQL | 每次发布前 `pg_dumpall` | `/srv/metaontoos/backups/pre-<sha>.sql` |
| Neo4j | 停写冷拷贝数据卷（Community 无在线备份） | 发布外单独执行 |
| 对象存储 | `mc mirror` 桶到备份目录 | 发布外单独执行 |

**PostgreSQL 还原演练：**

```
docker compose ... exec -T db createdb -U postgres restore_probe
docker compose ... exec -T db pg_restore -U postgres -d restore_probe --no-owner --no-privileges < pre-<sha>.sql
# 对比 17 张关键表行数后删除 restore_probe
```

**Neo4j 还原演练：** 停 `ontology` 容器 → 复制 `metaontoos_ontology_data` 卷 → 用同一镜像在新的卷上启动 →
用认证查询比对节点计数 → 删除临时实例。

**对象存储还原演练：** `mc mirror --overwrite local/originals /tmp/originals-backup` → 导出 →
在新 MinIO 实例建桶后 `mc mirror` 回去 → 逐对象读回并校验 sha256。

2026-11-02 本地等价演练：对象 100/100、PostgreSQL 17 张表行数一致、Neo4j 5,618 实体 / 96 派生节点一致。

**旧建模只读归档（Phase 4）：**

```
# 只读导出（不写固定库；默认输出 .local/archive/<workspace>/，不入库）
npx tsx backend/scripts/export-legacy-ontology-archive.ts --out=.local/archive
# 只读校验：文件 sha256/表行数与 digest/源快照 digest/内核 active digest
npx tsx backend/scripts/verify-legacy-ontology-archive.ts <manifest>
```

- 导出覆盖 `metaontoos_ontology` 14 张表（workspaces、model_history、drafts、draft_history、objects、model_sync_intents、recognition_* 元数据等）；识别附件 `original` 字节**只导出 object reference（sha256）**，解析行 `recognition_data_rows` 仅保留元数据边界，恢复附件/解析行需另行从对象存储/数据接入侧确认。
- 归档为本地私有产物（`.local` 不入库）；生产导出/恢复需用户批准、备份窗口与脱敏检查。

## 5 冒烟检查

```
curl -s https://192.144.136.178/_metaontoos/release.json   # revision 必须等于发布 SHA
curl -s -o /dev/null -w '%{http_code}\n' https://192.144.136.178/          # 200
curl -s -o /dev/null -w '%{http_code}\n' https://192.144.136.178/login     # 200
curl -s http://127.0.0.1:3104/metrics -H "Authorization: Bearer <apiToken>"  # 200 text/plain，有计数
```

`verify.mjs` 还会核对：未知身份被拒、跨域登录被拒、应用数据库角色无高权限、工作区 RLS、数据中心的
映射与语义表可读写。

## 6 故障处理

| 症状 | 先看 | 处理 |
| --- | --- | --- |
| 发布卡在 `ensure-embedding` | `state/logs/<sha>.log` 的错误行、`shared/embedding.env` 属主与权限 | 错误只报变量名不报值；补齐必填字段并确认 root/0600 后重新发布 |
| 发布卡在 `prepare_data` | `state/logs/<sha>.log` | 迁移校验和不一致 → 不要重基线；基础设施镜像拉取超时会自动重试 3 次，仍失败则检查服务器到 `registry-1.docker.io` 的连通性/镜像加速器，并用**新提交**重新发布（同一 SHA 不能重复发布） |
| 0030 拒绝执行 | 备份与 `recognition_attachments.storage_key` | 说明仍有原件未外置；不要手工删列，先运行回填 |
| API 启动失败 | `journalctl -u metaontoos-api` | 配置属主是否为 ubuntu、对象存储配置是否有效 |
| 登录 5xx | `metaontoos-auth` 容器、`/auth/v1/health` | 重启 auth；检查 DB 连接 |
| 语义服务 503 | `ontology` 容器、`/db/neo4j/query/v2` | 冷 JVM 就绪最多 240 秒；证书/口令变化需 `ontology_cloud verify` |
| 上传 503 | `metaontoos-storage-1`、桶是否存在 | `node infra/tencent/storage_bucket.mjs` |
| 证书到期 | `openssl s_client -connect 192.144.136.178:443` | 续期后重跑 `install_runtime.py` |

### 告警响应

指标清单、阈值依据与逐条响应步骤见[可观测性与告警](2026-11-02-observability-alerts.md)；规则在 `ops/prometheus/metaontoos-alerts.yml`。

1. **先确认是告警还是抓取问题。** Prometheus Target 页面看 `metaontoos-api` 是否 `UP`；`up==0` 时先查 API 进程与令牌文件，不要先动业务数据。
2. **按组分流：**
   - `metaontoos-availability`：`/health` 失败 → 本文件“故障处理”表；5xx/延迟 → API 日志、数据库/Neo4j/对象存储与最近发布。
   - `metaontoos-data`：进入运行中心核对失败运行与 `error.code`；阻断漂移不得直接忽略，按漂移报告的 `reasons` 修正来源或基线。
   - `metaontoos-auth`：先核对宿主令牌与抓取端凭据是否同步；排除凭据问题后再按来源地址排查暴力尝试。
3. **保留证据。** 处理前保存相关运行记录、日志时间窗与告警截图；指标是单进程内存态，重启会清零。
4. **回滚仍以应用回滚为准**（见第 3 节），告警本身不触发数据库回滚。

**状态：** 上述规则已在本地代码与测试中具备，生产尚未接入 Prometheus/Alertmanager，也没有生产告警触发记录。

## 7 凭据与轮换

- `shared/backend-config.json`、`infrastructure.env`、`ontology.env`、`database-admin.json` 均为 0600，属主 ubuntu。
- `shared/embedding.env` 为 0600、属主 root；它只保存 `METAONTOOS_EMBEDDING_*`，发布时写入 API 配置，仓库仅保留 `infra/tencent/embedding.env.example`。
- 对象存储凭据由 `cloud_config.py --ensure-storage` 生成一次；轮换需同步改 `infrastructure.env` 与 `backend-config.json` 后重启 storage 与 API。
- 嵌入 API key 轮换：改 `embedding.env` 后重新发布；发布会在写配置前备份旧 `backend-config.json`（`shared/embedding-backups/`），只换 key 不重建索引。
- 宿主令牌（`apiToken`）是外部调用的唯一边界；轮换后需同步更新抓取端与宿主。
- 不提交任何 `shared/` 内容到版本库。

## 8 已知限制

- 生产尚未配置嵌入模型：`/api/knowledge/similar` 仍返回 `422 EMBEDDING_NOT_CONFIGURED`。发布脚本已支持从 `shared/embedding.env` 注入配置并在迁移后幂等建 HNSW、在验收时核对索引，但**尚未在生产执行**；本地验收用的 `tools/local-embedding`（MiniLM 384/余弦）不是生产选型。
- Neo4j Community 只有冷备份；恢复窗口等于停写时长。
- 生产主机到 `registry-1.docker.io` 的 manifest/referrers 接口不可达；MinIO 镜像以已验证 digest（`sha256:9535594…`）的同一镜像在本机导出、校验 sha256 后 `docker load` 导入，compose 以固定 release tag 引用。重建主机时需重新导入该镜像。
- 对象存储为单机卷，没有跨区复制与生命周期策略。
- 指标是单进程内存态，`/metrics` 需要宿主令牌；本地代码已具备 HTTP/数据运行 histogram 与 `ops/prometheus/` 告警规则，但**生产尚未接入 Prometheus/Alertmanager**，也没有生产告警实际触发的证据。
- 真实业务数据 UAT 与外部消费方演练尚未完成。

## 9 容量与负载（2026-11-02，本地等价环境）

本机固定实例（Windows + Docker Desktop，单 API 进程，PostgreSQL/Neo4j 同机），并发 8（语义对象并发 5）：

| 路径 | 请求 | 吞吐 | p50 | p95 | p99 | 状态 |
| --- | --- | --- | --- | --- | --- | --- |
| `GET /api/data/operations` | 200 | 9.6 rps | 833 ms | 1075 ms | 1223 ms | 200×200 |
| `GET /api/data/governance` | 200 | 9.7 rps | 825 ms | 1116 ms | 1166 ms | 200×200 |
| `GET /api/data/service-calls` | 200 | 9.6 rps | 841 ms | 1093 ms | 1149 ms | 200×200 |
| `POST /api/knowledge/combined` | 200 | 8.7 rps | 909 ms | 1035 ms | 1048 ms | 200×200 |
| `GET /metrics` | 200 | 12.6 rps | 608 ms | 749 ms | 781 ms | 200×200 |
| `GET /api/data/semantic/objects` | 50 | 3.7 rps | 933 ms | 4232 ms | 4490 ms | 200×50 |

**结论与限制：**

- 这是本地单进程、同机数据库的结果，不是生产容量承诺；生产要以目标机器与真实数据量重跑。
- 每个数据请求都会在 PG 事务内获取共享授权快照并做会话校验，固定开销明显；语义对象还要走一次图查询，尾延迟更高。
- 语义读取有每分钟 120 次的调用方限流；上表语义对象只发了 50 次，未触发 429。
- 若生产目标高于 ~10 rps/实例，需要先做连接池、缓存授权快照与分页查询优化，再谈扩容。

## 10 本地嵌入验收服务（仅本地）

`tools/local-embedding/server.mjs` 监听 `127.0.0.1:5901`，提供 OpenAI 兼容 `/v1/embeddings`，
使用真实 MiniLM（384 维/余弦）。它只用于本地验收，不是生产组件。生产按 `shared/embedding.env` 注入模型后，
发布脚本会自动运行 `ensure:knowledge-ann` 建对应维度的 HNSW 索引；手工补建用
`npm run ensure:knowledge-ann --prefix backend`。停止该服务会让本地
`/api/knowledge/similar` 返回提供方失败（503），组合检索仍保留词形结果。

## 11 发布包可复现验证（本地，2026-11-02）

用 `infra/tencent/bundle.py` 对完整提交 `65b51c3f596113032e5e1829f05a250efef7c29e` 连续构建两次：

```
2a8d7cc4d3023933275feba4c164aeb9eb81b578939dd43d830cd76a9d879763  a.tar.gz
2a8d7cc4d3023933275feba4c164aeb9eb81b578939dd43d830cd76a9d879763  b.tar.gz
```

两次字节级一致，共 3298 个文件，包含 `0034_columnar_snapshots.sql`、`src/data/columnar.ts` 与列式快照 UI。这证明发布包只由已提交对象生成且可复现；它不等于生产部署已完成。
