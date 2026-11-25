STATUS: SIGNED

# Addendum 07 — F3 数据服务分页契约独立复签（2026-11-26T06:20+08:00）

## 0. 结论

- **F3：PASS**（语义来源、分页、字段授权代码/单测三项证据齐全；运行态第二身份字段掩码仍不可构造，作为 C8 的残余证据缺口单列，不阻断 F3）。
- **C7：PASS**（page/pageSize 不重不漏、全量 135 行扫描、pageSize 上限、limit 互斥、越界 422、replay 冻结分页均独立复现）。
- **ACC-001：PASS，非阻断，关闭**。原“服务只查 raw asset / 无分页契约”两个阻断均已消除。
- **A–G 统计：26 PASS / 24 PARTIAL / 3 BLOCKED / 0 FAIL（53 项）**；blocking findings = 0。
- **总体验收：仍为“不通过”**。C5（质量规则字段定位）、C6（运算可复现）、D4（AI 异常/密钥/出网）仍为 BLOCKED；这不满足“所有 P0/P1 通过”的 `通过` 条件，也不满足仅限外部 Billing/低风险 P2 的 `有条件通过` 条件。

## 1. 输入与环境

- 修复提交：`0ff7ce34 feat(data): paginate data service invocations`；边界修复 `4da5141b fix(data): reject mixed limit pagination and pageSize above service cap`；文档提交 `c55f7cfe`。
- 运行态：`runningRevision=4da5141bae97c5b1bf7d60d43af90befee9d9821`；`currentRevision=c55f7cfef95eed01b1a2635370926674d564e271`（后者仅文档差异）；3103/3104 healthy。
- 服务：`32ce328b-a5ab-4c07-8b77-a0fc8ce153b7`，`F3 语义物料只读服务`，published rev1，source `{kind:semantic,id:local-ontology,modelVersion:23.1,typeId:object-poc-material}`，8 列，`maxRows=20`。
- 独立 consumer：`acceptance-round7`（lead 在验收环境注册并批准，`quotaPerHour=1000`）；`local-operator` 配额保持 100 未改。独立探针只通过宿主/data-api 读取与调用，不直连 PG/Neo4j。

## 2. 代码复核（非仅行为）

`git show 4da5141b` 实际改动与声明一致：

- `backend/src/data/service.ts`：`dataServiceInvokeInput` 的 `limit` 与 `page` **或** `pageSize` 任一同时提交即 422 `INVALID_DATA_SERVICE`；`page` 1–1,000,000，`pageSize` 1–1000 且为安全整数。
- `backend/src/data/repository.ts`：显式 `pageSize > service.definition.maxRows` → 422 `SERVICE_PAGE_SIZE_EXCEEDED`，不再 `Math.min` 静默 clamp；`page=input.page??1`，未显式 `pageSize` 时仍用 `limit`/`maxRows`；越界 `page > max(1,totalPages)` → 422 `SERVICE_PAGE_OUT_OF_RANGE`；`offset+pageSize > loaded`（1000 行扫描窗）→ 422；冻结证据与 replay 返回同一 `pagination`。
- 语义来源仍走 `semanticTable(...,limit:1000)` + 逐属性 `lease.authorizer({action:'object:read',field})`，未新增直连 Cypher/SQL 入口。

## 3. 独立运行态探针

脚本：`probe-pagination-independent.mjs`；结果：`result.json`（probedAt `2026-11-25T22:17:33Z`，consumer `acceptance-round7`）。

