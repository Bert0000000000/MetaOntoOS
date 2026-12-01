# 独立 demo 栈技术架构与落地设计

| 项 | 内容 |
| --- | --- |
| 目标 | 按 Prism《演示工作区 + demo seed/reset 规格》交付一个「物料 360」客户演示环境，不污染开发/生产工作区 |
| 设计基线 | 仓库 main（设计时 `49f1c464`；落地必须 pin 一个完整 SHA 到 demo manifest）、本地固定实例 3103/3104、腾讯云生产 `192.144.136.178` |
| 依据 | `docs/discussions/2026-12-02-demo-workspace-seed-spec.md`、`docs/discussions/2026-12-02-product-audit-ontology-platform.md`、`docs/discussions/2026-12-02-technical-remediation-plan.md`、`backend/src/config.ts`、`scripts/development.mjs`、`scripts/ontology-storage-core.mjs`、`scripts/demo-gate.mjs`、`infra/tencent/*` |
| 边界 | 只出设计；本轮未改代码、未部署、未造数、未做生产操作 |
| 结论标注 | 「已验证」= 本轮读代码/读配置/本机只读实测；「推断」= 基于代码与资源数据的判断；「未验证」= 需落地或生产窗口实测 |

## 0 结论摘要

1. **“独立 demo 栈”在代码层是支持的，但“独立 PG database”不是。** `backend/src/config.ts:121` 硬性要求 `databaseUrl` 必须是 `127.0.0.1|localhost:56422/postgres`、角色 `metaontoos_ontology_app`；没有“运行时新建 workspace”的产品入口。要独立 PG database，只有两条路：**改代码放宽校验**（本轮明确不做）或**把 demo 后端放进容器/独立主机，让它在自己的 127.0.0.1:56422 上连独立 PG**。因此本地推荐 **A1 同库独立 workspace**，腾讯云推荐 **A2 新主机独立栈**。
2. **本地 A1 是零后端代码、当天可起的最短路径**：同一 PG 集群/`postgres` 库、同一 Neo4j 实例但 namespace=`metaontoos_demo`、同一 Supabase Storage 但 bucket=`metaontoos-demo`、独立后端 3108 + 独立网关 3107、`workspaceId=demo-ontology`。隔离靠 `workspaceId + RLS + Neo4j namespace + bucket`，不是物理库隔离；必须如实标注。
3. **腾讯云推荐新主机 A2，不建议在生产主机上再起一套 PG。** 新主机有自己的 `127.0.0.1:56422`，天然满足代码约束；demo 的 PG/Neo4j/MinIO/API 与生产完全分开，reset 可以用整库恢复，客户演示风险最低。备选是同主机 A1（省钱，但共享 PG/Neo4j，reset 只能逻辑清理）。
4. **基线 fixture 可以走真实发布路径，但不能直接改 active 指针。** 推荐：`demo-model-1.0.template.json` → 导入资产后替换 asset/binding ID → `saveModel`（新版本，`expectedRevision=0`）→ 版本 `check` 接口 → `publishModel`；manifest 标 `seeded:true`、`releaseMode:"fixture"`。7 条正式 release 作为 fixture 写入 `sections.releases`/`sections.source.releases`，`publishedBy:"demo-seed"`；**不**直接写 Cypher active。
5. **现场 1.0→1.1 有一个语义必须先澄清**：Prism 规格写“只改物料安全库存 500→520”，这听起来是**实例数据变更**，不会产生模型版本 1.1。若要做 1.0→1.1，应改**物料对象的定义**（如新增/修改安全库存预警属性或校验），再走 `publishObjectRelease`；实例 500→520 另做一步数据演示。详见 §4.4。
6. **有一个跨角色冲突要先解决**：`scripts/demo-gate.mjs` 的 `CONSIST-C5` 要求 **≥3 个已发布应用**，Prism 规格只有 **2 个应用**。不解决，seed 做完门禁仍会 FAIL；建议补第 3 个应用或由 Prism/Sentinel 调整阈值，不能带着冲突验收。

## 1 设计输入与硬约束

### 1.1 已验证的代码/配置事实

| 事实 | 证据 | 对 demo 栈的影响 |
| --- | --- | --- |
| `workspaceId` 是进程级运行配置，所有仓储按 `config.workspaceId` 过滤 | `backend/src/config.ts:75`；`shared/repository.ts:27` | “新 workspace”= 新进程 + 新配置；不能在 3103 里插一行 |
| `databaseUrl` 必须是 `127.0.0.1|localhost:56422/postgres`、角色 `metaontoos_ontology_app` | `backend/src/config.ts:121` | **独立 PG database 被硬约束挡住**；同库不同 workspace 可行 |
| `operatorId` 可独立配置，`workspaceId` 允许 `demo-ontology` | `config.ts:75,121` 正则 | demo 可用 `demo-operator` / `demo-ontology` |
| Neo4j `namespace` 是一等配置，所有图查询按 namespace+workspaceId 过滤 | `config.ts:93`；`ontology-kernel/neo4j/store.ts` 全量 `{namespace,workspaceId}` | 同一 Neo4j 实例可用 `namespace=metaontoos_demo` 逻辑隔离 |
| 对象存储 bucket 可配置；storage key 含 workspaceId | `storage/object-storage-config.ts:9-13` | 同 Supabase Storage 可换 bucket；即使同桶也按 `demo-ontology/` 前缀隔离 |
| 本机固定实例：PG 56422/postgres、Neo4j 57443 namespace `metaontoos_local`、Auth 56421、Storage bucket `originals` | 私有 `backend-config.json` 非秘密字段；本轮只读 | demo 可复用这些服务，换 workspace/namespace/bucket/端口 |
| 本机 3107/3108 空闲 | `Get-NetTCPConnection` 本轮实测 | 本地 demo 用 3107/3108 |
| `scripts/development.mjs` 只读 `development.json`，强制 main、固定 3103/3104/`local-ontology`、写 `instance.json` | `scripts/development.mjs:15-19,66-81` | **不能直接复用**；需要新的 `demo-development.mjs` 或参数化启动器 |
| `start-personal-runtime.mjs` 支持 env 覆盖端口/配置/运行时根/平台目录 | `integrations/dsh-workbench/scripts/start-personal-runtime.mjs:10-33` | 可作为 demo 网关启动器复用 |
| `scripts/demo-gate.mjs` 已实现五中心清洁度 + 版本一致性 + 三对象实例 + 应用数检查 | `scripts/demo-gate.mjs` | 可直接对 demo 3107 跑；但要求 ≥3 应用，与规格 2 冲突 |
| 生产发布控制器/`release.sh` 硬编码 `/srv/metaontoos` | `infra/tencent/release.sh:5`、`install_runtime.py:40-98` | demo 同主机/新主机都需要独立的 demo 发布目录/控制器，不能复用生产控制器 |
| 生产 compose 的 PG/Auth/Neo4j/MinIO 端口都是 loopback | `infra/tencent/compose.yml` | 新主机可照搬拓扑；同主机 A1 只能复用现有端口/服务 |

