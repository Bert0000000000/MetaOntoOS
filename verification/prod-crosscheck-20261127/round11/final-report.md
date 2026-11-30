# Round 11 — 稳定窗口三路复测与收尾

日期：2026-11-30
基线：`5bf24a43161b52c3fb5fb8f189be0d1b7c603271`（origin/main）
本地运行：`5bf24a43`，3103/3104 running。

## 1. 三路结果

| Agent | 检查 | 通过 | 失败 | 阻塞 | P0 | P1 | P2/P3 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| API | 33 | 32（S11-05 修复后） | 0 | 1 | 0 | 0 | 1 P3（已修） |
| UI | 18 | 16 | 2 | 0 | 0 | 0 | 1 P2 / 1 P3 |
| Ops | 审计 | — | — | — | — | — | 发布阻断 4 项 |

- API 唯一失败 **S11-05**：`/dsh-runtime`、`/dsh-version` 带伪造 `x-metaontoos-account-match` 曾返回 200；blocked V11-01 为只读边界。
- UI 数据目录底部 **clearance=218**，分页 1→2→1、首行恢复、业务关联/图例通过；APP clearance=542；五中心深链内容正确。
- UI **U11-17 45s 为探针假阳性**：独立 CDP 实测本体中心 **4.54s** 可读、34 行、无加载态（见 `measurement-correction.md`）。
- UI U11-16（P3）：深链最终 URL 归一化为 `/workbench`，内容正确、可分享性见 #104。
- UI U11-82（P2）：共享配置显示 dsh 包版本，UI 无 git SHA；实例 metadata 为 `6da0c0a2`，与 HEAD 仅差文档提交。
- Ops：HEAD=origin/main=`5bf24a43`；生产 `/auth/config` 200、`/auth/session` 401、`/workbench` 401；CI `46375795834` 9 job 0-step 计费；部署 skipped。

## 2. S11-05 修复

`integrations/dsh-workbench/src/personal-runtime-gateway.mjs` 在 `/dsh-runtime`、`/dsh-version` 的 `binding(req,false)` 后校验：若客户端提供了 `x-metaontoos-account-match` 且不等于 Cookie owner，则 `409 ACCOUNT_CHANGED`；不提供仍 200。

- gateway 测试 **39/39 pass**（新增伪造头两路径）。
- 本地 live：伪造头 **409**；只带 Cookie **200**。
- host typecheck 0。
- GitHub #111 记录并随 `a70d116d` 关闭。

## 3. 结论

- 本地稳定窗口内 **已确认 P0/P1 代码缺陷为 0**；P2/P3 为运行版本标签、URL 可分享性、dsh 包版本语义等产品/展示项。
- 数据面 #107/#108/#109、账号映射 #110、dsh 伪造头 #111 均已修复并通过定向回归。
- **不可发布**：#105 CI 计费阻断、#91 生产登录 401、#83 生产无 active 本体、#94 生产写路径未验收；生产未部署、未写入。

## 4. 产物

- `agent-api11.json/.md`、`agent-ui11.json/.md`、`agent-ops11.json/.md`
- `screens-ui11/`（17 张）、`evidence-api11/`
- `measurement-correction.md`
- 本报告
