# R3e：元数据变更治理（T3.5）

日期：2026-11-05 起，2026-11-06 完成。分支 `feat-data-center-r3e`（基线 `main` = `1e8d02d6`，含 R6d 迁移 0043）。
范围：T3.5「元数据变更事件双表（提案 + 变更日志，切面版本；异步投影索引，可全量重建）」。

## 1 结论

- 提案、审批、应用、变更日志与投影索引已落地；**本轮唯一迁移 0044**，add-only、可回滚、已在 manifest `data` 组登记。
- `metadata_change_log` 只追加：应用角色只有 `SELECT/INSERT`，`BEFORE UPDATE OR DELETE` 触发器对迁移 owner 同样拒绝改写。
- 提案 `apply` 用 `base_revision` 做比较并交换（CAS），与数据集行锁串行化；同一提案重复 `apply` 返回同一结果，不追加第二版。
- `saveDataset` 检测到 `name` / `description` / `contract` / `partitioning` / `qualityRules` / `qualityPolicy` / `slo` / `schema` 变化时，在同一事务追加 `direct-save` 版本，与提案应用共享每个 target 的版本序列。
- 每次日志写入同时写一条 R6c `event_outbox` 事件（复用 0042 的 `DATASET`/`dataset` 约束与幂等 id）；日志、投影、事件、数据集 payload 同事务提交或回滚。
- 投影只保存每个 target 的最新版本；`POST /metadata-changes/rebuild` 可从日志全量重建并返回稳定 checksum，`dryRun` 只计算 checksum 供一致性核对。

## 2 迁移 0044（`0044_metadata_change_governance.sql`）

三张表，一个版本序列：

| 表 | 主键/唯一 | 权限 | 说明 |
| --- | --- | --- | --- |
| `metadata_change_proposals` | PK(workspace_id,id)；索引 (workspace,target_kind,target_id,status) | SELECT/INSERT/UPDATE | `change` ≤16 KiB、closed-key；状态 draft/submitted/approved/rejected/applied；reviewed/rejected/applied 字段与状态由 CHECK 绑定 |
| `metadata_change_log` | PK(workspace_id,id)；UNIQUE(workspace,target_kind,target_id,version)；`proposal_id` 部分唯一 | SELECT/INSERT | append-only；`BEFORE UPDATE OR DELETE` 触发器 `reject_metadata_change_log_mutation()` 拒绝改写 |
| `metadata_change_projection` | PK(workspace,target_kind,target_id) | SELECT/INSERT/UPDATE/DELETE | 派生索引，只存最新版本；rebuild 需要 DELETE |

- 三表均 `ENABLE/FORCE ROW LEVEL SECURITY` + `workspace_scope` 策略。
- 回滚注释完整：撤销三表授权 → 删除触发器/函数 → 按 projection/log/proposals 顺序删表；一次性库事务探针验证（dropped → 事务回滚后三表与触发器恢复）。
- 事件出口不新增约束：metadata change 事件使用 0042 既有的 `event_type='DATASET'`、`aggregate_kind='dataset'`、`aggregate_id=<target_id>`，变更切面在 payload 的 `_metaontoos` 中（含 logId、proposalId、version、changeKind、before/after digest、changedKeys、summary）。超出 60 KiB 时丢弃 summary 并标记 `_truncated:true`，仍低于 0042 的 64 KiB。

## 3 纯函数与服务（`backend/src/data/metadata-changes.ts`）

- `validateMetadataChange`：只接受 `name`、`description`、`contract`、`partitioning`、`qualityRules`、`qualityPolicy`、`slo`；未知键、空对象、超 16 KiB、非法名称/策略/分区列/质量规则/SLO 一律 422。没有任意 JSON/SQL 字段，也不允许业务行。
- `metadataChangeDigest`（声明摘要）、`metadataDigest`（结果元数据子集摘要）、`metadataSummary`（投影摘要）、`changedMetadataKeys`（直接保存的变化检测）。
- `datasetInputFromPayload` + `applyMetadataChange`：把当前数据集 payload 还原成现有保存入参并叠加提案变更；`apply` 之后仍走原来的 `validateDatasetInput` / 契约 / 质量 / 分区校验。
- `appendMetadataChange`：计算 target 内下一个 version、插入日志、upsert 投影最新行、写 outbox 事件，全部在调用方事务内。
- 查询/输入校验：`metadataProposalQuery`、`metadataLogQuery`、`metadataProjectionQuery`、`validateMetadataProposalInput`、`validateMetadataRejectInput`、`validateMetadataApplyInput`、`validateMetadataRebuildInput`。
- 确定性 id：`metadataChangeEventId(workspace,logId)` 与 `metadataReplayEventId(workspace,logId,replay)`；游标 `(at,id)` base64url；`projectionChecksum` 与顺序无关。

## 4 API（`/api/data/metadata-changes`）

| 方法/路径 | 行为 |
| --- | --- |
| `POST /proposals` | 创建 draft/submitted 提案；校验目标数据集存在且 `baseRevision` 等于当前修订 |
| `GET /proposals` | 游标列表 ≤100，支持 targetKind/targetId/status；列表不返回 `change` |
| `GET /proposals/:id` | 详情（含 `change`） |
| `POST /proposals/:id/approve` | draft/submitted → approved；已批准幂等 |
| `POST /proposals/:id/reject` | 带 1–500 字原因 → rejected；已拒绝幂等；已应用拒绝 409 |
| `POST /proposals/:id/apply` | 仅 approved；CAS 校验 dataset revision；应用保存 + 日志 + 投影 + 事件 + 提案状态，同一 PG 事务；提案 id 即幂等键 |
| `GET /log` | 游标列表 ≤100，target 过滤；不含 event payload |
| `GET /projects` | 当前投影索引 ≤1000，target 过滤 |
| `POST /rebuild` | `{dryRun?:boolean}`；≤5000 targets，超出 422 `METADATA_REBUILD_TOO_LARGE`；返回 targets/checksum/rebuilt/consistent |
| `POST /log/:id/replay` | 把一个日志条目重新投递到 outbox，≤3 次；确定性 replay id；不改日志/投影 |

