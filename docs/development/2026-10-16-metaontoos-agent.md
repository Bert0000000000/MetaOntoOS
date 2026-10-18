# MetaOntoOS Agent 使用与验收

MetaOntoOS 是平台内置的企业本体分析与决策助手。定位以本体为核心、以数据集成提供事实、以应用中心承接业务写入，dsh 负责对话与工具执行。角色、职责、指令、输入输出和技能统一定义在 `frontend/packages/workbench/src/contracts/metaontoos-agent.json`。

## 使用

1. 在 **设置 → Agent 预设** 查看 MetaOntoOS，在新会话预设中选用；或者进入 **AI 中心 → 数字员工 → 平台内置 MetaOntoOS → 开始对话**。有多个工作区时，先在侧边栏打开目标工作区内的会话。
2. 模型沿用当前账号的个人配置。内置条目可展开查看职责与技能；它引用实际原生预设，不是可编辑的自建员工记录。
3. 输入“用柱状图展示当前本体各对象的属性数量，并让我点击查看对象详情”。也可以指定折线图、饼图或关系数量。
4. 点击图形或数据表中的对象进入本体中心详情。页面会重新读取当前账号有权访问的模型；有未提交编辑时保留编辑并提示待打开对象。

`metaontoos_ontology_chart` 统计的是当前本体草稿的建模信息，包括属性数和关系数，不代表订单、销售额等业务实例数据。图表显示来源版本与读取时间。`metaontoos_show_chart` 可展示用户提供或 Agent 整理的数据，明确标记未经平台取数核验，不提供业务详情跳转。

支持柱状图、折线图、饼图和数据表。图表保存在会话工具结果中，可在刷新、重新打开会话和个人运行实例冷恢复后重建。没有可用模型、平台预设冲突或运行配置未就绪时，入口说明原因，不会假装已经启动。

## 验证

单元与组件验证覆盖真实官方注册、完整 Standard 组合继承、默认值不变、同 ID 冲突、发布策略、账号切换、会话创建参数、授权/撤销、输出大小、非法数值和任意跳转拒绝。

隔离集成验收入口为 `backend/scripts/verify-metaontoos-agent.mjs`，从 `backend` 目录通过其 tsx 和 tsconfig 运行。必须显式设置 `METAONTOOS_ACCEPTANCE_MUTATIONS=true` 与现有本地管理连接配置文件路径 `METAONTOOS_ACCEPTANCE_ADMIN_FILE`，可用 `METAONTOOS_ACCEPTANCE_WEBSITE_ROOT` 指向已有官网构建。脚本首先核对项目和数据库目标，只创建并清理本次生成的工作区、身份及运行卷。

该验收使用受控身份和模型响应，实际经过 NestJS、PostgreSQL、账号绑定代理、官方 dsh 和独立 Docker 实例。校验原生预设、角色与技能被模型请求消费、三种图表工具调用、数值和对象 ID 的独立数据库比对、冷恢复与未登录拒绝。公开报告位于 `integrations/dsh-workbench/verification/metaontoos-agent/report.json`，不包含凭据。浏览器交付证据和实际运行版本另外记录，受控模型验收不代表商业模型效果评价。

## 已完成的本地交付

- 代码版本 `44a0b33` 已通过受管启动器更新至固定 3103，实际 Docker 镜像与浏览器客户端摘要已核对，见 `verification/metaontoos-agent/delivery.json`。
- 登录账号通过内置数字员工启动 MetaOntoOS，使用现有 DeepSeek-V4.1-Flash，读取草稿 v14 并生成 33 个对象的属性柱状图；点击“业务伙伴”柱形后读取到对应对象及 3 项属性。
- 设置中的原生预设、数字员工、回复图表、对象详情均有截图。刷新后重新打开会话可恢复图表；390px 时文档宽度仍为 390px，图表在卡片内部横向滚动；深浅主题均已验证并恢复原设置。
- 最终集成测试 275/275 通过；工作区启动、员工目录和界面聚焦验证 25/25 通过，前端及集成 TypeScript 检查通过。浏览器记录为 `verification/metaontoos-agent/browser.json`。结构化图表及页面回读作为取数证据，模型自由文本建议不作为统计校验依据。
