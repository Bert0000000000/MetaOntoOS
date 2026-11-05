# Phase 3：真实上传解析→识别候选→采纳 浏览器链路（隔离环境，2026-11-06）

代码基线：当前工作树 HEAD `30a73dba`（任务书 `80bb0559`；期间含修复提交 `88385f93 fix(recognition): keep intake writes available under retired modeling`）。**结论：真实上传→真实解析→持久化 PASS（5/5 浏览器检查 + 内核/PG 校验 PASS）；分析/候选步骤被服务端模型配置阻塞（503 INFERENCE_UNAVAILABLE），未产生候选、未做采纳/内核 draft；已按任务允许的退回范围如实记录，未用种子/mock 冒充。**

> **本机等价验收**：认证为 loopback GoTrue 协议 fixture、对象存储为 loopback Supabase Storage 协议 fixture（上传原文件字节落 `.local/phase3/e2e/storage`）；识别任务创建/CSV 解析/数据集与行持久化/内核读取均为真实后端链路。

## 1 环境与命令

| 项 | 值 |
| --- | --- |
| 后端 / 平台 / fixtures | `http://127.0.0.1:3567` / 官方 dsh 隔离 `http://127.0.0.1:3568` / GoTrue fixture `3569` / Storage fixture `3570` |
| PostgreSQL / Neo4j | 一次性库 `metaontoos_personal_ai_cf6f976f16`（drop）/ 隔离 namespace `p1-e2e-cf6f976f16`（清空） |
| 内核种子 | active published v22（33 对象，sections 保留） |
| 上传数据 | 合成 CSV `phase4-devices.csv`（79 B）：`设备编号,名称,地点` + `DEV-001,泵站A,一号站` / `DEV-002,阀门B,二号站` |
| 命令 | `$env:E2E_BROWSER_SCRIPT='phase4-real-upload-browser.mjs'; node .local/phase3/e2e/run-e2e.mjs` |

## 2 真实上传与解析结果（PASS）

- `POST /metaontoos-platform/ontology-api/recognition/tasks`（真实 host 转发边界，UI 同款服务契约）返回 **200**，任务 `090546ba-85e3-468e-a96a-f3f8f8004f91`，status=`parsed`。
- 文件：`phase4-devices.csv`、status=`parsed`、size=79、sha256=`c45f39dd…84d21`、dataSetId=`4ea83b51…68ae2`；1 工作表（CSV）/1 解析表，headerRow=1，**dataRowCount=2**，列为 `设备编号,名称,地点`，解析行值为 `DEV-001/泵站A/一号站`、`DEV-002/阀门B/二号站`（来自真实解析器，非种子）。
- PG 持久化（real-upload-kernel.json）：`recognition_tasks` payload files 一致；`recognition_data_sets` scope=original、sha256 一致；`recognition_data_rows` **2 行**。
- 对象存储持久化：原文件字节已按内容寻址写入 loopback Storage fixture（workspace=`p1-e2e-cf6f976f16`、sha256 同上、79 B），可回读。
- 内核未被隐式写入：`draftCount=0`、active 仍 v22（上传不产生 draft）。

## 3 真实识别面板（PASS，截图）

工作台「识别候选审核」面板真实列出该任务：`phase4-devices.csv 已解析 · 修订 0`（与其它种子任务并列），页面无 pageErrors/consoleErrors/failedResponses。
截图：`phase4-real-upload-01-workbench.png`、`02-task-created.png`、`03-panel-real-task.png`。

## 4 分析/候选步骤：服务端模型配置阻塞（未 mock）

