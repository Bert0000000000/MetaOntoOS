# Round6 增量复测与 CI 阻断诊断

日期：2026-11-30 06:00–06:15（Asia/Shanghai）
基线：`f50a5af6 feat(workbench): restore center deep links`
环境：本地 3103/3104；生产只读；未部署、未写生产。

## 结论

- 本轮修复 `#104` 深链中心级落点，API 19/19、浏览器 3/3 通过，未发现回归。
- `#105` 的 0-step 根因已定位为 **GitHub 账户级 Actions 计费阻断**，不是 workflow、仓库设置或 runner 配置问题。
- 生产 `#91` 仍 401、`#83` 无 active 本体；生产仍不可验收。
- 未发现新的 P0/P1 产品缺陷；仅记录两项可观测性/子区深链 minor。

## 1. API 增量复测（verify6-api）

结果：**19/19 pass，0 fail，0 5xx，无回归**。

覆盖：
1. 5 个深链 `Accept: text/html` 均 303，Location 分别带 `panel=metaontoos-center-ONTO|DATA|AI|APP|SHARED`，原 query（`scope=all`）保留；伪造 panel 被替换为单值。
2. `/workbench?panel=metaontoos-center-DATA` 200 HTML，含 `__DSH_BOOT__` 与 `@metaontoos/platform-frontend`，非聊天壳。
3. `/metaontoos-platform/auth/config` 200，无 `bootstrapEmail`。
4. `/dsh-runtime`、`/dsh-version` 仅 Cookie 均 200；runtime `appliedVersion/publishedVersion=44`。
5. `registration-context` 200，`local-ontology / auto-23 / revision 28`。
6. `mapping/coverage` 200 `{items:[...]}`。
7. 对象查询 200（3 行、complete=true）；语义 catalog 200（8 个模型、1 个 workspaceActive）。
8. 匿名深链 303 → `/login?reason=session-expired`，不带 panel；匿名 `/workbench` 仍 401。

证据：`agent-api.json`、`agent-api.md`。

## 2. 浏览器深链复测（verify6-ui）

结果：**3/3 pass，0 fail**，0 JS error、0 未捕获异常。

| 深链 | 浏览器落点 |
| --- | --- |
| `/workbench/ontology/model` | 本体中心 · 本体列表（34 个对象，snapshot-5 / 修订 6） |
| `/workbench/data/catalog` | 数据中心 · 数据目录（145 份/121 来源/13,618 条） |
| `/workbench/ai/knowledge` | AI 中心 · 知识库子区（F4 修复后复测 12/12） |

三项均：303 链完整、最终 URL 去掉 `panel`/`area`、主区为对应中心内容、不是聊天壳。截图见 `screens-ui6/`。

已知 minor：
- **F4（已修）**：AI 子区深链原先只到“数字员工”；本轮增加 `area` 白名单与 `AiHubPage initialArea`，浏览器复测 `/workbench/ai/knowledge` 直接落知识库、`/workbench/ai` 仍默认数字员工，12/12 pass。证据 `agent-ui-ai-area-retest.md/.json`、`R6-07-ai-knowledge-deeplink-fixed.png`。
- **F5（info）**：本体中心页面没有 `data-metaontoos-main` 标记，自动化只能用内容断言；其余中心有该标记，属可观测性缺口，不阻断功能。

## 3. CI #105 根因

证据：`f50a5af6`、`82092439`、`22eac3e5` 的 9 个 job 均 0 step、`runner_name` 为空；每个 job 带同一条 check-run annotation：

```text
The job was not started because recent account payments have failed or your spending limit
needs to be increased. Please check the 'Billing & plans' section in your settings
```

补充：run timing `billable.UBUNTU.total_ms=0`；日志 ZIP 22 字节空包；`actions.permissions.enabled=true`、workflow active、`runs-on: ubuntu-24.04` 合法、self-hosted runner 0（未使用）、GitHub status operational。最后成功为 2026-11-04T15:46Z `ef54c0fe`，11-04T16:34Z 起连续失败，发布门因此恒 skip。

结论：账户级计费阻断，只能由管理员在 GitHub `Billing & plans` 处理；workflow/仓库设置无需修改。

## 4. 生产状态（只读）

- `GET /metaontoos-platform/auth/config` 200。
- `GET /metaontoos-platform/auth/session` 401 `UNAUTHORIZED`。
- 无合法会话，不能执行已授权的 `POST /api/ontology/model/publish`；`#83`（无 active 本体）、`#91`（登录 401）、`#94`（生产写路径）仍开放。

## 5. 结论与边界

- 本地 `f50a5af6` 的 #104 中心级修复与 F4 AI 子区修复已由 API 与真实浏览器两路独立确认。
- 生产“所有功能可用”仍不能判定；CI 也不能判定全绿。
- 未修复/未验证：F5 可观测性标记；生产 #83/#91；CI #105 计费。
