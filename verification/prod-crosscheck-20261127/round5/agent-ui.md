# Round 5 · 用户可见面浏览器复测（verify5-ui）

- 时间：2026-11-30 05:20–05:24（Asia/Shanghai）
- 目标：`http://127.0.0.1:3103`（dev-login 取会话后进入工作台）
- 浏览器：Playwright chromium 1.65.1，headless，1440×1000
- 范围：#98 / #100 / #101 / #102 的用户可见面；只读，未改代码、未 commit、未重启、未写生产。
- 结果：**13 项，11 pass / 2 fail**；页面异常 0，console error 1（预期 403 噪音），5xx/404 业务响应 0。

## 结论

| 问题 | 可关性 | 依据 |
| --- | --- | --- |
| #98 `APPLICATION_APP_STALE` | **可关** | 已发布应用显示 `已发布 · 修订 1`，页面无 `APPLICATION_APP_STALE`；同源带 `appId` 的 capability 返回 200 `executable/HUMAN_CONFIRMATION_REQUIRED`；v1.1 正式动作徽标为“可执行（须人工确认）”。 |
| #100 公开入口/深链 | **不可关** | 安全头子项通过，但两个工作台深链均 303 丢路径到 `/workbench` 首页/新会话，未落到正式本体或数据目录工作台。 |
| #102 显式模型版本 | **可关** | 业务对象页正常显示版本目录与 20 行结果，无 `INVALID_SEMANTIC_RESPONSE`；API 侧 8 组显式版本读取均 200。 |
| #101 限流/负向鉴权 | **本报告未评估** | UI 未覆盖；API 侧 8×401 后 429（Retry-After 60）有证据，不由本报告关闭。 |

> 应用中心 caveat：当前 UI 的 `capability(selection)` 不携带 `appId`，页面本身无法渲染 appId 级判定。#98 的 appId 证据来自**浏览器同源会话内的只读 POST**，不是页面文案。

## 环境版本：必须注意

`npm run dev:status` 实测：

```text
currentRevision: 081b2647438364ca0b67a876e14c7eba8a0b7a51
runningRevision: 7da896c87ae7cb2ab34c1f1a796c018b9278351f
```

即 **3103 实际运行的不是 HEAD 081b2647**，与“本地已运行最新代码”的转述不一致。本报告所有结论只代表运行中的 `7da896c8`；深链失败是该运行版本的真实用户可见行为，不能仅凭源码判断关闭。若需验证 HEAD，需按流程重启到 081b2647 后复测。

## 分项结果

### 1. 应用中心（#98）

- 已发布应用：`验收应用-合作伙伴状态` / `已发布 · 修订 1` / `partner v1.1 · maintain-partner` / `acb6ec56-66f2-461b-a041-498f579674f5`。
- 详情：`已发布 · 修订 1 · 发布于 2026/11/27 08:34:12`；页面不含 `APPLICATION_APP_STALE`。
- 带 appId 的只读 capability：`HTTP 200`，`status=executable`，`code=HUMAN_CONFIRMATION_REQUIRED`，`provider=platform-property-update@1`。
- v1.1 正式动作徽标：`可执行（须人工确认）`，技术码 `HUMAN_CONFIRMATION_REQUIRED`。
- 持久化提案列表：7 条 partner v1.1 提案，含执行成功、已补偿、待显式执行、待人工确认等状态。

### 2. 工作台深链（#100）— **失败**

| 请求 | HTTP 链 | final URL | 页面 |
| --- | --- | --- | --- |
| `/workbench/ontology/model` | 303 → 200 | `/workbench` | 工作台首页/新会话输入框，不是本体建模 |
| `/workbench/data/catalog` | 303 → 200 | `/workbench` | 同上 |

两张截图（`R5-05`、`R5-06`）字节数相同（70224），均为首页。脚本初版曾因侧栏包含“本体中心”误判 S07 pass，人工核对截图与正文后已改为 fail。

### 3. 共享配置 dsh 功能开关

- 版本区完整：`v0.2.3-alpha.2`，官方同渠道 `0.2.1-alpha.5`，alpha 通道；`已是最新`；`已保存到共享配置服务 · 2026/10/17 21:52:16`。
- 实例应用状态：`已应用` / `已保存草稿 与已发布一致` / `已发布版本 v44` / `实例应用版本 v44`。
- 12 个开关均渲染（自动检查、规划模式、Goal、直接子 Agent 委派、AgentTeam、MCP、联网搜索、网页抓取、工作区文件编辑等），未见 404 / 409 / `ACCOUNT_CHANGED`。

### 4. 知识库子串检索（#102 相关回归）

- `POST /metaontoos-platform/knowledge-api/search` → `200`。
- 响应 `keys=[items,hiddenFields]`，`items=6`，`hiddenFields=[]`。
- 页面显示 `子串检索结果 6`，命中 D3 资产来源验收、r4c-验收知识、设备维护说明等；无“知识库返回的检索结果无效”。

### 5. 业务对象页

- `本体权威存储 · 已就绪`。
- 版本下拉含 `acceptance-r6-f1-20261126000349/1`、`local-ontology 22`、`23.1`、`snapshot-4`、`snapshot-5（当前生效）`、`snapshot-6`、`snapshot-7`。
- 默认查询表格 20 行，`role=alert` 为空，无 `INVALID_SEMANTIC_RESPONSE` / “响应无效”。

### 6. 数据目录业务关联

- 演示设备台账行：`2 项问题 / object-excel-demo-workshop-1015`，带“查看内容 / 关联业务对象”操作。
- 页头说明该列统计映射结果与检查问题；本轮只验证列渲染与文案，未进入映射弹窗。

### 7. 控制台与安全头

- `pageerror`：0。
- 业务 5xx/404：0。
- console error：1 条 `403 (Forbidden)`，为工作台登录探测噪音（历史同位置 `/api/remoteConnection/loginUrl`），不影响页面。
- `/workbench` 200 响应头：`content-security-policy: frame-ancestors 'self'`、`x-frame-options: SAMEORIGIN`、`strict-transport-security: max-age=31536000`、`cache-control: no-store`、`referrer-policy: no-referrer`；页面正常渲染。API 样本另有 `x-content-type-options: nosniff`、`content-security-policy: default-src 'none'; frame-ancestors 'self'`。

## 截图（10 张）

目录：`screens-ui5/`

1. `R5-01-home.png` — 登录后工作台首页
2. `R5-02-app-center.png` — 应用中心
3. `R5-03-app-detail.png` — 已发布应用详情
4. `R5-04-app-capability.png` — v1.1 正式动作可执行徽标
5. `R5-05-deep-ontology.png` — `/workbench/ontology/model` 落到首页（失败）
6. `R5-06-deep-catalog.png` — `/workbench/data/catalog` 落到首页（失败）
7. `R5-07-dsh.png` — dsh 版本区与实例应用状态
8. `R5-08-kb-search.png` — 知识库“设备”子串检索 6 条
9. `R5-09-data-objects.png` — 业务对象默认查询 20 行
10. `R5-10-data-catalog.png` — 数据目录业务关联列

## 产物

- `round5/agent-ui.json` — 机器可读结果（本报告为准；raw 中的 S07 初判已被人工纠正）
- `round5/ui5-final-raw.json` — 原始抓取数据
- `screens-ui5/` — 上述 10 张截图

## 边界

- 只读验证，未修改代码、未 commit、未重启实例、未写生产。
- 未覆盖：逐版本切换、数据目录映射弹窗、限流/错误口令 UI、生产环境。
- 运行版本与 HEAD 不一致（7da896c8 vs 081b2647），复测生产/最新代码前需先解决版本漂移。
