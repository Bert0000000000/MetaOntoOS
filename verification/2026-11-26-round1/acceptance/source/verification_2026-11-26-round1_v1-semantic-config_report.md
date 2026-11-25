# MetaOntoOS 交叉审核 A：本体中心 × 配置中心（2026-11-26 round1 / v1-semantic-config）

STATUS: DONE

## 1. 环境与版本
- 仓库：`D:\Hermes\Workspace\10_Projects\MetaPlatform-Ontology`，分支 `audit/round1-2026-11-26`（工作树含他人未提交改动，未触碰）。
- 实例：官网/工作台 `http://127.0.0.1:3103`，业务 API `http://127.0.0.1:3104`；`GET /health` → 200 `{"ready":true,"scope":"local-development-workspace"}`。
- 运行版本：后端 revision `860e6ed36a8de844265c50893fabd65c25ab84b1`（instance.json）；工作台当前运行 dsh `v0.2.3-alpha.2`；本体生效版本 `local-ontology 23.1`，修订 4，digest `ab894eb300a28f6af50426af06eaa2b0399a058908594e1c620dae59d714886d`；共享配置 dsh 版本 v6；语义 `dataRevision=20`，`authorizationRevision=36`。
- 登录：`GET /metaontoos-platform/auth/dev-login` 在 00:51–01:13 正常 303 到 `/workbench`；01:27 前后该接口短暂 404、`/api/auth/session` 等出现 503，01:33 恢复 303（见 `login-debug.txt`、`auth-check.txt`、`probe2-result.json`）。UI 账号：`admin@metaontoos.com` / `local-operator` / 工作台操作员。
- 只读约束：未修改产品文件、未 git 写操作、未重启实例、未迁移、未启子代理。所有写入仅在本证据目录。

## 2. 方法与证据文件
| 文件 | 内容 |
| --- | --- |
| `ui-audit.mjs` / `ui-audit.json` / `shots/01..13` | Playwright UI 首轮：工作台、本体列表 34 对象、共享配置 8 页签、数据中心业务对象 |
| `ui-debug-a6.mjs` / `shots/debug-after-new.png` / `shots/debug-after-escape.png` | A6：新建本体→创建对象→Escape 的复现 |
| `verify2.mjs`（部分运行） / `shots/a6-after-close-inbox.png` / `shots/a6-after-browser-back.png` | A6 关闭草稿箱后、浏览器后退后的实际落点 |
| `probe.mjs` / `probe-log.txt` / `out-round1.json` | API 基线、状态、模型目录 |
| `probe2.mjs` / `probe2-result.json` | A8 鉴权边界、语义读、内核命令、共享状态/历史、内部 dsh 配置 |
| `probe3.mjs` / `probe3-result.json` | B2 evaluateAccess、B3 凭据核验、A3 发布冲突/版本指针 |
| `fresh-login-catalog.cjs`、`login-debug.cjs`、`login-debug.txt`、`auth-check.cjs`、`auth-check.txt` | 认证抖动与登录页状态取证 |
| `verify2-host.mjs` / `verify2-host.json` | 无会话宿主代理 401、dev-login 404 时段证据 |

同一流程均做双路径：UI（Playwright）+ API（3104 直连/宿主代理）；关键结论附状态码、响应片段、截图或文件:行号。

