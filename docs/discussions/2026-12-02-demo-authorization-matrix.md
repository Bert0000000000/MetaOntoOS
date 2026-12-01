# Demo 权限矩阵只读诊断（P0-1 / P0-2）

| 项 | 内容 |
| --- | --- |
| 诊断人 | Cipher（安全工程师） |
| 时间 | 2026-12-02 04:15（Asia/Shanghai） |
| 对象 | 本地 demo 栈 3107/3108，workspace `demo-ontology` |
| 基线 | pin = running = `39696ce4`；共享配置快照 `revision=22`（`2026-12-01T20:06:19Z`） |
| 边界 | **只读**。未改共享配置/代码/数据，未重启进程，未打印口令 |
| 现场现象 | Prism《[2026-12-02-demo-rehearsal.md](<D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/docs/verification/2026-12-02-demo-rehearsal.md>)》；本报告用同一份 state 在内存中复算判定 |
| 结论 | P0-1、P0-2 **均已确认**；P0-2 是多处独立缺陷叠加，不是单点 |

## 1 结论摘要

1. **P0-1 已确认（seed 配置错误 + seed 工具缺陷）**
   `demo-operations` 组带着 `roleIds:["administrator"]`。计划员、仓库主管作为组员继承平台管理员，`shared/manage` 判定为 `allow`，与 Prism 现场看到的一致。根因在 `tools/demo-seed/load.mjs:297`；`enrich.mjs` 的 `ensureGroup` 只增不减，无法自愈。

2. **P0-2 已确认（代码缺陷，多处）**
   - `platform-authority.ts:35` 把“任一资源有字段掩码”当成“禁止一切模型/操作读取”。visitor 的掩码挂在 `data` 授权上，于是 `model:read` 全被拒 → 首页/本体中心 `MODEL_API_UNAVAILABLE` + “当前生效版本里还没有本体对象”。
   - `mappingAccess` 对**只读**的 coverage/runs 也要求 `object:write`，只读身份的数据目录“业务关联”被拒。
   - 字段掩码的语义是“部分可见”，但 `application/authority.ts:10` 把“有掩码”当成“不可读”，访客连应用中心只读都进不去。

3. **与 workspace 隔离无关**
   共享配置里没有“按工作区”的成员表；6 个 principal 全部属于 `demo-ontology`。隔离靠独立 runtime（3107/3108 + workspaceId + PG schema + Neo4j namespace），不是角色。**不要**把 3103 的 `C8/ZZ-BLACKBOX` 账号搬进 demo。

4. **另有 4 个会破坏演示口径的问题**
   - `demo.admin@metaontoos.demo` 实际属于 **demo-operator**（引导操作员），不是 `demo-admin`（`demo.owner@`）。规格 §4.8 写的登录邮箱与运行态不一致。
   - `demo-operator` 被塞进 `demo-operations`，确认人列表多出一个非演示身份。
   - 掩码只写属性 ID，数据中心资产列是源表头（`安全库存量`），数据预览不会掩码。
   - 确认组包含提案发起人本人，没有 maker-checker 约束（计划员可确认自己的提案）。

## 2 现场状态（revision 22）

### 2.1 成员

| principal | 名称 | 成员角色 | 所在组 | 有效管理员来源 |
| --- | --- | --- | --- | --- |
| `demo-operator` | 工作台操作员 | `administrator` | `demo-operations` | 成员角色 |
| `demo-admin` | 客户平台负责人 | `administrator` | `demo-operations` | 成员角色 |
| `demo-planner` | 计划员 | `demo-role-planner` | `demo-operations` | **组继承 administrator** |
| `demo-warehouse` | 仓库主管 | `demo-role-warehouse` | `demo-operations` | **组继承 administrator** |
| `demo-buyer` | 采购专员 | `demo-role-buyer` | `demo-procurement` | — |
| `demo-viewer` | 客户访客 | `demo-role-viewer` | — | — |

### 2.2 组

