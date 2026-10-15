# 文档辅助本体识别

本功能有两个入口，使用相同的持久化任务与候选审核流程。

- 在本体创建区选择“上传文档识别”，上传后核对解析预览、工作表、表头和范围，再发起识别。
- 在官方 dsh 对话框附加文件，由 Agent 调用 `ontology_recognition_*` 工具创建识别任务，并返回审核链接。

原文件、解析结果、识别运行和候选由业务后端保存。人工编辑并选择候选后，采纳操作写入本体草稿；正式发布沿用已有核对与发布流程。Agent 工具没有采纳或发布权限。

## 配置

固定开发入口通过根目录 `npm run dev:restart` 启动。启动器读取已有私有业务配置，并给 API 与 dsh 子进程传入以下参数：

| 参数 | 用途 |
| --- | --- |
| `METAONTOOS_RECOGNITION_ORIGIN` | 实际 dsh 的回环地址，例如 `http://127.0.0.1:3103` |
| `METAONTOOS_RECOGNITION_TOKEN` | 识别专用服务令牌；由启动器从私有配置派生，不进入浏览器 |
| `METAONTOOS_API_CONFIG` | API 私有配置文件 |
| `METAONTOOS_ONTOLOGY_CONFIG` | dsh 业务代理使用的同一私有配置 |

API 也支持私有配置的 `recognitionBridge: {origin, token}`。独立启动时必须同时配置服务端和 dsh 的识别参数，且识别令牌须与业务 API 令牌不同。未配置时保留解析任务并明确返回模型不可用，不生成替代候选。

模型提供方、模型和凭据继续由 dsh 的模型配置管理。识别任务固定使用发起时的实际模型配置，记录模型、Agent 会话、技能版本和执行信息。更换模型后可重新发起识别。该版本采用单 Agent，不要求开启 AgentTeam 或配置 Workflow。

对话工具会将浏览器核验的账号绑定到当前原生会话，并在每次业务请求前复核。只读取该会话已接纳的附件，不接收模型声明的用户、工作区、凭据或主机文件路径。现有账号模式下，原生会话沿用可信管理员准入边界；这不扩展为企业级多用户原生会话隔离。

## 文件与失败恢复

支持 XLSX、UTF-8 CSV、DOCX 和可提取文字的 PDF。每个文件最多 8 MiB，每次最多 4 个文件、总计 16 MiB。解析器限制解压后大小、表格行列、预览数量和执行时间；不执行公式、宏、脚本、外链或 OCR。

表格统计由代码计算，AI 基于已解析内容提出候选。每条候选包含原文件哈希、工作表或文本位置、原文及推断说明。候选与原文不符时后端拒绝保存。

解析失败、模型失败、取消与冲突保留原文件和任务。模型内容并发变化时，页面需读取最新本体，保留候选编辑，并由用户确认已核对后重试。采纳按所选候选原子提交；同一请求的重试返回已保存结果。部分采纳后可继续审核剩余候选。

## 验证边界

数据库测试使用独立 UUID 工作区；浏览器故障及成功 fixture 仅用于明确的隔离验收。正式启动路径没有 fixture 开关或失败后回退。

真实集成证据必须包括文件上传、实际模型运行、候选保存、人工审核采纳以及新的 API/数据库读回。仅模型连通探测、页面渲染或返回 HTTP 200 不构成完整验收。

## 2026-10-15 验收记录

功能代码 `ea5a135` 已完成两条入口的实际模型验收，整批复审及修复复审通过。创建区使用真实 XLSX，对话区使用官方附件上传的 CSV；两条路径均实际调用 `deepseek-official / deepseek-flash`，记录实际技能、配置、原生会话与持久化日志哈希。原生对话返回的完整同源审核链接已实际点击进入共同审核页面，人工编辑并采纳后仍为未发布草稿。

- [验收汇总与执行标识](../../integrations/dsh-workbench/verification/ontology-recognition/acceptance.json)：12 项隔离 fixture 浏览器检查、11 项实际模型浏览器检查，两个 UUID 测试工作区均已清理。
- [实际模型浏览器记录](../../integrations/dsh-workbench/verification/ontology-recognition/live/browser-report.json)：原生附件引用与工具结果关联、实际运行、可点击审核链接、编辑采纳和刷新；原件哈希、任务及本体快照均与新 API/PostgreSQL 读取一致。
- [隔离浏览器记录](../../integrations/dsh-workbench/verification/ontology-recognition/fixture/browser-report.json)：含真实范围请求成功、非首列对齐、相同候选 ID 的新结果隔离、部分采纳、并发变化确认、未知响应的同请求重试、取消、失败恢复、移动端与主题。其 AI 输出为明确 fixture，正式路径不使用它。
- 本地检查：后端 92/92；前端、脚本、dsh 与原型共 698/698；前后端类型检查及构建通过。CI 与最终合入状态见 [PR #4](https://github.com/Bert0000000000/MetaOntoOS/pull/4)，本地实际模型验收与远端 CI 分别留证。

复现隔离浏览器验收时，先构建前端和 dsh 平台客户端，再显式设置 `METAONTOOS_ACCEPTANCE_MUTATIONS=true` 并运行 `node scripts/recognition-acceptance.mjs --fixture` 或 `--live`。启动器只使用空闲的 3133/3134 端口、独立 UUID 工作区和私有临时 home；结束后停止自有进程，移除临时凭据与配置，按该 UUID 清理数据库。`--live` 使用已有受信配置中的实际模型凭据；不向 CI 提供模型密钥。