### 1.2 三个不可误判的边界

1. **“独立 workspace”不等于“独立数据库”。** 同一 `postgres` 库里可以有 `local-ontology`、`cloud-platform`、`demo-ontology` 多行；RLS 是边界，测试必须证明 demo 进程看不到其他 workspace。
2. **Neo4j Community 没有多 database。** 同实例靠 `namespace` 属性隔离；所有查询必须带 namespace；如果代码漏了，逻辑隔离会破。新主机 A2 用独立 Neo4j 实例/卷，没有这个风险。
3. **不要为了 demo 放宽生产配置校验。** `config.ts` 的 DB 约束是生产安全边界；为 demo 加 `allowDemoDatabase` 会扩大所有部署的攻击面。A2 用独立主机/容器绕过约束，不改代码。

## 2 本地 demo 栈

### 2.1 推荐拓扑：A1 同库独立 workspace（零后端代码）

```text
┌───────────────────────────── Windows 本机 ─────────────────────────────┐
│                                                                        │
│  3103 固定平台（local-ontology）        3107 demo 平台（demo-ontology） │
│    └─ 3104 固定 API                       └─ 3108 demo API               │
│         │                                      │                       │
│         ├─ PG 127.0.0.1:56422/postgres ────────┤ 同一库，不同 workspace  │
│         ├─ Neo4j 127.0.0.1:57443 ──────────────┤ 同实例，namespace 不同  │
│         │   namespace=metaontoos_local         │   namespace=metaontoos_demo
│         ├─ Auth 127.0.0.1:56421 ───────────────┤ 同一 GoTrue，账号全局   │
│         └─ Supabase Storage ───────────────────┤ bucket 不同             │
│             bucket=originals                   │   bucket=metaontoos-demo│
│                                                                        │
│  运行目录：D:/Hermes/Runtime/MetaOntoOS/demo/                           │
│  配置：demo/backend-config.json（0600，不提交）                          │
└────────────────────────────────────────────────────────────────────────┘
```

| 项 | 固定值 | 说明 |
| --- | --- | --- |
| workspaceId | `demo-ontology` | 进程级；不能与 `local-ontology`/`cloud-platform` 共用 |
| operatorId | `demo-operator` | 与 workspace 配对；RLS 检查两者 |
| 平台端口 | `3107` | 独立网关/工作台；3103 不动 |
| API 端口 | `3108` | 独立后端；3104 不动 |
| PostgreSQL | `127.0.0.1:56422/postgres` | 同一库；靠 workspace_id + RLS 隔离 |
| Neo4j | `http://127.0.0.1:57443`，namespace `metaontoos_demo` | 同一实例；逻辑隔离 |
| Auth | `https://127.0.0.1:56421` | 同一 GoTrue；demo 账号按 workspace 记录隔离 |
| Storage | Supabase Storage，bucket `metaontoos-demo` | 独立 bucket；key 仍含 workspaceId |
| 运行根 | `D:/Hermes/Runtime/MetaOntoOS/demo` | 实例 receipt、日志、personal runtime、baseline |
| 配置 | `D:/Hermes/Runtime/MetaOntoOS/demo/backend-config.json` | 0600；不提交 |
| 构建产物 | `D:/Hermes/Runtime/MetaOntoOS/demo/build` | website/plugin；不覆盖 3103 的 `dist` |

> **隔离口径：** 进程、端口、配置、运行目录、构建产物与 3103/3104 **完全隔离**；PG/Neo4j/Auth/Storage 是**逻辑隔离**（workspace + RLS / namespace / bucket / 账号），不是物理隔离。若要求“连数据库/图库都物理独立”，本地必须走 A2 容器或另起主机，见 §3.3。

### 2.2 启动/停止

**新增** `scripts/demo-development.mjs`（不复用 `development.mjs`），读取 `demo/demo.json`：

```json
{
  "schemaVersion": 1,
  "sourceRoot": "D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology",
  "runtimeRoot": "D:/Hermes/Runtime/MetaOntoOS/demo",
  "host": "127.0.0.1",
  "platformPort": 3107,
  "apiPort": 3108,
  "platformDirectory": ".local/demo",
  "workspaceId": "demo-ontology",
  "operatorId": "demo-operator",
  "pinSha": "<demo freeze SHA>"
}
```

命令：

```powershell
npm run demo:start     # 构建（或复用 pin 构建）→ 起 3108 API → 起 3107 网关 → 写 demo/instance.json
npm run demo:status
npm run demo:stop      # 只停 demo 进程，保留数据
npm run demo:restart
```

启动器职责：

