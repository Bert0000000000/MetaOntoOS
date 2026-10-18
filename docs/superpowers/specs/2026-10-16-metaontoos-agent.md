# MetaOntoOS Agent 预设与交互回复

用户已经确认创建 MetaOntoOS 预设，依据平台定位提供图表能力，并同时在 dsh Agent 预设和数字员工中可见。实施沿用刚确认的插件方案，不改变官方核心、默认模型、其他预设及已有业务数据。

## 定义与入口

唯一能力定义在 `frontend/packages/workbench/src/contracts/metaontoos-agent.json`。稳定 ID 为 `metaontoos`，显示名称为 `MetaOntoOS`。定位、职责、提示词、输入输出要求、边界和技能同时用于实际 dsh persona 和数字员工的内置预设详情。

注册一个真实、可启动的官方 dsh 预设，保留 Standard 的完整能力组合与当前发布策略，再增加专属 persona。通过官方 Loader/预设注册扩展完成，并使配置核对和冷恢复认识这一预设。不覆盖任何已有同 ID 的用户自建定义；冲突明确失败。默认选择保持不变。

数字员工显示“平台内置”MetaOntoOS 条目，以当前个人实例的官方预设目录确认可用状态。详情只读展示同一能力定义；“开始对话”调用官方工作区导航，明确选择 `metaontoos`，保留现有未发送输入。模型沿用发起人本人配置。该内置条目引用真实原生预设，不冒充数据库中的可编辑自建员工或原生 AgentTeam。

## 图表协议与工具

`metaontoos_ontology_chart` 参数为 `chart: bar|line|pie`、`metric: properties|relations` 和可选 `objectIds: string[]`。工具通过已有账号绑定和受控代理读取 `/api/ontology/model`，服务端根据当前快照计算各对象属性数量或关联关系数量。来源保留 revision、读取时间和“本体草稿建模统计”口径，不能表述为业务记录统计。每个点的详情目标只由此次实际读取的对象 ID 生成。

`metaontoos_show_chart` 参数为 `chart: bar|line|pie`、`title`、`unit`、`source`、`points: {label,value}[]`。该工具支持用户提供或 Agent 整理的数据，来源明确标注未经平台取数核验，不接受详情 URL 或对象跳转目标。

两个工具都沿用真实会话/账号绑定、取消与撤销检查。所有数据为有限 JSON，限制点数、标题、标签及数值范围；饼图拒绝负值，空数据有明确状态。输出保留有界的可重放图表 metadata，前端再次严格校验，不执行 HTML、脚本或外部资源。

图表统一协议：`schemaVersion:1, kind:'metaontoos-chart', chart, title, unit, points, source`。points 元素为 `{label:string,value:number,target?:{kind:'ontology-object',objectId:string}}`。source 为 `{kind:'ontology-model',label,revision,readAt}` 或 `{kind:'provided',label}`。验证器由宿主与浏览器共享，不接受未声明字段。

## 呈现与下钻

使用公开 `tool.call.toolview` 和 `conversation.chat.turnTail` 插槽。工具卡片展示执行阶段；完成后的回复图表在会话正文区域保留，不受过程折叠影响。数据从持久化工具结果重建；刷新、重新打开会话和冷恢复仍可显示。使用 React/SVG 实现柱状、折线和饼图，并提供可访问表格，不增加绘图库依赖。

真实对象点击进入本体中心主工作区，以对象 ID 打开对应详情。导航必须验证目标、读取当前有权查看的模型并处理对象已移除；有未提交编辑时保留输入并提示待打开目标。既有文档识别 hash 导航保持有效。账号切换后不沿用前账号的可点击上下文。

## 验收

- 真正官方预设目录能读到 MetaOntoOS，配置可查看，默认预设未变，完整组合可激活。
- 数字员工可见同一预设、职责与技能，开始对话选择的 preset ID 正确。
- 通过真实原生 Agent 消费工具产生图表，读取授权业务服务，图表值与独立快照核对。
- 柱状图点击打开正确对象；刷新/新会话上下文恢复图表；桌面、390px 与主题可用。
- 覆盖未经授权、撤销、非有限值、超限、负饼图、错误来源及任意 URL/脚本注入的拒绝。
- 先在隔离账号/工作区验收，再通过受管启动器交付固定 3103；保留首页并行 WIP、全部原账号、模型和数据库记录。商业提供方消耗只在已有授权范围内；优先用受控模型响应验证真实调用链。
