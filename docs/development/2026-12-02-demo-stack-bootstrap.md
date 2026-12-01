# 本地 A1 独立 demo 栈：可启动骨架落地记录

| 项 | 内容 |
| --- | --- |
| 日期 | 2026-12-02 |
| 状态 | 骨架已落地并实测：3107/3108 可启动、可停止、与 3103/3104 隔离，demo 工作区为空（未灌 seed） |
| 依据 | `docs/discussions/2026-12-02-demo-stack-architecture.md` §2（Atlas） |
| 边界 | 未改生产、未改 `development.json`、未动 3103/3104、未跑迁移、未灌业务数据、未放宽 `config.ts` 校验 |
| 代码基线 | `96d5d2af087d6bdfacc00e2e68f6267030aa462b`（工作树 dirty，见「限制」） |

## 1 交付物

| 文件 | 作用 |
| --- | --- |
| `scripts/demo-config.mjs` | demo 清单校验、私有配置派生（把固定环境配置变换为 `demo-ontology`）、demo 守卫断言 |
| `scripts/demo-development.mjs` | `start / status / stop / restart / bootstrap` 启动器：构建、起停、进程身份校验、bucket 引导、管理员引导 |
| `scripts/tests/demo-config.test.mjs` | 配置校验/派生/守卫单测（5 项） |
| `demo/demo.json` | 提交到仓库的清单：sourceRoot、runtimeRoot、3107/3108、workspaceId、pinSha |
| `demo/backend-config.example.json` | 私有配置形状（占位符，非秘密） |
| `package.json` | 新增 `demo:start / demo:status / demo:stop / demo:restart / demo:bootstrap` |
| 运行时（不提交） | `D:/Hermes/Runtime/MetaOntoOS/demo/`：`backend-config.json`、`credentials.json`、`instance.json`、`build/`、`api.log`、`platform.log`、`personal-dsh/` |

## 2 命令

```powershell
npm run demo:start      # 校验 → 派生/校验私有配置 → 建 bucket（若缺）→ 构建 website → 3108 API → 3107 网关 → instance.json
npm run demo:status     # 打印端口、URL、pid 存活、构建状态、pin 与运行 revision
npm run demo:stop       # 只停 instance.json 里登记的 demo 进程，保留数据
npm run demo:restart    # stop + start
npm run demo:bootstrap  # 一次性：在空 demo 工作区绑定管理员身份（不建业务数据）
```

- 登录页：`http://127.0.0.1:3107/login`
- 工作台：`http://127.0.0.1:3107/workbench`
- demo API：`http://127.0.0.1:3108`（`/health` → `{"ready":true,...}`）

## 3 拓扑与隔离口径

| 项 | 值 | 说明 |
| --- | --- | --- |
| workspaceId / operatorId | `demo-ontology` / `demo-operator` | 与 `local-ontology` / `local-operator` 不同 |
| 网关 / API | `127.0.0.1:3107` / `127.0.0.1:3108` | 与 3103/3104 完全不同的进程与配置 |
| PG | 复用 `127.0.0.1:56422/postgres` | **同库**，靠 workspace_id + RLS 隔离 |
| Neo4j | 复用 `127.0.0.1:57443`，namespace `metaontoos_demo` | 同实例，逻辑隔离 |
| Auth | 复用 `https://127.0.0.1:56421` | 同一 GoTrue；demo 账号为 `demo.admin@metaontoos.demo` |
| Storage | 复用 Supabase Storage，bucket `metaontoos-demo` | 独立 bucket；脚本只建不删 |
| 构建产物 | `D:/Hermes/Runtime/MetaOntoOS/demo/build/website` | 不覆盖 `frontend/apps/website/dist` |
| 个人运行时 | `D:/Hermes/Runtime/MetaOntoOS/demo/personal-dsh` | 容器卷与固定实例分开 |
| 平台目录 | `integrations/dsh-workbench/.local/demo` | 与 `.local/development` 分开 |

**这不是物理隔离。** 本地 A1 的 PG/Neo4j/Auth/Storage 与固定实例共享，边界是 workspace + RLS / namespace / bucket / 账号。需要物理隔离走腾讯云 A2（Atlas §3）。

