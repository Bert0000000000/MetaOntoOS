# R2d：映射受控变换 + 定时到期执行（T2.5 / T2.6）

**分支：** `feat/r2d-mapping-schedule`（基线 `main` = `6f03b86e`）。
**范围：** T2.5 映射扩展（默认值、受控查找、显式数值换算、不支持项拒绝）与 T2.6 到期调度执行（稳定 requestId、幂等触发、外部 cron 契约）。
**不新增迁移。** 映射配置保存在映射 plan JSON；调度复用既有 `integration_datasets.payload.schedule` 与 `integration_runs`。

## 1 T2.5 映射受控变换

### 1.1 Plan 形状（全部可选，旧计划不变）

`fields[]` 与 `relations[].values[]` 都新增三个可选键：

```ts
type MappingFieldTransform = {
  defaultValue?: string | number | boolean;
  lookup?: { from: string; to: string }[];                    // 1–200 项
  unitScale?: { factor: number; offset?: number; from?: string; to?: string };
};
```

- `defaultValue`：来源列为空/缺失时使用；类型必须匹配声明转换（`number` → 有限 number，`boolean` → boolean，其余 → 非空字符串；`date` 还必须可解析）。必填属性因此可以由默认值满足。
- `lookup`：受控查找表，`from` 唯一、非空、≤512 字符；`to` 必须能被该转换接受。**在基础转换之后应用**，查找键是转换后值的 `String()` 形式。未命中时：有 `defaultValue` 用默认值，否则该行产生 `LOOKUP_UNMATCHED`（不静默丢弃、不静默置空）。
- `unitScale`：仅允许 `number` 字段；应用顺序为 `convert(number) → value * factor + (offset ?? 0)`。`factor` 有限、非 0、`|factor| ≤ 1e12`；`offset` 有限；`from`/`to` 只是 ≤64 字符的审计标签，**不引入单位注册表**。结果非有限时报 `INVALID_VALUE`。
- 旧 plan（无这些键）读取、预检、物化与幂等语义完全不变；前端对不含变换的计划不发送任何新增键。

### 1.2 校验与错误码（HTTP 422）

| 原因 | code |
| --- | --- |
| 未知字段键、非数组/0 或 >200 项查找表、`from` 重复/空白/超长、`to` 空白/超长、`unitScale` 形状错误、`factor`/`offset` 非法、单位标签超长 | `INVALID_MAPPING` |
| 非 `number` 字段带 `unitScale`、`defaultValue` 与转换类型不符、`lookup.to` 无法被该转换接受 | `UNSUPPORTED_MAPPING_TRANSFORM` |
| 查找未命中且无默认值（行问题） | `LOOKUP_UNMATCHED` |
| 默认值不在受控枚举集合内（行问题） | `INVALID_VALUE` |

关系属性使用完全相同的规则；关系属性转换失败仍按行阻断（原有 row issue 语义），`LOOKUP_UNMATCHED` 保留自身 code 而不是折叠成 `RELATION_VALUE_INVALID`。

### 1.3 实现位置

- 后端：`backend/src/data-mapping/validation.ts`（`validateMappingPlan` 扩展、`transformMappingValue`、行扫描与关系属性值）；`service.ts` 无需改流程，预检/物化复用同一扫描与已存 relation values。
- 前端契约与传输：`contracts/data-mapping.ts`、`services/http-data-mapping-service.ts`（严格读回同样接受/校验新增可选键）。
- UI：`features/data/DataMappingPanel.tsx` 每个字段行新增可折叠“高级变换”：默认值、查找表文本（每行 `源值=目标值`）、`number` 字段的 factor/offset 与单位标签。解析在提交时进行；解析错误以 `role=alert` 显示并禁用“保存并预检”。窄屏沿用单列布局；未使用的变换不会进入 payload。

## 2 T2.6 到期调度执行

### 2.1 槽位与稳定 requestId

`GET /api/data/integration/schedules` 的每项新增：

