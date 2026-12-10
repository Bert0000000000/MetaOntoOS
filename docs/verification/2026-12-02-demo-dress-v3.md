# Demo 栈 Dress v3 报告（Option A 完整写幕）

| 项目 | 内容 |
| --- | --- |
| 日期 | 2026-12-02 10:53–12:30 CST（含两轮发布重演） |
| 环境 | `http://127.0.0.1:3107` / API `3108`（Option A 独立 demo 栈） |
| 冻结版本 | pin/HEAD/running `e36ca8ce3684262e983fb6be964a04aae7fd9622`；image `sha256:fb299a9c…`、clientSha `8ea4334c…` |
| 起点基线 | `demo-ontology@1.0` digest `59bd63ab…`；146 实例 / 216 关系；24/48/2/8/8/24/32；3 服务 / 3 应用；提案 1/1/1；gate 21/21 |
| 本轮写操作 | 发布对象版本 1.1（两次：一次误点「发布版本」，一次正确「发布对象版本」）；warehouse 同账号确认+执行 P1（两次，均成功）；reset/seed 两次 |
| 结论 | **核心写幕通过（P0-A/P0-B/P0-C 全过），整场验收「有条件不通过」**：发布入口语义、demo-gate 旧读取面、viewer 添加数据入口 3 个 P1 需在客户彩排前处理 |

---

## 0 结论摘要

1. **P0-A 通过**：正确路径「发布对象版本」后 active `snapshot-8`（revision 3，digest `ac1c0e34…`），业务对象页显示 **物料 24 / 库存 48 / 供应商 8**、数据版本 `物料 对象发布 v1.1`、15 字段、无 `INVALID_SEMANTIC_RESPONSE`；物料数据预览 **5/24**；viewer 同页 24 条、14 字段、无安全库存。
2. **P0-C 通过**：warehouse **同一账号**确认（12:14:20）→ 执行（12:14:25），回执 `ca63b5f0-f9be-4cb1-ba68-3343f5328f4c`「实际更新 1 条」；API 读回 `INV-0003` 可用库存 **25**，`state.revision=3`、`updatedAt=04:14:25Z`。
3. **P0-B 通过**：不再依赖跨账号；warehouse 自己确认、自己执行。
4. **发布入口有坑（P1）**：`发布版本` 只推内核模型版本，不生成对象 release，发布数据面仍显示 v1.0（第一轮踩中）；正确入口是 **`发布对象版本`**，生成对象 release + 新整模型快照。
5. **gate 误报（P1）**：发布后 `demo-gate` 18/21，C3/C4/C6 仍校验旧语义实例面（active 版本实例 0、服务 pin 1.0）；发布数据面实际 24/48/8。gate 不代表本次失败，但不能作为发布后验收。
6. **viewer 权限口子（P1）**：只读身份页面顶部仍显示「添加数据」，点击可打开上传弹窗（服务端会拦，UI 不应给入口）。
7. **运维风险（P1）**：多身份同时首登会触发 Docker 地址池耗尽（`all predefined address pools have been fully subnetted`）；清理 20 个无容器的 personal-runtime 网络后恢复。演示前必须预热 5 身份并预清理。
8. **建议**：修/绕 gate 与 viewer 入口、runbook 改「发布对象版本」后，再串场一次 30 分钟；本报告不把它判定为「可直接客户彩排」。

---

## 1 实际执行记录

### 1.1 admin 只读段（约 6 分钟）

| 步骤 | 结果 | 证据 |
| --- | --- | --- |
| 首页 | 7 对象 / 7 关系 / 59 属性（发布前），7 标签径向外置 | `00-home-admin.png` |
| 本体中心 | 7 个本体对象，生效版本 1.0 · 修订 2 | `01-ontology-center.png` |
| 物料详情 | 14 属性 / 4 关系 / 1 动作 / 1 来源绑定；技术标识折叠 | `02-material-definition.png` |
| 物料数据预览 | 「对象发布数据面 · 物料 对象发布 v1.0 · 已读取 5 / 共 24 条」 | `03-material-preview.png` |
| 版本与发布 | 仅 1.0 可对比 → 按 runbook 不演对比，只讲归档/校验 | `04-version-release.png` |