| 组 | 名称 | roleIds | 成员 |
| --- | --- | --- | --- |
| `demo-operations` | 演示运营组 | `["administrator"]` ← **P0** | `demo-operator`、`demo-admin`、`demo-planner`、`demo-warehouse` |
| `demo-procurement` | 演示采购组 | `[]`（正确） | `demo-buyer` |

`demo-operations` 同时是执行策略 `demo-policy-application` 的确认组。

### 2.3 角色（effective grants）

| 角色 | 授权 |
| --- | --- |
| `administrator` | `resourceId:"*"`，read/write/publish/manage，recordScope all |
| `demo-role-planner` | ontology read；data read；application read+write |
| `demo-role-warehouse` | 同 planner |
| `demo-role-buyer` | ontology read；data read；application read |
| `demo-role-viewer` | ontology read；data read + `hiddenFields:["property-poc-material-safety-stock"]`；application read |

`evaluateAccess` 的有效角色 = 成员 `roleIds` ∪ 所在组 `roleIds`（`backend/src/shared/domain.ts:73`），所以组上的 `administrator` 直接覆盖 planner/warehouse 自己的只读角色。

### 2.4 账号

`metaontoos_identity.accounts` 共 6 个：`demo-operator`（`demo.admin@metaontoos.demo`）+ 5 个演示身份（`demo.owner@`、`demo.planner@`、`demo.warehouse@`、`demo.buyer@`、`demo.viewer@`）。5 个演示账号均已创建，口令只在私有 `seed/identity-credentials.json`，本报告未读取/打印口令值。

## 3 判定矩阵（修复前，内存复算）

用现场 state 直接调用后端 `evaluateAccess` 与 `platformAuthorizer`，不写库：

| 身份 | shared:manage | model:read | object 安全库存 | application read | application write | 结论 |
| --- | --- | --- | --- | --- | --- | --- |
| `demo-admin` | allow | allow | allow | allow | confirm | 正常 |
| `demo-planner` | **allow** | allow | allow | allow | confirm | **越权**：可管理共享配置 |
| `demo-warehouse` | **allow** | allow | allow | allow | confirm | **越权**：可管理共享配置 |
| `demo-buyer` | deny | allow | allow | allow | deny | 正常（只读应用中心） |
| `demo-viewer` | deny | **DENY** | **DENY** | **deny** | deny | 首页/本体不可用；应用中心不可读 |

说明：

- `object 安全库存`：`object:read` + `field=property-poc-material-safety-stock`。viewer 被拒，其他字段（如 `property-poc-material-code`）允许——**对象字段掩码本身是生效的**。
- `application read`：`applicationReadAuthority` 要求 ontology/data/application 三者的 read 都“无隐藏字段”；viewer 的 data 掩码使其整页不可读。
- 这是**判定层**结果；Prism 已在浏览器现场复现越权与 viewer 报错，两者一致。

## 4 根因

### 4.1 P0-1：组角色被写成平台管理员

链路：

1. `tools/demo-seed/load.mjs:286-311` 的 `ensurePolicy` 首次建组时写死
   `roleIds: ['administrator']`（第 297 行）。它只是想让确认组“有人”，但 `evaluateAccess` 的确认人判断只看 `memberIds`，**不需要**组角色。
2. `tools/demo-seed/enrich.mjs:204-216` 的 `ensureGroup` 是“合并式”：
   - 已存在时保留 `group.roleIds`，只合并成员；
   - 新建时传 `roleIds: []`。
   于是 load 先跑、enrich 后跑的顺序下，`administrator` 永远留着。
3. `backend/src/shared/domain.ts:73` 把组角色并入有效角色；`administrator` 的 `*` 授权命中 `shared/manage`。
4. `backend/src/shared/repository.ts:38` 用 `evaluateAccess(shared,manage)` 计算 `canManage`，前端 `SharedPage.tsx:47` 显示“当前具有管理权限”。

**性质判定：**

- `load.mjs:297` 是**配置错误**（最直接的错）。
- `enrich.mjs ensureGroup` 是**工具缺陷**：只增不减的权限合并会在重跑时累积权限，且缺“目标态校验”。
- 同类问题还有 `ensureRole`（`enrich.mjs:175-187`）：角色已存在就跳过，不会校正偏差的 grants。

