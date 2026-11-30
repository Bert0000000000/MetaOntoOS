# MetaOntoOS round7 · 浏览器 UI 复测（verify7-ui）

> 目标 `http://127.0.0.1:3103` · HEAD `c33a3314` · 生成于 2026-11-30T00:19:41.004Z · Chrome 158 headless 1440×900 · 全程只读

**结论：27 项检查 → 25 通过 / 2 失败 / 0 阻塞；P0 0 · P1 0 · P2 1 · P3 3。**

## 1 方法

- 认证：`GET /metaontoos-platform/auth/dev-login` → `303` + `metaontoos_session`（HttpOnly/SameSite=Strict）→ `/workbench` 200。
- 深链：curl 带 cookie 验证 `303 Location`；浏览器侧 6 条深链各导航一次，等待正文稳定与加载态消失后取 URL/正文/截图。
- 页面状态：正文长度、`[data-metaontoos-main]`、active nav、错误条（`INVALID_*`/`读取失败`/`加载失败`/role=alert）、console.error、Runtime.exceptionThrown、Network.loadingFailed。
- 只读点击导航与 tab；未提交表单、未发布/激活/执行。截图 21 张见第 5 节。

## 2 逐项检查

| 检查 | 路由 | 结果 | 观测摘要 |
| --- | --- | --- | --- |
| auth-dev-login | /metaontoos-platform/auth/dev-login | pass | 303 → /workbench，会话 Cookie HttpOnly/SameSite=Strict，浏览器 document 200 |
| home-route | /workbench（无 panel） | **fail · P3** | 主区为 dsh 空聊天壳（299 字符），非平台首页；平台首页只能经侧边栏进入 |
| home-panel | /workbench → 侧边栏「平台首页」 | pass | 平台首页可见：34 本体对象 / 39 业务关系 / 212 本体属性，2D/3D、搜索、动效控制正常 |
| deeplink-303 | /workbench/{ontology/model,data/catalog,ai/knowledge,ai/employees,application,shared} | pass | 6 条深链均 303 → panel/area 映射正确，浏览器最终 /workbench 且 query 已清空 |
| onto | /workbench/ontology/model | pass | 本体列表：生效版本 snapshot-5 · 修订 6 · 34 个本体对象，首项 采购订单明细（9 属性 · 3 关系） |
| data-catalog | /workbench/data/catalog | pass | 数据目录：145 份可访问数据 / 121 个来源数据集 / 13,618 条已保存记录，筛选与分类可选 |
| data-catalog-association | /workbench/data/catalog | pass | 业务关联生效：演示设备台账 → object-excel-demo-workshop-1015 · 数据·可查看 · 2 项问题；BOM 等未登记 |
| data-access | /workbench/data/catalog → tab 数据接入 | pass | 数据接入：连接列表、文件上传入口、策略提示「尚未批准任何 HTTP 目标」为说明非错误 |
| data-objects | /workbench/data/catalog → tab 业务对象 | pass | 业务对象：已发布本体版本 snapshot-5 当前生效，对象/关系 20 行，数据修订 69 · 授权修订 366 |
| data-issues | /workbench/data/catalog → tab 待处理 | pass | 待处理：需要处理 2 / 已解决 14；9 次来源更新失败含 删除列 id/code/name/amount/updated_at 契约详情 |
| data-runs | /workbench/data/catalog → tab 运行记录 | pass | 运行记录：通知收件箱空、过期扫描未启用提示、运行列表与失败/成功徽标可见 |
| data-service | /workbench/data/catalog → tab 数据服务 | pass | 数据服务：已发布服务与契约 13 / 调用证据 20 / 已发布本体版本 8，详情与调用、以旧定义重建可用 |
| ai-knowledge | /workbench/ai/knowledge | pass | 知识库区（area=knowledge）：来源下拉含 20+ 数据中心资产；文案「当前是子串检索」；无报错 |
| ai-employees | /workbench/ai/knowledge → tab 数字员工 | pass | 数字员工：内置 HuntianOS + 质量审阅员/研究分析员（已发布 v1）、ZZ-BLACKBOX 草稿、F4 验收员工 |
| ai-connections | /workbench/ai/knowledge → tab A2A / MCP 连接 | pass | A2A / MCP 连接：明确「暂未开放」占位（AiHubPage.tsx:16），非空白/报错 → 产品缺口 P3 |
| ai-tasks | /workbench/ai/knowledge → tab 任务与测评 | pass | 任务与测评：空态「暂无真实运行记录」「运行详情 选择一条运行记录」，无报错 |
| app-proposals | /workbench/application | pass | 业务提案：动作 业务伙伴 v1.0/v1.1，持久化提案含 执行成功/已补偿/待人工确认 回执 |
| app-authoring | /workbench/application → tab 应用编排 | pass | 应用编排：应用列表 验收应用-合作伙伴状态 已发布·修订 1（partner v1.1），新建应用草稿表单可见 |
| shared-members | /workbench/shared | pass | 成员与身份：36 行，工作台操作员/平台管理员 有效，C8 验收成员多条已停用；「当前具有管理权限」 |
| shared-roles | /workbench/shared → tab 角色与授权 | pass | 角色与授权：角色目录 24 行，平台管理员 系统保护/1项草稿规则/v1 有效，含试算区 |
| shared-policies | /workbench/shared → tab 执行策略 | pass | 执行策略：应用业务执行预授权 预授权 ≤ 10000、确认组 ZZ-BLACKBOX-用户组、v1 有效 |
| shared-dsh | /workbench/shared → tab dsh 功能开关 | pass | dsh 开关：运行版本 v0.2.3-alpha.2、已应用/已发布 v44、功能配置 11 行、回滚与核对发布可用 |
| shared-history | /workbench/shared → tab 变更记录 | pass | 变更记录：最近 100 条，2026/11/30 04:24 状态变更/保存/dsh-rollback/发布 记录可见 |
| deep-link-url-normalization | 6 条深链 | pass | 最终 document 统一 /workbench、search==""，内部 panel/area 不残留 |
| console-clean | 全部 20 页 | pass | console.error=0、Runtime.exceptionThrown=0、role=alert 空、无 INVALID_*/读取失败/加载失败 |
| network-noise | 全部 20 页 | pass | 仅 manifest.webmanifest 401 与 /api/remoteConnection/loginUrl 403 的日志噪声（各 40 条）；无 loadingFailed |
| layout-composer-overlap | 全部中心页（数据/业务对象/运行/服务/数字员工） | **fail · P2** | dsh 聊天输入浮层固定覆盖中心页底部：数据目录第 4/5 行、业务对象表格、运行记录徽标、数据服务操作按钮被遮 |

