# QA / 发布工程师 · 线上环境与验收可复跑性审视（2026-12-15）

- **角色**：QA/发布工程师（只读审视，不代表产品/交互结论）
- **采样时间**：2026-12-15 00:00–00:15 +08:00（每项均为该时段实测）
- **边界**：未发布、未回滚、未重启、未写生产数据库；只发了公开匿名 GET 与既有本机会话的只读 GET。凭据/会话只从 `.local` 本地文件读取，未写入本报告；本报告不含任何密钥、口令、token、cookie。
- **输入**：`docs/development/2026-12-14-prod-lifecycle-user-acceptance.md`、`docs/development/2026-12-11-ontology-lifecycle-acceptance.md`、`infra/tencent/*`、`verification/prod-lifecycle-20261211/*`、`docs/development/2026-12-11-object-type-only-versioning.md`、相关后端/前端源码。
- **快照说明**：审视期间工作区有其他角色并发改动（采样结束时见 backend/frontend 10 个文件 modified）；本报告的源码行号与代码结论以采样时 `ce0ef4cc` 提交及其工作树快照为准，后续修复落地后需按 §4 重跑对应断言。

## 0. 结论摘要

1. 线上运行版本为 **`3fffd7503f018bd215780ba68e90f397e4c9a372`**；`main` / `origin/main` HEAD 为 **`ce0ef4cc12138dda2158a6c9cd7f7f1b9d467a8e`**，落后 3 个提交。三者差距**只有**验收文档/证据归档与删除一次性 reset 脚本（含 `release.sh` 移除 32 行 reset 钩子）；**backend/frontend/integrations 运行时源码零 diff**，部署 `ce0ef4cc` 不会修复任何产品缺陷。
2. TLS 正常：现网是 **Let's Encrypt 签发的 IP 证书**（系统信任链校验通过，TLS 1.3），**不是** 12-11 报告所写的自签证书。**但证书 `notAfter = 2026-12-20 01:24:36 UTC`，采样时仅余约 129 小时（约 5.4 天）**；仓库发布脚本没有续期逻辑，续期机制需在主机上确认。
3. 公开面健康：`release.json` 200 且与部署回执一致；`/`、`/login`、静态资源 200；匿名 `/workbench` 303 → `/login?reason=session-expired`；`/auth/config` 200。不存在匿名可用的 `/health` JSON（该路径返回 401，仅 loopback 3104 `/health` 供验收入口）。
4. **线上仍复现 medium 缺陷**：已登录只读 `GET ontology-kernel-api/models/active?typeId=ot-acc-retest1212` → **502**；同接口 `typeId=ot-demo-0001` → 200 v1.2。该缺陷与文档一致，未被 3fffd750 修复。
5. 现有验收只覆盖「创建/属性/发布/升版、候选采纳与 link-existing 发布、单类型平台记录增改读回、上传解析候选」。**版本比较/回滚、退役/删除、数据行物化、权限/审计、跨类型平台记录、TLS/静态资源** 没有成为自动断言；验收脚本本身是**一次性脚本集合**，有已被取代的断言、硬编码环境、TLS 校验绕过，不能原样一键复跑。
6. 发布通道：文档记载 GitHub Actions 因账号账单/支出上限不可用，上次是 **OrcaTerm 临时加公钥 + 本地打包 + 受限控制器**。当前 `~/.ssh/id_ed25519` **不存在**，`.local/deploy-3fffd750.tar.gz` 也不存在；后续发布需重新生成 bundle 并重新经 OrcaTerm 临时授钥（用后撤销），或先恢复 Actions 计费。**本轮不执行发布。**

---

## 1. 线上事实表

### 1.1 版本 / 部署

| 项 | 实测值 | 证据 |
| --- | --- | --- |
| 公开版本标记 | 200，56 B，`{"revision":"3fffd7503f018bd215780ba68e90f397e4c9a372"}`，`Content-Type: application/json`，`Cache-Control: no-store` | `GET https://192.144.136.178/_metaontoos/release.json`（匿名） |
| 运行提交 | `3fffd750…`（`fix(ontology): promote adoption drafts and accept numeric discovery version`，2026-12-12 09:37:57 +0800） | 同上 + `git show -s` |
| 上一次部署回执（本地） | `status=success`、`release_status=success`、`exit_code=0`、`revision=requested_revision=active_revision=3fffd750…`、`previous_revision=aae21b81df7758af3ab789fa5952c870af4f7ea8`；开始/结束 `2026-12-14 15:05:13 → 15:08:15 +08:00`（约 3 分 03 秒） | `.local/deploy-receipt-3fffd750.json`（已在报告脱敏，只取状态字段） |
| 公共验收命令现状 | `python infra/tencent/ci_client.py --verify-public --sha 3fffd750… --public-url https://192.144.136.178` → 退出 0「Public frontend and revision verified」 | 本轮只读执行；默认系统 TLS 信任链通过 |
| main HEAD | `ce0ef4cc12138dda2158a6c9cd7f7f1b9d467a8e`，与 `origin/main` 相同（2026-12-14 23:52:54 +0800） | `git rev-parse HEAD origin/main` |
| 与 HEAD 差距 | 落后 3 提交：`cbc8f6a4` docs 验收记录、`7cdd919a` 删除 reset 脚本及 release.sh 钩子、`ce0ef4cc` 归档验收证据。非 docs/verification 的变更只在 `infra/tencent/`：删 `RESET_ADMIN`、`RESET_WORKSPACE`、`demo-reset.ts`、`demo-seed.ts`、`reset-admin.ts`、`reset-workspace.ts`，`release.sh -32` 行；`backend/frontend/integrations/scripts/.github` 零 diff | `git diff --name-status 3fffd750..HEAD` |
| 遗留数据（生产） | `/models?pageSize=50` 共 11 项：3 个类型各自 active（`ot-acc-retest1212` 1.2、`ot-accept-20261211214052-a` 1.1、`ot-demo-0001` 1.2）；另有 `auto-kf-*`/`auto-reg-*` 内部草稿 2 条 + `cloud-platform auto-kf-acceptance-20261211` 草稿 1 条；`engine=neo4j`，`dataRevision=36` | 已登录只读 `GET /metaontoos-platform/ontology-kernel-api/models?pageSize=50` |

