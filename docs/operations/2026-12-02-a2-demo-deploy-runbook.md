# MetaOntoOS 腾讯云 A2 演示环境部署手册

| 项 | 内容 |
| --- | --- |
| 日期 | 2026-12-02 |
| 目标 | 在腾讯云**新主机 A2** 交付一套与本地 demo 等价的客户演示环境（HuntianOS 界面 / MetaOntoOS 平台） |
| 代码候选 | `1c546206`（`origin/feat/option-a-demo`，Path B 已落地；旧包 `1039d10d` 仅作兜底） |
| Bundle | `bundle-1c546206.tar.gz`，232,784,526 B（约 222.0 MiB），sha256 `5cb22889827d32257fc3038f07575f2b5e990c3fc2c9c266da8c0c612d26ed72` |
| 镜像 | `sha256:f928415751f6693329d04d3e6d08712093e4fd353b243a39e65c9e3f54a9b8fa`，clientSha `1431e6a35d24b72fe7fcefc43a8c79e4c582c445860a7ae6c2b18b07a9d577f5` |
| 本地基线 | `1c546206`：demo-gate 25/25、seed 宿主会话 dry-run 通过；本手册**未实际开主机、未执行部署** |
| 结论标注 | 「已验证」= 本地/代码核对；「推断」= 依据代码与拓扑；「未验证」= 必须在 A2 实测 |

## 0 结论摘要

1. **2026-12-03 更新：Path B 已落地（`1c546206`），本手册以 Path B 为准。** `METAONTOOS_DEMO_CONFIG`、`METAONTOOS_DEMO_PUBLIC_ORIGIN`、`METAONTOOS_SESSION_COOKIE` 已实现；`webOrigin` 用公网 https，seed/reset/warmup 不再依赖 `/auth/dev-login`。
2. **§3 的“路径 A”降为兜底**，仅当必须部署旧包 `1039d10d` 且不做任何配置改动时使用；新部署一律 Path B，**不要**再用 nginx 重写 Origin（会削弱同源/CSRF 边界）。
3. **§7 的 devLogin 顺序作废**：Path B 下 A2 不启用 `auth.devLogin`；seed/reset/warmup 统一用 `METAONTOOS_SESSION_COOKIE`（管理员真实登录后取得）或身份密码会话。§6.2 的 `webOrigin` 取 `https://demo.<domain>`，nginx 原样传递 Origin。
4. **规格建议 8C16G / 100GB**；4C8G 只有在“串行预热、最多同时 2 个 personal runtime”下可用，5 身份全预热时内存会顶到上限。
5. **不能把“等 CI 绿”排进关键路径**：GitHub Actions 仍因账单起不了 job；部署走本机直传 bundle（222 MB，本机 31 秒可传 158 MB）或 rsync。

## 1 目标拓扑

```text
腾讯云 A2（单独主机，与生产 192.144.136.178 完全隔离）
  公网 443/80  nginx（demo.<domain>，Let's Encrypt）
        └─ 127.0.0.1:3107   demo 网关（start-personal-runtime.mjs）
              └─ 127.0.0.1:3108   demo API（NestJS）
                    ├─ PG        127.0.0.1:56422  （Supabase postgres 容器）
                    ├─ Auth      127.0.0.1:56420 → nginx 内部代理 56421
                    ├─ Neo4j     127.0.0.1:56643  namespace=metaontoos_demo
                    └─ MinIO     127.0.0.1:59000  bucket=metaontoos-demo
  应用目录 /srv/metaontoos-demo/{releases,current,data,shared,backups}
  数据卷：pgdata / storage_data / ontology_data / ontology_logs（独立主机，不共享生产）
```

- 端口沿用本地 demo：3107/3108；基础设施端口沿用生产 Compose：56422/56420/56421/56643/59000。A2 是独立主机，不存在端口冲突。
- 只对公网开放 22（限来源 IP）、80、443；3107/3108 及数据库端口只绑 loopback。

## 2 前置决策与硬门槛

