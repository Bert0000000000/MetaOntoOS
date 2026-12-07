# MetaOntoOS 本地固定实例基线报告

- 生成时间：2026-11-27 19:30（Asia/Shanghai）
- 目标版本：`0fbdaf69f455e48c19239d37bf51dcc15db4dbef`（与生产 revision 相同）
- 执行范围：仅本地固定实例（3103 / 3104），未访问、未修改腾讯云生产
- 结论一句话：**本地实例已在 0fbdaf69 上拉起，登录、五中心主路由与关键只读 API 冒烟通过；发现 1 个 P1（工作区单行锁串行化）、2 个 P2（published 对象查询用草稿模型、重启后个人运行时冷启动）、3 个 P3。与生产同代码、可做代码层对照；性能量级与冷启动行为不可直接外推。**

## 0 判定总览

| 项目 | 结果 | 关键证据 |
| --- | --- | --- |
| 实例拉起 | 通过 | `runningRevision=0fbdaf69…`，platform/api 均 running |
| 健康检查 | 通过 | 3104 `/health` 200 `ready:true`；3103 `/`、`/login`、`/website/` 200 |
| 登录 | 通过（warm） | 提交到 URL 1,740ms，工作台就绪 2,709ms；cold 首次登录 60s 超时（F3） |
| 五中心主路由 | 通过 | 本体/数据/AI/应用/共享配置均渲染；导航新 5xx = 0 |
| 关键只读 API | 通过（除注明） | 15 个接口 × 2 轮，除 1 个探针路径错、1 个校验性 422 外全 200 |
| 并发 | 降级 | 16 并发全 200，但总 3.74s、严格串行（F1） |
| 依赖 | 通过 | Postgres/GoTrue/Storage/Neo4j 均可达 |
| 控制台 | 有噪声 | 17 条 console 错误（F4），无 pageerror |
| 数据写入 | 无 | 全部为登录、GET/只读 POST；未改库、未删卷 |

## 1 环境与版本

| 项 | 值 |
| --- | --- |
| 主机 | Windows，PowerShell 5.1（UTF-8 处理改用 Node/edit） |
| Node | v26.3.0（`evidence/node-version.txt`） |
| 仓库 | `D:\Hermes\Workspace\10_Projects\MetaPlatform-Ontology`，分支 `main`，工作树干净 |
| HEAD | `0fbdaf69f455e48c19239d37bf51dcc15db4dbef` |
| 重启前运行版本 | `f405c4af4ea741d43ed4576c27e7c205306843cb`（platform/api 均未运行，旧 PID 已 DEAD） |
| 重启后运行版本 | `0fbdaf69f455e48c19239d37bf51dcc15db4dbef`（current = running） |
| 实例根 | `D:/Hermes/Runtime/MetaOntoOS/development`（`instance.json`、`api.log`、`platform.log`、`backend-config.json`、`local-account.json`） |
| 登录账号 | `admin@metaontoos.com`（密码不落报告） |
| API | `http://127.0.0.1:3104`，workspaceId=`local-ontology`，operatorId=`local-operator` |
| Web/宿主 | `http://127.0.0.1:3103`，webOrigin 与配置一致 |

### 1.1 依赖可达性（`evidence/deps-health.json`，2026-11-27T11:00:09Z）

| 依赖 | 端点 | 结果 |
| --- | --- | --- |
| PostgreSQL（Supabase 自托管） | 127.0.0.1:56422 | `pg_isready` accepting connections；`metaontoos_shared.workspaces` 可查 |
| GoTrue | https://127.0.0.1:56421/auth/v1/health | 200，`{"version":"v2.195.0","name":"GoTrue"}` |
| Storage | https://127.0.0.1:56421/storage/v1/bucket/originals | 200，`public:false` |
| Storage 列表 | `/storage/v1/object/list/originals` | 200，可见 `local-ontology`、`probe-100-*` 前缀 |
| Neo4j | http://127.0.0.1:57443/ | 200（docker 端口 7474→57443；CLAUDE.md 的 56643 已过时） |
| Embedding | provider=dashscope（配置） | 未调用，外网可用性未验证 |

