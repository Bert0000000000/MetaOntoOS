# Round13 运维 / 发布状态只读审计（agent-ops13）

- 审计时间：2026-12-02 00:39–00:43 CST
- 仓库：`D:\Hermes\Workspace\10_Projects\MetaPlatform-Ontology`
- 执行代理：ops-verify
- 硬约束遵守：只读；生产仅 GET；未登录生产；未猜密码；未写入业务数据；未重启服务；未改源码

## 1. Git

| 项 | 结果 |
| --- | --- |
| `git rev-parse HEAD` | `bb13152c597e9418e088c2f5dc58057bd7724aa1`（符合预期） |
| `git rev-parse origin/main` | `bb13152c597e9418e088c2f5dc58057bd7724aa1`（同步） |
| `git branch --show-current` | `main` |
| `git status --porcelain` 行数 | 69（全部为 `??` 未跟踪，0 个已跟踪改动 / 0 个暂存） |
| `git log -3 --oneline` | `bb13152c fix(host): show startup progress on first dev login`<br>`842e310d docs(verification): finalize round11 agent evidence`<br>`aa9b2916 docs(verification): correct ontology first-paint measurement` |

未跟踪内容均为历史验证产物（`round2/`、`verification/prod-crosscheck-20261127/round10|11|13/` 等脚本、截图、日志），不构成源码改动。`git status` 附带 `.pytest_cache/: Permission denied` 告警，属本机 ACL 噪音，不影响判定。

## 2. GitHub

### 2.1 open issues 概览

`gh issue list --state open --limit 50` → 共 **21** 个 open issue：`105, 94, 91, 83`（阻断项）+ `75,74,73,72,71,70,69,68,67,66,65,64,63,62,61,60`（round1 产品设计）+ `55`（DSH framework）。数量与集合与 Round11 一致，**无新增 issue**。

### 2.2 四个阻断 issue 状态（`gh issue view`）

| Issue | 状态 | updatedAt | 最近评论要点 |
| --- | --- | --- | --- |
| #105 `[P0] CI jobs fail instantly with no runner/steps` | OPEN | 2026-11-30T10:26:41Z | Round11 复查：最新 run `46375795834`（5bf24a43）仍 9/9 jobs 0 steps + billing annotation；最后一次成功 run 停在 2026-11-04；修复需仓库计费/额度侧操作，仓库内无代码解法 |
| #91 `[P1] 腾讯云生产管理员登录 401` | OPEN | 2026-11-30T07:41:04Z | 生产 `/auth/config` 200、`/auth/session` 401，无有效 admin 会话；本地凭据对生产无效；明确「未再猜密码」，需合法生产凭据/初始化令牌；为 #83/#94 的硬阻断 |
| #83 `P0: 生产环境无工作区 active 本体` | OPEN | 2026-11-30T07:41:08Z | 生产仍阻断：`workspaceId=cloud-platform` 与内核唯一 `verify502_qitao/1` 不一致、`/models/active` 404；受 #91 阻塞，无法执行已授权的 publish |
| #94 `round2: 验收夹具缺口` | OPEN | 2026-11-29T23:24:37Z | 夹具侧已打通（本地 active head snapshot-6，partner published 查询 3 行）；仍开着的部分全部依赖生产登录后的写路径与五中心验收 |

四个 issue 状态均为 OPEN，updatedAt 均停留在 2026-11-29/30，**无状态变化、无关闭**。

### 2.3 CI runs（`gh run list --limit 8`）

| run id | workflow | 结论 | 事件 | 耗时 | 时间 |
| --- | --- | --- | --- | --- | --- |
| 46477916735 | Tencent deploy | skipped | workflow_run | 1s | 2026-11-30T17:51:23Z |
| 46477888572 | CI | failure | push | 7s | 2026-11-30T17:51:13Z |
| 46400495953 | Tencent deploy | skipped | workflow_run | 1s | 2026-11-30T10:29:34Z |
| 46400473777 | CI | failure | push | 6s | 2026-11-30T10:29:25Z |
| 46400031278 | Tencent deploy | skipped | workflow_run | 0s | 2026-11-30T10:26:34Z |
| 46400009298 | CI | failure | push | 5s | 2026-11-30T10:26:26Z |
| 46399269312 | Tencent deploy | skipped | workflow_run | 1s | 2026-11-30T10:21:44Z |
| 46399239595 | CI | failure | push | 6s | 2026-11-30T10:21:34Z |

### 2.4 最新 CI run 细节（`gh api .../actions/runs/46477888572/jobs`）

- run 46477888572：workflow `CI`、conclusion `failure`、headSha `bb13152c…`、event `push`、耗时 7s
- **9 个 job，全部 conclusion=failure，steps=0，runner_name=""（空）**；各 job `started_at=17:51:14Z`，`completed_at` 仅晚 1–5s：

| job | steps | runner_name | conclusion |
| --- | --- | --- | --- |
| Browser (website and official dsh) | 0 | "" | failure |
| Browser (prototype-ai) | 0 | "" | failure |
| Browser (prototype-application) | 0 | "" | failure |
| Browser (prototype-ontology) | 0 | "" | failure |
| Browser (prototype-data-shared) | 0 | "" | failure |
| Source tests and builds | 0 | "" | failure |
| Merge quality gate | 0 | "" | failure |
| Workflow validation | 0 | "" | failure |
| CI | 0 | "" | failure |

- check-run annotation（`check-runs/<id>/annotations`，两条一致）：
  > The job was not started because recent account payments have failed or your spending limit needs to be increased. Please check the 'Billing & plans' section in your settings

→ **#105 仍存在**：0-step + 空 runner + 计费 annotation，属账户计费阻断，非代码回归。

