# Round 8 · P3 增量复测（APP/SHARED 聊天浮层遮挡）

- 时间：2026-11-30T04:01:27.391Z
- 环境：http://127.0.0.1:3103 · Chrome Chrome/158.0.8127.37 · 1440x900 · head=1299f5daba58bef1c96d07677c226d1ed94f126e · running=1299f5daba58bef1c96d07677c226d1ed94f126e
- 结果：7 状态 / 7 pass / 0 fail / 0 P0 / 0 P1 / 0 P2 / 0 P3 / console.error 0

| ID | 状态 | 结果 | 检查项 | 证据 | 截图 |
| --- | --- | --- | --- | --- | --- |
| R01 | HOME | PASS | /workbench 仍落 HOME（增量回归） | url=/workbench; main=HOME; bodyLen=187 | — |
| R02 | DATA | PASS | 数据中心滚到底仍不被聊天浮层遮挡（回归） | sc={"cls":"moo-data-page","tag":"DIV","st":537,"sh":1210,"ch":673,"maxed":true,"rect":{"top":49,"bottom":722,"left":280,"right":1440,"w":1160,"h":673}}; lastRow={"text":"☆ 采购订单主体 尚未填写用途说明 表格 · 采购订单主体 · 已保存 70 行 数据 · 可查看 未登记 2026/10/16 13:15:13 副本应用本体","rect":{"top":319,"bottom":423,"left":330,"right":1390,"w":1060,"h":104},"visibleBottom":423}; lastButton={"text":"下一页","rect":{"top":437,"bottom":465,"left":1333,"right":1391,"w":58,"h":28},"visibleBottom":465}; bodyLen=3880 | — |
| R03 | AI | PASS | AI 知识库滚到底仍不被聊天浮层遮挡（回归） | sc={"cls":"moo-ai-page moo-employee-page","tag":"MAIN","st":296,"sh":1018,"ch":722,"maxed":true,"rect":{"top":0,"bottom":722,"left":280,"right":1440,"w":1160,"h":722}}; lastChild={"text":"知识库 知识接入必须引用数据中心资产或数据集；入库时记录来源与来源摘要。文档按空行分段、每段最多 800 字切片，同一内容不会重复写入。当前是子串检索，向量检索","rect":{"top":-114,"bottom":494,"left":310,"right":1410,"w":1100,"h":608},"visibleBottom":494}; lastLi={"text":"下一页","rect":{"top":297,"bottom":325,"left":1328,"right":1389,"w":61,"h":28},"visibleBottom":325}; bodyLen=1800 | — |
| R04 | APP | PASS | 应用中心滚到底不被聊天浮层遮挡（P3 修复验证） | sc={"cls":"moo-application-content","tag":"DIV","st":1933,"sh":2655,"ch":722,"maxed":true,"rect":{"top":0,"bottom":722,"left":493,"right":1227,"w":734,"h":722}}; lastChild={"text":"持久化提案 刷新提案列表 执行成功（持久化回执） partner v1.1 3 条 · 0 091bc4da-200a-461b-b9ac-6728d8dcd2","rect":{"top":-1473,"bottom":204,"left":529,"right":1191,"w":662,"h":1676},"visibleBottom":204}; lastButton={"text":"已补偿（已回退业务值，持久化回执） partner v1.1 3 条 · 0 ebf29028-f740-481d-b272-181539224f99","rect":{"top":31,"bottom":183,"left":550,"right":728,"w":178,"h":152},"visibleBottom":183}; bodyLen=1097 | [16-app-bottom.png](screens-ui8/16-app-bottom.png) |
| R05 | SHARED | PASS | 共享配置滚到底不被聊天浮层遮挡（P3 修复验证） | sc={"cls":"moo-shared-main","tag":"MAIN","st":2555,"sh":3277,"ch":722,"maxed":true,"rect":{"top":0,"bottom":722,"left":476,"right":1440,"w":964,"h":722}}; lastChild={"text":"人员与执行身份 新建身份 名称 / 联系方式 类型 角色 / 委托 状态 操作 工作台操作员 local-operator 人员 平台管理员 有效 编辑停用移除","rect":{"top":-2363,"bottom":484,"left":506,"right":1405,"w":899,"h":2846},"visibleBottom":484}; lastRow={"text":"工作台操作员 admin@metaontoos.com 0c70afbb-ec57-4b6e-ae1a-ad77a12aec4e","rect":{"top":-109,"bottom":-65,"left":507,"right":1404,"w":897,"h":44},"visibleBottom":-65}; lastButton={"text":"发布会话策略","rect":{"top":439,"bottom":467,"left":525,"right":623,"w":98,"h":28},"visibleBottom":467}; bodyLen=3269 | [17-shared-bottom.png](screens-ui8/17-shared-bottom.png) |
| R06 | REV | PASS | 运行版本与 HEAD 一致 | running=1299f5daba58bef1c96d07677c226d1ed94f126e; head=1299f5daba58bef1c96d07677c226d1ed94f126e | — |
| R07 | LOG | PASS | 无 console.error / pageerror | console.error=[]; pageerror=[]; logErrors=10; http>=400=40 | — |

## 补充

- console.error=0，pageerror=0；Log error=10，HTTP>=400=40。
- 截图：`screens-ui8/16-app-bottom.png`、`screens-ui8/17-shared-bottom.png`。