### 4.2 P0-2a：一个字段掩码让整个本体不可读

`backend/src/ontology-kernel/platform-authority.ts`：

- 第 30 行：`read` 动作的要求是 `[['ontology','read'],['data','read']]`（模型读取也要 data read）。
- 第 33 行：按字段检查掩码（正确）。
- 第 35 行：`if(decision.hiddenFields.length&&(request.action.startsWith('model:')||request.action==='operation:read'||action==='manage'))deny();`
  viewer 的 `data` 授权带一个 hiddenField，于是**所有 `model:*` 读取**在第 35 行被拒。

前端表现：

- `frontend/packages/workbench/src/services/http-ontology-kernel-service.ts:28,33-40`：`/models/active` 非 2xx → 抛出带 `MODEL_API_UNAVAILABLE` 的错误；
- `ObjectTypeDirectory.tsx:48`：`record` 为空 → “当前生效版本里还没有本体对象”。

内存复算：把第 35 行的 model/operation 一刀切去掉、保留按字段检查后，viewer `model:read` 变 allow，`object` 安全库存仍 deny，其他字段 allow。**掩码与可用性可以同时成立，不需要二选一。**

### 4.3 P0-2b：只读接口要求写权限

`backend/src/ontology-kernel/source-import.ts:6-13` 的 `mappingAccess` 固定检查：

```text
model:read → object:read → object:write （有 batch 时再要求 relation:write）
```

`backend/src/data-mapping/service.ts:44` 的 `lease()` 对 **context / runs / coverage / run** 这些只读接口也调用它。结果：

- viewer 先倒在 `model:read`；
- 修好 model 后，viewer/planner/warehouse 仍会倒在 `object:write`；
- 数据目录的“业务关联”列走 `/data-mapping/coverage`，因此显示“没有权限/读取失败”，而不是“未登记”。

`check`/`execute` 需要写检查是合理的；`coverage`/`runs`/`context` 不需要。

### 4.4 P0-2c：“有掩码 = 整页不可读”的语义扩散

至少三处把“部分可见”当成“不可见”：

- `platform-authority.ts:35`（模型/操作）
- `application/authority.ts:10`（应用中心读取）
- `source-import.ts:9`（映射只读）

字段掩码的语义应是“隐藏指定字段、其余照常”，不是“拒绝整个资源”。本轮 demo 至少要把模型读取和映射只读改成前一种；应用中心是否也改，取决于访客是否要演应用中心（见 §5.1 的决策点）。

### 4.5 P0-2d：掩码标识与数据列名不是同一命名空间

viewer 的 `hiddenFields` 是属性 ID `property-poc-material-safety-stock`，但：

- 对象读取按属性 ID 匹配 → 生效；
- 数据服务（semantic source）输出列也是属性 ID → 生效；
- 数据目录/资产预览的列是源表头 `安全库存量`（`tools/demo-seed/lib/seed-spec.mjs:212`）→ **不匹配，列会显示**。

同一份 `hiddenFields` 被拿去匹配两种命名空间。演示若只讲物料 360，问题不暴露；客户点到数据预览就会看到未掩码的安全库存。

### 4.6 为什么门禁没拦住

- `tools/demo-seed/verify.mjs` 没有任何身份/权限断言；
- `seed-manifest.json` 的 S8 仍标 `not-implemented`；
- `demo-gate` 21/21 不含权限矩阵；
- 现有单测只覆盖口令派生与私有文件复用（`tools/demo-seed/tests/identities.test.mjs`），不覆盖授权目标态。

所以这是“有功能、无验收”的典型缺口，不是偶发。

## 5 修复矩阵

### 5.1 目标态（配置）

**原则：组不承载平台级授权；身份权限只来自成员角色；确认组只用于圈定确认人。**