- Tencent deploy 最新 run 46477916735 conclusion=`skipped`，与 CI 失败后的既有 workflow_run 行为一致，**仍为 skipped**（生产未由 CI 部署）。

## 3. 生产（https://192.144.136.178，自签证书）

方法说明：`curl.exe`（schannel）在本机返回 `curl: (35) schannel: AcquireCredentialsHandle failed: SEC_E_NO_CREDENTIALS (0x8009030E)`，无法完成 TLS 握手；改用 Node `https` + `rejectUnauthorized:false`（等价 `curl -k`）执行只读 GET，无 cookie、无认证、无请求体。

| 路径 | HTTP | 关键 body |
| --- | --- | --- |
| `/metaontoos-platform/auth/config` | **200** | `{"mode":"account","bootstrapRequired":false,"bootstrapEmail":"admin@metaontoos.com","bootstrapAuthorized":false,"personalRuntime":true}` |
| `/metaontoos-platform/auth/session` | **401** | `{"message":"请登录后访问工作区。","code":"UNAUTHORIZED"}` |
| `/metaontoos-platform/workbench` | **401** | `{"code":"UNAUTHORIZED","message":"请登录后访问个人工作台。"}` |
| `/` | **200** | `text/html` 793B，HuntianOS 站点外壳（`<title>HuntianOS</title>`） |
| `/login` | **200** | `text/html` 793B，与 `/` 同字节数（SPA 回落） |

结论：生产进程存活、静态站点与 `auth/config` 正常（`bootstrapRequired=false`、`personalRuntime=true`），但**无任何已认证会话**，`/workbench` 不可达 → #91 依旧阻断，#83/#94 的生产发布/写路径验收仍无法开展。

## 4. 本地 3103 / 3104

`node scripts/development.mjs status` 在本沙箱失败：`spawnSync powershell.exe EPERM`（DSH 禁止该进程派生子进程）。按硬约束**未重启、未绕过重启**，改用只读证据等价核对：

1. 启动收据 `D:\Hermes\Runtime\MetaOntoOS\development\instance.json`：
   - `revision = bb13152c597e9418e088c2f5dc58057bd7724aa1`
   - `startedAt = 2026-12-01T16:16:34.373Z`（即 2026-12-02 00:16:34 +08:00）
   - `api.pid = 8828`，`platform.pid = 225960`
2. `netstat -ano`（LISTENING）：`127.0.0.1:3103 -> 225960`、`127.0.0.1:3104 -> 8828`，与收据 pid 完全一致 → 当前监听进程即该次启动实例。
3. HTTP 探针：

| 目标 | 结果 |
| --- | --- |
| `http://127.0.0.1:3103/metaontoos-platform/auth/config` | 200 `{"mode":"account","bootstrapRequired":false,"bootstrapAuthorized":false,"personalRuntime":true}` |
| `http://127.0.0.1:3103/workbench` | 401 `{"code":"UNAUTHORIZED","message":"登录状态已过期，请重新登录后继续。"}`（未登录，预期） |
| `http://127.0.0.1:3103/website/`、`/login` | 200 `text/html` 777B（HuntianOS 外壳） |
| `http://127.0.0.1:3104/health` | 200 `{"ready":true,"scope":"local-development-workspace"}` |
| `http://127.0.0.1:3104/` | 404 `{"message":"请求内容或路径无效。","code":"INVALID_REQUEST"}`（API 根路由，预期） |

结论：本地 3103/3104 运行于 **bb13152c**（收据 revision + 端口 pid 双重印证），API ready、平台站点可服务；本地未建立登录会话（只是未登录探测，不代表本地登录不可用）。

## 5. 阻断项判定汇总

| 阻断 | 是否仍存在 | 证据 |
| --- | --- | --- |
| #105 CI 0-step 计费 | **仍存在** | run 46477888572：9/9 job `steps=0`、`runner_name=""`、annotation 指向 account payments/spending limit；最后一次绿色停在 2026-11-04 |
| #91 生产管理员登录 401 | **仍存在** | 生产 `/auth/session` 401、`/workbench` 401；`auth/config` 200 但 `bootstrapRequired=false`，无可用引导令牌；未猜密码 |
| #83 生产无 active 本体 | **仍存在（未变化）** | 需合法生产会话才能查询/发布；仍受 #91 串行阻断，本轮无法取得新证据 |
| #94 生产写路径/夹具未验收 | **仍存在（未变化）** | 夹具侧此前已通过；生产登录后写路径仍无法验收，同样受 #91 阻断 |

- 无新增失败项；无 issue 关闭/新增；Tencent deploy 仍 skipped。

## 6. 边界与限制

- 生产只执行了上表 5 条 GET；未登录、未提交凭据、未尝试密码（遵守 #91 的不再猜密码要求）。
- 未对生产执行任何 POST/PUT/PATCH/DELETE；未初始化、未发布、未写业务数据。
- 未重启/停止本地服务；未修改源码、未 commit、未 push。
- 本会话文件沙箱为 workspace-write，向仓库 `verification/prod-crosscheck-20261127/round13/` 写入被拒绝（实测 access denied，且审批通道关闭）；故本报告与 JSON 落盘在会话工作区同名路径，需由具备仓库写权限的会话复制入库。
- `node scripts/development.mjs status` 因沙箱禁止 `spawnSync powershell.exe` 而不可用；已用收据 + 端口 + HTTP 等价核对，未做任何变更。

## 7. 结论

Round13 面向的发布链仍未打通：#105 需仓库计费/额度处理，其余三项被 #91（生产管理员 401）串行阻塞。本地与 origin/main 同步于 `bb13152c` 且服务已按该 revision 运行，工作树无已跟踪改动；生产只读探测无新增异常。
