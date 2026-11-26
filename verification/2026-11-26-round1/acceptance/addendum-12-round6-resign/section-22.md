
## 22. Addendum 2026-11-26T08:55+08:00 — Round6 复签（A10/F5、B2、C4、E4）

触发：lead 在 `770f9105` 修复 A10 影响摘要上限、E4 healthcheck 镜像、B2 history diff、C4 run record 后，要求独立复签。运行态 currentRevision = runningRevision = `770f9105d1a7237179cea71c2ca1409ce120b518`，3103/3104 healthy。本节只更新这四项及其相关证据，不改变其他项结论。

### 22.1 判定

| 项 | §21 状态 | §22 状态 | 证据 |
| --- | --- | --- | --- |
| A10 影响分析覆盖下游消费方 | PARTIAL | **PASS** | 1 MiB 上限后 22/23.1/23.2/auto-23/snapshot-4/snapshot-5 影响摘要全部 200；asset+model 两级 data-service consumers 命中；UI 面板正常 |
| F5 影响分析→发布新版本→旧消费方过渡 | PARTIAL | **PARTIAL** | 消费者列出与 active 模型摘要已可用；旧版本消费方过渡仍未演练 |
| B2 发布审计 who/when/old/new | PARTIAL | **PASS** | 36/36 history 含 changes（字段/旧值/新值）；UI 用 actorId 解析显示操作者 |
| C4 运行批次/行数/耗时/错误/来源快照 | PARTIAL | **PASS** | 成功/失败 run 均有 batchId、durationMs、sourceSnapshot、complete/error；UI 标记“不完整（不替换可用版本）” |
| E4 DSH 升级无回归、个人沙箱 | PARTIAL | **PASS** | 容器 healthy/FailingStreak 0，新 bridge IPv4 healthcheck；镜像测试 10/9/1；功能/沙箱检查全 true |

**统计：33 PASS / 20 PARTIAL / 0 BLOCKED / 0 FAIL。总体验收：不通过。** 无 blocking findings；F5、A11、C8、D4 等仍未 PASS，不满足“所有 P0/P1 通过”。

### 22.2 A10（PASS）

- `a10-size.mjs` 独立重跑（runtime 标签校正为 770f9105）：22 234,882 B、23.1 236,565 B、23.2 236,528 B、auto-23 273,218 B、snapshot-4 335,850 B、snapshot-5 411,322 B；六个版本 read 200 + impact 200。
- `probe-a10-impact.mjs`：assetImpact/modelImpact 200；asset service `8eb38e70-c223-4069-a2cc-0de5835c6d0e`、semantic service `260b15d9-7577-466d-8e58-18aa6276e215`；model `dataServices` 2；`ADDITIVE_TRUNCATED` 266/200（诚实截断）。
- UI 独立探针 `round6-recheck/probe-a10-ui.mjs`：panelVisible=true、errorVisible=false、hasDataService=true、hasScope=true；`snapshot-5` 摘要显示 3 data assets / 3 mapping runs / Breaking 0 / 2 data-service consumers；截图 `a10-ui.png`。
- `data-impact-analysis.test.ts` + `model-impact.test.ts` 15/15 pass。
- 边界：仅本地模型影响分析；旧消费方版本过渡归 F5。

### 22.3 F5（PARTIAL）

- 正向：A10 UI 已列出 data-service 消费方，active `snapshot-5` 影响摘要可渲染。
- 未覆盖：修改对象类型→发布新版本→旧版本消费方（旧 data-service/应用动作）是否继续可读、何时切换、如何回滚，没有运行态演练证据。
- 保持 PARTIAL，不随 A10 升级。

### 22.4 B2（PASS）

- `probe-b2-history.mjs`：history 200，36/36 条含 changes；`policy-publish` 的 `version`/`effective` 旧值 0/null → 新值 1/[对象]；`identity-publish` `sessionMinutes 120→1440`；无秘密。
- UI 用 `sharedDisplay(s, actorId)` 把 `local-operator` 解析为工作台操作者名称。
- P3 ACC-035：API payload 仅 `actorId`，无冗余 `actorName`；成员改名/删除后靠目录解析，不影响 B2 原文判定。

### 22.5 C4（PASS）

- `probe-c4-run-record.mjs`：
  - 成功 run `4b5f4774-a914-4255-be52-c2d00efa2f8b`：batchId `8ec6bfa7…`、rowCount 3、durationMs 918、complete=true、sourceSnapshot `{sourceId:fb74c705…,digest:b3a9a36e…,fieldCount:3,columnCount:3}`；
  - 失败 run `b70d5622…`：status failed、complete=false、rowCount 0、error `DATA_ORIGIN_NOT_APPROVED`、batchId `34487403…`、durationMs 199。
- `DataRunEvidencePanel.tsx:36-39` 展示 batchId/duration/sourceSnapshot，`complete=false` 显示“不完整（不替换可用版本）”。
- 后端测试 `data-integration-repository.test.ts:150-153` 覆盖 page1 已写入 20 行后失败、currentRunId 不替换、complete=false。
- P3 ACC-036：固定环境运行时只有 failed 0-row 样本；20 行部分结果路径靠后端测试覆盖。

### 22.6 E4（PASS）

- 容器 `metaontoos-personal-412ae1eb045a-f77c564128f78337e53b` running、healthy、FailingStreak 0；镜像 `sha256:d7a8b466…`，created 2026-11-26T00:44:52Z；healthcheck 用 `os.networkInterfaces()` 选 bridge IPv4 后 `net.connect(3080,address)`。
- `personal-runtime-image.test.mjs` 10 tests / 9 pass / 1 win32 skip / 0 fail，EXIT 0。
- `e4-result.json` 功能/主题/插件/bundle/native/sandbox 全 true；uid/gid 1000、只读 rootfs、无 docker socket、CapEff 0、NoNewPrivs 1、seccomp 2。
- 边界：生产容器策略/生产出网不等价；E4 PASS 只指升级无回归 + 沙箱约束 + 本机容器 healthcheck。

### 22.7 统计、关闭与残余

- 53 项：**33 PASS / 20 PARTIAL / 0 BLOCKED / 0 FAIL**；blocking findings = 0。
- 关闭：ACC-011（A10 部分）、ACC-033（256 KiB 上限）、ACC-034（healthcheck 镜像）。
- 新增 P3：ACC-035（B2 actorName）、ACC-036（C4 运行时部分结果样本）。
- 保留：F5 仍 PARTIAL；A11/C8/D4 等仍 PARTIAL；总体仍不通过。