1. 校验 `demo/demo.json` 的 sourceRoot 与当前 checkout 一致、端口 3107/3108 不同且空闲、workspaceId=`demo-ontology`、runtimeRoot 在源码目录外。
2. 读取 `demo/backend-config.json`，调用 `backend/src/config.ts` 的 `readConfig` 做同样的严格校验；额外要求 `demo===true`、`workspaceId===demo-ontology`、`ontologyKernel.namespace===metaontoos_demo`、`objectStorage.bucket===metaontoos-demo`。
3. 构建/复用 demo 产物：
   - website → `runtimeRoot/build/website`；
   - workbench plugin → `runtimeRoot/build/plugin`；
   - 不写 `frontend/apps/website/dist`，不覆盖 3103。
4. 启动 API：`METAONTOOS_API_CONFIG=demo/backend-config.json`，端口 3108；等待 `/health`。
5. 启动网关：复用 `start-personal-runtime.mjs`，设置
   - `METAONTOOS_DSH_PORT=3107`
   - `METAONTOOS_ONTOLOGY_CONFIG=demo/backend-config.json`
   - `METAONTOOS_PLATFORM_DIR=.local/demo`
   - `METAONTOOS_PERSONAL_RUNTIME_ROOT=runtimeRoot/personal-dsh`
   - `METAONTOOS_ACTIVE_RUNTIME_FILE=runtimeRoot/active-runtime.json`
   - `METAONTOOS_WEBSITE_ROOT=runtimeRoot/build/website`
6. 若 Auth/Storage 走本机 HTTPS（56421），复用固定实例的本地 CA bundle（`NODE_EXTRA_CA_CERTS`），不要把 `NODE_TLS_REJECT_UNAUTHORIZED=0` 带进 demo。
7. 写 `runtimeRoot/instance.json`，记录 pid/createdAt/marker/revision；停止时校验进程身份，不杀未登记进程。

> `start-personal-runtime.mjs` 会检查 `config.origin === http://127.0.0.1:${raw.port}`；demo API 端口 3108 必须与配置一致。网关 3107 只负责浏览器入口，不改变后端 origin。

### 2.3 配置模板（非秘密）

`demo/backend-config.example.json` 只放形状，真实文件放运行目录：

```json
{
  "demo": true,
  "port": 3108,
  "workspaceId": "demo-ontology",
  "operatorId": "demo-operator",
  "webOrigin": "http://127.0.0.1:3107",
  "databaseUrl": "postgres://metaontoos_ontology_app:<password>@127.0.0.1:56422/postgres",
  "apiToken": "<32+ chars>",
  "vaultKey": "<43 chars>",
  "auth": {
    "url": "https://127.0.0.1:56421",
    "anonKey": "<...>",
    "serviceRoleKey": "<...>",
    "bootstrapEmail": "demo.admin@metaontoos.demo",
    "bootstrapTokenHash": "<sha256>",
    "devLogin": {"email": "demo.admin@metaontoos.demo", "password": "<...>"}
  },
  "ontologyKernel": {
    "provider": "neo4j",
    "origin": "http://127.0.0.1:57443",
    "username": "neo4j",
    "password": "<...>",
    "namespace": "metaontoos_demo"
  },
  "objectStorage": {
    "origin": "https://127.0.0.1:56421",
    "serviceKey": "<...>",
    "bucket": "metaontoos-demo"
  },
  "legacyModeling": {"mode": "retired"}
}
```

注意：

- `devLogin` 只允许本地 demo；腾讯云 demo 配置必须删除，改用登录页/种子密码。
- `demo:true` 是脚本守卫标记；`readConfig` 不拒绝未知顶层字段，后端会忽略它，seed/reset 用它拒绝非 demo 目标。
- `auth.bootstrapEmail` 必须是 `demo.admin@metaontoos.demo`，不能是生产管理员。
- 密码/密钥只进运行目录 0600，不写仓库、不进 manifest。

### 2.4 现有脚本复用 / 新增

| 能力 | 复用 | 新增/改造 | 说明 |
| --- | --- | --- | --- |
| 后端启动 | `backend/src/main.ts` | `scripts/demo-development.mjs` | 新启动器，不碰 `development.json` |
| 网关/个人运行时 | `start-personal-runtime.mjs`（env 覆盖）；固定实例已构建的 personal runtime 镜像（同 pin 时复用） | pin 变化时用 `build-personal-runtime.mjs` 重建 | 3107/3108 + demo runtime root；镜像 tag 记录到 manifest |
| 构建 website/plugin | `scripts/development.mjs` 中的 build 步骤；`integrations/dsh-workbench/scripts/build.mjs` | 抽到 demo 构建脚本，输出到 demo runtime | 不覆盖固定实例产物 |
| Neo4j 资源 | 复用 `metaontoos-local-neo4j` | — | namespace `metaontoos_demo`；不新建容器 |
| PG | 复用 56422/postgres | — | 同库不同 workspace；不加 DB |
| Auth | 复用 56421 | — | 同一 GoTrue；demo 账号独立 |
| Storage | 复用 Supabase Storage | 建 bucket `metaontoos-demo` | 独立 bucket |
| 进程守护 | `scripts/development-process.mjs` 的 track/identity 思路 | demo 版 receipt | 防止误杀 3103/3104 |
| 质量门禁 | `scripts/demo-gate.mjs` | 包装/参数化 | 见 §5 |
| 数据 seed | 现有 API/命令 | `backend/scripts/demo-seed.mjs` | 新脚本 |
| 验证 | `scripts/demo-gate.mjs` | `backend/scripts/demo-verify.mjs` | 计数/manifest/三次刷新 |
| reset | — | `backend/scripts/demo-reset.mjs` | A1 逻辑 reset；A2 物理 restore |

### 2.5 本地 A1 的 reset（必须说清弱点）

A1 没有独立 PG database，**不能**对整库 `pg_dump`/restore（会覆盖 3103 固定实例）。reset 只能做「只清 demo workspace」的逻辑恢复：

