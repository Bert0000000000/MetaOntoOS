# 发布后线上回归工具（2026-12-15）

本目录是「本体全生命周期」线上回归的可复跑工具。**默认只读**：用真实账号登录后只发 GET 读回；可选的写入冒烟由独立脚本 + 显式 `--mutations` 才启用，只创建本轮唯一命名的 `ot-review-...` 测试类型，不删除、不触碰已有业务类型。

无第三方依赖，Node ≥ 24（内置 `fetch`、`AbortSignal.timeout`、`getSetCookie`），ESM。

## 文件

| 文件 | 作用 |
| --- | --- |
| `verify-online.mjs` | 发布后只读回归：release revision、active 模型不变量、semantic active 类型可读、平台记录 API 跨类型可达。逐项断言并输出机器可读 JSON + 退出码。 |
| `lifecycle-smoke.mjs` | 可选的写入生命周期冒烟。**不带 `--mutations` 时只做只读预检，不写任何模型/记录**；带 `--mutations` 时只创建 `ot-review-<runId>-a/-b` 并验证 draft → check → publish → active 读回 → 新版本/新增属性 → 平台记录创建/更新/历史 → 跨类型记录。失败即停并把证据落盘，绝不删除。 |
| `evidence/readonly-3fffd750-20261215.json` | 对当前线上 `3fffd750…` 的只读回归结果（exit 1，准确捕获旧混合类型缺陷）。 |
| `evidence/lifecycle-preflight-3fffd750-20261215.json` | 对当前线上 `3fffd750…` 的 `lifecycle-smoke.mjs` 只读预检结果（exit 0，未产生任何写入）。 |

## 凭据与目标

- **凭据优先级**：环境变量 `METAONTOOS_QA_EMAIL` + `METAONTOOS_QA_PASSWORD`（两者同时提供）→ 否则读 `--credentials=<path>` / `METAONTOOS_QA_CREDENTIALS` → 默认仓库本地 `.local/prod-admin.json`（已在 `.gitignore`，格式 `{ "email": "...", "password": "..." }`，兼容 UTF-8 BOM）。
- **绝不打印/落盘凭据**：不把 password、session cookie、token、Authorization 写入 stdout/JSON 证据/README；输出前还会把密码从序列化结果中二次替换为 `[REDACTED]`。凭据文件本身不进入仓库、不进入本目录。
- **origin**：`--origin=<url>` 或 `METAONTOOS_QA_ORIGIN`，默认 `https://192.144.136.178`。只接受裸 `scheme://host[:port]`（无路径/查询/凭据）；非 loopback 必须使用 `https`。默认走系统 TLS 信任链（不再使用 `NODE_TLS_REJECT_UNAUTHORIZED=0` 或 `--ignore-certificate-errors`）。
- **登录**：`POST /metaontoos-platform/auth/login`（带同源 `Origin`），取 `Set-Cookie` 中的会话，再 `GET /metaontoos-platform/auth/session` 验证同一账号；之后带 `x-metaontoos-account-match` 请求头。每次运行只登录一次，不重试；登录限流为 8 次/分钟/账号，短时间重复运行可能返回 429。脚本不调用 logout（会话自然过期），不输出 cookie。

## 1) `verify-online.mjs` — 只读回归

### 运行

```powershell
# 发布后常用：期望版本来自环境变量或 --expected-revision
node verification/prod-lifecycle-20261215/verify-online.mjs `
  --expected-revision=3fffd7503f018bd215780ba68e90f397e4c9a372 `
  --output=verification/prod-lifecycle-20261215/evidence/readonly-3fffd750-20261215.json
```

```bash
EXPECTED_REVISION=<40-hex-sha> node verification/prod-lifecycle-20261215/verify-online.mjs \
  --output=verification/prod-lifecycle-20261215/evidence/readonly-<shortsha>.json
```

可用参数：