### 1.2 发布幕（第一轮：误点「发布版本」，约 11:02–11:16）

| 步 | 操作 | 结果 |
| --- | --- | --- |
| 1 | 版本与发布 → 新版本标识 `1.1` → 复制到新版本 | 生成 1.1 草稿（未保存） |
| 2 | 对象目录 → 物料 → 属性 → 新增「补货策略」`replenish_policy` 文本 / 来源属性 | 保存草稿，修订 1；14→15 属性 |
| 3 | 发布校验 | 通过，绑定修订 1 |
| 4 | **误点顶部「发布版本」** | active 变 1.1（revision 2，digest `b23848b2…`），但**对象 release 没有 1.1**，发布数据面仍 `物料 v1.0`，query `version=1.1` 返回 404 `RELEASE_NOT_FOUND` |
| 5 | 业务对象页 | 24 条可读（v1.0 数据），与 active 1.1 并存 → 若讲解“发布 1.1”会自相矛盾 |

- 第一轮结论：`发布版本` = 内核模型版本发布；`发布对象版本` 才是对象发布数据面的版本来源。
- 证据：`12-published-1-1.png`、`13-after-model-publish.png`、`15-release-objects-material.png`。

### 1.3 发布幕（第二轮：reset 回 1.0 后走正确入口，12:01–12:08）

| 步 | 时间 | 结果 |
| --- | --- | --- |
| 复制物料 1.1 草稿 | 12:01:56 | 成功 |
| 新增「补货策略」（来源属性）并保存 | 12:05:57 | 修订 1；15 属性；「属性草稿已保存到语义内核」 |
| 发布校验 | 12:06:00 前后 | 通过；`发布对象版本`/`发布版本` 均可用 |
| **发布对象版本**（变更说明「新增「补货策略」属性（dress v3）」） | 12:07:56 | 成功；active `snapshot-8`（revision 3，digest `ac1c0e34…`）；对象发布归档 `物料 v1.1` |
| 发布后 30 秒读回 | 12:08 | 业务对象页 **24/48/8**；数据版本 `物料 对象发布 v1.1`；15 字段 |
| 数据预览 | 12:10 | 「对象发布数据面 · 物料 对象发布 v1.1 · 已读取 5 / 共 24 条」 |
| 版本对比 1.0 → snapshot-8 | 12:12 | **1 项差异**：属性新增 1（补货策略）；digest 59bd63ab → ac1c0e34 |

- 面板同时展示 `v1.0` 与 `v1.1` 两个对象发布版本，可切换；默认最新的 1.1。
- 干净操作耗时：复制→加属性→保存→校验→发布约 **2–3 分钟**；本轮因自动化工具有 3 次重试，实际约 6 分钟。
- 证据：`29-add-attribute-form.png`、`30-draft-checked.png`、`31-object-release-dialog.png`、`32-published-object-1-1.png`、`33-release-page-after-publish.png`、`34-preview-after-publish.png`、`36-version-diff-1.0-snapshot8.png`。

### 1.4 执行幕（12:14，同一账号）

| 步 | 时间 | 结果 |
| --- | --- | --- |
| warehouse 打开 P1 | 12:14:17 | `INV-0003 22→25`、待人工确认、确认组 `demo-operations`、剩余 1 小时 43 分 |
| 人工确认 | 12:14:20 | 成功；确认人仓库主管；提案修订 1 |
| 显式执行 | 12:14:25 | 成功；回执 `ca63b5f0-f9be-4cb1-ba68-3343f5328f4c`；「实际更新 1 条」 |
| 读回 | 12:14 后 | `INV-0003` 可用库存 **25**；对象发布版本 1.0（库存对象），平台状态 revision 3 |

- 第一轮（误发布路径下）也已验证同账号执行：回执 `f0caaab2-3416-4f87-8063-cc647502bb36`，读回 25。
- 证据：`20-p1-detail-warehouse.png`、`21-p1-confirmed-warehouse.png`、`22-p1-executed-warehouse.png`、`23-inventory-release-page.png`、`37-executed-warehouse.png`。

### 1.5 viewer / buyer / 共享配置

