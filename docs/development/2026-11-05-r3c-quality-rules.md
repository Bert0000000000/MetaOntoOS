# R3c 数据质量规则（T3.1，payload 版，无迁移）

日期：2026-11-05
分支：`feat/r3c-quality-rules`（基线 `main` = `eb29330d`）
范围：T3.1 质量规则引擎的规则模型、评估、复检、同步门禁与工作台最小 UI。
本文记录真实实现、实际运行输出与仍然存在的边界；未验证的内容不作为生产就绪证据。

## 1 本轮决策

- **不加迁移。** 规则、策略与最近一次评估结果存 `integration_datasets.payload`（`qualityRules` / `qualityPolicy` / `qualityCheck`），与 `schedule` / `incremental` / `contract` 同一模式。独立的 `quality_rule` / `quality_run` / `quality_result` / `quality_issue` 表留到 CI 恢复后的 R3d。
- **只读业务数据。** 评估只读取当前可用运行已提交的行，只写数据集的 `qualityCheck`；不修改任何业务事实、来源或运行记录。
- **未评估 ≠ 通过。** 数据集从未评估时列表/详情返回 `qualityCheck:null`；只有显式评估通过才是 `passed`；失败必须给出计数与行/字段定位。没有启用的规则时评估直接 `QUALITY_RULES_EMPTY`，不把空规则报告为通过。
- **不提供调用方 SQL/表达式。** 规则类型固定为 `missing` / `duplicate` / `format` / `range` / `unique` / `reference`。`format` 的 `regex` 是受服务端白名单约束的有界参数，不是通用表达式语言。
- **旧数据集完全跳过。** 没有 `qualityRules` / `qualityPolicy` 的数据集按空规则与 `off` 处理；同步行为与上一版本一致。

## 2 规则模型（M1）

`PUT /api/data/integration/datasets/:id`（以及创建）接受可选：

```json
{
  "qualityRules": [
    {
      "id": "rule_missing1",
      "name": "日期必填",
      "type": "missing",
      "columnIds": ["/note"],
      "severity": "error",
      "enabled": true,
      "params": {}
    }
  ],
  "qualityPolicy": "off"
}
```

- 最多 50 条；`id` 形如 `rule_[a-z0-9]{4,32}` 且唯一；名称 1–120 字符、不得有首尾空白；列 1–8 个且不重复。
- 列标识使用**契约列 id**：HTTP 数据集为 JSON Pointer（如 `/payment/amount`），PostgreSQL 数据集为列名（如 `amount`）。
- 按类型严格校验参数，未知键拒绝：
  - `missing` / `duplicate` / `unique`：`{}`；
  - `format`：`{kind:'date'|'number'|'regex'}`；`regex` 另带 `pattern`（1–200 字符），拒绝嵌套量词、量化分组内含量词/分支、连续量词、反向引用、lookbehind 等回溯风险写法；
  - `range`：`{kind:'number',min?,max?}`（闭区间，至少一个边界）或 `{kind:'date',from?,to?}`（至少一个边界，ISO 日期/时间）；
  - `reference`：`{datasetId,columnIds}`，目标列与本数据集列**按顺序一一对应**。
- 保存时校验列存在、范围列类型兼容（PG 数字/日期类型；HTTP 的 `unknown` 类型允许两种），并校验引用目标存在、启用且目标列存在。引用目标不可用时返回 `QUALITY_REFERENCE_UNAVAILABLE`，不会静默跳过。
- `block` 策略要求至少一条启用规则，否则返回 `QUALITY_RULES_REQUIRED`，避免门禁永远无法评估。
- 保存不会丢弃规则：传入即校验，未传入时保留旧配置（服务端 `qualityRules` / `qualityPolicy` 始终写入数据集 payload，便于读写一致）。

### 唯一与重复的明确差异

两者使用相同的列组合比较，空值（空串或仅空白）都跳过（交给 `missing` 规则）：

- `unique`：报告重复组中的**每一行**（唯一性约束视角）；
- `duplicate`：只报告**首次出现之后的额外行**，消息带首次出现行号（去重视角）。

两种规则的行/字段定位与计数均有单测覆盖。

## 3 评估与复检（M2）

`POST /api/data/integration/datasets/:id/quality-checks`，请求 `{revision}`（CAS）：