| 参数 | 环境变量 | 说明 |
| --- | --- | --- |
| `--expected-revision=<sha>` | `EXPECTED_REVISION` | **必填**，完整 40 位小写 hex 提交 SHA；与 `/_metaontoos/release.json` 的 `revision` 精确比较 |
| `--origin=<url>` | `METAONTOOS_QA_ORIGIN` | 默认 `https://192.144.136.178` |
| `--output=<path>` | — | 另写机器可读 JSON 证据（自动建父目录）；stdout 同时输出同一 JSON |
| `--credentials=<path>` | `METAONTOOS_QA_CREDENTIALS` | 默认 `.local/prod-admin.json`；若 `METAONTOOS_QA_EMAIL/PASSWORD` 同时设置则优先环境变量 |
| `--page-size=<1..50>` | — | 模型目录分页大小，默认 50；设小值可强制联合测试翻页（例如 `--page-size=3`） |
| `--timeout-ms=<1000..120000>` | — | 单请求超时，默认 25000 |
| `--help`, `-h` | — | 用法 |

### 退出码

| 退出码 | 含义 |
| --- | --- |
| `0` | 四项检查全部通过 |
| `1` | 至少一项断言失败（见 `summary.failedChecks` / `summary.defects`） |
| `2` | 参数错误、凭据/登录失败、网络/未预期错误（`fatal.stage` 指明阶段） |

stdout 只有一个 JSON 文档（可直接 `ConvertFrom-Json` / `jq`）。`--output` 写相同内容。

### 检查项（`checks[].id`）

1. **`release-revision`**
   - 匿名 `GET /_metaontoos/release.json` → 必须 200、JSON、`revision === expectedRevision`。
   - 证据：`observedRevision`、`expectedRevision`、`httpStatus`、`issue`（`RELEASE_REVISION_MISMATCH` / `RELEASE_REVISION_MISSING_OR_INVALID`）。
2. **`models-active-invariant`**（修复后的不变量）
   - `GET /ontology-kernel-api/models?page=1&pageSize=<pageSize>` → 按 `pagination.totalPages` 逐页请求到最后一页（`page=2..totalPages`，上限 200 页），汇总所有 `items`。
   - 断言：每页 200；汇总条数 == `pagination.total`；去重后的 `modelId@version#revision` 数 == total；页面无重复/无效项；分页完整。
   - 对目录中每个 `active === true` 的条目调用 `GET /models/active?typeId=<modelId>`，**必须**：
     - HTTP 200；
     - `status === 'published'`；
     - `definition.modelId === typeId` 且 `definition.version === directory version`；
     - `definition.objectTypes` **恰好 1 个**且 `objectTypes[0].id === typeId`（`OBJECT_TYPES_NOT_SINGLE_SELF` 即旧混合类型缺陷）。
   - 每个 active 类型的结果在 `details.activeChecks[]`（`httpStatus`、`objectTypeIds`、`objectTypeCount`、`issues`、`serverMessage` 等）。
3. **`semantic-active-types`**
   - `GET /semantic-data-api/catalog` → 取所有 `active === true` 的模型 → 枚举其全部 `objectTypes`（按 `typeId` 去重）。
   - **catalog 契约只保证 `objectTypes[].id`（另有 `propertyCount`），不输出 `name`**；因此只要求 catalog type id 非空，名称**不**从 catalog 读取/判失败。
   - 对每个 active 模型额外读取 `GET /ontology-kernel-api/models/{modelId}/versions/{version}`，断言 `definition.objectTypes` 中每个类型（含 `objectTypes[0]`）的 `name` 为非空字符串，并校验 definition 的 `modelId/version` 与 catalog 一致、catalog 的 type id 存在于 definition（结果在 `details.modelChecks[]`）。
   - 每个对象类型：
     - `GET /semantic-data-api/objects?typeId=<typeId>` → 必须 200、`items` 为数组、`pagination.total` 为非负整数（空数据 `total=0` 合法，且要求 `items.length===0`）；502/404 等非 200 即失败（`OBJECTS_HTTP_<status>`）；
     - `GET /semantic-data-api/table?typeId=<typeId>` → 必须 200、`rows`/`columns` 为数组、`total` 为非负整数（空数据 `total=0`、`rows.length===0` 合法）；502/404 等即失败（`TABLE_HTTP_<status>`）。
   - 每个类型的 `definitionName`（来自 definition）、两项 HTTP 状态、`total`、`rowCount`、`modelVersion` 在 `details.types[]`；definition 名称缺失记为 `DEFINITION_OBJECT_TYPE_NAME_MISSING`，catalog type 不在 definition 记为 `CATALOG_TYPE_NOT_IN_DEFINITION`，活动模型定义读取失败记为 `semantic-model:<modelId>:MODEL_DETAIL_HTTP_<status>` 等。
