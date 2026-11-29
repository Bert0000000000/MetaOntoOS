# Round4 定向复测（重启后 · verify4-ui）

- 时间：2026-11-30 04:35–04:37（Asia/Shanghai）
- 实例：`http://127.0.0.1:3103`
- 构建：imageId `sha256:3d3146176772a0da3c4a1e727f10fc42de65d069407c2ca3e08681191fac43f2`，clientSha `8a44f53…`（领队通知 04:37 重启）
- 范围：仅 UI-03、UI-04、UI-06、F04；未改源码、未写数据
- 证据：`screens-ui-retest/`、`agent-ui-retest.json`

## 结果总览

| 项 | 结果 | 一句话 |
| --- | --- | --- |
| UI-03 dsh 功能开关 | **pass** | `dsh-version`/`dsh-runtime` 均 200；页面显示已应用 v44、v0.2.3-alpha.2；未提交保存 |
| UI-04 知识子串检索 | **pass** | “设备”返回 6 条结果，不再报“检索结果无效” |
| UI-06 业务对象 | **pass** | 记录表正常渲染，`INVALID_SEMANTIC_RESPONSE` 未复现 |
| F04 深链 | **fail** | 仍只显示“选择工作区/选择一个工作区开始”，点击无反应 |

## UI-03 · 共享配置 dsh 功能开关（pass）

- 操作：共享配置 → dsh 功能开关；等待加载，点击“重新检查”。
- URL：`/workbench`（客户端 tab 状态，非独立路由）。
- 可见文案：
  - `版本与更新 | 已是最新 | 当前运行版本 v0.2.3-alpha.2 | 来自已安装的官方包`
  - `官方同渠道版本 0.2.1-alpha.5（alpha 通道）`
  - `实例应用状态 | 已应用 | 已保存草稿 与已发布一致 | 已发布版本 v44 | 实例应用版本 v44`
  - `最近检查 2026/11/30 04:35:05 · 应用时间 2026/11/30 04:33:23`
  - 功能配置 11 行（规划模式、Goal、直接子 Agent 委派、AgentTeam、MCP、联网搜索、网页抓取、工作区文件编辑、命令执行、后台任务、日志上传）均显示已发布值/实例应用值；直接委派与 MCP 为禁用，其余允许。
  - 按钮：刷新配置、检查官方版本、核对并发布开关、回滚到上一生效版本。
- 关键请求：
  - `GET /metaontoos-platform/dsh-version` → **200**，`{"current":"0.2.3-alpha.2","status":"current","updateAvailable":false,...}`
  - `GET /metaontoos-platform/dsh-runtime` → **200**，`{"status":"applied","publishedVersion":44,"appliedVersion":44,...}`
- 保存：**未提交**。按“不要修改数据”约束，未点击“核对并发布开关”；按钮可达、草稿显示“与已发布一致”。保存路径本身本轮未验证，不记为缺陷。
- 对比：上一轮 404/409、待读取、全部待核验已消失。

## UI-04 · 知识库子串检索（pass）

- 操作：AI 中心 → 知识库；`检索知识库` 输入“设备” → 子串检索。
- 可见文案：
  - `子串检索结果 6`
  - 命中：`D3 资产来源验收`、`r4c-验收知识-1795983782905`、`设备维护说明`（4 个切片）
  - `已入库文档 5 | 上一页 第 1 / 1 页 下一页`
  - 之前失败文案“知识库返回的检索结果无效。”未出现。
- 关键请求：`POST /metaontoos-platform/knowledge-api/search` → **200**，响应 `{"items":[{"documentId":"6f41d4dc-…","title":"D3 资产来源验收","text":"…设备台账来源绑定验收。"},…]}`
- 说明：本次响应未显式暴露 pageSize 字段；分页控件与文档计数正常，检索主路径恢复。上一轮“请求只带 query”现象本轮未再作为失败判据（页面已返回结果）。

## UI-06 · 业务对象（pass）

- 操作：数据中心 → 业务对象；默认加载，再选择 `partner · 业务伙伴`。
- 可见文案：
  - `数据修订 69 · 授权修订 366`
  - 记录表列：`对象 / property-excel-demo-device-1015-code / -name / -category / 类型与修订`
  - 行：`DEMO-E003 | 演示输送机 | 输送设备 | object-excel-demo-device-1015 · 修订 1`
  - `INVALID_SEMANTIC_RESPONSE` 与“本体数据响应无效或与请求不一致”均未出现。
- 关键请求：`GET /metaontoos-platform/semantic-data-api/mapping/coverage?...` → **200**
- 对比：上一轮错误态消失；本轮默认查询即出表。

## F04 · 深链（fail）

- 操作：新标签打开 `http://127.0.0.1:3103/workbench/ontology/model` 与 `/workbench/data/catalog`，各等待 7s；点击“选择一个工作区开始”。
- 实际：
  - URL 保持深链路径不变；
  - DOM 仅 `选择工作区 | 选择一个工作区开始`；
  - 未渲染本体中心/数据目录；
  - 点击工作区入口后 URL 与文案都不变；
  - 两张截图尺寸一致（壳页面）。
- 证据：`screens-ui-retest/R-f04-model.png`、`R-f04-catalog.png`。
- 结论：F04 仍失败，与重启前一致；与 UI-03/04/06 的修复无关。

## 控制台

- 无 `pageerror`；console 无新增致命错误（仅既有 `remoteConnection/loginUrl` 403 噪音）。

## 与上一轮差异

| 项 | round4 首测 | 本次复测 |
| --- | --- | --- |
| UI-03 | fail（404/409） | **pass**（200，已应用 v44） |
| UI-04 | fail（检索结果无效） | **pass**（6 条结果） |
| UI-06 | fail（INVALID_SEMANTIC_RESPONSE） | **pass**（记录表正常） |
| F04 | fail（聊天壳） | **fail**（不变） |

## 证据清单

- `screens-ui-retest/R-ui03-dsh.png`
- `screens-ui-retest/R-ui04-knowledge.png`
- `screens-ui-retest/R-ui06-objects.png`
- `screens-ui-retest/R-f04-model.png`
- `screens-ui-retest/R-f04-catalog.png`
- `agent-ui-retest.json`（完整文案与请求摘要）