1. 停 3107/3108；
2. 用私有的管理员连接（`backend/.local/migration-admin.json` 或 demo 专用管理员），按 FK 顺序 `DELETE FROM ... WHERE workspace_id='demo-ontology'`；先子表、后 `metaontoos_ontology.workspaces`、最后 `metaontoos_shared.workspaces`；
3. 删除 Neo4j 中 `namespace='metaontoos_demo' AND workspaceId='demo-ontology'` 的节点/关系；
4. 清空 `metaontoos-demo` bucket；
5. 起 3107/3108，重跑 `demo-seed`；
6. 用 baseline manifest 比对 digest/计数；连续两次 reset 必须一致。

GoTrue 用户是全局的：A1 reset **不要**删共享 Auth 里的账号（可能误伤其他 workspace）；demo 5 个邮箱按确定性复用。若确实要清，先按邮箱前缀 `demo.*@metaontoos.demo` 精确定位，确认不是生产账号，再走 Auth admin API。

风险：

- 需要维护一份**表清单与 FK 顺序**（49 个迁移、多 schema）；漏表会留下脏行。
- 不能证明“没有删到别的 workspace”；脚本必须每条 SQL 都带 `workspace_id`，并在事务里先断言只命中 demo。
- 若演示要求“绝对可回滚”，A1 不够；应上 A2（独立 PG/Neo4j/主机）或本地 Docker A2。

> 这是本地 A1 的主要技术债。腾讯云推荐 A2，正是为了避免这个债进入客户演示。

## 3 腾讯云 demo 栈

### 3.1 推荐拓扑：新主机 A2（独立栈）

```text
腾讯云（新轻量主机，独立公网 IP/域名）
┌──────────────────────────────────────────────────────────────┐
│ nginx :443  demo.example.com  ──►  127.0.0.1:9081 demo 网关   │
│                                      └─ 127.0.0.1:3105 demo API
│                                           ├─ PG 127.0.0.1:56422
│                                           ├─ Auth 127.0.0.1:56420/56421
│                                           ├─ Neo4j 127.0.0.1:56643
│                                           └─ MinIO 127.0.0.1:59000
│ 目录：/srv/metaontoos-demo/{releases,current,previous,shared,state,backups}
└──────────────────────────────────────────────────────────────┘
```

| 项 | 推荐值 | 说明 |
| --- | --- | --- |
| 主机 | 新轻量主机，4 vCPU / 8 GB / 100 GB SSD | 与生产完全隔离；资源估算见 §3.2 |
| 域名 | `demo.<客户域名>` 或独立演示域名 | 需 DNS + 证书；不要复用生产 IP 证书 |
| nginx | 443 → 9081；80 仅 ACME | 与生产同样的安全头/同源策略 |
| API | 3105（loopback） | 独立 systemd `metaontoos-demo-api` |
| 网关 | 9081（loopback） | 独立 systemd `metaontoos-demo-web` |
| PG | 56422（loopback），独立 PG 实例/卷；**库名仍为 `postgres`**（满足 `config.ts`） | 独立主机天然满足 `config.ts` 约束；物理隔离靠主机/卷，不靠库名 |
| Auth | 56420/56421（loopback） | 独立 GoTrue；不与生产共享账号 |
| Neo4j | 56643（loopback），独立容器/卷 | Community 单库，但整实例独立 |
| MinIO | 59000（loopback），独立 bucket | 独立卷 |
| 发布 | 受限 SSH `metaontoos-demo-ci`：`release <SHA> <sha256>` / `status` / `rollback` | 独立 key，不复用生产 key |
| 备份 | PG dump + Neo4j dump/冷拷贝 + MinIO mirror + baseline | 见 §3.4 |

### 3.2 资源估算（推断，需在目标主机实测）

参考本机只读实测（2026-12-02）：

| 组件 | 本机实测 | demo 估算（Linux） |
| --- | ---: | ---: |
| Neo4j（1.5 CPU / 1536 MiB 限制） | 655 MiB | 0.8–1.2 GiB |
| Supabase PG（仅 db） | 153 MiB | 0.3–0.6 GiB（含连接/缓存） |
| Supabase Auth | 44 MiB | 0.1–0.2 GiB |
| MinIO | 未单测（本机走 Supabase Storage） | 0.15–0.3 GiB |
| demo API Node | 120 MiB working set / 175 MiB private | 0.3–0.5 GiB |
| demo 网关 Node | 58 MiB / 99 MiB | 0.15–0.3 GiB |
| personal runtime（每活跃账号） | 464 MiB | 0.5–0.7 GiB |
| OS/Docker/日志 | — | 0.8–1.0 GiB |

- **最小 4C8G**：1–2 个演示者同时在线（1–2 个 personal runtime）时约 4.5–5.5 GiB，8 GiB 有余量。
- **2C4G 不够**：Neo4j + PG + API + 网关 + 1 个 personal runtime 已接近 3.5–4 GiB，构建/备份会 OOM。
- 磁盘：镜像 3–5 GiB、release 2–3 份 1–2 GiB、PG 2–5 GiB、Neo4j 1–2 GiB、MinIO 2–5 GiB、备份 5–10 GiB、日志 1 GiB → **100 GiB 推荐，最低 60 GiB**。
- 若 5 个身份同时登录（5 个 personal runtime）：再加 2–3 GiB；建议演示时只让 1 个主账号登录，其他身份按需切换，或把 personal runtime 池预热 1 个。

**同主机 B1 的增量**（不新建 PG/Neo4j，只加 demo API/网关/personal runtime）：内存约 **+0.9–1.8 GiB**（API 0.3–0.5 + 网关 0.15–0.3 + 1–2 个 personal runtime 0.5–1.4），磁盘约 **+5–10 GiB**（release/seed/backup）。上线前必须用 `free -m`/`docker stats` 确认生产主机余量；生产主机规格本轮未验证。