### 1.2 公开可达性 / TLS / 静态资源（匿名）

| 检查 | 结果 |
| --- | --- |
| `GET /` | 200，918 B HTML，`<title>HuntianOS</title>`，`Cache-Control: no-store`；引用 `/website/assets/index-B1sUj0BP.js`、`/website/assets/index-BxBpplBm.css`、`/website/brand/huntian-icon.svg` |
| 官网静态资源 | JS 200 / 190,402 B / `text/javascript`；CSS 200 / 38,617 B / `text/css`；SVG 200 / 250,092 B / `image/svg+xml`；均 `Cache-Control: no-store`，无 ETag；内容不是 HTML 兜底 |
| `GET /login` | 200，918 B HTML，title `HuntianOS`；`Strict-Transport-Security: max-age=31536000; includeSubDomains`、`X-Frame-Options: SAMEORIGIN`、`Content-Security-Policy: frame-ancestors 'self'`、`X-Content-Type-Options: nosniff` |
| 匿名 `GET /workbench`（`Accept: text/html`，不跟随重定向） | **303**，`Location: /login?reason=session-expired`；不带 `Accept: text/html` 时返回 401 JSON（内容协商差异，脚本必须带 Accept） |
| `GET /metaontoos-platform/auth/config` | 200 `{"mode":"account","bootstrapRequired":false,"bootstrapAuthorized":false,"personalRuntime":true}` |
| 公开健康检查 | `/health`、`/api/health`、`/healthz`、`/readyz` 均 **401** JSON `UNAUTHORIZED`；`/metaontoos-platform/health`、`/metaontoos-platform/status` 404；不存在匿名公开健康 JSON。loopback `127.0.0.1:3104/health` 未从外部验证 |
| 受保护 API 抽样 | `/metaontoos-platform/ontology-api/model`、`/health` 等均 401 |
| TLS | 系统信任链校验通过；`TLSv1.3 / TLS_AES_256_GCM_SHA384`；issuer Let's Encrypt `YE1`；SAN `IP Address 192.144.136.178`；`notBefore=Dec 13 09:24:37 2026 GMT`，`notAfter=Dec 20 01:24:36 2026 GMT`（总 160h，采样时余 ~129h）；叶证书 SHA-256 `8f1c0312d770a1f22872926dd108ade4464c0bdb7b07641c54931b404bd938a7` |
| HTTP → HTTPS | `http://192.144.136.178/` → **308** `Location: https://192.144.136.178/` |
| 工作台壳资源（携带本机会话只读） | `/workbench` 200，48,082 B HTML，title `HuntianOS`，`<base href="/">`；`/assets/index-BtxxnGTn.js` 200 / 1,216,714 B；`/assets/vendor-BbxlSmxu.js` 200 / 742,381 B；`/assets/index-B_7bmv2h.css` 200 / 4,185 B；`/assets/vendor-DV2921Zo.css` 200 / 27,312 B；`/favicon.svg`、`/apple-touch-icon.png` 200 |

### 1.3 已登录只读业务读回（用于核对 12-14 验收与已知缺陷）

| 请求（只读 GET） | 结果 |
| --- | --- |
| `ontology-kernel-api/models?pageSize=50` | 200；11 项；3 个类型 active 标记见 1.1 |
| `ontology-kernel-api/models/active?typeId=ot-demo-0001` | 200；`definition.version=1.2`、`status=published`、`revision=2`、digest `47bd3f2b…`；1 个 objectType / 5 属性；`sections.source.working.bindings` 1 条，mappings 1 条；`objects` 1 条 |
| `ontology-kernel-api/models/active?typeId=ot-acc-retest1212` | **502**（68 B，message「本体数据服务返回的不是对象类型版本。」）——已是已归档 medium 缺陷，**仍存在** |
| `semantic-data-api/catalog` | 200；8 条已发布模型记录（3 个类型各含历史+active），`active=true` 有 3 条；**无任何 `workspaceActive` 字段**（每条形如 `{model:{modelId,version,digest},active,…}`） |
| `data-api/records/ot-demo-0001/DEV-ACC-b` | 200；`objectId=DEV-ACC-b`、`revision=2`、`model={ot-demo-0001, 1.0}`、无 `source` 字段（平台记录，不是来源物化行） |
| `data-api/records/ot-demo-0001/DEV-ACC-b/history`（不带参数） | 200；含 `revisions`；带 `?limit=20` 则 **400**「查询参数无效。」（次要观测：该查询参数当前不可用；UI 不带参时正常） |
| `semantic-data-api/table?modelId=ot-demo-0001&version=1.2&typeId=ot-demo-0001&limit=5` | 200；`model.version=1.2`、`total=6`、本次返回 5 行、7 列（objectId、revision、5 个属性）；`rows[].row → values`。**这是读取路径/已有 6 条记录（5 条演示 + 手工 DEV-ACC-b）的快照，不能当作文件映射物化已验收** |

> 12-14 证据里的两处陈述与现测不一致，建议修订：① agent-a report 的「自签证书」已过时（现为 Let's Encrypt IP 证书）；② agent-b evidence 的「release.json 该路径需登录，401」与现测匿名 200 不一致（现测 `/_metaontoos/release.json` 匿名 200）。

---

## 2. 发布可行性与约束

### 2.1 发布通道现状（读码 + 本机状态，未执行）

