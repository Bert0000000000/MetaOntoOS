# CI 诊断：GitHub Actions 全 job 秒失败（issue #105）

- 采集时间：2026-11-30T06:01Z 起（本地时区 Asia/Shanghai 06:01–06:12）
- 仓库：`Bert0000000000/MetaOntoOS`（private，owner 为 **User** 账号，非组织）
- 最新 main：`f50a5af6`；对比 SHA：`82092439`、`22eac3e5`
- 方式：只读 `gh api` / `gh run view` / `curl`；未修改任何仓库设置、未推送、未触发部署

## 1. 结论

**根因已定位为账户级 GitHub Actions 计费/支出上限阻断，不是 workflow 语法、不是私有仓库 runner 分配、不是组织策略、也不是仓库设置。**

全部 9 个 job 的 check-run 上都挂着同一条失败注解，原文：

```
The job was not started because recent account payments have failed or your spending limit
needs to be increased. Please check the 'Billing & plans' section in your settings
```

这是 GitHub 在**分配 runner 之前**就拒绝启动 job 的专用报错。因此 job 表现为：`steps = []`、`runner_name = ""`、`labels = ["ubuntu-24.04"]`、2–3 秒内 failure、日志不存在。

置信度：**高**（注解文本 + 三个 SHA 一致 + 首次失败点一致 + timing 计费 0ms 互相印证）。
唯一未直接读数的是"到底是付款失败还是支出上限/额度耗尽"——当前 token 缺 `user` scope，无法调计费 API（见 §7）。

## 2. 最近 3 次 CI run 的 job 明细

三个 run 结构完全相同：**9 个 job，全部 `conclusion=failure`，全部 `steps` 数量 = 0，`runner_name` 为空**。

| run id | SHA | 事件 | attempt | 触发起止 | run 时长 |
| --- | --- | --- | --- | --- | --- |
| 46314188622 | `f50a5af6` | push | 1 | 2026-11-29T21:48:24Z → 21:48:29Z | ~5s |
| 46313510066 | `82092439` | push | 1 | 2026-11-29T21:41:03Z → 21:41:09Z | ~6s |
| 46312674992 | `22eac3e5` | push | **2**（重跑） | 2026-11-29T21:32:08Z 创建；attempt2 21:35:46Z → 21:35:54Z | ~8s |

`f50a5af6` 的 9 个 job（示例，其余两次同构）：

| job id | name | conclusion | steps | runner_name | labels | started | completed |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 141507171220 | Browser (website and official dsh) | failure | 0 | "" | ubuntu-24.04 | 21:48:24Z | 21:48:27Z |
| 141507171544 | Merge quality gate | failure | 0 | "" | ubuntu-24.04 | 21:48:25Z | 21:48:26Z |
| 141507171553 | Source tests and builds | failure | 0 | "" | ubuntu-24.04 | 21:48:25Z | 21:48:27Z |
| 141507171557 | Browser (prototype-ontology) | failure | 0 | "" | ubuntu-24.04 | 21:48:25Z | 21:48:26Z |
| 141507171571 | Browser (prototype-application) | failure | 0 | "" | ubuntu-24.04 | 21:48:25Z | 21:48:26Z |
| 141507171613 | Browser (prototype-data-shared) | failure | 0 | "" | ubuntu-24.04 | 21:48:25Z | 21:48:27Z |
| 141507171653 | Browser (prototype-ai) | failure | 0 | "" | ubuntu-24.04 | 21:48:25Z | 21:48:26Z |
| 141507171665 | Workflow validation | failure | 0 | "" | ubuntu-24.04 | 21:48:25Z | 21:48:27Z |
| 141507184316 | CI（汇总门） | failure | 0 | "" | ubuntu-24.04 | 21:48:27Z | 21:48:29Z |

`22eac3e5` 的 attempt 1 同样是 9 job / 0 step / `runner_name` 长度 0，其中
`Source tests and builds = 141502414242` 正是 issue #105 正文引用的那个 job id，可交叉对上。

重点：**`Workflow validation`（actionlint 那一步）也失败在 step 0**。如果 workflow YAML 语法有问题，actionlint 至少会先跑起来再报错；它连 step 都没进，说明失败发生在 YAML 求值/runs-on 解析**之前**的账户闸门。

## 3. 注解（annotations）与 check-run 文本

`GET /commits/{sha}/check-runs` + `GET /check-runs/{id}/annotations`：

- `f50a5af6`：10 条 check-run，其中 9 条 failure + 1 条 `release`（Tencent deploy 触发）skipped；**9 条 failure 全部带 billing 注解**。
- `82092439`：9 条 failure 注解文本完全一致。
- `22eac3e5`：9 条 failure 注解文本完全一致。
- 首次失败点 `034e8478`（run 41868569480）：注解文本同样一致。

原始注解对象（job 141507171220）：

```json
[{
  "path": ".github",
  "blob_href": "https://github.com/Bert0000000000/MetaOntoOS/blob/f50a5af650385d9c16a97e56fc644564c5fdd8cf/.github",
  "start_line": 1, "end_line": 1,
  "annotation_level": "failure",
  "title": "",
  "message": "The job was not started because recent account payments have failed or your spending limit needs to be increased. Please check the 'Billing & plans' section in your settings",
  "raw_details": ""
}]
```

