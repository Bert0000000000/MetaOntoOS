# Phase 3：真实 UI 上传 xlsx/docx/pdf 合法路径（隔离环境，2026-11-06）

代码基线：当前工作树 HEAD `f1873d88`。**结论：真实 Playwright `setInputFiles` 一次选择 3 个合成文件（xlsx+docx+pdf）→「上传并解析」→ create 200、任务 parsed、三文件各自真实解析（xlsx 表格 / docx 文本块 / pdf 文本层）、sha256/字节/数据集持久化、UI 列表自动选中；固定实例零写零重启。**

> **本机等价验收**：认证为 loopback GoTrue 协议 fixture、对象存储为 loopback Supabase Storage 协议 fixture；上传入口/多格式解析/任务/持久化均为真实后端链路。所有测试文件为合成数据。

## 1 环境与命令

| 项 | 值 |
| --- | --- |
| 后端 / 平台 / fixtures | `http://127.0.0.1:3567` / 官方 dsh 隔离 `http://127.0.0.1:3568` / GoTrue `3569` / Storage `3570` |
| PostgreSQL / Neo4j | 一次性库 `metaontoos_personal_ai_2fdd2d841d`（drop）/ 隔离 namespace `p1-e2e-2fdd2d841d`（清空） |
| 内核种子 | active published v22（33 对象，sections 保留） |
| 命令 | `$env:E2E_BROWSER_SCRIPT='phase4-ui-upload-types-browser.mjs'; node .local/phase3/e2e/run-e2e.mjs` |

## 2 合成测试文件（均在 `.local/phase3/e2e/fixtures/`）

| 文件 | 字节 | 生成方式 | 内容 |
| --- | --- | --- | --- |
| `phase4-equipment.xlsx` | 1633 | 复用仓库测试夹具 `backend/tests/fixtures/recognition-equipment.xlsx`（合成） | 工作表「设备表」：设备编码/设备名称/位置编码，表头+2 行 |
| `phase4-equipment.docx` | 1118 | Python `zipfile` 生成最小 OOXML（合成） | 标题段 + 表格内 9 个段落（设备编号/名称/地点 + 2 行数据）+ 说明段 |
| `phase4-devices.pdf` | 719 | Node 手工生成最小文本 PDF（ASCII 文本层，合成） | `Equipment Ledger` / `Code Name Site` / `DEV-301 TestBenchA Site-1` / `DEV-302 DisconnectorB Site-2` |

## 3 UI 交互与解析结果（3/3 PASS）

真实入口：本体工作台 → 识别候选审核 → 「上传文档识别」区 → 真实 `input[type=file]` 用 **`setInputFiles` 一次选择 3 个文件**（状态“已选择 3 个文件：…”）→ 点**「上传并解析」**。

- `POST /ontology-api/recognition/tasks` **200**，任务 `20fec550…`，`status=parsed`，`files.length=3`，全部 `status=parsed`，`parser=ooxml-fxp-5.11.2/csv-7.0.3/pdfjs-6.4.299-v1`。
- **xlsx**：sha256 `d967e909…6fb5e`、1633 B、dataSetId `9e320ac1…60d98`；sheet「设备表」、headerRow=1、列 `设备编码,设备名称,位置编码`、**dataRowCount=2**；PG `recognition_data_sets` scope=original 且 sha 一致、`recognition_data_rows` **2 行**。
- **docx**：sha256 `750e71f3…a544`、1118 B、dataSetId `30b241c7…c1c67`；解析为 **11 个正文文本块**（首块“设备台账（合成测试数据）”，表格内段落按文本抽取），`tables=0`（产品解析器既定行为：docx 仅抽取正文段落，不解析表格）。
- **pdf**：sha256 `7680709c…ac768`、719 B、dataSetId `6c4dc74f…f2818`；解析为 **1 个文本块**，内容含 `DEV-301`（真实 pdfjs 文本层提取）。
- 原文件字节全部按内容寻址写入 loopback Storage fixture（1633/1118/719 B，sha 一致、可回读）。
- UI 任务列表出现该任务（`phase4-equipment.xlsx、phase4-equipment.docx、phase4-devices.pdf`，已解析）且 **`aria-pressed=true` 自动选中**。
- 页面健康：`pageErrors=[]`、`consoleErrors=[]`、`failedResponses=[]`。
- 内核未被隐式写入：`draftCount=0`、publishedCount=1、active 仍 v22。

截图：`phase4-ui-upload-types-01-workbench.png`、`02-files-selected.png`、`03-task-created.png`。

## 4 清理记录

- 自身进程：`browser-check`/`real-upload-verify`/`dsh`/`api`/`build-platform`/`seed-kernel`/`seed-recognition`/`seed-phase4-extras`/`fake-gotrue`/`fake-storage` 全部结束；3567–3570 释放（listeners=0）。
- 一次性 PostgreSQL 库 `metaontoos_personal_ai_2fdd2d841d`：`databaseDropped:true`；复查无 `metaontoos_personal_ai_*` 残留（leftover=0）。
- 隔离 namespace：`namespaceDropped:true`；Storage fixture 目录仅保留本次 workspace 记录（上一轮运行目录已清理）。
- 固定实例：`fixedInstanceTouched:false`；固定 3103/3104、固定 Supabase/PG/Storage、生产环境未重启未写入。
- 未 git 提交；产品代码未改（仅 `.local/phase3/e2e/` 私有脚本/夹具 + 本目录 `phase4-ui-upload-types-*` 证据文件）；证据 JSON 无 secret。

## 5 产物路径（`docs/verification/2026-11-06-ontology-consolidation-e2e/`）

- 截图：`phase4-ui-upload-types-01…03`
- 机读证据：`phase4-ui-upload-types-report.json`（checks/task 三文件解析结果/创建响应）、`phase4-ui-upload-types-kernel.json`（multiFile 逐文件 PG/存储校验 + kernel 状态）、`phase4-ui-upload-types-e2e-summary.json`
- 脚本/夹具（私有 `.local/phase3/e2e/`）：`phase4-ui-upload-types-browser.mjs`、`real-upload-verify.ts`（支持 `E2E_EXPECT_FILES` 多文件校验与 `E2E_VERIFY_FILE`）、`make-docx.py`、`make-pdf.mjs`、`parse-fixtures.ts`（本地解析预检）、`fixtures/`

## 6 未验证边界

- docx 仅验证正文段落抽取；**docx 表格不解析**（产品既定行为，`tables=[]`），若期望表格结构化需产品侧增强，未在本任务验证。
- pdf 仅验证文本层提取（手工最小 PDF）；扫描件/无文本层 PDF、加密或损坏文件未构造；中文文本层 PDF 未验证（手工生成器用 Helvetica，中文会乱码，故用 ASCII 合成文本）。
- 单任务 3 文件（低于 4 文件上限）；未逐个文件独立上传验证（同任务多文件一次提交已覆盖 files[] 各自解析）。
- xlsx 复用仓库测试夹具（合成数据），未再生成独立 xlsx。
- 候选生成/采纳仍受服务端识别 Agent/模型/推理连接配置限制（task-40 记录的 503 `INFERENCE_UNAVAILABLE`），本轮仍只验证到真实上传+解析+持久化+UI。
- 认证与对象存储为 loopback 协议 fixture（本机等价，非企业 SSO/固定 Supabase Storage）。