| 身份 | 成员角色 | 组 | 关键授权 | 演示职责 | 明确不能 |
| --- | --- | --- | --- | --- | --- |
| `demo-admin` | `administrator` | `demo-operations` | `*` all | 开场、治理、发布、共享配置、确认 | — |
| `demo-planner` | `demo-role-planner` | `demo-operations` | ontology read；data read；application read+write | 发起安全库存变更（P1）；作为确认人 | 共享配置管理、模型发布、数据建模写 |
| `demo-warehouse` | `demo-role-warehouse` | `demo-operations` | 同 planner | 发起/确认库存调整（P2） | 同上 |
| `demo-buyer` | `demo-role-buyer` | `demo-procurement` | ontology read；data read；application read | 查看供应商/采购（路线图）；应用中心只读 | 应用写、确认、共享配置 |
| `demo-viewer` | `demo-role-viewer` | 无 | ontology read；data read + 掩码；application read（见决策点） | 只读 + 字段掩码 | 任何写、共享配置、AI/知识 |

**组目标态：**

| 组 | memberIds | roleIds |
| --- | --- | --- |
| `demo-operations` | `demo-admin`、`demo-planner`、`demo-warehouse`（移出 `demo-operator`） | `[]` |
| `demo-procurement` | `demo-buyer` | `[]` |

**viewer 掩码建议值：**

```json
["property-poc-material-safety-stock", "安全库存量"]
```

第一个 token 掩对象/语义服务，第二个 token 掩数据目录/资产预览。若数据列名在资产登记时被规范化，只保留一个即可——以实际 `columnar` 列名为准。

**决策点（需要 Chief/Prism 拍板）：**

- 访客是否要打开应用中心？
  - **不开放（建议本轮）**：应用中心保持 403，演示不切 viewer 到应用中心；权利表里可保留或移除 `application read`，但要在 runbook 写明。
  - **开放**：需把 `applicationReadAuthority` 改成“允许掩码读取 + 掩掉提案参数中的隐藏字段”，属于产品级改动，不建议压在本次冻结前。

### 5.2 代码修改点

#### A. 模型读取不再被字段掩码一刀切（P0，必须）

文件：`backend/src/ontology-kernel/platform-authority.ts:30-35`

- 去掉 `model:*` / `operation:read` 对 `hiddenFields.length` 的整体拒绝；
- 保留第 33 行的按字段检查（`request.field` 命中才拒），对象字段掩码继续生效；
- `manage` 仍要求“无隐藏字段 + scope all”（管理操作不应部分可见）。

建议同时评估：`model:read` 是否真的需要 `data:read`。模型结构属于本体中心，data read 只是数据面消费的门槛；若去掉，模型读取不再受数据掩码牵连。保守做法是先只改第 35 行，需求确认后再收窄 requirements。

回归测试（新增 `backend/tests/platform-authority.test.ts`）：

1. 角色只有 `data read + hiddenFields`：`model:read` allow；
2. 同一角色：`object:read` 隐藏字段 deny、非隐藏字段 allow；
3. 同一角色：`shared:manage` deny；
4. 角色有 `ontology read + data read` 且无掩码：`model:read` allow；
5. `shared write` 的 manage 语义不被放宽。

#### B. 映射只读接口不再要求写权限（P0，必须）

文件：

- `backend/src/ontology-kernel/source-import.ts:6-13`
- `backend/src/data-mapping/service.ts:44,46,52,53,54,55`

做法：

- 新增 `mappingReadAccess(lease)`：只查 `model:read` + `object:read`；
- 保留 `mappingAccess(lease, batch?)` 作为写路径（`object:write` + `relation:write` + 逐对象/字段）；
- `DataMappingService.lease(identity, run, mode)`：
  - `context` / `runs` / `coverage` / `run` → `read`
  - `check` / `execute` → `write`
- `findCommitted` / `marker` 仍走写检查。

回归测试：

1. 只有 ontology/data read 的身份：`coverage`、`runs`、`context` 200；
2. 同一身份：`check` 403；
3. 有写授权但 `actorId` 不匹配：仍 403；
4. 对象级写授权仍逐对象、逐字段检查。

#### C. 应用中心读取的掩码语义（P1，按决策点）

