# Round5 最终验收报告（2026-11-30）

## 结论

- 本地平台（3103/3104，HEAD `56d4da60`）全功能链路可回归：
  - 三路独立复测：API 73/73 pass；UI 11/13 pass；跨中心 #98/#99/#101/#102 pass。
  - #100 安全头 14/14 通过（深链落点另立 #104）。
  - data/semantic 宿主 429 已透传 `Retry-After`；语义面 live 实测 3103 429 带 `retry-after:29`。
- 生产仍不可判定：生产管理员登录 401（#91），无合法会话，不能执行已授权的 model/publish；生产 active 本体缺失（#83）。本地修复尚未部署到腾讯云。
- 质量门禁：28 PASS / 0 WARN / 0 FAIL（已补开发记录 `docs/development/2026-11-30-round5-full-function-remediation.md`）。

## 三路复测

| 路 | 结果 | 产物 |
| --- | --- | --- |
| verify5-api | 73/73 pass；#98/#99/#100/#101/#102 全 pass | `agent-api.json/.md` |
| verify5-ui | 11/13 pass；#98/#102 pass；#100 安全头 pass、深链落点 fail | `agent-ui.json/.md`、`screens-ui5/` |
| verify5-cross | #98/#99/#101/#102 pass；#100 Retry-After 边缘丢失 | `agent-cross.json/.md`、`evidence-cross5/` |

## 本轮新增修复

- `integrations/dsh-workbench/src/data-api-host.mjs`：透传上游 1–6 位数字 `Retry-After`。
- `integrations/dsh-workbench/src/semantic-api-host.mjs`：同上，并保留 `X-MetaOntoOS-Api-Version`。
- 回归：`test/data-api-host.test.mjs`、`test/semantic-api-host.test.mjs` 新增 429/非法值用例；两文件 70/70。
- 语义面 live：`GET /semantic-data-api/status` 连续请求触发 3103 429，`retry-after:29`（来自后端限流）。

## 关闭 / 保留

- 关闭：#98、#99、#100、#101、#102。
- 新开并关闭：#103（data/semantic 宿主 Retry-After，已在 `56d4da60` 修复并关闭）；保留 #104（深链 `/workbench/<seg>` 303 后落首页，P3 产品决策）。
- 保留：#83（生产无 active 本体）、#91（生产登录 401）、#85（>1000 行过滤边界）、#94（生产写路径验收）。
- 说明：#99 的 422 是 release 1.0 冻结来源重复身份的数据问题，保留 fail-closed 并给出可操作错误；不是代码回归。

## 验证命令

```bash
node --test integrations/dsh-workbench/test/data-api-host.test.mjs integrations/dsh-workbench/test/semantic-api-host.test.mjs
# 70/70
node scripts/quality-gate.mjs
# 28 PASS / 0 WARN / 0 FAIL
npm run dev:status
# 3103/3104 running; source revision 56d4da60, host fix live (429 retry-after=29)
```

## 残余风险

- **GitHub Actions 未能全绿（#105）**：`22eac3e5` 的 CI run `46312674992` 在约 5 秒内结束，8 个 job 全部 failure、`steps=[]`、`runner_name` 为空；重跑结果相同。`Workflow validation` 也在任何步骤前失败。本地质量门禁 28/28，判断为仓库 Actions/runner 外部问题，需仓库管理员恢复额度或 runner；main 暂不能按“同 SHA CI 成功”发布。

- 生产未部署、未登录、未写；#83/#91 仍是发布门槛。
- #104 深链只回到 `/workbench`，不恢复本体/数据目录目标页；需要前端路由或明确“深链仅回工作台”的产品决策。
- #85 的 >1000 行过滤仍不可达（当前数据只到 633 行），代码已 fail-closed 标记不完整。
- `REL-03` 已通过：本轮开发记录已补入 `docs/development/2026-11-30-round5-full-function-remediation.md`。