### 3.3 备选拓扑

| 方案 | 形态 | 优点 | 缺点 | 建议 |
| --- | --- | --- | --- | --- |
| **A2 新主机**（推荐） | 独立轻量主机 + 独立 PG/Auth/Neo4j/MinIO/API/网关 | 物理隔离；reset 可整库恢复；不碰生产；客户演示可信 | 多一台主机/证书/DNS；发布控制器要新装 | 客户正式演示首选 |
| B1 生产同主机 + A1 逻辑隔离 | 复用生产 PG/Neo4j/Storage；demo API 3105 + 网关 9081 + namespace/bucket | 省钱、上线快；不新增主机 | 共享 PG/Neo4j；RLS 是唯一边界；reset 只能逻辑清理；生产资源被 demo 占用 | 只在预算/时间硬约束时用；需用户书面接受风险 |
| B2 生产同主机 + demo 容器独立 PG | demo API/PG/Auth/Neo4j 全容器化，独立 network namespace/卷 | 物理隔离且不新增主机 | 需新建 API 镜像/Compose/端口/存储；运维复杂；与生产共享内核/内存 | 技术上可行，但不比新主机省多少；不推荐首发 |

> 结论：**客户正式演示用 A2 新主机**；本地开发用 A1；B1 只作为 deadline 兜底，且必须让用户知道“共享 PG/Neo4j + 逻辑 reset”的风险。

### 3.4 发布、备份、回滚

**发布**：

1. demo 主机安装 Docker、Node 24、nginx、独立 `/srv/metaontoos-demo`；
2. 安装独立受限接收器 `metaontoos-demo-ci`（forced command：`release <SHA> <sha256>`、`status`、`rollback`），只授权 demo 部署公钥；
3. `bundle.py --sha <demo-pin>` 生成 bundle；`ci_client.py`/demo 专用 client 上传；
4. demo `release.sh`：`pg_dumpall` → 迁移（首次全量；后续按 manifest）→ 切换 `current` → 重启 demo API/网关 → `verify.mjs` + `demo-verify`；
5. 回执写 `/srv/metaontoos-demo/state/current-release.json`，公网 `/_metaontoos/release.json` 必须等于 pin SHA。

**备份**：

| 层 | 时机 | 方式 |
| --- | --- | --- |
| PG | 每次 release、seed 前、演示前 | `pg_dump -Fc postgres`（demo 实例）→ `/srv/metaontoos-demo/backups/` |
| Neo4j | seed 前、演示前 | `neo4j-admin database dump`（停写）或冷拷贝卷 |
| MinIO | seed 前、演示前 | `mc mirror` bucket → backup 目录 |
| 配置 | 变更前 | `backend-config.json` 0600 备份，不含明文进仓库 |
| baseline | seed 成功后 | `demo/seed/baseline/` + manifest digest；只读 |

**回滚**：

- 应用：`metaontoos-demo-ci rollback` 恢复 `previous`；DB 不自动回滚。
- demo 数据：停 API → 恢复 baseline PG/Neo4j/MinIO → 起 API → `demo-verify`；这是 A2 的核心优势。
- 生产隔离证据：reset 前后生产 `release.json`、生产 workspace 计数、生产 bucket 清单不变。

## 4 版本基线构造

### 4.1 目标状态

| 项 | 目标 |
| --- | --- |
| modelId | `demo-ontology` |
| active version | `1.0` |
| 对象/关系 | 7 / 7（Prism 规格 §4.1） |
| 实例/关系实例 | 146 / 216（Prism 规格 §4.2） |
| 正式对象版本 | 7 个 `1.0`，`publication:"formal"`、`simulated:false` |
| 数据服务 | 3 个 published，绑定 `1.0` |
| 应用/动作/流程 | 2 应用 / 3 动作 / 2 流程（但见 §6 的 3 应用门禁冲突） |
| 知识/身份 | 3 篇 / 5 身份 / 2 组 / 1 策略 |

### 4.2 基线 fixture 的口径（推荐）

**允许 fixture，但必须由真实发布路径生成**：

1. `demo/seed/demo-model-1.0.template.json` 是**人工审阅的模型定义模板**：7 对象/7 关系/属性/绑定/动作/流程/语义/release 日志；assetId、bindingId、sourceId 用占位符。
2. seed 先导入工作簿，拿到 7 个资产 ID，再替换模板占位符，生成 `runtimeRoot/seed/demo-model-1.0.json`。
3. 通过内核命令发布：
   - `POST /ontology-kernel-api/commands` `saveModel`，`operationId=demo-seed:model:1.0`，`expectedRevision=0`；
   - `GET /ontology-kernel-api/models/{modelId}/versions/{version}` 读回 revision；
   - `POST /ontology-kernel-api/models/{modelId}/versions/{version}/check`（版本校验接口，不是命令）；
   - `publishModel`，`expectedRevision=draft revision`；成功后 active=`1.0`。
4. release 日志作为 fixture 写入 `sections.releases` 与 `sections.source.releases`：`objectId/objectName/objectKey/version:"1.0"/publication:"formal"/simulated:false/publishedAt（确定性） / publishedBy:"demo-seed"/note:"演示基线"/snapshot/snapshotDigest`。
5. 幂等：若 `1.0` 已存在且 digest 与 manifest 一致，跳过；若 digest 不同，**停止并要求先 reset**，不要覆盖已发布版本。
6. manifest：
   ```json
   {
     "seeded": true,
     "releaseMode": "fixture",
     "modelId": "demo-ontology",
     "version": "1.0",
     "revision": 2,
     "digest": "…",
     "releaseCount": 7,
     "objectCount": 7,
     "relationCount": 7,
     "instanceCounts": {"material":24,"inventory":48,"warehouse":2,"supplier":8,"purchaseOrder":8,"purchaseOrderLine":24,"bom":32},
     "relationInstanceCount": 216,
     "demoPin": "<full SHA>",
     "generatedAt": "2026-12-02T…Z"
   }
   ```
   > `revision` 以 publish 回执为准：新版本 `saveModel` 为 1，`publishModel` 后 active 记录为 2；不要手写。
   > `manifest.digest` 只覆盖模型 digest、release 内容、实例/关系计数、服务/应用/身份 ID 等业务内容，**不覆盖 `generatedAt`**；否则连续两次 reset 的 digest 不可能一致。