- `slot`：当前到期槽位。有过成功运行时为 `lastSuccessAt + intervalMinutes`（即使已过期也保持不变，直到下一次成功推进）；从未成功时使用按间隔对齐的时钟槽位（`floor(now / interval) * interval`）。
- `dueAt`：仅在 `due=true` 时等于 `slot`，否则为 `null`。
- `requestId`：`canonicalDigest([datasetId, slot])` 格式化为 UUID v4 形状的确定性标识；同一槽位重复计算完全相同，不同槽位不同。

### 2.2 触发契约

`POST /api/data/integration/schedules/run`

```json
{ "datasetId": "<64 hex>", "expectedDueAt": "2026-11-05T12:00:00.000Z" }
```

- `expectedDueAt` 可选；服务端始终重新计算当前槽位。
- 已存在该槽位的运行 → 直接返回同一运行（重试安全，即使成功运行已推进了下一个槽位）。
- `schedule.enabled !== true` → 409 `SCHEDULE_DISABLED`。
- `expectedDueAt` 与当前槽位不一致且该槽位没有运行 → 409 `SCHEDULE_SLOT_STALE`（不执行）。
- 未到期 → 409 `SCHEDULE_NOT_DUE`。
- 到期 → 以稳定 `requestId` 调用既有幂等 `startRun`（`kind='sync'`，`revision=当前数据集 revision`）；重复触发同一槽位只产生一个运行。
- 未新增查询参数；宿主 `data-api-host.mjs` 白名单新增该 POST 路由并补宿主测试。

### 2.3 外部 cron 契约

1. `GET /schedules`；
2. 对 `due: true` 的项 `POST /schedules/run`，带上 `{datasetId, expectedDueAt: item.dueAt}`；
3. 网络错误/超时可原样重试；`SCHEDULE_SLOT_STALE` 或 `SCHEDULE_NOT_DUE` 时重新读取列表；
4. 同一槽位最多一个运行，运行成功后下一次成功时间推进到下一槽位。

## 3 验证（真实运行）

```text
npm run typecheck --prefix backend            # 0 error
npm test --prefix backend                     # 395 tests / 378 pass / 17 fail（全部为既有环境守卫，见下）
npx tsx --test tests/data-mapping-validation.test.ts tests/data-mapping-service.test.ts
                                              # 26 / 26 pass
npx tsx --test tests/data-schedules.test.ts   # 3 tests；无 opt-in 时 1 个守卫失败（预期）
METAONTOOS_ACCEPTANCE_MUTATIONS=true npx tsx --test tests/data-schedules.test.ts
                                              # 3 / 3 pass（真实库）
METAONTOOS_ACCEPTANCE_MUTATIONS=true npx tsx --test tests/data-integration-schedule.test.ts
                                              # 1 / 1 pass（真实库）
npm run typecheck --prefix frontend           # 0 error
node --test frontend/packages/workbench/tests/*.test.mjs   # 570 / 570 pass
npm run build --prefix frontend               # 通过
npm run typecheck --prefix integrations/dsh-workbench      # 0 error
node --test integrations/dsh-workbench/test/*.test.mjs     # 570 tests / 569 pass / 1 skip / 0 fail
```

真实库用例使用既有一次性工作区守卫：插入独立 source/dataset/基线成功运行，使用无副作用 runtime 证明“同槽只建一个运行、异槽建新运行、未到期/停用拒绝”；结束后清理该工作区所有记录。

`npm test` 的 17 个失败均为仓库既有守卫（`Disposable-workspace mutation opt-in required` / Dedicated database），与本次改动无关；本轮新增的非守卫用例全部通过。

## 4 边界与未验证

- 单位换算只是显式 `factor` / `offset` 与审计标签，**不是单位注册表**，不做单位推导或换算合法性互认。
- 查找表按基础转换后的字符串精确匹配；不做大小写折叠、正则或表达式。
- 调度器本身仍是外部 cron；本轮只提供可被 cron 调用的幂等契约，未接入内置 R6 执行器。
- 调度触发只支持 `sync`，只读取数据集中已声明的 `schedule`；工作区级并发/限流仍由既有 `startRun` 约束。
- 运行是否成功由既有执行器决定；失败不会推进 `lastSuccessAt`，下一次触发仍指向同一槽位。
- **CI 仍处于 GitHub Actions 账单停摆**：本轮只做本地验证，push + PR 后不重跑 CI；恢复账单后需重跑 main CI。
