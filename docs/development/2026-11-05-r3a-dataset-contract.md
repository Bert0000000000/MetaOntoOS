# R3a：数据契约版本与变更门禁（T3.2）

**分支：** `feat/r3a-dataset-contract`（基线 `main` = `d820d3bf`；PR #25）。
**范围：** T3.2 数据契约：结构基线（列 id/名称/类型/可空/唯一 + 主键）、版本、`compat_policy`、保存/同步前 diff、破坏性变更显式批准、旧版本可读。
**不加迁移。** 契约、有界历史与最近一次比较存放在既有 `metaontoos_data.integration_datasets.payload` JSON（与 `schedule` / `incremental` / `schema` 同模式）。

## 1 契约模型

```jsonc
{
  "contract": {
    "version": 1,
    "createdAt": "2026-11-05T00:00:00.000Z",
    "compatPolicy": "strict",            // strict | additive
    "columns": [
      { "id": "/id", "name": "编号", "type": "unknown", "nullable": true, "unique": false }
    ],
    "primaryKey": [],
    "approvedAt": "…",                   // 仅由一次破坏性变更批准写入
    "approvalReason": "≤240 字符"
  },
  "contractHistory": [ /* 最多 10 个旧版本，按版本号升序，只读 */ ],
  "contractCheck": { /* 最近一次保存时的比较：result/changes/checkedAt/contractVersion/policy/source */ }
}
```

- 数据集创建与首次保存从**当前结构快照**生成 v1；`compatPolicy` 默认 `strict`，请求可显式选 `additive`。
- 结构变化或策略变化 → `version + 1`，旧版本进入 `contractHistory`（保留最近 10 个）；结构未变且策略未变 → 版本不变，仅刷新 `contractCheck`。
- 破坏性变更批准写入**新版本**的 `approvedAt` / `approvalReason`；下一次正常升级不再携带旧的批准证据。
- `GET /datasets/:id` 返回 `contract`、`contractCheck` 与完整 `contractHistory`（最多 10 个版本，旧版本结构可读）；列表 `GET /datasets` 只返回头部 `contract` / `contractCheck`，不携带历史，避免列表膨胀。

### 1.1 结构快照来源

| 来源 | 列 id | 类型 | 可空 | 唯一 | 主键 |
| --- | --- | --- | --- | --- | --- |
| PostgreSQL | 列名 | `udtName` | 来源列 | 是否在主键中 | 固定基线主键 |
| HTTP / JSON | JSON Pointer 路径（根路径记作 `(root)`） | `unknown`（HTTP 无来源声明类型） | 恒为可空 | 恒为 false | `[]` |

PostgreSQL 使用 R2c 的固定结构基线（`dataset.payload.schema`）或保存时新发现的完整表；HTTP 使用数据集声明的字段。列数超过 1000 时显式返回 `DATA_CONTRACT_TOO_WIDE`，不静默截断。

## 2 变更分类

| 分类 | 情况 |
| --- | --- |
| `BREAKING` | 删除列、列类型变化、可空收窄（true→false）、主键变化、列改名（id 稳定、名称变化）、新增非空列、id 变化（视为删除+新增） |
| `COMPATIBLE` | 新增可空列、放宽可空（false→true）、新增/移除唯一约束（`unique-added` 带提醒）、策略变化 |
| `UNCHANGED` | 结构与策略均一致 |

`strict` 与 `additive` 都**不阻断**新增可空列：`strict` 在变更明细里标 `noted: true`（记录提醒），`additive` 由策略自动纳入（`noted: false`）。新增非空列按 BREAKING 处理，与 R2c「required addition 需要确认」保持一致。

HTTP 列 id 使用路径，因此显示名称变化被识别为 `column-renamed`；路径变化则是删除+新增。PostgreSQL 没有独立列标识，改名表现为删除+新增。

## 3 门禁

### 3.1 保存门禁（`PUT /datasets/:id`）

- 请求体新增（全部可选、严格 shape、未知键拒绝）：
  - `contract: { compatPolicy?: 'strict'|'additive' }` —— 只能选策略，结构基线始终由服务端派生；
  - `acknowledgeBreakingContract: boolean`；
  - `contractApprovalReason: string`（1–240 字符，无控制字符、首尾空白）。
- BREAKING 且未确认 → 422 `CONTRACT_BREAKING_REQUIRES_APPROVAL`，message 附变更明细（如 `删除列 备注`）。
- `acknowledgeBreakingContract: true` 但缺原因 → 422 `CONTRACT_APPROVAL_REASON_REQUIRED`。
- 只给原因不给确认 → 422 `INVALID_DATA_DATASET_INPUT`。
- 批准后在同一事务内写入新契约版本；拒绝对数据集 revision 与契约版本均无副作用。

### 3.2 同步门禁

- 运行创建时（`startRun` → `createRun`）：有契约的数据集把**数据集当前固定结构**与契约比较；BREAKING → 409 `CONTRACT_BREAKING_REQUIRES_APPROVAL`，不创建运行。
- PostgreSQL 同步执行前重新 discover：同时产出**漂移报告**与**契约比较**，分别写入 `run.checkpoint.drift` 与 `run.checkpoint.contract`，互不覆盖；契约 BREAKING → 运行在读取任何行之前失败（422），`GET /runs/:id` 同时可见两份报告。
- 运行快照固定当时的契约（`snapshot.contract`），运行期间保存数据集会由既有 revision 校验拒绝，不会用新契约解释旧运行。
- 无契约的旧数据集完全跳过门禁；首次保存时建立 v1。

