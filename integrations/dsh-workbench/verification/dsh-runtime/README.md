# dsh 共享开关真实运行时验收

环境：独立 3133/3134，既有 Supabase Auth / PostgreSQL，随机专用账号与工作区，独立 dsh home；不会初始化或使用日常管理员密码。具体执行时间与通过项目见 [report.json](report.json)。

验收实际创建 pinned 官方 Agent，读取工具 schema/lookup、策略版本和官方 Team 浏览器模块，覆盖 standard、ptc、cordis、minimal、发布前后及旧代际保留。空白会话通过官方 select 切换预设；Team 已开启时完整重启宿主，继续读取同一发布版本并创建拥有团队工具的新 Agent。MCP 使用实际工具注册表的准入探针，未连接外部服务器，未发送模型消息。

测试仅清理自有 GoTrue 账号和数据库行。摘要核对包括业务历史、草稿、共享配置、身份绑定、Auth 用户密码/权限字段及 Storage；已登录会话的正常令牌轮换和提供者登录时间戳不作内容不变断言。

故意重启宿主/API、验证低权限和退出期间会出现连接中断及 503/401，报告保留首行与发生次数；最终页面、原生连接恢复和撤销检查独立通过。未捕获到浏览器未处理异常或模型请求。

- [禁用后实际状态](actual-disabled.png)
- [团队启用后实际状态](actual-team-enabled.png)
- [Team 开启时冷启动后的实际状态](actual-team-cold-start.png)

后台/工具禁用是新会话能力策略；文件编辑开关与 Shell 独立。账号模式仍为可信管理员共用操作员 home，不代表企业多租户会话隔离或 AI 中心员工资源已接入官方 Team。