> 说明：Neo4j 仅映射 HTTP 端口；后端 `ontologyKernel.origin=http://127.0.0.1:57443`、namespace `metaontoos_local`。

## 2 启动结果

### 2.1 前置状态

`npm run dev:status`（重启前）：`runningRevision=f405c4af…`、`platformRunning=false`、`apiRunning=false`；3103/3104 无监听；`instance.json` 记录 PID 181204/179680 均已死亡；Postgres 正常，Neo4j 57443 正常。

### 2.2 执行过程

1. 第一次 `npm run dev:restart` 在构建前失败：`Tee-Object` 输出目录 `verification/prod-crosscheck-20261127/local-baseline/evidence` 不存在，npm 未真正执行（exit 1）。
2. 创建 `evidence/`、`evidence/shots/` 后重跑一次，成功。实际只重启 1 次，未超过 2 次限制。
3. 构建产出：frontend typecheck 通过、Vite 44 modules；HuntianOS client 验证 `snapshot b0988d3c…`、546 files；personal runtime 镜像 `metaontoos-personal-dsh:0.2.3-alpha.2` 构建成功。
4. 停旧进程（本来已死）→ 启动 API（`backend/src/main.ts`，tsx）→ 启动宿主（`integrations/dsh-workbench/scripts/start-personal-runtime.mjs`）→ 等待 3104 `/health` ready、3103 `/website/` 200 → 写 `instance.json`。

### 2.3 时间线（本地 UTC+8）

| 时间 | 事件 |
| --- | --- |
| 18:57:48 | `instance.json` 写入，restart 开始收尾 |
| 18:57:51 | API ready：`Local platform API ready at 127.0.0.1:3104; Supabase persistence enabled.` |
| 18:57:52 | 宿主 ready：`Personal dsh gateway ready: http://127.0.0.1:3103/` |
| 18:59:40 | 首次登录触发个人运行时容器 **创建**（docker `Created 10:59:40.97Z`，`Started 10:59:42.07Z`） |
| 18:59:41 | UI 探针 v2 启动；8.35s 后登录页报「暂时无法读取登录配置」；表单提交 60.25s 超时 |
| 19:01:36 | UI 探针 v3 登录 2.38s 成功，但记录 16 个 503 |
| 19:06:51 | 数据 API 探针全 200（除 1 个路径错） |
| 19:11:22 | API 冒烟 15×2 全 200（除校验性 422），并发 burst 完成 |
| 19:11:31 | warm 登录计时：URL 1,740ms、就绪 2,709ms |

### 2.4 启动结论

- `dev:status` 最终：`currentRevision = runningRevision = 0fbdaf69…`，`platformRunning=true`，`apiRunning=true`。
- `instance.json`：startedAt `2026-11-27T10:57:48.427Z`，api pid 106032，platform pid 179100。
- 宿主任一个人运行时容器 `metaontoos-personal-412ae1eb045a-f77c564128f78337e53b`（62221→3080）在首次登录时按需创建；另有 12 个旧的 personal 容器仍在运行（Up 31–34h，历史遗留，不影响本次）。
- 启动日志无 error；`api.log` 在 11:02:03Z 出现本次唯一的 57014→503（见 F1），不是启动失败。

## 3 冒烟结果

### 3.1 入口与未授权边界（`evidence/probe-http-local.json`）

| 检查 | 结果 |
| --- | --- |
| 3104 `/health` | 200 `{"ready":true,"scope":"local-development-workspace"}` |
| 3104 未授权 `/api/ontology/model` | 401 `{"message":"请通过已授权宿主访问本地工作区。","code":"UNAUTHORIZED"}` |
| 3104 未授权 POST `/api/knowledge/documents` | 401，同上 |
| 3104 未知路由 | 404 `INVALID_REQUEST` |
| 3104 OPTIONS | 404（无 CORS preflight，宿主同源模型下可接受） |
| 3103 未登录 `/metaontoos-platform/...` | 401 `{"code":"UNAUTHORIZED","message":"请登录后访问个人工作台。"}` |
| 3103 `/metaontoos-platform/auth/config` | 200 `{"mode":"account","bootstrapRequired":false,"bootstrapEmail":"admin@metaontoos.com","bootstrapAuthorized":false,"personalRuntime":true}` |
| 3103 `/`、`/login`、`/website/` | 200（918B SPA shell，title HuntianOS） |

