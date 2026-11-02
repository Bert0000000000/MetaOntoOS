# 腾讯云部署

现有北京轻量服务器独立运行 MetaOntoOS。应用版本位于 `/srv/metaontoos/releases/<完整SHA>`，`current` 与 `previous` 指向已验证版本；数据库、初始化令牌、加密凭据与个人 dsh 状态保存在 `shared` 或独立 Docker 数据卷，禁止提交到 GitHub。

## 自动发布

PR 继续执行 CI。main 的同一提交 CI 成功后，`Tencent Deploy` 验证来源仓库、push 事件、当前 main、最新一次同 SHA CI，再传输仅包含 git 对象的归档。SSH 固定命令接收器校验摘要、SHA、路径、类型和大小，互斥运行发布。PR 不读取环境密钥。

GitHub Environment `tencent` 仅允许 main；secret `TENCENT_SSH_KEY`；variables `TENCENT_SSH_HOST`、`TENCENT_SSH_USER`、`TENCENT_SSH_KNOWN_HOSTS`、`TENCENT_PUBLIC_URL`。只保存部署专用私钥；数据库密码、Auth service_role、模型凭据不进入 GitHub。安装公钥会创建持久部署权限，须获得该具体权限授权。

环境和服务器完成配置后，才将仓库 variable `TENCENT_DEPLOY_ENABLED` 设置为 `true`；之前部署任务保持关闭。专用 SSH 用户为 `metaontoos-ci`。发布在上传前再次核对当前 main，上传期间 main 仍可能前进；已传输的归档与部署收据始终绑定其完整 SHA，新 main 由下一次成功 CI 发布。

发布由服务器锁串行处理；仅明确未创建任务的 busy 回执允许等待后重试，且再次验证 main/CI。未知上传结果只允许查询状态，不能重复执行。回滚后再次发布已经执行过的旧 SHA 会明确拒绝，需产生新的 main 提交；不可用历史成功收据宣称当前运行该版本。

## 首次配置

在服务器以经过核对的源码运行 `sudo bash infra/tencent/bootstrap.sh https://你的域名`。固定 Node24.22.0 使用官方归档和固定 SHA256。Compose 启用 Supabase PostgreSQL、Auth 与专用 Neo4j；数据库、Auth、Neo4j、NestJS 和 dsh 网关仅绑定 loopback。公网 nginx 使用有效证书，保留同源认证与 Secure cookie。SMTP 恢复邮件尚未配置。

`bootstrap.sh` 不停止旧站、不添加 SSH 公钥。单独运行 `install_ci.py` 安装受限接收器与公钥，再由 GitHub 发布。首次管理员为 `admin@MetaOntoOS.com`，由本人通过登录页设置密码；初始化令牌来自 `shared/bootstrap.json`，只在受信任会话中使用，不写入日志、截图或验收报告。

公网开放前应将域名解析到服务器、完成适用的域名备案、安装证书，并核对443防火墙规则。证书取得后重跑 `install_runtime.py`，才开启公网 HTTP 跳转与 HTTPS；无证书时只开启127.0.0.1:9080测试入口。不要绕过浏览器证书警告。

## 验收与恢复

每次部署先构建正式官网、工作台及隔离个人 dsh 镜像，再备份独立 PostgreSQL。事务迁移记录文件摘要，拒绝已执行脚本变更和未知的新迁移。切换后校验官网、账号配置、匿名拒绝、跨域拒绝、应用数据库非特权角色、事务写入读回和跨工作区 RLS。结果保存为 `state/verification-<SHA>.json`。`/_metaontoos/release.json` 必须与成功CI、服务环境和完整SHA一致；该路径只在验收成功后更新。

手工工作流 `operation=rollback` 恢复上一应用、保留现有数据库并重新验证。失败发布恢复先前应用；首次发布失败会保留现场并报告失败。不会自动回滚数据库，不声称已验证完整灾备。迁移若不向后兼容，需先评估备份恢复；禁止全局 prune、`down -v` 或删除数据卷。

旧 MetaPlatform 的清理需先核对具体容器、数据卷与部署目录，保留可恢复备份，再停止旧服务、停用其自动部署。永久删除另行确认。新建环境的管理员尚未初始化时，部署验证只证明账号服务和安全边界；本人初始化后还需完成真实登录、业务保存/刷新读回和个人工作台验收。

