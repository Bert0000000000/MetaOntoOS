# 2026-10-20 本地验收闭环交付证据

代码工作区：`codex/acceptance-loop-fixes`。当前两项综合修复及真实浏览器验收源码为 `f143cdc676770d0e353c1ee9d95d1ab8740bf0e1`；当前实际服务 client SHA-256 为 `743fac1b3d45790dff9e7bb2a099c5907cf349e96809e9a2c7d74b90b635050b`。证据文档提交单独记录。源码与实际服务 client 哈希见 [source-receipt.json](source-receipt.json) 的新增 `finalIntegrationFixes`；旧阶段字段保留。

最新完整真实验收为 [11 项 GoTrue / 生产 API / 官方工作台报告](application/c19f3b05-d0e3-4dce-a89e-4b22d92c223c/report.json)。生成账号、隔离端口、运行目录与受限数据库均属于本次验收；实际注册工具通过原生 `ctx.tools.execute` 和真实账号绑定调用，未发起外部模型请求。此证据不表示云端部署、个人 Docker 容器模型会话或完整外部 LLM 对话。

- [桌面执行与审计](application/c19f3b05-d0e3-4dce-a89e-4b22d92c223c/application-result-audit-desktop.png)
- [390px 执行读回](application/c19f3b05-d0e3-4dce-a89e-4b22d92c223c/application-result-390.png)
- [暗色控件](application/c19f3b05-d0e3-4dce-a89e-4b22d92c223c/application-dark.png)
- [已过期提案](application/c19f3b05-d0e3-4dce-a89e-4b22d92c223c/application-expired.png)
- [当前确认组撤销](application/c19f3b05-d0e3-4dce-a89e-4b22d92c223c/application-group-revoked.png)

`application/attempts/` 保留早期准备、断言修正和验收尝试的已清理报告；它们是历史过程，不能作为当前通过结论。`application/76a4…/` 和 `application/b5af…/` 是历史完整 11 项证据。当前同源码首次尝试 [44bac…](application/44bac056-293f-4496-a3c8-c426e57379c5/report.json) 在查询处显示服务不可用及原生重连，首因未确定；保留失败报告和截图。第二次运行仅增加观察性诊断，查询上游均 200 并完整通过，不能据此声称已修复未定位的原生传输问题。

综合修复的 [最终报告](final-fix-report.md) 记录个人工具→生产 HTTP broker→实际后端链，以及两平台字段连续真实 CAS/API 写入→HTTP/工具消费回归；相关聚焦测试 **97/97**、后端新增 DB/域测试 **7/7**、三项类型检查通过。该两字段测试的身份提供者与原生绑定发现是明确标识的夹具。当前 11 项浏览器验收另用真实 GoTrue/官方原生工作台。

`reports/` 原样保留此前各模块报告及审查记录；原始两张 preflight 表、任务账本与 Ruling 行保存在 [progress-original.md](progress-original.md)，旧决策保存在 [rulings.md](rulings.md)。当前追加账本另存 [progress-final-wave.md](progress-final-wave.md)，完整 25 项决策另存 [rulings-final-wave.md](rulings-final-wave.md)。固定上传和 Agent 附件两条文件路径均保留。

后台完整源码测试 **256/256**，最终数据库回归 **122/122**；其余检查的精确范围、次数与跳过项见 [Task 9 报告](task-9-report.md) 和 [checks.json](checks.json)。专用库已删除，原私有配置已按字节和哈希恢复；控制器独立核对原工作区、Auth/storage、受限角色和共享 PID/启动时间均保留，见 [database-cleanup.json](database-cleanup.json) 与 `reports/` 中最终保全回执。

本轮新库 `metaontoos_personal_ai_ba89b3332a` 已精确恢复配置并删除，见 [新清理回执](final-fix-database-cleanup.json) 和 [控制器独立复核](reports/final-wave-resource-check.json)。两次运行的账号、工作区、监听进程均已清理。自动审批以 `blocked by policy` 拒绝删除四个自有隔离 home/documents 目录；这些忽略目录保留且未换方式删除，绝对路径与拒绝动作见 [运行目录清理记录](final-fix-owned-runtime-cleanup.json)。构建产物保留用于哈希核对。

在另一次专用真实账号验收前，须自行准备受限角色可用、已迁移且具有所有权注释的专用测试数据库，并向 `METAONTOOS_APPLICATION_DATABASE_RECEIPT` 指定其私有回执。`NODE_ENV=test`、`METAONTOOS_TEST_DATABASE_NAME` 与实际数据库名必须一致；`METAONTOOS_ACCEPTANCE_MUTATIONS=true` 显式允许测试范围写入。`npm run acceptance:application --prefix backend` 不创建数据库，不修改角色，也不替用户切换主运行配置。可重复的 CI 夹具检查使用 `npm run test:application-browser --prefix backend`，其身份提供者与原生连接准入是明确标识的模拟层。

审查修复 round 1：终态TTL展示、未知/处理中与过期的组合、以及成功响应类型不可信的执行恢复已修正；当前增量源码 `341a5e055d062c7b0881a72b7f30c78a35a5d633` 的受影响测试 **32/32**、类型检查和隔离平台构建通过。新 client `fe9c9b1ee622fb20132e0b2bd17d8470df9d682aa33cee2b77edb327aae034d3` 是 **build-only，未进行真实11项复验**；历史真实11项仍是6b4f9c2/10d1…，两种证据分别保留在 [报告](task-9-report.md) 与 source-receipt.json 的 reviewedUiDeltas。