## 4 私有配置的生成规则

`npm run demo:start` 首次运行、且 `runtimeRoot/backend-config.json` 不存在时：

1. 读 `development.json` → 固定环境运行根 → 私有 `backend-config.json`；
2. 只替换隔离相关值：`port=3108`、`workspaceId=demo-ontology`、`operatorId=demo-operator`、`webOrigin=http://127.0.0.1:3107`、`namespace=metaontoos_demo`、`bucket=metaontoos-demo`、新的 `apiToken`、新的 `vaultKey`、`bootstrapEmail=demo.admin@metaontoos.demo`、新的 bootstrap token hash 与 devLogin 密码；
3. 共享服务的凭据（DB URL、Neo4j 账号、Auth anon/service key、Storage service key、embedding）原样复用；
4. 写 `backend-config.json` 与 `credentials.json` 到运行目录，**不进仓库**；
5. 用后端 `readConfig` 做与生产同样的严格校验，再叠加 demo 守卫（`demo=true`、端口、workspace、namespace、bucket、bootstrap 邮箱）；
6. 通过 Supabase Storage API 检查/创建 `metaontoos-demo` bucket（只建不删，HTTP 200/201 或 already exists 视为成功）。

Windows 不识别 POSIX `0600`，因此写文件后额外用 `icacls /inheritance:r /grant:r <当前用户>:F` 收紧 ACL；实测两个私有文件只剩当前用户一条 ACE。

## 5 与 Atlas §2.2 的偏差（有意为之）

| # | 偏差 | 原因 |
| --- | --- | --- |
| 1 | 插件构建**不**输出到 `runtimeRoot/build/plugin` | `integrations/dsh-workbench/scripts/build.mjs` 强制 `METAONTOOS_PLATFORM_DIR` 为 `.local/<name>`；且 account 模式下插件客户端已烘焙进 `metaontoos-personal-dsh:0.2.3-alpha.2` 镜像，本轮不重建插件。website 仍按要求输出到 `runtimeRoot/build/website` |
| 2 | 新增 `demo:bootstrap` | `dev-login` 与 `demo-gate` 都要求 demo 工作区存在 workspace 行与 account 行；空工作区直接跑门禁只会在登录处失败。bootstrap 只调 `/auth/initialize` 绑定管理员，不建任何业务数据 |
| 3 | `pinSha` 校 HEAD，`--repin` 显式移动 | 设计要求 pin 完整 SHA；同时允许开发期显式改 pin，不隐式跟随 HEAD |
| 4 | 构建缓存按 `revision + dirty` | 工作树 dirty 时无法用 HEAD 证明产物内容，因此默认重建；`--skip-build` 可跳过，`--build` 强制重建 |

## 6 实测证据

### 6.1 启动

```text
npm run demo:start
Warning: the worktree has uncommitted changes; the demo pin only covers HEAD.
Demo private configuration created: D:\Hermes\Runtime\MetaOntoOS\demo\backend-config.json
Demo administrator credentials written (0600): ...\credentials.json
Demo bucket metaontoos-demo: created.
Demo stack ready: http://127.0.0.1:3107/login (API http://127.0.0.1:3108)
```

- `GET http://127.0.0.1:3107/login` → **200**，标题 `HuntianOS`
- `GET http://127.0.0.1:3108/health` → **200** `{"ready":true,"scope":"local-development-workspace"}`
- `npm run demo:status` → `gatewayRunning=true apiRunning=true websiteBuilt=true`

### 6.2 身份引导

```text
npm run demo:bootstrap
{ "workspaceId": "demo-ontology", "email": "demo.admin@metaontoos.demo",
  "principalId": "demo-operator", "label": "工作台操作员", "initialized": false }
```

首次调用已创建管理员并写入 `metaontoos_shared.workspaces`（revision 0）与 1 条 bootstrap history；第二次调用走 dev-login 验证，幂等。

### 6.3 隔离证据（只读）

证据文件：`verification/demo-stack/2026-12-02-bootstrap/isolation.json`