7. **禁止**：直接写 Cypher `OntoKernelActiveModel`、直接 SQL `UPDATE` active、把 `archive` 的 `working` 直接当 active。seed 脚本只能调 `/commands` 和业务 API；代码审查/Sentinel 门禁可静态扫描 `MATCH (a:OntoKernelActiveModel`/`setActiveModel` 写入。

**替代方案（更严格但更慢）**：先发布一个最小 active `0.9`（1 个对象），再对 7 个对象逐个 `publishObjectRelease` 到 `1.0`。这样 7 条 release 是真实对象发布产生，不是 fixture；代价是 7 个中间快照、每个对象都要构造只改目标对象的 source draft，预计 +1–2 人日，且 `OBJECT_SCOPE_VIOLATION`/`NO_OBJECT_CHANGES` 风险更高。**推荐首发用 fixture，现场 1.1 用一次真实 `publishObjectRelease` 证明路径。**

### 4.3 现场 1.0→1.1 的可行性

代码层可行：`publishObjectRelease` 在 `backend/src/ontology-kernel/service.ts:96+` 已实现，要求 active 存在、source 为 draft、只改目标对象、目标对象确实有变化；成功后生成新整模型快照并移动 active。但 demo 栈未实测，需彩排。

演示前置：

1. 从 active `1.0` 克隆一个 draft `1.1-source`（只读 active → `saveModel` 新版本，或 UI“复制版本”）；
2. 只改物料对象的一处**模型定义**（推荐新增属性 `property-poc-material-safety-stock-warning` 或调整安全库存校验规则；不要改实例数据）；
3. `publishObjectRelease`，`payload.version="1.1"`、`source={modelId:"demo-ontology",version:"1.1-source",revision:<draft revision>}`、`expectedRevision=<active record revision>`；
4. 校验 active=`1.1`、release 日志 8 条、影响分析显示 `演示·物料主数据` + `演示·物料安全库存变更` 两个消费者；
5. reset 回 `1.0` baseline。

### 4.4 必须先澄清的语义：模型版本 vs 实例数据

Prism 规格 §3.3 写“只改物料安全库存量 500→520，走正常发布到 1.1”。这里有一个产品语义问题：

- 如果 500→520 是**物料实例记录的值**，它是对象数据写入，不会创建模型版本 `1.1`；演示话术不能同时说“数据改了、模型版本也升了”。
- 如果 500 是**属性定义的默认值/校验阈值**，改它才是模型变更，才能 `publishObjectRelease` 到 `1.1`。

建议演示拆成两幕：

1. **模型版本幕**：改物料对象的定义（新增/修改安全库存预警属性），发布 `1.1`；讲“版本、diff、影响分析、回滚”。
2. **实例数据幕**：改 MAT-3001 的库存可用量 20→25 或物料安全库存实例值 500→520；讲“对象数据写入、审计、读回”，明确不产生模型版本。

如果 Prism 坚持“一次动作同时改数据 + 升版本”，需要产品重新定义“对象版本发布是否包含实例数据”；当前代码口径是**对象版本发布冻结模型定义，不冻结实例值**，不能混讲。

## 5 seed/reset 实现边界

### 5.1 现有 API/命令 vs 新脚本

| 能力 | 现有 API/命令 | 新脚本 | 是否需要后端新能力 |
| --- | --- | --- | --- |
| 启动 demo 进程/workspace | 无 createWorkspace；靠进程配置 + 首次请求自动建 workspace | `scripts/demo-development.mjs` | **不需要，也不做**运行时建 workspace |
| 初始化管理员 | `POST /metaontoos-platform/auth/initialize`（bootstrap token） | seed 脚本引导 | 不需要 |
| 创建 4 个业务账号 | `POST /auth/accounts`（管理员会话） | seed 脚本 | 不需要 |
| 5 身份/2 组/角色/策略 | `POST /shared-api/commands`（`member-save`/`role-save`/`group-save`/`policy-save`/publish） | seed 脚本 | 不需要 |
| 导入工作簿 7 sheet | `POST /data-api/integration/imports` | seed 脚本 | 不需要 |
| 7 个对象绑定 | 模型 `sections.source.bindings`（随 saveModel 写入） | seed 脚本生成模板 | 不需要 |
| 发布 1.0 | `POST /ontology-kernel-api/commands`：saveModel/publishModel；版本校验走 `/models/{id}/versions/{v}/check` | seed 脚本 | 不需要 |
| 146 实例/216 关系 | `POST /data-api/semantic/mapping/checks` + `runs/:id/apply`；若关系映射不支持，用 `putObject`/`putRelation` 命令 | seed 脚本 | 不需要（关系映射能力**未验证**） |
| 3 数据服务 | `POST /data-api/services` + `services/:id/publish` | seed 脚本 | 不需要 |
| 2 应用/3 动作/2 流程 | 动作/流程随模型；应用 `POST /application-api/apps/save` + `publish` | seed 脚本 | 不需要 |
| 3 篇知识 | 现有 knowledge API（文档/入库） | seed 脚本 | 不需要 |
| 3 条提案 | `POST /application-api/proposals` + confirm/execute/compensate | seed 脚本 | 不需要 |
| 清洁度/一致性门禁 | `scripts/demo-gate.mjs` | 包装脚本 | 不需要 |
| reset A2 | 无产品 API | `demo-reset`：停 API → 恢复 PG/Neo4j/MinIO baseline → 起 API → verify | 不需要 |
| reset A1 | 无产品 API | `demo-reset`：按 workspace 逻辑删除 + Neo4j namespace 清理 + bucket 清理 | 不需要，但脆弱 |

