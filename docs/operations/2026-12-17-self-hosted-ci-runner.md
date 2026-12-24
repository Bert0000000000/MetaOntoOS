# 2026-12-17 自托管 CI/CD Runner（腾讯云轻量）

## 背景

GitHub 账户的托管 Runner 计费额度用尽后，CI 任务的步骤全部被跳过，部署工作流也无法继续消耗托管分钟数。为恢复 `main` 的必要检查和既有腾讯云发布链路，全部工作流改用仓库级自托管 Runner。

## 运行位置与边界

Runner 安装在生产轻量服务器 `192.144.136.178`（北京，4 vCPU / 16 GiB / 180 GiB）上的**独立特权容器**中，自带内部 Docker Engine。该机器同时运行 `metaontoos-api`、`metaontoos-web` 与生产数据服务，因此必须保留以下边界：

- 不向 CI 挂载宿主 `/var/run/docker.sock`、生产目录、宿主 SSH 密钥或 Docker 凭据。
- 工作流沿用 `127.0.0.1:56422` 创建一次性 PostgreSQL 服务容器；该回环地址属于 Runner 容器自己的网络命名空间，不会连接到宿主上的生产 PostgreSQL。
- Runner 容器外层限制为 3 CPU、10 GiB 内存、4096 PID，CPU 权重 512、IO 权重 200；内部 Docker 日志按 10 MiB × 3 轮转，宿主 Docker 日志同样轮转。
- Runner 状态、工作区、内部镜像与缓存全部位于独立 14 GiB ext4 稀疏映像（宿主路径 `/opt/metaontoos-ci-runner/data.img`），由 systemd 在启动 Runner 前挂到 `/opt/metaontoos-ci-runner/data`。
- 镜像内置 Node.js 24（实测 v24.24.0 / npm 11.21.3）、Python 3.12、Git、Buildx 与 Docker Compose；内部 Docker 使用腾讯云内网镜像源及备用加速。Runner 版本固定在 2.339.1，并带官方 SHA256 校验。
- 内部 Docker 使用 `cgroupfs`；外层容器的 cgroup 没有向内层委派 memory/io 控制器，因此**内层禁用 `--memory`、`--cpus` 等单容器资源参数**（会报 `cannot enter cgroupv2 ... invalid state/threaded mode`）。CI 进程总资源由外层 3 CPU / 10 GiB / 4096 PID 聚合限制；不要为了单容器限额去掉外层限制。
- 这是容器级隔离，不是 VM 级强隔离；特权容器仍与宿主共享内核。仓库为私有仓库，不应向不受信任的 fork/外部贡献者开放该 Runner。不要在这台 Runner 上运行来源不明的 PR 代码或第三方自托管 Action。

## 工作流约定

全部 job 使用标签 `[self-hosted, linux, x64, metaontoos-ci]`。Runner 的固定自定义标签为 `metaontoos-ci,metaontoos-isolated,tencent-cloud`，名称 `metaontoos-tencent-1`。只注册一个实例、一次执行一个 job；`ci.yml` 内部各 job 由 GitHub 排队，避免在同一台 16 GiB 生产机上并发多个数据库/浏览器套件。

部署工作流仍由仓库变量 `TENCENT_DEPLOY_ENABLED`、`tencent` environment 评审规则、`main` 精确提交与同一 SHA 的成功 CI 共同约束。迁移 Runner 不改变发布策略；`TENCENT_DEPLOY_ENABLED=false` 时仅验证 CI，不触发生产发布。

## CI 证据归档（2026-12-24 起）

GitHub 托管 artifact 存储对私有仓库有独立配额（免费 500MB），配额耗尽时 `actions/upload-artifact` 会直接让已通过测试的 job 失败，且删除旧产物后计量重算滞后。全部 job 已在本机 Runner 执行，证据不再上传 GitHub，改由 `.github/ci/archive-evidence.mjs` 归档到 Runner 持久卷：

- 位置：`$HOME/ci-evidence/<owner>__<repo>/runs/<runId>-<attempt>/`（Runner 内 `HOME=/data/home`，位于 14 GiB `/data` 持久卷）；每次归档生成 `<name>.tar.gz` 与 `<name>.manifest.json`（sha256、字节数、创建/过期时间、来源运行）。可用 `METAONTOOS_CI_EVIDENCE_ROOT` 覆盖根目录。
- 覆盖：`ci.yml` 的 `frontend-build`、`browser-<suite>`、`browser-platform`；`tencent-deploy.yml` 与 `tencent-manual-deploy.yml` 的安全回执。`if-no-files-found` 保留 `error`/`warn` 语义。
- 保留：默认按清单 `expiresAt` 清理过期运行（浏览器/构建 7 天，部署回执 30 天），并按总字节预算（默认 1 GiB，`METAONTOOS_CI_EVIDENCE_MAX_BYTES` 可调）从最旧运行开始淘汰；当前运行即使超预算也不删除，只告警。
- 查看：在 Runner 容器内 `ls /data/home/ci-evidence/<owner>__<repo>/runs/`，或把 `.tar.gz` 拷出后 `tar -tzf` 查看；`manifest.json` 的 `sha256` 可用于校验完整性。
- 不再使用的 `actions/upload-artifact` 引用已从三个工作流移除；若以后回到 GitHub 托管 Runner，需要恢复托管上传或自行挂载持久卷。