| # | 输入 | 现状 | 不满足的后果 |
| ---: | --- | --- | --- |
| 1 | A2 主机预算（8C16G/100GB 或 4C8G/100GB） | 未批 | 无法开主机 |
| 2 | 域名 + DNS A 记录 | 未定 | 只能 IP:端口，客户演示不可接受 |
| 3 | 大陆主机备案（ICP） | 未确认 | 未备案 80/443 会被拦截；备选香港/新加坡地域或改 IP+端口 |
| 4 | 主机 SSH（新 ed25519 key，不复用生产 key） | 未提供 | 无法部署/排障 |
| 5 | Docker Hub / 腾讯镜像源连通性 | 未验证 | MinIO/Neo4j 拉取失败，需本机 `docker save/load` |
| 6 | 演示日期与品牌 | 未定 | 不影响部署，影响冻结与话术 |

## 3 与本地 demo 栈的差距（必须先处理）

| # | 差距 | 证据 | 路径 A（零代码） | 路径 B（补丁） |
| ---: | --- | --- | --- | --- |
| 1 | `webOrigin` 被固定为 `http://127.0.0.1:3107` | `scripts/demo-config.mjs:47` | nginx 按来源域名重写 Origin；只重写 `https://demo.<domain>`，其余放行让后端 403 | 增加 `METAONTOOS_DEMO_PUBLIC_ORIGIN`，写 `https://demo.<domain>` |
| 2 | seed/reset/warmup 依赖 `/auth/dev-login` | `tools/demo-seed/lib/http-client.mjs:74`、`reset.mjs:172`、`warmup.mjs:35` | 公网未开时完成 seed；之后删除 `auth.devLogin` 并重启，密码登录验证 | 增加“仅本地回环允许 dev-login”的开关或改用密码登录 |
| 3 | 主机配置路径写死 Windows | 提交里的 `demo/demo.json` | 部署时用 host 版 `demo.json` 覆盖 `current/demo/demo.json`（重部署需重放） | `METAONTOOS_DEMO_CONFIG` 指向 `/srv/metaontoos-demo/shared/demo.json` |
| 4 | `demo-login-check.mjs` 未提交 | 主工作树 untracked | 手工拷入 release `scripts/` 或从运维机调用 | 提交进仓库并纳入白名单 |
| 5 | 会话 Cookie 的 Secure 标记取决于 `webOrigin` | `backend/src/app.ts:267` | 路径 A 下 Cookie 无 Secure（仍 HttpOnly/SameSite=Strict），记录为演示可接受风险 | 路径 B 下自动带 Secure |

> 路径 A 是**为 12/07 抢时间**的妥协，不是长期形态。演示结束后应补路径 B 并回归。

## 4 主机初始化（Ubuntu 24.04）

```bash
# 1) 基础
apt-get update && apt-get install -y ca-certificates curl xz-utils nginx certbot python3-pip rsync
timedatectl set-timezone Asia/Shanghai

# 2) Docker Engine + Compose 插件（版本按腾讯云镜像源锁定）
#    安装后确认：
docker --version && docker compose version
usermod -aG docker ubuntu

# 3) Node 24.22.0（与生产同版本，走官方 sha256 校验；国内可换腾讯镜像但必须核对官方摘要）
#    参考 infra/tencent/bootstrap.sh 的下载与 sha256sum 检查

# 4) 目录
install -d -m 755 /srv/metaontoos-demo/{releases,data,state}
install -d -m 700 /srv/metaontoos-demo/{shared,backups}
chown -R ubuntu:ubuntu /srv/metaontoos-demo
```

- 磁盘：100GB 起步；镜像约 8–10GB、构建缓存 5GB、PG/Neo4j/MinIO 数据 3–5GB、备份 10–20GB。
- 防火墙/安全组：22 仅运维 IP；80/443 全开；其余关闭。
- 交换分区：4C8G 时建议 4GB swap 兜底；8C16G 可不开。

## 5 部署包与上传（222 MB）

本机生成（候选已推送，bundle 由本机出）：

```bash
python infra/tencent/bundle.py --sha 1039d10d94eb36699160ce2cbbd60370f542d5b3 \
  --output /tmp/bundle-1039d10d.tar.gz --repository <本地 checkout>
sha256sum /tmp/bundle-1039d10d.tar.gz   # 期望 2682c5…
```

上传（任选其一，**不要**从 GitHub runner 传 222MB）：