## 3 失败与发现

### F1 · P3 · 根路由默认落 dsh 空聊天壳，平台首页无 URL 深链

GET /workbench 无 panel 时渲染 dsh 空聊天（299 字符），平台首页只能点侧边栏进入。workbench-deep-link.mjs 的 panelPattern 只接受 metaontoos-center-*，因此 ?panel=metaontoos-home 不被接受，刷新/分享无法直达首页。round6 已按设计基线接受该行为，本轮标记为 P3 设计缺口而非回归。

**建议**：在 centerPanels 增加 home: metaontoos-home（或让无 panel 的 /workbench 默认 selectPanel(HOME)），使根路径与首页深链一致。

**证据**：`integrations/dsh-workbench/src/workbench-deep-link.mjs`、`verification/prod-crosscheck-20261127/round7/screens-ui7/R7-01-workbench-root.png`

### F2 · P2 · dsh 聊天输入浮层遮挡中心页底部内容与操作

所有中心页底部内容滚到浮层下方时被遮挡，1440×900 下数据目录统计行、业务对象表格、运行记录徽标、数据服务与数字员工的底部行/按钮被覆盖；round6 截图同样存在，属既有布局缺陷，但会阻碍底部行的视觉核对与点击。

**建议**：为中心页滚动容器补底部安全区（约浮层高度 + 间距），或让浮层在中心页可作为可收起态；至少在 900px 高度下保证表格最后一行与操作按钮可点。

**证据**：`verification/prod-crosscheck-20261127/round7/screens-ui7/R7-04-data-catalog.png`、`verification/prod-crosscheck-20261127/round7/screens-ui7/R7-12-data-service.png`、`verification/prod-crosscheck-20261127/round7/screens-ui7/R7-13-ai-employees.png`

### F3 · P3 · 壳层资源 4xx 日志噪声（manifest 401、remoteConnection 403）

每页约 6 条、共 120 条 Log 级别 error：manifest.webmanifest 401 / Manifest fetch 提示各 40 条，/api/remoteConnection/loginUrl 403 40 条；不阻断渲染（loadingFailed=0），基线页同样出现，round6 已记录。

**建议**：为 /manifest.webmanifest 返回 204/200 或 302，登录后按需调用 remoteConnection；如为预期，可在 UI 侧静默该资源错误。

**证据**：`raw-ui7.json#console`、`raw-ui7.json#network`

### F4 · P3 · AI 中心「A2A / MCP 连接」为未开放占位

连接 tab 只有「暂未开放」文案（AiHubPage.tsx:16 硬编码），无连接列表/状态/管理入口；非空白、非报错，属产品缺口。

