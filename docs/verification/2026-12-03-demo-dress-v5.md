# Demo 栈 Dress v5 报告（掩码契约 + 最终验收）

| 项目 | 内容 |
| --- | --- |
| 日期 | 2026-12-03 17:46–18:15 CST |
| 环境 | `http://127.0.0.1:3107` / API `3108`（demo 栈，运行根 `demo-option-a`） |
| 冻结版本 | pin = HEAD = running `ae4416a12c7b02982418a891506a13397f8b824c`；image `sha256:5ba5bc2d…`、clientSha `f3486070…` |
| 起点基线 | `demo-ontology@1.0`；146 实例 / 216 关系；24/48/2/8/8/24/32；版本目录仅 `1.0`；`MAT-1001=500`、`INV-0003=22`；提案 1/1/1 |
| 预检 | `demo-mask-check` 9/9、`demo-auth-check` 14/14、5 身份登录 200、`demo-gate` 25/25 |
| 结论 | **PASS**：掩码权威信号、四组掩码文案、发布/执行主线全部通过；本地 demo 可判定完成，可进客户彩排 |

---

## 0 结论摘要

1. **掩码契约通过**：admin 1.0 `hiddenFields=[]`、14/14「14 个字段全部可见」；viewer 1.0 `hiddenFields` 严格 `["property-poc-material-safety-stock"]`、13 可读 + 1 掩码「🔒 安全库存量」；admin 1.1 15/15「全部可见」；viewer 1.1 14 + 1 掩码。
2. **权威信号同源**：viewer 的「定义字段 − 返回字段」差集与 `hiddenFields` 完全相等；隐藏字段不出现在 `values`/`rawValues`/`missingFields`/`sums`/`aggregates`；对该字段做 filter 返回 **403 `QUERY_FIELD_FORBIDDEN`**；响应 `Cache-Control: no-store`。
3. **主线通过**：发布「物料」对象版本 1.1 → `snapshot-8`（revision 3，digest `324be0c8…`），30 秒内读回 24/48/8；版本对比 1 项（补货策略）；warehouse 同账号确认+执行，回执 `8e3f2b8b-300a-4a45-a2ca-3fd7fb47d43b`，读回 **25**。
4. **权限/收尾**：viewer 无「添加数据」「上传与登记」、无 403；buyer 应用中心业务 403；共享配置 6 人 / 2 组；知识库未打开。
5. **发布后校验**：`demo-gate --only publish --expect "物料=24,库存=48,供应商=8"` **2/2 PASS**；未跑全量 gate（C7 会因 `INV-0003=25` 预期漂移）。
6. **一个操作问题（P2，已写进 runbook）**：发布 1.1 后，**已经打开的 viewer 标签页不会自动刷新 release 列表**；点「重新读取」也只刷新行数据，不刷新版本下拉；必须整页刷新（F5/重新打开业务对象页）才会出现 `v1.1`。否则 viewer 仍停在 1.0（13+1）——数值仍正确，但与“同一份数据新版本”的演示叙事不一致。
7. **本地 demo 判定 OK**；12/05 前只剩云上四项输入（A2 预算、域名/DNS/备案、SSH key、镜像源连通性），不影响本地彩排。

---

## 1 环境与预检

| 项 | 结果 |
| --- | --- |
| pin / image / clientSha | `ae4416a1` / `5ba5bc2d…` / `f3486070…`，四处回执一致 |
| 版本目录 | 仅 `demo-ontology 1.0`（无 `snapshot-*` / `1.1-source` 残留） |
| 5 身份登录 | admin / viewer / planner / warehouse / buyer 全部 200 |
| 探针 | mask-check 9/9、auth-check 14/14 |
| 基线 gate | 25/25（冻结 4 / Harbor 收口证据） |

> 登录阶段 buyer 的 CDP 等待超时，但页面实际已进入工作台（采购专员），属自动化等待问题，不是登录失败。

---

## 2 掩码四组文案（实拍）

| 身份 / 版本 | 页面文案 | 截图 |
| --- | --- | --- |
| admin 1.0 | 「详情含 14 个可读字段」+「14 个字段全部可见」 | `01-admin-1.0-release.png` |
| viewer 1.0 | 「详情含 13 个可读字段」+「当前身份可见 13 个字段，另有 1 个因权限掩码：🔒 安全库存量」 | `02-viewer-1.0-release.png` |
| admin 1.1 | 「详情含 15 个可读字段」+「15 个字段全部可见」 | `04-admin-1.1-release.png` |
| viewer 1.1 | 「详情含 14 个可读字段」+「当前身份可见 14 个字段，另有 1 个因权限掩码：🔒 安全库存量」 | `06-viewer-1.1-release.png` |

