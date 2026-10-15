# 正式共享配置验收

2026-10-15，在官方dsh及真实Supabase PostgreSQL完成。使用独立3106/3107、独立home和专用测试工作区，保留其他工作树及服务。

- [14项浏览器结果](report.json)：12组正式业务页面路径、服务重启读回和服务端只读；页面错误、模型请求均为0，实际送达的客户端与构建字节一致。
- [实际重启](restart-proof.json)：仅重启本次API；新浏览器与数据库读回一致。
- [数据保全](preservation.json)：仅清理专用验收工作区，既有本体/共享配置/Auth/Storage数量一致。
- [悬浮输入](floating-input-report.json)：12组通过，包含正式SHARED画布。
- [平台回归](platform-report.json)：9组通过，包含五中心、登录、390px及错误恢复。

截图：[初始成员](members-initial.png)、[授权](authorization.png)、[凭据](credentials.png)、[dsh配置](dsh.png)、[变更记录](history.png)、[390px浅色](mobile-light.png)、[390px深色](mobile-dark.png)。图中验收记录已从专用测试工作区清理。

边界：企业SSO、应用实际业务执行、凭据消费者传播及dsh实例下发尚未集成。此记录证明共享配置前后端及持久化链路，不代表云部署或模型调用完成。

复跑：`node scripts/test-shared-service-browser.mjs`。本机要求`METAONTOOS_ACCEPTANCE_MUTATIONS=true`及独立`shared-acceptance-*`私有配置；`--restart-readback`要求实际重启记录，`--read-only`要求服务端私有只读配置。CI入口负责一次性数据库及服务生命周期。