4. **`platform-records-readable`**
   - 候选类型 = 检查 3 枚举到的全部 active 对象类型。
   - 每个类型：若 `/objects?typeId=` 返回了首个对象，则 `GET /data-api/records/<typeId>/<objectId>` 读既有对象（200 且 `objectId` 一致即可达）；否则用固定不存在探测 ID `qa-read-probe-absent-0001` 读（**404 且 `code === 'PLATFORM_RECORD_NOT_FOUND'` 视为接口可达，不算失败**）。
   - 其他状态/错误 code 均不可达并列入 `issues`。**达到至少 2 个不同 active 类型可达即通过**。逐类型结果在 `details.probes[]`（`probeKind: existing-object|missing-object`、`httpStatus`、`reachable`、`result`、`errorCode`）。

### 结果 JSON 结构（摘要）

```jsonc
{
  "tool": "verify-online", "version": "1.0.0", "mode": "read-only",
  "startedAt": "…", "finishedAt": "…", "durationMs": 3719,
  "origin": "https://192.144.136.178",
  "expectedRevision": "<40hex>", "observedRevision": "<40hex>",
  "ok": false, "exitCode": 1, "credentialsSource": "file",
  "auth": { "ok": true, "httpStatus": 200, "sessionVerified": true, "sessionHttpStatus": 200, "accountId": "<uuid>", "expiresAt": "…" },
  "summary": {
    "checkCount": 4, "passedCount": 2, "failedCount": 2,
    "failedChecks": ["models-active-invariant", "semantic-active-types"],
    "defectCount": 5, "defects": ["active:ot-acc-retest1212:HTTP_502", "semantic-type:engine_4e6ca42c…:OBJECTS_HTTP_502", "…"]
  },
  "checks": [ { "id": "release-revision", "title": "…", "passed": true, "details": {…} }, … ],
  "requests": [ { "label": "models:page:1", "method": "GET", "path": "/metaontoos-platform/…", "status": 200, "bytes": 965, "durationMs": 120 } ],
  "fatal": null
}
```

证据 JSON **不含**任何 cookie、密码、token、Authorization 头；`requests[]` 只记录方法、路径（含普通查询参数）、状态、字节数、耗时。`auth` 只保留非敏感状态（`accountId` 为账号 UUID，不是凭据）。

## 2) 当前线上 `3fffd750` 的实测基线（2026-12-15 00:10 +08:00）

命令（`--page-size=3` 强制翻 4 页，验证翻页逻辑；默认 50 也可以）：

```powershell
node verification/prod-lifecycle-20261215/verify-online.mjs `
  --expected-revision=3fffd7503f018bd215780ba68e90f397e4c9a372 `
  --page-size=3 `
  --output=verification/prod-lifecycle-20261215/evidence/readonly-3fffd750-20261215.json