- **正常自动通道** `.github/workflows/tencent-deploy.yml`：`workflow_run`（main 的 CI 成功）或 `workflow_dispatch(deploy|rollback)`；要求仓库 variable `TENCENT_DEPLOY_ENABLED == 'true'`；先跑 `ci_gate.py` 校验「当前 GitHub main == checkout == 最新同 SHA main push CI 成功」，再 `bundle.py` + `ci_client.py` 走受限 SSH 控制器，最后可选 `ci_client.py --verify-public`。
- **手动 GitHub 通道** `tencent-manual-deploy.yml`：仅 `workflow_dispatch` 且 confirm=DEPLOY，main 分支，不用 `ci_gate`，但**仍需 GitHub Actions 能起作业**。
- **上次实际路径**：文档记载 Actions 被账单/支出上限拦住（*recent account payments have failed or your spending limit needs to be increased*）；于是 OrcaTerm 控制台往 `metaontoos-ci` 的 `authorized_keys` 临时追加公钥（保留原 `restrict,command=...` 前缀，备份 `/root/authorized_keys.bak`），本地 `bundle.py` 打包 + `ci_client` 等价脚本（`.local/deploy_client.py`）直推控制器，完成后移除临时公钥。
- **本机现状**：`~/.ssh/id_ed25519` 不存在；`.local/tencent-known-hosts`（98 B）存在；`.local/deploy_client.py` 使用 `~/.ssh/id_ed25519` 与 `.local/tencent-known-hosts`；`.local/deploy-3fffd750.tar.gz` 已不存在（不存在现成可回放 bundle）。`gh` CLI 未登录；仓库非公开（GitHub API 匿名 404），**无法独立复核 Actions 计费/最近运行状态**，只能以验收文档记载为准。
- 控制器强制命令只接受：`release <40hex> <64hex>`、`status <40hex>`、`rollback`（`infra/tencent/ci_server.py:30-37`）。没有任意 shell/路径接口。

### 2.2 把后续修复发布到线上的步骤（供 lead 决策；**未执行**）

1. **先产生新的修复提交**（新完整 SHA）并推送 `origin/main`；不要试图用 `ce0ef4cc` 当修复发布——它与线上运行时源码零 diff，仅清理 reset 脚本与归档证据。集成后跑本地质量门（backend typecheck/test、frontend/host 测试、`node scripts/quality-gate.mjs`），因为手动通道绕过 CI gate。
2. **发布前打包/安全自检**：`python infra/tencent/bundle.py --sha <新SHA> --output .local/deploy-<SHA>.tar.gz`，保存 sha256；核对 `git status` 只含预期提交、bundle 仅来自 git archive。当前 HEAD 的 `git archive` 估算 gzip ≈49.3 MiB（tar 流 68.9 MB，2,026 个条目），`verification/**` 与 `docs/**` 被 `.gitattributes export-ignore` 排除，远低于控制器 `COMPRESSED_LIMIT=256 MiB`；当前 HEAD 追踪路径中没有会被 `safe_member` 拒绝的 `.env`/`private`/`.ssh`/`.git` 等条目。
3. **数据库迁移预检**：本次 `3fffd750..HEAD` 无迁移改动；修复若新增迁移，必须登记 `backend/migrations/manifest.json`、可回滚、勿改已应用脚本。`migrate.mjs` 会：拒绝已应用脚本 sha256 变化、拒绝数据库比代码更新（`Database migrations newer than this release; downgrade requires review`）、按 checksum 台账事务执行，并在 `0030` 边界前做原件回填。发布会在 `prepare_data` 阶段 `pg_dumpall` 备份到 `/srv/metaontoos/backups/pre-<SHA>.sql`（已存在则跳过，不重新备份）。
4. **临时授钥（仅在确认需要时）**：OrcaTerm → 备份 `/root/authorized_keys.bak` → 往 `metaontoos-ci` 的 `authorized_keys` 追加一次性公钥并**保留 `restrict,command=...` 前缀**（不能给 ubuntu/root 开口子）→ 私钥放回 `~/.ssh/id_ed25519`（仅本人可读、无 BOM/多余空行）→ 设 `TENCENT_SSH_HOST=192.144.136.178`、`TENCENT_SSH_USER=metaontoos-ci`。首次连接只信任已固定的 `.local/tencent-known-hosts`，`StrictHostKeyChecking=yes`。
5. **提交发布（仅操作者）**：`python .local/deploy_client.py --operation deploy --sha <新SHA> --bundle .local/deploy-<SHA>.tar.gz --receipt .local/deploy-receipt-<SHA>.json`（或恢复 Actions 计费后用 `tencent-deploy.yml`/`tencent-manual-deploy.yml`）。遇 `busy` 且无 `job_id` 才可等待重试；**结果未知/超时只能查询 `status <SHA>`，绝不重复提交**。
6. **服务器端发布流水线（`release.sh` 实际顺序）**：
   - 控制器：flock 独占 → `stage_source` 校验 SHA/摘要/PAX comment/成员安全/大小 → 子进程 worker（超时 40 分钟）→ `state/logs/<sha>.log`（root 私有）。
   - `release.sh <sha>`：`npm ci --ignore-scripts` ×3（backend/frontend/integrations）→ `setup:engine` + `check:engine` → 构建 frontend、platform 宿主 → 构建个人 dsh 镜像 → `prepare_data`：`cloud_config.py --ensure-storage`、`--ensure-embedding`（有私密文件才写）、`ontology_cloud.py prepare`、compose 起 `db auth storage`（失败重试 3 次）、建桶校验、`pg_dumpall` 备份、`migrate.mjs`、`ensure-knowledge-ann.ts`、compose 起 `ontology`、`ontology_cloud.py activate`。
   - `activate`：engine check → ontology verify → storage bucket → 原子切 `current` 符号链接 → 写 `release.env` → `install_runtime.py`（重写 nginx 站点配置/systemd 单元并 reload）→ 重启 `metaontoos-api` 等 `/health`（最长约 180s）→ 重启 `metaontoos-web` 等 `127.0.0.1:9080/login` → `verify.mjs` 写 `state/verification-<sha>.json` → 写 `state/current-release.json`（即公开 `release.json`）→ 成功后更新 `previous` 符号链接、写成功回执。
7. **发布后验证**：先看回执（`status=success`、`release_status=success`、`exit_code=0`、`revision == requested_revision == active_revision == 新SHA`），再：
   - `GET https://.../_metaontoos/release.json` revision == 新SHA；
   - `python infra/tencent/ci_client.py --verify-public --sha <新SHA> --public-url https://192.144.136.178`；
   - 匿名检查 `/`、`/login`、静态资源、`/workbench`（带 `Accept: text/html`）→ 303→`/login?reason=session-expired`、`/auth/config` 200；
   - TLS 链/到期时间；再做登录态业务回归（把“验收缺口”里新增的断言纳入）。

