# 本机一键登录（2026-11-24）

## 1 目的

本机开发实例每次会话到期后都要在 3103 登录页输一次密码。DSH 工作台的内置浏览器面板是独立的 cookie 罐，脚本无法代用户输入，因此增加一条**仅本机可用、默认关闭**的一键登录入口：

```
GET http://127.0.0.1:3103/metaontoos-platform/auth/dev-login
```

访问即下发与普通登录完全相同的会话 cookie，并 303 跳到 `/workbench`。它不修改登录页、不改变账号模型、不引入旁路鉴权：签发出来的仍是真实 GoTrue 会话（`identity.sessions` 行 + 封装的 access/refresh token），与登录页产出的会话等价，受同一 `healthy`/过期/退出语义约束。

## 2 生效条件

两个条件同时满足才会签发，缺一即返回 404（响应体与"账号接口不存在"一致，外部无法探测开关状态）：

1. 私有运行配置 `D:/Hermes/Runtime/MetaOntoOS/development/backend-config.json` 的 `auth` 下有 `devLogin`：

   ```json
   {
     "auth": {
       "devLogin": { "email": "admin@metaontoos.com", "password": "…" }
     }
   }
   ```

   该文件在仓库外、由维护者保管，与 `serviceRoleKey`、`vaultKey` 同处一层；秘密不落仓库。

2. 请求来自回环地址（`127.0.0.1` / `::1`）。判断在宿主侧完成（`req.socket.remoteAddress`），网关本身也只监听 `127.0.0.1`。

只为本机配置的这一个账号签发；`email` 必须是已绑定的账号，密码必须与 GoTrue 中的当前密码一致，否则后端返回 401，宿主按 404 处理。

## 3 实现

| 位置 | 作用 |
| --- | --- |
| `backend/src/identity/service.ts` | `IdentityConfig.devLogin`（可选）与 `devSession()`：无 `devLogin` 时抛 404 `DEV_LOGIN_DISABLED`，否则复用 `login()` 的完整签发路径（GoTrue 取 token、落库、下发 cookie） |
| `backend/src/app.ts` | `POST /api/auth/dev-session`：与其他 `/api` 路由一样要求宿主令牌，返回同一 `sessionResult` 形状 |
| `backend/src/config.ts` | 启动校验：`devLogin` 存在时必须是 `{email,password}`，邮箱格式合法、密码 12–128 字符，否则拒绝启动 |
| `integrations/dsh-workbench/src/account-auth-host.mjs` | `GET /metaontoos-platform/auth/dev-login`：回环检查 → 复用已有有效会话（避免重复签发）→ 否则调 `/api/auth/dev-session` → 303 到工作台；任何拒绝都折叠成 404 |

复用已有会话这一点很重要：面板每次打开都会走同一路径，若已有未过期 cookie 就直接 303，不会在 `identity.sessions` 里堆行。

## 4 开与关

```bash
# 开启：在私有 backend-config.json 的 auth 下加 devLogin，然后重建重启
npm run dev:restart

# 关闭：删除 auth.devLogin，再 npm run dev:restart（或重启 API 进程）
```

只改后端配置时不需要重建镜像，但 `dev:restart` 是唯一被支持的"构建成功后重启固定实例"路径（它会重写 `instance.json` 并同步运行版本）。

## 5 验证

```bash
# 未登录（无 cookie）：应 303 + Set-Cookie，跳 /workbench
curl.exe -i -s "http://127.0.0.1:3103/metaontoos-platform/auth/dev-login" | Select-String -Pattern "HTTP/|location|set-cookie"

# 未开启时：应 404 {"message":"账号接口不存在。"}
```

自动化覆盖在 `integrations/dsh-workbench/test/account-auth-host.test.mjs`：签发并跳转、复用已有会话不重复签发、后端关闭时返回 404 且不下发 cookie。

## 6 边界与注意

- 这是**开发期便利**，不是生产能力：生产配置不应写 `devLogin`，否则本机任何进程都能以此为某个账号开会话。
- 账号密码轮换后 `devLogin.password` 必须同步，否则入口返回 404（后端 401）。
- 会话时长仍由共享配置的 `sessionMinutes` 决定（当前 1440 分钟），一键登录不绕过它。
- 该入口不隐藏登录页，也不替代 `auth:setup` 的首个管理员初始化流程。
