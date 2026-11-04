# 2026-11-04 走查条目 5 / 11 / 2 修复记录（批次 B）

**分支：** `fix/gap-5-11-2`（基线 `main@2c9c1701`）
**范围：** `docs/verification/2026-11-04-walkthrough-gap-recheck.md` 条目 5、11、2。
**结论：** 5 已修复；11 已修复；2 仍为部分修复（本轮补齐“当前修订是否已发布到内核”的状态与引导，两套 UI 与旧草稿仍需手动发布）。

## 1 条目 5：BINDING_CONFLICT 同账号重登恢复

### 现状
`createBindings().bind(id,cookie)` 在旧绑定仍存活且 cookie 不同时直接返回 409 `BINDING_CONFLICT`。同一账号重新登录后浏览器会带新 cookie，旧 cookie 绑定仍存活，因此“重试绑定”永远失败；客户端又把 409 当作终态，只保留手动重试。

### 实现
`integrations/dsh-workbench/src/recognition-native.mjs`：
1. `bind` 先 `validate(cookie)` 取得新身份。新 cookie 过期、无权或上游不可用时仍按原语义抛出（401/503），**不会先中止旧绑定**。
2. 验证通过且旧绑定存活、cookie 不同时，比较 `verified.user.id` 与 `verified.user.principalId`：
   - 两者都相同 → 视为同账号重登，`abort()` 旧绑定、写入新 cookie、返回 `{bound:true}`；
   - 任一不同 → 仍返回 409 `BINDING_CONFLICT`，安全边界不放宽。
3. `epoch`/`revoke` 竞态检查与 `live(agent)` 约束保持在验证之后；`require(agent)` 的身份一致性校验未改。
4. 旧绑定不是 live 时（会话对象已被替换）不再误报冲突，直接以验证通过的新身份替换。

### 测试
- `integrations/dsh-workbench/test/recognition-binding-host.test.mjs`
  - 同账号新 cookie：旧绑定 `abort`、`valid()` 为 false、`require` 新 cookie 通过；
  - 异账号：仍 409，旧绑定保留；
  - 过期/未知 cookie：401，旧绑定保留且未被 abort；
  - 验证期间 `revoke`：竞态仍返回 `BINDING_REVOKED`。
- `recognition-navigation.test.mjs`：保留“409 不自动重试”的断言，新增“同账号重登后显式重试成功绑定”；原“终态直到身份替换”改为“异账号终态 / 同账号重登恢复”。
- `recognition-security.test.mjs`：原先用同一 principal 模拟“另一个 cookie”，与同账号恢复语义冲突；改为真正切换 principal 后再断言 `BINDING_CONFLICT`。

### 边界
- 只放宽“同一账号换 cookie”的恢复路径；跨账号仍冲突。
- 浏览器端仍不会自动重试 409，需要用户显式重试（设计上避免对冲突无限重试）；服务端恢复后重试即成功。
- 未在生产账号会话上复跑该链路。

## 2 条目 11：对象映射组合键身份

### 契约
`frontend/packages/workbench/src/contracts/data-mapping.ts`：

```ts
identityColumnId?: string;      // 历史单列
identityColumnIds?: string[];   // 有序组合键，1–8 列
```

二者**必须且只能**给一种；单列仍按旧路径工作。

### 校验与身份口径
`backend/src/data-mapping/validation.ts`：
- `validateMappingPlan`：组合列 1–8、不得重复、必须通过 `publicSemanticId`；同时给两种或都不给均报 `INVALID_MAPPING`。
- `scanMapping`：
  - 组合 key = 各列值按选择顺序以 `\u001f`（unit separator）连接；
  - `keyDigest = canonicalDigest(join)`；
  - `objectId = mappingObjectId(datasetId, typeId, join)`；
  - 每个组成部分沿用单列规则：非空、无首尾空白、无控制字符；连接后长度 ≤512；
  - 空值/重复/未知列/必填值语义与单列一致，issue 继续带 `keyDigest`；
  - 单列计划的 `join` 就是原值，`objectId`/`keyDigest` 与旧实现完全一致（有回归断言）。
- 新增 `mappingIdentityColumns(plan)` 统一归一化两种形式，供扫描、规则与服务复用。

### 识别规则
`backend/src/data-mapping/rules.ts`：identity rule 校验从“单列映射属性必须在 `rule.keys`”扩展为“**每个**组合身份列映射到的属性都必须在 `rule.keys`”；组合唯一性仍按规则 keys 计算。缺任一属性返回 `RULE_IDENTITY_COLUMN`。

### 服务
`backend/src/data-mapping/service.ts`：复检时 `PREVIOUS_RUN_MISMATCH` 改为比较归一化后的身份列数组，因此“历史单列 → 组合列”会被明确拒绝为不同身份口径，而不是静默沿用。

### 前端
- `DataMappingPanel`：身份列改为有序多选（1–8），可添加/移除；选项按已选列去重；历史单列计划回显为一行，历史组合计划按原顺序回显。提交时 `>1` 列发送 `identityColumnIds`，单列仍发送 `identityColumnId`。
- `MappingRunPanel`：运行详情显示“组合主键列”及 `a + b + c`，单列仍显示“主键列”。
- `http-data-mapping-service.ts`：响应 DTO 校验接受且只接受一种身份形式，组合列 1–8、无重复。

