# Phase 3：link-existing 失败分支浏览器验收（LINK_IDENTITY_INVALID，隔离环境，2026-11-06）

代码基线：`feat/ontology-consolidation-p1` 当前工作树 HEAD `531f16de`。**结论：浏览器 5/5 PASS；确定性失败计划被后端以 `LINK_IDENTITY_INVALID` 拒绝，UI 显示对应中文错误、保留目标/来源/映射选择、可显式重试且无自动重发、pageErrors 空。固定实例零写零重启。**

> **本机等价验收**：认证为 loopback GoTrue 测试协议 fixture（账号/会话只落一次性库），不代表企业 SSO/生产 GoTrue；识别/来源登记/内核均为真实隔离实例。

## 1 环境与命令

| 项 | 值 |
| --- | --- |
| 后端 / 平台 / fixture | `http://127.0.0.1:3567` / 官方 dsh 隔离 `http://127.0.0.1:3568` / `http://127.0.0.1:3569` |
| PostgreSQL / Neo4j | 一次性库 `metaontoos_personal_ai_803d60c3fb`（drop 成功）/ 隔离 namespace `p1-e2e-803d60c3fb`（清空） |
| 内核种子 | active published v22（33 对象/38 关系/211 属性，sections 保留） |
| 失败任务种子 | `phase4-link-failure-task`：候选 `phase4-link-failure-candidate`，两个来源工作表 **CSV 与 DUP 的身份值均为 1/2（重复）**，结构合法（列 id/name/status、表头证据齐全） |
| 来源登记 | ① link 任务登记 CSV+Q2；② failure 任务经真实 `POST /api/data/registrations` 登记 CSV+DUP（200，provenance 指向 failure 任务） |

```bash
$env:E2E_BROWSER_SCRIPT='phase4-link-failure-browser.mjs'
node .local/phase3/e2e/run-e2e.mjs
```

## 2 PASS 清单（5/5，真实 Playwright）

| # | 验收点 | 证据 | 截图 |
| --- | --- | --- | --- |
| 1 | 隔离平台 fixture 登录 | 唯一本体工作台 | `phase4-link-failure-01-start.png` |
| 2 | 结构合法但身份重复的两来源 link 计划 | 勾选失败候选 → link 模式 → 目标 `object-create-28cde791…` → CSV(1/2) 与 DUP(1/2) 各自 sourceKey `id`、映射 `name→property-f73a…（sourceField=id）`；**预检 0 issue**、按钮可点 | `phase4-link-failure-02-plan.png`、`03-confirm.png` |
| 3 | 后端拒绝 + 中文错误 + 保留选择 + 不自动重发 | 命令返回 **`state=rejected`、code=`LINK_IDENTITY_INVALID`**（内核命令拒绝为 HTTP 200 的 command result，不是 HTTP 4xx）；UI 显示“**来源标识有重复或缺失，请核对来源文件的对象标识列**”，非通用 KERNEL_UNAVAILABLE；拒绝后仍保留 `mode=link-existing`、目标对象、`sourceKey=id`、`sourceField=id`，确认按钮仍可用；1.5s 静默窗口内命令请求数仍为 **1**（无自动重发） | `phase4-link-failure-04-error-retained.png` |
| 4 | 显式重试可再次提交（仍被拒绝） | 点击“核对采纳变更”再次确认 → 命令请求数 **2**（新增 1 次，均 `rejected/LINK_IDENTITY_INVALID`），错误信息仍为中文具体原因 | `phase4-link-failure-05-retry-rejected.png` |
| 5 | 页面健康 | `pageErrors=[]`、`consoleErrors=[]`、`failedResponses=[]`（失败为业务拒绝，非 HTTP/前端异常） | — |

关键机读值（`phase4-link-failure-report.json`）：`retained={mode:'link-existing',target:'object-create-28cde791…',sourceKey:'id',sourceField:'id',confirmDisabled:false}`；`commandRequestCountAfterRejection=1`；`retry.commandRequestCount=2`；两次响应均 `{httpStatus:200,state:'rejected',code:'LINK_IDENTITY_INVALID'}`。

## 3 失败语义说明（测试事实）

- 内核命令的“业务拒绝”通过 **HTTP 200 + `state:'rejected'` + `code`** 表达；`/commands` 的 `failedResponses` 为空是正确的，断言应基于 command result 的 `state/code` 而非 HTTP 状态码。
- 该失败由目标对象 reader 合并 CSV 与 DUP 两个绑定的来源行后出现重复记录标识触发（`LINK_IDENTITY_INVALID`）；UI 按错误码给出具体中文提示，并保留整份 link 计划供修正/重试。

## 4 迭代修正（非产品缺陷）

- 首轮把 DUP 文件并入 link 任务的一次 registration 请求 → 后端明确拒绝“所选文件尚未完整解析”（文件不属于该任务）；改为 **failure 任务单独登记 CSV+DUP** 后通过。
- 首轮按 HTTP 4xx 判定拒绝 → 实际为 HTTP 200/`state=rejected`；按 command result 语义修正断言。
- 提交按钮在识别面板内部滚动容器中仍用 DOM click 驱动（真实 React 事件），非产品交互缺陷。

## 5 清理记录

- 自身进程：`browser-check`/`dsh`/`api`/`build-platform`/`seed-kernel`/`seed-recognition`/`seed-phase4-extras`/`fake-gotrue` 全部结束；3567/3568/3569 已释放（listeners=0）。
- 一次性 PostgreSQL 库 `metaontoos_personal_ai_803d60c3fb`：`databaseDropped:true`；复查 `pg_database` 无 `metaontoos_personal_ai_*` 残留（leftover=0）。
- 隔离 Neo4j namespace `p1-e2e-803d60c3fb`：`namespaceDropped:true`。
- 固定实例：`fixedInstanceTouched:false`；固定 3103/3104、固定 Supabase/固定 PG、生产环境未重启未写入。
- 未 git 提交；产品代码/tracked 文件未改（仅 `.local/phase3/e2e/` 私有脚本 + 本目录 `phase4-link-failure-*` 新证据文件）；证据 JSON 已扫描无 secret。

## 6 产物路径（`docs/verification/2026-11-06-ontology-consolidation-e2e/`）

- 截图：`phase4-link-failure-01-start.png`、`02-plan`、`03-confirm`、`04-error-retained`、`05-retry-rejected`
- 机读证据：`phase4-link-failure-report.json`（checks/plan/rejection/uiError/retained/retry/commandResponses/请求计数）、`phase4-link-failure-e2e-summary.json`
- 脚本（私有 `.local/phase3/e2e/`）：`phase4-link-failure-browser.mjs`、`seed-phase4-extras.ts`（DUP 来源+失败任务）、`run-e2e.mjs`（failure 任务二次登记/脚本参数化/摘要分文件）

## 7 未验证边界

- 认证为 loopback GoTrue 协议 fixture（本机等价，不代表企业 SSO/生产 GoTrue）。
- 仅覆盖 **LINK_IDENTITY_INVALID**（重复记录标识）；`LINK_BINDING_CONFLICT`、`LINK_REQUIRED_MAPPING`、`LINK_SOURCE_CHANGED` 等其它 link 失败分支未在浏览器构造。
- 失败由一次性库种子数据（重复 id 1/2）触发；来源登记用真实 API + 一次性库构造数据集/行（非真实上传解析链路）。
- 重试验证只覆盖“再次提交同样被拒绝”，未构造“修正后重试成功”闭环（成功路径由 task-31/35/38 覆盖）。
