# 2026-11-30 Round5 全功能修复与复测记录

## 范围

本轮处理 round4 残余 #98–#102，并对 3 路独立复测发现的问题做收尾。

## 修复

- #98 已发布应用 `APPLICATION_APP_STALE`：兼容 v1 作用域 pin，新增 v2 整模型 pin；历史 app 仅在可证明时读取，否则 fail-closed。
- #99 partner 1.0 历史 422：确认为 release 冻结来源重复业务身份的数据问题，保留 `STATE_IDENTITY_DUPLICATE`，错误消息补充 release/规则/键/补救。
- #100 安全头：新增 `security-headers.mjs`，account-webserver/personal-runtime-gateway/personal-runtime-server/backend `onSend` 统一 XFO/CSP/HSTS。
- #101 限流/身份头：登录第 9 次 429 + Retry-After（account-auth-host 透传）；解析/配额 429 带 retryAfter；对象/度量查询伪造 account-match 422。
- #102 版本口径：契约文档新增“版本选择、激活与两个数据面”，明确 workspaceActive 与 published release 的区别。
- #103 data/semantic 宿主 Retry-After：两个 host 透传 1–6 位数字 `Retry-After`，非法值丢弃；新增回归。
- 测试：backend/workbench/host typecheck 0；host 目标 70/70；质量门禁 27 PASS/1 WARN。

## 复测

- verify5-api 73/73；verify5-ui 11/13；verify5-cross #98/#99/#101/#102 pass。
- 深链 `/workbench/<seg>` 303→`/workbench`，不恢复目标页，另立 #104（P3 产品决策）。

## 边界

- 生产 #83（无 active 本体）与 #91（管理员登录 401）仍未解决，未部署、未写生产。
- #85 >1000 行过滤仍无真实数据验证；#94 生产写路径未验收。
- 本地 3103/3104 已重启到本轮代码；生产版本未更新。

## Round6（2026-11-30）深链中心恢复

- #104：`/workbench/ontology|data|ai|application|shared/...` 不再只重定向到 `/workbench` 首页。`workbench-deep-link.mjs` 把首段路径映射为中心 panel id，网关在 303 的 `Location` 中保留 `panel=` 及其他查询参数；客户端在启动/`popstate` 时读取并清除 `panel`，调用 `ctx.layout.selectPanel` 打开对应中心。
- 验证：gateway/deep-link 目标测试 41/41；`npm run build:platform` 成功；重启后 curl `/workbench/ontology/model` → `303 Location: /workbench?panel=metaontoos-center-ONTO`，`/workbench/data/catalog` → `...-DATA`。未做浏览器级目标 tab 验证；本修复只保证中心级落点，不恢复深层 tab。
- 质量门禁 28 项：27 PASS/1 WARN（实现改动已同步本文档）。