### 2.3 风险与前置检查（发布必须前置确认）

| 风险/约束 | 细节与证据 |
| --- | --- |
| **证书 5 天后到期** | `notAfter=2026-12-20 01:24:36 UTC`（北京时间 12-20 09:24:36）。当前是 160h 短周期 Let's Encrypt IP 证书。`bootstrap.sh` 只装 certbot，仓库无续期 timer/脚本；`install_runtime.py` 通过 `/etc/letsencrypt/live/<host>/fullchain.pem` 是否存在来开关 HTTPS。**发布前必须在主机确认续期计划**；若续期失败，HTTPS/`verify-public` 将失败。`verify.mjs` 只访问 loopback HTTP，发现不了公网证书过期。 |
| 临时 SSH 公钥风险 | 需在 OrcaTerm 手改 `authorized_keys`，必须保留 `restrict,command=...` 前缀与备份；**用后立即删除临时公钥并复核**。当前本机无该私钥。 |
| 同 SHA 不可重放/不可重新发布 | `ci_server` 每个 SHA 有一次性 `state/release-ledger/<sha>/started.json`，`release` 再次出现同 SHA 直接回放旧回执；`truthful_receipt` 发现 `revision != current` 会改判 `failed/revision_already_released_not_current`。回滚后再发旧 SHA 同样被拒。**失败一次或回滚后只能用新的提交 SHA 重新发**。 |
| 应用回滚 ≠ 数据回滚 | `release.sh rollback` 只 `activate(previous)`：切回旧应用并重新验证；**不撤销** `migrate.mjs` 已执行的迁移、Neo4j 数据/active 指针、对象存储/后端配置变动。新版本若含非向后兼容迁移，旧应用可能起不来或数据不一致；优先向后兼容的 expand/contract 迁移，回滚前评估备份恢复演练（未自动化）。 |
| 发布失败自动回滚的边界 | 仅在已 `switched=1` 后出错才调用 `activate "$previous"` → `failed_rolled_back`；切换前失败保持旧应用不动。`failed_rollback_failed` 会公开在回执。`recover()` 会把脱敏后的日志尾部（过滤 token/password/secret/key/authorization 等关键词，截 2400 字符）写进公开 `current-release.json` 的 `diagnostic`——敏感字段正则过滤并非强保证，发布失败时需检查公开标记内容。 |
| 备份跳过条件 | `pre-<SHA>.sql` 已存在时 `release.sh` 不再 `pg_dumpall`；不要手工预放同名文件；确认 `/srv/metaontoos/backups` 磁盘空间足够。 |
| 构建/时长/资源 | 服务器上要跑 3 次 npm ci、前端/宿主构建、个人运行时 Docker 镜像构建、pg_dumpall、迁移、Neo4j 启动；worker 超时 40 分钟，客户端轮询上限 45 分钟；本次成功发布回执时长约 3 分 03 秒（有缓存时）。发布前确认主机磁盘/内存、registry 访问正常、无并发发布（flock）。 |
| nginx/systemd 重写 | `activate` 会 `install_runtime.py` 重写站点配置并 reload nginx、重写 unit；若证书文件缺失会静默退回仅 loopback，公网 200 校验失败。`verify.mjs` 走 `127.0.0.1:9080` 无法暴露公网 DNS/防火墙/证书问题。 |
| 公开验收门过弱 | `ci_client.public_check` 只检查 `/` 含 `<html` 与 `release.json` 的 revision；不检查 `/login`、静态资源、workbench 跳转、TLS 链/到期、认证配置。当前 `verify.mjs` 也不走公网 HTTPS。 |
| GitHub 通道依赖 | 正常/手动 GitHub 工作流都需要 Actions 可用 + 环境 `tencent` 变量/密钥；当前无法从本机复核其状态，文档记载被账单拦截。若恢复 Actions，`tencent-deploy.yml` 还要求同 SHA 的 main push CI 成功（当前历史提交未必有可用的同 SHA CI）。 |
| 本地凭据/本机会话 | `.local/` 被 `.gitignore` 忽略；已扫描：本地管理员口令与当前会话 cookie 未出现在任何 git 追踪文件中；`verification/prod-lifecycle-20261211/` 内未发现真实凭据赋值。但验收脚本硬编码了本地凭据绝对路径与 account UUID，换机器不能复跑。 |

### 2.4 发布后必须再跑的只读清单（当前已可用的基线）

- 匿名：`/_metaontoos/release.json`、`/`、`/login`、`/workbench`（`Accept: text/html`，不跟随）→ 303、`/auth/config`、受保护 API 401、缺失静态资源不应返回 200 HTML。
- TLS：默认信任链 + SAN + `notAfter` 距当前 > 48h；HTTP 308。
- 登录态 GET：`/models?pageSize=50`、`/models/active?typeId=ot-demo-0001`、`/models/active?typeId=ot-acc-retest1212`、`/semantic-data-api/catalog`、`/data-api/records/ot-demo-0001/DEV-ACC-b`、`/semantic-data-api/table?...`。

---

## 3. 验收覆盖与缺口清单

### 3.1 现有自动化/验收实际覆盖

