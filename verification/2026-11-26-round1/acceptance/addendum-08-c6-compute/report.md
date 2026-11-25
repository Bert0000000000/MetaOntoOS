# C6 运算可复现/版本感知独立复核

STATUS: DONE

- 复核时间：2026-11-26T06:45+08:00
- 运行态：`runningRevision=4da5141bae97c5b1bf7d60d43af90befee9d9821`；`currentRevision=c55f7cfef95eed01b1a2635370926674d564e271`（仅文档差异）；3103/3104 healthy。
- 复核对象：`acceptance/c6-compute/result.json`、`tools/probe-c6-compute.mjs`、`acceptance/c6-compute/independent-runs.json`。
- 复核方式：只经 `/metaontoos-platform/data-api` 运行态读取，不修改产品代码、不创建/更新定义、不重跑写探针。

## 1. 判定

| 项 | 复核前 | 本次 |
| --- | --- | --- |
| C6 运算可复现 + 版本感知 | BLOCKED | **PASS** |
| ACC-007 | P2（未验证） | **PASS，非阻断，关闭** |
| PASS / PARTIAL / BLOCKED / FAIL | 26 / 24 / 3 / 0 | **27 / 24 / 2 / 0** |
| 仍 BLOCKED | C5/C6/D4 | **C5、D4** |
| 总体验收 | 不通过 | **不通过**（C5/D4 仍 BLOCKED） |

## 2. 独立证据

- 定义 `c9d0a542-0e27-48f4-b950-77befbabfd85` 当前 200：revision 2，digest `a88c0ee9c80e9890eb674853024cc117ecb403a6bdb363ba85ad9b6bb760a968`，定义字段 `column-1,column-3`，来源为资产 `9cf9aed8…t.5ryU56S66K6-5aSH5Y-w6LSm`。
- 独立读取 `/compute/runs?definitionId=c9d0a542…&limit=10` → 200，3 条运行：
  - run1 `63e55b2b-903a-4df9-993e-5638c534a919`，requestId `c6-repro-a-1795645852677`，definition rev1 / digest `9bfa31c3…`，输出 sha256 `c7a31c639e130ab217bf96b465197b327cdb11be5aa4d6d3c6dc054841748a58`，3 行，列 `column-1/column-2`。
  - run2 `5859200c-c5cf-4953-90db-e3606f1b6361`，requestId `c6-repro-b-1795645854335`，definition rev1 / digest `9bfa31c3…`，输出 sha256 **同为 `c7a31c…`**，3 行，列 `column-1/column-2`。
  - run3 `6d243943-9c41-433b-b0eb-7e9b16e5ac42`，requestId `c6-repro-c-1795645855634`，definition rev2 / digest `a88c0ee9…`，输出 sha256 `d00529bc1ffd4daa308c72db860b212a6aac5e95df7dacbf4f5638c0d9a4179b`，3 行，列 `column-1/column-3`。
- 同一 requestId 重放：`result.json` 的 `replay.id` 与 run1 id 相同（`63e55b2b…`），证据中的 definition rev1/digest 与输出 sha256 均未改变；说明幂等键返回同一运行，而不是重新计算成“最新”。
- 定义更新后：run1/run2 仍钉住 rev1/digest `9bfa31c3…`；run3 钉住 rev2/digest `a88c0ee9…`；旧运行未被新定义覆盖，也没有冒充最新。
- 证据缺口补足：`result.json` 未内嵌 run2 对象（原探针只落 run1/run3/replay，`sameOutput` 是运行中布尔值）。本次独立 `GET /compute/runs` 补到了 run2，直接比对 run1/run2 输出 sha256 相同，避免只采信 `verdict=true`。

## 3. 代码与版本语义

- `backend/src/data/repository.ts:653-701`：运行以 `request_digest` 幂等，`definition:{id,revision,digest}` 与 `definitionSnapshot` 写入运行证据；输出 `sha256`/`storageKey` 冻结在运行记录中；只有新 requestId 才创建新运行。
- `backend/src/data/domain.ts:12-15` + `backend/src/data/file-store.ts:18,23`：资产 id 由 64 位内容摘要 + 类型/sheet 生成，是内容寻址的；相同资产 id 对应同一内容版本。运行证据中的 `sources[].id` 因此隐式钉住输入内容版本，但未单列 `assetRevision`/`sourceDigest` 字段（P3 可观测性，见 ACC-030）。
- 本次证据验证的是“定义版本变化 → 旧运行仍 rev1、新运行 rev2”；未在本轮改动源资产内容做“源数据版本变化”注入。源资产 id 内容寻址降低了该风险，但不把未执行的源变更演练写成已验证。

## 4. 边界

- **C6 PASS 的范围**：同一已发布/启用计算定义可复现（两个独立 requestId 同输出、同 requestId 重放同运行）；定义 revision/digest 变化后，旧运行保留旧 revision/digest，新运行使用新 revision/digest，输出不冒充最新。
- **未覆盖**：运行证据没有显式 `assetRevision`/`sourceDigest` 字段；源资产内容变更后的运行证据可读性未做写演练。该缺口登记为 ACC-030 P3，不阻断 C6，因为资产 id 为内容寻址且旧运行输出快照独立保存。
- **仍阻断**：C5（质量规则字段定位）、D4（AI 异常/密钥/出网）仍 BLOCKED；总体验收仍为“不通过”，不写成生产就绪。
- **统计**：PASS 27 / PARTIAL 24 / BLOCKED 2（C5、D4）/ FAIL 0；blocking findings = 0。
