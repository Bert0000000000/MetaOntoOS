# R2a 连接器能力矩阵 + PostgreSQL 只读连接器（2026-11-04）

分支：`feat/data-connector-r2a`（基线 `main` = `908f3a5c`）
范围：只做计划 R2 的 T2.1（能力矩阵，HTTP/文件先接入）与 T2.2 的数据库来源读取基线；不实现增量、删除、upsert、写回、结构漂移（T2.3/T2.4 留待后续）。

## 1 结论

- 三类来源 `file` / `http-json` / `postgresql` 都有**显式能力声明**（8 个操作、分页方式、上限），未声明的写/增量/删除/upsert 一律为 `false`，接口不提供对应动作。
- 能力声明随来源配置持久化为快照（`payload.connector` + `payload.capabilities`），随来源列表/详情/检查返回；旧 HTTP 来源缺省按 `http-json` 声明推导。
- 新增 PostgreSQL 只读连接器：`spec → check → discover → read`，只接受内部生成的 `SELECT`，只读事务、语句/连接/锁超时、页/行/字节上限，密钥只来自共享配置凭据引用。
- PostgreSQL 读取复用现有 `integration_datasets` / `integration_runs` / `integration_run_rows` 证据模型：检查点、批次、失败不替换上一可用版本、行级原始值与源主键。
- **未新增迁移**：复用 `metaontoos_data.http_sources.payload` JSON 与既有运行表；`backend/migrations/manifest.json` 未改。

## 2 能力矩阵

实现：`backend/src/data/connector-capabilities.ts`

| 操作 | file | http-json | postgresql |
| --- | --- | --- | --- |
| `spec` | true | true | true |
| `check` | false | true | true |
| `discover` | true | true | true |
| `read` | true | true | true |
| `incremental` | false | false | **false** |
| `delete` | false | false | **false** |
| `upsert` | false | false | **false** |
| `write` | false | false | **false** |
| 分页 | `none` | `configurable`（page/offset/cursor） | `keyset`（内部生成） |

> 后续变更（R2c，2026-11-05）：`postgresql` 的 `incremental` 已改为 `true`，模式为 `watermark`，并声明 `deleteDetection: 'none'`；`delete/upsert/write` 仍为 `false`。上表是 R2a 当时的快照；R2a 期间创建的来源持久化能力快照仍为 `incremental:false`，需重新保存来源后才会刷新。详见 `2026-11-05-data-connector-r2c.md`。

上限（节选）：HTTP 20 页 / 2000 行 / 8 MiB / 60 s / 2 MiB 响应 / 10 s 请求；PostgreSQL 20 页 / 2000 行 / 8 MiB / 60 s / 500 行每页 / 单页 2 MiB / 5 s 连接 / 5 s 语句 / 1 s 锁 / 200 表 / 2000 列 / 8 主键列。

接口：

- `GET /api/data/integration/connectors` → 三类声明。
- `GET /api/data/integration/sources` → HTTP 来源项新增顶层 `connector`、`capabilities`；新增 `connectors`、`allowedPostgresTargets`。
- 检查响应（`POST .../sources/:id/inspect`、`POST .../connectors/postgresql/sources/:id/check`）与发现响应（`.../discover`）带 `capabilities`。
- 未声明能力没有对应路由；PostgreSQL 的 `read` 只能通过既有数据集运行触发，不存在“提交 SQL”的接口。

## 3 PostgreSQL 只读连接器

### 3.1 配置

`POST /api/data/integration/connectors/postgresql/spec`（只校验，不连库）：

```json
{
  "config": {
    "host": "127.0.0.1",
    "port": 56422,
    "database": "postgres",
    "schema": "public",
    "user": "reader",
    "auth": { "kind": "password", "credentialRef": "pg-key" },
    "tls": { "mode": "disable" }
  }
}
```

- 只接受 host/port/database/可选 schema/user/凭据引用/TLS；拒绝 DSN、内联密码、URL、系统 schema（`pg_*`、`information_schema`）。
- `schema` 缺省 `public`。
- `tls.mode`：`disable`（仅本机）/ `require` / `verify-full`。
- 密码只从共享配置凭据读取；响应、日志、资产样本不包含密码。

### 3.2 动作与路由