## 4. run 状态与日志可得性

- run 级：`status = completed`、`conclusion = failure`（不是 cancelled/timeout/startup_failure）。
- `gh run view 46314188622 --log` → `log not found: 141507171220`。
- `GET /actions/runs/46314188622/logs` → 返回 22 字节**空 ZIP**（仅 `PK\x05\x06` 结束记录），无任何 job 日志流。
- `GET /actions/runs/46314188622/timing` →
  ```json
  {"billable":{"UBUNTU":{"total_ms":0,"jobs":9,"job_runs":[{...9 条 duration_ms:0}]}},"run_duration_ms":5000}
  ```
  **计费 0ms**：runner 从未被占用，进一步排除 "runner 启动后崩溃" 与 "私有仓库分钟数按使用扣费" 之外的假设。

"0-step" 不是观测缺失，而是**因为 job 没被启动过**，所以 steps 数组本来就没有元素；这与 runner 分配失败/账户被拒的语义完全一致。

## 5. 仓库与 workflow 侧排查（逐条排除）

| 检查项 | 读数 | 判断 |
| --- | --- | --- |
| Actions 开关 | `enabled=true` | 正常 |
| allowed_actions | `all`（`sha_pinning_required=false`） | 未被限制到 selected actions |
| workflow 默认权限 | `default_workflow_permissions=read`，`can_approve_pull_request_reviews=false` | 不阻断 job 启动 |
| workflow 状态 | `CI`、`Tencent deploy` 均 `active`（384543909 / 388197154） | 未被禁用 |
| self-hosted runners | `total_count = 0`（`runners: []`） | 无自建 runner；但 workflow 也不用它 |
| `runs-on` | `ci.yml` 6 处均为 `runs-on: ubuntu-24.04`（Workflow validation / Source tests and builds / Browser matrix / Browser platform / Merge quality gate / CI 汇总）；`tencent-deploy.yml:30` 同 | 全部指向 **GitHub 托管** runner，不依赖自建 runner |
| owner 类型 | `User`（非 org） | **组织策略假设直接排除**：个人账号没有 org-level runner group / policy 层 |
| 仓库可见性 | private | 私有仓库按分钟计费，与账单阻断一致 |

结论：仓库设置、workflow 语法、runs-on 标签三方面都**没有**可指认的问题；`ubuntu-24.04` 是合法托管标签（若标签非法，报错会是 "No runner matching the specified labels" 或 workflow 无法启动，而不是 billing 注解）。

## 6. 影响面（比 issue 描述更早、更广）

issue #105 正文写 "Since 2026-11-26"，**实测起算点应更正为 2026-11-04**：

| 指标 | 读数 |
| --- | --- |
| 最后一次成功 CI run | `41861277514`，`ef54c0fe`，2026-11-04T15:46:48Z |
| 最后一个成功之前的成功串 | 11-04 当天 13:12–15:46 连续成功（60 条历史成功） |
| 首次账单注解失败 | run `41868569480`，`034e8478`，**2026-11-04T16:34:07Z**（该 run 共 3 次 attempt，全失败） |
| 2026-11-05 起成功次数 | **0** |
| 2026-11-04T16:30Z 起 CI 结果分布（workflow 384543909） | **failure 156、success 0**、cancelled 1 |
| GitHub 平台状态（githubstatus.com 此刻） | 总体 `All Systems Operational`，`Actions = operational` |

即：**连续 25 天、156 次 CI run 全红，且 0 次成功**。这不是 11-26 才出现的现象，而是 11-04 下午起就持续存在的账户级阻断；11-26 只是被注意到的时点。

这也解释了 `Tencent deploy` 全部 `skipped`：该 workflow 由 `workflow_run` 触发，前置条件是"当前 main + 同 SHA 成功 CI"，CI 永不绿 → 部署恒 skip。**生产发布门因此是"结构性"阻断，而非发布配置错误。**

## 7. 为什么不能进一步区分"付款失败"与"支出上限/额度耗尽"

- `GET /users/Bert0000000000/settings/billing/actions` → `404 Not Found`，且 gh 提示 `This API operation needs the "user" scope`。
- 当前 token scopes：`delete_repo, gist, read:org, repo, workflow`——**没有 `user`**。
- 本会话为委派的只读诊断，按约束不发起 `gh auth refresh`、不改 billing、不改仓库设置。

因此以下三种子情形**都能产生同一条注解**，需要用浏览器登录后看 Billing 页面才能判定：

1. 付款方式失败（卡过期/扣款失败）——注解里 "recent account payments have failed" 的字面情形；
2. 支出上限（spending limit）设为 0 或已触顶——注解里 "spending limit needs to be increased"；
3. 免费额度/已购分钟数耗尽且未开启付费超限——在私有仓库上等价于 (2)。

