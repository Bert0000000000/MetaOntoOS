# MetaOntoOS round7 跨中心 / 回归复测报告

- **Agent**：verify7-cross（跨中心/回归复测）
- **时间**：2026-11-30T00:27Z
- **环境**：本地 `http://127.0.0.1:3103`（API `127.0.0.1:3104`），`currentRevision = runningRevision = c33a3314cf26bd60848adeeda570ccd5d51eb03f`
- **认证**：`POST /metaontoos-platform/auth/dev-login`（`metaontoos_session` cookie）+ `x-metaontoos-account-match: 0c70afbb-ec57-4b6e-ae1a-ad77a12aec4e`
- **边界**：未触碰生产；未改 active 模型；仅写唯一前缀测试数据；未 commit

## 结论速览

| 项目 | 结果 |
| --- | --- |
| checks 总数 | **16** |
| pass | **16** |
| fail | **0** |
| blocked | **0** |
| 优先级分布 | P1 = 7，P2 = 9，P0/P3 = 0 |
| 观察项 findings | 7（无阻断，均为口径/性能/遗留数据观察） |
| 总体判定 | **pass** |

与任务预期不一致、已按实际代码口径记录的三点：

1. `account-match` 伪造/缺失返回 **409 `ACCOUNT_CHANGED`**，不是任务文案里的 422；拒绝行为成立，属 host 层设计口径。
2. 语义 `catalog` **不返回** `workspaceActive/active`，唯一性需从 kernel `/models` 判定。
3. round5 #100（3103 边车丢 `Retry-After`）本轮**未复现**：429 已带 `Retry-After: 15`，按已修复记为 pass。

## 一、关键链路

| 环节 | 结果 | 关键观测 | 证据 |
| --- | --- | --- | --- |
| CSV 资产导入 | pass | 3 行 CSV 导入 200，`assetId=e7c87216…t.Q1NW`，`reusedAssets=0`；mapping context 中 runId `65b2f519…`、3 行、列 编号/名称/备注 | `evidence-cross7/flow-cross7.json` |
| 映射 check/apply | pass | check `{totalRows:3,validRows:3,issueCount:0,createCount:3}`；apply `state=committed`，`operationId=mapping-538761f8…`；目标 `local-ontology@snapshot-5`（digest `111e64f0…`） | 同上 |
| 语义对象查询 | pass | 专用类型 `object-2e18def6…` total=3、`dataRevision=70`，读到 跨中心验证甲/乙/丙 | 同上 + `snapshot5-definition.json` |
| 数据服务生命周期 | pass | 新建 `39f890e0…`：draft→published（00:19:10Z）；消费方 `cross7-big-operator` pending→active；调用 page1/page2 均 200 | `flow85-cross7.json` |
| 复用既有服务调用 | pass | `68fdbe31…` page1/page2：各 5 行，`total=15`、`complete=true`，evidence 含 source/service digest | `flow-cross7.json` |
| 应用提案确认 | pass | capability `executable` → 新建 `95b85cad…` pending → confirm 200 `confirmed`；**未 execute**，`result=null`；业务事实未写 | `application-chain-cross7.json` |
| 共享配置读 | pass | `GET /shared-api/state` 200，1,211,689 bytes，top keys `state/operatorId/canManage/runtime` | `flow-cross7.json` |

> 旧 pending 提案 `6a832b99…` 已于 2026-11-29T20:46:36Z 过期，确认被 409 `APPLICATION_PROPOSAL_EXPIRED` 拒绝（见安全表）。为验证“创建→确认”链路，新建同选择提案并只确认、不执行。

映射首跑曾因 plan 漏传 `assetId/assetRevision` 返回 422 `DATASET_NOT_FOUND`（后端按 http-snapshot 处理）；补上 asset 字段即通过，属请求形状校验，不是产品缺陷。

## 二、#85 专项：带过滤服务全分页扫描

**结论：pass（用 1200 行测试数据真实触发多页分支）。**

