# 2026-11-25 平台完整性验证与修复闭环（一轮）

本轮按“3 个域验证 + 1 个独立黑盒 + 1 个平台稳定性验证 → 分级 → 2 个修复 agent → 重建回归”执行，
目标是确认平台各中心与 dsh 宿主在本机固定实例（3103/3104）上可用、稳定。

## 结论

- 入口、鉴权、五个中心的主流程可用：登录、本体中心（对象/建模/发布/识别）、数据中心（目录/接入/业务对象/运算/运行记录/服务）、应用中心（提案/能力边界）、AI 中心（数字员工/知识库）、共享配置。
- 本轮修复的实质缺陷：全屏面板被聊天浮层遮挡（P0）、运行记录查询参数 422、推理入口畸形 JSON 被降级成 503、CSV 上传 409（宿主 Worker 上传绕过账号边界）、应用提案 403 裸码、业务对象目录永久加载态、识别任务列表失败被吞、识别失败清空历史候选、引擎结果无效时无定位信息、Windows 下租约被已死 manager 永久占用。
- 回归脚本 `D:/Hermes/Runtime/MetaOntoOS/development/reverify-round3.mjs` 在 `runningRevision=860e6ed3` 上 4 轮打磨后 **6/6 通过**：
  1. 创建对话框为 `:modal` 原生 dialog，`elementFromPoint` 命中自身主按钮（`_1Nd1VW_primary`），Escape 关闭；
  2. `GET /ai-api/runs?limit=30` → 200；
  3. `window.__DSH_FILE_UPLOAD__` 注入为 function；
  4. 业务对象目录 catalog 200、无永久 loading，失败时有「重新读取」；
  5. 识别任务列表 20 条；
  6. 识别分析 `POST /recognition/tasks/<id>/start` 200，任务终态 `ready`、候选 4 个。

## 验证方法与产物

| 角色 | 范围 | 产物 |
| --- | --- | --- |
| verify-ontology | 本体中心落地/对象/建模/关系/发布 + 识别上传→分析→采纳→重分析 | `integrity/ontology/round2-report.md`、`shots2/` |
| verify-data-app | 数据中心六入口、应用中心、AI 中心、跨域一致性（27 例） | `integrity/data-app/round2-report.md` |
| verify-platform | dev:status、health、网关鉴权矩阵、personal runtime、dsh origin、会话、门禁、日志 | `integrity/platform/` |
| blackbox | 不参考他人结论的全平台黑盒（12 条流程） | `integrity/blackbox/round2-report.md` |

边界：验证只覆盖本机固定实例与本地等价数据，未覆盖生产拓扑、多租户并发与真实业务数据；`npm run test:db` 需要专用验收库，未在本轮执行。

## 修复

按提交顺序（均在 `main`）：

| 提交 | 内容 |
| --- | --- |
| `9eb6d2b5` | 适配 dsh 0.2.3：不再在 handler 内调用 `connection.admit`（400 空响应根因）、员工团队 spawner 走 `subagents.startActivation`、`presentAs` 能力探测 |
| `65d42ffc` | 个人运行时租约：Windows 下 EPERM 不再被误判为存活，已退出 manager 的租约可回收 |
| `092fc8ad` | 分析失败时保留上一次成功 run 的候选与问题，不再把可用版本清空 |
| `e2ca0c89` | 识别面板：任务列表失败可见并可重试、候选数与失败 run 来源提示 |
| `9f19dc61` | 引擎适配：无效引用错误带结构定位，不插入模型原文 |
| `ad27bbd1` | 用真实 dsh 0.2.3 web server 锁定 admission 兼容层（6 用例×5 次） |
| `12b6ccd0` | 记录面板与引擎诊断硬化 |
| `adf1c79b` | 运行记录 `limit` 接受整数字符串、5xx 记录脱敏 cause、57014/55P03 → 503 `DATA_BUSY`；推理入口非法 JSON → 400 `INVALID_JSON`、非法引擎请求 → 422；CSV 上传补 `__DSH_FILE_UPLOAD__` 钩子（宿主 Worker 上传改走页面 fetch，携带账号边界头） |
| `860e6ed3` | 三处全屏面板改原生 `<dialog>` + `showModal()`（修复浮层遮挡）；应用中心 403 映射为能力引导；业务对象目录 10s 超时 + 重试；识别面板空态与候选数统一 |

## 遗留与已知边界

1. **P2 草稿工作台陷阱**（未修）：`OntologyModelWorkspace.tsx:117-120` 由 `session.snapshot.editor` 决定渲染工作台还是对象列表；「新建本体 → 创建对象 → Escape」只关对话框不关编辑器，会话内没有「放弃草稿/返回目录」入口，只能刷新页面。复现步骤已记录，修复需产品决策（丢弃草稿的语义与服务端草稿清理）。
2. **后端测试门禁需要环境变量**：18 个用例在模块顶层要求 `METAONTOOS_ACCEPTANCE_MUTATIONS=true`，否则 fail-loud；这是防误改真实库的设计，不是缺陷，但需要在开发/CI 文档中写清。
3. **Neo4j 端口文档漂移**：运行时配置是 `127.0.0.1:57443`，部分旧文档仍写 56643，黑盒按旧端口探测得到“未监听”的假阴性。
4. **dsh 稳定性**：实例曾被宿主回收两次（07:33、10:56，约 10 小时无自愈）；本轮凭 `npm run dev:restart` 恢复，未改自愈机制。个人运行时容器无 `HEALTHCHECK`、`platform.log` 无时间戳、stale 容器/网络无 GC，均为 P2 运维项。
5. 知识库 3 条标题 U+FFFD 为 2026-11-02 入库时的历史编码问题（库内 `ef bf bd`），未改数据，仅在报告中登记。

## 复跑

```bash
npm run dev:status                     # 期望 platformRunning/apiRunning=true、12b6ccd0+
node D:/Hermes/Runtime/MetaOntoOS/development/reverify-round3.mjs
```

脚本退出码非 0 或 `steps[].ok=false` 即为回归失败；截图在 `development/verification-shots/r3-*.png`。