| 轨道 | 覆盖内容 | 性质/边界 |
| --- | --- | --- |
| 部署门禁 `infra/tencent/verify.mjs` + `verify-data-center.mjs` | loopback `/health` ready；`/metrics`（带内部 apiToken）含 `metaontoos_http_requests_total`、`metaontoos_process_uptime_seconds`；9080 官网/登录 200；匿名 workbench 303→`/login`；`auth/config` mode=account；一个受保护 API 401；跨源 POST 登录 403；应用 DB 角色无 super/bypassrls/createdb/createrole；事务内建临时 workspace + ontology workspace 写入读回，再切无关 workspace 应 0 行（事务回滚不留数据）；Neo4j 认证 `RETURN 1`；`mapping_runs` 强制 RLS + 应用角色 SELECT/INSERT/UPDATE(status) 权限；4 个匿名 401（语义 status、mapping context、kernel models、model detail）；可选 embedding ANN 索引匹配。 | 仅发布时在服务器执行；只证明基础设施/安全边界；**不是业务验收**。 |
| 部署门禁 `ci_client.public_check` | 匿名 `GET /`（含 `<html`）与 `GET /_metaontoos/release.json` revision 相等。 | 极薄；不查证书/静态资源/登录/workbench。 |
| Agent A（`run-lifecycle.mjs`、`resume11.mjs`、`verify.mjs`、`build-evidence.mjs`） | 真实 Chrome 登录→本体列表→新建类型（`ot-accept-20261211214052-a`）→通过 UI 加 3 属性（文本/数值/日期）→保存草稿→发布校验→发布 1.0→本体版本页复制 1.1→新增 actualHours→保存/校验/发布 1.1→版本目录显示两版本→回到列表。`verify.mjs` 通过 API 读回：两版本且 active 唯一（1.1），`/models/active?typeId=` 200，工作区级 `/models/active` 404，1.0/1.1 属性谱系一致，页面版本目录文案。另有 `x-unauth-evidence.mjs` 记录未登录根/官网/登录页、浏览器进 `/workbench` 落到 `/login?reason=session-expired`、无 Cookie 的 `fetch('/metaontoos-platform/ontology-kernel-api/models')` 401。 | 29+7 条 sample；只写一个类型；API 复核使用了硬编码 account UUID；多条 sample 传 `true` 非真实判定；未登录证据只是观察记录、未计入 29 条 PASS；无已登录无权限/跨源写/回滚/审计用例。 |
| Agent B（`run-all.mjs` 及 01–18 编号脚本 + `cdp.mjs`） | 真实 Chrome：平台记录面板新增 `DEV-ACC-b`（rev1）、编辑状态（rev2）、列表/详情读回一致、演示 5 条仍在；上传 `recognition-equipment.xlsx`→解析→AI 分析→3 候选（设备/位置/设备位于位置）；新建 `ot-acc-retest1212` 1.0 并发布；采纳「位置」候选→发布 1.2；`ot-demo-0001` link-existing：登记文件来源→配置关联/来源标识/字段映射（设备编码→设备编码）→采纳→发布 1.2；刷新列表显示两类型均 1.2；`/models/active?typeId=ot-demo-0001` 200 v1.2 读回来源/绑定；`/models/active?typeId=ot-acc-retest1212` → 502 记为缺陷。 | 19 条 sample + 7 个缺陷（多为 UX）；只读回 `ot-demo-0001 1.2` 的绑定；无映射运行/物化；无删除；无权限负向；证据由多脚本手工汇总。 |

### 3.2 缺口清单（按指定主题）

#### A. 版本比较 / 回滚

- **已覆盖**：发布 1.0 → 复制 1.1 → 发布；版本目录两版本可见；active 唯一（仅 1.1 一个类型场景）；属性继承/新增。
- **缺口**：
  1. 没有任何 `activateModel` 回滚的线上/接口验收；也没有负向（回滚到草稿/不存在版本应拒绝）与幂等断言。
  2. UI 侧：`activateModel` 只出现在类型契约和宿主白名单，前端没有回滚入口；`ModelVersionCompare` 组件仍在源码，但 ADR 0024 后版本页不再挂载它，单测反而断言「version page keeps object-version comparison out」（`frontend/packages/workbench/tests/model-workspace-components.test.mjs:491`）。即**版本比较与回滚均不是当前用户可达功能**；文档里的“生命周期通过”不能理解为已覆盖。
  3. 没有“多类型各自 active”的断言：线上 3 个类型同时 `active=true`（语义目录 8 条中 3 条 active）；A 的 verify 只在一个类型上验证 `active` 唯一，容易把“唯一”误写成全局唯一。
  4. 回滚后业务读路径（`/models/active?typeId`、语义 table、平台记录可写性、来源绑定可见性）与审计没有断言。`backend/tests/ontology-rollback-drill.test.ts` 是 Phase 4 旧回滚演练/命令校验，不等同于按类型版本回滚的线上验收。
- **建议断言**：见 §4 第 1–3 条。

#### B. 退役 / 删除

- **已覆盖**：无。agent-a notes 明言「未删除任何数据」，agent-b notPerformed「未删除数据」。
- **事实/边界**：
  - 内核 `Command` 并集只有 6 种：`saveModel`、`publishModel`、`activateModel`、`adoptRecognitionCandidates`、`putObject`、`putRelation`、`publishObjectRelease`（`backend/src/ontology-kernel/contracts.ts:87-92`）——没有模型/对象删除或退役命令。计划 `docs/superpowers/plans/2026-12-10-object-type-only-versioning.md:30` 写明「不删除任何数据，直到 P5」。
  - `DELETE /metaontoos-platform/data-api/records/:typeId/:objectId` 明确返回 **501** `PLATFORM_RECORD_DELETE_UNSUPPORTED`「语义内核尚无删除命令，本轮不支持删除平台记录；需先扩展内核命令并补充 ADR。」（`backend/src/data/platform-records.ts:193-204`）。前端 `PlatformRecordsPanel.tsx:114-118` 的删除失败提示「删除请求被接受，但内核没有删除命令；请读回核对，本界面不会伪造删除结果」易被误读为已受理。
  - 数据服务停用（`POST /api/data/services/:id/retire`）与应用退役是其它领域能力，不属于本体类型/版本退役，不能混算。
- **建议**：本轮把「退役/删除」明确标注为 **N/A（产品未定义、ADR 0024 延后至 P5）**，不填 PASS；新增负向断言：授权用户 DELETE 平台记录 → 501 + code，读回记录仍在、revision 不变；并写一条“若未来扩展 Command，必须补 ADR（墓碑/关系处理/历史保留/审计）及对应验收矩阵”。

#### C. 来源绑定与映射

