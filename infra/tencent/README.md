# 腾讯云部署

现有北京轻量服务器独立运行 MetaOntoOS。应用版本位于 `/srv/metaontoos/releases/<完整SHA>`，`current` 与 `previous` 指向已验证版本；数据库、初始化令牌、加密凭据与个人 dsh 状态保存在 `shared` 或独立 Docker 数据卷，禁止提交到 GitHub。

## 自动发布

PR 继续执行 CI。main 的同一提交 CI 成功后，`Tencent Deploy` 验证来源仓库、push 事件、当前 main、最新一次同 SHA CI，再传输仅包含 git 对象的归档。SSH 固定命令接收器校验摘要、SHA、路径、类型和大小，互斥运行发布。PR 不读取环境密钥。

GitHub Environment `tencent` 仅允许 main；secret `TENCENT_SSH_KEY`；variables `TENCENT_SSH_HOST`、`TENCENT_SSH_USER`、`TENCENT_SSH_KNOWN_HOSTS`、`TENCENT_PUBLIC_URL`。只保存部署专用私钥；数据库密码、Auth service_role、模型凭据不进入 GitHub。安装公钥会创建持久部署权限，须获得该具体权限授权。

环境和服务器完成配置后，才将仓库 variable `TENCENT_DEPLOY_ENABLED` 设置为 `true`；之前部署任务保持关闭。专用 SSH 用户为 `metaontoos-ci`。发布在上传前再次核对当前 main，上传期间 main 仍可能前进；已传输的归档与部署收据始终绑定其完整 SHA，新 main 由下一次成功 CI 发布。

发布由服务器锁串行处理；仅明确未创建任务的 busy 回执允许等待后重试，且再次验证 main/CI。未知上传结果只允许查询状态，不能重复执行。回滚后再次发布已经执行过的旧 SHA 会明确拒绝，需产生新的 main 提交；不可用历史成功收据宣称当前运行该版本。

## 首次配置

在服务器以经过核对的源码运行 `sudo bash infra/tencent/bootstrap.sh https://你的域名`。固定 Node24.22.0 使用官方归档和固定 SHA256。Compose 只启用当前业务需要的 Supabase PostgreSQL 与 Auth，其余 Supabase 服务待业务需要时添加；数据库、Auth、NestJS 和 dsh 网关仅绑定 loopback。公网 nginx 使用有效证书，保留同源认证与 Secure cookie。SMTP 恢复邮件尚未配置。

`bootstrap.sh` 不停止旧站、不添加 SSH 公钥。单独运行 `install_ci.py` 安装受限接收器与公钥，再由 GitHub 发布。首次管理员为 `admin@MetaOntoOS.com`，由本人通过登录页设置密码；初始化令牌来自 `shared/bootstrap.json`，只在受信任会话中使用，不写入日志、截图或验收报告。

公网开放前应将域名解析到服务器、完成适用的域名备案、安装证书，并核对443防火墙规则。证书取得后重跑 `install_runtime.py`，才开启公网 HTTP 跳转与 HTTPS；无证书时只开启127.0.0.1:9080测试入口。不要绕过浏览器证书警告。

## 验收与恢复

每次部署先构建正式官网、工作台及隔离个人 dsh 镜像，再备份独立 PostgreSQL。事务迁移记录文件摘要，拒绝已执行脚本变更和未知的新迁移。切换后校验官网、账号配置、匿名拒绝、跨域拒绝、应用数据库非特权角色、事务写入读回和跨工作区 RLS。结果保存为 `state/verification-<SHA>.json`。`/_metaontoos/release.json` 必须与成功CI、服务环境和完整SHA一致；该路径只在验收成功后更新。

手工工作流 `operation=rollback` 恢复上一应用、保留现有数据库并重新验证。失败发布恢复先前应用；首次发布失败会保留现场并报告失败。不会自动回滚数据库，不声称已验证完整灾备。迁移若不向后兼容，需先评估备份恢复；禁止全局 prune、`down -v` 或删除数据卷。

旧 MetaPlatform 的清理需先核对具体容器、数据卷与部署目录，保留可恢复备份，再停止旧服务、停用其自动部署。永久删除另行确认。新建环境的管理员尚未初始化时，部署验证只证明账号服务和安全边界；本人初始化后还需完成真实登录、业务保存/刷新读回和个人工作台验收。

官方依据：[Supabase 自托管配置](https://github.com/supabase/supabase/blob/master/docker/docker-compose.yml)、[Node24 官方校验清单](https://nodejs.org/dist/v24.22.0/SHASUMS256.txt)。版本固定；升级需重新验证。