宿主白名单新增 8 条固定路由（proposals 列表/创建、详情、approve/reject/apply、rebuild、log、log replay、projects），查询键、limit、target 配对、状态词表均由宿主再校验；提案创建请求体上限 24 KiB，其余仍为 16 KiB。

## 5 写入路径

- **提案应用**：`MetadataChangeStore.apply` 先锁提案行、再锁数据集行（与直接保存同序，避免死锁）；revision 不匹配返回 409 `METADATA_BASE_REVISION_CONFLICT`；保存成功后写 `proposal-apply` 版本并把提案置为 applied。
- **直接保存**：`DataIntegrationRepository.saveDataset` 包装 `saveDatasetInTransaction`；保存行为、CAS、校验与事件语义不变，仅在元数据摘要变化时追加 `direct-save` 版本并刷新投影。
- 两条路径共用 `UNIQUE(workspace,target_kind,target_id,version)` 与数据集行锁；并发同一 target 的写入串行化，无重复 version。
- 只有状态/定时等非元数据字段变化时不写日志（`status` 不在元数据摘要键内）。

## 6 工作台

`DataDatasetPanel` 数据集详情新增「元数据变更」区块（`DataMetadataChangePanel`）：

- 提案列表：状态、基线修订、提交/审批人、拒绝原因、已应用修订、声明摘要；批准/拒绝（必填原因）/应用。
- 创建提案：字段化表单（名称、说明、契约兼容策略、质量策略、资产级 SLO），没有任意 JSON/SQL 编辑；保存草稿与提交审批。
- 变更日志：版本、时间、操作者、`direct-save`/`proposal-apply`、before→after 摘要。
- 投影索引：目标数与当前版本；「校验并重建投影」先 dryRun 显示与当前索引是否一致，再执行重建并显示重建数与摘要。
- 空态、403/错误、只读（无写权限）与「服务未提供接口」均有独立文案；`moo-data-metadata-grid` 在 ≤450px 收为单列。

## 7 真实验证（2026-11-06）

以下均为本轮实际运行：

- `npm run typecheck --prefix backend`：0 error。
- `npx tsx --test tests/metadata-changes.test.ts`：**11/11 pass**（闭集校验、16 KiB、摘要稳定性、输入合并、查询/游标、确定性 id、事件截断、checksum 顺序无关）。
- 一次性库 `node .local/scratch-db2.mjs "cd backend && npx tsx --test tests/metadata-changes-db.test.ts"`：**11/11 pass**。覆盖：
  - 0044 事务回滚探针、权限矩阵（log 仅 SELECT/INSERT）；
  - 提案创建/批准/应用/重复应用幂等、日志版本 1、投影一致、outbox 事件字段；
  - 直接保存只在元数据变化时记版本、状态切换不记版本、共享版本序列；
  - 创建与应用的 CAS 冲突；两个同基线提案并发只成功一个、无重复 version；
  - 拒绝原因与不可应用；
  - 日志 UPDATE/DELETE 被触发器拒绝（含迁移 owner）；
  - dryRun 一致性、损坏投影后 dryRun 不一致、重建修复、重复重建幂等；
  - replay 三次成功、第四次 409、日志/投影不变；
  - 超过 5000 targets 时重建拒绝。
- `node --test integrations/dsh-workbench/test/data-api-host.test.mjs`：**38/38 pass**（含新增 metadata change 路由/查询/身份/体积/方法用例）。
- `npm run typecheck --prefix frontend`：0 error。
- `node --test frontend/packages/workbench/tests/*.test.mjs`：全量通过（含新增 `data-metadata-changes.test.mjs` **4/4**：创建 payload、批准/拒绝/应用、日志与重建、只读/403/未接入态）。
- `npm run build --prefix frontend`：通过。
- `npm run typecheck --prefix integrations/dsh-workbench`：0 error。

未执行：`dev:restart`、`migrate:*`、固定实例库/生产写入、PR 合并。CI 因 GitHub Actions 账单停摆未运行。

## 8 边界与未验证

- 目标类型目前只有 `dataset`；对象/关系/模型元数据提案留后续。
- 提案可改字段是固定白名单（名称、说明、契约策略、分区、质量规则/策略、SLO）；`fields`、`sourceId`、`mode`、`status`、`schedule` 等不在提案范围。分区/质量规则只能经 API 声明，工作台最小表单未暴露。
- 投影只保存最新版本；历史版本只在日志中，列表不返回日志 event payload，也没有单独的历史详情接口。
- 直接保存仍可修改元数据（保留兼容），只是会追加 `direct-save` 版本；治理语义要求团队以提案为主路径。
- rebuild 上限 5000 targets；超过时明确拒绝而不是分批后台重建。
- replay 每次调用授予一次新的重放槽（最多 3 次），确定性 id 只防并发重复插入；没有按操作 id 的请求级幂等。
- 事件复用 0042 的 `DATASET` 事件类型，metadata change 通过 payload facet 区分；没有新增事件类型。
- 未接真实生产源/消费方，未做浏览器走查，未在多实例并发下压测 relay。