```bash
# A. 直传（推荐，本机网络到腾讯云通常 30–90 秒）
rsync -avP --inplace /tmp/bundle-1039d10d.tar.gz ubuntu@<A2_HOST>:/srv/metaontoos-demo/state/
# B. 受限控制器（仅当 A2 已装 install_ci.py 与专用 key）
export TENCENT_SSH_HOST=<A2_HOST> TENCENT_SSH_USER=metaontoos-ci
export TENCENT_SSH_KEY="$(cat <a2-key>)" TENCENT_SSH_KNOWN_HOSTS="$(cat <known_hosts>)"
python infra/tencent/ci_client.py --operation deploy --sha 1039d10d… \
  --bundle /tmp/bundle-1039d10d.tar.gz --receipt /tmp/receipt.json
```

- `ci_client.py` 的 `UPLOAD_TIMEOUT` 已是 3600s；从本机传 222MB 预计 <2 分钟。
- 上传后先在主机 `sha256sum -c`，再解包；失败只允许查询状态，不重复提交。
- 主机解包：

```bash
cd /srv/metaontoos-demo
mkdir -p releases/1039d10d
tar -xzf state/bundle-1039d10d.tar.gz -C releases/1039d10d
ln -sfn releases/1039d10d current
```

## 6 构建与配置

### 6.1 依赖与构建（ubuntu 用户）

```bash
cd /srv/metaontoos-demo/current
npm ci --prefix backend --no-audit --no-fund
npm ci --prefix frontend --no-audit --no-fund
npm ci --prefix integrations/dsh-workbench --no-audit --no-fund
npm run typecheck --prefix frontend
npm run demo:seed:build          # 生成 seed 模板（如需要）
```

官网与工作台客户端（输出到数据目录，不覆盖 release）：

```bash
cd /srv/metaontoos-demo/current
npm run build --prefix frontend   # 产物在 frontend/apps/website/dist
METAONTOOS_PLATFORM_DIR=.local/demo \
  node integrations/dsh-workbench/scripts/build.mjs --platform
```

personal runtime 镜像（tag 必须与网关查找的一致）：

```bash
cd /srv/metaontoos-demo/current
docker build -t metaontoos-personal-dsh:0.2.3-alpha.2 \
  -f integrations/dsh-workbench/personal-runtime/Dockerfile \
  integrations/dsh-workbench/personal-runtime
# 或复用构建脚本（推荐，会写 clientSha 回执）：
METAONTOOS_PERSONAL_CLIENT_FILE=.local/demo/plugin/client.js \
  node integrations/dsh-workbench/scripts/build-personal-runtime.mjs
```

> 腾讯云主机拉 Docker Hub 可能失败；按生产先例，可在本机 `docker save` 后 `docker load`，并用 `docker image inspect` 核对 digest。

### 6.2 主机配置（0600，不进仓库）

`/srv/metaontoos-demo/shared/demo.json`：

```json
{
  "schemaVersion": 1,
  "sourceRoot": "/srv/metaontoos-demo/current",
  "runtimeRoot": "/srv/metaontoos-demo/data",
  "host": "127.0.0.1",
  "platformPort": 3107,
  "apiPort": 3108,
  "platformDirectory": ".local/demo",
  "workspaceId": "demo-ontology",
  "operatorId": "demo-operator",
  "pinSha": "1039d10d94eb36699160ce2cbbd60370f542d5b3"
}
```

`/srv/metaontoos-demo/shared/backend-config.json` 必填字段（值按主机生成，**不要**复制本地口令）：

| 字段 | 值/来源 |
| --- | --- |
| `demo` | `true` |
| `port` / `workspaceId` / `operatorId` | `3108` / `demo-ontology` / `demo-operator` |
| `webOrigin` | 路径 A：`http://127.0.0.1:3107`；路径 B：`https://demo.<domain>` |
| `databaseUrl` | `postgres://metaontoos_ontology_app:<pwd>@127.0.0.1:56422/postgres` |
| `auth.url` | `http://127.0.0.1:56421`（nginx 内部代理到 56420） |
| `auth.bootstrapEmail` | `demo.admin@metaontoos.demo` |
| `auth.devLogin` | seed 期间保留；**公网开放前删除** |
| `ontologyKernel` | `http://127.0.0.1:56643`，`namespace=metaontoos_demo` |
| `objectStorage` | MinIO，`http://127.0.0.1:59000`，`bucket=metaontoos-demo` |

- 复制到 release 供启动器读取：`cp shared/demo.json current/demo/demo.json`（路径 A 必需；重部署后重放）。
- `auth.bootstrapTokenHash` 由一次性 bootstrap token 的 sha256 生成；token 只存 `shared/bootstrap.json`（0600），不进日志/截图。