若不开放访客应用中心：保留现状，但在 runbook 与 UI 文案里明确“访客不含应用中心”，不要让它看起来像平台坏了。
若开放：`application/authority.ts:5-14` 允许 `hiddenFields` 非空时读取，并在 proposal 参数序列化时按 propertyId 掩掉隐藏字段；这条要单独评审，不能顺手改。

#### D. seed 工具目标态校验（P0，必须）

- `load.mjs:297` → `roleIds: []`；组只用于确认人。
- `enrich.mjs:204-216` → `ensureGroup` 改为“目标态替换”：成员与角色都按期望值写回，而不是只并集；发现组上有非预期角色时**失败退出**，不静默保留。
- `enrich.mjs:175-187` → `ensureRole` 对已存在的角色校验 grants 与期望一致；不一致走 `role-save` + `role-publish` 或失败退出。
- `demo-operations` 的期望成员改为 `demo-admin`、`demo-planner`、`demo-warehouse`，移除 `demo-operator`。
- `seed-manifest` S8 从 `not-implemented` 改为 `implemented`，记录身份/组/角色计数与权限摘要。

#### E. 门禁与防复发（P0，必须）

在 demo-gate 增加一个只读的 **C7 身份授权矩阵**（或并入 verify）：

- `GET /shared-api/state`（admin/operator 会话）：断言
  - `demo-operations.roleIds` 为空；
  - 两个 demo 组都不含 `administrator`；
  - 没有任何 demo 角色的 grant 使用 `resourceId:"*"`；
  - 成员里无 `C8/ZZ-BLACKBOX`；
  - 账号数 = 6（operator + 5）。
- `POST /shared-api/evaluate`（只读判定，逐身份断言）：
  - `demo-planner`、`demo-warehouse`：`shared/manage` = deny；
  - `demo-buyer`：`application/write` = deny；
  - `demo-viewer`：`data/read` 的 hiddenFields 含掩码 token；`application/write` = deny；
  - `demo-admin`：`shared/manage` = allow。
- 若 gate 能登录 5 个身份（私有口令文件已存在），再加一条端到端：viewer `/ontology-kernel-api/models/active` 200，且对象读取隐藏字段 403、其他字段 200。

这条门禁是“同类错误不再犯第二次”的落点：权限目标态不通过，demo-gate 不允许 PASS。

### 5.3 修复后应看到什么（验收口径）

| 身份 | 首页/本体中心 | 数据中心 | 应用中心 | AI/知识 | 共享配置 |
| --- | --- | --- | --- | --- | --- |
| `demo-admin` | 7 对象/7 关系/59 属性 | 7 资产、24/48/8、3 服务 | 3 应用、3 提案、可发起/确认/执行 | 可读 | 可管理 |
| `demo-planner` | 只读；可看模型 | 7 资产只读；业务关联可读 | 只读 + 可发起/确认（confirm） | 无权（预期） | 只读页，无管理控件 |
| `demo-warehouse` | 同上 | 同上 | 同上 | 无权（预期） | 只读页，无管理控件 |
| `demo-buyer` | 只读 | 只读 | 只读；写操作返回友好 403，不显示裸 `APPLICATION_WRITE_FORBIDDEN` | 无权（预期） | 无管理控件 |
| `demo-viewer` | 只读；模型可读 | 资产只读；安全库存列不出现 | 403（本轮不演） | 无权 | 无管理控件 |

字段掩码验收（viewer）：

- 物料对象详情：`安全库存量` 属性不出现（14 → 13），其余属性正常；
- 物料 data service：输出列不含 `property-poc-material-safety-stock`；
- 数据目录资产预览：列不含 `安全库存量`（需先补掩码 token）；
- 前端应显示“N 个字段已按权限隐藏”，不要静默少一列（Prism V6 的可见性要求）。

### 5.4 实施顺序与回滚

1. **配置修复（无需重启）**：`group-save` 把 `demo-operations` 的 `roleIds` 置空、成员改为 admin/planner/warehouse；必要时 `role-save` + `role-publish` 调整 viewer 掩码。
   - 会 bump 共享配置 revision；不影响 pin/running。
   - 回滚：用旧 payload 再执行一次 `group-save`，revision 继续前进，不依赖历史回放。
