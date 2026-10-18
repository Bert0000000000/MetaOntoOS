# 账号接入开发记录

固定开发环境使用3103官网/登录/工作台、3104业务API，以及既有Supabase Auth和PostgreSQL。管理员邮箱经用户确认是`admin@MetaOntoOS.com`，服务统一转成小写保存。首次密码由用户在初始化页面设置。

## 首次使用

在仓库根目录运行：

```powershell
npm run auth:setup -- --check # 只核验初始化是否就绪，不输出秘密
npm run auth:setup            # 在本机浏览器打开一次性初始化页面
```

在页面设置12到128字符、同时含大小写字母、数字和符号的密码，然后进入工作台。初始化链接由仓库外的私有文件提供，页面读取后立即清除地址fragment，并通过同源宿主兑换10分钟有效的加密HttpOnly授权cookie（公网必须HTTPS，SameSite=Strict、host-only）。同一浏览器刷新或打开新的`/login`标签页可继续；其他浏览器仍需合法初始化入口。原始令牌不进入DOM，令牌和密码不写入localStorage、sessionStorage或命令日志；初始化请求由宿主验证授权并注入原始令牌，后端继续校验原始证明和单管理员事务约束。初始化成功或退出后清除授权，它不授予业务API或原生dsh访问权。初始化完成后，直接使用[固定登录页](http://127.0.0.1:3103/login)。

新环境由维护者先配置既有数据库及迁移，再执行`npm run migrate:identity --prefix backend`和`npm run auth:configure -- admin@MetaOntoOS.com`。配置命令核对既有容器/数据库、Auth可达性和本地CA，保留已有API凭据、数据库角色、vaultKey及工作区；已配置时不会静默轮换凭据。已有同邮箱Auth用户会拒绝自动认领，需维护者核实。此命令不接收管理员密码。

## 已实现的链路

官网登录表单经3103同源宿主代理进入NestJS身份服务，再调用真实Supabase Auth。随机应用cookie使用HttpOnly、SameSite=Strict，HTTPS环境额外使用Secure；provider access/refresh token仅在服务端加密保存。刷新失败、退出或会话超时均关闭应用会话。Auth错误不会回退到本机预览。

账号绑定共享配置中的有效human人员。共享配置管理员可在人员页面创建登录账号；密码只用于本次创建请求。账号的实际人员id用于角色判断和审计，RLS工作区所有者仍由可信服务固定。人员停用、角色撤销和已发布会话时限每次业务请求重新检查。已绑定人员不能删除、改成其他身份类型或删除后重用id；撤销访问使用停用或权限变更。

当前原生dsh工作台运行在同一个可信操作员home，只有具备完整shared.manage的管理员可以进入。HTTP、fallback、RPC、SSE和WebSocket统一经过服务端身份与权限校验。退出或授权变更关闭既有原生连接；外部变更按3秒周期、2秒请求超时重检，另有调度延迟。一般成员的业务API执行各自权限规则，但不开放共享的原生工作台。

共享账号创建是管理员预置账号，并未发送SMTP邮箱验证。邀请邮件、找回密码、第三方SSO、MFA和原生dsh多账号会话隔离仍待后续接入。

## 验证与维护

隔离HTTP provider与真实PostgreSQL测试覆盖初始化、会话加密/续期/撤销、Cookie及Origin、伪造身份、角色读写和绑定保护。真实GoTrue/browser验收通过专用`auth-acceptance-*`工作区及临时账号运行，入口为`backend/scripts/verify-account-browser.mjs`，需要显式设置`METAONTOOS_ACCEPTANCE_MUTATIONS=true`。它不会初始化正式管理员；结束后仅清理明确创建的账号与数据，比较原业务/身份/Auth用户/Storage摘要。验收结果见[记录](../../integrations/dsh-workbench/verification/account-service/README.md)。

宿主适配器使用官方补丁组合规则：禁用原webserver行，再插入保留完整WebServer配置的新适配器。补丁的`name`只是原模块匹配条件，不能作为替换字段。适配器入口有独立且无`dsh.client`声明的宿主包，避免官方模块发现误加载第二份业务客户端。官方组合器、客户端发现回归与真实宿主启动同时验证这两点。

本机真实GoTrue验收5组通过：管理员初始化、共享账号创建及绑定、本体持久读回、低权限拒绝、进程重启会话读回、人员停用和退出旧cookie/原生连接失效。清理后原业务/身份/Auth用户/Storage摘要一致；正式管理员保持未初始化。源码535项、后端41项、真实数据库15项、账号浏览器14项及所有类型检查通过，证据见上述验收目录。

日常构建/重启仍使用`npm run dev:restart`，只管理登记且进程身份匹配的固定实例，保留既有数据库及dsh-home。

集成时保留远程main已交付的本体建模模块。建模command/check/preview均使用当前账号actor；check/preview虽然是POST，仍按Nest选中的handler分配read权限，写命令独立要求write。新增建模输入及发布表单使用账号命名空间，退出时一并清除该账号的未提交缓冲。合并后源码573项、后端56项、真实数据库20项通过；真实GoTrue链路5组重跑通过，包含管理员建模写入及页面读回、读POST/写命令权限、停用与重启读回。原业务、身份、Auth用户及Storage摘要一致，独立评审无残余P1/P2。
