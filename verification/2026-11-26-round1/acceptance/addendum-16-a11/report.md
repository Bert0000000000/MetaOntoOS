STATUS: DONE

# Addendum 16 — A11 单独复核：字段掩码 PASS，对象级 allow/deny 仍不能判 PASS

- 时间：2026-11-26T10:10+08:00
- 运行态：`d879b6d833431d2fe06b7ce746d95ed4093a7b88`（currentRevision = runningRevision；3103/3104 healthy）
- 触发：lead m03407 要求单独判断 A11 能否 PASS。
- 边界：只读复核；只写 `acceptance/**`；未改产品代码、未提交、未重启。

## A11 判据

> A11 权限：字段级掩码与对象级授权由后端 evaluateAccess 生效，绕过 UI 直接调 API 仍被拒绝。

## 逐项判断

| 子项 | 判定 | 证据 |
| --- | --- | --- |
| 字段级掩码（直接 API） | **PASS** | `c8-field-mask/result.json` @d879b6d8：第二身份 data read + hiddenFields=[`property-poc-material-name`]；直调 `/metaontoos-platform/data-api/services/32ce…/invoke` → 200/2 行/7 列，name 省略、code 可见；未批准 consumer → 403 `CONSUMER_NOT_APPROVED`；非输出列过滤 → 422 `SERVICE_UNKNOWN_COLUMN`。字段判定在 `platform-authority.ts:25-26` 调 `evaluateAccess` 并比对 `hiddenFields`。 |
| 资源级拒绝（直接 API） | **PASS** | `c8-object-denial/result.json`：无 ontology 授权的第二身份直调真实对象与不存在对象均 403 `FORBIDDEN` 同文案；catalog 403；合法路径参数整体 403；`sameDenial=true`、`noExistenceLeak=true`。 |
| 对象级 allow/deny | **不能 PASS** | 该 403 身份**没有 ontology 授权**，被拒的是资源/动作（`ontology:read`），不是“同一权限下对象 A 允许、对象 B 拒绝”。`platform-authority.ts:23-26` 的 requirements 固定为 `['ontology','read']`/`['data','read']`，不传 objectId/ownerId；`platformAuthorizer` 还要求 `decision.scope==='all'`，`recordScope:'own'` 直接 fail closed（单测 `backend/tests/ontology-kernel-platform-authority.test.ts:20-23`）。因此当前代码没有“按对象”的 allow/deny 路径。 |
| 绕过 UI | **PASS（已有）** | 字段掩码与对象拒绝均通过浏览器 cookie 直调 `/metaontoos-platform/...`，不经业务 UI。 |

## 结论

**A11 不能 PASS，保持 PARTIAL。** 字段掩码和“无权限即拒绝”已运行态通过，但“对象级授权”目前只证明到资源/动作级：真实对象与假对象同 403，是因为身份缺 `ontology:read`，不是逐对象判定。统计不变：**36 PASS / 17 PARTIAL / 0 BLOCKED / 0 FAIL**，无 blocking finding；总体验收仍不通过。

## 最小可执行缺口

要形成可执行的对象级 allow/deny 正反例，至少需要：

1. **身份**：成员 A 具有 `ontology:read`（以及读取对象所需的 `data:read`），授权的 `recordScope` 为 `own` 或对象级策略；另有一个对象属于成员 A。
2. **记录**：两个已发布/物化对象 X、Y，X 归 A 所有，Y 归其他主体；或提供等价的 per-object policy 绑定。
3. **路径**：A 直调 `GET /metaontoos-platform/semantic-data-api/objects/<X>` → 200（字段按掩码过滤）；直调 `<Y>` → 403 `FORBIDDEN`；再用无 `ontology:read` 的身份直调 X/Y，二者均应 403 且响应不可区分。
4. **产品前提**：当前 `platformAuthorizer` 不接收 objectId/ownerId，且 `scope==='own'` 一律拒绝（单测明确 “own scopes fail closed”）；要跑通上述用例，必须先把对象 owner/对象标识传入 `evaluateAccess` 并允许对象级 scope，或实现等价对象级策略。这不是本轮只读验收能补的测试数据缺口。

## 证据

- `c8-field-mask/result.json`、`c8-field-mask/acc023-d879.log`
- `c8-object-denial/result.json`
- `backend/src/ontology-kernel/platform-authority.ts:16-31`
- `backend/tests/ontology-kernel-platform-authority.test.ts:20-23`
- `backend/src/shared/domain.ts:74-80`（`recordScope`/`ownerId` 分支）
- 历史：`v1-semantic-config/report.md` B2、`acceptance/coverage.json` A11、`findings.json` ACC-009
- 独立测试：`npx tsx --test --test-concurrency=1 tests/ontology-kernel-platform-authority.test.ts tests/shared-domain.test.ts`（backend）→ 13 tests / 13 pass / 0 fail / EXIT 0，含 “own scopes fail closed; hidden fields and expired sessions cannot be read”。
