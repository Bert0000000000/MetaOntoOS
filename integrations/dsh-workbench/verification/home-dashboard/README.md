# 首页 Dashboard 验收

日期：2026-10-14。实际运行于现有官方 dsh 平台 `http://127.0.0.1:3101/`，使用 `build:platform` 更新首页客户端；保留原工作台进程、会话和模块快照。模块快照为 `dec9e28243e99ae2b6191a65d22d2dd2129f32f5542ba86f902e056be371b29a`。

首页顶部显示本体对象、对象关系、数据源与业务应用数量；下方按本体结构、资源分布、快捷开始、四中心和共享配置组织内容。初始示例分别为 3 个对象、2 个关系、4 个数据源、1 个应用，使用与中心页面相同的种子；用户保存的示例修改优先。

结果：类型检查、平台客户端构建、29 项单元测试、8 项 Dashboard 浏览器检查及 9 项既有登录/导航浏览器回归通过。两份浏览器报告的 `pageErrors` 均为空。

验证覆盖四项统计的导航、保存优先与刷新读回、合法零值、同源其他页面更新、损坏保存内容、模型文件加载失败与重试，以及 390px、768px、桌面和官方对话栏展开后的布局。应用流程与表单排除软删除资源；发布历史不会重复累计。所有测试使用隔离浏览器上下文，不修改现有用户的浏览器数据。

- [桌面](desktop.png) · [390px](mobile.png) · [768px](tablet.png) · [展开官方对话栏](with-conversation.png)
- [数据无法读取](unavailable.png) · [Dashboard 报告](report.json) · [既有登录与导航报告](../platform-frontend/report.json)

复跑：在 `integrations/dsh-workbench/` 运行 `npm run typecheck`、`npm test`、`npm run build:platform`、`npm run test:dashboard` 和 `npm run test:browser`。浏览器检查需要已有本地平台实例；测试不输出认证入口、不保存认证状态、不发送模型消息。

本轮验证的是本地前端与模块示例统计。企业身份、业务服务和正式统计接口仍按现有项目接入范围另行实施。
