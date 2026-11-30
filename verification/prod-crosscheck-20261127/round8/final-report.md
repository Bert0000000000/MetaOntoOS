# Round8 修复后三路回归

日期：2026-11-30 11:00–12:05（Asia/Shanghai）
基线：`1299f5da`（代码修复 `0a447607`；本轮新增 uncommitted 的 APP/SHARED composer 安全区）
环境：本地 3103/3104，运行版本 `1299f5da`；生产只读，未部署、未写生产。

## 结论

- 三路独立复测：API 39 项（37 pass / 2 blocked / 0 fail）、UI 27 项（27 pass）+ P3 增量 7/7、跨中心 16 条（14 pass / 1 blocked / 1 expectation-only fail）。
- 没有发现新的 P0/P1/P2 产品缺陷；唯一 fail 是“伪造 account-match 应返回 422”的测试期望，与网关实际 409 `ACCOUNT_CHANGED` 不一致，安全拒绝成立，见第 3 节。
- 本轮修复了 round7 UI 复测发现的 P3：APP/SHARED 页面底部内容也可滚入聊天浮层。增量浏览器复测 7/7 pass，内容底与浮层顶均不相交。
- 生产仍不能判定为可用：`#91` 登录 401、`#83` 无 active 本体、`#94` 写路径未验收；CI `#105` 仍为账户计费阻断。

## 1 API（verify8-api）

结果：**39 total / 37 pass / 0 fail / 2 blocked**；P0=5、P1=22、P2=6、P3=6（按检查点严重级别统计，不是缺陷数）。

通过的关键项：
- `auth/config` 200 且无 `bootstrapEmail`；dev-login 会话可用。
- `/dsh-runtime`、`/dsh-version` 仅 Cookie 200。
- `semantic-data-api/status` 200；`mapping/coverage` 返回 `{items:[...]}`。
- `registration-context` 200。
- `#85`：真实 1203 行数据，过滤 `scanned=1203,total=300,complete=true`。
- 认证限流：第 9 次 `429 RATE_LIMITED, Retry-After: 60`。
- 安全头 XFO/CSP/HSTS 在 `/workbench` 与 API 均齐全。
- 4MiB saveModel 边界：300 KiB 非法信封 422、4MiB−64KiB 422、4MiB+8KiB 413、非 saveModel 300 KiB 413。

Blocked：
- C36/C37：复测启动时运行版本标签 `c33a3314`，HEAD `1299f5da`；服务端 bundle 未含 `metaontoos-home` 标记，UI 修复无法由 API 侧在线确认。后续 `dev:restart` 已到 `1299f5da`，UI agent 另行验证通过。

## 2 UI（verify8-ui）

首轮：**27/27 pass，0 fail，0 blocked，console.error=0，pageerror=0**。
- `/workbench` 落 HOME，含“平台首页”，不含“选择工作区”。
- 五中心深链最终 URL 无 panel/area，主区正确。
- 数据中心、AI 知识库滚到底：内容底 722、浮层顶 746，gap 24。

P3 增量：**7/7 pass**，运行版本 `1299f5da`。
- 应用中心：内容底 204 / 浮层顶 746，gap 542。
- 共享配置：内容底 484 / gap 262。
- 数据中心：内容底 528 / gap 218；AI 知识库：494 / gap 252。

截图：`screens-ui8/01…17`。

## 3 跨中心（verify8-cross）

结果：**16 total / 14 pass / 1 fail / 1 blocked**。

通过：
- `#85` 1203 行、300 命中、分页连续、重放一致。
- 对象发布→回滚；数据服务创建/发布/审批/调用/幂等/retire；应用 confirm/execute/compensate；共享策略发布/禁用/回滚。
- 安全头、深链 303、限流 `429 + Retry-After:60`。

唯一 fail（x08）：无会话 401、跨账号 409 均正确；伪造 `x-metaontoos-account-match` 经 3103 返回 **409 ACCOUNT_CHANGED**，测试期望 422。网关在进入后端前按 account binding 拒绝，409 是账号不匹配的正确语义；后端直连边界另以 422 拒绝 `x-operator-id` 等调用方身份头。**判定为测试期望问题，不是产品缺陷。**

Blocked（x14）：对象侧 `partner` pageSize=2 返回 rows=2/totalRows=3/complete=true/fields=3；度量没有已发布 fixture，`/ontology-api/measures/query` 404 `MEASURE_NOT_FOUND`，无法验证 total 一致性。

## 4 本轮修复

`integrations/dsh-workbench/src/client.mjs`：composer 安全区选择器从 DATA/AI 扩展到 APP/SHARED：

```css
[data-metaontoos-main="DATA"],[data-metaontoos-main="AI"],[data-metaontoos-main="APP"],[data-metaontoos-main="SHARED"]{box-sizing:border-box;padding-bottom:var(--metaontoos-composer-clearance,0px)}
```

类型检查 0 error；浏览器增量 7/7；质量门禁见提交记录。

## 5 边界

- 生产仍未验证：无合法管理员会话。
- CI 仍不可用：GitHub Actions 账户计费阻断，9 job 0-step。
- 没有修改生产、没有部署、没有执行生产写操作。