- **已覆盖**：`ot-demo-0001` 1.2 的 `sections.source.working.bindings` 有 1 条绑定（`binding-file-88dd80b9…`、sourceId `file-9e320ac…`、sourceEntity 设备表、sourceKey 设备编码、1 条 mapping `ot-demo-0001-code → 设备编码`）随 1.2 生效；`k-demo-1.2-summary.json` 与本次只读读回一致；`/models/active?typeId=ot-demo-0001` 200 v1.2。12-11 本地另有「来源 1、绑定 1、映射 3」的记录，但生产证据里是 1 条映射。
- **缺口**：
  1. 只有“存在/数量”层面读回（多数脚本只取 `sources`/`bindings` 的 length 或截断 JSON），没有逐字段断言 sourceId、sourceEntity、sourceKey、mapping propertyId↔sourceField 精确相等；没有验证 1.1 未被篡改、绑定只随 1.2 出现。
  2. 没有负向：重复采纳同一候选（已知缺陷：提示「目标对象、来源或属性映射不完整/不唯一」不指出冲突项；脚本只记录成 UX 缺陷，无结构化错误码断言）；缺少/非法来源、重复映射、目标属性不存在等的拒绝语义未验证。
  3. 没有验证回滚到 1.1（无来源/绑定）后 active 读回、旧版本定义保留、数据可读性的预期行为；没有验证再次发布 1.3 时旧绑定是否继承/丢失。
  4. 没有把映射配置与物化结果对账（映射字段是否真的进入实例字段与来源 `SourceRef`）。
  5. `models/active?typeId=ot-acc-retest1212` 502 回归未进自动化断言；`ot-acc-retest1212` 1.2 是否包含采纳绑定的定义读回只能用 `/models` 列表间接看。
- **建议断言**：见 §4 第 4–6 条。

#### D. 数据行物化

- **已覆盖**：无。`verify.mjs` 仅检查 `metaontoos_data.mapping_runs` 表存在、RLS、应用角色权限；两份验收记录都明言「未验证数据行物化（映射运行/列式落库）」。
- **现状提示**：本次只读 `semantic-data-api/table` 对 `ot-demo-0001 1.2` 返回 total=6（5 条演示 + 平台记录 DEV-ACC-b），`DEV-ACC-b` 的 `model` 仍是 1.0、无 `source`——这些是平台记录/演示数据，不是文件映射物化证据。12-11 本地文档记载的 5000 条重物化是迁移脚本结果，不是本轮生产文件→对象物化验收。
- **缺口**：
  1. 未跑 mapping 的 `check` → 生成/执行 run（`POST semantic-data-api/mapping/checks`、`GET mapping/runs`、`GET mapping/runs/:id`、`POST mapping/runs/:id/apply`、`POST mapping/runs/:id/reconcile`，见 `backend/src/data-mapping/controller.ts:29-35`）。
  2. 未断言物化行数、字段值/类型、批次/运行来源（`source.kind=file-asset`、datasetId、assetId、row、mappingRunId、batchId）、重跑幂等、失败保留上一可用版本、来源物化记录对平台记录写入的只读保护（`SOURCE_OBJECT_READ_ONLY`）。
  3. 未验证 1.2 新版本发布后既有来源记录仍可读/仍归属正确版本；未验证列式落库路径。
- **建议断言**：见 §4 第 7 条。

#### E. 权限 / 审计

- **已覆盖**：部署 `verify.mjs` 的匿名 401 抽样（4 条语义/内核路径 + 一个 ontology-api model）、登录跨源 403、应用 DB 角色非特权、两个 RLS 事务读回（临时 scope，回滚）。公网实测匿名 `/health` 等 401 与 `/auth/config` 200 一致。业务主流程脚本本身没有权限断言；agent-a 的 `x-unauth-evidence.mjs` 仅以观察记录方式采集了未登录页面跳转与 `GET ontology-kernel-api/models` → 401（未计入 29 条 PASS）。
- **缺口**：
  1. 无“已登录但无权限”的负向测试：非管理员/无 `model:publish` 角色尝试保存/发布/激活/采纳、平台记录写/读、语义 table 读 → 应 403 且状态无变化；无字段级掩码（evaluateAccess）验证；无跨 workspace 应用层 401/403（只有 DB 层 RLS 单测）。
  2. 无 `X-MetaOntoOS-Account-Match` 缺失/伪造、CSRF/Origin 对写命令的拒绝断言（仅部署门禁测了登录跨源）。
  3. 无审计断言：每次 save/publish/adopt/putObject/activate 的 `operationId` 是否可经 `GET ontology-kernel-api/operations/:id` 读回（`controller.ts:118`）、是否含 principal/digest/committed receipt；幂等重放/同 operationId 改 payload 冲突；失败/被拒操作是否留痕。UI 也没有已验证的操作审计入口。
- **建议断言**：见 §4 第 8–9 条。

#### F. 跨类型平台记录

- **已覆盖**：仅 agent-b 在 `ot-demo-0001` 上新增/编辑 `DEV-ACC-b` 并读回；当时已把「平台记录面板只能维护一个 active 类型」记为 medium 缺陷。
- **现状（未修复，代码可证）**：`PlatformRecordsPanel.tsx:26` 用 `workspaceActiveModel(catalog.models)` 取“当前模型”，再只加载该模型的 `objectTypes` 作为下拉（`:129` 的 `types.map`）。`semantic-model-selection.ts:14-19` 在目录没有 `workspaceActive` 字段时回退 `models.find(item=>item.active)`。实测 `/semantic-data-api/catalog` 的 8 条都没有 `workspaceActive`，`active=true` 有 3 条 → 面板只会选中目录里第一个 active 项（当前是 `ot-acc-retest1212 1.2`），`ot-demo-0001` 等其它类型的平台记录在下拉里不可维护。`docs/development/2026-12-11-object-type-only-versioning.md:68` 也自认数据服务/应用/AI 等消费面「按目录中第一个 active 类型读取，尚无按类型选择器」。
- **缺口**：没有跨类型选择器/跨类型记录写入、编辑、读回的断言；没有“发布新类型后原类型记录仍可维护”的回归。
- **建议断言**：见 §4 第 10 条。

#### G. 发布公共面 / 静态资源 / TLS（本轮新增审视发现的验收缺口）

