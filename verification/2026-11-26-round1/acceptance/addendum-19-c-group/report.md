STATUS: DONE

# C 组 PG 成功链独立复签（C1/C2/C3/C4/C10/F6）

- 日期：2026-11-26
- 运行态：`56bfd8f1a12f7dac72aa124fe897ba6569766922`（web 3103 / api 3104 healthy）
- 证据：`verification/2026-11-26-round1/acceptance/round6-probes/data-c-retest/{result-b.json,report-b.md}`；脚本 `verification/2026-11-26-round1/tools/round6-data-c-retest-b.mjs`
- 边界：临时 PG 库/模式/凭据已清理，**没有重跑变更**；只做 JSON/报告/脚本/只读运行态一致性核对。未改产品代码、未提交、未重启、未迁移。

## 结论

**C1/C2/C3/C4/C10/F6 六项均 PASS；但统计是 43 PASS / 10 PARTIAL / 0 BLOCKED / 0 FAIL，不是 44/9。** 原因：C4 在 §22 已是 PASS，本轮是对 C4 的再次确认；实际新增升级为 C1/C2/C3/C10/F6 五项，38+5=43，15-5=10。

## 逐项

| 项 | 判定 | 核心理由 |
| --- | --- | --- |
| C1 | PASS | 登记/check/discover 200；masking 仅 `kind/credentialRef`，无 password/secret；disable 200、停用后 409；错误类 403/422/409 可读 |
| C2 | PASS | A 计划 committed；B 计划在 A 提交后 apply → `REVISION_CONFLICT`，无 committed receipt；unknown column 422 `UNKNOWN_COLUMN`、unknown property/bad conversion 422 `INVALID_MAPPING`；带 `previousRunId` 恢复 committed |
| C3 | PASS | success 3 行；同 requestId 重放同 runId；失败 0 行/complete false，currentRunId 保留上一版；失败 rows 409；取消 200/cancelled，currentRunId 不变；恢复成功 |
| C4 | PASS（复确认） | run view 含 batchId/rowCount/pageCount/durationMs/sourceSnapshot/complete/error；完整 run 1192ms/3 行；失败/取消 complete=false。**无独立 partial 布尔**，但 `complete` 是文档化标记，UI 显示“不完整（不替换可用版本）”，后端测试覆盖 20 行部分失败；运行态无 rowCount>0 部分样本 → P3 ACC-036 |
| C10 | PASS（带边界） | 原始行保留 `"100.00"`；旧 run rows 在新 sync 后仍保留旧值，新 run 体现新值（实际改的是 name `Alpha→Alpha-v2`）；object source 含 dataset/source/run/row/inputDigest/mappingRunId/planDigest；冲突未覆盖。旧对象 revision 不可读、停用后 rows 409 → P3 ACC-041 |
| F6 | PASS | 失败/凭据拒绝/映射冲突均可见且结构化；失败 rows 409；上一版可读；rename 回退后 sync 成功；recovery committed；无 half-success；cleanup revoke/delete + DB/schema drop |

## 证据一致性问题（不影响产品判定，但必须记录）

`report-b.md` C10 写“SQL update amount 999.99 / new rows 999.99”，但脚本 `tools/round6-data-c-retest-b.mjs:342` 实际执行 `update round6_c.orders set name='Alpha-v2'`，`result-b.json` 的 `outcomes.c10.newVersion` 为 `["1","R6-1001","Alpha-v2","100.00"]`。实际值变更（name）成立，旧 run 仍保留旧值；但报告的具体断言错误。记为 **ACC-042 P2 非阻断**，以 JSON/脚本为准。

C4 的 `evidence` payload `hasSourceSnapshot=false` 是已知边界：sourceSnapshot 在 run view，不在 evidence payload；报告已自述，C4 依据 run view 判 PASS。

## 统计

- 升级：C1/C2/C3/C10/F6 五项 PARTIAL→PASS；C4 维持 PASS。
- **43 PASS / 10 PARTIAL / 0 BLOCKED / 0 FAIL**；无 blocking；总体验收仍 **不通过**。
- 剩余 10 项 PARTIAL：A9、A11、B6、C8、D1、D2、D3、D4、F4、F5。
- 新增/更新 findings：ACC-036（P3，C4 部分样本）、ACC-041（P3，C10 对象历史/停用后访问）、ACC-042（P2，C10 报告 amount 误写）。

## 未做

- 未重跑 C 组变更、未访问临时 PG（已删）、未写产品库。
- 未修改产品代码、未提交、未重启/迁移、未关闭 GitHub issue。