### 5.2 seed 步骤（幂等）

| 步 | 动作 | 幂等键/断言 |
| --- | --- | --- |
| S0 | 守卫 + 确保 `metaontoos-demo` bucket 存在（A1 用 Supabase Storage API；A2 用 `mc mb`）；`demo=true`、`workspaceId=demo-ontology`、namespace=`metaontoos_demo`、bucket=`metaontoos-demo`、端口 3108 | 失败退出 2 |
| S1 | bootstrap 管理员（若不存在）；登录拿会话 | 邮箱唯一；已有则登录 |
| S2 | 建 5 身份/2 组/角色/策略 | shared command revision 幂等 |
| S3 | 导入工作簿 → 7 资产 | `operationId=demo-seed:import:<sha256>`；同名资产复用 |
| S4 | 生成 `demo-model-1.0.json`（替换 asset/binding 占位符） | 模板 digest + asset IDs |
| S5 | `saveModel` → 版本 `check` 接口 → `publishModel` | `operationId=demo-seed:model:1.0`；active=1.0 |
| S6 | 7 个映射 run → 实例/关系 | `runId` 幂等；计数 24/48/2/8/8/24/32；关系 216 |
| S7 | 3 数据服务创建/发布 | 服务名唯一；`modelVersion=1.0` |
| S8 | 2 应用 + 3 动作 + 2 流程 | 动作/流程随模型；应用 published |
| S9 | 3 提案 → pending/succeeded/compensated | 走真实 confirm/execute/compensate |
| S10 | 3 知识文档 + 入库 | 来源资产存在；chunk 9–15 |
| S11 | 生成 manifest；`demo-gate` + `demo-verify` | 全 PASS 才算 seed 成功 |

### 5.3 reset 的两种实现

| 方案 | 适用 | 做法 | 风险 |
| --- | --- | --- | --- |
| **A2 物理 restore**（推荐云） | 独立 PG/Neo4j/MinIO/主机 | 停 demo API/网关 → `pg_restore` baseline → Neo4j dump/load → MinIO mirror → 起服务 → verify | 低；需要停机窗口（分钟级）；不影响生产 |
| **A1 逻辑 reset**（本地兜底） | 同库/同实例 | 停 demo API → 按 workspace_id 删 PG 行（FK 顺序）→ 删 Neo4j namespace → 清 bucket → 起服务 → reseed → verify | 中高；表清单/FK/RLS 复杂；必须两次 reset 验证 |

**A1 逻辑 reset 必须遵守：**

- 每条 SQL 都带 `workspace_id='demo-ontology'`；事务内先 `SELECT count(*)` 断言不会命中其他 workspace；
- 只删 `metaontoos_*` 中 demo 行；不 `TRUNCATE`、不 `DROP DATABASE`、不删生产 volume；
- Neo4j 只删 `namespace='metaontoos_demo' AND workspaceId='demo-ontology'`；
- bucket 只清 `metaontoos-demo`；
- 连续两次 reset 的 manifest digest/active/计数一致；
- 生产 `release.json`、生产 workspace 计数前后不变。

### 5.4 demo-gate 对齐（重要）

`scripts/demo-gate.mjs` 当前判据：

- 清洁度：五中心首屏/版本/服务/成员/AI 员工不得出现 `ZZ-/R7BIG/R8/F4/C8/验收/测试`；
- 一致性：active 可读、对象实例 >0、语义服务绑定 active、物料/库存/供应商有实例；
- **应用数 ≥3 个 published**（`CONSIST-C5`）。

Prism 规格只有 **2 个应用**，直接冲突。建议二选一：

1. **补第 3 个应用**：把供应商合规路线图提前为第 3 个只读/轻量应用（不增加主线复杂度）；
2. **调整门禁**：由 Prism/Sentinel 确认 2 个应用足够，把 `CONSIST-C5` 阈值改为 2，并在门禁说明里记录例外。

在冲突解决前，不要把“demo-gate PASS”作为 seed 完成条件。

## 6 风险与依赖

| # | 风险/依赖 | 影响 | 缓解 | 需要谁 |
| ---: | --- | --- | --- | --- |
| 1 | **独立 PG database 被 config.ts 硬约束** | 本地不能按 Prism 字面做独立库 | 本地 A1 同库 workspace；云端 A2 新主机独立 PG；不改生产校验 | Atlas/Chief |
| 2 | **A1 逻辑 reset 脆弱** | reset 可能残留/误删 | 只用于本地；云上用 A2；A1 reset 两次验证 + SQL 全带 workspace 断言 | Keel/Forge |
| 3 | **Neo4j namespace 是逻辑隔离** | 同实例下漏 namespace 会串数据 | 所有查询已带 namespace；新主机 A2 用独立实例；加隔离测试 | Keel |
| 4 | **关系映射能力未验证** | 216 条关系可能生成不了 | 先做 1 个关系映射 spike；不支持则用 `putRelation` 命令；禁止直写 Cypher | Vector/Keel |
| 5 | **1.0→1.1 语义混淆** | 演示话术与版本系统不一致 | 拆“模型版本幕”+“实例数据幕”；见 §4.4 | Prism/Atlas |
| 6 | **demo-gate 3 应用 vs 规格 2 应用** | seed 完成仍 FAIL | 补第 3 个应用或调阈值；先对齐再 seed | Prism/Sentinel |
| 7 | **5 身份/个人运行时资源** | 同主机内存不足；冷启动 80s | 演示只让 1 个主账号登录；其他账号按需切换；预热；A2 8GB | Harbor |
| 8 | **新主机/DNS/证书/预算/备案** | A2 无法按时就绪 | 先申请主机/域名；大陆主机域名需备案，未备案只能用 IP/端口或调整主机地域；证书 ACME；备选 B1 同主机 A1 | 用户/运维 |
| 9 | **demo 发布控制器新装** | 生产控制器不能复用 | 独立 `metaontoos-demo-ci` + 独立 key；或运维窗口手动 release | Harbor/Cipher |
| 10 | **品牌 HuntianOS vs MetaOntoOS** | 前端/演示材料不一致 | `brand-save` 写入 demo 共享配置；构建/官网标题统一；用户拍板 | Chief/用户 |
| 11 | **CI 账单/生产登录** | demo 不依赖生产，但生产验收依赖 | demo 本地/新主机不受 CI 影响；生产恢复另走 §2 技术方案 | Chief |
| 12 | **seed 误连生产** | 污染生产 | `demo:true` + workspace/namespace/bucket 三重守卫 + `--confirm-demo-only`；打印目标摘要 | Keel/Sentinel |