真实调用 `POST …/recognition/tasks/<id>/start`（rev 0）返回 **503 `INFERENCE_UNAVAILABLE`**：“文件已解析；请在服务端配置本体识别 Agent、模型与推理连接后重试。”。
- 根因：隔离 API 配置无 `recognitionBridge`（analyzer 需要 loopback recognition bridge + AI 模型/推理连接）；Python reverse-ontology runner 存在、engine-process 可启动，但 concepts/mapping/refine 阶段需要模型 completion 回调，本机隔离环境未接模型网络。
- 因此**未生成候选、未采纳、未产生 auto-* draft、未发布**；按要求未构造假候选/假模型。截图 `phase4-real-upload-04-analysis-attempt.png`。

## 5 退役闸门回归修复验证

- 修复前首轮：真实 create 返回 **410 `LEGACY_MODELING_RETIRED`**（retired 闸门 blanket 拦截 intake 写入）——产品回归，已由 `88385f93` 修复。
- 修复后：同上 create 返回 **200**；仅 legacy adopt 仍 410（未在本链路触发）。中间一轮曾出现一次 500 `PERSISTENCE_FAILED`（伴随 502/ERR_INCOMPLETE_CHUNKED_ENCODING，指向后端进程被并发工作打断），干净重跑通过，属环境干扰非产品缺陷。

## 6 清理记录

- 自身进程：`browser-check`/`real-upload-verify`/`dsh`/`api`/`build-platform`/`seed-kernel`/`seed-recognition`/`seed-phase4-extras`/`fake-gotrue`/`fake-storage` 全部结束；3567–3570 已释放（listeners=0）。
- 一次性 PostgreSQL 库 `metaontoos_personal_ai_cf6f976f16`：`databaseDropped:true`；复查 `pg_database` 无 `metaontoos_personal_ai_*` 残留（leftover=0）。
- 隔离 Neo4j namespace：`namespaceDropped:true`；Storage fixture 目录仅保留本次 workspace 记录（旧失败运行目录已清理）。
- 固定实例：`fixedInstanceTouched:false`；固定 3103/3104、固定 Supabase/PG/Storage、生产环境未重启未写入。
- 未 git 提交；产品代码未改（仅 `.local/phase3/e2e/` 私有脚本 + 本目录 `phase4-real-upload-*` 证据文件；先前提交 `30a73dba` 的同一组证据已被本轮成功结果覆盖为未提交修改，由 lead 统一处理）；证据 JSON 无 secret。

## 7 产物路径（`docs/verification/2026-11-06-ontology-consolidation-e2e/`）

- 截图：`phase4-real-upload-01-workbench.png`、`02-task-created.png`、`03-panel-real-task.png`、`04-analysis-attempt.png`
- 机读证据：`phase4-real-upload-report.json`（checks/task 解析结果/panelText/analyzeAttempt）、`phase4-real-upload-kernel.json`（PG task/file/dataset/rows + storage 字节 + kernel 状态）、`phase4-real-upload-e2e-summary.json`
- 脚本（私有 `.local/phase3/e2e/`）：`phase4-real-upload-browser.mjs`、`real-upload-verify.ts`、`fake-supabase-storage.mjs`、`run-e2e.mjs`（objectStorage 配置 + storage fixture + 脚本参数化）

## 8 未验证边界（重要）

- **候选生成/采纳/内核 draft 未验证**：被服务端识别 Agent/模型/推理连接配置阻塞（503 INFERENCE_UNAVAILABLE）；Python 引擎的 concepts/mapping/refine 阶段需要真实模型回调，本机未配置。
- **无可见 UI 上传入口**：当前单工作台内 `ObjectDirectoryPage` 的“上传文档识别”仅打开识别审核面板，面板内没有 `input[type=file]`/上传表单（旧入口已随 legacy 页退役）。本次“真实上传”走产品官方 host 转发契约（与 UI 同一 `createHttpRecognitionService.create` 请求体），后端链路为真实；**UI 文件选择器上传未验证，属产品入口缺口**。
- 对象存储为 loopback Supabase Storage 协议 fixture（协议边界测试替身），非固定 Supabase Storage；CSV 为合成数据。
- 未覆盖多文件/多工作表真实上传、解析失败分支、候选采纳与发布。
