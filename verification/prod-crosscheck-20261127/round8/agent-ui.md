# Round 8 · 工作台 UI 独立复测（agent-ui）

- 生成时间：2026-11-30T03:32:33.517Z
- 环境：http://127.0.0.1:3103 · Chrome/158.0.8127.37 · 1440x900
- 版本：HEAD `1299f5daba58bef1c96d07677c226d1ed94f126e`，运行标签 `c33a3314cf26bd60848adeeda570ccd5d51eb03f`（标签滞后，行为已含 0a447607 修复）
- 会话：GET `/metaontoos-platform/auth/dev-login` → 303 `/workbench` + `metaontoos_session` cookie

## 汇总

| states | pass | fail | blocked | P0 | P1 | P2 | P3 | consoleErrors |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 27 | 27 | 0 | 0 | 0 | 0 | 0 | 3 | 0 |

截图 15 张：`screens-ui8/01-root-home.png`、`screens-ui8/02-ontology.png`、`screens-ui8/03-data-catalog.png`、`screens-ui8/09-data-objects.png`、`screens-ui8/10-data-issues.png`、`screens-ui8/11-data-runs.png`、`screens-ui8/12-data-service.png`、`screens-ui8/07-data-bottom.png`、`screens-ui8/04-ai-knowledge.png`、`screens-ui8/13-ai-employees.png`、`screens-ui8/08-ai-knowledge-bottom.png`、`screens-ui8/05-application.png`、`screens-ui8/14-app-orchestration.png`、`screens-ui8/06-shared.png`、`screens-ui8/15-shared-roles.png`

## 逐项结果