**建议**：后续迭代补连接注册与状态，或在导航中隐藏未开放入口直到有真实连接能力。

**证据**：`raw-ui7.json#tabCases[ai-connections]`、`verification/prod-crosscheck-20261127/round7/screens-ui7/R7-14-ai-connections.png`

## 4 控制台与网络

- 20 个页面 `console.error` / `Runtime.exceptionThrown` 均为 0；无 `INVALID_*`、`读取失败`、`加载失败`、`role=alert` 错误条。
- 日志噪声：`manifest.webmanifest` 401 与 Manifest fetch 提示各 40 条、`/api/remoteConnection/loginUrl` 403 40 条（共 120 条），`Network.loadingFailed=0`，round6 已记录为登录后壳层噪声。
- 深链服务端 303（见 `deep-link-headers.txt`），浏览器最终统一为 `/workbench`、query 为空；客户端 `client.tsx:313-331` 在读取后 replaceState 清除 `panel`/`area`。

## 5 截图

- [R7-00-login-landing.png](verification/prod-crosscheck-20261127/round7/screens-ui7/R7-00-login-landing.png)
- [R7-01-workbench-root.png](verification/prod-crosscheck-20261127/round7/screens-ui7/R7-01-workbench-root.png)
- [R7-02-platform-home.png](verification/prod-crosscheck-20261127/round7/screens-ui7/R7-02-platform-home.png)
- [R7-03-onto.png](verification/prod-crosscheck-20261127/round7/screens-ui7/R7-03-onto.png)
- [R7-04-data-catalog.png](verification/prod-crosscheck-20261127/round7/screens-ui7/R7-04-data-catalog.png)
- [R7-05-ai-knowledge.png](verification/prod-crosscheck-20261127/round7/screens-ui7/R7-05-ai-knowledge.png)
- [R7-06-app-proposals.png](verification/prod-crosscheck-20261127/round7/screens-ui7/R7-06-app-proposals.png)
- [R7-07-shared-members.png](verification/prod-crosscheck-20261127/round7/screens-ui7/R7-07-shared-members.png)
- [R7-08-data-access.png](verification/prod-crosscheck-20261127/round7/screens-ui7/R7-08-data-access.png)
- [R7-09-data-objects.png](verification/prod-crosscheck-20261127/round7/screens-ui7/R7-09-data-objects.png)
- [R7-10-data-issues.png](verification/prod-crosscheck-20261127/round7/screens-ui7/R7-10-data-issues.png)
- [R7-11-data-runs.png](verification/prod-crosscheck-20261127/round7/screens-ui7/R7-11-data-runs.png)
- [R7-12-data-service.png](verification/prod-crosscheck-20261127/round7/screens-ui7/R7-12-data-service.png)
- [R7-13-ai-employees.png](verification/prod-crosscheck-20261127/round7/screens-ui7/R7-13-ai-employees.png)
- [R7-14-ai-connections.png](verification/prod-crosscheck-20261127/round7/screens-ui7/R7-14-ai-connections.png)
- [R7-15-ai-tasks.png](verification/prod-crosscheck-20261127/round7/screens-ui7/R7-15-ai-tasks.png)
- [R7-16-app-authoring.png](verification/prod-crosscheck-20261127/round7/screens-ui7/R7-16-app-authoring.png)
- [R7-17-shared-roles.png](verification/prod-crosscheck-20261127/round7/screens-ui7/R7-17-shared-roles.png)
- [R7-18-shared-policies.png](verification/prod-crosscheck-20261127/round7/screens-ui7/R7-18-shared-policies.png)
- [R7-19-shared-dsh.png](verification/prod-crosscheck-20261127/round7/screens-ui7/R7-19-shared-dsh.png)
- [R7-20-shared-history.png](verification/prod-crosscheck-20261127/round7/screens-ui7/R7-20-shared-history.png)

## 6 边界与未覆盖

- 生产 401 禁止访问：仅验证 127.0.0.1:3103，未触碰生产。
- 未执行任何写操作：发布/激活/提交/新建均未触发；在此约束下未发现需要写操作才能继续的页面。
- 数据运算、插件、自动化任务、更多 等入口不在本轮任务清单内，未点检。
- headless 1440×900；首屏 Page.navigate 偶发 CDP 命令超时（页面仍完成加载），已改用 Runtime.evaluate 轮询确认 document 与状态。
- 聊天浮层遮挡（P2）导致底部长表格行/按钮无法目视逐行核对，但 DOM 文本与行数仍已采集。

## 7 机器可读明细

`checks[]`（id/route/status/observed/expected/evidence）、`summary`、`findings[]` 见 `agent-ui.json`；原始抓取见 `raw-ui7.json` 与 `raw-ui7.extract.md`。
