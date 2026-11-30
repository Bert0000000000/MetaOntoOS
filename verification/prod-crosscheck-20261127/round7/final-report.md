# Round7 全功能复测与收尾报告

日期：2026-11-30
基线：`c33a3314cf26bd60848adeeda570ccd5d51eb03f`
本地：`http://127.0.0.1:3103`（API `3104`），Chrome 158 headless 1440×820
修复提交：`0a447607 fix(workbench): restore home route and composer clearance`

## 1 结论

三路独立复测（API / UI / 跨中心）在本地 `c33a3314` 上执行。业务主链路全部通过；UI 的
composer 遮挡与 `/workbench` 根路由两个问题已修复并完成浏览器级复验。

| 通道 | 检查 | 通过 | 失败 | 阻塞 | 结论 |
| --- | ---: | ---: | ---: | ---: | --- |
| API | 37 | 36 | 0 | 1 | #85 由跨中心 1200 行实测补齐 |
| UI | 27 | 25 | 2 | 0 | P2/P3 已修并复验 |
| 跨中心 | 16 | 16 | 0 | 0 | 全链路通过 |
| 合计 | 80 | 77 | 2 | 1 | 2 项已修复 |

**本地“所有功能”可回归；生产仍不可判定**：生产 `/auth/session` 401，无管理员会话，
#83（无 active 本体）、#91（登录）、#94（生产写路径）仍阻断；CI #105 为账户级
Actions 计费阻断（用户已同意暂时忽略）。

## 2 跨中心关键链路

- CSV 资产导入 3 行 → 映射 check/apply `committed` → 语义对象 3 行（`dataRevision=70`）。
- 数据服务：草稿 → 发布 → 消费方批准 → page1/page2 各 50 行，`total=300`。
- 对象发布 rev7 → 回滚 rev6；应用 capability → 提案 → confirm（未 execute）；共享策略
  关闭 → 阻断 → 恢复；知识入库 → 子串检索。
- 负向：旧 token 401、匿名 401、伪造身份 409、过期提案 409、配额 429 + `Retry-After`。

## 3 #85（>1000 行过滤）专项

本地既有最大类型仅 135 行，无法触发多页分支。跨中心测试在唯一前缀
`ZZ-VERIFY` 下导入 1200 行数据，构造过滤命中 300 行：

| 调用 | complete | total | totalPages | scanned | 结果 |
| --- | --- | ---: | ---: | ---: | --- |
| page1 | true | 300 | 6 | 1203 | 50 行，均含 `TARGET` |
| page2 | true | 300 | 6 | 1203 | 窗口连续，50 行 |
| page1 重放 | true | 300 | 6 | 1203 | 与首跑逐行一致 |

`totalExact / complete / scannedAllPages / page1Window / page2Window / stableRepeat /
allRowsMatch` 全部为 true。单测 `backend/tests/semantic-service-scan.test.ts` 5/5。

## 4 UI 修复与复验

| 项 | 修复前 | 修复后 |
| --- | --- | --- |
| `/workbench` 根路由 | dsh 空聊天壳“选择工作区” | 平台首页 |
| 数据中心底部 | 聊天浮层遮挡第 4/5 行 | 内容底 491 / 浮层顶 515，不重叠 |
| AI 中心底部 | 数字员工行被遮挡 | 内容底 491 / 浮层顶 515，不重叠 |

- `--metaontoos-composer-clearance=178px`；data 根 `padding-bottom=194px`。
- 修复：`client.tsx` 根路径默认 `HOME`；`workbench-deep-link.mjs` 接受
  `metaontoos-home`；`client.mjs` 仅对 DATA/AI 根容器应用 composer 安全区。
- 证据：`round7/ui-p2-p3-fix.md`；截图 `round7/screens-ui7/`。

## 5 修复提交与门禁

- `0a447607`：69 文件（代码、单测、round7 证据、docs）；已推送 `origin/main`。
- `workbench-deep-link` 4/4、host typecheck 0、质量门禁 28/28。
- 新建并关闭 #106（P2/P3）；#104 追加根路由修复评论。

## 6 未关闭

| 项 | 状态 |
| --- | --- |
| #83 生产无 active 本体 | open，需生产会话 + publish/运维恢复 |
| #91 生产管理员登录 401 | open，需合法凭据/重置 |
| #94 生产写路径验收 | open，依赖 #83/#91 |
| #105 CI 计费阻断 | open，需 GitHub Billing 处理 |
| P3 F3 壳层噪声 | 接受，不影响功能 |
| P3 F4 A2A/MCP 占位 | 产品未开放，非缺陷 |

## 7 证据索引

- `round7/agent-api.json/.md`、`agent-api-probe.mjs`
- `round7/agent-ui.json/.md`、`agent-ui-probe.mjs`、`screens-ui7/`
- `round7/agent-cross.json/.md`、`evidence-cross7/`
- `round7/ui-p2-p3-fix.md`
- `docs/development/2026-11-30-round7-ui-closeout.md`