- viewer 表格列中无安全库存列；无「添加数据」「上传与登记」；页面无 403。
- 发布后的 admin release 页同时列出 `v1.0` 与 `v1.1`，默认最新 1.1。

---

## 3 API 严格断言

| 断言 | admin 1.0 | viewer 1.0 | admin 1.1 | viewer 1.1 |
| --- | --- | --- | --- | --- |
| 定义字段数 | 14 | 14 | 15 | 15 |
| 返回字段数 | 14 | 13 | 15 | 14 |
| `hiddenFields` | `[]` | `["property-poc-material-safety-stock"]` | `[]` | `["property-poc-material-safety-stock"]` |
| 差集 = `hiddenFields` | ✅（空） | ✅ | ✅（空） | ✅ |
| values/rawValues/missingFields/sums/aggregates 泄漏 | 无 | 无 | 无 | 无 |
| 隐藏字段 filter | 200（admin 可筛） | **403 `QUERY_FIELD_FORBIDDEN`** | 200 | **403** |
| `Cache-Control` | `no-store` | `no-store` | `no-store` | `no-store` |

- `hiddenFields` 只含属性 ID，没有混入中文显示名；空差集返回 `[]`，不是缺失。
- 结论：MASK-01/MASK-02 已闭环，「差集 = hiddenFields」成立。

---

## 4 主线

| 幕 | 结果 |
| --- | --- |
| 发布对象版本 1.1 | 「发布「物料」对象版本 v1.1」→ 确认变更说明 → active `snapshot-8`（revision 3，digest `324be0c8…`） |
| 发布后读回 | release 页 物料 24 / 库存 48 / 供应商 8；数据版本 `物料 v1.1`；API 字段 15 |
| 版本对比 | 1.0 → snapshot-8：**1 项差异**（补货策略） |
| 执行 | warehouse 18:03:49 确认、18:03:54 执行；回执 `8e3f2b8b…`「实际更新 1 条」；读回 `INV-0003=25` |
| viewer | 24 条、14 可读字段、无安全库存、无上传入口 |
| buyer | 应用中心业务文案「当前账号没有发起或确认应用的权限」，技术码折叠 |
| 共享配置 | 6 人 / 2 组；演示运营组 4 人、演示采购组 1 人 |

---

## 5 问题与风险

| # | 级别 | 问题 | 影响 | 处理 |
| --- | --- | --- | --- | --- |
| 1 | P2/操作 | 发布后已打开的 viewer 标签页不刷新 release 列表；「重新读取」只刷行数据 | viewer 仍显示 1.0（13+1），与发布 1.1 的叙事不一致 | 切 viewer 前整页刷新；runbook 已加“发布后刷新 viewer 标签页” |
| 2 | P2 | `object_state.updatedAt` 比执行回执早约 20 秒（本轮 10:03:31Z vs 回执 10:03:54） | 内部核对可能疑惑 | 以回执与读回为准；不阻塞演示 |
| 3 | 操作 | 多身份首登仍可能触发 Docker 地址池/运行时冷启动 | 第 4/5 个身份进不去 | T-10 预热 5 身份；预清理无容器 personal-runtime 网络 |
| 4 | 业务 | 演示日期 / 品牌 / 云上四项输入未定 | 客户彩排与 A2 部署排不了期 | 用户拍板 |

无新增 P0/P1。

---

## 6 复位

- 复位：reset → load → enrich → seed-state(80) → proposals setup → application-only reset → proposals target → gate。
- 终态：active `1.0`、146 实例 / 216 关系、24/48/8、`MAT-1001=500`、`INV-0003=22`、提案 pending/succeeded/compensated 各 1、版本目录仅 `1.0`、gate **25/25**（`verification/demo-gate/2026-12-03T10-13-13`）。

---

## 7 证据

- 截图：`verification/demo-rehearsal/dress-v5/`（9 张：四组掩码、发布后 admin、版本对比、执行、buyer、共享配置）。
- 探针/门禁：`demo-mask-check` 9/9、`demo-auth-check` 14/14、冻结 4 gate 25/25、复位后 gate 25/25（`10-13-13`）、`--only publish` 2/2（`10-06-24`）。
- 回执：warehouse 执行 `8e3f2b8b-300a-4a45-a2ca-3fd7fb47d43b`；发布快照 `snapshot-8` digest `324be0c8…`。
- 未提交、未 push；未碰主工作树/3103/生产；凭证未打印、未落仓库。

---

*本报告只记录 demo 栈 dress v5；结论仅覆盖本地演示环境，不构成生产验收。*