```

结果：**exit 1，`ok=false`，2/4 检查通过**（`summary.passedCount=2, failedCount=2, defectCount=5`）。

| 检查 | 结果 | 线上细节 |
| --- | --- | --- |
| `release-revision` | PASS | `release.json` 200；observed=`3fffd7503f018bd215780ba68e90f397e4c9a372` = expected |
| `models-active-invariant` | **FAIL** | 分页 `total=11, totalPages=4, collected=11, unique=11`（page-size=3 生效）。active 3 项：`ot-acc-retest1212` → **HTTP 502**「本体数据服务返回的不是对象类型版本。」（`active:ot-acc-retest1212:HTTP_502`）；`ot-accept-20261211214052-a` → 200 单类型通过；`ot-demo-0001` → 200 单类型通过 |
| `semantic-active-types` | **FAIL** | active 模型 3 个、对象类型 5 个。**名称经 definition 读回全部非空**（`modelChecks` 3/3 通过：验收设备台账 1212 / 设备 / 位置 / 验收工单-20261211-214052 / 演示设备台账；catalog 的 `objectTypes[]` 仅有 `id`/`propertyCount`，不要求其带 name）。`ot-acc-retest1212` 的 active 模型定义包含 3 个 objectTypes（自身 + `engine_4e6ca42c…`、`engine_b7433fc8…` 两个候选引擎类型），其中 2 个 `engine_*` 的 `/objects?typeId=` 与 `/table?typeId=` 全部 **HTTP 502**「本体数据服务响应无效。」；3 个主类型接口 200（`ot-acc-retest1212` objects total=0、table total=0；`ot-accept-20261211214052-a` 0/0；`ot-demo-0001` 6/6） |
| `platform-records-readable` | PASS | 5 个 active 类型全部可达：`ot-demo-0001` 用既有对象 `DEV-ACC-b` → 200 revision 2；其余 4 个用缺失对象探测 → 404 + `PLATFORM_RECORD_NOT_FOUND`（含两个 `engine_*` 类型） |

这准确报告了旧混合类型缺陷（`ot-acc-retest1212` active 读取 502 + 非单类型；其 `engine_*` 子类型语义读取 502）；`release`、definition 名称与平台记录可达性通过。**修复并发布到包含不变量的 revision 后应变为 exit 0；不要为了让它变绿而删减断言。**

## 3) `lifecycle-smoke.mjs` — 可选写入冒烟（**本次只写了脚本 + 只做只读预检，未对生产执行 `--mutations`**）

### 安全闸门

- **必须显式 `--mutations`** 才写；不带时脚本只做只读预检（`mode: "read-only-preflight"`、`mutated: false`、exit 0），只发 release 匿名 GET、登录 POST、目录/active 等只读 GET，**不创建任何类型或记录**。
- `--mutations` 必须同时给出 `--expected-revision`（或 `EXPECTED_REVISION`）；先核对 `release.json` 与该 SHA 相等，否则在登录前就停（exit 1）。
- 命名空间唯一：默认 `runId = UTC 时间戳 + 2 字节随机 hex`，可用 `--run-id=<id>` 指定（4..31 位 `[a-z0-9-]`）；只创建 `ot-review-<runId>-a`、`ot-review-<runId>-b` 两个类型，记录对象 ID 为 `review-rec-<runId>-a/-b`。预检会翻完模型目录并确认这些命名不存在；有碰撞则在任何写入前退出（exit 1）。
- 所有写入前先写证据文件（`--mutations` 默认 `evidence/lifecycle-<runId>.json`）；每完成一个步骤都立即重写。失败立即停止后续写入步骤，证据保留 `steps[]`（含失败步骤细节）与 `fatal.step`。**不做任何删除或回滚**（当前内核无删除命令）；运行后资源会保留在线上，名称见证据 `target`。

### 运行

```powershell
# 1) 先做只读预检（安全）
node verification/prod-lifecycle-20261215/lifecycle-smoke.mjs `
  --expected-revision=3fffd7503f018bd215780ba68e90f397e4c9a372

# 2) 仅在明确授权后执行写入冒烟（会创建永久测试数据；先与负责人确认）
node verification/prod-lifecycle-20261215/lifecycle-smoke.mjs --mutations `
  --expected-revision=<目标发布SHA> `
  --run-id=<本次唯一标识> `
  --output=verification/prod-lifecycle-20261215/evidence/lifecycle-<runId>.json
