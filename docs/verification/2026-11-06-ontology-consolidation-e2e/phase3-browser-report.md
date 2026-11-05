# Phase 3 浏览器补证：工作台内只读识别面板与深链接（隔离环境，2026-11-06）

代码基线：`feat/ontology-consolidation-p1` HEAD `4891c8a0`（构建时工作树另含其他成员并行未提交改动，见 §6 边界）。**结论：8/8 验收点 PASS，真实浏览器 + 真实隔离后端/数据中心/归档，固定实例零写零重启。**

> **本机等价验收**：认证边界为 loopback GoTrue **测试协议 fixture**（账号/会话只落一次性 PostgreSQL 库），不代表企业 SSO/生产 GoTrue；本体/数据中心/归档链路与后端均为真实隔离实例（一次性 PG + 隔离 Neo4j namespace + 官方 dsh 隔离宿主 + Playwright）。

## 1 环境与命令

| 项 | 值 |
| --- | --- |
| 后端 | `http://127.0.0.1:3567`（临时 config `.local/phase3/e2e/api-config.json`，一次性库模式） |
| 平台宿主 | 官方 dsh 隔离实例 `http://127.0.0.1:3568`（`build.mjs --platform --client-only` → `integrations/dsh-workbench/.local/phase3-e2e/plugin`） |
| 认证 fixture | `http://127.0.0.1:3569`（`fake-gotrue.mjs`，测试协议桩，非产品代码） |
| PostgreSQL | 一次性库 `metaontoos_personal_ai_aadd1bba4b`（45 迁移，运行后 drop） |
| Neo4j | 隔离 namespace `p1-e2e-aadd1bba4b`（运行后清空） |
| 浏览器脚本 | `.local/phase3/e2e/phase3-browser.mjs`（复用 Phase 1 `run-e2e.mjs` 编排） |

```bash
# 复用 Phase 1 隔离 E2E 编排，只替换浏览器脚本（脚本仅改 .local 私有，不改 tracked 文件）
$env:E2E_BROWSER_SCRIPT='phase3-browser.mjs'
node .local/phase3/e2e/run-e2e.mjs
```

## 2 PASS 清单（8/8，真实 Playwright）

| # | 验收点 | 断言摘要 | 截图 |
| --- | --- | --- | --- |
| 1 | 隔离平台可进入 | fixture 登录（account mode），平台首页可达 | `phase3-01-platform-home.png` |
| 2 | 工作台内识别入口 | 点击“识别候选审核”→ `data-testid=ontology-recognition` 面板出现；文案声明“只读”“本轮不提供写入”；面板内无采纳/发布/保存/写入/删除/提交按钮；本体模型页保持激活、既有建模 tab 未激活、legacy 工作区不可见；列表真实接口空态“暂无可审核的识别任务” | `phase3-02-recognition-panel-list.png` |
| 3 | `#ontology-recognition`（无 taskId） | hash 直接打开列表态；本体模型 tab `aria-pressed=true`；不落 legacy | `phase3-03-recognition-hash-list.png` |
| 4 | `#ontology-recognition=<taskId>` | 打开详情读取态；“暂无可审核的识别任务”+ 明确错误态“识别任务不存在。”（后端 404，面板提供“重新读取识别任务”）；不落 legacy；`pageErrors=[]` | `phase3-04-recognition-hash-taskid.png` |
| 5 | `#data-object=<id>` | 自动切到数据中心并进入“业务对象”页；明确空态“无法打开深层链接对象：深层链接的对象不存在或当前身份不可读取 · OBJECT_NOT_READABLE”；同时显示“已发布模型／版本 p1-e2e-… · 22 · 当前版本”与对象类型列表；非空白、非旧页 | `phase3-05-data-object.png` |
| 6 | `#ontology-object=<id>` | 进入唯一本体工作台（本体模型工作区容器可见）；既有建模 tab 未激活 | `phase3-06-ontology-object.png` |
| 7 | `#ontology-archive` | 既有建模只读归档区显示“已冻结为只读归档……不能在此修改”，含归档摘要/对象级发布/导出与一致性清单说明；无写入口 | `phase3-07-ontology-archive.png` |
| 8 | 页面健康 | `pageErrors=[]`；网络/console 仅一条**预期内**记录：识别详情 404 `/metaontoos-platform/ontology-api/recognition/tasks/phase3-task-0001`（识别任务为空，属任务允许的空态） | — |

