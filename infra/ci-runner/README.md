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
4. 配置只读部署密钥（必需）：`sudo bash /home/ubuntu/metaontoos-ci-runner-build/setup-github-ssh.sh` 会在持久卷内生成专用 ed25519 密钥并固定 `ssh.github.com:443` 的主机密钥，打印公钥。把公钥以 **read-only deploy key** 添加到仓库：
   ```bash
   gh api -X POST repos/Bert0000000000/MetaOntoOS/keys \
     -f title='metaontoos-tencent-runner-readonly' -F read_only=true \
     -f key="$(sudo docker exec metaontoos-ci-runner cat /data/home/.ssh/github_ci_ed25519.pub)"
   sudo systemctl restart metaontoos-ci-runner
   ```
   入口脚本检测到该密钥后，会把 git 的 `https://github.com/` 重写到 `ssh://git@ssh.github.com:443/`，并固定该密钥和 `known_hosts`。因此 `actions/checkout` 通过 SSH 拉取私有仓库，不依赖容易卡住的 GitHub HTTPS 智能协议，也不使用宿主机的任何 SSH 密钥。若重建了数据卷，需要重新生成并登记密钥。
5. 查看状态：`sudo docker logs --tail 80 metaontoos-ci-runner`；`gh api repos/Bert0000000000/MetaOntoOS/actions/runners --jq '.runners[] | {name,status,labels:[.labels[].name]}'`。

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

Runner 容器内为 git 设置了 `http.version=HTTP/1.1`，**不设置低速超时**；但私有仓库的实际拉取走只读部署密钥的 SSH-over-443（见上）。实测直连 GitHub HTTPS 会无限卡在 `git-remote-https`，SSH 通道则可在数秒内完成 checkout。工作树和 git 对象缓存位于数据卷内，后续任务复用缓存；仍建议不要并发触发多个任务，因为只有一个 Runner 且外层资源上限固定。checkout 使用窄化的 blobless sparse-checkout 以避免下载数百 MiB 的历史截图和记录；但原型回归会直接读取其中固化的夹具，所以工作流显式保留了 `docs/prototypes/verification/application/load-dom.json` 与 `docs/prototypes/verification/workbench/**`（例如 `workbench/round-34/report.json`）。调整 sparse 规则时必须保留这些文件，否则会出现 `ENOENT` 假失败。不要把规则放宽为 `!**/verification/` 后一揽子排除：实测完整 checkout 在当前跨境链路上仅约 20 KiB/s，不能作为日常方案。

每次任务开始时 Runner 会清空 `_work/_actions`。为避免每个 job 都从 `codeload.github.com` 重新下载 Action（本机实测单个动作可卡住数分钟），镜像在持久卷 `/data/action-archive-cache` 中预置了仓库锁定的动作归档，入口脚本将其设置为 `ACTIONS_RUNNER_ACTION_ARCHIVE_CACHE`。目录布局为 `<owner>_<repo>/<完整提交SHA>.tar.gz`，当前包含 `actions_checkout`、`actions_setup-node`、`actions_upload-artifact` 三个；三个归档的全部文件均与 GitHub 官方 Git tree 的 blob SHA 逐一核对一致。工作流以后升级 Action 到新 SHA 时需把新归档放入该缓存（缓存未命中仍会自动回退下载，只是可能很慢），并保持工作流中的完整 SHA 与缓存文件名一致。该目录应对 Runner 作业只读，仅由管理员更新。

自托管工作流**不使用 `actions/setup-node` 的 `cache: npm`**：实测 `Browser (prototype-ai)` 的测试和证据上传全部成功后，卡在 setup-node 的 `cache-save` 后置步骤（向 GitHub Actions Cache 服务上传 npm 缓存）；移除后 job 才能正常收尾。缺失的 npm 包由下述境内镜像直接安装。

动作下载与工具链一样容易受跨境网络影响：`actionlint` 1.7.12（校验和固定）已预装到 Runner 镜像的 `/usr/local/bin/actionlint`，`workflow-validation` 优先使用它；`PIP_INDEX_URL`、`NPM_CONFIG_REGISTRY`、`PLAYWRIGHT_DOWNLOAD_HOST` 已分别指向境内可达的清华 PyPI、npmmirror 与 npmmirror 的 Playwright 二进制镜像，依赖版本和完整性仍由仓库的 requirements、`package-lock.json` 与 Playwright 校验和约束。`node_modules`、pip 临时目录和 Playwright 浏览器未跨任务持久缓存时仍会从这些镜像重新下载。内层 Docker 的镜像拉取使用腾讯云内网镜像源及备用公共加速源。重建镜像时可用 `RUNNER_DOWNLOAD_URL` / `ACTIONLINT_DOWNLOAD_URL` 指向本机回环临时 HTTP 缓存文件，Docker 构建仍会强制校验官方 SHA256。

