# 账号登录与业务授权接入

用户已授权启动真实账号接入，首个管理员邮箱为 `admin@MetaOntoOS.com`。正式开发入口保持3103工作台、3104 API和既有`local-ontology`数据；不重置Supabase、不替换会话home。

## 认证与会话

沿用现有自托管Supabase Auth密码认证。官网登录页通过同源宿主代理请求NestJS身份服务，服务端持有公开调用key与管理key。密码仅在当前表单和本次可信请求中使用；Supabase access/refresh token不返回浏览器。浏览器只保存HttpOnly、SameSite=Strict的随机会话cookie，服务端保存其摘要、加密的provider凭据、创建时间和有效期。

每次受保护业务请求重新确认服务端会话、Auth用户和当前人员状态；过期access token通过服务端刷新，刷新失败或刷新后用户确认失败均持久撤销会话。未发生刷新时的provider暂时故障返回503，不绕过身份检查。退出立即撤销应用会话，provider退出失败也不能恢复旧cookie。共享配置已发布的sessionMinutes决定会话上限，缩短策略对现有会话即时生效。权限、人员停用和角色撤销均从当前数据库读取，不相信浏览器的人员/工作区/角色声明。

正式账号模式没有预览或固定操作员回退。未配置Auth的隔离原型/历史CI仍可显式使用既有预览；本机固定环境一旦配置账号模式，即使Auth故障也不回退预览。官网可以公开查看；工作台和业务必须登录。

当前官方dsh运行于单一可信操作员home，没有企业多账号会话隔离。因此进入整个原生工作台还必须具备完整shared.manage权限；一般成员登录后会收到权限说明，不能使用原生RPC、SSE、WebSocket或fallback路径。宿主通过官方WebServer扩展适配器统一保护这些入口，不修改上游源码。退出与授权变更立即关闭相关原生连接；外部变更通过3秒重检及最长2秒请求超时关闭连接（另加调度延迟），业务API仍逐次实时检查。

## 账号与人员

新增独立identity schema，账号唯一绑定本工作区的一位有效human人员。初始管理员绑定既有`local-operator`及管理员角色，保留全部本体对象/草稿。数据库RLS继续使用可信固定工作区所有者，业务审计及权限检查使用经服务端核验的实际人员id，二者明确分离。

共享配置管理员可为已登记人员创建登录账号，显式填写邮箱和初始密码；数据库保存Auth用户id与人员绑定，不保存密码。不按邮箱自动认领、不开放公众注册、不自动提升首个未知用户。停用人员/撤销角色后，其旧会话下一次业务请求即受限。账号创建发生不确定结果时先读回绑定；不覆盖、重置或删除同邮箱的既有Auth账号。

已绑定账号的人员不能删除、改为非human或通过删除后重用id转移身份；需要撤销访问时停用人员或撤销角色。当前账号创建由管理员预置已确认邮箱，不代表已通过SMTP验证邮箱所有权。

首个管理员密码由用户设置。私有配置保存批准邮箱及一次性初始化令牌摘要，明文令牌只保存在仓库外私有初始化文件；根目录命令在本机打开带fragment的初始化表单，页面立即清除fragment，不持久化令牌。初始化需要正确令牌、批准邮箱、强密码和工作区互斥锁；成功后关闭初始化。已有邮箱冲突或请求结果不确定时拒绝静默接管，保留可诊断状态。SMTP邀请、找回密码、第三方SSO/MFA另行接入，当前页面不显示不可用入口。

## 接口

同源前缀`/metaontoos-platform/auth`映射可信`/api/auth`：

- `GET /config` → `{mode:'account',bootstrapRequired:boolean,bootstrapEmail:string}`，仅公开初始化状态及批准邮箱。
- `POST /login` → `{email,password}`，成功200及HttpOnly cookie，响应`{user:{id,email,principalId,label},expiresAt}`。
- `POST /initialize` → `{email,password,bootstrapToken}`，成功建立初始绑定和会话。
- `GET /session` → 相同会话描述，未登录401。
- `POST /logout` → 撤销cookie对应会话，幂等200并清除cookie。
- `GET /accounts` → 管理员读取`{accounts:[{id,principalId,email}]}`。
- `POST /accounts` → 管理员提交`{principalId,email,password}`，创建并返回账号描述。
- `POST /enter` → 宿主验证业务会话及shared.manage后执行官方dsh准入重定向，不下发业务凭据。

写请求强制当前Origin及JSON，拒绝跨站、无Origin、超限体和调用方身份头。账号密码类请求限速且错误不回显秘密。业务代理只转发受控cookie与私有transport token，服务端仍独立验证会话。官方dsh准入cookie不等于业务身份。

## 验收

TDD覆盖错误密码、未绑定账号、初始化竞争、会话加密/续期/过期/撤销、CSRF与伪造身份、读写角色和人员停用。隔离数据库/HTTP provider测试可在CI重跑；本机另用现有真实GoTrue与专用auth-acceptance工作区和临时账号完成浏览器登录→本体读回→权限拒绝→退出→重启读回，再只清理明确创建的测试账号/行。检查既有本体/Auth/Storage数据保留，初始化管理员的密码不由测试设置。

参考：[Supabase服务端创建用户](https://supabase.com/docs/reference/javascript/auth-admin-createuser)、[服务端确认用户](https://supabase.com/docs/reference/javascript/auth-getuser)、[会话与撤销](https://supabase.com/docs/guides/auth/sessions)。