- `ci_client.public_check` 只检查 `/` 含 `<html` 与 `release.json` revision；`verify.mjs` 只打 loopback HTTP。没有 TLS 链/到期、HSTS、HTTP→HTTPS、`/login`、静态 JS/CSS 的 200/Content-Type/非 HTML、workbench 匿名 303 的公网断言；本次是我手动探的（见 §1.2 全绿，但证书 5 天后到期）。任何一项回归都不会被现有自动门禁发现，除非人工再探。
- 验收脚本里 agent-a `run-lifecycle.mjs`/`resume11.mjs` 设了 `process.env.NODE_TLS_REJECT_UNAUTHORIZED='0'`，`cdp.mjs` 的 Chrome 带 `--ignore-certificate-errors`；这会让证书过期/中间人问题在验收里被静默忽略，应改为默认严格 TLS。

#### H. 验收脚本可复跑性 / 证据卫生

- **没有统一入口/README**：agent-a 有 `full`（含已被 `verify.mjs` 取代的断言，如 `pageSize=200` 会 400、过时的工作区级 active 判断）、`resume11`、`verify`；agent-b 是 01–18 人为编排加 `build-evidence.mjs` 手工合并证据。没有一条命令可重建 12-14 的总体验收。
- **硬编码环境**：绝对路径 `D:/…/.local/prod-admin.json`、固定 account UUID、固定类型名/ID、`state.json` 是已提交的历史状态；重复跑会撞「类型已存在」/默认选错类型。换机不可复跑；写账号/尝试次数也会累积（agent-a `login()` 先 Node `fetch('/workbench')` 无 cookie，且不带 `Accept: text/html` 时实测 401、带 Accept 才 303，永远不是 200，因此每次都会真的走登录表单，消耗登录尝试额度）。
- **断言不会让进程失败**：`run-lifecycle.mjs` 的 `sample()` 把 `passed` 写进数组，但多处直接传 `true`（如属性保存、step1）；`out.ok=true` 在 try 末尾无条件赋值，sample 为 false 也不会使 `out.ok=false`/非零退出（只有抛异常才失败）。agent-b 的 `mark()` 同样是记录式。`verify.mjs` 有 `out.ok=samples.every(...)`，但它只覆盖 Agent A 的复核子集。
- **证据声明漂移**：agent-a 报告「自签证书」已过时；agent-b 证据「release.json 401」与现测 200 不符；「线上校验」引用的是当时检查。建议报告区分「当时证据」与「当前复测」。
- **安全扫描**：已查本地管理员口令、当前会话 cookie 均未出现在任何 git 追踪文件（`git grep -F` 0 命中）；`verification/prod-lifecycle-20261211/` 的 JSON/TXT/MD/MJS 未发现明显真实 secret 赋值；`creds-poll.log` 仅为轮询时间戳，无凭据。`admin` 邮箱是公开约定的管理员登录名，出现于多份文档/测试，不是新泄露。
- **建议**：整理成 `verification/prod-lifecycle-20261211/README.md` + 单一 runner：runId/账号/类型从参数/环境取；凭据只走环境变量；输出写到未跟踪的 `verification/.../runs/<ts>/` 或 `.local`；设置严格 TLS；每条 sample 必须由真实读取推导出 pass，最终聚合为总 PASS/FAIL 与进程退出码；read-only 预检与会写入的用例分开关（默认 dry-run，显式 `METAONTOOS_ACCEPTANCE_MUTATIONS=true` 才写）；数据侧一次验收用一个独立的 run 命名空间并写明清理/退役计划（当前只能增加不能删，宜评估用专用验收工作区或清理流程前置）。把 `run-lifecycle.mjs` 中过时的 `pageSize=200` 与工作区级 active 断言删除或改为 `verify.mjs` 的正确路径。

---

## 4. 建议新增 / 修正的自动化断言（按优先级）

**P0（上线回归与缺陷收口）**

1. **按类型 active 唯一性（多类型）**：`GET ontology-kernel-api/models?pageSize=50` → 对每个 `published` 的 `(modelId,version,active)`：每个 modelId 恰一个 active，且其 `version == GET models/active?typeId=<modelId>` 的 `definition.version`；当前 3 个类型均应 200（`ot-acc-retest1212` 修复后不得再 502）。同时断言响应 `engine=neo4j`、`pagination.total == items.length`（当 total≤50）。
2. **回滚（activateModel）**：记录 `expectedRevision`（取 active 目录项的 revision/当前模型修订按接口约定）与 operationId → `POST ontology-kernel-api/commands {kind:'activateModel', payload:{modelId:T,version:'1.1'}}` → `state=committed`、`receipt.kind=activateModel`、`receipt.revision == 1.1 的 published revision`（不是 +1）；读回 `models/active?typeId=T` → 1.1、目录 `active` 切到 1.1 且 1.2 仍 `status=published`；其它类型 active 不受影响；再切回 1.2 恢复。负向：激活草稿/不存在版本 → 4xx（按契约 code）且 active 不变；重复同 operationId → 幂等 `already:true`/同回执；错误 `expectedRevision` → conflict/409。
3. **版本比较（若产品恢复入口）**：对 1.0 vs 1.1 的差异断言只读、不改 revision：`added` 属性含 `actualHours`、`modified/removed` 为空；对 1.1 vs 1.2（link-existing）差异含来源/绑定/映射新增；API/定义字段与页面显示的计数一致。若产品决定不提供 UI 比较，则在验收矩阵标 N/A 并去掉未挂载组件的“已实现”暗示。

**P0（映射/物化闭环）**

