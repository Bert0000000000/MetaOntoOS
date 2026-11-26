STATUS: DONE

# Round6 独立复签：A10/F5、B2、C4、E4

复核时间：2026-11-26T08:55+08:00（Asia/Shanghai）
运行态：currentRevision = runningRevision = `770f9105d1a7237179cea71c2ca1409ce120b518`；3103/3104 healthy；分支 `audit/round1-2026-11-26`。
边界：只读复核；仅写 `verification/2026-11-26-round1/acceptance/**`；未改产品代码、未提交、未合并、未重启。

## 0. 结论

| 项 | 上轮 | 本轮独立复核 | 依据 |
| --- | --- | --- | --- |
| A10 影响分析列出下游消费方 | PARTIAL | **PASS** | 1 MiB 上限后 22/23.1/23.2/auto-23/snapshot-4/snapshot-5 全部 200；asset+model 两级 data-service consumers 命中；UI 摘要正常渲染 |
| F5 影响分析→新版本→旧消费方过渡 | PARTIAL | **PARTIAL** | 消费者列出与 active 模型摘要已可用；旧版本消费方过渡仍未演练 |
| B2 发布审计 who/when/old/new | PARTIAL | **PASS** | 36 条 history 全部含 changes（字段/旧值/新值）；UI 用 actorId 解析显示操作者 |
| C4 运行批次/行数/耗时/错误/来源快照/部分标记 | PARTIAL | **PASS** | 成功/失败运行均有 batchId、durationMs、sourceSnapshot、complete；UI 明确标注“不完整（不替换可用版本）” |
| E4 DSH 升级无回归、个人沙箱完好 | PARTIAL | **PASS** | 容器 running healthy/FailingStreak 0，新 bridge IPv4 healthcheck；镜像测试 10/9/1；功能/沙箱检查全 true |

53 项：**33 PASS / 20 PARTIAL / 0 BLOCKED / 0 FAIL**；blocking findings = 0。
总体验收仍为 **不通过**：F5、A11、C8、D4 等未达到 PASS，不满足“所有 P0/P1 通过”。

## 1. A10：PASS

- 独立重跑 `acceptance/round6-probes/a10-size.mjs`（脚本 runtime 标签已按 dev:status 校正为 `770f9105`）：

| version | compactBytes | read | impact |
| --- | ---: | ---: | ---: |
| 22 | 234,882 | 200 | 200 |
| 23.1 | 236,565 | 200 | 200 |
| 23.2 | 236,528 | 200 | 200 |
| auto-23 | 273,218 | 200 | 200 |
| snapshot-4 | 335,850 | 200 | 200 |
| snapshot-5 | 411,322 | 200 | 200 |

- 独立重跑 `tools/probe-a10-impact.mjs`：assetImpact 200、modelImpact 200；asset service `8eb38e70-c223-4069-a2cc-0de5835c6d0e`、semantic service `260b15d9-7577-466d-8e58-18aa6276e215`；model consumers.dataServices 2；`ADDITIVE_TRUNCATED` 266/200（诚实截断，未伪称完整）。
- 独立 UI 探针 `acceptance/round6-recheck/probe-a10-ui.mjs` → `a10-ui.json` / `a10-ui.png`：panelVisible=true、errorVisible=false、hasConsumers=true、hasDataService=true、hasScope=true；摘要基于 `snapshot-5`，3 data assets / 3 mapping runs / Breaking 0 / 2 data-service consumers。
- `data-impact-analysis.test.ts` + `model-impact.test.ts` 15/15 pass。

边界：只验证本地模型影响分析；旧消费方版本过渡不在 A10 单条内（归 F5）。

## 2. F5：PARTIAL

- 正向：independent A10 UI 已列出 data-service 消费方，且 active `snapshot-5` 影响摘要可渲染（不再 413）。
- 未覆盖：修改对象类型→发布新版本→旧版本消费方（含旧版本 data-service / 应用动作）的可控过渡仍未演练；“旧消费方是否继续可读、何时切换、如何回滚”没有运行态证据。
- 因此 F5 保持 **PARTIAL**，不因 A10 通过而升级。

## 3. B2：PASS

