# 统一平台图标验收

日期：2026-10-14。实际实例：`http://127.0.0.1:3101/`。

侧栏首页与五中心、账户和官网入口、首页指标卡、快捷开始、中心卡片、刷新与跳转操作统一为圆角线性 SVG。本体对象目录、六个模块导航及树节点展开按钮采用相同图标定义；页面重新渲染后继续保持。共同绘图基线为 24 单位画布、1.75 线宽、圆角端点与转角，按位置使用 14–20px 显示尺寸，并继承当前青蓝主题。

图标集中维护于 `src/icons.mjs`，React 和同源模块 DOM 共用相同路径。模块图标适配只改变装饰性节点，保留原按钮、可访问名称、导航和业务事件。平台构建沿用 `dec9e28243e99ae2b6191a65d22d2dd2129f32f5542ba86f902e056be371b29a` 模块快照，旧布局构建也明确纳入两个新图标源文件。

验证：严格类型检查、平台客户端和旧布局客户端构建、29 项单元测试、6 项图标浏览器检查、8 项 Dashboard 检查及 9 项原有登录和导航检查通过。图标报告的页面错误与设置写入请求均为空。

明暗配色检查使用真实主题渲染与浏览器系统色彩模拟。当前宿主偏好固定为浅色，因此在隔离浏览器中仅改写 `/api/settings/describe` 的主题读取响应，使 `ui-theme` 的偏好为 `system`；其余真实响应字段保留。该只读协议 fixture 不调用设置写接口，不改变宿主配置。全部检查使用独立浏览器上下文，不保存业务修改或发送模型消息。

- [浅色首页](current/home-light.png) · [深色首页](current/home-dark.png)
- [本体目录](current/ontology-light.png) · [收起侧栏](current/sidebar-collapsed.png)
- [390px 首页](current/home-mobile.png) · [390px 中心卡片](current/centers-mobile.png)
- [最终报告](current/report.json) · [替换前页面](baseline/failure.png)

复跑：在 `integrations/dsh-workbench/` 运行 `npm run typecheck`、`npm run build:platform`、`npm run test:icons`。浏览器检查需要已有本地平台实例。