### 3.2 登录与会话

- 登录流程：`POST /metaontoos-platform/auth/enter` → 303；`POST /metaontoos-platform/auth/login` → 200；会话 Cookie 为 HttpOnly（`document.cookie` 长度 0）；`GET /auth/session` 200：
  - user.id `0c70afbb-ec57-4b6e-ae1a-ad77a12aec4e`
  - principalId `local-operator`，email `admin@metaontoos.com`，label `工作台操作员`
  - `capabilities.dshAdmin=true`，expiresAt `2026-11-28T11:10:39.976Z`
- 冷启动（重启后首次）：登录页配置读取 8.35s 后失败并显示重试按钮；表单 60.25s 未跳转。原因见 F3（个人运行时容器此时刚创建）。
- Warm：提交到 URL 1,740ms，工作台就绪（本体中心按钮可见）2,709ms；登录页表单 19ms 可用。
- 登录诊断还观察到 `/api/session/create` 200、`/metaontoos-platform/recognition-session` 200，说明会话在宿主侧建立成功。

### 3.3 主路由与五中心 UI

| 路由/操作 | 结果 |
| --- | --- |
| `/workbench` 首屏 | 200，2,427,353B；侧栏含平台首页/本体中心/数据中心/AI 中心/应用中心/共享配置/插件/自动化任务 |
| 身份显示 | 工作台操作员、个人工作区、loadingPlugins=false |
| 本体中心：模型列表 | 34 行；关闭按钮可点，关闭后列表仍在 |
| 本体中心：版本与发布 | 版本记录 22(修订23)、23.1(修订4)、23.2(修订2，草稿)、auto-23(修订28，草稿)、snapshot-4(修订5)、snapshot-5(修订6，已发布·当前生效) |
| 发布影响摘要 | 真实数据：候选 snapshot-5、7 个数据资产、8 个映射运行、Breaking 0、新增定义 200 |
| 数据中心 | 138 份可访问数据、114 个来源数据集、13,604 条记录；资产「演示设备台账」（3 行×8 列） |
| 应用中心 | partner v1.1 执行记录（持久化回执，3 条）与「提案与执行证据」区可见 |
| AI 中心 | 质量审阅员、研究分析员、ZZ-BLACKBOX、F4 验收员工等 |
| 共享配置 | 成员与身份、角色与授权、C9 验收角色等 |
| 五中心导航 5xx | 0 |

> 截图：`evidence/shots/11-workbench-first-screen.png`、`12-ontology-list.png`、`15-centres-navigation.png`、`16-centre-*.png`、`17-ontology-release-tab.png`。

### 3.4 关键只读 API（`evidence/probe-api-smoke-local.json`，19:11:22 / 19:11:27 两轮）