## 3. 覆盖矩阵
| # | 功能点 | 结果 | 证据与说明 |
| --- | --- | --- | --- |
| A1 | 本体中心入口与列表、空态/失败态 | PASS | UI 进入后标题「本体列表」，统计「生效版本 23.1 · 修订 4 · 共 34 个本体对象」，对象 34 个（如 `object-poc-purchase-order-line` 9 属性 3 关系）；有「刷新目录」；`shots/02-ontology-list.png`、`ui-audit.json`。空态/失败态未构造，属部分覆盖。 |
| A2 | 建模：创建本体/对象、属性/关系、校验、草稿与版本 | PASS（部分） | 新建本体进入「本体工作台」，版本 1·草稿（未保存），侧栏对象目录/本体图谱/语义与口径/动作与编排/数据源绑定/版本与发布；「创建对象」打开 `[data-testid=object-creation]`；顶部保存草稿/发布校验(禁用)/发布版本齐全（`debug-after-new.png`）。属性类型/必填/唯一与校验错误提示本轮未逐项构造，未覆盖。 |
| A3 | 发布/版本：版本号、历史、失败不推进指针 | PASS | `GET /api/ontology/kernel/models` 返回 v22（rev 23，published，active=false）与 v23.1（rev 4，published，active=true）；`POST /api/ontology/kernel/commands` 以 `expectedRevision:0` 发布 `auto-23` → 200 `{"state":"conflict","code":"REVISION_CONFLICT","actualRevision":27}`；发布不存在模型 → `MODEL_NOT_FOUND`；`active` 前后均为 v23.1/rev4/digest `ab894e...` 未变；非法 kind → 422 `INVALID_REQUEST`（`probe3-result.json`）。历史版本可经内核目录/版本详情读取。 |
| A4 | 对象实例 CRUD、唯一约束、引用完整性 | BLOCKED | 本体中心按职责边界不提供对象实例 CRUD（不直接存取业务事实）；实例写入唯一入口为内核 `putObject/putRelation`，属数据中心/应用中心路径。本次只读审核未写入 Neo4j 实例，未验证唯一约束与引用完整性。 |
| A5 | 识别链路：上传→任务→AI→候选→采纳→重分析 | BLOCKED | UI 入口「上传文档识别」存在，但完整链路依赖文档上传与 AI 分析（耗时长/外部模型），50 分钟时间盒内未执行；未验证失败保留上一候选。 |
| A6 | 草稿工作台：新建本体→创建对象→Escape 困在编辑器、无返回目录 | **FAIL（P2）** | 复现：本体中心→新建本体→创建对象→按 Escape。实际：`[data-testid=object-draft-inbox]` 全屏盖住编辑器（`debug-after-escape.png`）；点击「关闭草稿箱」后仍停留在草稿箱/编辑器（`a6-after-close-inbox.png`，01:16:58 草稿）；面包屑「本体中心 / 对象目录」无可点链接，侧栏只有对象目录/本体图谱等页面切换，无「返回本体列表」（`OntologyWorkbenchEditor.tsx:265-270`）。浏览器后退不是回到对象目录，而是退出工作台到 `/login` 营销页（`a6-after-browser-back.png`），未保存上下文丢失。详细见 findings.json F-001。 |
| A7 | 统一身份/来源绑定、跨域引用一致 | PASS（部分） | 语义目录同时返回 `model{modelId,version,digest}` 与 `dataRevision/authorizationRevision`；数据中心业务对象页文案「按已发布本体版本查看业务对象与关系，追溯每项记录来自哪份数据」；模型/版本/发布指针一致（见 C1）。对象/属性级的来源、批次逐项追溯未验证。 |
| A8 | 鉴权：未登录拒绝、无权限 403/结构化错误 | PASS（部分） | `GET /api/data/semantic/catalog` 无 Bearer → 401 `UNAUTHORIZED`；有 Bearer 无会话 → 401「请登录后访问工作区」；有会话无 Bearer → 401；无会话宿主代理 → 401「请登录后访问个人工作台」；未登录 `/workbench` 浏览器访问重定向 `/login`。`POST /api/ontology/kernel/commands` 缺少同源 Origin → 403 `FORBIDDEN`「仅允许当前平台的同源操作」。仅有一个管理员身份，无权限角色的 403 未验证（BLOCKED 子项）。 |
| B1 | 身份与人员：用户/角色/成员、权限变更生效 | PASS（部分） | UI 成员页：工作台操作员/local-operator/人员/平台管理员/有效；用户组 ZZ-BLACKBOX-用户组；账号 admin@metaontoos.com；会话策略 1440 分钟·v2；角色页：平台管理员/系统保护/1 项草稿规则/v1/有效，资源 shared/ontology/ai/data/application/knowledge；权限试算控件存在（`shots/08-shared-members.png`、`09-shared-roles.png`）。权限变更生效未做写入验证（只读约束）。 |
| B2 | 授权策略：evaluateAccess 的 RLS 与字段掩码真实生效 | PASS（部分） | `POST /api/shared/evaluate`：管理员+shared+read → `{"decision":"allow","access":true,"roles":["平台管理员"],"scope":"all","hiddenFields":[]}`；会话超时 100000 分钟 → deny「身份会话已失效」；未知资源 → deny「资源或动作未登记」；未知身份 → deny「身份不存在或已停用」。RLS（own/all）与字段掩码因仅有 1 个管理员、且不允许改配置，未能构造 2 角色/2 对象对照，BLOCKED 子项（`probe3-result.json`）。 |
| B3 | 凭据与公共参数：列表/保存/读回、秘密不回显、未授权不可读 | PASS | `/api/shared/state` 凭据对象键仅 `id,name,status,version,updatedAt,subjectIds,resourceIds`，无 secret/apiKey/token 字段；全响应正则无 `sk-`/`"secret"`/`"apiKey"`/`"token"`；UI 文本 `credentialsSecretLeak:false`；`POST /api/shared/credentials/check` 共享配置资源 → `ok:true`，data 资源 → `ok:false`「使用身份或资源不在引用范围内」。公共参数语言 zh-CN、时区 Asia/Shanghai、并发 5、in-app 可读。 |
| B4 | dsh 运行时开关：保存草稿→发布→实例应用版本读回；新会话代际 | PASS（部分） | UI：已发布版本 v6、实例应用版本 v6、实例应用状态「已应用」、草稿「MCP 开启」未发布；`/api/internal/dsh/config` → `{"version":6,"flags":{mcp:false,goal:true,...,sessionLog:false}}` 与 UI「实例应用值」一致；UI 明示「新建或重新打开会话使用；运行中的会话保留原配置」。未创建新会话验证代际生效，未验证运行中会话不被强切（只读/时间盒）。 |
| B5 | 审计：配置变更是否有审计记录/操作者 | PASS | `GET /api/shared/history` 最新 revision 36，`group-save`/target `718544ed-...`/actor `local-operator`；UI 变更记录 100 条均带操作身份（如 2026/11/25 21:58:11 保存 ZZ-BLACKBOX-用户组 → 工作台操作员），含 credential-save/revoke/delete、dsh 保存、初始化（`shots/12-shared-history.png`）。 |
| C1 | 发布后数据中心/宿主代理读到同一版本；未发布不可消费 | PASS | `GET /api/data/semantic/catalog` 含 v22（active=false）与 v23.1（active=true），digest `ab894e...`；`GET /api/data/semantic/objects?modelId=local-ontology&version=23.1` → 200 且 model.digest 一致；`version=auto-23` → 404 `MODEL_NOT_FOUND`「模型版本不存在」。UI 数据中心「已发布本体版本」下拉仅 v22、v23.1·当前生效、本地初始化验收 v1，未发布 auto-23 不出现（`shots/13-data-objects.png`、`ui-audit.json`）。 |
| C2 | 数据中心不能反向编辑本体语义 | PASS（部分） | 数据中心业务对象页无编辑/新建/删除等写入口，文案提示定义在本体中心维护（`ui-audit.json`、`shots/13-data-objects.png`）；旧工作台写路径 `/metaontoos-platform/ontology-api/modeling/command` 已不在宿主代理 METHODS（`ontology-api-host.mjs` METHODS 仅 objects/query、measures/query、recognition、registration-context、archive/model、drafts GET），`GET /api/ontology/model` 直连 → 410 `LEGACY_MODEL_READ_RETIRED`。内核 `POST /ontology-kernel-api/commands` 宿主代理仍存在（供已授权的写入方，kind 含 saveModel/publishModel），其拒绝依赖共享配置授权；本次仅管理员、无法构造非授权角色，未验证 403 场景。 |
| C3 | API 与 UI 双路径验证一致性 | PASS | API：catalog/objects/relations/kernel models/active 状态与 digest（`probe2-result.json`、`probe3-result.json`）；UI：数据中心下拉、列表与「当前生效」标记（`shots/13-data-objects.png`、`ui-audit.json`）。两侧一致，无未发布版本泄漏。 |

