# R2b 数据库来源接入工作台（2026-11-04）

分支：`feat/data-connector-r2b`（基线 `main` = `32409710`）
范围：只做前端接入与契约读回，不改后端行为、不改迁移、不新增对外路由。R2a 已交付的 PostgreSQL 只读连接器、能力矩阵与宿主白名单是本轮前提。

## 1 结论

- 数据接入页现在先选择来源类型：`HTTP JSON 接口` 或 `PostgreSQL 数据库`；PostgreSQL 来源可新建/编辑（host、port、database、schema、user、共享凭据引用、TLS），并可 `校验配置`（spec）、`检查连接`（check）、`发现结构`（discover）。
- 能力矩阵在 PostgreSQL 来源卡片、检查/发现结果、来源编辑器和数据集编辑器可见：`spec/check/discover/read` 为可用，`incremental/delete/upsert/write` 一律显示“不可用”；未声明的操作没有入口。
- 从检查发现的主键表可直接创建数据集：表、主键列、每页行数、字段与显示名均显式确认；同时固定 `mode:'copy'`，创建后走既有“获取与运行”同步与读回路径。
- 只读账号（`canManage=false`）只能查看来源、检查结果与已发现结构；新增、编辑、检查、发现、建集都以禁用状态呈现，服务端仍是最终鉴权方。
- 失败按服务端真实原因显示：未批准目标 `DATA_POSTGRES_TARGET_NOT_APPROVED`、错误凭据 `DATA_POSTGRES_AUTH_REJECTED`、无主键 `DATA_POSTGRES_KEY_REQUIRED`、发现上限 `DATA_POSTGRES_DISCOVERY_LIMIT` 等；不会把失败渲染成“检查成功”。
- 数据目录/资产详情不再把集成数据集一律标成 HTTP：来源类型从 `getDataset().source.connector.type` 读取，PostgreSQL 显示“数据库来源 / 数据库数据集运行”，数据集编辑也切到数据库数据集表单。

## 2 实现

### 2.1 前端传输契约

`frontend/packages/workbench/src/services/http-data-integration-service.ts`

- 实现 R2a 已声明的可选方法：`connectors`、`postgresSources`、`specPostgresConfig`、`createPostgresSource`、`savePostgresSource`、`checkPostgresSource`、`discoverPostgresSource`。
- 严格校验读回：连接器能力必须完整声明 8 项操作；来源必须带 `connector/capabilities`；检查结果必须是 `connector:'postgresql'` 且 `sourceId/revision` 与请求一致；发现结果必须包含表/列/类型/主键。
- 数据集输入允许可选 `postgres` 选择，并校验 `schema/table/keyColumns/pageSize`；PostgreSQL 数据集只允许 `mode:'copy'`。创建/保存后仍要求读回与请求一致。
- 凭据只作为 `auth.credentialRef` 传输；本地/服务端都拒绝内联密码、DSN、未知字段与非法 TLS。

`frontend/packages/workbench/src/contracts/data-integration.ts`

- `DataPostgresCheck` 补齐服务端已经持久化的 `capabilities` 字段（R2a 响应包含该字段，原类型缺失）。其余契约复用 R2a，未改后端。

### 2.2 工作台页面

| 文件 | 内容 |
| --- | --- |
| `DataConnectorCapabilities.tsx` | 8 项操作可用/不可用矩阵、分页方式与关键上限；只依据服务端声明的 `operations` 渲染。 |
| `DataPostgresSourceEditor.tsx` | 数据库来源新建/编辑；本地校验端口、标识符、系统 schema、非本机必须 TLS、凭据引用；`校验配置` 调 spec 并展示服务端能力；409 冲突保留输入并支持读取最新来源。 |
| `DataPostgresDatasetCreator.tsx` | 从已发现表建集/编辑；无主键表明确标注“无主键，不能建集”；字段路径固定单列、显示名可改；提交 `postgres` 选择与 `copy` 模式。 |
| `DataSourceManager.tsx` | HTTP/PostgreSQL 类型选择；数据库来源卡片、检查/发现结果、发现表列表与建集入口；只读态与失败态；窄屏沿用既有连接卡片/表格滚动样式。 |
| `DataDatasetPanel.tsx` | PostgreSQL 数据集使用数据库数据集表单编辑，来源标签不再固定 HTTP。 |
| `DataAssetViews.tsx` / `DataPage.tsx` | 资产详情与运行记录按来源连接器显示“数据库来源 / 数据库数据集运行”。 |
| `data.css` | 能力矩阵、发现表列表与窄屏适配；复用既有颜色、圆角与表格滚动约定。 |

宿主白名单无需改动：R2a 已将 `connectors`、`postgresql/spec`、`postgresql/sources`、`:id/check`、`:id/discover` 纳入 `integrations/dsh-workbench/src/data-api-host.mjs`，宿主测试覆盖 GET/POST/PUT 与 404 负例。

## 3 测试

新增 `frontend/packages/workbench/tests/data-postgres-components.test.mjs`（10 项）：