官方依据：[Supabase 自托管配置](https://github.com/supabase/supabase/blob/master/docker/docker-compose.yml)、[Node24 官方校验清单](https://nodejs.org/dist/v24.22.0/SHASUMS256.txt)。版本固定；升级需重新验证。

## 云端数据中心升级

正常发布会显式升级旧部署，无需重跑或修改 `cloud_config.py` 的旧凭证集合。首次生成的 `shared/ontology-state.json` 与 `shared/ontology.env` 为 0600 私密文件，密码只生成一次；仅缺少派生 env 时可从现有 state 恢复。原 PostgreSQL、Auth、apiToken、vaultKey 和工作区保持不变。禁止复制 Windows 本地配置、模型或样例事实。新命名空间为 `metaontoos_cloud`，工作区仍为 `cloud-platform`。

新增服务为 `metaontoos-ontology-1`，只发布 `127.0.0.1:56643 → 7474`；镜像固定为 Neo4j 2026.10.0 及 Compose 中的仓库摘要。资源上限为 1.5 CPU、1536 MiB，堆初始/最大 256/384 MiB，page cache 128 MiB；数据与日志分别保存在 `metaontoos_ontology_data`、`metaontoos_ontology_logs`。外来标签、端口占用、不一致的身份/凭证、已激活后消失或替换的资源都会拒绝，不能自动重建空库冒充恢复。

发布顺序为：检查私密配置与资源 → 启动现有 db/auth → 备份 PostgreSQL → 事务执行摘要跟踪的所有迁移（包括 `0017_data_mapping.sql`）→ 启动专用图服务 → 校验镜像、资源、持久卷与认证查询 → 备份原 backend config → 保存资源身份收据 → 原子加入 `ontologyKernel` → 切换应用并验证。旧迁移摘要不重新基线。冷 JVM 就绪按单调时钟等待最多 240 秒；每次认证查询超时不超过 15 秒及剩余预算，重试间隔不超过 2 秒及剩余预算。快速拒绝连接不会提前耗尽等待窗口；HTTP 200/202 必须无错误且返回 `[[1]]` 才算就绪。

运维可在受信任的完整 SHA 源码下检查 `sudo python3 infra/tencent/ontology_cloud.py verify`。独立检查或排障启动 Compose 时必须同时传入 `--env-file /srv/metaontoos/shared/infrastructure.env --env-file /srv/metaontoos/shared/ontology.env`；不要输出 env 或 state。配置备份位于 `shared/ontology-backups/`，资源收据位于 `shared/ontology-receipt.json`，均保持私密。升级失败保留这些文件与已有卷，排查后重试同一受控流程；缺少 state、资源身份变化或原配置并发变化需人工核对备份，不能删除文件强行重建。

切换前后都会验证图服务；切换后还验证映射表存在、强制 RLS、应用角色读取/插入及 status 列更新权限，以及匿名访问语义状态、映射上下文、模型目录和模型详情均为 401。部署收据中的 `ontologyAuthenticatedRead` 与 `mappingStorageReady` 是基础设施读取门禁；仍需真实账号完成数据中心 ready、模型、映射保存/刷新与重启后读回验收。回滚只恢复上一应用与其镜像，不撤销新表、图配置或图卷，不运行 reset、`down -v` 或 prune。

本地回归：`python -m unittest discover -s infra/tencent/tests -v`（Linux 运行全部测试；Windows 可设置 `METAONTOOS_TEST_BASH` 为 Git Bash 执行 shell 流程，POSIX 权限与 flock worker 测试仍需 Linux）。外部 Docker、图查询与数据库通过注入隔离，测试不运行真实容器或远程操作。

API 服务沿用云端已验证的 `npm start` / TSX CLI 启动方式。生成的 systemd 单元将 tsconfig 绑定到 `current` 解析后的完整 SHA 目录；启动包装器以该实际目录作为 cwd，并传播停止信号、启动错误和非零退出码。服务进程组由 systemd 一起停止。发布脚本与单元 PATH 显式包含系统管理命令目录，避免依赖旧主机的命令软链接。个人 dsh 镜像构建显式传入受限的腾讯 Debian 镜像选项，不再依赖未跟踪的 Dockerfile 修改。

## 对象存储

生产主机原先没有对象存储，而 `0030_drop_original_column.sql` 之后原件只能放在对象存储。发布栈新增一个只绑定 loopback 的 MinIO 服务（`127.0.0.1:59000`，数据在 `metaontoos_storage_data` 卷），凭据由 `cloud_config.py --ensure-storage` 一次性生成并写入 `shared/infrastructure.env` 与 `backend-config.json`；该命令对已存在的主机只补字段，不重新生成其他凭据。

发布顺序（`release.sh` 已实现）：

1. `cloud_config.py --ensure-storage`：补 `objectStorage`（S3/MinIO 后端）与访问密钥；
2. `cloud_config.py --ensure-embedding`：在有 `shared/embedding.env` 或 `METAONTOOS_EMBEDDING_*` 环境变量时写入 `embedding`，无输入则原样保留；
3. 启动 `db auth storage`，运行 `storage_bucket.mjs` 建桶并做一次写入/读回校验；
4. 备份 PostgreSQL；
5. 两阶段迁移：在 `requiresOriginalBackfill` 标记的迁移前暂停，`originals_backfill.mjs` 把仍留在 `recognition_attachments.original` 的字节上传到 `{workspace}/{sha256}`，读回校验 sha256，再写 `storage_key` 与登记行，回填完成后继续执行剩余迁移；
6. 迁移后运行 `ensure:knowledge-ann`（`ensure-knowledge-ann.ts`），按已配置模型幂等创建 HNSW；未配置嵌入时明确跳过；
7. 启动 Neo4j，切换应用并验证。

对象存储的备份与还原是对象级的：

```
docker exec <storage-container> mc alias set local http://127.0.0.1:9000 "$STORAGE_ACCESS_KEY" "$STORAGE_SECRET_KEY"
docker exec <storage-container> mc mirror --overwrite local/originals /tmp/originals-backup
docker cp <storage-container>:/tmp/originals-backup ./originals-backup
```

还原到新实例：新建一个空桶，`mc mirror --overwrite /tmp/originals-backup local/originals`，再逐对象读回校验。2026-11-02 本地演练：100 个对象备份到新实例后 **100/100** 读回且 sha256 一致。Neo4j 用冷拷贝（停容器、复制数据卷、启动新实例）演练，节点计数一致。

## 嵌入模型（发布时注入）

嵌入提供方是配置，不是代码。`backend-config.json` 的 `embedding` 块由发布脚本按主机私密输入写入，API key 不进入仓库，也不出现在发布日志或回执里。

- 权威输入：`/srv/metaontoos/shared/embedding.env`（root 属主、0600），格式见 [`embedding.env.example`](embedding.env.example)。缺失该文件时也可用 `METAONTOOS_EMBEDDING_*` 环境变量手工发布；同名键以私密文件为准。
- 字段：`ORIGIN`、`API_KEY`、`MODEL`、`DIMENSION`、`METRIC`（默认 `cosine`）必填；`PROVIDER`（`openai` 默认 / `dashscope`）与 `PATH` 可选。任何一项缺失或非法都让发布失败，不静默关闭嵌入；完全没有输入时保留既有配置。
- 写入是原子的 0600 替换，并保留属主；写入前把原 `backend-config.json` 按内容摘要备份到 `shared/embedding-backups/`。
- 迁移完成后运行 `ensure-knowledge-ann`：索引名含维度/度量，部分索引谓词含模型；只有现有索引的维度、度量、模型谓词都与当前配置一致才复用，否则先 `DROP INDEX CONCURRENTLY` 再 `CREATE INDEX CONCURRENTLY`（不阻塞嵌入式写入；失败留下的 invalid 索引下次自动重建）。旧维度的索引只报告不删除。未配置嵌入时打印 `EMBEDDING_NOT_CONFIGURED` 并跳过。
- 切换后 `verify.mjs` 在已配置嵌入时核对对应索引存在，且定义（维度、度量、模型谓词）与当前配置一致；缺失或不一致则验收失败并回滚应用。
- 轮换：修改 `embedding.env` 后重新发布。只换 API key 会原地重写；换模型或维度会新建索引，旧索引需人工清理（不自动删除）。
- 尚未在生产执行过本条流程：生产嵌入模型与生产 ANN 仍待配置与实测。
