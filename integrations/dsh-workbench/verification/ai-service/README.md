# AI 方法服务验收

2026-10-15。当前本地验收覆盖 AI-07.01 及 AI-07.02：目录、方法目标/前提、步骤、输入输出和判断依据。发布、模型及团队执行仍待研发。

- 正式 React 页面直接挂载到官方 dsh 主区，经保护代理访问 NestJS/Drizzle API，使用现有真实 PostgreSQL。
- 领域/API：当前合并源码后端98项、实际数据库34项通过；前端228项通过，相关类型与构建通过。此前宿主144项通过，宿主产品代码在本次步骤扩展中无修改。
- `METAONTOOS_ACCEPTANCE_MUTATIONS=true node scripts/ai-acceptance.mjs --browser`：14/14 浏览器路径通过，启动器两项检查通过。在既有保存/读回、在途响应恢复、键盘、刷新、409、503、未保存保护、只读/撤权、API重启、390px深浅主题基础上，新增步骤增删排序/输入输出/依据的真实持久化，以及重复步骤422不改修订、旧页面保存保留新字段。
- [浏览器报告](method/report.json)保存当前源码哈希与客户端哈希，运行前后一致，零页面错误和模型请求；[启动报告](method/launcher.json)确认 UUID 测试工作区清理，以及既有本体/共享/账号/AI/Auth/Storage 行的数量和摘要保持一致。
- [桌面](method/saved-desktop.png)、[窄屏深色](method/mobile-dark.png)、[窄屏浅色](method/mobile-light.png)为本次实际服务端保存路径的截图，内容是隔离验收数据。
- [步骤桌面截图](method/steps-desktop.png)展示真实服务保存后读回的步骤顺序、输入输出和判断依据。
- `--floating` 在同样的独立API/dsh及严格清理窗口内运行完整浮动输入回归；可用`METAONTOOS_AI_OUTPUT`指定独立报告目录。[13/13报告](steps/floating-input/report.json)和[启动报告](steps/floating-input/launcher.json)确认同一客户端2418092d…在桌面/390px长表单末项与保存按钮可达、数据保全和清理通过。保留的preflight失败来自测试客户端路径选择；pre-task2-field失败来自新增字段后原“最后假设”已不在表单末尾，两项测试配置均已修正，既有几何断言未删除。
- [当前工作区迁移复核](method/active-workspace-migration.json)：外部配置指向local-ontology，登记修订5→6且仅一条追加历史；重复执行保持不变，复核窗口48张表摘要及私有配置一致。初次迁移已提交后，验收比较SQL Result与Array原型时中断，初次完整前后摘要未保留；报告明确区分不可变历史核对和随后重复执行保全，未虚报初次摘要通过。

验收使用独立测试工作区、3143/3144 端口及独立 dsh home；未重启固定服务或修改原会话。运行配置及准入信息仅保存在忽略的私有目录，不进入报告。API 重启证明记录在浏览器报告中。

这组浏览器验证使用可信宿主绑定的测试身份。`METAONTOOS_ACCEPTANCE_MUTATIONS=true node backend/scripts/verify-account-browser.mjs` 另通过 6/6 真实 GoTrue 账号检查，包括共享配置开通账号、AI 表单持久化及服务端作者、同一浏览器切换账号时旧响应隔离、AI只读与撤权、API重启和退出。结果记录在 `verification/account-service/report.json`；生成的三个账号和唯一工作区均已清理，既有账号/业务/Storage保全比对通过。授权改变和退出会关闭原生连接，报告保留对应的401/503诊断。

GitHub main、对应 CI 与固定入口发布状态见交付记录，不从本地测试推定已发布。