### 测试
- `backend/tests/data-mapping-validation.test.ts`：组合接受、空/重复/9 列拒绝、两种形式互斥、缺列 `UNKNOWN_COLUMN`、空值 `INVALID_IDENTITY`、重复组合 `DUPLICATE_IDENTITY`、单列兼容、组合稳定且不同、identity rule 一致性。
- `backend/tests/data-mapping-repository.test.ts`（`test:db`，需专用验收库）：组合计划经 PG JSON 存取后原样读回。
- `frontend/packages/workbench/tests/mapping-components.test.mjs`：添加两列组合并提交、运行详情显示组合、历史单列只渲染一个选择框。
- `frontend/packages/workbench/tests/mapping-http.test.mjs`：组合顺序保留、两种形式互斥/空/重复/超限拒绝。

### 边界
- **不加迁移**：计划本身存于既有 `mapping_runs.input` JSON，无需表结构变化；历史运行仍按 `identityColumnId` 读取。
- 组合键最多 8 列、连接后 ≤512 字符，超出按无效映射拒绝。
- 运行详情展示的是列标识（plan 只保存列 id）；列显示名仍需在映射依据/来源上下文中查看。
- 库存 633 行、BOM 170 行的真实 apply 未在本机复跑；本机只跑纯单元与前端测试，真库用例交给 CI `test:db`。

## 3 条目 2：既有建模 → 语义内核发布的状态与引导

### 现状
`POST /api/ontology/model/publish` 与工作台按钮已存在，但工作台只在点击时才知道发布结果，用户无法从界面判断“当前修订是否已经发布到内核”。另外，宿主 `ontology-api-host.mjs` 的白名单此前只有 `GET/PUT /model`，**发布按钮经宿主实际会 404**（后端直连可用，宿主转发缺失）。

### 实现
1. 契约/服务新增 `KernelMirrorStatus` 与 `OntologyService.mirrorStatus()`：
   - HTTP：`GET /metaontoos-platform/ontology-api/mirror`，严格校验 `configured/source/revision/digest/pending/inSync/hasRevision`；
   - 浏览器本地模型：返回 `configured:false`，不显示误导性提示。
2. `OntologyPage` 加载模型时并行读取镜像状态（失败不影响编辑）；满足
   `configured && (!inSync || source!=='neo4j' || pending>0)` 时显示
   `role=status`：“当前修订 N 尚未发布到语义内核，数据中心/应用中心暂不可见”，并把“发布模型到语义内核”按钮放在提示旁。
3. 发布成功后重新读取镜像状态并提示“已发布到语义内核（修订 N）”；状态同步后提示消失。
4. 只读账号可见原因，但不渲染发布按钮；`configured:false` 时不显示提示。
5. 宿主白名单新增 `GET /mirror` 与 `POST /model/publish`；补充宿主测试，验证路径转发、方法限制与查询串拒绝。

### 测试
- `frontend/packages/workbench/tests/http-ontology-service.test.mjs`：镜像读取路径/方法、字段校验、错误透传。
- `frontend/packages/workbench/tests/ontology-mirror-status.test.mjs`：未发布提示 + 发布按钮、发布后状态刷新并提示、只读无按钮、`configured:false` 无提示。
- `integrations/dsh-workbench/test/ontology-api-host.test.mjs`：`GET /mirror` 与 `POST /model/publish` 转发；错误方法 405、查询串 400、未授权不转发（沿用既有用例）。

### 边界
- **仍是部分修复**：两套 UI 并存（内核模型工作区 / 既有建模），旧草稿不会自动迁移，仍需手动发布。
- 发布状态只反映后端 `kernelMirrorStatus()` 的返回；未连接生产库/内核，未在生产复跑真实发布。
- 本轮补上了宿主对 `POST /model/publish` 的转发（此前白名单缺失），但这只是让既有按钮可达，不改变“显式发布”的产品语义。

## 4 真实验证

| 命令 | 结果 |
| --- | --- |
| `npm run typecheck --prefix backend` | 0 error |
| `npm test --prefix backend` | 370 tests / 353 pass / 17 fail；17 项均为既有环境守卫（`METAONTOOS_ACCEPTANCE_MUTATIONS`、专用验收库/Supabase 等），未扩修 |
| `cd backend && npx tsx --test tests/data-mapping-validation.test.ts` | 11/11 pass |
| `npm run typecheck --prefix frontend` | 0 error |
| `node --test frontend/packages/workbench/tests/*.test.mjs` | 563/563 pass |
| `npm run build --prefix frontend` | 通过（website vite build） |
| `node --test integrations/dsh-workbench/test/recognition-*.test.mjs integrations/dsh-workbench/test/ontology-api-host.test.mjs` | 76/76 pass |
| `npm run typecheck --prefix integrations/dsh-workbench` | 0 error |

后端 17 项失败的典型信息：`Dedicated acceptance database required`、`Disposable-workspace mutation opt-in required`、`UUID-scope DB mutations require explicit opt-in`，以及直接断言 `METAONTOOS_ACCEPTANCE_MUTATIONS==='true'`。这些用例需要 CI 的专用验收库/显式 opt-in；与本次改动无关。

## 5 未解决与边界

1. 条目 2 仍是部分修复：两套建模 UI 并存，旧草稿需手动发布；未做自动迁移或统一入口。
2. 条目 5 的链路未在生产账号会话复跑；只做了宿主级真实 HTTP + 注入验证的单测。
3. 条目 11 未在真实库存/BOM 数据上复跑 apply；组合键的扫描逻辑由纯单元测试覆盖，PG 存取由 CI `test:db` 覆盖。
4. 生产发布、数据库迁移、`dev:restart` 均未执行。
