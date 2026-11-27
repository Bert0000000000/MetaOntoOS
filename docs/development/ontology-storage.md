# 固定本地数据中心存储

`npm run data:setup` 为规范 main 实例准备 Neo4j 和现有 PostgreSQL 的数据映射表。该命令有写入操作，正式运行前维护者应完成运行配置和现有 PostgreSQL 的备份。代码测试不代表实际初始化、服务重启或业务验收完成。

在 `D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology` 的 `main` 分支执行：

```powershell
npm run data:status  # 只读检查；未就绪或检查失败时退出码为 1
npm run data:setup   # 初始化或复用专用资源，补充配置并运行既有迁移
```

命令要求 Windows、可用 Docker、已有 backend 依赖，以及 `development.json` 登记的固定目录、3103/3104 端口和身份。已有 `D:/Hermes/Runtime/MetaOntoOS/development/backend-config.json` 必须使用 `metaontoos_ontology_app` 受限角色和 loopback:56422/postgres；保留其 API 凭据、vaultKey、账号和其他全部配置。已有 Supabase 的标签、运行状态及端口由 `backend/scripts/local-target.mjs` 校验；`backend/.local/migration-admin.json` 必须与该目标实时返回的管理员连接完全一致，应用角色必须无额外角色成员关系或高权限。

| 资源 | 固定值 |
| --- | --- |
| Neo4j 容器 | `metaontoos-local-neo4j` |
| 数据卷 | `metaontoos-local-neo4j-data`，local driver |
| 镜像 | 已缓存 `neo4j:2026.10.0` |
| 已审核镜像 ID | `sha256:c1bd56daac0390992e7c16ac2b722ea37107420ef21420fc442130835a666451` |
| HTTP | `127.0.0.1:57443` → 7474；不发布 Bolt/HTTPS 端口 |
| 数据库 / namespace | `neo4j` / `metaontoos_local` |
| 资源预算 | 1.5 CPU，1536 MiB；heap 初始 256m / 最大 384m，page cache 128m |
| 重启策略 | `unless-stopped` |

当前开发机因 Windows 保留端口占用，实际发布端口为 `127.0.0.1:57443`；以私有 `backend-config.json` 的 `ontologyKernel.origin` 为准，旧文档中的 56643/56896 仅为历史记录。

既有 G0 的 56642 容器和数据不参与此命令。镜像不自动拉取或升级。镜像声明的 `/logs` 可以使用 Docker 自动创建的匿名卷；只接受 `/logs`、volume 类型及匿名名称，保留该卷且不清理。只有上述数据卷能挂载 `/data`，不允许额外 bind mount。

首次初始化先保存随机密码与 owner 标记，再创建带匹配标签的专用卷和容器。私有文件在固定运行目录的 `ontology-storage/`，Windows ACL 仅保留当前用户与 SYSTEM。目录保护只读取和更新 DACL，不改写所有者或审计 SACL，因此可重复处理已有受保护目录；所有者必须是当前用户。`receipt.json` 记录凭据、镜像 ID、owner、卷创建时间和容器完整 ID；不要展示或提交该文件。容器认证通过子进程环境传递，命令参数和公共状态不含密码。Docker 管理员本身仍可读取容器环境。

命令依次验证目标、私有回执及资源指纹，必要时创建并启动专用容器；启动后复查实际端口，使用认证 Query API 执行 `RETURN 1 AS ok`。只有这一检查成功，才备份原配置的完整字节到私有 `backend-config.before-ontology.json`，并原子增加五项 `ontologyKernel` 设置。替换文件在原配置同一目录创建，先复制原 ACL 再写秘密，因此保留原 ACL 的继承语义；其他配置键不变。

最后执行既有 `npm run migrate:data --prefix backend`，该命令按实时核对的目标和既有管理员配置应用 0014–0017 数据/应用/映射迁移。初始化不会自动备份数据库，也不启动或重启 3103/3104；维护者随后按既有 `dev:restart` 流程加载配置，并做持久化读回验收。

重复执行保留相同密码、owner、卷和容器身份。已有资源缺少匹配回执、标签/镜像/预算/端口/卷不符、已有 `ontologyKernel` 指向不同目标或凭据时拒绝继续。已有身份对应的卷或容器消失时也拒绝重建，避免把空存储误认为原数据。命令不删除、重置、prune 或轮换凭据。

`data:status` 分别报告 `target`、`supabase`、`resources`、`configuration`、`graph`、`mapping`。`missing` 表示未配置、资源未运行或表不存在；`error` 表示校验/查询失败；`unchecked` 表示前置检查尚未通过。映射就绪要求表存在、启用并强制 RLS、workspace_scope 策略及应用读/写权限。只有每项都是 `ready` 才返回整体 `ready:true`，不会回退到探针库或仅凭 HTTP 200 判定就绪。

`ontology-storage/command.lock` 使用独占创建，正常失败会释放锁；进程异常退出可能留下锁。先核实回执内 PID、启动时间和系统命令行，确认没有初始化命令仍在运行，再人工移走这一锁文件；不能凭 PID 不存在之外的猜测删除活跃锁。不要移走 `receipt.json`、配置备份或数据卷。Docker 创建结果不明确或 Graph 暂不可用时，修复可用性后重跑，脚本将核对同一回执并恢复后续步骤；Graph 不可用不会写入配置，迁移失败则保留已验证的配置以便重试。任何回执或配置冲突均应先查明，不用删除凭据绕过保护。

```powershell
node --test scripts/tests/ontology-storage*.test.mjs
npm run dev:test
```

上述测试通过临时文件、真实 Windows ACL 与注入的外部接口验证目标拒绝、资源归属、幂等、失败恢复、秘密保护、只读状态和迁移边界，不连接真实 Docker 或数据库。