- 能力矩阵 4 项可用/4 项不可用，明确列出增量、删除、更新插入、写入。
- 来源编辑器 spec 校验、保存只带凭据引用、来源名称/主机规范化。
- 只读用户表单禁用、不能保存或校验。
- 来源检查/发现调用路由与修订；服务端能力矩阵展示；发现表与无主键标注；建集入口绑定来源。
- 主键表建集绑定 `schema/table/keyColumns/pageSize` 与字段路径。
- 无主键表拒绝且不提交。
- 未批准目标、错误凭据、发现上限错误原样显示服务端原因，不出现成功文案。
- 只读账号不能新增/检查/发现/建集。
- 资产详情显示“数据库来源 / 数据库数据集运行”，不是 HTTP。
- PostgreSQL 数据集编辑使用数据库表单，不落到 HTTP 表单。

`http-data-integration-service.test.mjs` 新增 2 项：PostgreSQL 传输路由/读回，以及外来来源、过期修订、缺失能力声明、内联密码与非法 TLS 的拒绝。

## 4 质量门禁（本轮实测）

| 命令 | 结果 |
| --- | --- |
| `npm run typecheck --prefix frontend` | 0 error（website + workbench） |
| `node --test frontend/packages/workbench/tests/*.test.mjs` | **551 / 551** |
| `npm run build --prefix frontend` | 通过（vite build） |
| `npm run typecheck --prefix integrations/dsh-workbench` | 通过 |
| `node --test integrations/dsh-workbench/test/data-api-host.test.mjs` | **26 / 26** |

未新增浏览器 e2e；本地没有可持续的 PostgreSQL fixture，组件测试只验证生产事件处理与读回，不把静态渲染当作浏览器验收。

## 5 真实接口联调（本机 PostgreSQL 17.6，一次性 schema/角色）

**环境说明：** 固定 3104 实例当前运行修订 `df205d1d`（早于 R2a），且本轮禁止 `dev:restart`/`dev:stop`。为不改动正在运行实例，使用当前工作树在 **3105** 临时启动同一后端（私有配置副本 + `dataNetwork.allowedPostgresTargets=[127.0.0.1:56422]`），直接调用 API；固定 3103/3104 未停止、未重启。验证后已停止 3105 并删除配置副本。

一次性 schema/角色通过本机迁移管理员连接创建；测试表只放在该 schema。检查/发现/建集/同步/读回全部走真实 API：

| 步骤 | 实测响应 |
| --- | --- |
| `POST /api/data/integration/connectors/postgresql/spec` | 200；`connector:{type:'postgresql',version:1}`；`spec/check/discover/read=true`，`incremental/delete/upsert/write=false` |
| `POST .../sources` + `POST .../sources/:id/check` | 200；`serverVersion:'17.6'`、`readOnly:true`、`canRead:true`；发现 `orders`（主键 `id`，列 `id/int8, amount/numeric, note/text, flag/bool, created_at/timestamptz`）与无主键 `imports` |
| `POST .../sources/:id/discover` | 200；`revision:0`，返回 `imports`、`orders` |
| `POST /api/data/integration/datasets` | 200；`postgres:{schema,table:'orders',keyColumns:['id'],pageSize:2}` |
| `POST .../datasets/:id/runs`（sync） | `succeeded`、`complete:true`、`pageCount:3`、`rowCount:5` |
| `GET .../datasets/:id/rows` | 5 行，保持 `numeric` 文本、`0`、`''`、`null`、`false`、ISO 时间戳 |
| `GET .../datasets/:id` | `source.connector.type='postgresql'`、来源名与 5 个列名读回 |
| 无主键表建集 | 422 `DATA_POSTGRES_KEY_REQUIRED`：“来源表没有主键，无法保证有界分页的完整性；请先在来源建立主键。” |
| 未批准目标（port 56423）check | 422 `DATA_POSTGRES_TARGET_NOT_APPROVED`：“数据库目标尚未由运行环境管理员批准。” |
| 错误密码凭据 check | 422 `DATA_POSTGRES_AUTH_REJECTED`：“数据库拒绝了当前凭据。” |

清理：删除本轮 1 个数据集、3 个来源及其运行/行记录；`drop schema`、撤销数据库授权并 `drop role`；撤销并删除 2 个临时共享凭据。清理后复查：临时 schema/角色/来源/数据集均为 0，3105 已停止，固定 3104 `/health` 仍为 200。

## 6 边界与未完成

- **仅同步副本**：PostgreSQL 数据集只允许 `mode:'copy'`；按需读取（live）仍未开放。
- **能力矩阵只声明**：`incremental/delete/upsert/write` 仍为 `false`，页面没有对应入口；增量、删除、漂移检测属于 R2 后续任务。
- **无主键表**：明确拒绝建集，不做静默降级。
- **资产来源标签**：资产详情在 `getDataset` 读回后按 `source.connector.type` 显示数据库/HTTP；读回前或旧资产没有集成信息时仍回落到原标签。数据目录后端仍把集成数据集的工作表名记为 `接口记录`，本轮未改后端投影。
- **来源卡片关联数据集**：既有 `datasets()` 只返回 HTTP 数据集，PostgreSQL 卡片不列关联数据集，统一提示“在数据目录查看”；建集后直接进入数据集运行页。
- **浏览器验收**：未新增浏览器 e2e；真实 API 链路已实测，但页面在真实浏览器中的视觉/窄屏验收未单独截图记录。
- 未执行 `dev:restart`/`dev:stop`/`migrate:*`、生产发布或生产数据库操作；未改动已应用迁移。