### 6.3 systemd 与 nginx

两个 unit（示例，环境文件 `/srv/metaontoos-demo/shared/demo.env` 0600，由运维生成）：

```ini
# /etc/systemd/system/metaontoos-demo-api.service
[Unit]
Description=MetaOntoOS demo API
After=network-online.target docker.service
Requires=docker.service
[Service]
User=ubuntu
Group=ubuntu
SupplementaryGroups=docker
WorkingDirectory=/srv/metaontoos-demo/current
EnvironmentFile=/srv/metaontoos-demo/shared/demo.env
ExecStart=/opt/metaontoos-node/bin/node --import tsx backend/src/main.ts
Restart=on-failure
RestartSec=5
UMask=0077
[Install]
WantedBy=multi-user.target
```

```ini
# /etc/systemd/system/metaontoos-demo-web.service
[Unit]
Description=MetaOntoOS demo gateway
After=network-online.target docker.service
Requires=docker.service
[Service]
User=ubuntu
Group=ubuntu
SupplementaryGroups=docker
WorkingDirectory=/srv/metaontoos-demo/current
EnvironmentFile=/srv/metaontoos-demo/shared/demo.env
ExecStart=/opt/metaontoos-node/bin/node integrations/dsh-workbench/scripts/start-personal-runtime.mjs
Restart=on-failure
RestartSec=5
UMask=0077
[Install]
WantedBy=multi-user.target
```

`demo.env` 关键项（secret 只在此文件）：

```text
METAONTOOS_API_CONFIG=/srv/metaontoos-demo/shared/backend-config.json
METAONTOOS_ONTOLOGY_CONFIG=/srv/metaontoos-demo/shared/backend-config.json
METAONTOOS_DSH_PORT=3107
METAONTOOS_PERSONAL_RUNTIME_ROOT=/srv/metaontoos-demo/data/personal-dsh
METAONTOOS_ACTIVE_RUNTIME_FILE=/srv/metaontoos-demo/data/active-runtime.json
METAONTOOS_WEBSITE_ROOT=/srv/metaontoos-demo/data/build/website
METAONTOOS_PLATFORM_DIR=.local/demo
METAONTOOS_RECOGNITION_ORIGIN=http://127.0.0.1:3107
METAONTOOS_RECOGNITION_TOKEN=<由 apiToken 派生，部署时生成>
```

nginx（`/etc/nginx/conf.d/metaontoos-demo.conf`）：

```nginx
map $http_upgrade $demo_connection { default upgrade; "" close; }

# 认证服务内部代理（GoTrue 只监听 56420，后端按 56421 访问）
server {
  listen 127.0.0.1:56421;
  location /auth/v1/ { proxy_pass http://127.0.0.1:56420/; }
}

# 路径 A 的 Origin 重写：只把正式域名换成回环 origin，其他来源原样传递
map $http_origin $demo_origin {
  default $http_origin;
  "https://demo.<domain>" "http://127.0.0.1:3107";
}

server {
  listen 80; server_name demo.<domain>;
  location /.well-known/acme-challenge/ { root /var/lib/letsencrypt; }
  location / { return 308 https://demo.<domain>$request_uri; }
}

server {
  listen 443 ssl; server_name demo.<domain>;
  ssl_certificate     /etc/letsencrypt/live/demo.<domain>/fullchain.pem;
  ssl_certificate_key /etc/letsencrypt/live/demo.<domain>/privkey.pem;
  add_header Strict-Transport-Security "max-age=31536000" always;
  client_max_body_size 32m;

  location / {
    proxy_pass http://127.0.0.1:3107;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header Origin $demo_origin;          # 路径 B 时删掉这一行
    proxy_set_header Cookie $http_cookie;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection $demo_connection;
    proxy_set_header Accept $http_accept;
    proxy_set_header Content-Type $http_content_type;
    proxy_set_header Authorization $http_authorization;
    proxy_set_header X-MetaOntoOS-Account-Match $http_x_metaontoos_account_match;
    proxy_buffering off;
    proxy_read_timeout 1800s;
  }
}
```

> 路径 B：`webOrigin=https://demo.<domain>` 后删除 `proxy_set_header Origin $demo_origin;` 与对应 map，让浏览器 Origin 原样进入后端。

## 7 账号与会话策略（Path B）

