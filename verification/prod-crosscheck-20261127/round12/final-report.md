# Round 12 — 首次 dev-login 冷启动修复与全功能复测

时间：2026-11-30 23:30 – 2026-12-01 01:50（Asia/Shanghai）
HEAD：`842e310d`（基线）；修复后工作树待提交
生产：`https://192.144.136.178`（仍 401，未写入）

## 结论

- 本地 #112 已修复：首次 `dev-login` 不再让浏览器同步等待容器启动，而是 303 到同源启动进度页，轮询 readiness 后再进入工作台。
- `verify12-api`：**50/50 pass**（0 fail / 0 blocked）。
- `verify12-ui`：**24/24 pass**（0 fail / 0 blocked），console/pageerror 0。
- 质量门禁：**28/28 PASS**（EXIT=0）。
- 生产 #91/#83/#94、CI #105 仍阻断；本轮不宣称生产可用。

## #112 根因

`/metaontoos-platform/auth/dev-login` 拿到会话后 303 到 `/workbench`，网关 `personal-runtime-gateway.mjs` 在请求内 `await pool.ensure(owner)`，同步等待个人运行时 Docker 容器首启。

实测容器：

- StartedAt：`2026-11-30T16:01:34.677Z`
- runtime.json mtime：`16:02:55.115Z`（+80.4s）
- dsh web 监听：`16:02:49.99`
- 浏览器首次 dev-login：69.5s；第二次 573ms

身份/宿主超时（8s/15s）不是主因；浏览器请求先超时，而服务端继续等待容器。

## 修复

- `integrations/dsh-workbench/src/account-auth-host.mjs`
  - personal 宿主 `/dev-login`：创建会话后 303 到 `/metaontoos-platform/auth/dev-login/starting`，保留同一 `Set-Cookie`。
  - 新增同源进度页：轮询 `/metaontoos-platform/personal-runtime`，`ready` 后 `location.replace(landing)`；401 回登录；150s 后显示兜底提示。
  - 请求级 CSP nonce；landing/JSON 转义 `<`/`>`/`&`，防止 `</script>` 注入。
- `integrations/dsh-workbench/test/account-auth-host.test.mjs`：新增 6 个用例（303、单跳、CSP nonce、冷态进度页、脚本转义、非 personal 404）。

契约变化：personal 宿主的 `Location` 从 `/workbench` 改为启动进度页；旧断言需同步。生产非 personal 宿主不受影响。

## 验证

- 单测：`account-auth-host.test.mjs` **28/28 pass**。
- 宿主模拟：3s 冷启动 → 202ms 收到进度页 → 2.8s 轮询 → 会话 200。
- 真浏览器模拟：4s 冷启动 → 3.58s 落地 `/workbench`，0 CSP 违规。
- 重启后 live：`GET /dev-login` → 303 `Location: .../dev-login/starting`；进度页 200 且含“个人工作台正在启动”；`GET /personal-runtime` 热态 200 `{"status":"ready"}`（本次排队 66.5s，证明轮询会等待就绪）。
- API：50/50，含 S11-05 409、#107/#108/#109、4MiB、会话隔离。
- UI：24/24，含冷/热登录、五中心、数据目录 148 份/25 行/6 页、clearance 218px、AI 知识库 51 来源/5 文档、应用 10 提案。

## 未验证 / 边界

- 真冷启动（容器停止后第一次浏览器点击）耗时仍取决于运行时首启，约 80s；本轮验证的是“不再卡死、能显示进度并自动进入”。未强行停止共享容器做破坏性冷启。
- 生产登录 #91 仍 401；#83 无 active 本体；#94 生产写路径未验收。
- CI #105 仍为账户计费 0-step；本地门禁通过不等于 GitHub Actions 通过。
- P3 观察：五中心深链 URL 归一化 `/workbench`；UI 不显示 git SHA；AI 知识库入库表单在 1440×820 的视觉错位（功能正常）。

## 产物

- `verification/prod-crosscheck-20261127/round12/agent-api12.json/.md`
- `verification/prod-crosscheck-20261127/round12/agent-ui12.json/.md`
- `verification/prod-crosscheck-20261127/round12/cold-login.md`
- `verification/prod-crosscheck-20261127/round12/screens-ui12/`
- `verification/prod-crosscheck-20261127/round12/evidence-api12/`
