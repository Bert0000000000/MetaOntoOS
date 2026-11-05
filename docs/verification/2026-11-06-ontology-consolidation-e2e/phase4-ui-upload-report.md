# Phase 3：真实 UI 文件选择器上传浏览器验收（隔离环境，2026-11-06）

代码基线：当前工作树 HEAD `bb73c4dc feat(recognition): add file upload entry to the review panel`（任务书 `6b2c5f40` 之后以最新为准）。**结论：真实 Playwright `setInputFiles` → “上传并解析” → 任务 parsed/列表自动选中/持久化 PASS；三类客户端校验分支（.txt、超大、>4 个）中文错误且**不发 create**；pageErrors 空。固定实例零写零重启。**

> **本机等价验收**：认证为 loopback GoTrue 协议 fixture、对象存储为 loopback Supabase Storage 协议 fixture；上传入口/解析/任务/数据集/对象持久化均为真实后端链路。

## 1 环境与命令

| 项 | 值 |
| --- | --- |
| 后端 / 平台 / fixtures | `http://127.0.0.1:3567` / 官方 dsh 隔离 `http://127.0.0.1:3568` / GoTrue `3569` / Storage `3570` |
| PostgreSQL / Neo4j | 一次性库 `metaontoos_personal_ai_57e6cbb646`（drop）/ 隔离 namespace `p1-e2e-57e6cbb646`（清空） |
| 内核种子 | active published v22（33 对象，sections 保留） |
| 上传数据 | 合成 CSV `phase4-ui-devices.csv`（85 B）：`设备编号,名称,地点` + `DEV-101,冷却塔A,一号站` / `DEV-102,配电柜B,二号站` |
| 命令 | `$env:E2E_BROWSER_SCRIPT='phase4-ui-upload-browser.mjs'; node .local/phase3/e2e/run-e2e.mjs` |

## 2 UI 交互与结果（6/6 PASS）

真实入口：本体工作台 → 识别候选审核面板 → 「上传文档识别」区（`aria-label="上传识别文件"`）→ 真实 `input[type=file][aria-label="选择识别文件"]` 用 Playwright **`setInputFiles`** 选择 CSV → 状态“已选择 1 个文件：phase4-ui-devices.csv” → 点击**「上传并解析」**。

| # | 验收点 | 证据 |
| --- | --- | --- |
| 1 | 隔离平台 fixture 登录 | 唯一本体工作台 |
| 2 | 真实 UI 选择 + 上传 | 未选文件时按钮禁用；选文件后启用；点击后 `POST /ontology-api/recognition/tasks` **200**；任务 `95213380…` status=**parsed**；文件 `phase4-ui-devices.csv` parsed、sha256 `038d5a84…407b`、dataSetId `ff65319d…1ea5`、1 解析表（CSV）、列 `设备编号/名称/地点`、**dataRowCount=2**；面板任务列表出现该任务且 **`aria-pressed=true` 自动选中**；成功提示“已上传并解析识别任务…” |
| 3 | `.txt` 校验 | 中文错误“支持 .xlsx、.csv、.docx 和可提取文字的 .pdf。”（`role=alert`），按钮回到禁用，`create` 请求数不变 |
| 4 | 超大文件（9 MiB） | 中文错误“每个文件应非空且不超过 8 MiB。”，不发 create |
| 5 | 超过 4 个文件（5 个） | 中文错误“请选择 1 至 4 个文件。”，不发 create |
| 6 | 页面健康 | `pageErrors=[]`、`consoleErrors=[]`、`failedResponses=[]`；**create 请求总数 = 1（仅合法上传，错误分支零发送）** |

截图：`phase4-ui-upload-01-workbench.png`、`02-file-selected.png`、`03-task-created.png`、`04-invalid-txt.png`、`05-oversized.png`、`06-too-many.png`。

## 3 持久化与内核状态（`phase4-ui-upload-kernel.json`）

- PG：`recognition_tasks` payload status=parsed，files 与 UI 一致；`recognition_data_sets` scope=original、sha256 与文件一致；`recognition_data_rows` **2 行**。
- 对象存储：原文件字节按内容寻址写入 loopback Storage fixture（workspace=`p1-e2e-57e6cbb646`、sha256 `038d5a84…407b`、85 B，可回读）。
- 内核未被隐式写入：`draftCount=0`、publishedCount=1、active 仍 v22。上传本身不产生 draft/候选；候选生成仍受服务端模型配置限制（见 task-40 的 503 `INFERENCE_UNAVAILABLE` 边界，本轮未重复调用分析）。

## 4 清理记录

- 自身进程：`browser-check`/`real-upload-verify`/`dsh`/`api`/`build-platform`/`seed-kernel`/`seed-recognition`/`seed-phase4-extras`/`fake-gotrue`/`fake-storage` 全部结束；3567–3570 已释放（listeners=0）。
- 一次性 PostgreSQL 库 `metaontoos_personal_ai_57e6cbb646`：`databaseDropped:true`；复查无 `metaontoos_personal_ai_*` 残留（leftover=0）。
- 隔离 namespace：`namespaceDropped:true`；Storage fixture 目录仅保留本次 workspace 记录（上一轮运行目录已清理）。
- 固定实例：`fixedInstanceTouched:false`；固定 3103/3104、固定 Supabase/PG/Storage、生产环境未重启未写入。
- 未 git 提交；产品代码未改（仅 `.local/phase3/e2e/` 私有脚本 + 本目录 `phase4-ui-upload-*` 证据文件）；证据 JSON 已扫描无 secret。

## 5 产物路径（`docs/verification/2026-11-06-ontology-consolidation-e2e/`）

- 截图：`phase4-ui-upload-01…06`
- 机读证据：`phase4-ui-upload-report.json`（checks/createResponse/task/validation/createRequestCount/pageErrors）、`phase4-ui-upload-kernel.json`（PG task/file/dataset/rows + storage 字节 + kernel 状态）、`phase4-ui-upload-e2e-summary.json`
- 脚本（私有 `.local/phase3/e2e/`）：`phase4-ui-upload-browser.mjs`、`real-upload-verify.ts`（支持 `E2E_VERIFY_FILE` 区分证据文件）、`run-e2e.mjs`（ui-upload 前缀参数化）

## 6 未验证边界

- 有效上传仅覆盖 **CSV**；`.xlsx`/`.docx`/`.pdf` 合法上传与解析未逐一验证（仅校验分支覆盖 .txt 拒绝）。
- 合计 >16 MiB 分支未单独构造（单文件 >8 MiB 已覆盖尺寸分支）；解析失败（parse-failed）文件未构造。
- 上传「进行中按钮禁用」只断言了未选文件禁用与校验失败后禁用，未对上传中瞬时状态做抓取断言。
- 候选生成/采纳仍受服务端识别 Agent/模型/推理连接配置限制（task-40 已记录 503 `INFERENCE_UNAVAILABLE`），本轮只验证到“真实上传+真实解析+持久化+UI 列表/选中”。
- 认证与对象存储为 loopback 协议 fixture（本机等价，非企业 SSO/固定 Supabase Storage）。