```json
{
  "status": "failed",
  "evaluatedAt": "2026-11-05T00:00:00.000Z",
  "runId": "…",
  "scope": "all-committed-rows",
  "rowCount": 4,
  "structureVersion": 1,
  "ruleVersion": "<sha256 of rules>",
  "ruleCount": 2,
  "issueCount": 7,
  "truncated": false,
  "rules": [
    {"ruleId": "rule_missing1", "status": "failed", "checked": 4, "issueCount": 1,
     "issues": [{"row": 2, "columnIds": ["/note"], "message": "必填列为空。"}]}
  ],
  "comparison": {"resolved": 1, "remains": 1, "new": 0, "partial": false},
  "datasetRevision": 5
}
```

- **固定策略：** 读取当前可用版本（copy → `current_run_id`，live → `last_query_run_id`）的**全部已提交行**，上限沿用运行上限 2000 行；只接受完整成功的运行（否则 `QUALITY_RUN_REQUIRED` / `QUALITY_RUN_UNAVAILABLE`）。增量运行按 base-run 链读取物化版本。
- 规则列必须存在于被评估运行的字段投影中；结构在保存后尚未重新同步时返回 `QUALITY_RUN_STRUCTURE_MISMATCH`，不会跳过该规则。
- 严重级别：`error` 问题使整体 `failed`；`warning` 问题只让规则状态为 `warning`，不影响整体通过，但问题仍被计数与展示。
- 问题只包含行号、契约列 id 与固定文案，**不回显单元格原值**（避免字段掩码数据通过质量结果泄漏）。
- 存储上限：单次最多保留 100 条问题定位（`QUALITY_ISSUE_LIMIT`），`issueCount` 始终为完整计数，`truncated` 明确表示有截断；若整个结果仍超过 50 KiB，则清空问题样本并保留计数，仍超限则 `QUALITY_CHECK_TOO_LARGE` 拒绝保存。
- 复检：再次调用会重新评估并覆盖 `qualityCheck`，按 `ruleId + row + columnIds` 与上次比较，返回 `resolved` / `remains` / `new`；任一次被截断时 `partial:true`。
- 评估推进数据集修订号（CAS），避免与并发保存互相覆盖。`qualityCheck.ruleVersion` / `structureVersion` 与当前规则、契约版本不一致时，列表/详情摘要标记 `stale:true`。
- `GET /api/data/integration/datasets/:id/quality-checks` 返回保存的完整评估（含问题样本）；没有评估时返回 404 `QUALITY_CHECK_NOT_FOUND`。
- `GET /datasets` / `GET /datasets/:id` 只返回 `qualityRules`、`qualityPolicy` 与不含问题的 `qualityCheck` 摘要；从未评估时为 `qualityCheck:null`。

### 同步门禁

- 仅对 `sync` 生效；`qualityPolicy` 默认 `off`，`warn` 不阻断。
- `block` 时，在创建运行前检查最近一次评估：
  - 无评估、规则版本或结构版本已变化 → 409 `QUALITY_NOT_EVALUATED`；
  - 最近一次评估 `failed` → 409 `QUALITY_GATE_FAILED`。
- 门禁检查的是**最近一次已提交版本**；新同步取回的新数据仍需再次评估。这是同步前门禁的固有边界，已在 UI 与文档写明。
- 幂等重试：相同 `requestId` 的既有运行直接返回，不重复做门禁判断。

## 4 工作台（M3）

- 数据集详情新增「数据质量」区块：
  - 最近评估状态（通过/未通过/未评估）、问题数、截断提示、评估时间、`stale` 提示；
  - 规则列表（类型、严重级别、启用/停用、列名），可启停或删除规则；
  - 新增规则编辑器：类型、名称、列、严重级别、格式（日期/数字/正则）、范围（数字/日期）、引用目标数据集与目标列；保存走 `PUT /datasets/:id`，不使用任意 SQL/表达式；
  - 运行/重新评估、问题定位前 20 条、复检差异；错误码可见（如 `QUALITY_GATE_FAILED`）。
- 质量策略（off/warn/block）可在 HTTP 与 PostgreSQL 数据集编辑弹窗中设置；编辑保存会保留现有规则。
- 窄屏复用现有 `moo-data-*` 布局类；本轮未做浏览器走查。

## 5 主要文件