2. **代码修复**：A + B + D + E，跑 `typecheck`、单元测试、`quality-gate`。
3. **重建 demo 栈**：`demo:restart --repin` 后重跑 `demo-gate`，记录新 pin/running 与证据目录。
4. **只读彩排**：按 5 个身份逐页验证 §5.3，重点看 viewer 物料页与 planner 共享配置页。
5. **回滚**：代码 revert；配置用目标态 payload 覆盖；pin 用 `--repin` 回到上一个已验证提交。

## 6 风险与未决

1. **模型元数据可见性**：去掉第 35 行的一刀切后，viewer 能看到模型里的属性名（含“安全库存量”）。若客户要求“连字段存在都不能知道”，需要服务端按角色裁剪模型投影，工作量另估；本报告建议本轮接受“值掩码、结构可见”。
2. **maker-checker 缺失**：确认人 = `demo-operations` 成员，计划员可确认自己的提案。演示按“仓库主管确认”走没问题，但客户可能追问。建议路线图加“发起人不得确认本人提案”。
3. **邮箱口径**：`demo.admin@` 属于 `demo-operator`；`demo-admin` 是 `demo.owner@`。要么改规格/runbook，要么改账号邮箱；改邮箱涉及 Auth 账号，需另开任务。
4. **掩码命名空间**：`hiddenFields` 同时用于属性 ID 与源列名，属于既有契约的歧义。建议后续统一为“resource + field namespace”，本轮先用双 token 兼容。
5. **应用中心掩码读取**：若客户要访客看应用中心，按 §5.2 C 单独评审，不要压进本次冻结。
6. **未亲自复现的部分**：viewer 的 403 响应体与前端 `MODEL_API_UNAVAILABLE` 的精确映射未做登录级复现（避免写会话）；授权判定、代码路径与 Prism 的现场现象三方一致。数据预览未掩码是代码路径结论，未现场点击复现。

## 7 证据

- 现场 state：`metaontoos_shared.workspaces`（`workspace_id=demo-ontology`），revision 22；读取时设置 `metaontoos.workspace_id` / `operator_id` GUC，未落任何写。
- 判定复算：直接用 `backend/src/shared/domain.ts` 的 `evaluateAccess` 与 `backend/src/ontology-kernel/platform-authority.ts` 的 `platformAuthorizer`，输入同一份 state 与 `sessionAgeMinutes=1`。
- 代码位置：
  - `tools/demo-seed/load.mjs:297`
  - `tools/demo-seed/enrich.mjs:175-187,204-216,250`
  - `backend/src/shared/domain.ts:73,90-116`
  - `backend/src/ontology-kernel/platform-authority.ts:24-35`
  - `backend/src/ontology-kernel/source-import.ts:6-13`
  - `backend/src/data-mapping/service.ts:44-55`
  - `backend/src/application/authority.ts:5-14`
  - `backend/src/shared/repository.ts:38`
  - `frontend/packages/workbench/src/services/http-ontology-kernel-service.ts:28,33-40`
  - `frontend/packages/workbench/src/features/ontology/kernel/ObjectTypeDirectory.tsx:48`
  - `frontend/packages/workbench/src/features/shared/SharedPage.tsx:47`
- 现场现象：Prism《2026-12-02-demo-rehearsal.md》P0-1/P0-2 与截图 `verification/demo-rehearsal/screens/`。
- 规格目标：`docs/discussions/2026-12-02-demo-workspace-seed-spec.md` §4.8、§4.10、§7.5。

## 8 给 Chief 的一句话

P0-1 是“组上挂错管理员”，一条 `group-save` 就能止血；P0-2 不能只改数据，必须在 `platform-authority.ts` 和 `mappingAccess` 两处改代码，否则 viewer 修好模型读取后仍会在业务关联和应用中心撞墙。修复后必须补 C7 权限门禁，否则下一轮还会以同样方式回归。
