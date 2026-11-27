
## 18. Addendum 2026-11-26T06:45+08:00 — C6 运算可复现/版本感知独立复核（ACC-007 关闭）

### 18.1 判定

| 项 | 复核前 | 本次 |
| --- | --- | --- |
| C6 运算可复现 + 版本感知 | BLOCKED | **PASS** |
| ACC-007 | P2（未验证） | **PASS，非阻断，关闭** |
| PASS / PARTIAL / BLOCKED / FAIL | 26 / 24 / 3 / 0 | **27 / 24 / 2 / 0** |
| 仍 BLOCKED | C5/C6/D4 | **C5、D4** |
| 总体验收 | 不通过 | **不通过**（C5/D4 仍 BLOCKED） |

### 18.2 独立证据

- 定义 `c9d0a542-0e27-48f4-b950-77befbabfd85` 当前 200：revision 2，digest `a88c0ee9c80e9890eb674853024cc117ecb403a6bdb363ba85ad9b6bb760a968`，字段 `column-1,column-3`，来源资产 `9cf9aed8…t.5ryU56S66K6-5aSH5Y-w6LSm`。
- 独立读取 `/compute/runs?definitionId=c9d0a542…&limit=10` → 200，3 条运行：
  - run1 `63e55b2b-903a-4df9-993e-5638c534a919`：requestId `c6-repro-a-1795645852677`，definition rev1/digest `9bfa31c3…`，输出 sha256 `c7a31c639e130ab217bf96b465197b327cdb11be5aa4d6d3c6dc054841748a58`，3 行，列 `column-1/column-2`。
  - run2 `5859200c-c5cf-4953-90db-e3606f1b6361`：requestId `c6-repro-b-1795645854335`，definition rev1/digest `9bfa31c3…`，输出 sha256 **同为 `c7a31c…`**，3 行，列 `column-1/column-2`。
  - run3 `6d243943-9c41-433b-b0eb-7e9b16e5ac42`：requestId `c6-repro-c-1795645855634`，definition rev2/digest `a88c0ee9…`，输出 sha256 `d00529bc1ffd4daa308c72db860b212a6aac5e95df7dacbf4f5638c0d9a4179b`，3 行，列 `column-1/column-3`。
- 同一 requestId 重放：`replay.id` 与 run1 id 相同（`63e55b2b…`），definition rev1/digest 与输出 sha256 未变；返回同一运行，不重新计算成最新。
- 定义更新后：run1/run2 仍钉住 rev1/digest `9bfa31c3…`；run3 钉住 rev2/digest `a88c0ee9…`；旧运行未被新定义覆盖，也没有冒充最新。
- 证据补足：`result.json` 未内嵌 run2（原探针只落 run1/run3/replay，`sameOutput` 是运行中布尔值）；独立 `GET /compute/runs` 补到 run2，直接比对 run1/run2 输出 sha256 相同，避免只采信 `verdict=true`。证据：`c6-compute/independent-runs.json`、`c6-compute/verify-c6-independent.mjs`。

### 18.3 代码与边界

- `backend/src/data/repository.ts:653-701`：运行以 `request_digest` 幂等，证据写入 `definition:{id,revision,digest}` 与 `definitionSnapshot`；输出 `sha256`/`storageKey` 冻结；新 requestId 才创建新运行。
- `backend/src/data/domain.ts:12-15` + `backend/src/data/file-store.ts:18,23`：资产 id 由 64 位内容摘要 + 类型/sheet 生成，内容寻址；运行证据的 `sources[].id` 隐式钉住输入内容版本，但未单列 `assetRevision`/`sourceDigest`（P3 ACC-030）。
- C6 PASS 范围：同一启用定义可复现（两个独立 requestId 同输出、同 requestId 重放同运行）；定义版本变化后旧运行保留旧 revision/digest，新运行使用新 revision/digest。未做源资产内容变更写演练，不写成已验证。
- 仍阻断：C5（质量规则字段定位）、D4（AI 异常/密钥/出网）仍 BLOCKED；总体验收仍“不通过”，不是生产就绪。
- 证据目录：`acceptance/addendum-08-c6-compute/report.md`、`acceptance/c6-compute/result.json`、`independent-runs.json`、`verify-c6-independent.mjs`。
