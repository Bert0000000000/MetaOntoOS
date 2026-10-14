# 平台前端框架验收

日期：2026-10-14。实际运行官方 dsh `0.2.1-alpha.2`，使用独立 `3101` 和 `.local/platform/home`；本轮未重启或替换既有工作台服务。模块页面沿用验证过的 `dec9e282…` 内容快照。

结果：严格类型检查、构建、19项单元测试和9项浏览器验收通过；浏览器 pageErrors 为空。新增框架经独立复审，配置失败阶段的焦点问题已修复。

- [登录桌面](login-desktop.png) · [登录390px](login-mobile.png)
- [首页桌面](home-desktop.png) · [首页390px](home-mobile.png)
- [完整报告](report.json)

验证包括未配置认证状态、登录焦点与背景隔离、预览进入/刷新恢复/退出、五中心实际主页面导航、官方对话入口、390px布局，以及配置失败重试。配置失败与登录阶段共用原生 HTML dialog top layer，避免与官方首次使用说明竞争焦点；登录结束恢复官方说明和工作台。

Supabase SDK 的密码错误、成功、会话失效、退出网络异常使用浏览器隔离的 Auth HTTP 协议 fixture。fixture 显式实现 CORS 和 API 版本响应头；成功后仍需实际调用 SDK `getUser()`。该结果证明接入代码的行为，不是企业认证环境或真实业务数据验收。

复跑：先 `npm run start:platform`，然后 `npm run test:browser`。默认使用当前 Windows 主运行时的 Playwright；可将 `METAONTOOS_PLAYWRIGHT_PACKAGE` 指向其他已安装 Playwright 的 package.json 来选择浏览器运行时。检查不保存浏览器认证 cookie，不打印 entryUrl，不发送模型消息或执行真实业务写操作。