| id | 分组 | 状态 | 检查项 | 关键证据 | 截图 |
| --- | --- | --- | --- | --- | --- |
| C01 | home | PASS | 根路径 /workbench 落到平台首页 HOME | iframeLoaded=true; iframeSample=34 本体对象 39 业务关系 212 本体属性 ◎ 2D 切换 3D ▶ 动效已暂停 + − ⊡ 业务伙伴 业务事项 业务资源 演示设备 5fbd5a56 演示设备 9c30255e 演示设备 6e899ccb 演示设备 ed14793c Excel演示设备1015 Excel演示车间1015 物料 产成品 BOM 设备信息 仓库 货位 工艺路线主体 工艺; bodyLe | [01-root-home.png](screens-ui8/01-root-home.png) |
| C02 | ontology | PASS | 深链 /workbench/ontology/model 落到本体中心 | url=/workbench; h1=["本体列表"]; bodyLen=1970 | [02-ontology.png](screens-ui8/02-ontology.png) |
| C03 | data | PASS | 深链 /workbench/data/catalog 落到数据中心·数据目录 | url=/workbench; h1=["数据目录"]; bodyLen=3880 | [03-data-catalog.png](screens-ui8/03-data-catalog.png) |
| C04 | data | PASS | 数据中心入口「数据接入」可切换 | url=/workbench; current=数据接入; h1=["数据接入"]; bodyLen=3643 | — |
| C05 | data | PASS | 数据中心入口「业务对象」可切换 | url=/workbench; current=业务对象; h1=["业务对象"]; bodyLen=7849 | [09-data-objects.png](screens-ui8/09-data-objects.png) |
| C06 | data | PASS | 数据中心入口「待处理」可切换 | url=/workbench; current=待处理; h1=["待处理"]; bodyLen=1896 | [10-data-issues.png](screens-ui8/10-data-issues.png) |
| C07 | data | PASS | 数据中心入口「数据运算」可切换 | url=/workbench; current=数据运算; h1=["数据运算"]; bodyLen=2350 | — |
| C08 | data | PASS | 数据中心入口「运行记录」可切换 | url=/workbench; current=运行记录; h1=["运行记录"]; bodyLen=12782 | [11-data-runs.png](screens-ui8/11-data-runs.png) |
| C09 | data | PASS | 数据中心入口「数据服务」可切换 | url=/workbench; current=数据服务; h1=["数据服务"]; bodyLen=5292 | [12-data-service.png](screens-ui8/12-data-service.png) |
| C10 | data | PASS | 数据中心滚到底部不被聊天浮层遮挡 | sc={"cls":"moo-data-page","st":537,"sh":1210,"ch":673,"maxed":true,"rect":{"top":49,"bottom":722,"left":280,"right":1440}}; lastRow={"text":"☆ 采购订单主体 尚未填写用途说明 表格 · 采购订单主体 · 已保存 70 行 数据 · 可查看 未登记 2026/10/16 13:15:13 副本应用本 | [07-data-bottom.png](screens-ui8/07-data-bottom.png) |
| C11 | ai | PASS | 深链 /workbench/ai/knowledge 落到 AI 中心·知识库 | url=/workbench; areas=[{"id":"employees","text":"数字员工","current":null},{"id":"knowledge","text":"知识库","current":"page"},{"id":"connections","text":"A2A / MCP 连接","current":null},{"id":"tasks","text":"任务与测评","current":nul | [04-ai-knowledge.png](screens-ui8/04-ai-knowledge.png) |
| C12 | ai | PASS | AI 中心切换到数字员工 | areas=[{"id":"employees","text":"数字员工","current":"page"},{"id":"knowledge","text":"知识库","current":null},{"id":"connections","text":"A2A / MCP 连接","current":null},{"id":"tasks","text":"任务与测评","current":null}]; h1=["AI 中心" | [13-ai-employees.png](screens-ui8/13-ai-employees.png) |
| C13 | ai | PASS | AI 中心切回知识库 | current=knowledge; bodyLen=733 | — |
| C14 | ai | PASS | 知识库滚到底部不被聊天浮层遮挡 | sc={"cls":"moo-ai-page moo-employee-page","st":296,"sh":1018,"ch":722,"maxed":true,"rect":{"top":0,"bottom":722,"left":280,"right":1440}}; lastChild={"text":"知识库 知识接入必须引用数据中心资产或数据集；入库时记录来源与来源摘要。文档按空行分段、每段最多 800 字切片，同一内容不 | [08-ai-knowledge-bottom.png](screens-ui8/08-ai-knowledge-bottom.png) |
| C15 | application | PASS | 深链 /workbench/application 落到应用中心 | url=/workbench; h1=["提案、人工确认与执行"]; tabs=[{"text":"业务提案","pressed":"true"},{"text":"应用编排","pressed":"false"}] | [05-application.png](screens-ui8/05-application.png) |
| C16 | application | PASS | 应用中心 · 应用编排视图可切换 | tabs=[{"text":"业务提案","pressed":"false"},{"text":"应用编排","pressed":"true"}]; bodyLen=541 | [14-app-orchestration.png](screens-ui8/14-app-orchestration.png) |
| C17 | shared | PASS | 深链 /workbench/shared 落到共享配置 | url=/workbench; h1=["成员与身份"]; tabs=[{"text":"成员与身份","current":"page"},{"text":"角色与授权","current":null},{"text":"执行策略","current":null},{"text":"凭据引用","current":null},{"text":"公共参数","current":null},{"text":"品牌与外观","current" | [06-shared.png](screens-ui8/06-shared.png) |
| C18 | shared | PASS | 共享配置主题「成员与身份」可切换 | current=成员与身份; h1=["成员与身份"]; bodyLen=3269 | — |
| C19 | shared | PASS | 共享配置主题「角色与授权」可切换 | current=角色与授权; h1=["角色与授权"]; bodyLen=2125 | [15-shared-roles.png](screens-ui8/15-shared-roles.png) |
| C20 | shared | PASS | 共享配置主题「执行策略」可切换 | current=执行策略; h1=["执行策略"]; bodyLen=1308 | — |
| C21 | shared | PASS | 共享配置主题「凭据引用」可切换 | current=凭据引用; h1=["凭据引用"]; bodyLen=920 | — |
| C22 | shared | PASS | 共享配置主题「公共参数」可切换 | current=公共参数; h1=["公共参数"]; bodyLen=452 | — |
| C23 | shared | PASS | 共享配置主题「品牌与外观」可切换 | current=品牌与外观; h1=["品牌与外观"]; bodyLen=408 | — |
| C24 | shared | PASS | 共享配置主题「dsh 功能开关」可切换 | current=dsh 功能开关; h1=["dsh 功能开关"]; bodyLen=1757 | — |
| C25 | shared | PASS | 共享配置主题「变更记录」可切换 | current=变更记录; h1=["变更记录"]; bodyLen=297 | — |
| C26 | console | PASS | 无 console.error / pageerror | console.error=[]; pageerror=[]; logErrors=37; http>=400=25 | — |
| C27 | screenshots | PASS | 截图交付完整（5 中心 + 根/数据底/AI 底） | count=15; files=01-root-home.png,02-ontology.png,03-data-catalog.png,09-data-objects.png,10-data-issues.png,11-data-runs.png,12-data-service.png,07-data-bottom.png,04-ai-knowledge.png,13-ai-employees.png,08-ai-knowledge- | — |

## 底部避让实测

- 数据中心：容器 `722` / 浮层顶 `746` / 最后一行可见底 `423`（安全区 24px）
- AI 知识库：容器 `722` / 浮层顶 `746` / 最后内容卡可见底 `494`（安全区 24px）

## Findings

- **P3 · F-APP-SHARED-OVERLAP** 应用中心/共享配置内容可延伸到聊天浮层下方（本轮范围外观察）
  - 共享配置滚动容器 bottom=900，聊天浮层 top=746；应用中心内容宽 734 居中，浮层同样覆盖内容区（explore2 实测 composer top=746、scroller bottom=900）。数据中心与 AI 中心已有 178px 底部安全区，本轮验收不包含 APP/SHARED 的浮层避让，记录供下一轮评估。
- **P3 · F-REVISION** 运行版本标签与 HEAD 不一致（行为已验证含修复）
  - HEAD=1299f5daba58bef1c96d07677c226d1ed94f126e，npm run dev:status 报告 runningRevision=c33a3314cf26bd60848adeeda570ccd5d51eb03f。运行行为已包含 0a447607 的 HOME 默认与 DATA/AI 底部安全区，说明运行镜像构建于该提交前后、版本标签未随提交刷新；发布/回滚核对时需注意。
- **P3 · F-NET-NOISE** 控制台仅有 Log 级网络噪音，无 JS 错误
  - Log error=37，HTTP>=400=25（manifest/remoteConnection 等预期噪音）；console.error=0，pageerror=0。

## 控制台

- console.error=0，pageerror=0，Log error=37，HTTP>=400=25
- HTTP>=400 样本：401 http://127.0.0.1:3103/manifest.webmanifest ; 403 http://127.0.0.1:3103/api/remoteConnection/loginUrl ; 503 http://127.0.0.1:3103/metaontoos-platform/data-api/assets?page=1&pageSize=50
