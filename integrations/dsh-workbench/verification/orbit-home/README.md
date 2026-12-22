# 平台本体图谱首页核验

2026-12-21。正式 DSH 工作台首页已由 3D 球体星图改为“本体的可交互图谱”。`HomePage` 不再渲染 `OrbitHome`；`OrbitHome.tsx`、独立的 `docs/prototypes/orbit` 效果稿及其测试保留，历史星图截图不再作为当前首页证据。

## 数据与交互

- 图谱读取当前已发布本体的只读概览接口 `/metaontoos-platform/ontology-kernel-api/models/active-overview`，汇总对象类型、属性及已声明的对象关系；不使用本地种子或缓存冒充实时模型。
- 首页支持滚轮缩放、拖拽空白处平移、加减缩放、重置视图。点击对象节点打开侧边详情，展示名称、标识、父类型、说明、生命周期/状态、属性及按当前对象视角归类的入边、出边、自关联关系；点击关系可切换到关联对象。
- 加载、空模型、接口不可用均有明确中文状态。空态统计为 0 且不显示节点、边或旧详情；请求失败清空旧数据并提供重新加载。模型实时更新、重命名后刷新页面重新读取，旧选择不保留。
- 页面保留既有 header 的账户/退出登录/新建对话以及“进入本体中心”入口。与底部聊天 dock 分区布局，390px 手机宽度无横向溢出，详情在窄屏内可打开和关闭。

## 最新核验证据

- [浏览器回归报告](report.json)：隔离 Chromium 中 `node scripts/test-orbit-home-browser.mjs` 的 10 项检查，2026-12-21 本地运行 10/10 通过。
- 该浏览器套件对同源概览接口使用显式、只读的 HTTP fixture，以确定性地覆盖慢加载、实时新增与重命名、刷新、空态、503 不可用及脚本属性文本安全；不写数据库、不调用模型，也不修改运行实例或客户端构建。fixture 验证的是展示契约，不等同于真实发布后端联调已验收。
- [主页](desktop-graph.png) · [节点详情](desktop-detail.png) · [实时更新后](desktop-live.png) · [空态](desktop-empty.png) · [错误态](desktop-error.png) · [新建对话与 dock](desktop-composer.png) · [手机首页](mobile.png) · [手机详情](mobile-detail.png)
- [纯函数单测](../../test/ontology-graph-home.test.mjs) 覆盖空模型、确定性分层布局、无效/悬空关系、环与自关联、标签截断、适配/缩放/平移、详情关系视角。

本地预览的身份探测可能返回 401，未配置本体内核时其他只读目录可能返回 503；套件只容忍这些明确的预期响应，图谱概览的故障态另有独立检查，其余页面错误或非预期 HTTP 失败仍使回归失败。`failure.png` 仅在某次运行失败时生成；运行开始即清理旧失败截图，成功时不会保留。

## 回归命令

在 `integrations/dsh-workbench` 下：`npm test`、`npm run typecheck`、`npm run build:platform`、`METAONTOOS_PLAYWRIGHT_PACKAGE=<带 playwright 的 package.json> node scripts/test-orbit-home-browser.mjs`。浏览器回归需已有受管的本地运行实例（`METAONTOOS_RUNTIME_FILE` 可指定其 `runtime.json`）；本轮未重启固定实例，真实后端及 CI 远端结果以对应执行记录为准。
