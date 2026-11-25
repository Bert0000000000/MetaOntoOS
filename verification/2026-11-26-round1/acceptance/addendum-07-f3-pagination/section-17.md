
## 17. Addendum 2026-11-26T06:20+08:00 — F3 分页契约独立复签（ACC-001 关闭）

### 17.1 判定

| 项 | 复签前 | 本次 |
| --- | --- | --- |
| F3 数据服务按版本查询事实+权限+分页 | PARTIAL | **PASS** |
| C7 数据服务分页/上限/越界 422 | PARTIAL | **PASS** |
| ACC-001 | PARTIAL / blocking | **PASS / 非阻断，关闭** |
| PASS / PARTIAL / BLOCKED / FAIL | 24 / 26 / 3 / 0 | **26 / 24 / 3 / 0** |
| blocking findings | ACC-001 | **0** |
| 总体验收 | 不通过 | **不通过**（C5/C6/D4 仍 BLOCKED） |

### 17.2 独立证据

- 运行态：`runningRevision=4da5141bae97c5b1bf7d60d43af90befee9d9821`；`currentRevision=c55f7cfef95eed01b1a2635370926674d564e271`（仅文档差异）；3103/3104 healthy。
- 代码：`git show 4da5141b` 确认 `backend/src/data/service.ts` 拒绝 `limit` 与 `page`/`pageSize` 任一混用；`backend/src/data/repository.ts` 对显式 `pageSize>service.maxRows` 返回 `SERVICE_PAGE_SIZE_EXCEEDED`，不再 clamp；越界/1000 行扫描窗返回 `SERVICE_PAGE_OUT_OF_RANGE`。
- 独立探针（consumer `acceptance-round7`，quota 1000）：page1/page2 各 2 行且不重叠；pageSize=20 连续 7 页共 135 行/135 唯一；page68 最后 1 行；page69 422；pageSize=21/1000 422；limit+page/limit+pageSize 422；pageOnly 20 行；pageSizeOnly 2 行；filtered page1/page2 total 4；guards 422；replay 冻结分页；缺模型 404、numeric version 422；service count 2→2。
- UI：首轮 post-fix 复跑显示“调用页码/调用每页行数”，执行结果“第 1/14 页 · 共 135 行 · 耗时 804 ms”（`ui-pagination-form.png`、`ui-pagination-result.png`）。
- 测试：`service-catalog.test.ts` 7/7；workbench 726/726；backend typecheck EXIT 0；quality gate 25/25（含 LINT-06）。
- 配额说明：首轮使用 `local-operator`，累计 114 次成功调用后 429 `QUOTA_EXCEEDED`；改用独立验收 consumer 后全绿。429 是测试量导致的配额耗尽，不是分页回归；第二次 UI 尝试的瞬时 500/契约 0 已记录为本地抖动，不用于判断分页。
- 证据目录：`addendum-07-f3-pagination/`（`report.md`、`result.json`、`probe-pagination-independent.mjs`、截图、日志）。

### 17.3 边界

- 运行态仍只有单管理员，第二身份字段掩码正反例无法构造；字段授权由 `platform-service.ts:140-190`、`platform-authority.ts:26` 与 `ontology-kernel-platform-service.test.ts:75-83` 证明，保留为 C8 PARTIAL，不阻断 F3。
- `semanticTable` 固定 1000 行扫描；>1000 对象且带 filter 时 `total` 可能低估，登记为 ACC-029 P2（当前 135 对象不可复现）。
- C5/C6/D4 仍 BLOCKED；总体验收因此仍为“不通过”，但本轮 F3/C7 修复本身独立复核通过，可作为 PR #76 的更新依据。
