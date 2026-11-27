STATUS: DONE

# Round 5 · F3 语义数据服务独立复核（Addendum 06）

- 复核时间：2026-11-26 05:40 +08:00
- 复核角色：product-acceptance（独立验收，不修改产品代码）
- 分支：`audit/round1-2026-11-26`
- 产品代码 / 运行态：`a7ce914e37f57af785ac68e81adb423b8ad5a10a`（`feat(data): serve published semantic objects as data services`）
- 当前 HEAD：`6bd85c1dcd5d5c261a9e6dc332f905ff9f7a3d1a`（仅新增 `docs/development/2026-11-05-r4e-data-services.md` 10 行；`git diff a7ce914e..HEAD --stat` 仅该文档，无产品代码漂移）
- 实例：3103 / 3104 运行中；未重启、未迁移、未提交、未修改产品代码
- 结论：**F3 = PARTIAL；ACC-001 从 BLOCKED 收窄为 PARTIAL，仍保留 blocking；本轮总体验收仍未通过（不通过）**

## 1. 复核对象

lead 配置并发布的语义数据服务：

| 字段 | 值 |
| --- | --- |
| serviceId | `32ce328b-a5ab-4c07-8b77-a0fc8ce153b7` |
| 名称 | `F3 语义物料只读服务` |
| 状态 / 修订 | `published` / rev1 |
| source | `{kind:"semantic", id:"local-ontology", modelVersion:"23.1", typeId:"object-poc-material"}` |
| 输出列 | 8 列（objectId、revision + 6 个 `property-poc-material-*`） |
| maxRows | 20 |
| evidence digest | `03f90059e46ae9c2058d7b6049a740917c190842980ea29de854b1e5a11bec4e` |

lead 侧证据：`verification/2026-11-26-round1/acceptance/f3-semantic/result.json`（probedAt `2026-11-25T21:22:22.789Z`）。

## 2. 独立探针结果

独立探针：`probe-f3-independent.mjs`（Playwright 登录 → 宿主 `/metaontoos-platform`，只读 + 数据服务 invoke；invoke 会按产品设计写调用记录）。输出：`result.json`（probedAt `2026-11-25T21:34Z`）。

```text
servicePublishedSemantic              true
invokeBoundedTwo                      true   (200, rowCount 2)
evidenceBindsModelAndDigest           true   (modelVersion 23.1 / typeId object-poc-material / digest 03f90059…)
invokeOne                             true   (limit=1 → 1 row)
filtered                              true   (name contains 锥 → 4 rows)
noPaginationContract                  true   (page/pageSize → 422 INVALID_DATA_SERVICE)
limitGuards                           true   (0/1001 → 422)
unknownColumnRejected                 true   (422 SERVICE_UNKNOWN_COLUMN)
numericVersionRejected                true   (422 “语义来源不接受数字版本号；请固定模型版本。”)
missingModel404                       true   (404 MODEL_NOT_FOUND)
rawCypherRejected                     true   (kind=cypher → 422)
mixedSourceRejected                   true   (asset + modelVersion → 422)
noServiceCreatedByInvalidRequests     true   (服务数保持 2，无脏写)
```

关键响应片段：

- invoke `limit=2` → 200，`rows = [{objectId:"src_0307…", name:"锥段隔热层外层"}, {objectId:"src_03bbe…", name:"双稳态碟形簧片"}]`，`evidence.source = {kind:"semantic", modelVersion:"23.1", typeId:"object-poc-material", digest:"03f90059…", version:null}`，`maskedColumns: []`。
- invoke `{page:1,pageSize:2}` → 422 `INVALID_DATA_SERVICE`，message `数据服务调用请求包含不支持的参数。`。
- invoke `limit=0` / `limit=1001` → 422 `INVALID_DATA_SERVICE`，message `调用行数上限必须是 1–1000 的整数。`。
- 未知过滤列 `does-not-exist` → 422 `SERVICE_UNKNOWN_COLUMN`。
- 创建语义服务传数字版本 → 422；缺 typeId → 422；缺模型 → 404 `MODEL_NOT_FOUND`；kind=`cypher` → 422；asset 混入 modelVersion → 422；服务总数仍为 2。

## 3. UI 复核

路径：登录 → `/workbench` → 数据中心 → 数据服务。

- 数据服务列表显示 2 个已发布服务（F3 语义物料只读服务、演示设备台账只读服务）。
- 新建表单：来源类型选择“语义对象”后，来源下拉包含 `local-ontology · 22 / 23.1 / snapshot-4 / snapshot-5` 与本初始化模型；选择 `local-ontology · 23.1` 后，对象类型下拉加载 34 个类型并可选 `object-poc-material`。
- 输出列复选框显示 11 个可读列（服务当前契约 8 列；其余为模型可选列，不是越权输出）。
- 服务详情显示：`来源 语义对象 · local-ontology · 23.1 · object-poc-material · 输出 8 列 · 上限 20 行 · 摘要 f6e18359…`。
- 截图：`01-data-service-catalog.png`、`02-semantic-form.png`、`03-service-detail.png`。

说明：本次只验证 UI 可选/可读，没有点击“保存数据服务”，避免新增污染服务；创建校验用 API 负例覆盖。

## 4. 字段权限与分页

### 4.1 字段权限

