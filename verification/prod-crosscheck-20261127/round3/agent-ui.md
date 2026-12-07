# MetaOntoOS 本地实例 UI 全功能复测（round3 · agent-ui）

- 目标：`http://127.0.0.1:3103`（本地固定实例，revision **0fbdaf69**，personal-runtime 模式；后端 `http://127.0.0.1:3104` health `{"ready":true}`）
- 时间：2026-11-30 02:56–03:30（Asia/Shanghai）
- 工具：Playwright 1.65.1 + Chromium 1255（headless，1680×1050）
- 登录方式：`/metaontoos-platform/auth/dev-login`（303 → `/workbench`，HttpOnly cookie）
- 范围：仅本地，未测生产、未猜密码、未改产品代码、未重启服务、未提交

## 1. 结论摘要

| 指标 | 数值 |
| --- | --- |
| 记录 UI 状态 | 122 |
| 通过 | 103 |
| 主要断言失败 | 16 |
| 阻塞/未执行 | 3 |
| 截图 | 131（`screens-ui/`） |
| P0 | 2 |
| P1 | 4 |
| P2 | 2 |
| P3 | 1 |

**总体判断：不可放行。** 登录页因 502 完全无表单（账号密码登录不可用）；任何 `/workbench/<seg>` 深链白屏；共享配置「dsh 功能开关」在个人运行时为死入口；知识库来源、数据目录业务关联列、业务对象 tab 三处数据面读取失败。#97（4 MiB 整模型保存）与 #92 D6（退出登录）经 UI 实测通过。

> 说明：数据目录的「业务关联读取失败」横幅会出现在该页几乎所有状态上（点击/筛选/翻页都不消失），仅按缺陷计入 1 次 fail，未重复计数；其余受同一缺陷影响的约 12 个状态按“自身断言通过”计入 pass。

## 2. P0（阻断）

### P0-1 登录页恒 502，无账号密码表单
- 现象：`/login` 只显示「暂时无法读取登录配置，请稍后重试。」+「重新加载」，DOM 中 **0 个 input**；`?reason=signed-out`、`?reason=session-expired` 与匿名访问显示同一文案，退出/过期语义丢失。
- 网络：`GET /metaontoos-platform/auth/config → 502 {"message":"账号服务响应无效，请重试。"}`
- 根因（代码已核）：`backend/src/identity/service.ts:83-88` 在 initialized 后不再返回 `bootstrapEmail`；`integrations/dsh-workbench/src/account-auth-host.mjs:36-39` 对 `/config` 仍强制 `text(payload.bootstrapEmail)`，失败即抛，被 190 行映射为 502。带 Bearer apiToken 直调 3104 `/api/auth/config` 返回 200 `{"mode":"account","bootstrapRequired":false}`，证明账号服务正常、宿主投影过严。单测夹具恒带 bootstrapEmail（`account-auth-host.test.mjs:33`）故未捕获。
- 最小复现：打开 `http://127.0.0.1:3103/login` → 见错误文案且无输入框；`curl -i /metaontoos-platform/auth/config` → 502。
- 证据：`A01-login-anon.png`、`A02-login-reload.png`、`A03-login-signed-out.png`、`A04-login-session-expired.png`、`A05-auth-config-502.png`

### P0-2 `/workbench/<seg>` 深链白屏
- 现象：已登录访问 `/workbench/ontology`、`/workbench/data`、`/workbench/shared/policies`、`/workbench/ai/employees`、`/workbench/unknown-segment-xyz` 均为纯白页（截图 7,611 B）；刷新、后退仍白屏；`/workbench/`（无子路径）正常。
- 网络：外壳 200，但相对资源被解析为 `/workbench/assets/index-BtxxnGTn.js`、`/workbench/assets/vendor-*.css`、`/workbench/plugins/??…` → 404 / `net::ERR_ABORTED`。
- 根因：`personal-runtime-gateway.mjs:239` 把子路径重写为 `/workbench` 外壳，但 `index.html` 资源全为相对路径（`./assets/...`）。已核实 HTTP 探测：带 cookie + `Accept: text/html` 时三个子路径均 200、len=49301、title=HuntianOS（同一外壳）；无效 cookie 401；非 html Accept 404。修复方向：302 到 `/workbench`，或资源改绝对 `/assets` 基路径。
- 最小复现：dev-login 后访问 `/workbench/ontology` → 白屏，DevTools 中 `/workbench/assets/*.js` 404。
- 证据：`A08`–`A13`

## 3. P1

### P1-1 共享配置 → dsh 功能开关：接口 404，恒「读取失败」
- 网络：`GET /metaontoos-platform/dsh-runtime → 404`、`GET /metaontoos-platform/dsh-version → 404`，`{"code":"NOT_FOUND","message":"平台接口路径不存在。"}`
- 根因：实例以 personal-runtime 运行（`D:/Hermes/Runtime/MetaOntoOS/development/instance.json`；platform.log `2026-11-29T18:44:57Z Personal dsh gateway ready`）。`personal-runtime-gateway.mjs:79-88` 业务白名单未含 dsh-runtime/dsh-version，第 232 行对未列前缀统一 404。容器内 `personal-runtime/host.mjs:30` 已注册 host，但网关不放行。
- 复现：共享配置 → dsh 功能开关 → 「读取失败」+ 两个 404。
- 证据：`G06-shared-dsh 功能开关.png`

