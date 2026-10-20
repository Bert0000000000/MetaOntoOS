# 2026-10-20 本地验收闭环交付证据

用户后续已要求合入 `main` 并推送；合并源码 `acd5da1` 的独立验证见 [main 合并记录](main-merge-report.md)。以下各阶段保留其原始版本与交付边界，其中“本地保留、未合并推送”描述初次交付时的状态。

**A1–C3 九项任务全部完成并逐项本地提交，最终审查门禁 PASS，可本地交付。** [全分支最终审查](reports/final-whole-branch-review.md) 提出的两项集成问题已由一次综合修复解决；[唯一一次针对性复审](reports/final-re-review.md) 确认 P1/P2 均已解决、设计符合性与代码质量通过，无新增待修问题。复审 HEAD 为 `7848a7aadfe37fab426ffd2ec6cd759760c863d0`；本次收尾只追加交付文档。

| 任务 | 完成内容 | 实现及相关修正提交 |
| --- | --- | --- |
| A1 | 延迟会话绑定恢复、真实账号拒绝与运行时失败分类 | `07124e70`、`d731ec4b` |
| A2 | 个人 broker 有界预览、读取失败保留未知数量、完整来源覆盖 | `0bdc033a`、`60f8f7a7` |
| A3 | 文件绑定读取规范持久化数据、发布来源固定及完整性校验 | `44d830fd`、`29719257` |
| B1 | 解析文件独立登记为资产及本体来源 | `552a2493` |
| B2 | 显式关联已有对象，保留规范来源和审核范围 | `7d8ba436`、`b948b6f2` |
| B3 | 完整匹配行集查询与精确十进制聚合 | `38ac8bef` |
| C1 | 平台字段状态、稳定身份、修订与 CAS；首次读取前写入准入 | `b7f4c13c`、`fa93cf5e` |
| C2 | 单动作提案、人工确认、幂等执行、实时来源/权限复核与持久审计 | `c801c40e`、`8841e055`、`fa93cf5e` |
| C3 | 工作台与原生工具闭环、当前资格/列表同步、未知结果恢复；严格专用库验证 | `9edca7f2`、`e082f226`、`6b4f9c24`、`4b21e3b8`、`4f30dcea`、`341a5e05` |
| 最终两项集成修复 | 个人工具与 broker 来源契约对齐；接受 C1 完整状态并严格核对本次赋值 | `f143cdc6` |

代码工作区：`codex/acceptance-loop-fixes`。当前两项综合修复及真实浏览器验收源码为 `f143cdc676770d0e353c1ee9d95d1ab8740bf0e1`；当前实际服务 client SHA-256 为 `743fac1b3d45790dff9e7bb2a099c5907cf349e96809e9a2c7d74b90b635050b`。证据文档提交单独记录。源码与实际服务 client 哈希见 [source-receipt.json](source-receipt.json) 的新增 `finalIntegrationFixes`；旧阶段字段保留。

分支与独立 worktree 保留在本地，未合并、推送或部署云端。[最终 Git 观察](reports/final-git-context.json) 记录主检出由并行工作推进至干净的 `main` / `86921808df9f776cf74b8bea2bbb7df4dc261f56`，比 `origin/main` 超前一笔；本任务未编辑该主检出，也未再次同步或合并。功能分支起点仍是 `5bc73f542635a782477c886c9daba85019de82c9`，历史中包含先前已记录的范围内同步 `fce79c49`；不把并行主分支的新修订当作本轮审查基线。

最新完整真实验收为 [11 项 GoTrue / 生产 API / 官方工作台报告](application/c19f3b05-d0e3-4dce-a89e-4b22d92c223c/report.json)。生成账号、隔离端口、运行目录与受限数据库均属于本次验收；实际注册工具通过原生 `ctx.tools.execute` 和真实账号绑定调用，未发起外部模型请求。此证据不表示云端部署、个人 Docker 容器模型会话或完整外部 LLM 对话。

- [桌面执行与审计](application/c19f3b05-d0e3-4dce-a89e-4b22d92c223c/application-result-audit-desktop.png)
- [390px 执行读回](application/c19f3b05-d0e3-4dce-a89e-4b22d92c223c/application-result-390.png)
- [暗色控件](application/c19f3b05-d0e3-4dce-a89e-4b22d92c223c/application-dark.png)
- [已过期提案](application/c19f3b05-d0e3-4dce-a89e-4b22d92c223c/application-expired.png)
- [当前确认组撤销](application/c19f3b05-d0e3-4dce-a89e-4b22d92c223c/application-group-revoked.png)