重建镜像前确认 Runner 空闲。停止时入口脚本会先向 `Runner.Listener` 发 TERM 让 GitHub 释放会话，再停内层 Docker；如果旧容器被强杀导致 `A session for this runner already exists`，等旧会话过期，或停止服务后删除数据卷中的 `runner/.runner`、`runner/.credentials`、`runner/.credentials_rsaparams` 再用新 token 注册，`--replace` 会替换同名 Runner。

移除 Runner 时先在仓库 Settings → Actions → Runners 移除 `metaontoos-tencent-1`，再执行 `sudo systemctl disable --now metaontoos-ci-runner`、`sudo docker rm metaontoos-ci-runner`；如确认不再需要其缓存，再卸载并删除 `/opt/metaontoos-ci-runner/data.img`。不要删除宿主上的生产容器或数据卷。

## 验证记录（2026-12-17）

- 在分支 `chore/self-hosted-ci` 的 `470ffdb5` 上，自托管 Runner 实跑 [run 49994198271](https://github.com/Bert0000000000/MetaOntoOS/actions/runs/49994198271)，确认能够通过 SSH 检出、启动内层 PostgreSQL 17 + pgvector、运行前端/后端测试与 Playwright、上传证据；对外没有开放 CI 的数据库端口，宿主生产容器在全程保持运行。
- 已通过：`Merge quality gate`、`Workflow validation`、`Browser (prototype-application)`、`Browser (prototype-data-shared)`、`Browser (prototype-ontology)`、`Browser (prototype-ai)`。
- 仍需业务侧处理：`Source tests and builds` 的后端类型检查和 661 项普通测试通过（651 pass / 10 skipped），但真库套件 242 项中 6 项失败（232 pass / 4 skipped），集中在图表语义契约、手工绑定读取、只读账号权限、受控查询、当前操作者字段范围、平台状态原子更新/RLS 等断言；`Browser (website and official dsh)` 在官网嵌入路由、工作台“新建本体”入口、会话输入区、设置接口超时及星图粒子命中测试上失败。汇总 job `CI` 因上述真实失败按规则转红；这些失败不是 Runner 启动或夹具缺失。
- 分支同时修正了两处基础设施适配：后端一个测试文件中的类型收窄使 `typecheck` 通过；工作流 checkout 保留原型回归直接读取的历史夹具（见上），其余验证目录仍不下载。

## 验证记录（2026-12-18）

- `02de5287` 的 [run 50188830090](https://github.com/Bert0000000000/MetaOntoOS/actions/runs/50188830090) 中 Source tests and builds、六个原型/官网浏览器检查、质量门禁与工作流校验已通过，只有 `Browser (website and official dsh)` 的个人运行时原生验收失败。artifact `report.json` 记录：隔离 Docker 的 `run` 退出 125，native 容器停在 `state=created, ExitCode=128`，随后清理成功；这与上面的内层 `cgroupfs` 无法应用单容器 cgroup 限额一致。
- 修复没有删除生产环境的资源限制，而是把选择显式化：个人运行时池默认仍传 `--cpus=1 --memory=1g --memory-swap=1g --pids-limit=128`；只有验收脚本在 `CI=true` 且工作流显式设置 `METAONTOOS_PERSONAL_RUNTIME_RESOURCE_LIMITS=parent-aggregate` 时省略这四个参数，仍保留只读根文件系统、capability 清空、no-new-privileges、独立卷/网络与私网监听。`report.json` 写入 `resourceLimits` 以便区分验证口径。本地池回归 23/23 与个人运行时关联网关/服务测试 64/64 通过；`parent-aggregate` 只验证外层的 3 CPU / 10 GiB / 4096 PID 聚合边界，不声明测得了单运行时限额，后者仍由默认生产路径与本地回归覆盖。新 CI 的嵌套 Docker 实际结果以对应新 run 的 artifact 为准。
- 后续 `50264974178` 又暴露基础设施空间耗尽：平台 job 在依赖构建阶段报 `/data/runner/_diag/... No space left on device`，日志上传 404，Runner 随后离线。宿主只读检查确认 `/opt/metaontoos-ci-runner/data.img` 的 14 GiB ext4 已满，内部有 81 个卷（其中大量前序 job 留下的匿名卷）和构建缓存；收尾只清 dangling 镜像不清已停容器持有的匿名卷，且 ext4 内删除不自动归还稀疏文件的宿主块。处理：停止维护窗口内临时启动隔离维护容器，只对**内层** daemon 执行 `docker system prune -a --volumes -f`（回收 9.313 GiB），随后在宿主执行 `fstrim` 归还 9.4 GiB；宿主生产容器始终运行，未动生产镜像/卷。`.github/ci/reclaim-runner-disk.sh` 已补上逐 job 清理 container/volume/network/image/builder 及 `fstrim`，经理性回归与真实新 run 的回收日志验证后再关闭缺陷。