| 接口 | 轮1 | 轮2 | 说明 |
| --- | --- | --- | --- |
| auth/session | 200 / 97ms | 200 / 150ms | dshAdmin=true |
| personal-runtime | 200 / 281ms | 200 / 264ms | `status:ready` |
| kernel/models | 200 / 327ms | 200 / 344ms | engine=neo4j, authRev=251 |
| kernel/model-detail(snapshot-5) | 200 / 232ms | 200 / 315ms | 319,645B |
| semantic/status | 200 / 218ms | 200 / 209ms | `state:ready` |
| semantic/objects-page（探针路径） | 400 / 75ms | 400 / 84ms | `请求路径无效。`，探针用了 ontology-api 而非 semantic-data-api 路由（探针问题） |
| shared/state | 200 / 241ms | 200 / 260ms | 1,211,063B |
| shared/history | 200 / 2,287ms | 200 / 1,315ms | 33,318B，两轮均 >1s（F6） |
| knowledge/search（只读 POST） | 200 / 369ms | 200 / 224ms | 命中「设备维护说明」等 |
| ai/employees | 200 / 177ms | 200 / 208ms | 含 F4 验收员工 |
| data/assets | 200 / 709ms | 200 / 609ms | 分页 5 条 |
| data/services | 200 / 216ms | 200 / 482ms | |
| data/governance | 200 / 216ms | 200 / 251ms | coverage=null（F5） |
| semantic/mapping-runs | 200 / 217ms | 200 / 200ms | 含 blocked run |
| application/capability（空 body POST） | 422 / 92ms | 422 / 84ms | `INVALID_APPLICATION_REQUEST`，路由存在、校验拒绝 |

数据探针补充（`evidence/probe-data-local.json`，19:06:51）：assets 200/626ms、services 208ms、governance 225ms、computeDefinitions 200ms、computeRuns 201ms、operations 207ms、serviceCalls 259ms、metrics 233ms、mappingRuns 209ms、assetDetail/assetRows 200。`mapping/assets` 400 是探针把后端路径当宿主路径（宿主无此路由），非产品缺陷。

### 3.5 并发与锁（P1，详见 F1）

16 个并发 GET `/metaontoos-platform/data-api/services`（同一已登录会话，`Promise.all`）：

- 状态：16/16 = 200
- 总耗时：3,740ms
- 延迟（排序）：206, 406, 607, 914, 1198, 1388, 1580, 1780, 1988, 2196, 2388, 2587, 2882, 3195, 3505, 3737ms
- 形态：严格线性递增，约 200ms/请求，说明请求被单点串行化，而非连接池并行。

数据库侧（`pg_stat_statements`）：

| 语句 | 次数 | mean | max |
| --- | --- | --- | --- |
| `select state … workspaces where id=$1 for share` | 19,543 | 71.7ms | 125,747.5ms |
| `… for key share` | 2,318 | 34.4ms | 21,439.8ms |
| `… for no key update` | 4 | 355.4ms | 807.2ms |

`metaontoos_shared.workspaces` 中 `local-ontology` 单行 `length(state::text)=1,212,329` 字符。无竞争实测（`evidence/psql-state-share-timing.txt`）：`length(state::text)` 5 次 `EXPLAIN ANALYZE` 为 6.2–6.8ms；整行 `SELECT state … FOR SHARE` 经 psql `\timing` 传输/格式化一次 252.9ms。受控双会话实测（`evidence/db-lock-contention-test.txt`）：A 事务对该行 `FOR UPDATE` 后 `pg_sleep(4)`，约 1.2s 后 B 的 `FOR SHARE` 返回 `Time: 2953.567 ms`，恰好等于 A 剩余持锁时间——直接证明该行锁会让并发读排队。即单次读取不是瓶颈，125s 级耗时来自锁等待与并发排队。日志两次 57014→503（见 4.2）。

### 3.6 对象查询（P2，详见 F2）

- `partner` + published：version `1.0` / `1.1` / `v1.1` / 不带 version 全部 422 `BOUND_SOURCE_UNAVAILABLE`「指定正式版本不可读取。」（4/4）
- `partner` + draft：200，totalRows=3（inline 来源可读）
- `object-poc-material` + published `v1.0`：422 `BOUND_OBJECT_UNBOUND`「对象尚未绑定可查询来源。」（release 能找到，但没有绑定来源）
- `object-excel-demo-device-1015` + draft：200，totalRows=3
- 内核模型 `snapshot-5` 的 `sections.source.releases` 有 5 条（含 partner 1.0/1.1）；内部草稿 `auto-23` 只有 3 条（无 partner），而 published 查询在 `auto-23` 上解析版本。

### 3.7 控制台与网络

见第 4 节。

## 4 控制台与网络错误

### 4.1 UI 探针 v2（`evidence/probe-ui-local.json`）

