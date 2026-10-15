# 平台本体星图首页核验

2026-10-14。平台入口：`http://127.0.0.1:3101/`。用户已要求用星图替换平台首页，加载全部本体对象。

2026-10-15补充：当前3103首页已读取实际本体API。此目录最新13项报告使用隔离、只读的HTTP模型fixture核验展示变化，不写数据库；真实Supabase保存及重启读回见 [持久化验收](../ontology-persistence/README.md)。下述浏览器工作副本说明为初版历史。

首页读取本体中心当前保存的工作副本；未保存时使用与本体中心相同的模型种子。空集合显示 0，损坏或不可读显示暂无数据，不回退为固定效果示例。只读模型定义，不获取或修改实体记录。

| 证据 | 范围 |
| --- | --- |
| [首页报告](report.json) | 真实 3101 上的初始模型、跨文档保存、搜索下钻、2D/3D、刷新恢复、源模型一致性、输入避让、空/错误状态、文本安全、手机与导航 |
| [对话输入回归](../floating-input/current/report.json) | 原生单编辑器、会话草稿、五中心、表单避让、侧栏布局、展开收起、窄屏和模拟键盘 |
| [登录与导航](../platform-frontend/report.json) | 登录焦点、本地预览恢复、五中心、账户退出、配置错误与明确标记的 SDK 协议模拟 |
| `node --test test/*.test.mjs` | 38 项状态和宿主测试；含本轮 8 项只读本体适配测试及运行快照导航兼容检查 |
| [独立效果稿](../../../../docs/prototypes/orbit/verification/report.json) | 20 项独立示例交互回归 |

隔离浏览器场景使用本轮明确的测试对象；模型修改只在该浏览器上下文，不修改用户当前模型。测试不发送模型消息或业务写请求。慢加载刷新选中项回归的失败记录保存在 [修正前报告](loading-regression-before.json)，当前结果以 `report.json` 为准。

并行 AI 中心开发已调整源导航，但现有运行快照尚无 `ai-center.html`，一度出现 404，见[修正前导航报告](navigation-regression-before.json)。客户端构建现在按已验证的快照页面选择入口；当前继续打开已有 AI 页，后续包含独立 AI 页的完整快照仍使用新入口。没有回退并行源代码，也没有改写现有快照。

报告记录实际客户端哈希、服务 PID 和模块快照摘要。当前仍为本地原型数据；真实企业模型服务、实体数据、企业身份和多租户授权不在本轮范围。SDK 协议 fixture 不代表真实企业 SSO 已验收。

截图：[初始首页](desktop-initial.png)、[当前模型及下钻](desktop-model.png)、[搜索与官方输入](desktop-composer.png)、[手机](mobile.png)。

复跑：`npm run typecheck`、`npm test`、`npm run test:home`、`npm run test:floating-input`、`npm run test:browser`。只更新客户端使用 `npm run build:platform`，不重启既有服务或改写中心快照。