批准路径：先用 `GET /datasets/:id` 读取变更明细，重新检查来源（如结构已变化），再 `PUT /datasets/:id` 携带 `acknowledgeBreakingContract` + `contractApprovalReason`；同步本身不接受批准参数（与 M2.4 一致）。

## 4 工作台

- `DataDatasetPanel` 新增「数据契约」区块：版本、策略（严格/增量）、最新比较（取最新运行的契约比较，否则取保存比较）、变更明细、历史版本数、最近批准时间与原因；无契约时显示「尚未建立契约」，说明保存时建立版本 1。
- 运行记录逐条显示契约比较摘要。
- HTTP 与 PostgreSQL 数据集编辑弹窗在收到 `CONTRACT_BREAKING_REQUIRES_APPROVAL` 时显示后端原文与错误码，提供批准原因输入框与「确认破坏性变更」；原因非空且无首尾空白前不可提交。
- 无变更的常规保存不发送 `contract` / `acknowledgeBreakingContract` / `contractApprovalReason` 任何新键。
- 宿主 `data-api-host.mjs` **无需新增路由**（沿用 `PUT /integration/datasets/:uuid`），通用 JSON envelope 校验已接受新增键。

## 5 验证（真实运行，2026-11-05）

```text
npm run typecheck --prefix backend                                  # 0 error
METAONTOOS_ACCEPTANCE_MUTATIONS=true npm test --prefix backend      # 432 tests / 430 pass / 2 fail
```

- 2 个失败均为既有守卫：`native-credentials.test.ts` 要求专用验收库（`METAONTOOS_TEST_DATABASE_NAME`），本机未配置；与本轮改动无关。
- 新增纯逻辑用例：`tests/data-contract-domain.test.ts` **9/9 pass**。
- 新增真实库用例：`METAONTOOS_ACCEPTANCE_MUTATIONS=true npx tsx --test tests/data-integration-contract.test.ts` **14/14 pass**：
  - HTTP：创建 v1；未变更保存保持版本；策略变化升版并入历史；新增可空列兼容升版；删除列未批准被拒且 revision/契约不变；缺原因被拒；批准后 v4、`approvedAt`/`approvalReason` 写入、历史 v1–v3 可读；旧数据集（移除 contract 字段模拟）同步成功、首次保存建立 v1。
  - PostgreSQL：真实 schema/角色；契约覆盖完整表（类型/可空/主键）；新增可空列同时报告 `drift.added=['extra']`（非阻断）与 `contract.result='COMPATIBLE'`；新增非空列时运行在读取 0 行前失败，`error.code=CONTRACT_BREAKING_REQUIRES_APPROVAL`，drift 仍为 blocking 且两份报告并存；重新检查来源 + 显式批准后契约 v2、同步恢复 `UNCHANGED`；删除列在保存门禁被拒并可批准升 v3；篡改存储结构使其与契约不匹配时，创建运行即被拒（409）。
- 既有真实库回归：`data-integration-repository.test.ts` + `data-postgres-integration.test.ts` + `data-postgres-incremental.test.ts` **31/31 pass**（R2c 漂移套件显式保留“无契约旧数据集”路径）。
- `data-integration-session.test.ts` 因专用验收库守卫 skipped（1）。
- 前端：`npm run typecheck --prefix frontend` 0；`node --test frontend/packages/workbench/tests/*.test.mjs` **576/576 pass**；`npm run build --prefix frontend` 通过。新增服务/组件用例覆盖契约响应校验、无变更不发送新键、批准原因门槛与提交 payload。
- 宿主：`npm run typecheck --prefix integrations/dsh-workbench` 0；`node --test integrations/dsh-workbench/test/*.test.mjs` **569 pass / 1 skip / 0 fail**。
- CI 未运行（GitHub Actions 账单/支出上限停摆），PR 门禁待恢复。

## 6 边界与未验证

- **payload 版，非独立表**：契约与历史存于 `integration_datasets.payload`，没有 `dataset_contract` 独立表；无法跨数据集 SQL 查询契约，历史固定在 10 个版本。独立表留到 CI 恢复后的 R3b（与 T3.1/T3.3/T3.5 一起做迁移）。
- **只做结构契约**：不校验业务数据值、唯一性实际成立、引用完整性；那是 T3.1 质量规则引擎。
- **HTTP 类型为 `unknown`**：HTTP/JSON 来源没有声明类型与主键，类型级门禁只对 PostgreSQL 生效。
- **同步不接受批准**：批准只能经 `PUT /datasets/:id`；同步门禁失败会要求重新保存（并可能要求先重新检查来源）。
- **新增数据集默认有契约**：创建即生成 v1；R2c 漂移套件因此显式移除契约以继续覆盖旧数据集路径。升级到本版本前创建的旧数据集在首次保存前仍走无契约路径。
- **未接真实生产源/客户库**：全部证据来自本地 PostgreSQL 与本地 HTTP 测试服务；未做 UI 浏览器走查（仅组件级测试与 build）。
- **CI 待账单**：main CI 仍会红，本轮按约定 push + 开 PR 即止。