**可判别的行为线索（假设，需验证，不作结论）**：若为月度免费分钟数耗尽，GitHub 计费周期在 UTC 月初重置，即 2026-12-01T00:00Z（本地 12-01 08:00）之后 CI 可能自行恢复；若为付款失败或 spending limit=0，则月初重置也不会恢复。**这正好构成一个零成本的判别实验**（见下节 A3）。

## 8. 建议动作（给仓库/账户管理员，按顺序）

**A. 立即（5 分钟，人工，只读判断）**
1. 打开 `https://github.com/settings/billing` → **Plans and usage / Actions**：确认
   - Payment method 是否 valid（是否有红色 failed payment 提示）；
   - **Spending limit** 当前值（若为 `$0`，这就是直接原因）；
   - 本月 `Included minutes` 已用量与重置日。
2. 同一页面若显示 "Your account has been flagged / payment failed"，按 GitHub 提示更新付款方式。

**B. 恢复（由管理员执行，AI 不代做）**
- 情形 2/3：把 Actions 的 spending limit 设为一个大于 0 的额度（例如 $5–$10，本项目 156 run × 单 run 十几分钟量级，成本很低）。
- 情形 1：更新付款方式后等待 GitHub 解除 hold（通常分钟级到小时级）。
- 若短期确实无法恢复计费：退路是**自建 runner**，但那需要**两步都做**——先在 repo Settings → Actions → Runners 注册自建 runner 并打上标签，再改 `runs-on` 指向该标签；当前仓库 `total_count = 0`，只注册不改 `runs-on` 无效。**不建议**为了绕过账单把 `runs-on` 改成 `self-hosted`：目前没有任何自建 runner，改了只会换一种失败。

**C. 恢复后验证（只读，可自动）**
```bash
# 1) 确认取消阻断：重跑一个已有 run，看 annotation 是否消失、steps 是否 >0
gh run rerun 46314188622 --repo Bert0000000000/MetaOntoOS
gh api repos/Bert0000000000/MetaOntoOS/actions/runs/46314188622/attempts/2/jobs \
  --jq '.jobs[] | [.name, .conclusion, (.steps|length), .runner_name] | @tsv'
# 期望：steps 变 >0，runner_name 形如 "GitHub Actions 12"
```
```bash
# 2) 确认 f50a5af6 全绿后再触发/放行部署
gh run list --repo Bert0000000000/MetaOntoOS --workflow ci.yml --limit 3
gh run list --repo Bert0000000000/MetaOntoOS --workflow tencent-deploy.yml --limit 3
```

**D. 不要做的事**
- 不要为了让 CI "绿" 而删掉 `CI` 汇总门或把 required checks 降级——注解已证明失败与业务代码无关，降级只掩盖问题。
- 不要改 `actionlint` 步骤或 workflow 结构来"修" 0-step：失败点在任何 step 之前。
- 不要在未确认计费恢复前推送新 commit 触发大批 run（每次都只会再刷一条 failure 记录，并把 issue 的失败计数继续推高）。

## 9. 生产 `auth/session` 复核（只读）

```
GET https://192.144.136.178/metaontoos-platform/auth/session   (curl -k, 无凭据)
HTTP/1.1 401 Unauthorized
Server: nginx/1.28.3 (Ubuntu)
Date: Sun, 29 Nov 2026 22:05:04 GMT
Cache-Control: no-store
X-Content-Type-Options: nosniff
Referrer-Policy: no-referrer

{"message":"请登录后访问工作区。","code":"UNAUTHORIZED"}
```

结论：**仍为 401**，与 round5 结论一致（#91 未解除）。未猜测密码、未尝试登录、未带任何凭据。401 是"未认证"的正确 fail-closed 行为，本身不构成缺陷；但它意味着**生产功能链路仍无法由自动化验证**——与 CI 阻断叠加后，本轮仍不能宣称"生产可验收"。

## 10. 是否仍阻断

**是，仍阻断，且是两道独立阻断叠加：**

1. **CI 阻断（本次新证据，可归因）**：账户 Actions 计费/支出上限 → 所有 job 未被启动 → `main` 无法取得绿色 CI → `Tencent deploy` 恒 skip → **发布门结构性关闭**。解除条件明确（管理员处理计费），解除后 CI 本身应能正常跑（workflow/仓库设置/依赖均未见问题）。
2. **生产验收阻断（沿用 round5）**：生产 401（#91）、生产无 active 本体（#83）未解除 → 即使 CI 恢复，也**不能**把生产判为可验收。

对 issue #105 的处置建议：保持 open，改标签/描述为 "account-level Actions billing block, since 2026-11-04（不是 11-26）"；一旦 Billing 侧恢复并重跑成功，再关闭。

## 11. 取证限制（如实记录）

- 无法读取计费明细：token 缺 `user` scope（`404` + 明确提示）；未申请提权（只读委派，审批已禁用）。
- 无法查看 job 日志：无日志可看（空 ZIP / `log not found`），这本身是证据而非取证失败。
- 未做任何写操作：无 rerun、无 workflow dispatch、无设置变更、无推送。
- 生产探测只做了无凭据 `GET`，未试密码、未碰写路径。