```

参数：`--mutations`、`--expected-revision`、`--run-id`、`--origin`、`--output`、`--credentials`、`--timeout-ms`、`--help`。退出码同上（0 成功/预检通过，1 断言失败，2 参数/登录/证据写入等致命错误；安全预检失败按步骤失败 exit 1 且无写入）。

### `--mutations` 步骤序列与断言（代码已实现，**未在生产执行过写入**）

1. `preflight-release`：`release.json` 200 且 revision 与 expected 相等（不匹配在登录前退出）。
2. `preflight-directory-collision`：翻完 `/models?pageSize=50`，汇总所有 `modelId`，确认两个 `ot-review-<runId>-*` 不存在且分页完整。
3. `type-a-1.0-save-draft`：`POST /ontology-kernel-api/commands` `kind=saveModel`，payload 为单对象类型 `ot-review-<runId>-a`（`objectTypes[0].id===modelId`，属性 `reviewCode` string）、`relationTypes:[]`，`expectedRevision:0` → `state=committed`、`receipt.revision=1`；`GET /models/<id>/versions/1.0` 为 draft rev 1。
4. `type-a-1.0-check`：`POST /models/<id>/versions/1.0/check` `{expectedRevision:1}` → 200、`valid:true`、`issues:[]`。
5. `type-a-1.0-publish`：`publishModel`，`expectedRevision:1` → committed rev 2；`GET /models/active?typeId=<id>` → 200、published、definition.modelId/version=1.0、objectTypes 恰为自身、属性 `[reviewCode]`。
6. `type-a-1.1-save-draft`：新版本 `1.1` 草稿（在 1.0 基础上新增属性 `reviewNote`（string）与 `reviewCount`（number）），`saveModel expectedRevision:0` → committed rev 1；读回 draft rev1、属性 `[reviewCode, reviewNote, reviewCount]`。
7. `type-a-1.1-check`：`check {expectedRevision:1}` → `valid:true`、`issues:[]`。
8. `type-a-1.1-publish-and-readback`：`publishModel expectedRevision:1` → committed rev 2；`models/active?typeId=A` → 1.1/published/rev2、单对象类型自身、属性三件套；再读 1.0 仍为 published rev2、属性仅 `[reviewCode]`（不可变）。
9. `record-a-create`：`POST /data-api/records/<typeA>` `{objectId:review-rec-<runId>-a, values:{reviewCode,reviewNote:'initial',reviewCount:1}, expectedRevision:0, operationId}` → 200 committed、receipt.revision=1、record.revision=1、values 回读一致。
10. `record-a-read`：`GET /data-api/records/<typeA>/<objA>` → 200 rev1、typeId/objectId/values 一致。
11. `record-a-update`：同记录 `expectedRevision:1`、`reviewNote:'updated'`、`reviewCount:2` → committed rev2；随后 GET 读回 rev2 且 values 更新。
12. `record-a-history`：`GET /data-api/records/<typeA>/<objA>/history`（**不带 limit 参数**：当前线上实测 `?limit=20` 返回 400「查询参数无效」；不带参数 200）→ 200，`revisions` 同时包含 rev1（旧值）与 rev2（新值）。
13. `type-b-1.0-create-check-publish`：创建并发布第二个本轮类型 `ot-review-<runId>-b`（属性 `reviewLabel`），save/check/publish 与 active 读回均通过。
14. `record-b-create-and-read`：在 B 上创建/读取记录 `review-rec-<runId>-b`（rev1，values.reviewLabel）。
15. `cross-type-isolation`：B 发布后 A 的 active 仍 1.1、B 的 active 1.0；A/B 记录都可读；**A 记录可在 B 存在后继续更新**（`expectedRevision:2` → rev3 读回新值）且 B 记录仍 rev1；交叉读取 `records/<A>/<objB>` 与 `records/<B>/<objA>` 都返回 **404 `PLATFORM_RECORD_NOT_FOUND`**（类型隔离）。

> 以上写入路径是基于当前内核契约与源码实现的；**本次按“不要改生产数据”的约束未执行 `--mutations`**，只执行了只读预检（见 `evidence/lifecycle-preflight-3fffd750-20261215.json`：`mutated:false`、exit 0、无碰撞）。真正执行前请确认授权、目标 revision 和证据输出路径。
>
> 成功路径自测（非生产证据）：在本机临时 mock HTTP 服务（127.0.0.1，未入库）上，`verify-online.mjs` 4/4 检查通过 exit 0（含 `--page-size=1` 翻页 2 页），`lifecycle-smoke.mjs --mutations` 15/15 步骤通过 exit 0；仅用于验证脚本逻辑，不代表线上已通过。

## 4) 边界与未覆盖项

- `verify-online.mjs` 是**只读回归**：不做版本回滚/版本比较、退役/删除（当前无删除命令，delete 平台记录返回 501）、数据行物化（mapping run）、权限负向/审计、UI 层平台记录类型选择器（跨类型平台记录）等验收；这些仍需各自的验收/测试。
- `lifecycle-smoke.mjs` 仅验证**接口级**生命周期与 API 层跨类型记录隔离；不验证浏览器 UI、不验证删除/退役（明确不做），不验证数据物化，也不做清理（没有删除命令）。
- 平台记录历史接口对 `?limit=20` 的 400 是本次只读探到的现状；历史读取用不带参数形式（默认上限）。若未来接口修复，脚本仍兼容。
- 只读脚本会留下一个登录会话（不调用 logout）；重复运行受登录限流（8 次/分钟/账号）。请勿在短时间内循环运行。
- 证据 JSON 中 `accountId` 是账号 UUID（非凭据）；`requests[]` 不含请求体/响应体/头。`lifecycle-smoke.mjs` 证据里的 `values` 仅为本次测试记录的业务字段值（`reviewCode` 等合成值）。
- 任何运行失败都先看 `summary.failedChecks` / `fatal`；单类型 active 502 修复后，`verify-online.mjs` 应恢复 exit 0，否则请保留证据并按缺陷处理。

## 5) 2026-12-15 发布后实测补充（运行版本 `8d708cfd`）

本节记录修复真正发布后的结果，覆盖上文“尚未对生产执行写入”的旧基线：

- 只读回归：`evidence/readonly-8d708cfd-20261215.json`，**exit 0，4/4 checks，0 defect**；全部 active 类型为 canonical 单类型模型。
- 在线写入冒烟：`evidence/lifecycle-20261215a.json`，**exit 0，15/15 steps**；仅创建并保留 `ot-review-20261215a-a`（已发布 1.1）与 `ot-review-20261215a-b`（1.0）及两条记录，未修改既有业务类型。
- 迁移报告：`evidence/migration-8d708cfd.json`；修复后原混合模型成为新 1.3，设备/位置成为各自 1.0 类型。
- 浏览器补验：`ui-platform-records-20261215.mjs` → `evidence/ui-platform-records-20261215.json`（7/7 pass，平台记录列出全部 active 类型并读回既有记录）。
- 浏览器平台记录：另见 `ui-recognition-20261215.mjs` 同轮验证；最终 `evidence/ui-recognition-20261215.json` 为 **exit 0，24/24 checks pass**，使用可识别设备表副本完成上传/解析→AI 分析→新建独立本体→发布 1.0→promoted 标记/成功提示→新类型可选与落地页显示→平台记录多类型切换。自建非设备样式工作簿目前会在 AI 分析返回泛化 `ENGINE_VALIDATION`，作为后续识别引擎改进项记录在交付记录 §4.2；测试留下唯一命名验收类型/任务/草稿，不删除。

## 6) 本地固定实例复验（2026-12-15，`21210035`）

上一版仅用线上 9 个 active 类型验收，未覆盖本地 331 个 active 类型的真实规模。启动本地固定实例后复现并修正两项前端回归：① 按版本页逐页分组造成 12 个跨页重复类型（32 页 / 344 行 / 332 唯一），改为整目录 pinned 汇总后按类型分页，浏览器实测 **28 页 / 332 行 / 332 唯一 / 0 重复**；② 331 个平台记录选项只有技术 ID，改为内核目录业务名 + ID 标签（如 `制造·设备台账 0001（ot-mfg-0001）`），值仍为 `[modelId,version,typeId]`。前端全量 **835/835**、质量门禁 **29/29**。证据：`evidence/local-fixed-instance-review-20261215.json`、`local-review-screens/`；该修复已发布为 `21210035`，发布后只读回归 4/4（`evidence/readonly-21210035-20261215.json`）与生产标签浏览器验证通过（`evidence/ui-platform-records-hotfix-21210035.json`）。

## 7) 首页与本体中心口径统一（2026-12-15，`c1c616da`）

用户指出首页与本体中心数据对不上。本地真机复现：首页仅显示 **1 本体 / 0 业务关系 / 4 本体属性**（只画「生命周期验收对象」一个节点），本体中心为 **332 个对象类型（生效 331 + 草稿 1）**。根因是 ADR 0024 取消工作区 active 指针后，首页 `loadActiveKernelSnapshot` 404 fallback 取目录第一条 active 类型当作全部本体。修复：内核新增只读 `GET /api/ontology/kernel/models/active-overview`（固定 `dataRevision`，仅 active 且已发布，按 `modelId` 排序，草稿/历史/内部副本排除，带权限与修订漂移检查），宿主白名单转发，首页聚合全库对象类型/属性/relationType 端点关系；本体中心摘要明确拆分「生效 / 草稿」，首页标注「全部已发布对象类型 · 草稿不计入」。本地实测：新接口 200 / 404KB / 约 4.3s / 331 模型；首页 **331 / 301 / 2461**、**331 节点**；本体中心「共 332 个（生效 331 个 · 草稿 1 个）」。证据：`evidence/local-home-ontology-consistency-20261215.json`、`local-review-screens/home-overview-331-301-2461.png`、`local-review-screens/ontology-center-summary-331-active-plus-1-draft.png`。已发布生产 `c1c616da`，只读回归 4/4（`evidence/readonly-c1c616da-20261215.json`）；生产浏览器确认首页 **9 / 1 / 24**、9 节点，本体中心「共 9 个（生效 9 个）」一致（`evidence/ui-home-ontology-c1c616da-20261215.json`）。