| 维度 | 3103 固定实例 | 3107 demo |
| --- | --- | --- |
| 登录账号 | `admin@metaontoos.com` | `demo.admin@metaontoos.demo` |
| principal | `local-operator` | `demo-operator` |
| 模型目录 | 200，17 个 | 200，0 个 |
| shared state | 200，18 名成员 | 200，1 名成员 |
| 数据目录 | 200，148 个资产 | 200，0 个资产 |

SQL（admin 只读）：`demo-ontology` revision 0 / 1 account / 1 history；`local-ontology` revision 374 / 17 accounts / 371 history。
Neo4j：`metaontoos_local` 9989 个节点；`metaontoos_demo` 0 个节点（未发布模型，符合预期）。

### 6.4 停启隔离

```text
npm run demo:stop          → Demo services stopped; runtime data retained.
3107/3108 监听              → 无
3103/3104                  → 200 / {"ready":true,...}
npm run demo:start         → Reusing the demo website build ... Demo stack ready
3107/login                 → 200
```

### 6.5 门禁

```text
node scripts/demo-gate.mjs --base http://127.0.0.1:3107 --out verification/demo-stack/2026-12-02-bootstrap/gate
总判定：FAIL（通过 7，失败 1，未验证 11）   exit=1
证据：verification/demo-stack/2026-12-02-bootstrap/gate/report.md
```

seed 前 FAIL 是预期：空工作区没有 active 模型（CONSIST-C2），也没有实例/服务/应用。门禁本身可跑通、能自动登录、能采集五中心，未出现执行错误（exit 2 才是不可执行）。

### 6.6 自测

```text
npm run dev:test   → tests 88 / pass 88 / fail 0（含新增 demo-config 5 项）
```

## 7 已知限制与阻塞

1. **demo 工作区为空**：没有模型/对象/关系/服务/应用；演示主线尚未灌 seed，门禁 FAIL 属预期。seed 由后续 `backend/scripts/demo-seed.mjs` 按 Atlas §4/§5 落地。
2. **应用数门禁冲突未解**：`demo-gate` 的 `CONSIST-C5` 要求 ≥3 个已发布应用，Prism 规格只有 2 个。seed 完成后仍会 FAIL，需要 Prism/Sentinel 先定「补第 3 个应用」还是「阈值改 2」。
3. **逻辑隔离不是物理隔离**：本地 A1 与 3103 共库共图；reset 只能按 workspace 逻辑清理，尚未实现（Atlas §2.5 的技术债）。
4. **GoTrue 账号是全局的**：bootstrap 新建了 `demo.admin@metaontoos.demo`；A1 reset 不应删除共享 Auth 账号。
5. **工作树 dirty**：`instance.json` 记录的 revision 是 HEAD，但产物来自包含未提交改动的工作树；冻结演示前必须在干净工作树上 `--repin` 一个完整 SHA。
6. **Windows ACL**：已用 icacls 收紧；若运行目录被复制到别处，ACL 不会跟随，需要重新收紧。
7. **个人运行时容器**：stop 终止网关进程后，Docker 个人运行时容器可能残留（与固定实例行为一致），不影响 3103/3104；清理策略留给 reset/运维脚本。
8. **空工作区的健康日志**：首次 `/health` 会在 `api.log` 记录 `KERNEL_MIRROR_ENSURE_FAILED / EMPTY_MODEL`——这是 `ensureModelMirror` 被捕获后的告警，健康检查仍返回 200；发布 1.0 后消失，不是启动失败。

## 8 复现与下一步

```powershell
npm run demo:start
npm run demo:bootstrap
node scripts/demo-gate.mjs --base http://127.0.0.1:3107 --no-evidence   # seed 前应 FAIL/UNVERIFIED
npm run demo:status
npm run demo:stop
```

下一步（不属本轮）：

1. Keel/Vector：`backend/scripts/demo-seed.mjs` 按 Atlas §5.2 S0–S11 灌基线；manifest 标 `seeded:true`、`releaseMode:"fixture"`；
2. 先解决 §7.2 的应用数冲突，否则 seed 完成也无法宣布门禁 PASS；
3. `demo-reset`（A1 逻辑 reset，两次一致）与 `demo-verify` 计数脚本；
4. 腾讯云 A2 按 Atlas §3 落地时，复用本启动器的校验/收据/身份模式，但发布控制器、证书与域名需单独设计。