4. **link-existing 绑定精确断言**：`GET models/active?typeId=ot-demo-0001` → `definition.sections.source.working.bindings` 长度 1；断言 `sourceId=='file-9e320ac…'`、`sourceEntity=='设备表'`、`sourceKey=='设备编码'`、`mappings==[{propertyId:'ot-demo-0001-code',sourceField:'设备编码'}]`；1.1 定义不含该绑定（历史不可变）；发布后再次读 1.2 结果一致。失败/重复采纳：断言 HTTP 4xx + 稳定 code，且 active 版本/revision 不变；重复采纳同候选的提示须指出冲突属性名（对应已知缺陷）。
5. **数据行物化（必须补的真实验收）**：从已发布 1.2 绑定发起映射校验/运行（`POST semantic-data-api/mapping/checks` → 执行/应用、轮询 `GET mapping/runs/:id` 到终态）。断言 run 终态成功、行数与样本 xlsx 一致；`GET semantic-data-api/table?modelId=ot-demo-0001&version=1.2&typeId=ot-demo-0001&limit=...` 中新增行 `total` 按预期增加（当前基线 6，含 5 演示 + 1 平台记录，新增 N 行后 total=6+N）、字段值与映射一致、`row` 结构正确；读对象详情断言 `source.kind=='file-asset'` 且 `datasetId/assetId/row/mappingRunId` 存在且与 run 一致；同一 plan 重跑不重复增加行；对物化对象 `POST data-api/records/ot-demo-0001/<objectId>` → 409 `SOURCE_OBJECT_READ_ONLY` 且不覆盖；失败注入后旧版本仍可读。当前线上没有任何此类证据；在此之前“物化”只能是「未验证」。
6. **502 回归用例**：`models/active?typeId=ot-acc-retest1212` 修好后纳入固定断言：200、version=1.2、published、objectTypes 含目标类型 + 2 个候选类型（3 个）、definition 结构和 `sections.source/bindings` 完整；同时保留 `ot-demo-0001` 200 作为对照。

**P1（权限、审计、跨类型、退役）**

7. **权限负向矩阵**：未登录请求各业务 GET/POST → 401（至少覆盖 `/ontology-kernel-api/models`、`/models/active`、`/commands`、`/operations/x`、`/data-api/records/...`、`/semantic-data-api/table`、`/semantic-data-api/catalog`）；跨源 Origin 的写 POST → 403；缺失/错误 `X-MetaOntoOS-Account-Match` → 拒绝；若可在共享配置建受限角色/第二个账号：无 `model:publish` 的用户调 `publishModel`/`activateModel` 及平台记录写 → 403 且版本/revision 无变化；有字段掩码的角色读 table 时被隐藏字段不出现/值被掩码。发布后 `GET auth/config` 仍 `mode=account`、`bootstrapRequired=false`。
8. **审计断言**：对每次 `saveModel/publishModel/activateModel/adoptRecognitionCandidates/putObject` 记下 `operationId` → `GET ontology-kernel-api/operations/<id>` 200，含 `principalId`（为当前登录用户）、`digest` 非空且稳定、`result.state=='committed'`、receipt kind/entityId/revision 与回执一致；同 operationId 换 payload 重放 → 冲突且不产生新修订；不存在的 operationId → 404/null；匿名读 → 401。回滚的 activateModel 同样有审计记录且不新增模型 revision。
9. **退役/删除负向 + 明确豁免**：`DELETE data-api/records/ot-demo-0001/DEV-ACC-b` → 501 `PLATFORM_RECORD_DELETE_UNSUPPORTED`，之后 GET 记录仍 200、revision 不变；验收报告把「类型/版本退役/删除」写为 N/A（P5 之前不支持），不得记 PASS。
10. **跨类型平台记录**：`GET semantic-data-api/catalog` 8 条全部无 `workspaceActive`、三条 active=true 的情况下：UI（或组件单测）平台记录类型选择器应能列出/切换到 `ot-demo-0001` 与 `ot-acc-retest1212` 等所有 active 类型；对 ot-demo-0001 的 `DEV-ACC-b` 读回仍可编辑；新建/编辑记录时页面显示的活动模型应是所选类型对应 active 版本；跨类型切换后不串数据。API 侧补充对另一类型（如 `ot-acc-retest1212`）写入/读回用例（唯一 runId，注意清理）。修复未上线前把该项标 FAIL/已知缺陷，不把“平台记录通过”写成全类型通过。
11. **公共面断言（加进 `ci_client.public_check` 或独立 release-smoke）**：默认系统信任校验 TLS 成功；证书 SAN 含目标主机/IP 且 `notAfter - now > 48h`；HTTP → 308 HTTPS；`/`、`/login` 200 HTML 且 title 非空；`/` 中所有 `src`/`href` 静态资源 200 且 Content-Type 非 `text/html`、内容非空；`/workbench`（`Accept: text/html`，manual）303 → 以 `/login` 开头；`/auth/config` 200 mode=account；`release.json` 200 且 revision == 刚部署完整 SHA；受保护 API 匿名 401。`verify.mjs` 继续走 loopback 作为服务器内部健康检查，但发布后另跑一次公网 smoke。
12. **验收脚本自身**：修正 `run-lifecycle.mjs` 的 `pageSize=200` 断言与过时工作区 active 断言；`sample` 必须由实际观测计算，`out.ok = samples.every(s=>s.passed)` 并在失败时 `process.exitCode=1`；登录前不要用无 cookie 的 Node fetch 判断会话；去掉 `NODE_TLS_REJECT_UNAUTHORIZED=0`/`--ignore-certificate-errors`；凭据/账号/类型由 env 传入；每个脚本有 dry-run 只读模式和统一结果聚合（PASS/FAIL/COUNT/退出码），一次运行一个未跟踪的 `runs/<timestamp>/` 输出目录；在 README 写明前置条件（凭据、登录尝试额度、会创建/不会删除的数据清单）。

---

## 5. 本轮执行与证据边界

- 本轮仅执行：只读文件阅读、`git` 查询、公开 HTTPS GET、携带本机既有会话的只读 GET、`ci_client.py --verify-public` 只读校验。**没有**发起任何 SSH 到生产、没有调用控制器 `release/rollback/status`、没有 `dev:restart`、没有执行迁移/数据库语句、没有写任何生产数据。
- 本报告是唯一写入仓库的文件：`verification/role-review-20261215/qa-release.md`。
- 凭据只用于本地请求，未在报告/命令输出中显示；报告不包含密码、token、cookie 或私钥。
- 建议 lead 决策点：① 是否先处理证书续期（只剩约 5 天）；② 后续修复是否要发到生产（若发，按 §2 走 OrcaTerm 临时授钥或恢复 Actions，且必须以**新 commit SHA** 发布）；③ 是否把「物化/回滚/权限审计/跨类型记录」纳入本轮修复的退出标准，或明确列为未验证边界。