Path B 下 A2 **不启用** `auth.devLogin`。seed / reset / warmup 使用宿主会话：管理员先在登录页用密码登录，从浏览器导出 `metaontoos_session` Cookie，通过环境变量传给脚本（只存当前 shell，不写盘、不打印）。

```bash
export METAONTOOS_DEMO_CONFIG=/srv/metaontoos-demo/shared/demo.json
export METAONTOOS_DEMO_PUBLIC_ORIGIN=https://demo.<domain>
export METAONTOOS_SESSION_COOKIE='<管理员会话 Cookie>'   # 仅当前 shell；不进仓库/日志/截图
```

1. 首次管理员初始化走 `/metaontoos-platform/auth/initialize`（一次性 bootstrap token，0600 保存），完成后登录页设置/使用密码；
2. 5 身份由 seed 创建后，用 `scripts/demo-login-check.mjs`（密码模式）验证：
   ```bash
   node scripts/demo-login-check.mjs --credentials /srv/metaontoos-demo/data/seed/identity-credentials.json
   ```
   期望 5/5 通过、principal 正确、不打印口令；
3. 公网开放后再跑一次，确认会话与权限。

> 兜底路径 A（旧包 `1039d10d`）才需要“先开 devLogin 完成 seed、再关闭并重启”的顺序；Path B 不适用，也不要在公网启用 dev-login。

## 8 Seed 与基线断言

```bash
cd /srv/metaontoos-demo/current
# 1) 基线数据（守卫：demo=true / workspaceId=demo-ontology / namespace=metaontoos_demo / bucket=metaontoos-demo / port=3108）
npm run demo:seed -- --confirm-demo-only

# 2) 平台状态 80 行（必须在 proposals --setup 之后，保留 INV-0003/0004）
node tools/demo-seed/proposals.mjs --setup
npm run demo:seed:state

# 3) 只清应用层提案，保留 object_state
node tools/demo-seed/reset.mjs --application-only --execute --confirm=demo-ontology

# 4) 目标提案（pending / succeeded / compensated 各 1）
node tools/demo-seed/proposals.mjs --target --json

# 5) T-15 warmup（P1: INV-0003 22→25，planner 发起，剩余 >30 分钟）
npm run demo:seed:warmup -- --json
```

固定断言（任一不符即 FAIL，不允许“先演示后补”）：

| 类别 | 期望 |
| --- | --- |
| 模型 | `demo-ontology@1.0`，7 对象 / 7 关系 / 59 属性 |
| 实例/关系 | 146 / 216；分类型 24/48/2/8/8/24/32 |
| 平台状态 | 80 行非空；`MAT-1001=500`、`INV-0001=700`、`INV-0003=22`、`INV-0004=12`、`SUP-001=A` |
| 服务/应用 | 3 个服务显式 pin 1.0；3 个 published 应用 |
| 身份/组 | 5 身份、6 成员、2 组 |
| 提案 | 1/1/1；P1 为 `INV-0003 22→25` |
| 版本目录 | 只有演示预期版本（active 1.0 + 当前 release），无 `snapshot-8`/`1.1-source` 草稿 |

## 9 5 身份预热与资源

- 顺序：admin → viewer → planner → warehouse → buyer；每个首登冷启动 30–90 秒，容器约 350–440MiB，硬限 1GiB。
- 8C16G：可 5 身份全预热。4C8G：串行预热、最多同时保留 2 个 personal runtime；否则 5×1GiB 硬限 + Neo4j 1.5GiB + 栈 1.9GiB 会顶到 8G。
- `docker stats` 核对常驻内存；`PERSONAL_RUNTIME_UNAVAILABLE` 或地址池耗尽时，只清**无容器**的 personal 网络，不动 volume/容器。
- 演示前一晚不要保留 5 个空闲 personal runtime；T-10 再逐个预热。

## 10 验收矩阵（云上重跑，不继承本地结论）

Sentinel 主线：

| # | 检查 | 通过标准 |
| ---: | --- | --- |
| 1 | 5 身份登录（密码） | 5/5 200，principal 正确 |
| 2 | release 1.0 | 物料/库存/供应商 24/48/8 |
| 3 | 发布对象版本 1.1 | 30 秒内读回 24/48/8，页头数据版本 1.1 |
| 4 | 同账号确认+执行 P1 | 回执成功，`INV-0003` 读回 25 |
| 5 | viewer | 24 条可读，14 字段、安全库存不可见/🔒 行，无上传入口 |
| 6 | buyer | 应用中心业务 403 |
| 7 | 共享配置 | 6 人 / 2 组可读 |
| 8 | gate | 发布前 25/25；发布后 `--only publish` 2/2；复位后 25/25 |
| 9 | 复位 | `MAT-1001=500`、`INV-0003=22`、3 提案、gate 25/25 |