## 3 断言与记录细节

- 识别面板（`RecognitionToolPanel`）：`role=dialog`、`aria-label` 标题“识别候选审核”；仅出现列表项/关闭/重新读取等只读控件；列表数据来自真实隔离后端识别接口（空任务）。
- 深链接路由：`#ontology-recognition=<taskId>` 由 `observeRecognitionNavigation` 选中本体中心 panel（不落 legacy）；`#data-object=` 由 `observeOntologyObjectNavigation` 选中数据中心 panel；`#ontology-object=` 选回本体中心；`#ontology-archive` 由归档 hash 精确匹配打开只读归档。
- 网络记录：`failedResponses=[{status:404, path:'/metaontoos-platform/ontology-api/recognition/tasks/phase3-task-0001'}]`、`consoleErrors=['Failed to load resource: 404']`（均为识别任务空态预期），`pageErrors=[]`。
- 完整机读证据：`phase3-report.json`（checks/recognition/deepLinks/failedResponses/consoleErrors/screenshots）；编排与清理：`phase3-e2e-summary.json`。

## 4 清理记录

- 自身进程：`browser-check`/`dsh`/`api`/`build-platform`/`seed-kernel`/`fake-gotrue` 全部结束；3567/3568/3569 已释放、无残留。
- 一次性 PostgreSQL 库：`databaseDropped: true`（`metaontoos_personal_ai_aadd1bba4b`）。
- 隔离 Neo4j namespace：`namespaceDropped: true`（`p1-e2e-aadd1bba4b`）。
- 固定实例：`fixedInstanceTouched: false`；固定 3103/3104、固定 Supabase/固定 PG、生产环境未重启未写入。
- 未 git 提交；产品代码/tracked 文件未改（仅 `.local` 私有脚本新增 `phase3-browser.mjs` 与 `run-e2e.mjs` 的 env 参数化）。已扫描本目录 `phase3-report.json`/`phase3-e2e-summary.json`：无 DB 密码/Neo4j 密码/apiToken/vaultKey/登录口令 secret 字符串。
- 注意：本次编排早期版本曾覆盖已提交的 `e2e-summary.json`（Phase 1 证据）；已恢复为 HEAD 版本，Phase 3 编排摘要改写入 `phase3-e2e-summary.json`，`run-e2e.mjs` 亦已参数化避免再次覆盖。

## 5 产物路径（`docs/verification/2026-11-06-ontology-consolidation-e2e/`）

- 截图：`phase3-01-platform-home.png`、`phase3-02-recognition-panel-list.png`、`phase3-03-recognition-hash-list.png`、`phase3-04-recognition-hash-taskid.png`、`phase3-05-data-object.png`、`phase3-06-ontology-object.png`、`phase3-07-ontology-archive.png`
- 机读证据：`phase3-report.json`、`phase3-e2e-summary.json`
- 脚本（私有 `.local/phase3/e2e/`）：`phase3-browser.mjs`、`run-e2e.mjs`（`E2E_BROWSER_SCRIPT` 参数化）、`fake-gotrue.mjs`、`kernel-admin.ts`、`cleanup-orphan.mjs`

## 6 未验证边界

- 认证为 loopback GoTrue 协议 fixture（本机等价，不代表企业 SSO/生产 GoTrue）。
- 识别任务为空：列表空态 + 详情错误态已验证；**带真实候选/证据的详情 UI 未验证**（隔离环境无识别数据，需真实识别服务/任务）。
- 识别采纳写路径按设计不提供（依赖内核 adoption-plan 命令，仍为写路径缺口；面板 footer 明示）。
- `#data-object=` 以不存在的对象 id 验证了明确空态/不可读态；**真实深层链接对象的加载未验证**（需真实实例数据）。
- 归档页读取隔离库中归档快照正常；旧数据导出脚本（Phase 4）未在本次浏览器走查中执行。
- 构建基于工作树（HEAD `4891c8a0` + 其他成员并行未提交改动）；若工作树继续变化，本证据对应的是 2026-11-05T18:29Z 的构建快照（prototype digest `008ccafc…b1ed`）。