- consoleErrors = 17，pageErrors = 0，http5xx = 0。
- 分类：
  - 403 `POST /api/remoteConnection/status` ×2
  - 403 `POST /api/web/listProviders` ×2
  - 405 `GET /api/experimental-inspector/bootstrap` ×1
  - `ws://127.0.0.1:9230/ingest` 握手 403 ×9
  - `[session-status] Reminders could not be synchronized… RemoteError: 该会话流未获准访问。` ×1
  - kernel 资源 404/400 ×2（探针故意读取不存在版本/对象）
- `ws://127.0.0.1:9230` 本机由 `C:\Program Files\WSL\wslrelay.exe`（PID 45324）监听，是**本机环境冲突**，不算产品缺陷；其余 403/405 属宿主/dsh 客户端能力不匹配，见 F4。

### 4.2 API 日志 57014（两起，跨 24h，不同路由）

1. `2026-11-27T00:34:41Z`，`GET /api/application/apps/acb6ec56-66f2-461b-a041-498f579674f5` → 503
2. `2026-11-27T11:02:03Z`，`GET /api/data/services` → 503

两起 `cause` 均为：

```
PostgresError 57014 "canceling statement due to statement timeout"
Failed query: select state from metaontoos_shared.workspaces where id=$1 for key share
params: local-ontology
```

原文见 `evidence/api-log-503-20261127T0034Z.txt`、`evidence/api-log-503-20261127T110203Z.txt`。与该 SQL 在 `backend/src/app.ts:128-133` 以及身份事务 `backend/src/identity/service.ts:42-48` 的 `for('update')` 相关；`backend/src/ontology/repository.ts:320-327` 的读路径也无条件 `for('update')`。

### 4.3 UI 探针 v3（`evidence/probe-ui-v3-local.json`，冷启动窗口）

http5xx = 16，全部 503：`/api/session/list`、`/api/permissionPresets/catalog`、`/api/dynamicCordisRunner/inventory`、`/api/remoteConnection/status`、`/api/cotTranslation/limits`、`/api/agentPresets/list`×3、`/api/session/modelCatalog`、`/api/web/listProviders`、`/api/experimental-inspector/bootstrap`、`/api/settings/describe`、`/api/dynamicCordisRunner/syncInspectManifest`、`/metaontoos-platform/auth/session`×2、`/workbench`。发生在 19:01:36，个人运行时容器刚启动约 2 分钟；容器 healthy 后未再出现。见 F3。

## 5 与生产可比性

| 维度 | 本地 | 生产 | 可比性 |
| --- | --- | --- | --- |
| 代码 revision | 0fbdaf69 | 0fbdaf69 | 同码，强可比 |
| 鉴权/宿主模型 | 本地 3103 宿主 + personal runtime 容器 | 腾讯云同镜像/网关 | 代码同，网络拓扑不同 |
| 数据库 | 本地 Supabase（56422） | 生产 Supabase/腾讯云 | 同 schema；数据量与 state 大小不同 |
| 本体内核 | 本地 Neo4j namespace `metaontoos_local` | 生产 Neo4j | 同代码路径，数据不同 |
| 对象存储 | 本地 storage bucket `originals` | 生产对象存储 | 同接口 |
| 个人运行时 | 首次登录按需创建，~2 分钟 | 生产是否常驻/预热未知 | 冷启动结论需生产确认 |
| 登录后链路 | 已覆盖 | 用户仅授权匿名/只读，未覆盖 | 本地覆盖更完整，生产待授权后对照 |
| 性能数字 | 1.2MB state、16 并发 3.7s | 生产 state/并发未知 | 不能直接外推，需生产采样 |

**可比结论**：

- 属于代码/契约的问题（F1 的锁设计、F2 的 published/draft 版本解析、F5 的 coverage reason）在相同 revision 下可以在生产复现，前提是数据形态相近。
- 属于本地生命周期的问题（F3 冷启动）只在“个人运行时按需启动”的部署方式下成立；若生产常驻则不可比。
- 属于环境噪声的问题（ws://127.0.0.1:9230）不可比。
- 性能量级（3.7s/16 并发、125s max 等待）受 state 行大小与历史负载影响，不能直接用于生产容量判断。

