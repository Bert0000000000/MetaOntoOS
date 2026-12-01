# Round 13：三路并行复测与 #112 端到端确认

## 背景

Round12 把首次 dev-login 改为「303 → 同源启动进度页 → 轮询个人运行时就绪 → 落地 `/workbench`」，当时只用模拟冷启动验证。本轮在 `bb13152c` 上重启固定实例，用 API / UI / Ops 三路并行复测，重点确认该链路在真实运行时冷启动下成立，并检查是否有新回归。

## 结果

- **API 53/53、UI 24/24**，0 fail / 0 blocked；与 Round12 共用断言逐条一致，无回归。
- **#112 端到端成立**：
  - 冷启动轮：`/auth/dev-login` 303（272ms）→ 进度页 200（10ms）→ `/personal-runtime` 200（68,018ms，真实容器首启）→ `/workbench` 200（366ms）。
  - 热态轮：303（486ms）→ 进度页 4ms → 就绪 309ms → 工作台 160ms。
  - 真浏览器：464ms 到进度页、916ms 自动落地 `/workbench`、3341ms HOME 可交互，pageerror=0。
- UI 关键项：数据目录 148 份 / 25 行 / 6 页、clearance 218px、五中心深链内容正确、AI 知识库 51 来源 / 5 文档、应用中心 10 提案。
- Ops：`#105` CI 仍 9/9 job 0-step（计费 annotation）、`#91` 生产 `auth/session` 401、`#83/#94` 仍被串行阻断；Tencent deploy skipped。
- 本轮无代码改动、无新 issue；仅提交验证证据与本记录。

## 边界

- 生产只做匿名 GET，未登录、未写入；未猜密码。
- 验证期间未重启 3103/3104；重启发生在验证前，`dev:status` 与 `instance.json` 均显示 `bb13152c`。
- 冷启动 68.0s 证明「可见、可等待、自动进入」，不缩短容器启动时间。
- P3 观察未修：深链 URL 归一化、UI 不显示 git revision、AI 入库表单在 1440×820 下 textarea 偏窄。