Cipher 负面矩阵（缺一不可）：

| 身份 | 断言 |
| --- | --- |
| admin | `shared:manage` allow |
| planner / warehouse | `shared:manage` deny |
| buyer | `application:write` deny |
| viewer | `data:hidden` 含安全库存 token；按隐藏字段 filter 返回 403 或响应显式 `hiddenFields` |
| 组 | 两个 demo 组 `roleIds=[]`，无 `*` 授权 |

证据落盘：`state/verification-<SHA>.json`、`verification/demo-gate/<时间戳>/`、5 身份登录输出、发布/执行回执 JSON、viewer/admin 同屏截图。

## 11 回滚与故障处理

| 症状 | 先看 | 处理 |
| --- | --- | --- |
| 上传超时 | 本机网络、主机 disk | 本机直传/rsync；不要重复提交未知状态 |
| 镜像 tag 丢失 | `docker images | grep metaontoos-personal-dsh` | 从 release 重建（§6.1），核对 clientSha |
| Docker Hub 拉取失败 | `docker pull` 错误 | 本机 `docker save` → `scp` → `docker load`，核对 digest |
| 登录跳回 127.0.0.1 | 浏览器地址栏、网关日志 | 说明 Origin/重定向未覆盖，切路径 B，不要现场绕 |
| 发布后读回 0 | 业务对象页、API 日志 | 立即停写幕，切 Plan B，记录 active/digest/时间 |
| devLogin 未删 | `curl -X POST /metaontoos-platform/auth/dev-login` 返回会话 | **立即断公网**，删配置并重启，重新验收 |
| 内存不足 | `free -m`、`docker stats` | 先停空闲 personal runtime；4C8G 降为 2 身份 |
| 回滚 | `current` 指向上一 release | 应用回滚，不自动回滚数据库；demo 主机可直接重建 |

## 12 T-1 / T-0 检查单

- [ ] 主机 8C16G/100GB、Ubuntu 24.04、Docker/Compose/Node 版本核对
- [ ] 域名解析、证书有效、ICP 适用性确认
- [ ] bundle sha256 与 candidate 一致；`current` 指向 1039d10d
- [ ] 5 身份密码登录 5/5；devLogin 已删除并复测
- [ ] gate 25/25；版本目录干净；复位基线 500/22
- [ ] T-15 warmup：P1 pending、剩余 >30 分钟
- [ ] 5 身份预热（或按规格串行）；personal runtime healthy
- [ ] 备份：PG dump、Neo4j 冷拷贝、MinIO mirror（演示前）
- [ ] 品牌口径：界面 HuntianOS / 对外「HuntianOS（MetaOntoOS 平台）」
- [ ] 公网冒烟：`/` 200、`/login` 200、`/_metaontoos/release.json` = 1039d10d

## 13 风险与未验证

1. **路径 A 的 Origin 重写与无 Secure Cookie 是演示妥协**；必须验证“非同源 Origin 仍被 403”，演示后补路径 B。
2. **seed 后关 devLogin** 的顺序不能变；若 T-1 需要 reset，必须在封闭窗口内临时恢复并再次关闭。
3. **A2 未实测**：Docker Hub 连通性、证书签发、5 身份冷启动内存、Neo4j 冷 JVM 240 秒就绪、bundle 222MB 上传时长均为推断。
4. **CI 不可用**：GitHub Actions 账单未恢复，不能以 CI 作为部署门禁；以本地 `quality-gate 29/29` + demo-gate 25/25 和主机 `verify.mjs` 为准。
5. **`demo-login-check.mjs` 未提交**：部署前必须纳入 release 或由运维机执行，否则关 devLogin 后无法自动验证 5 身份。
6. **4C8G 是下限不是推荐**；客户演示建议 8C16G，或明确接受“串行预热 + 2 身份并发”。

---

*本手册只定义部署步骤与验收口径，不含真实口令；所有密钥在主机 `shared/` 0600 文件，禁止进入仓库、日志、截图与 PPT。*