## 6 生产 finding → 本地复现结论映射表（待生产清单回填）

> 生产侧 public-audit/code-audit 清单尚未产出。下表先给出本地可复现的候选；收到生产 finding 后按 ID 回填“本地复现结论/证据/差异说明”。

| 生产 finding ID | 生产现象/路径 | 本地复现结论 | 本地证据 | 差异说明 |
| --- | --- | --- | --- | --- |
| （待填） | 鉴权接口 5xx/超时/尾延迟 | 可复现（F1） | 16 并发串行 3.7s；pg 125s/21s；2 起 57014→503 | 量级取决于生产 state 行大小与并发 |
| （待填） | 对象正式版本查询失败/“指定正式版本不可读取” | 可复现（F2，partner 4/4） | `probe-object-query-variants-local.json` | 需生产存在“只在生效模型发布”的 release |
| （待填） | 重启/部署后首次登录失败或 503 | 本地可复现（F3），生产待确认 | 容器 Created 10:59:40Z；登录 60s 超时；16 个 503 | 仅当生产个人运行时非常驻才有 |
| （待填） | 控制台 403/405/远程连接失败 | 部分可复现（F4） | 17 条 console；403 remoteConnection/listProviders、405 inspector | ws 9230 属本机 WSL 冲突，不可比 |
| （待填） | 治理覆盖率空/不可用 | 可复现（F5） | coverage=null，reason=KERNEL_MODEL_READER_PENDING | 同码即同结果 |
| （待填） | 共享配置页面慢 | 可复现（F6） | history 1.3–2.3s；state 1.21MB | 数据量不同，耗时会变 |
| （待填） | 其它 | 待生产清单输入 | — | — |

**映射规则**：生产现象若落在“鉴权/并发/5xx”“对象发布/查询”“治理覆盖”“共享配置慢”四类，优先对照 F1/F2/F5/F6；若落在“部署后首登/面板空白”，先确认生产个人运行时是否常驻，再对照 F3。

## 7 Findings 摘要（完整字段见 `findings.json`）

| ID | 级别 | 领域 | 标题 |
| --- | --- | --- | --- |
| LB-20261127-01 | P1 | shared/identity + ontology 事务 | 1.2MB 单行 state 每次 FOR UPDATE，鉴权请求串行化，57014→503 |
| LB-20261127-02 | P2 | ontology 发布/查询 | published 用内部草稿解析版本，生效版本独有 release 返回 422 |
| LB-20261127-03 | P2 | 个人运行时生命周期 | 重启后首登触发容器创建，登录 60s 超时 + 16 个 503 |
| LB-20261127-04 | P3 | 工作台/宿主 | 403/405/ws 9230 控制台噪声 |
| LB-20261127-05 | P3 | 数据中心·治理 | kernel 模式 coverage=null（KERNEL_MODEL_READER_PENDING） |
| LB-20261127-06 | P3 | 共享配置·性能 | history 1.3–2.3s、state 1.21MB/次 |

### 7.1 关键代码定位

- `backend/src/identity/service.ts:42-48`：身份事务 `select state … for('update')`，之后在事务内解析 1.2MB state；`publicConfig()`（:67-69）也走该事务。
- `backend/src/ontology/repository.ts:320-327`：`transaction(fn, action='write')` 即使 `action='read'` 也无条件 `for('update')`；注释写“Every write takes the workspace lock”，读也付出同一代价。
- `backend/src/app.ts:128-133`：写路径 `select state … for key share`（与身份 `for update` 互斥）。
- `backend/src/ai/repository.ts:81`：`for('share')` 读同一行。
- `backend/src/ontology/repository.ts:252-258`：`kernelModel()` 优先返回 `internalDraft()`，published 读因此使用草稿定义。
- `backend/src/ontology/bound-data.ts:63-65`：在传入的 snapshot.model（=草稿）上用 `formalObjectReleases` 找 release，找不到即 422。
- `backend/src/ontology/repository.ts:413-423`：`registrationContext()` 同样先 `load()`（草稿）再返回 draft/active 头信息，可用于核对差异。