- 既有全库语义对象最大 **135 行**（material@23.1），无法触发 `total > SEMANTIC_SCAN_LIMIT(1000)` 分支；本轮导入 1200 行唯一前缀 CSV 到专用验证类型 `ZZ-VERIFY`（`object-2e18def6-79d7-4457-891b-c91e379fd1f8`），每 4 行 1 行名称含 `TARGET`，期望匹配 **300**。
- 写入后该类型 total 3→1203，语义 `dataRevision` 70→71；未写 partner/material 等业务类型。
- 服务：`39f890e0-24a6-47af-b211-3c0bf90be885`，过滤 `{columnId: property-33acbd1b…, op: contains, value: TARGET}`，`maxRows=50`。

| 调用 | complete | total | totalPages | scanned | 行窗口 | 结果 |
| --- | --- | --- | --- | --- | --- | --- |
| page1 | true | 300 | 6 | 1203 | 1–50 | 50 行，值均含 TARGET |
| page2 | true | 300 | 6 | 1203 | 51–100 | 50 行，窗口连续 |
| page1 repeat | true | 300 | 6 | 1203 | 1–50 | 与首次逐行一致 |

- 断言：`totalExact / complete / scannedAllPages / page1Window / page2Window / stableRepeat / allRowsMatch` 全部 true。
- 固定 revision：`scanFilteredSemanticPage` 逐页比对 `dataRevision` 与 total，drift 抛 409 `SEMANTIC_REVISION_CHANGED`；调用响应不暴露 revision，但三次调用期间语义面 revision 保持 71。
- 单测：`backend/tests/semantic-service-scan.test.ts` **5/5 pass**（含 2500 行、offset 1990、版本/模式漂移用例）。

## 三、跨面一致性

| 检查 | 结果 | 说明 |
| --- | --- | --- |
| published partner 3 行 vs 语义工作区 0 行 | pass | published 读 partner@1.1 **冻结发布快照**（snapshotRevision 6、snapshotDigest `e1415f…`，2026-11-25 发布），`totalRows=3/complete=true/revision 28`；语义面读 active 模型 `snapshot-5` 的实时工作区，partner 0 行。属版本/快照口径差异，**不是读取失败** |
| workspaceActive 唯一 | pass | kernel `/models` 13 条，仅 `local-ontology@snapshot-5`（digest `111e64f0…`，revision 6）为 `workspaceActive=true`；另有 3 个模型级 `active`。语义 catalog 仅 8 条且无激活标记 |
| 发布指针不变 | pass | 轮前/轮后发布快照完全一致：partner@1.0→snapshot-4 rev5 `ca1ea214…`；partner@1.1→snapshot-5 rev6 `e1415fc4…`；engine_ebbb…@1.0.0→snapshot-6 rev7 `943dfd7e…` |

> release 的 `snapshotDigest` 是发布时冻结快照的 digest，不等于 kernel 同 version 的模型 digest；比对按 release 自身前后一致判定。

## 四、安全 / 边界

| 用例 | 期望 | 实测 | 判定 |
| --- | --- | --- | --- |
| 未认证 API | 401 | 401 `UNAUTHORIZED`（"登录状态已过期…"） | pass |
| 未认证 HTML 深链 | 303 登录 | 303 `/login?reason=session-expired` | pass |
| 伪造/缺失 account-match | 拒绝 | 409 `ACCOUNT_CHANGED`（uuid/畸形/缺失均拒） | pass（口径 409） |
| 未知平台路由 | 404 | 404 JSON `NOT_FOUND` | pass |
| 未知 legacy `/ontology-api/*` | 404 | 404 空 body | pass（形态不一致） |
| 限流 | 429 + Retry-After | 120×200 后第 121 次 429，`retry-after: 15`，`RATE_LIMITED` | pass（#100 已修复） |
| 深链 panel 白名单 | 仅允许 5 中心 | ONTO/DATA/APP/SHARED 303 正确；未知段→`/workbench`；伪造 `panel=…EVIL` 仅回 HTML 外壳；单测 4/4 | pass |
| 过期提案确认 | 拒绝并提示刷新 | 409 `APPLICATION_PROPOSAL_EXPIRED`，`refreshRequired=true` | pass |

## 五、失败与阻塞