| 动作 | 路由 |
| --- | --- |
| `spec` | `POST /api/data/integration/connectors/postgresql/spec` |
| 登记/详情 | `GET|POST /api/data/integration/connectors/postgresql/sources` |
| 更新 | `PUT /api/data/integration/connectors/postgresql/sources/:id` |
| `check` | `POST /api/data/integration/connectors/postgresql/sources/:id/check` |
| `discover` | `POST /api/data/integration/connectors/postgresql/sources/:id/discover` |

`check` 连接后验证 `transaction_read_only=on`、schema `USAGE`、至少一张可读表（`SELECT 1 ... LIMIT 0`），并发现表/列/类型/可空/主键；结果持久化到来源 `check`。`discover` 复用同一修订与凭据版本的有效检查，否则重新检查。

### 3.3 有界读取

实现：`backend/src/data/postgres-transport.ts`、`postgres-domain.ts`

- 只允许选择“检查时发现”的表与列；表名/列名来自发现结果，SQL 文本由服务端拼接，标识符统一加引号并转义，值全部走参数。
- 仅生成 `SELECT ... FROM ... WHERE (key...) > (...) ORDER BY key LIMIT $n::int`；不存在用户 SQL 入口。
- 连接参数固定 `default_transaction_read_only=true`、`statement_timeout=5000`、`lock_timeout=1000`、`application_name=metaontoos-data-connector`；连接超时 5 s。
- 每页多取一行判断 `done`；游标为主键值的 base64url JSON，限制 2048 字符。
- 表必须存在主键，且所选 `keyColumns` 与主键完全一致；无主键表拒绝建集（避免静默漏行）。
- 类型映射：`numeric`/`int8` 保留驱动字符串；`date/timestamp` 为 ISO 字符串；`bytea` 为 base64；`NaN/Infinity` 为字符串；`null`/`0`/`false` 不丢失。
- 运行使用既有 `integration_runs`：快照含 `postgres` 表选择，`appendPage` 按主键生成源内主键并查重，失败/取消不更新 `current_run_id`；可用 `resume` 从游标继续。
- `raw_record` 保存本页所选字段 + 主键列的 JSON 安全值（不是整行所有列），以限制读取范围与泄漏面；未选列不进入原始事实。

### 3.4 网络策略

`RuntimeConfig.dataNetwork` 新增可选 `allowedPostgresTargets`：

```json
{
  "allowedOrigins": [],
  "allowedPostgresTargets": [
    { "host": "127.0.0.1", "port": 56422, "addresses": ["127.0.0.1"] }
  ]
}
```

- 默认拒绝：没有匹配目标即 `DATA_POSTGRES_TARGET_NOT_APPROVED`。
- 私有/回环地址必须显式 `addresses` 固定；公网目标必须解析到公网地址；云元数据地址拒绝。
- 连接使用解析后的固定地址；`verify-full` 用配置 host 作为 TLS `servername`。

## 4 代码位置

| 文件 | 内容 |
| --- | --- |
| `backend/src/data/connector-capabilities.ts` | 能力注册表、来源类型/版本推导、持久化快照读取 |
| `backend/src/data/postgres-domain.ts` | 配置/选择校验、标识符引用、游标、SQL 生成、值归一化 |
| `backend/src/data/postgres-transport.ts` | 目标解析、只读连接、check/discover/分页 read |
| `backend/src/data/integration-{repository,service,controller,store,records,runs}.ts` | PG 来源/检查/发现、数据集表选择、运行分支、能力返回 |
| `backend/src/data/http-network{,-config}.ts` | 数据网络策略扩展与地址判定导出 |
| `frontend/packages/workbench/src/contracts/data-integration.ts` | 契约类型（未改 UI 页面） |
| `integrations/dsh-workbench/src/data-api-host.mjs` | 新路由白名单 |
| `backend/tests/data-{connector-capabilities,postgres-domain,postgres-transport,postgres-integration}.test.ts` | 单测 + 真库用例 |
| `integrations/dsh-workbench/test/data-api-host.test.mjs` | 宿主路由/拒绝用例 |

## 5 真实验证

### 5.1 静态与单元