## 运维

```bash
# 状态
sudo systemctl status metaontoos-ci-runner
sudo docker ps --filter name=metaontoos-ci-runner
sudo docker logs --tail 100 metaontoos-ci-runner
sudo docker exec metaontoos-ci-runner docker info
df -h /opt/metaontoos-ci-runner/data

# 启停（只影响隔离 Runner，不影响宿主业务服务）
sudo systemctl stop metaontoos-ci-runner
sudo systemctl start metaontoos-ci-runner

# 仓库侧状态（需要 gh 管理员登录）
gh api repos/Bert0000000000/MetaOntoOS/actions/runners \
  --jq '.runners[] | {name,status,busy,labels:[.labels[].name]}'
```

内部 Docker 镜像/缓存占满数据卷时，先确认 Runner 空闲，再在容器内清理无用镜像、容器、卷与构建缓存：`sudo docker exec metaontoos-ci-runner docker system df`。不要删除宿主生产容器、卷或 `/srv/metaontoos` 的发布目录来给 CI 腾空间。

安装、注册与重建脚本统一保存在仓库 `infra/ci-runner/`；服务器安装目录为 `/opt/metaontoos-ci-runner/src`。重建镜像前先确认 Runner 空闲。容器入口会先向 `Runner.Listener` 发 TERM 让 GitHub 释放会话，再停内部 Docker；若旧容器被强杀后重建时报 `A session for this runner already exists`，等待旧会话释放，或停止服务、删除数据卷内 `runner/.runner` 与 `runner/.credentials*` 后用新的一次性注册令牌重新注册。

## 故障与回退

- Runner 离线：先看宿主 `systemctl status` 与容器 `docker logs`，确认外层容器和内部 `dockerd` 是否启动；再检查 GitHub 仓库 Runner 是否仍为 `online`。不要直接在生产宿主安装第二个 Runner 规避端口冲突。
- 境内直连 GitHub 首次 clone 可能只有几十 KB/s：Runner 的 git 配置为 HTTP/1.1、低速 60 秒即失败，工作区对象缓存保留在数据卷中供后续任务复用；不要并发触发多个任务。全部六类 CI job 仍由 GitHub 串行排队。
- 停止使用自托管：在 GitHub 仓库 Settings → Actions → Runners 移除 `metaontoos-tencent-1`，执行 `sudo systemctl disable --now metaontoos-ci-runner`，再移除容器；确认没有 job 后再处理数据卷。
- 回退工作流：将各 workflow 的 `runs-on` 恢复为 `ubuntu-24.04` 即可回到 GitHub 托管 Runner（前提是账户额度/账单已恢复）。CI 脚本、端口与发布规则不因本次迁移改变；自托管标签为 `[self-hosted, linux, x64, metaontoos-ci]`。
- 安装材料与隔离设计保存在仓库 `infra/ci-runner/README.md`（服务器副本 `/opt/metaontoos-ci-runner/src/README.md`）；本文件与工作流变更配套维护。

## 首次生产发布（2026-12-17）

`main` 已与 `chore/self-hosted-ci` 整合，并由原 `environment: tencent` 受限控制器通道将生产从 `c1c616da` 升级到 `75e971960309dc880a9e97987903cc12f9806e20`。发布回执、只读前后基线和公开版本验证见 `verification/tencent-release-20261217/` 与 `docs/development/2026-12-17-tencent-production-release.md`。

境内 Runner 直连 GitHub 全量 clone/fetch 会长时间停滞。应急手动发布工作流因此从 GitHub API 获取与提交 SHA、bundle 摘要绑定的精确源码归档，分片并发下载后在 Runner 内校验；临时预发布资产与传输缓存不得进入部署输入，使用后删除。该路径仍在 `tencent` environment 内执行，不向 Runner 暴露生产 SSH 私钥或 Docker socket。

本次使用应急手动发布，自动 `workflow_run` 发布因仓库变量 `TENCENT_DEPLOY_ENABLED=false` 被跳过；状态记录必须保留这一区别。仓库变量保持 `false`、不送生产密钥进普通 CI：这台 Runner 与生产同机，只有发布 job 在受保护 environment 评审后才可拿部署凭据。