| 幕 | 结果 | 证据 |
| --- | --- | --- |
| viewer 发布数据面 | 200；物料 24 条；**14 字段**（admin 15）；安全库存字段/列不出现；数据版本 `v1.1` | `24-viewer-release-objects.png` |
| viewer 添加数据 | **可点开上传弹窗**（Excel/CSV 选择），服务端会拦但 UI 未隐藏 → P1 | `25-viewer-add-data-gap.png` |
| buyer 应用中心 | 业务文案「当前账号没有发起或确认应用的权限」；技术码折叠在「技术详情」 | `26-buyer-app-forbidden.png` |
| admin 共享配置 | 6 人 / 2 组；演示运营组 4 人（组角色“—”）；演示采购组 1 人；admin 可管理 | `27-shared-config-admin.png` |

- **planner 本轮未单独开标签复演**（执行幕直接用 warehouse 同账号完成）；P1 发起人/确认组由提案详情与 QA/v2 证据覆盖，30 分钟串场时补完整 5 身份切换。

### 1.6 gate（两个时点）

| 时点 | 结果 | 说明 |
| --- | --- | --- |
| 恢复 1.0 基线 | **21/21 PASS**（03:56Z，`verification/demo-gate/2026-12-02T03-56-39`） | 与冻结记录一致 |
| 发布 snapshot-8 后 | **18/21 FAIL**（04:16Z） | C3“生效版本实例 0”、C4“服务 1.0 ≠ snapshot-8”、C6“主线实例 0” |

- C3/C6 读的是**旧语义实例面**（按 active 版本过滤），不是 Option A 的发布数据面；页面实际 24/48/8、预览 5/24。
- C4 把“服务显式 pin 1.0”判失败，但这是既定演示口径（服务不自动升级）。
- 结论：gate 需增加发布数据面探针（或发布后只跑 release-plane 检查），否则会被团队误读为发布把数据弄丢（DRESS-01 的假复发）。

---

## 2 问题清单

### P0（本轮无）

P0-A / P0-B / P0-C 全部通过。

### P1（客户彩排前处理）

| # | 问题 | 证据 | 影响 | 建议 |
| --- | --- | --- | --- | --- |
| DRESS3-01 | 发布入口语义混淆：`发布版本` 与 `发布对象版本` 效果不同 | 第一轮 release 404、页面仍 v1.0 | 现场点错会讲成“发布后数据版本没变”，故事断裂 | runbook 明确「发布对象版本」；按钮加说明或二次确认；演示前彩排该入口 |
| DRESS3-02 | demo-gate 发布后误报 18/21 | C3/C4/C6 | 团队/验收误判发版破坏数据；DRESS-01 假复发 | Sentinel/Keel 增发布数据面探针；发布后改跑 `--only consistency` 的 release 版或跳过 C3/C6 |
| DRESS3-03 | viewer 只读身份可见并可打开「添加数据」 | `25-viewer-add-data-gap.png` | 客户点开看到上传弹窗，与“只读”人设冲突 | 前端按权限隐藏入口；服务端已拦，务必补 UI |
| DRESS3-04 | 多身份首登触发 Docker 地址池耗尽 | 平台日志 `all predefined address pools have been fully subnetted` | 演示当天第 4/5 个身份可能进不去 | 演示前预热 5 身份；预清理无容器的 personal-runtime 网络（本轮清 20 个，未动 volume/容器） |
| DRESS3-05 | 知识库可恢复但不在 seed 主链 | `load.mjs` S8 NOT-IMPLEMENTED；`enrich.mjs` 可写 3 篇（1 chunk） | 与 v2.2 “0 篇”事实不符；若恢复知识幕需纳入 reset 流程 | 维持 A（不演）；若改 B，把 enrich 写进 reset+seed runbook 并复演 |

### P2

- 「身份」列在 admin/viewer 均显示 `—`，API 为 `identityStatus=present`；客户可能追问“身份是什么”。建议显示业务身份键摘要或改列名。
- 对象发布后版本页仍留 `1.1` 草稿（发布对象版本用的是草稿内容），演示时不要点草稿。
- 3 个数据服务 pin 1.0 与 active `snapshot-8` 同屏时需按 §3.3 话术解释，不要并列强调。
- BOM 1.0 仍 422 `BOUND_FIELD_MISSING`（BOM-01），不进演示。

