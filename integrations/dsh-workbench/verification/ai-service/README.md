# AI 方法服务验收

2026-10-15。当前验收范围为 AI-07.01：资源目录和方法目标、适用情形、假设维护。方法步骤、发布、模型及团队执行不在本次完成声明中。

- 正式 React 页面直接挂载到官方 dsh 主区，经保护代理访问 NestJS/Drizzle API，使用现有真实 PostgreSQL。
- 领域/API：后端 95 项通过；实际数据库 26 项通过。前端 222 项、宿主 144 项通过，相关类型与构建通过。
- `METAONTOOS_ACCEPTANCE_MUTATIONS=true node scripts/ai-acceptance.mjs --browser`：12/12 浏览器路径通过，启动器两项检查通过。覆盖保存与数据库读回、在途响应跨中心恢复、键盘提交/焦点、独立浏览器/刷新、409 冲突、503 输入保留、明确放弃、跨中心未提交恢复、只读/撤权、API 进程重启、390px 深浅主题编辑。
- [浏览器报告](method/report.json)保存当前源码哈希与客户端哈希，运行前后一致，零页面错误和模型请求；[启动报告](method/launcher.json)确认 UUID 测试工作区清理，以及既有本体/共享/账号/AI/Auth/Storage 行的数量和摘要保持一致。
- [桌面](method/saved-desktop.png)、[窄屏深色](method/mobile-dark.png)、[窄屏浅色](method/mobile-light.png)为本次实际服务端保存路径的截图，内容是隔离验收数据。

验收使用独立测试工作区、3143/3144 端口及独立 dsh home；未重启固定服务或修改原会话。运行配置及准入信息仅保存在忽略的私有目录，不进入报告。API 重启证明记录在浏览器报告中。

这组浏览器验证使用可信宿主绑定的测试身份。`METAONTOOS_ACCEPTANCE_MUTATIONS=true node backend/scripts/verify-account-browser.mjs` 另通过 6/6 真实 GoTrue 账号检查，包括共享配置开通账号、AI 表单持久化及服务端作者、同一浏览器切换账号时旧响应隔离、AI只读与撤权、API重启和退出。结果记录在 `verification/account-service/report.json`；生成的三个账号和唯一工作区均已清理，既有账号/业务/Storage保全比对通过。授权改变和退出会关闭原生连接，报告保留对应的401/503诊断。

GitHub main、对应 CI 与固定入口发布状态见交付记录，不从本地测试推定已发布。
