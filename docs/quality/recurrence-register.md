# MetaOntoOS 缺陷台账与防复发登记

> 用途：把已经发生过的缺陷固定成可复查、可回归的条目。**没有可自动执行的回归检查（测试用例或 quality-gate 规则）的缺陷不得关闭**，这条由 `scripts/quality-gate.mjs` 的 `QA-01` 机械校验。
> 机制说明见 [防复发机制](recurrence-prevention.md)。首批条目来自：Prism 产品审核（2026-12-02）、11-27 腾讯云生产交叉验收（PROD-01/P1-04/P1-01/PROD-02/LB-02）。
> 状态字典：`未修复`（阻断，有红证据）／`已修复待生产验证`（本地回归绿，生产未复跑）／`已关闭`（生产复跑绿 + 回归检查入 CI）／`搁置`（记录原因）。
> 证据纪律：**skip、环境守卫跳过、未配置真库都不算通过**；判定以实际命令输出为准。

## 缺陷台账

| 编号 | 级别 | 现象 | 根因 | 修复 | 防复发检查（命令） | 负责人 | 状态 | 日期 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| P0-1 | P0 演示阻断 | 本地生效版本 `snapshot-5` 上物料/库存/供应商实例均为 0；页面“已发布 v1.0”点开是空的；绑定在 `local-ontology@23.1` 的 F5 语义物料服务却能读到 135 行 | 数据实例与语义服务绑定在历史版本 23.1，整模型 active 未携带已物化实例；published 读取历史上还会回落到内部草稿（与 LB-02 同源） | 未修复。按「demo workspace + 整模型发布」方案处理：克隆最完整模型为新 draft → `publishModel`，禁止直改 Cypher active 指针；规格见 `docs/discussions/2026-12-02-demo-workspace-seed-spec.md`（Prism）与 Atlas 技术方案 B0a | `node scripts/demo-gate.mjs --only consistency`（2026-12-02 实测 FAIL：C4 语义服务绑定 23.1 ≠ 生效 snapshot-5；C6 物料/库存/供应商均 = 0） | Keel + Vector | 未修复 | 2026-12-02 |
| P0-2 | P0 演示阻断 | 五中心首屏被 QA 数据占据：业务对象 1,224 条 `TARGET-R7BIG`/`FILLER-R7BIG`/`ZZ-VERIFY`；版本列表 9 个含 `auto-23`、`r3-97-probe`；数据服务 15 个中约 13 个测试或停用；共享配置 17 个 `C8 …@example.test` 成员与 `ZZ-BLACKBOX-用户组`；AI 中心含 `ZZ-BLACKBOX-测试员工`、`F4 验收员工` | 没有独立演示工作区、种子与重置；QA 验收数据与业务数据共用同一工作区，列表排序与默认视图没有隔离 | 未修复。落地「demo workspace + seed/reset + 清洁度门禁」：门禁脚本已就绪（本条目即其被测对象），seed/reset 规格见 Prism 交付 | `node scripts/demo-gate.mjs --only cleanliness`（2026-12-02 实测 FAIL：12 个采集项中 10 项命中阻断标记，覆盖全部五中心与版本列表） | Vector + Forge + Sentinel | 未修复 | 2026-12-02 |
| P0-3 | P0 演示阻断 | 应用中心只有 1 个「验收应用-合作伙伴状态」，正式动作仅「维护业务伙伴基本信息」v1.0/v1.1；采购/库存/供应商没有动作、表单、流程或应用；10 条提案全是 partner v1.1 | 应用中心按单次验收场景建了 1 条样例，没有按业务主线补动作、表单、流程与执行策略 | 未修复。演示前补 ≥2 个真实业务动作 + 1 个应用（库存调整、供应商状态变更），并归档「验收应用」重命名 | `node scripts/demo-gate.mjs --only applications`（实测 FAIL：已发布应用 1 个 < 3）+ `npm run test:db --prefix backend`（CI 以一次性库 + `METAONTOOS_ACCEPTANCE_MUTATIONS=true` 执行，含 `tests/application.test.ts`；本地未配一次性库时该用例直接失败，**不算通过**） | Forge + Keel + Nova | 未修复 | 2026-12-02 |
| PROD-01 | P1 生产阻断 | 生产 `GET /ontology-api/modeling/registration-context` → 503 `MODEL_HEAD_UNAVAILABLE`；首页“active 本体模型暂不可用”；业务对象 0 条；`apps/list` 404 `MODEL_NOT_ACTIVE`；`proposals/list` 403 `APPLICATION_POLICY_UNAVAILABLE` | 生产 active 指针缺失（11-27 同 SHA 交叉验收确认）；空 active 下 `activateModel` 必报 `MODEL_NOT_ACTIVE`，`publishModel` 对已发布版本只返回 `already`，指针不会自己恢复 | 未修复（方案待生产写授权 + 维护窗口，Atlas B0a）。本地同 SHA `registration-context` 200，属生产状态问题而非代码问题；**不得用直改 Cypher 指针绕过发布路径** | 生产只读：`METAONTOOS_SESSION_COOKIE='metaontoos_session=…' node scripts/demo-gate.mjs --base https://<生产域名> --prefix /metaontoos-platform --only consistency`；本地单测：`node backend/node_modules/tsx/dist/cli.mjs --test backend/tests/ontology-kernel-model-reader.test.ts`（实测 6/6，含缺失 active 指针显式失败） | Keel（方案 Atlas） | 未修复 | 2026-12-02 |
| P1-04 | P1 全站可用性 | 16 并发请求线性增长 3,740ms；受控 `FOR SHARE` 等 `FOR UPDATE` 2,953ms；出现 57014 → 503；所有业务请求经身份解析串行化 | `identity.resolve` 在 `workspaces` 行 `FOR UPDATE`，并在锁内调用 Auth `/auth/v1/user`，网络往返持锁 | 已修复（本地 main）：身份读取改 `readOnly` 只读事务（`accessMode:'read only'`，不锁 workspace 行），写事务才 `FOR UPDATE`，provider 调用在事务外 | `node backend/node_modules/tsx/dist/cli.mjs --test backend/tests/identity.test.ts`（2026-12-02 实测 28/28 通过，含「concurrent resolutions do not serialize on the workspace lock」） | Keel | 已修复待生产验证 | 2026-12-02 |
| P1-01 | P1 数据正确性 | 语义数据服务固定扫描 1,000 行；无过滤时 total 用全量、有过滤时用截断结果冒充全量；第 11 页起 422 且不标 truncated | `data/repository.ts` 固定 `limit:1000`，`total/totalPages/loaded/truncated` 口径不一致 | 已修复（本地 main）：新增 `loaded`/`truncated`，超扫描窗口返回 `SEMANTIC_SCAN_LIMIT`，与 `SERVICE_PAGE_OUT_OF_RANGE` 分开 | `node backend/node_modules/tsx/dist/cli.mjs --test backend/tests/semantic-service-scan.test.ts backend/tests/data-service-pagination.test.ts`（实测 22/22 通过） | Keel | 已修复待生产验证 | 2026-12-02 |
| PROD-02 | P1 数据正确性 | 生产 633 行库存 `avg(property-inventory-available-qty)` → 422 `QUERY_DECIMAL_OVERFLOW`；sum/min+max/count 正常 | `divideDecimal` 固定按 `coefficient × 10^100` 放大，超过 `sumDigits`（110）预算 | 已修复（本地 main）：按实际 scale 做十进制除法，只在整数部分超预算时报 `QUERY_DECIMAL_OVERFLOW` | `node backend/node_modules/tsx/dist/cli.mjs --test backend/tests/object-query-decimal.test.ts`（实测 8/8 通过，含「inventory avg over large raw values returns an exact decimal instead of a 422 overflow」） | Keel | 已修复待生产验证 | 2026-12-02 |
| LB-02 | P2 数据读取 | published 对象查询 422（partner published 4/4）；`snapshot-5` 独有的正式发布读不到；draft 查询正常 | `kernelModel()` 优先 `internalDraft()`，`bound-data` 在草稿上找 `formalObjectReleases` | 已修复（本地 main，#94）：published 路径只读 active published record，缺失报 `MODEL_NOT_ACTIVE`，不回落到草稿或冻结快照 | `node backend/node_modules/tsx/dist/cli.mjs --test backend/tests/ontology-published-read.test.ts`（实测 5/5 通过，含「published never falls back to the draft head」） | Keel | 已修复待生产验证 | 2026-12-02 |