## 8 未覆盖与限制

1. 未做写操作（除登录）：未测模型编辑/发布、数据接入、运行中心执行、应用提交等写入链路。
2. 生产只授权匿名/只读：登录后五中心与鉴权 API 无法与生产对照；生产侧数据形态未知。
3. 未测嵌入服务（dashscope 需外网）与对象存储上传/下载大文件。
4. 并发只到 16；未做持续压测、未测多用户/多会话竞争。
5. 冷启动只观察一次（重启后首登），未二次重启验证可重复性。
6. `probe-ui-local.mjs` 的 login 步骤在冷启动时超时，后续直接 `goto /workbench` 成功；这是探针在容器创建窗口的测量结果，不代表登录接口恒慢（warm 1.7s 已复测）。
7. 探针自身问题（非产品）：`semantic/objects-page` 路径用错、`mapping/assets` 宿主无此路由、`personal-runtime-version` 步骤被客户端重定向打断、`application/capability` GET 405（该路由仅 POST）。
8. 未修改仓库已有文件；仅新增 `verification/prod-crosscheck-20261127/`（`git status` 仅此目录未跟踪）。

## 9 证据清单（`verification/prod-crosscheck-20261127/local-baseline/evidence/`）

| 文件 | 内容 |
| --- | --- |
| `dev-status-after.txt` | 重启后 dev:status（revision / running 标志） |
| `instance-at-restart.json` | instance.json 快照（startedAt、PID） |
| `dev-restart-console.log` | dev:restart 完整输出 |
| `api-log-503-20261127T0034Z.txt` | 00:34 57014→503 原文 |
| `api-log-503-20261127T110203Z.txt` | 11:02 57014→503 原文 |
| `deps-health.json` | Postgres/GoTrue/Storage/Neo4j 可达性 |
| `docker-ps.txt` | 容器与端口映射 |
| `git-head.txt` / `git-status.txt` / `node-version.txt` | 版本与环境 |
| `probe-http-local.json` | 入口、未授权、health |
| `probe-ui-local.json` | v2 登录/主路由/编辑器/控制台（17 条） |
| `probe-ui-v3-local.json` | v3 五中心/版本页/16 个 503 |
| `probe-data-local.json` | 数据 API 9 个端点 |
| `probe-api-smoke-local.json` | 15 接口×2 轮 + 16 并发 burst |
| `probe-object-query-variants-local.json` | partner published 4 变体 + draft 对照 |
| `probe-draft-releases-local.json` | snapshot-5 5 条 release vs auto-23 3 条 |
| `probe-kernel-vs-archive-local.json` | archive/registration-context 版本差异 |
| `login-diagnose.json` / `login-timing-local.json` | 登录流程/冷热耗时 |
| `kernel-model-snapshot5.json` | snapshot-5 内核模型（411KB） |
| `probes/*.mjs` | 17 个只读探针（可重跑） |
| `shots/*.png` | 登录失败、首屏、本体列表/编辑器、五中心、版本页 |

## 10 复现命令（本地，只读）

```powershell
cd D:\Hermes\Workspace\10_Projects\MetaPlatform-Ontology
npm run dev:status
node verification/prod-crosscheck-20261127/local-baseline/evidence/probes/probe-http-local.mjs
node verification/prod-crosscheck-20261127/local-baseline/evidence/probes/probe-api-smoke-local.mjs
node verification/prod-crosscheck-20261127/local-baseline/evidence/probes/probe-object-query-variants.mjs
node verification/prod-crosscheck-20261127/local-baseline/evidence/probes/probe-draft-releases.mjs
```

> 所有探针只做登录、GET 与只读 POST（knowledge/search、objects/query）；未包含删除、重置、迁移或发布操作。
