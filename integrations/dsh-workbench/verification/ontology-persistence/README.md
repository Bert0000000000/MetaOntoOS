# 对象目录、四步创建与草稿箱持久化验收

2026-10-15。当前开发平台为 [3103](http://127.0.0.1:3103/)，API为loopback3104，实际数据库是现有 `supabase_db_metaontoos` / `127.0.0.1:56422`。本轮保留原工作区、3102原型服务、5175开发服务及既有Supabase数据，未合并或发布。

正式页面直接挂载React，恢复原型的业务侧栏、对象树/详情卡、概览统计与业务分栏、四步全屏创建和草稿箱。对象及属性、独立创建草稿经官方宿主同源代理、NestJS/Fastify、Drizzle保存到Supabase PostgreSQL；首页读取同一服务端模型。未完成对象不进入目录，完成时原子提交且可幂等重试。

## 实际链路证据

| 证据 | 结果与边界 |
| --- | --- |
| [浏览器报告](report.json) | 12/12完整目录/创建/草稿路径及1/1真实API重启后新浏览器读回；实际送达客户端与构建字节一致，pageErrors/modelRequests为0 |
| [重启回执](restart-proof.json) | 只重启本工作区3104，PID116096→110792，数据库和其他服务保留 |
| [数据库核对](database.json) | 实时核对目标归属、受限应用角色、5张表强制RLS、对象镜像数量和Auth/Storage库存 |
| [早期API边界](api-boundary.json) | 首次初始化的未认证401、授权后200/database/空模型；最终浏览器报告重复覆盖未认证拒绝 |
| [验收对象与草稿](state.json) | 用于重启读回的明确演示定义ID；示例定义与验收草稿保留供复查 |

浏览器覆盖实际自动保存和直接SQL读回、第二个独立上下文续填、固定语义 `partner@1.0`、原子完成/重复完成、属性保存、移出/恢复、在途保存时Escape等待、保存失败时输入保留且不能关闭、显式重试、全屏Tab隔离、390px及明暗主题、单一官方输入与聊天草稿保持。保存失败明确注入503；主题设置只使用只读system偏好fixture。成功保存和读回均走真实API与数据库。

源码455/455、后端领域与实际Nest/Fastify请求8/8、真实数据库9/9、原生Chromium焦点2/2通过。数据库用独立生成的工作区验证并发CAS、同编码竞争、完成回滚/幂等、历史权限和RLS，清理后既有行数一致。类型与前端/插件构建通过。官方输入12/12、只读首页展示13/13、登录导航9/9、独立首页状态4/4通过；首页展示及SDK认证fixture不能替代上述真实持久化验收。

## 页面

- [对象目录](directory.png) · [深色](directory-dark.png) · [390px](directory-mobile.png)
- [第一步](step-1.png) · [第二步](step-2.png) · [第三步](step-3.png) · [第四步](step-4.png) · [390px四步](step-mobile.png)
- [草稿箱](inbox.png) · [服务重启后续填](restart-resume.png)
- [原型目录参考](reference/directory.png) · [原型四步参考](reference/step-1.png) · [原型草稿箱参考](reference/inbox.png)

当前是官方宿主认证保护的本地开发操作员及工作区，企业用户登录与多租户管理尚未实施。实体查询、规则执行、发布及其他本体模块仍提供明确标记的原型参考。第三步只引用已发布语义的固定ID/version；父子组织不继承属性与动作。

## 复跑

先按 [backend说明](../../../../backend/README.md)配置/迁移并启动API，前端构建后启动本包 `npm run start:platform`，3103设置见 [业务包说明](../../../../frontend/packages/workbench/README.md)。随后在本包运行：

```powershell
npm run test:ontology
```

它为当前开发工作区增加明确标识的演示对象及未完成草稿，不清除既有模型。`--restart-readback`只在本工作区API经过所有权核对并写入新的restart-proof后执行，不自行停止共享进程。所有凭据仅在忽略的 `.local` 配置中，报告不含数据库密码、私有API token或官方认证入口。

GitHub工作流已配置一次性PostgreSQL fixture运行同一链路；本轮没有推送或运行托管CI，不能将工作流配置当作托管CI成功证据。