## 每轮验收必须复跑的回归集

```bash
# 1) 演示清洁度 + 版本一致性（需要本地固定实例；生产用 --base 指向腾讯云）
node scripts/demo-gate.mjs

# 2) 四条已修复缺陷的定点回归（纯单测，无库也可跑）
node backend/node_modules/tsx/dist/cli.mjs --test backend/tests/ontology-published-read.test.ts backend/tests/object-query-decimal.test.ts backend/tests/semantic-service-scan.test.ts backend/tests/data-service-pagination.test.ts

# 3) 身份并发（真库；skip 不算通过）
node backend/node_modules/tsx/dist/cli.mjs --test backend/tests/identity.test.ts

# 4) 台账自检（关闭规则、回归命令引用有效性）
node scripts/quality-gate.mjs
```

## 关闭流程（摘要）

1. 修复提交附「先红后绿」证据：失败用例 → 修复后通过。
2. 回归检查落到测试或门禁，并在本台账「防复发检查（命令）」列写明可直接执行的命令。
3. 生产/演示环境复跑通过（本地通过只算 `已修复待生产验证`）。
4. `node scripts/quality-gate.mjs` 的 `QA-01` 通过（命令可执行、引用文件存在）。
5. 复盘出一条「同类错误检查清单」，并入 [防复发机制](recurrence-prevention.md) 的复盘模板。