### 未验证项（本轮遗漏）

- **146 个 kernelObjectId 的发布前后 sha256 一致性**未在发布前采集基线，本轮未验证；建议补进 gate 或 dress 脚本步骤 1。
- 「补货策略」发布后 24 条为空值未逐条核验（页面 15 字段、无 409，但未做空值断言）。

---

## 3 话术调整

| 场景 | 原话术 | 改为 |
| --- | --- | --- |
| 发布动作 | “发布版本后数据仍可读” | “**发布对象版本**，生成新的对象发布版本与整模型快照；数据版本按对象自己的 release 读” |
| 版本口径 | “active 1.1 生效” | “定义上下文是 active snapshot-8；数据版本是物料 v1.1，库存/供应商仍是 v1.0” |
| 执行 | “计划员确认、仓库执行” | “仓库主管**同一个账号**确认并执行，回执后读回” |
| 服务 | “服务跟着发布升级” | “服务显式 pin 1.0，发布不会静默升级消费方” |
| viewer | “访客只能看” | 不说上传；演示前先隐藏入口，若已显示则不点 |
| gate | “发布后 21/21” | 不在现场提 gate；gate 只在基线跑（或等新版 release 探针） |

---

## 4 Runbook 修改清单（v2.3 待改）

1. §3.1 第 5 步：`发布版本` → **`发布对象版本`**（填变更说明 → 发布并生成快照）；补“误点 `发布版本` 的症状：release 404、页面仍 v1.0”。
2. §7.3：gate 移到发布**前**（基线 1.0 跑 21/21）；发布后只跑 release 数据面读回（24/48/8、预览 5/24），不跑全量 gate。
3. §7.1：新增“发布入口必须是 `发布对象版本`”“发布后版本页显示 v1.1 归档”。
4. §3/§5：viewer 幕不点「添加数据」；验收加“只读身份无写入口”。
5. §1.4/T-10：5 身份预热写进硬要求；附 Docker 地址池预清理步骤与判定（仅清无容器网络，不动 volume）。
6. §8：知识幕口径改为“load 不写知识；enrich 可恢复 3 篇但本轮不演”，不再写“reset 后必然 0 篇”。

---

## 5 结论

- **核心写幕通过**：发布对象版本 1.1 后数据仍 24/48/8、预览 5/24、viewer 掩码正确；同一账号确认+执行后读回 25。P0-A/P0-B/P0-C 均有现场证据。
- **整场验收「有条件不通过」**：发布入口语义（P1）、gate 旧读取面（P1）、viewer 添加数据入口（P1）三项未清；其中 gate 与 viewer 入口会直接影响客户观感/验收判断。
- **是否可进客户彩排**：不建议直接进。先把 gate 探针与 viewer 入口处理掉，runbook 按 §4 更新，再串场一次 30 分钟（T-1），通过即可。
- 本轮只在 demo 栈；未提交/未 push；未碰主工作树/3103/生产；凭证未打印、未落仓库。结束后已 reset/seed 回 1.0 基线并跑 gate（见 §6）。

## 6 复位与证据

- 复位：reset → load → enrich → seed-state(80) → proposals setup → application-only reset → proposals target → gate。复位后 active 1.0、146/216、24/48/8、提案 1/1/1、gate 21/21。
- 截图目录：`verification/demo-rehearsal/dress-v3/`（39 张，含两轮发布与中间态）。
- 门禁：`verification/demo-gate/2026-12-02T03-56-39`（基线 21/21）、`2026-12-02T04-16-27`（发布后 18/21，误报）、`2026-12-02T04-24-08`（复位后 21/21 PASS）。
- 关键 API：active `snapshot-8` revision 3 digest `ac1c0e34…`；release query `1.1` 物料 24、15 字段；`INV-0003` 读回 25、state revision 3。
- 运行日志：`D:/Hermes/Runtime/MetaOntoOS/demo-option-a/dress-v3/*.log`（reset/seed/state/proposals/gate）。

---

*本报告只记录 demo 栈 dress，不构成发布/验收；未提交、未 push、未碰生产。*
