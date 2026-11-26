## 30. C 组 PG 成功链独立复签（C1/C2/C3/C4/C10/F6）

- 复核时间：2026-11-26T03:10Z 左右（运行态 `56bfd8f1`，该轮探针记录 runtime `56bfd8f1`）
- 证据：`acceptance/round6-probes/data-c-retest/{result-b.json,report-b.md}`；脚本 `tools/round6-data-c-retest-b.mjs`
- 独立边界：**不重跑变更**（临时 PG 库/模式/凭据已清理），只核对 JSON、报告、脚本与现有只读运行态的一致性。本轮没有写产品库，也没有重启/迁移。
- 结论：**C1/C2/C3/C4/C10/F6 六项均判 PASS**；其中 C4 在 §22 已是 PASS，本轮 PG 证据是对 C4 的再次确认，不是新增升级。因此统计为 **43 PASS / 10 PARTIAL / 0 BLOCKED / 0 FAIL**，不是 lead 候选的 44/9（44/9 把已 PASS 的 C4 又算了一次升级）。

### 30.1 逐项判断

| 项 | 判定 | 关键证据 | 说明/边界 |
| --- | --- | --- | --- |
| C1 来源登记/测试/停用 + 掩码 | PASS | 登记 200；check/discover 200（`orders`）；masking `authKeys=["kind","credentialRef"]`、`containsPasswordKey=false`、`containsCredentialSecret=false`；disable 200、停用后 check 409；错误类 403 `DATA_CREDENTIAL_UNAVAILABLE` / 422 `DATA_POSTGRES_TARGET_BLOCKED` / 409 `DATA_INTEGRATION_DISABLED` | 临时源已 disabled，凭据已删除；证据在清理前采集 |
| C2 映射版本化 + 未知字段拒绝 | PASS | A 计划 check ready/apply committed；B 计划在 A 同 graphRevision 57 check ready，A 提交后 B apply 200 `{state:"conflict",code:"REVISION_CONFLICT"}`，run 状态 conflict；对象未被 B 覆盖；unknown column 422 `UNKNOWN_COLUMN`；unknown property / bad conversion 422 `INVALID_MAPPING`；带 `previousRunId` 重检后 recovery committed | “过期计划不覆盖”成立；B apply 使用 revision 0，冲突由 A 提交后的 graph revision 变化触发；JSON 未保存 conflict 前后对象快照，报告文字称对象仍为 A，按 run conflict + 无 committed receipt 采信 |
| C3 同步成功/失败/取消、保留上一版、幂等 | PASS | success run `5fbd5026…` 200/3 行；同 requestId 重放 `sameRun=true` 同 runId；失败 run `b2b8a4e4…` failed、`CONTRACT_BREAKING_REQUIRES_APPROVAL`、0 行、complete false；失败后 dataset `currentRunId` 仍为上一可用；失败 run rows 409 `DATA_RUN_UNAVAILABLE`；取消 run `e0171667…` cancelled、`DATA_RUN_CANCELLED`、0 行、currentRunId 不变；恢复 run `2433ffb1…` succeeded | 失败/取消都不替换上一版；重跑幂等成立 |
| C4 运行批次/行数/耗时/错误/来源快照、部分标记 | PASS（复确认） | run view 22 字段含 `batchId/requestId/rowCount/pageCount/durationMs/sourceSnapshot/complete/error`；success `5fbd5026…` 3 行/1 页/1192ms/sourceSnapshot digest `5bb598de…`；failure 584ms/complete false；cancel 0 行/complete false；evidence 含 checkpoint/dataset | **没有独立 `partial` 布尔**：`complete=false` 是文档化标记，UI `DataRunEvidencePanel` 显示“不完整（不替换可用版本）”；后端测试 `data-integration-repository.test.ts:150-153` 覆盖 page1 已写 20 行后失败、complete=false、currentRunId 不变。**运行态仍无 rowCount>0 且 complete=false 的固定样本**，作为 P3 ACC-036 保留，不影响 C4 PASS |
| C10 原始值/来源/版本/批次保留、冲突不覆盖 | PASS（带边界） | 原始 rows 保留 `"100.00"` 字符串；`rows?runId=5fbd5026…` 200/3 行；新 sync 后旧 run rows 仍为旧值，新 rows 为新值（本次实际变更列是 `name: Alpha→Alpha-v2`）；object source 含 datasetId/sourceId/runId/row/inputDigest/mappingRunId/planDigest；C2 conflict 未覆盖；F6 failed rows 409、previous readable | 旧对象 `/objects?revision=` 不可读（历史对象值为 null/不可查询）；停用 source 后历史 rows API 409（仅在 active 时采集到旧值）。这些是对象历史/停用后访问的边界，作为 P3 ACC-041；C10 的“原始值/来源/版本/批次保留”由 run-level 原始行与 provenance 满足 |
| F6 失败链可见可恢复、无半成功 | PASS | failure run 可见 error；credential denial 403 无 source 创建；mapping conflict 200 conflict + run conflict；failed rows 409；previous readable；rename back sync 成功；previousRunId recovery committed；cleanup revoke/delete + DB/schema drop | 无 half-success；cleanup 完整 |

### 30.2 证据一致性核对

- `result-b.json` 的 `outcomes.c1..f6.verdict` 均为 `PASS`，与 `report-b.md` 的 Verdicts 表一致。
- 发现 **一处报告文字与 JSON/脚本不一致**：`report-b.md` C10 写 “SQL update amount of row 1 to 999.99 … new version rows show 999.99”，但脚本 `tools/round6-data-c-retest-b.mjs:342` 实际是 `update round6_c.orders set name='Alpha-v2'`，JSON `outcomes.c10.newVersion` 为 `["1","R6-1001","Alpha-v2","100.00"]`。实际值变更成立（name 改变），但报告的具体断言错误；作为 P2 ACC-042 记录，不改变 C10 PASS（JSON/脚本证明实际值变更，且旧 run 保留旧值）。
- `report-b.md` 中 C4 的 evidence payload `hasSourceSnapshot=false`，但 run view 有 `sourceSnapshot`；报告已自述该边界，C4 判 PASS 依据 run view 字段，不依赖 evidence 内嵌。
- 清理：`result-b.json.cleanup` 显示 credential revoke/delete 200、schemaDropped=true、databaseDropped=true；报告说明 source 已 disabled，DB/schema 已 drop；与“不重跑变更”边界一致。
- 运行态：`npm run dev:status --silent` 仍为 `runningRevision=currentRevision=56bfd8f1…`；未重启/未迁移。

### 30.3 统计与 finding

- C1/C2/C3/C10/F6 由 PARTIAL 升 PASS；C4 维持 PASS（§22 已升）。
- 统计：**43 PASS / 10 PARTIAL / 0 BLOCKED / 0 FAIL**（53 项）；无 blocking finding；总体验收仍 **不通过**。
- 新增/更新：
  - ACC-036（P3，非阻断）：C4 运行态无 rowCount>0 部分结果样本；`complete` 标记、UI 文案与后端 20 行测试覆盖。
  - ACC-041（P3，非阻断）：C10 对象历史 revision 不可读；停用 source 后历史 rows API 409。
  - ACC-042（P2，非阻断）：`report-b.md` C10 将 name 变更误写为 amount 999.99；JSON/脚本为准。
- 剩余 PARTIAL：A9、A11、B6、C8、D1、D2、D3、D4、F4、F5（10 项）；核心剩余仍是 B6 回滚语义、C8 逐节点部分授权、D4 生产出网/真实 provider、F5 旧消费方过渡。
