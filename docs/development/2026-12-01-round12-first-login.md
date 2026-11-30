# Round 12：首次 dev-login 启动进度页

## 背景

首次点击“一键登录”时，`/metaontoos-platform/auth/dev-login` 在请求内同步等待个人运行时容器首启。实测容器从 StartedAt 到 dsh web 就绪约 80 秒，浏览器请求先超时；第二次登录仅 573ms。问题不是身份冷缓存，而是浏览器承担了容器冷启动等待。

## 改动

personal 宿主保留原有会话创建，但登录成功后 303 到同源启动进度页：

- 新路由：`GET /metaontoos-platform/auth/dev-login/starting`
- 进度页轮询：`GET /metaontoos-platform/personal-runtime`
- 就绪：`location.replace('/workbench')`
- 401：回 `/login`
- 150 秒：显示“可继续等待或改用登录页”
- 非 personal 宿主保持原行为；CSP 使用请求级 nonce；landing 与注入值转义 `<`/`>`/`&`。

契约变化：personal 宿主 `Location` 不再是 `/workbench`；调用方应跟随 303，不应把 Location 当作落地页。

## 验证

- 单测 28/28；质量门禁 28/28。
- 宿主模拟 3s 冷启动：202ms 进度页、2.8s 轮询、会话 200。
- 浏览器模拟 4s 冷启动：3.58s 落地 `/workbench`，0 CSP 违规。
- API 50/50、UI 24/24；未发现新的 P0/P1。

## 边界

真冷启动仍约 80 秒，本轮只保证“可见、可等待、自动进入”，不缩短容器启动。生产登录 #91 与 CI #105 仍阻断，生产未验证。
