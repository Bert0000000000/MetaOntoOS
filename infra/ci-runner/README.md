# MetaOntoOS 隔离 Runner（腾讯云轻量 · 北京）

这台 4C/16G/180G 的主机同时承载生产。不要把宿主 Docker socket 或宿主目录交给 CI，也不要把 CI 的 PostgreSQL 端口暴露到宿主机（生产数据库已占用 `127.0.0.1:56422`）。

## 隔离边界

- 单独一个特权容器运行**内部 Docker Engine** 和 GitHub Actions Runner；不挂载 `/var/run/docker.sock`、`/srv/metaontoos` 或宿主 `~/.ssh`。
- CI 的 `services.postgres` 发布到**容器网络命名空间内**的 `127.0.0.1:56422`，与宿主机生产数据库互不相通。
- 外层限额：3 CPU、10 GiB 内存（预留 8 GiB）、4096 PID、CPU 权重 512、IO 权重 200；日志 10 MiB × 3 轮转。
- 持久层为 `/opt/metaontoos-ci-runner/data.img`（14 GiB 稀疏 ext4 文件系统），Runner 工作区、内部镜像、工具缓存都位于其中；宿主根分区不会因为 CI 缓存无限增长。
- 基础镜像自带 Node 24、npm、Python 3.12、Git、Docker Buildx 与 Compose；内层 Docker 使用腾讯云内网及备用镜像加速，宿主 Docker socket 从不挂载。
- 内层 Docker 使用 `cgroupfs`，外层容器的 cgroup 未向内层委派 memory/io 等控制器，因此**内层不要传 `--memory`、`--cpus` 等单容器 cgroup 限额**（会报 `cannot enter cgroupv2 ... invalid state/threaded mode`）。总资源由外层的 3 CPU / 10 GiB / 4096 PID 聚合限制；已验证内层运行 PostgreSQL 17 + pgvector 时生产仍正常服务。
- 这是容器级隔离，不是 VM 级强隔离。仓库是私有的，建议只允许受信任的分支/协作者触发。Runner 标签为 `self-hosted, linux, x64, metaontoos-ci`。

## 安装与注册

1. 将本目录上传到服务器，例如 `/home/ubuntu/metaontoos-ci-runner-build`。
2. `sudo bash /home/ubuntu/metaontoos-ci-runner-build/install.sh`。若服务器直连 GitHub Release 很慢，可通过 `RUNNER_DOWNLOAD_URL` 指定下载镜像，例如 `sudo RUNNER_DOWNLOAD_URL="https://gh-proxy.com/https://github.com/actions/runner/releases/download/v2.339.1/actions-runner-linux-x64-2.339.1.tar.gz" bash /home/ubuntu/metaontoos-ci-runner-build/install.sh`。下载后仍会用 Dockerfile 中固定的官方 SHA256 校验，不匹配则构建失败。
   重复执行安装脚本会重建镜像；若镜像 ID 变化，启动脚本会自动重建 Runner 容器，同时保留数据卷中的注册凭据、git 对象缓存与内部 Docker 镜像。更新镜像前先确认 Runner 空闲，避免打断正在运行的任务。
3. 用仓库管理员令牌生成一次性注册令牌，通过 stdin 交给容器：
   ```bash
   gh api -X POST repos/Bert0000000000/MetaOntoOS/actions/runners/registration-token --jq .token \
     | sudo docker exec -i -e REPO_URL=https://github.com/Bert0000000000/MetaOntoOS \
         -e RUNNER_NAME=metaontoos-tencent-1 \
         -e RUNNER_LABELS=metaontoos-ci,metaontoos-isolated,tencent-cloud \
         metaontoos-ci-runner /usr/local/bin/configure-runner
   ```
4. 查看状态：`sudo docker logs --tail 80 metaontoos-ci-runner`；`gh api repos/Bert0000000000/MetaOntoOS/actions/runners --jq '.runners[] | {name,status,labels:[.labels[].name]}'`。

注册令牌只用于换取 Runner 的持久凭据，不保存于仓库或脚本。Runner 自己的凭据保存在受限数据卷的 `runner/.credentials` 中。

## 日常运维

```bash
sudo systemctl start metaontoos-ci-runner       # 启动（只启动隔离容器）
sudo systemctl stop metaontoos-ci-runner        # 停止 Runner，不影响业务容器
sudo systemctl status metaontoos-ci-runner      # 查看主机服务状态
sudo docker logs --tail 100 metaontoos-ci-runner
sudo docker exec metaontoos-ci-runner docker system df   # 内部镜像与缓存占用
df -h /opt/metaontoos-ci-runner/data           # 数据卷配额使用
```

Runner 容器内为 git 设置了 HTTP/1.1 与低速超时（60 秒低于 1 KB/s 即失败）。首次全新 clone 从境内直连 GitHub 可能只有几十 KB/s；后续任务复用数据卷内的 git 对象缓存，只需增量拉取。若首次 clone 失败，重新运行对应工作流即可，不要并发触发多个任务。

重建镜像前确认 Runner 空闲。停止时入口脚本会先向 `Runner.Listener` 发 TERM 让 GitHub 释放会话，再停内层 Docker；如果旧容器被强杀导致 `A session for this runner already exists`，等旧会话过期，或停止服务后删除数据卷中的 `runner/.runner`、`runner/.credentials`、`runner/.credentials_rsaparams` 再用新 token 注册，`--replace` 会替换同名 Runner。

移除 Runner 时先在仓库 Settings → Actions → Runners 移除 `metaontoos-tencent-1`，再执行 `sudo systemctl disable --now metaontoos-ci-runner`、`sudo docker rm metaontoos-ci-runner`；如确认不再需要其缓存，再卸载并删除 `/opt/metaontoos-ci-runner/data.img`。不要删除宿主上的生产容器或数据卷。