- 独立重跑 `tools/probe-b2-history.mjs` → `acceptance/b2-history/result.json`：history 200，36/36 条含 `changes`；示例 `policy-publish` fields `version`/`effective` 旧值 `0`/`null` → 新值 `1`/`[对象]`；`identity-publish` `sessionMinutes 120→1440`；无秘密泄露。
- UI 历史通过 `sharedDisplay(s, actorId)` 把 `local-operator` 解析为工作台操作者名称，页面可读“谁”。
- 残余 P3：API payload 只有 `actorId`，未冗余 `actorName`；成员改名/删除后需目录解析。不影响 B2 原文判定，登记 ACC-035。

## 4. C4：PASS

- 独立重跑 `tools/probe-c4-run-record.mjs` → `acceptance/c4-run-record/result.json`：
  - 成功 run `4b5f4774-a914-4255-be52-c2d00efa2f8b`：batchId `8ec6bfa7…`、rowCount 3、durationMs 918、complete=true、sourceSnapshot `{sourceId:fb74c705…, digest:b3a9a36e…, fieldCount:3, columnCount:3}`。
  - 失败 run `b70d5622…`：status failed、complete=false、rowCount 0、error `DATA_ORIGIN_NOT_APPROVED`、batchId `34487403…`、durationMs 199。
- `DataRunEvidencePanel.tsx:36-39` 显示批次、耗时、来源快照，并用 `complete ? '完整' : '不完整（不替换可用版本）'` 明确标记。
- 后端测试 `data-integration-repository.test.ts:150-153` 覆盖 page1 已写入 20 行后失败、`rowCount=20`、`currentRunId` 不被替换、`complete=false`。
- 残余 P3：固定环境运行时只有 failed 0-row 的部分结果样本；20 行部分结果路径目前靠后端测试覆盖，登记 ACC-036。

## 5. E4：PASS

- `docker inspect`：容器 `metaontoos-personal-412ae1eb045a-f77c564128f78337e53b` 状态 running，Health=healthy，FailingStreak=0；镜像 `sha256:d7a8b466…`，created 2026-11-26T00:44:52Z；Healthcheck 使用 `os.networkInterfaces()` 选 bridge IPv4 后 `net.connect(3080,address)`。
- `node --test integrations/dsh-workbench/test/personal-runtime-image.test.mjs` → 10 tests / 9 pass / 1 skip（win32 POSIX umask）/ 0 fail，EXIT 0。
- 既有 `acceptance/round6-probes/ai-dsh/e4-result.json`：workbenchLoaded、themeServiceWorks、pluginServiceWorks、bundleServiceWorks、nativeSettingsWorks、workspacePickerConfined、personalRuntimeReady、noPageErrors、e4Overall 全 true；沙箱 uid/gid 1000、只读 rootfs、无 docker socket、CapEff 0、NoNewPrivs 1、seccomp 2。
- 边界：生产容器策略/生产出网与真机策略仍不等价；E4 判 PASS 仅指“DSH 升级无回归 + 个人运行时沙箱约束仍生效 + 本机容器 healthcheck 正常”。

## 6. 统计与阻断

- 53 项：**33 PASS / 20 PARTIAL / 0 BLOCKED / 0 FAIL**。
- blocking findings：**无**。
- 总体验收：**不通过**（F5、A11、C8、D4 等仍 PARTIAL，未满足“所有 P0/P1 通过”）。
- 新增 P3：ACC-035（B2 actorName 未冗余）、ACC-036（C4 运行时部分结果仅 0-row 样本）。
- 关闭：ACC-011（A10 部分）、ACC-033（256 KiB 上限）、ACC-034（healthcheck 镜像）。

## 7. 证据与命令

- A10：`round6-probes/a10-size.mjs` + `a10-size.json`；`tools/probe-a10-impact.mjs`；`round6-recheck/probe-a10-ui.mjs` + `a10-ui.json` / `a10-ui.png`。
- B2：`tools/probe-b2-history.mjs` + `b2-history/result.json`。
- C4：`tools/probe-c4-run-record.mjs` + `c4-run-record/result.json`。
- E4：`acceptance/e4-healthcheck/result.json`；`docker inspect` 输出；`personal-runtime-image.test.mjs`。
- 测试：`npx tsx --test --test-concurrency=1 tests/shared-history-diff.test.ts tests/model-impact.test.ts` → 10/10；`node --test integrations/dsh-workbench/test/personal-runtime-image.test.mjs` → 10/9/1。