### P1-2 AI 中心 → 知识库：来源读取 400（pageSize=100 越界）
- 网络：`GET /metaontoos-platform/data-api/assets?page=1&pageSize=100 → 400 {"message":"查询参数无效。"}`
- 根因：`frontend/packages/workbench/src/features/ai/data-center-sources.ts:54` 写死 `pageSize=100`；`backend/src/data/domain.ts:33` catalog 限制 `pageSize ∈ [25,50]`。实测同接口 25/50 → 200，100 → 400。
- 影响：知识接入无法选择任何数据中心来源（阻塞 B-04）。
- 证据：`F13-ai-tab.png`（横幅「数据中心来源读取失败。知识接入必须选择数据中心来源，请稍后重试。」）

### P1-3 数据中心 → 数据目录：「业务关联」列全量失败
- 现象：红条「业务关联状态读取失败：对象映射响应无效或与请求不一致，请重新读取。。」（双句号）；每行「状态未知 / 读取失败」；点「重试读取业务关联」「刷新目录」、翻到第 2 页均不恢复。
- 网络：无 4xx/5xx；对应覆盖度响应 200 但未通过前端契约校验（`INVALID_DATA_MAPPING_RESPONSE`，`http-data-mapping-service.ts:37`；渲染点为 `DataPage.tsx:191`）。后端实际形状差异未验证。
- 证据：`C01`、`C08`、`C09`、`H21-data-catalog-page2.png`

### P1-4 数据中心 → 业务对象 tab：本体数据响应无效
- 现象：横幅「本体数据响应无效或与请求不一致，请重新读取。 · INVALID_SEMANTIC_RESPONSE。请重新读取以核对当前权限与数据修订。」；同屏显示「本体权威存储 · 已就绪」；「重新读取」无效。
- 网络：无 4xx/5xx；200 但契约校验失败（`http-semantic-data-service.ts:48`）。
- 证据：`C03`、`D10-business-objects-retry.png`、`H23-data-objects-tab.png`

## 4. P2 / P3

- **P2 dsh 聊天输入条遮挡工作台底部**：底部约 100px 被「Message or run a task…」浮层覆盖，鼠标点击「下一页」被拦截（`elementFromPoint` 命中浮层，Playwright 6s 超时）；DOM 直点后翻页成功。截图 `H12-data-catalog-25.png`、`H21`。
- **P2 退出后原因码错位**：`GET /auth/logout` 303 → `/login?reason=signed-out`（文案正确），但随后访问 `/workbench` 呈现 `?reason=session-expired`「登录状态已过期」。证据 `G20`–`G22`。
- **P3 首屏 403 噪声**：每次加载出现 `POST /api/remoteConnection/loginUrl → 403` + console error，不影响渲染。证据 `A06`、`A07`。

## 5. 已验证（通过）

- **#97：4 MiB 整模型保存通过。** 本体中心 → 物料 → 新建版本 `r3-97-probe` → 保存草稿：`POST /metaontoos-platform/ontology-kernel-api/commands → 200`，**request body 312,054 B**（>256KiB），响应 `{"state":"committed","receipt":{"kind":"saveModel","revision":1}}`；界面「本体草稿已保存，尚未发布。提交已确认并读回修订 1。」；「发布校验」200 `valid:true issues:[]`。未见 256KiB/413。**副作用**：本地 `local-ontology` 下新增未发布草稿版本 `r3-97-probe`（修订 1），未改 active、未发布。证据 `H02`–`H05`。
- **#92 D6 退出登录生效**：303 → `/login?reason=signed-out`，文案「你已退出登录，可以重新登录继续工作。」
- **分页可用**：「下一页」→「第 2 / 6 页 · 共 138 份」；每页数据是 10/25/50 份分段按钮（此前按 select 定位失败属测试工装误差）。
- **六入口与全部 tab 渲染**：平台首页；本体中心 6 个业务页 + 对象详情 9 子页；数据中心 7 tab；AI 中心 4 tab；应用中心 2 tab；共享配置 8 tab。除上述缺陷外无 console error、无 4xx/5xx。
- 弹窗抽检：新建身份（名称/身份类型/联系邮箱/分配角色/保存草稿与修改）、新建用户组、编辑身份会话策略（会话有效期/保存草稿与修改）均正常打开与 Esc 关闭；添加数据、上传与登记、上传文档识别、发布对象版本对话框均可用。
- 空态/错误态抽检：数据服务「服务未发布，不能调用。」、待处理真实数据问题清单、运行记录 worker 未启用提示、数据接入「尚未批准任何 HTTP/数据库目标」提示均按预期显示。

## 6. 阻塞与未验证

| 项 | 原因 |
| --- | --- |
| 账号密码登录、表单校验与错误提示 | P0-1 使表单不存在 |
| 「发布会话策略」提交 | 会改平台全局策略，未获授权；仅验证弹窗 |
| 数字员工「开始对话」 | 点击 12s 超时；同屏提示内置助手「不可用 · 当前个人实例无法确认 HuntianOS 预设的平台归属」，个人实例限制，未能区分环境与缺陷 |
| 知识接入选择来源 | 被 P1-2 阻断 |
| 生产环境任何行为 | 按任务要求只测本地 |

## 7. 证据索引

- JSON：`verification/prod-crosscheck-20261127/round3/agent-ui.json`
- 截图：`verification/prod-crosscheck-20261127/round3/screens-ui/`（131 张）
  - A01–A14 登录/深链/守卫；C01–C20 数据中心；D01–D14 数据详情与数据面重试；E01–E10 本体列表；F01–F09 对象详情 9 子页、F11–F21 AI/应用；G01–G19 共享配置与侧栏；G20–G22 退出与守卫；G23/H01–H06 保存草稿；H10–H23 筛选/分页/账号表单/会话策略/请求采样；B-* 六入口首屏
- 原始批次记录：`%TEMP%\dsh-pw\out\batch-*.json`、`%TEMP%\dsh-pw\agent-ui-batch-h*.json`（临时目录，仅辅助复核）
