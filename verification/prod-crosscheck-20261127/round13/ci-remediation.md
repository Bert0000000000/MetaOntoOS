# Round 13 · CI 解除计费阻断后的修复记录

- 起点：`#105` 的 9/9 job 0-step、计费 annotation；`main` 自 2026-11-04 起无法验证。
- 计费恢复后，CI 首次真实执行；截至 `471fcbe7` 的 7 次真实 run 中，已修复以下阻断：

| # | 失败 | 修复 |
| --- | --- | --- |
| 1 | `native-credentials.test.ts` 断言撤销必须排在凭据事务前 | 按 #88 的“provider 调用期间不持行锁”设计改为确定性断言：撤销在飞行中提交，凭据事务必须重读会话并 401（`49f1c464`） |
| 2 | 4 个 data-integration 测试清理 workspace 时触发 append-only 触发器；1 个 legacy saveModel fixture 返回 410 | 清理时显式禁用/恢复 `metadata_change_log_immutable`；DTO fixture 使用 `legacyModeling=writable`（`f4331b51`） |
| 3 | 11 个 client bundle 测试 `window.setTimeout is not a function` | 给测试假 window 补 `setTimeout/clearTimeout/setInterval/clearInterval/requestAnimationFrame`（`dbda5010`） |
| 4 | platform host 插件激活失败：`webserver: duplicate exact route "/"` | 网站宿主不再与官方 remote-connection 抢注册 `/`；冲突时退到 request 阶段，保留 remote-connection 与原生 token 链路（`c2f88564`） |
| 5 | `/workbench` 空 400；静态资源 fallback 无法渲染 | 按官方 `{auth, resource}` 契约包装 fallback、提供 owner Peer、把 workbench 历史路径重写到 index（`c2f88564`） |
| 6 | preview 模式 `/api/internal/dsh/config` 503，平台登录层停在 loading | 仅 CI platform host 启用 `METAONTOOS_PREVIEW_BOOTSTRAP`，启动时 bootstrap 共享工作区（`8af88dc5`） |
| 7 | preview 模式 `/workbench` 404 | 资源 fallback 在 preview/account 两种模式都重写 workbench 历史路径（`471fcbe7`） |

## 当前状态（`471fcbe7`，run `46725969444`）

- ✅ `Source tests and builds`、`Merge quality gate`、`Workflow validation`、4 个 prototype browser job 全绿。
- ❌ 仅 `Browser (website and official dsh)` 仍失败（12m45s），CI 聚合 job 因它失败。
- 该 job 中已通过：account-auth、bootstrap-continuation、dsh-runtime、orbit-state/effects/globe/layout/performance、motion、login-background 等。
- 仍失败/超时的脚本：
  - `frontend/tests/entry-routing.browser.mjs`：account 模式下 `/workbench` 出现 `mp-login--loading` 覆盖层，`metaontoos-home` 不可点击。
  - `integrations/dsh-workbench/scripts/test-platform-browser.mjs`：`page.waitForLoadState` 12s 超时。
  - `test-ontology-persistence-browser.mjs` / `test-ontology-modeling-browser.mjs` / `test-shared-service-browser.mjs`：登录层或页面加载未完成，后续点击/等待超时。
  - `test-floating-input-browser.mjs` / `test-orbit-home-browser.mjs`：`进入本地预览` 按钮不可点击（同一登录层问题）。
- 本地已确认：preview 模式 `/workbench` 返回 200（48KB app shell），`/` 返回官网；account 模式测试夹具仍卡在登录层，说明 account session 在 host 侧的识别/转发仍未闭环。

## 下一步（Round 14）

1. 在 account 模式平台宿主上抓 `/metaontoos-platform/auth/config`、`/auth/session`、`/metaontoos-platform/config` 的请求/响应与 cookie，定位 `AccountAuthGate` 为何停在 loading。
2. 检查 preview 模式 `page.waitForLoadState('networkidle')` 不返回的原因（可能是长轮询/WebSocket 或未完成的静态请求），必要时把测试等待改为 `domcontentloaded` + 明确元素。
3. 登录层修复后重跑 platform 套件；通过即关闭 #105，Tencent deploy 会自动触发（仍需 #91 生产凭据）。
4. 本地 dev 实例当前停止（运行时配置端口被并行会话改为 3106）；下轮先用 `dev:restart` 或恢复 3104 配置再复测。

## 边界

- 上述修复只针对 CI 与宿主/测试契约；未改业务语义、未写生产、未猜生产密码。
- `#91` 生产登录、`#83` 生产 active 本体、`#94` 生产写路径仍阻断；CI 全绿也不等于生产可发布。