| 用例 | 结果 |
| --- | --- |
| page1 / page2，pageSize=2 | 200，各 2 行；`{page,pageSize:2,total:135,totalPages:68}`；两页对象 ID 交集 0 |
| pageSize=20 连续 7 页 | 7 页共 135 行，唯一 ID 135（无重复/遗漏） |
| page68（最后一页） | 200，1 行 |
| page69（越界） | 422 `SERVICE_PAGE_OUT_OF_RANGE` |
| pageSize=21 / 1000（>maxRows=20） | 422 `SERVICE_PAGE_SIZE_EXCEEDED`，消息“每页行数不能超过数据服务上限 20。” |
| limit=2&page=2 / limit=2&pageSize=2 | 422 `INVALID_DATA_SERVICE`，消息“limit 与 page/pageSize 不能同时提交。” |
| 仅 page=2（无 pageSize） | 200，20 行，pageSize 回落到 maxRows=20 |
| 仅 pageSize=2 | 200，2 行 |
| filter 名称含“锥” pageSize=1 | page1/page2 各 1 行，total=4；page5 越界 422 |
| page=0 / 1,000,001；pageSize=0 / 1001 | 全部 422 |
| 同 requestId replay | 200 `replayed:true`，pagination 与首次一致（page1/total135/pageSize2/totalPages68） |
| 缺模型 / 数字 version | 404 `MODEL_NOT_FOUND` / 422 `INVALID_DATA_SERVICE` |
| 非法创建（数字版本、缺类型） | 422/404；service count 2→2 |

`evidencePagination` 为 null 是读取视图有意剥离冻结 `result`（只返回顶层 pagination），与 `repository.ts` 的 `includeResult=false` 一致，不是缺失。

## 4. UI 与配额事件

- UI 首轮 post-fix 复跑（`ui-pagination-form.png` / `ui-pagination-result.png`）：数据中心→数据服务→F3 服务，出现“调用页码/调用每页行数”，执行结果为“调用成功 · 状态 succeeded · 10 行 · 第 1/14 页 · 共 135 行 · 耗时 804 ms”。
- 首轮核心 API 全绿；随后同 consumer 累计成功调用 114 次，触发 `local-operator` 的 `quotaPerHour=100`，后续 pageOnly/filtered 返回 429。该 429 是验收测试调用量耗尽配额，**不是分页回归**。改用 `acceptance-round7`（quota=1000）后，`result.json` 全部 verdict 为 true。
- 第二次 UI 尝试遇到瞬时 `select state ... for share` 500 / “已发布服务与契约 0”，截图 `ui-error.png`；已记录为本地瞬时抖动，不作为分页失败；API 重跑正常。

## 5. 测试与门禁

| 命令 | 结果 |
| --- | --- |
| `npx tsx --test --test-concurrency=1 tests/service-catalog.test.ts` | 7/7 pass，EXIT 0，日志 `logs/backend-service-catalog-4da5141b.log` |
| `node --test frontend/packages/workbench/tests/*.test.mjs` | 726/726 pass，EXIT 0，日志 `logs/workbench-all-4da5141b.log` |
| `npm run typecheck --prefix backend` | EXIT 0，日志 `logs/backend-typecheck-4da5141b.log` |
| `node scripts/quality-gate.mjs` | 25/25 pass（含 LINT-06），EXIT 0，日志 `logs/quality-gate-4da5141b.log` |
| `backend/tests/data-services.test.ts` | 需一次性库 + mutation opt-in；本轮未在固定开发库重跑，保留 lead §16 的 2/2 记录，不作为独立证据 |

## 6. 边界与未覆盖

- 运行态仍只有单管理员，无法构造第二身份字段掩码正反例；字段授权证据来自 `platform-service.ts:140-190`、`platform-authority.ts:26` 与 `ontology-kernel-platform-service.test.ts:75-83`（真实 `platformAuthorizer` + `hiddenFields=['secret']`）。该缺口保留在 C8 PARTIAL。
- `semanticTable` 固定加载 1000 行；在 >1000 对象且带 filter 时 `total` 取过滤后长度，可能低估总量（P2 ACC-029，需 >1000 数据集复现）。
- 本机未合并 main、未改 PR #76 结论；只写 `acceptance/`，未修改产品代码/重启实例/迁移数据库。

## 7. 证据文件

- `result.json`、`probe-pagination-independent.mjs`
- `ui-pagination-form.png`、`ui-pagination-result.png`、`ui-error.png`
- `logs/pagination-probe-4da5141b.log`、`logs/pagination-probe-4da5141b-r2.log`（配额 429）、`logs/pagination-probe-4da5141b-r3.log`（最终全绿）
- `logs/backend-service-catalog-4da5141b.log`、`logs/workbench-all-4da5141b.log`、`logs/backend-typecheck-4da5141b.log`、`logs/quality-gate-4da5141b.log`