| 命令 | 结果 |
| --- | --- |
| `npm run typecheck --prefix backend` | 0 error |
| `npm test --prefix backend` | 365 tests / 348 pass / 17 fail；**新增用例全部通过**，17 个失败均为既有环境守卫（`Dedicated acceptance database required` / `Disposable workspace mutation opt-in required`），未扩大修复范围 |
| `node --test frontend/packages/workbench/tests/*.test.mjs` | 539 / 539 |
| `npm run typecheck --prefix integrations/dsh-workbench` | 通过 |
| `npm run build --prefix frontend` | 通过（vite build 成功） |
| `node --test integrations/dsh-workbench/test/data-api-host.test.mjs` | 26 / 26 |

`npm test` 中新用例示例输出：

```
✔ every connector declares all operations explicitly and undeclared write semantics stay false
✔ database config accepts only host/port/database and a credential reference
✔ network policy validates approved PostgreSQL targets and defaults to denial
```

### 5.2 真实 PostgreSQL（本机 `127.0.0.1:56422`，一次性 schema/角色，已清理）

```bash
METAONTOOS_ACCEPTANCE_MUTATIONS=true \
  npx tsx --test --test-concurrency=1 \
  tests/data-postgres-transport.test.ts tests/data-postgres-integration.test.ts
```

结果：**11 / 11 通过**（transport 7、integration 4）。

既有 HTTP 集成回归（同一本机实例、一次性工作区，已清理）：

```bash
METAONTOOS_ACCEPTANCE_MUTATIONS=true \
  npx tsx --test --test-concurrency=1 tests/data-integration-repository.test.ts
```

结果：**17 / 17 通过**（文件导入、HTTP 检查/建集/分页/失败保留版本/取消/恢复/掩码读取/宿主路由）。覆盖：

- `SELECT`-only 角色发现表/列/类型/主键（`pg_catalog` 主键查询，避免 `information_schema` 对低权限角色隐藏约束）。
- 5 行表、每页 2 行 → 3 页，`done`/游标正确；`0`、`false`、`null`、`numeric` 文本保持。
- 未批准目标 → `DATA_POSTGRES_TARGET_NOT_APPROVED`；错误密码 → `DATA_POSTGRES_AUTH_REJECTED`；撤销 SELECT → `DATA_POSTGRES_PERMISSION_DENIED`。
- 持有 `ACCESS EXCLUSIVE` 锁 → `DATA_POSTGRES_LOCK_TIMEOUT`（约 1 s）。
- 单页超过 2 MiB → `DATA_POSTGRES_RESPONSE_TOO_LARGE`，不写入运行结果。
- 真实服务链路：check → 建集 → 同步运行成功（5 行 / 3 页）→ 读回；撤销权限后新运行失败且 `currentRunId` 不变、`canResume=false`；响应/错误 JSON 不含密码。
- 未批准目标可登记但 check/read 永远被拒。

## 6 边界与未完成

- **UI 未接入**：本轮只改契约与宿主白名单，未改工作台页面。为避免 HTTP 页面拿到 PostgreSQL 配置后校验失败，`sources()` 与 `datasets()` 的旧 HTTP 列表过滤掉 PostgreSQL 项；`postgresSources()`/`getDataset(id)`/`rows(id)` 仍可 API 访问，PG 数据集会作为数据资产出现在资产目录。R2b 再做页面。
- **仅同步副本**：PostgreSQL 数据集只允许 `mode:'copy'`；`live`（按需读取）在修复资产按需鉴权分支前不开放。
- **能力矩阵只声明，不实现**：`incremental`、`delete`、`upsert`、`write` 仍为 `false`；没有对应接口。
- **无主键表不可读**：为保证有界分页不漏行，建集要求表存在主键且 `keyColumns` 与主键一致。
- **无结构漂移检测**：T2.4 未做；来源结构变化需重新 check 并核对数据集。
- **单页上限**：PostgreSQL 单页结果超过 2 MiB 直接失败；请缩小页大小或字段范围。
- **网络策略默认全拒**：生产必须显式配置 `allowedPostgresTargets`；本机回环需带 `addresses` 固定。
- **资产 provider 标签**：既有数据资产投影仍把集成数据集标为 `http`，本轮未改 UI 契约；仅影响展示标签，不影响读取。
- 未执行 `dev:restart`、`migrate:*`、生产发布或生产数据库操作；未改动已应用迁移。