## 7 工作量估算与建议顺序

### 7.1 估算（人日）

| 阶段 | 内容 | 估算 | 依赖 |
| --- | --- | ---: | --- |
| L1 本地 A1 栈 | demo.json、启动器、配置模板、3107/3108 起停 | 0.5–1 | 无 |
| S1 基线 fixture | 7 对象/7 关系/绑定/动作/流程/7 release 模板 + 生成脚本 | 1–1.5 | Prism 规格 |
| S2 数据包/导入/映射 | 7 sheet xlsx、导入、7 映射、146 实例/216 关系 | 1.5–2.5 | 关系映射能力 |
| S3 服务/应用/知识/身份/提案 | 3 服务、2 应用、5 身份、3 知识、3 提案 | 1–1.5 | S1/S2 |
| V1 verify/reset | demo-gate 包装、计数/manifest/两次 reset | 1 | S1–S3 |
| C1 云新主机 A2 | 主机、Compose、systemd、nginx、控制器、证书 | 1.5–2 | 用户/运维 |
| C2 云 seed/彩排 | 云端 seed、demo-gate、30 分钟彩排 | 0.5–1 | C1/S1–S3 |
| 合计（本地+云 A2） | — | **6–9 人日** | 不含生产恢复 |

- 只做本地 A1：**4–6 人日**。
- 只做云 A2、复用本地 seed：**2–3 人日**（不含本地 seed 开发）。
- 若 A1 逻辑 reset 反复出问题，转向本地 Docker A2：**+1.5–2 人日**。

### 7.2 建议顺序

1. **D0**：定 A1/A2、品牌、演示日期；本地起 3107/3108 空栈；跑 `demo-gate` 空态（应 UNVERIFIED/FAIL，证明门禁能工作）。
2. **D1**：基线 fixture + 导入 + 发布 1.0；核对 7 对象/7 关系/7 release。
3. **D2**：7 映射 → 146/216；3 服务 + 2 应用 + 5 身份 + 3 知识。
4. **D3**：3 提案 + 1.1 演示彩排 + reset 两次；解决 3 应用门禁冲突。
5. **D4–D5**：云 A2 主机/发布/seed/彩排；客户演示冻结。
6. **演示前 24h**：`demo-gate` + `demo-verify` + 全量刷新 3 次；锁定 pin SHA 和 baseline。

## 8 待拍板

1. **本地/云端拓扑**：本地 A1（同库 workspace）+ 云端 A2（新主机）是否接受？还是云端也走 B1 同主机 A1（省钱但共享 PG/Neo4j）？
2. **新主机预算/域名/证书**：是否批准 4C8G/100GB 新主机和 `demo.` 域名？
3. **基线 fixture**：允许 `saveModel→publishModel` + 7 条 seeded release fixture，还是必须 7 次 `publishObjectRelease`？
4. **1.0→1.1 语义**：按“模型定义变更 + 实例数据另演”拆两幕，还是产品另有定义？
5. **应用数**：补第 3 个应用，还是把 `demo-gate` 阈值改为 2？
6. **品牌**：demo 对外用 HuntianOS 还是 MetaOntoOS？（技术侧只把它做成 `brand-save` 配置，不阻塞栈设计。）
7. **演示日期/冻结 SHA**：需要倒排；demo 栈必须 pin 一个完整 SHA，不能跟 main 漂移。

## 9 附：本设计的验证边界

**已验证（本轮只读/代码）：**

- `config.ts` 的 DB/workspace/Neo4j/Storage/Auth 校验；本机 3107/3108 空闲；本机 PG/Neo4j/Auth/Storage 拓扑；`development.mjs` 固定 3103/3104；`start-personal-runtime.mjs` env 覆盖；`demo-gate` 3 应用阈值；生产 `release.sh`/`install_runtime.py` 硬编码 `/srv/metaontoos`。
- 现有 API：`/auth/initialize`、`/auth/accounts`、`/data-api/integration/imports`、`/data-api/semantic/mapping/*`、`/data-api/services`、`/application-api/*`、`/ontology-kernel-api/commands`、`/shared-api/commands`。

**推断（需落地实测）：**

- 同库 A1 的 RLS + workspaceId 能隔离 demo；同一 Neo4j namespace 逻辑隔离可靠；同 GoTrue 多 workspace 账号可共存；资源估算；新主机 4C8G 足够。

**未验证（必须在 demo 栈实测）：**

- 关系映射是否支持 216 条关系（不支持则 `putRelation`）；`publishObjectRelease` 1.0→1.1 在 demo fixture 上可行；5 身份 personal runtime 冷启动/资源；A1 逻辑 reset 两次一致；云端 A2 的受限控制器/证书/DNS；客户 30 分钟主线。

---

*本文件只定义架构与落地边界，不含代码实现。数据落地、脚本、部署由 Forge/Keel/Vector 执行；生产恢复仍以 `docs/discussions/2026-12-02-technical-remediation-plan.md` 为准。*