| 文件 | 内容 |
| --- | --- |
| `backend/src/data/dataset-quality.ts` | 规则参数校验、正则白名单、列/类型校验、纯评估、截断、复检比较、摘要 |
| `backend/src/data/http-domain.ts` | `qualityRules` / `qualityPolicy` 进入数据集请求校验 |
| `backend/src/data/integration-records.ts` | payload 类型、列表/详情摘要（去问题）、`qualityCheck:null` |
| `backend/src/data/integration-repository.ts` | 保存时规则/引用目标校验，评估读取运行链、CAS 写回、50 KiB 上限 |
| `backend/src/data/integration-runs.ts` | `block` 同步门禁（`QUALITY_NOT_EVALUATED` / `QUALITY_GATE_FAILED`） |
| `backend/src/data/integration-service.ts` / `integration-controller.ts` | `POST/GET /datasets/:id/quality-checks` |
| `frontend/.../contracts/data-integration.ts` | 规则、检查、摘要类型与服务方法 |
| `frontend/.../services/http-data-integration-service.ts` | 严格响应校验与两个质量接口 |
| `frontend/.../features/data/DataQualityPanel.tsx` | 工作台质量区块与规则编辑 |
| `frontend/.../features/data/DataDatasetCreator.tsx` / `DataPostgresDatasetCreator.tsx` | 质量策略设置 |
| `integrations/dsh-workbench/src/data-api-host.mjs` | 宿主白名单 `GET/POST .../quality-checks` |

## 6 验证（真实运行，2026-11-05）

- `npm run typecheck --prefix backend`：0 error。
- `npx tsx --test tests/data-quality-domain.test.ts`：**10/10**（规则参数、列/类型、正则白名单、缺失、unique vs duplicate、格式/范围、引用、截断、复检、摘要）。
- `METAONTOOS_ACCEPTANCE_MUTATIONS=true npx tsx --test tests/data-quality-domain.test.ts tests/data-integration-repository.test.ts`：**27/27**（真库 repository 回归 + 新增规则单测）。
- `METAONTOOS_ACCEPTANCE_MUTATIONS=true npx tsx --test tests/data-integration-quality.test.ts`：**7/7**（真库：保存校验/引用目标、评估定位、数据变化后的复检差异、150 条问题截断、block 门禁与重新评估放行、无质量配置数据集行为不变）。
- `npm test --prefix backend`：**420 tests / 403 pass / 17 fail**；17 个失败全部是既有 `METAONTOOS_ACCEPTANCE_MUTATIONS` / 专用验收库环境守卫（AI、账号、识别链路），与本轮改动无关。
- `npm run typecheck --prefix frontend`：0 error。
- `node --test frontend/packages/workbench/tests/*.test.mjs`：**587/587**（新增 5 个质量 UI 用例）。
- `npm run build --prefix frontend`：通过。
- `npm run typecheck --prefix integrations/dsh-workbench`：0 error。
- `node --test integrations/dsh-workbench/test/*.test.mjs`：**571 tests / 570 pass / 1 skip / 0 fail**（新增质量路由放行/拒绝覆盖）。
- 未执行 `dev:restart`；新路由未在固定 3104 实例上直播验证；未做浏览器走查；CI 未运行（GitHub Actions 账单停摆）。

## 7 边界与后续

- **payload 版，无独立 `quality_run` / `quality_result` / `quality_issue` 表。** 规则与最近一次结果不能跨数据集查询，历史只保留最近一次；`qualityCheck` ≤50 KiB，问题样本最多 100 条。R3d 在迁移可用后建独立表与完整运行历史。
- **无调度自动评估。** 目前只能显式 `POST .../quality-checks`；到期调度只触发同步。R3d/R6 可把评估接入运行完成事件或调度。
- **门禁覆盖上一可用版本。** 新同步取回的数据在评估前不会被阻断；需要“先评估新数据再发布”的语义需等运行完成后的质量阶段（R3d）。
- **引用完整性只支持同工作区、当前结构存在的目标列**；目标必须启用并有完整可用版本。跨工作区/跨租户引用不支持。
- **正则白名单是保守启发式**，会拒绝一些本身安全的复杂表达式；这是有意的安全取舍。值超过 256 字符时不执行正则匹配，直接计为格式问题。
- **警告级别不影响整体通过**，只影响规则状态与问题计数；如需“警告也阻断”，用 `error`。
- HTTP 数据集的列类型为 `unknown`，范围规则的类型兼容性只能在 PostgreSQL 数据集上真正约束。
- **CI 仍因 GitHub Actions 账单停摆未运行**；本轮只做本地验证，push + PR 即止。生产未发布新 main。
