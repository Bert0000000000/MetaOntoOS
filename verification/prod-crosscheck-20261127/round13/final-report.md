# Round 13 — 三路并行复测与 #112 端到端确认

- 时间：2026-12-02 00:00–01:10（Asia/Shanghai）
- 代码基线：`bb13152c597e9418e088c2f5dc58057bd7724aa1`（origin/main，含 #112 启动进度页修复）
- 本地实例：`dev:restart` 后 3103/3104 均运行 `bb13152c`；个人运行时 Docker 容器 healthy
- 生产：`https://192.144.136.178`（只读 GET，未登录、未写入）

## 结论

- 本地全功能复测通过：**API 53/53、UI 24/24**，0 fail / 0 blocked；无新增 P0/P1/P2 缺陷。
- **#112 修复端到端成立**：`/dev-login` 先 303 到同源进度页，浏览器不再同步等待个人运行时容器；冷启动 68.0s 期间进度页可交互，就绪后自动进入 `/workbench`。
- **不可发布**：#105 CI 计费 0-step、#91 生产登录 401、#83 生产无 active 本体、#94 生产写路径未验收均未变化。
- 本轮无代码改动、无新 issue；提交内容为 round13 验证证据与开发记录。

## 1 三路结果

| 路 | 检查数 | 通过 | 失败 | 阻塞 | 结论 |
| --- | ---: | ---: | ---: | ---: | --- |
| API | 53 | 53 | 0 | 0 | 无回归；S11-05 409 仍生效 |
| UI | 24 | 24 | 0 | 0 | 冷/热登录、五中心、数据目录、AI/应用中心全通过 |
| Ops | 只读审计 | — | — | 4 项 | #105/#91/#83/#94 阻断未变 |

API 证据：`agent-api13.json`（热态 53/53）与 `agent-api13-cold-20261202T0041Z.json`（冷启动 68.0s 证据）。
UI 证据：`agent-ui13.json`、`screens-ui13/`（21 张）。Ops 证据：`agent-ops13.md/json`。

## 2 #112 端到端证据

同一条 API 探针在「运行时冷/热」两种状态下各跑一次，结果均 53/53：

| 检查 | 冷启动轮 | 热态轮 | 说明 |
| --- | ---: | ---: | --- |
| `GET /auth/dev-login` | 303，272ms | 303，486ms | 立即返回，不再等待容器 |
| `GET /auth/dev-login/starting` | 200，10ms | 200，4ms | 进度页，含 nonce CSP |
| `GET /personal-runtime` | 200，**68,018ms** | 200，309ms | 冷启动真实等待；页面轮询就绪 |
| `GET /workbench` | 200，366ms | 200，160ms | 就绪后工作台可读 |

真浏览器（UI 探针，冷浏览器）：

- `t=464ms` 落到 `/metaontoos-platform/auth/dev-login/starting`；
- `t=916ms` 已 `location.replace` 到 `/workbench`（本轮运行时已热）；
- `t=3341ms` HOME 可交互（壳层可操作；星图与 composer 数据仍在异步加载）；`pageerror=0`，无产品级 console 错误。

冷启动 68.0s 与 round12 容器时间戳 80.4s 同量级；区别是浏览器现在先拿到进度页，不会在导航上超时。

补充：UI 探针的 CENTER-ONTO 断言为 `expectMain=null`，截图停在“正在读取生效版本…”。独立复核用 MCP 在真实 Chrome 里等待后确认本体中心最终加载完成：`生效版本 snapshot-5 · 修订 6 · 共 34 个本体对象`，34 行对象（采购订单明细、采购订单主体、仓库…）。这是探针等待口径偏早，不是产品缺陷；建议下轮把 ONTO 断言改为等待“共 N 个本体对象”。

## 3 UI 关键通过项

- 数据目录：148 份 / 25 行 / 6 页；第 1→2→1 页往返正常，三次底部 clearance 均 **218px**。
- 五中心深链内容正确：本体列表、数据目录、AI 中心、应用中心、共享配置。
- AI 知识库：51 个来源、5 篇文档；来源选择可用。
- 应用中心：10 个业务提案；运行记录 20 条；数据服务 11 个已发布本体版本。
- 热 dev-login 2830ms 落地；直接访问 `/workbench` 2729ms。

## 4 阻断项（未变化）

| ID | 级别 | 本轮证据 | 解除条件 |
| --- | --- | --- | --- |
| #105 | P0 | 最新 CI run `46477888572`（`bb13152c`）9/9 job 0-step、runner 为空、计费 annotation；Tencent deploy `46477916735` skipped | 恢复 Actions 计费/额度后重跑，job 必须出现 step |
| #91 | P1 | 生产 `auth/config` 200、`auth/session` 401、`workbench` 401；未猜密码 | 合法管理员凭据或可审计重置路径 |
| #83 | P0 | 无状态变化；仍被 #91 串行阻断 | 会话 + 内核 `modelId=workspaceId` 的 published+active 模型 |
| #94 | 验收缺口 | 生产写路径、28/28 published 绑定未验收；依赖 #91 | #91 解除后在受控环境执行 |

Git：HEAD = origin/main = `bb13152c`；工作树 0 个已跟踪改动，未跟踪项均为历史/并行证据目录。

## 5 新失败与观察

- 新失败：**0**；未登记新 GitHub issue，无需修复分支。
- P3 观察（沿用 round11/12，不阻塞）：
  1. 五中心深链 URL 被 shell 归一化回 `/workbench`（内容正确，刷新/分享不可回到同一中心）；
  2. UI 未展示平台 git revision；
  3. AI 知识库入库表单在 1440×820 下 textarea 偏窄（功能正常）。

## 6 产物

- `agent-api13.mjs` / `agent-api13.json` / `agent-api13-cold-20261202T0041Z.json` / `evidence-api13/`
- `agent-ui13.mjs` / `agent-ui13.json` / `agent-ui13.md` / `screens-ui13/`
- `agent-ops13.md` / `agent-ops13.json`
- 本报告

## 7 边界

- 生产只做匿名 GET；未登录、未 POST、未写、未记录任何密码/Cookie。
- 验证期间未重启 3103/3104；重启发生在验证前，运行版本与 HEAD 一致由 `dev:status` 与 `instance.json` 双重核对。
- 冷启动 68.0s 是运行时容器真实首启；UI 冷浏览器轮因运行时已热，只走了进度页快速路径。两者共同证明「进度页 + 轮询就绪 + 自动落地」链路。
- CI 无法在代码侧修复；生产 #91/#83/#94 需要凭据/授权，本轮按约定不猜密码。