- **fail：0；blocked：0。** 五段链路、#85、跨面、安全全部通过。
- 观察项（不构成门禁失败）：
  1. `catalog` 不返回激活标记，只能用 kernel 判定 workspaceActive（P3 口径）。
  2. account-match 不匹配为 409 而非任务预期 422（P3 文案）。
  3. legacy `/ontology-api` 未知路由 404 空 body（P3 一致性）。
  4. 过期 pending 提案仍以 `pending` 列出，仅 eligibility 暴露过期（P3 遗留数据/展示）。
  5. #85 多页分支依赖 >1000 行数据，本轮测试数据需保留才能复现（P2 约束，已披露）。
  6. 数据服务创建/发布耗时 10.5s/8.6s，既有服务调用 216/217ms（P3 性能观察）。
  7. round5 #100 已修复：3103 429 透传 `Retry-After`（P2 回归关闭）。

## 六、测试数据与清理

| 用途 | 资产 / 数据集 | 对象 / 服务 |
| --- | --- | --- |
| 五段链路（3 行） | `e7c87216…t.Q1NW` / `4c247bcd…`，run `65b2f519…` | 3 个 `object-2e18def6…` 对象 |
| #85 多页（1200 行） | `6deb7690…t.Q1NW` / `21bd6f75…`，run `1394b0c2…` | 1200 个同类型对象；服务 `39f890e0…`；消费方 `cross7-big-operator` |
| 应用提案 | — | `95b85cad…` 仅 confirmed，**未执行**；`expiresAt=2026-11-30T00:55:12Z` |

如需清理：删除两个映射/资产、删除服务 `39f890e0…`（及消费方）、让 `95b85cad…` 自然过期即可；删除对象会使 `dataRevision` 继续前移，不影响发布指针。

## 七、证据清单（`verification/prod-crosscheck-20261127/round7/evidence-cross7/`）

| 文件 | 内容 |
| --- | --- |
| `flow-cross7.json` | 五段链路原始响应、catalog/kernel/发布指针前后快照、共享配置字节数 |
| `flow85-cross7.json` | 1200 行导入、映射、服务创建/发布/消费方、三次调用与断言 |
| `application-chain-cross7.json` | capability→create→confirm 全响应 |
| `application-confirm-cross7.json` | 过期 pending 确认 409 |
| `application-proposals-cross7.json` | 收尾提案列表（9 条：succeeded 2/compensated 2/confirmed 4/pending 1） |
| `sec-cross7.json` | 未认证、account-match、未知路由、限流、深链用例 |
| `final-state-cross7.json` | 收尾语义/发布/kernel/catalog 状态 |
| `discover.json` | 资产、服务、语义类型总量普查 |
| `discover-catalog.json` | 8 个模型 workspaceActive 标记 |
| `discover-all-models.json`、`discover-selected-models.json`、`discover-totals.json` | 跨模型 208 次类型分页扫描与补扫（用于判定既有最大 135 行） |
| `mapping-context.json` | 映射 sources/targets 快照 |
| `snapshot5-definition.json` | snapshot-5 34 个类型及属性定义（ZZ-VERIFY 选型依据） |
| `objects-partner-pub11.json` | published partner@1.1 3 行 |
| `archive-model.json` | 发布 releases 原始文档 |
| `unit-semantic-scan.log`、`unit-deeplink.log` | 单测 5/5、4/4 |
| `lib.mjs` 与各 `*.mjs` | 可复现探针脚本 |

## 八、复现

```bash
cd D:\Hermes\Workspace\10_Projects\MetaPlatform-Ontology
node verification/prod-crosscheck-20261127/round7/evidence-cross7/flow-cross7.mjs
node verification/prod-crosscheck-20261127/round7/evidence-cross7/flow85-cross7.mjs   # 会再写 1200 行唯一前缀数据
node verification/prod-crosscheck-20261127/round7/evidence-cross7/sec-cross7.mjs
npx tsx --test backend/tests/semantic-service-scan.test.ts
node --test integrations/dsh-workbench/test/workbench-deep-link.test.mjs
```

> 探针均走 3103 + dev-login cookie；`sec-cross7.mjs` 会新建独立 session 打满 120 次/分钟限流窗口，随后自动换 session。重跑 `flow85` 会产生新的资产与对象，属预期写入，需自行清理。