- `backend/src/ontology-kernel/platform-service.ts:140-190`：`semanticTable` 对每个属性调用 `lease.authorizer({action:'object:read', field: property.id})`；拒绝时跳过该列，doc 明确说明 “Field authorization runs inside the same lease… hidden property omitted… raw store never exposed”。
- `backend/src/ontology-kernel/platform-authority.ts:16-31`：真实 `platformAuthorizer` 调 `evaluateAccess`；line 26 对 `decision.decision !== 'allow'`、`scope !== 'all'` 或 `decision.hiddenFields.includes(request.field)` 直接拒绝。
- `backend/tests/ontology-kernel-platform-service.test.ts:75-83`：使用真实 `platformAuthorizer` + `hiddenFields:['secret']`，断言表列为 `['objectId','revision','name']`、行 `['o','1','visible']`，隐藏列 `secret` 不出现。
- **未覆盖**：运行态只有一个管理员身份，无法构造第二个角色验证字段掩码正反例与对象拒绝；本项只能记为代码 + 单测已证、运行态未证。

### 4.2 分页

- `backend/src/data/service.ts` 的 `dataServiceInvokeInput` 只接受 `requestId/consumerId/filters/limit`，额外键（含 `page/pageSize`）422；`limit` 上限 1000。
- `backend/src/ontology-kernel/platform-service.ts:140-190` 的 `semanticTable` 固定 `listEntityIds(offset:0, limit)`，返回 `total`，但没有 next cursor/page 字段。
- 因此服务是 **limit/maxRows 契约**，不是分页契约；`C7` 的“分页不重不漏、pageSize 上限”无法按原口径验收，维持 PARTIAL（ACC-025）。

## 5. 测试与构建复核

在独立执行下全部通过（日志在 `../logs/`）：

| 命令 | 结果 |
| --- | --- |
| `npx tsx --test --test-concurrency=1 tests/service-catalog.test.ts tests/ontology-kernel-platform-service.test.ts`（backend） | 15 tests / 15 pass / 0 fail |
| `node --test frontend/packages/workbench/tests/data-service-catalog.test.mjs` | 5/5 pass |
| `node --test frontend/packages/workbench/tests/*.test.mjs` | 726/726 pass |
| `npm run typecheck --prefix backend` | EXIT 0 |
| `npm run typecheck --prefix frontend/packages/workbench` | EXIT 0 |
| `node scripts/quality-gate.mjs` | 25/25 通过，EXIT 0（含 LINT-06） |
| `node --test scripts/tests/quality-gate.test.mjs` | 19/19 pass |

## 6. 判定

| 项 | 判定 | 依据 | 仍缺什么 |
| --- | --- | --- | --- |
| F3 数据服务按 F1 版本查询 F2 事实 + 权限 + 分页 | **PARTIAL** | 语义 source 已可发布/调用：按 `local-ontology@23.1 / object-poc-material` 返回 2 行；evidence 绑定 modelVersion/typeId/digest；数字/null 版本、raw cypher、混合 source、未知列、缺模型均被拒；real authorizer 单测证明隐藏列被省略 | 无 `page/pageSize`/next cursor（limit-only 契约）；运行态无第二身份验证字段掩码正反例；仅单服务/单类型 |
| C7 分页/上限/越界 422 | **PARTIAL** | limit/maxRows、0/1001/未知列 422 均成立 | 分页语义不存在（ACC-025） |
| C8 字段掩码/对象拒绝/路径检查 | **PARTIAL** | 语义服务字段级 authorizer + 单测隐藏列；未批准 consumer 403 仍在 | 运行态字段掩码正反例缺；单管理员 |
| ACC-001 | **PARTIAL，仍 blocking（收窄）** | 原“数据服务 source 仍是 raw asset”已修复为 semantic source；独立探针/UI/测试通过 | 阻断点收窄为 F3 的剩余分页契约与运行态掩码证据，不再指 raw asset |

**统计更新：** 24 PASS / 26 PARTIAL / 3 BLOCKED（C5、C6、D4）/ 0 FAIL；唯一阻断为 ACC-001（F3 残余）。总体验收仍为 **不通过**：F3 未达到 PASS，且不满足“有条件通过”的限定（非外部 Billing、非低风险 P2）。

## 7. 证据索引

- `probe-f3-independent.mjs` / `result.json`
- `01-data-service-catalog.png`、`02-semantic-form.png`、`03-service-detail.png`
- `../logs/backend-f3-targeted.log`、`../logs/workbench-data-service-catalog.log`、`../logs/workbench-all.log`、`../logs/quality-gate-f3.log`、`../logs/quality-gate-selftest-f3.log`、`../logs/backend-typecheck-f3.log`、`../logs/workbench-typecheck-f3.log`
- lead 侧：`../f3-semantic/result.json`、`../f3-semantic/login.png`、`../f3-semantic/ui.png`
- 代码：`backend/src/data/service.ts`、`backend/src/data/repository.ts:1173-1188`、`backend/src/ontology-kernel/platform-service.ts:140-190`、`backend/src/ontology-kernel/platform-authority.ts:16-31`、`backend/tests/ontology-kernel-platform-service.test.ts:75-83`
- HEAD 文档差异：`git diff a7ce914e..HEAD --stat` → 仅 `docs/development/2026-11-05-r4e-data-services.md` +10

## 8. 边界

- 未修改产品代码、未提交、未重启、未迁移、未关闭 issue。
- 探针调用了已发布服务并按设计写入 invocation 记录（未创建新服务）。
- 未验证多类型/关系、未验证超过 1000 行的分页/截断行为、未做第二管理员字段掩码运行态演练。
- HEAD `6bd85c1d` 仅为文档提交；运行态产品代码仍为 `a7ce914e`，两者差异不构成功能漂移。