## 4. 结论
- 主流程可用：本体列表（34 对象 / v23.1 rev4）、发布指针、语义只读消费、共享配置读取与审计均正常，未发现 P0/P1。
- 确认 1 个 P2：A6 草稿工作台无返回对象目录的可用路径，Escape 后进入全屏草稿箱，关闭后仍困在编辑器，浏览器后退直接退出工作台到登录页，未保存上下文丢失。
- 确认 1 个 P3：登录页在账号接口短暂不可用（01:27 前后 dev-login 404、session 503）时只显示「正在准备登录...」，无错误提示与重试入口；02 分钟内自行恢复，未定位为代码缺陷（环境级，见 §5）。
- 认证/API 在审核期间出现数次瞬态故障：`/api/data/semantic/catalog` 首次 500 `PERSISTENCE_FAILED`（随后 5 次 200，无法复现）、`/api/session/list` 等 503、`403 /api/remoteConnection/status`。按要求不据此定产品缺陷，但作为固定实例可用性风险记录。
- 覆盖缺口：A4/A5 BLOCKED（职责边界/耗时依赖）、A2/A7/B1/B2/B4/C2 仅部分覆盖（无第二身份、未写入配置/实例、未逐项构造校验）。

## 5. 边界与未覆盖项
1. 无法构造「2 角色 / 2 对象」的 RLS 与字段掩码正反例：工作区只有 `local-operator`（平台管理员）一个人员身份；只读约束禁止新建角色/改授权。B2 的 allow/deny 只证明决策引擎基本分支。
2. 未做任何配置写入（角色、成员、凭据、公共参数、dsh 开关），因此「权限变更生效」「保存草稿→发布→新会话代际」只验证了读回与已发布/实例值一致性。
3. 对象实例 CRUD 不在本体中心（职责边界），未通过内核 `putObject` 写 Neo4j，A4 无法验证唯一约束/引用完整性。
4. 识别链路（上传文档→AI 分析→候选→采纳）未执行，A5 未验证；仅确认 UI 入口存在。
5. 数据中心反编辑只验证了「UI 无入口 + 旧写路由已下线」；内核命令写路由仍存在（管理员可达），其授权边界未做负向验证。
6. 对象/属性级来源、批次逐项追溯未验证；仅验证模型版本/digest/dataRevision 一致。
7. 波动的认证/503 属固定实例运行态，未定位根因（并发其他 Agent 写工作树/热更新可能是诱因），不排除环境影响。

## 6. Top 缺陷
1. **P2 A6 草稿工作台无法返回对象目录**：Escape 打开全屏草稿箱；关闭后仍在编辑器；面包屑不可点、侧栏无返回；浏览器后退退到 `/login`。证据 `shots/debug-after-escape.png`、`shots/a6-after-close-inbox.png`、`shots/a6-after-browser-back.png`、`OntologyWorkbenchEditor.tsx:265-270`。
2. **P3 登录/认证故障态无提示**：01:27 `/metaontoos-platform/auth/dev-login` 404、`/login` 仅「正在准备登录...」无表单/错误/重试；01:33 恢复 303。证据 `login-debug.txt`、`verify2-host.mjs` 输出、`auth-check.txt`。