`application/attempts/` 保留早期准备、断言修正和验收尝试的已清理报告；它们是历史过程，不能作为当前通过结论。`application/76a4…/` 和 `application/b5af…/` 是历史完整 11 项证据。当前同源码首次尝试 [44bac…](application/44bac056-293f-4496-a3c8-c426e57379c5/report.json) 在查询处显示服务不可用及原生重连，首因未确定；保留失败报告和截图。第二次运行仅增加观察性诊断，查询上游均 200 并完整通过，不能据此声称已修复未定位的原生传输问题。

综合修复的 [最终报告](final-fix-report.md) 记录个人工具→生产 HTTP broker→实际后端链，以及两平台字段连续真实 CAS/API 写入→HTTP/工具消费回归；相关聚焦测试 **97/97**、后端新增 DB/域测试 **7/7**、三项类型检查通过。该两字段测试的身份提供者与原生绑定发现是明确标识的夹具。当前 11 项浏览器验收另用真实 GoTrue/官方原生工作台。

`reports/` 原样保留此前各模块报告及审查记录；原始两张 preflight 表、任务账本与 Ruling 行保存在 [progress-original.md](progress-original.md)，旧决策保存在 [rulings.md](rulings.md)。当前追加账本另存 [progress-final-wave.md](progress-final-wave.md)，完整 25 项决策另存 [rulings-final-wave.md](rulings-final-wave.md)。固定上传和 Agent 附件两条文件路径均保留。

历史 Task 9 的后台完整源码测试 **256/256**、数据库回归 **122/122**、全源码 **1229 通过 / 1 个既有 Windows 跳过**，保留各自原始版本与执行范围；没有在最新文档 HEAD 重跑。当前最终修复的证据是上述 **97/97、7/7、真实 11/11** 与三项类型检查。其余历史检查的精确范围、次数与跳过项见 [Task 9 报告](task-9-report.md) 和 [checks.json](checks.json)。历史专用库清理与保全见 [原清理回执](database-cleanup.json)，本轮新库及原资源保全见下列独立记录。

本轮新库 `metaontoos_personal_ai_ba89b3332a` 已精确恢复配置并删除，见 [新清理回执](final-fix-database-cleanup.json) 和 [控制器独立复核](reports/final-wave-resource-check.json)。两次运行的账号、工作区、监听进程均已清理。自动审批以 `blocked by policy` 拒绝删除四个自有隔离 home/documents 目录；这些忽略目录保留且未换方式删除，绝对路径与拒绝动作见 [运行目录清理记录](final-fix-owned-runtime-cleanup.json)。构建产物保留用于哈希核对。

在另一次专用真实账号验收前，须自行准备受限角色可用、已迁移且具有所有权注释的专用测试数据库，并向 `METAONTOOS_APPLICATION_DATABASE_RECEIPT` 指定其私有回执。`NODE_ENV=test`、`METAONTOOS_TEST_DATABASE_NAME` 与实际数据库名必须一致；`METAONTOOS_ACCEPTANCE_MUTATIONS=true` 显式允许测试范围写入。`npm run acceptance:application --prefix backend` 不创建数据库，不修改角色，也不替用户切换主运行配置。可重复的 CI 夹具检查使用 `npm run test:application-browser --prefix backend`，其身份提供者与原生连接准入是明确标识的模拟层。

历史 Task 9 审查修复 round 1：终态 TTL、未知/处理中与过期的组合、成功响应类型不可信的执行恢复，在增量源码 `341a5e055d062c7b0881a72b7f30c78a35a5d633` 上有 **32/32**、类型检查与构建证据。当时的 client `fe9c9b1ee622fb20132e0b2bd17d8470df9d682aa33cee2b77edb327aae034d3` 仅为 **build-only**；当时的真实 11 项基线是 `6b4f9c2` / client `10d1eda9…`。这些历史记录保留在 [Task 9 报告](task-9-report.md) 与 `source-receipt.json.reviewedUiDeltas`；当前真实 11 项则明确对应 `f143cdc` / client `743fac1b…`。

控制器收尾复核：源码自 `f143cdc` 冻结后仅变更交付文档；原始账本及两份最终审查归档哈希一致，README 的 23 个本地链接均有效。随后自动审批以 `blocked by policy` 拒绝删除本计划草稿目录，未提供具体原因；控制器已停止，无重试或替代删除。计划草稿与前述四个运行目录保留，独立 worktree 同时保留。详见 [控制器收尾记录](controller-closure.json)。
