# Round6 全功能增量复测与子区深链修复

日期：2026-11-30
基线：`f50a5af6 feat(workbench): restore center deep links` + 本地未提交 AI 子区修复

## 范围

- round5 修复后的增量 API/浏览器/CI 复测。
- `#104` 中心级深链落点（已提交 f50a5af6）。
- AI 子区深链 `ai/knowledge`（F4 minor）修复与复测。
- `#105` CI 0-step 根因诊断（只读，不改仓库设置）。

## 结果

- API：19/19 pass；5 个中心深链 303 且保留原 query；无 5xx、无回归。
- 浏览器：3/3 中心落点 pass（本体/数据/AI），最终 URL 去参，非聊天壳。
- `#104` 中心级目标已关闭；F4 AI 子区由本轮的 `initialArea` + `area` 白名单补丁修复，待浏览器复核。
- `#105` 根因：GitHub 账户级 Actions 计费阻断（check-run annotation 明示 payment failed / spending limit；9 job 0 step、空日志）。不是 workflow/runner 配置。

## 边界

- 生产 `/auth/session` 仍 401，`#83`/`#91`/`#94` 未解；生产“所有功能可用”不可判定。
- CI 未恢复，不能以本地门禁替代远端全绿。
- 未改生产、未部署、未动 GitHub Billing。

## 证据

- `verification/prod-crosscheck-20261127/round6/final-report.md`
- `agent-api.json/.md`、`agent-ui.json/.md`、`agent-ci.json/.md`
- `screens-ui6/`、`evidence-ui6/`
