# 顶部平台导航纠偏验证（2026-12-23）

范围：MetaOntoOS 平台中心入口（首页 / 本体中心 / 数据中心 / AI 中心 / 应用中心 / 共享配置）应位于主面板顶部的居中胶囊导航，而不是 DSH 原生侧栏。本目录记录纠偏后对本地固定实例 `http://127.0.0.1:3103` 的真实登录验证。

- 证据由隔离的 Playwright 探针 `integrations/dsh-workbench/.local/theme-preview/probe-live-topnav.mjs` 采集（使用运行配置中的开发账号经真实登录表单进入，不写仓库）。
- 固定实例由 `npm run dev:restart` 重建并加载当前工作树（`runningRevision=currentRevision=4fca6e55`）。

| 文件 | 说明 |
| --- | --- |
| `topnav-report.json` | 11 项检查全部 `ok: true`，`errors: []`，`capturedAt=2026-12-23T07:46:29.160Z` |
| `topnav-home-light-1600.png` | 平台首页：顶栏居中六项胶囊，`首页` 为激活态；侧栏只有 DSH 原生入口，无「平台首页」行 |
| `topnav-onto-light-1600.png` | 进入本体中心后同一组顶栏仍在主面板顶部，`本体中心` 激活，页面显示真实本体总览 |
| `topnav-native-session-1600.png` | 点击原生侧栏「新建会话」后 DSH 会话正常出现，平台顶栏不占会话区域；账户行仍可回平台首页 |

检查点（摘自 `topnav-report.json`）：

1. 侧栏底部账户行是常驻的平台首页入口（`data-testid="metaontoos-home"`，`aria-label="返回平台首页与账户"`）。
2. 首页显示六项顶栏并标记「首页」激活。
3. 顶栏位于主面板顶部（实测 `x=631, y=13, w=618, h=40`），不在侧栏区域。
4. 原生侧栏中「平台首页」文本计数为 0。
5. 本体中心保留同一组顶部导航并标记「本体中心」激活。
6. 顶部「首页」按钮（`data-testid="metaontoos-nav-home"`）可返回平台首页。
7. 原生 DSH 会话内不渲染平台顶栏；点击账户行可从原生会话返回平台首页。
8. 全程 `pageErrors=[]`。

说明与边界：

- 探针仅验证浅色主题（系统偏好深色时 live 页面不随之切换，探针按设计跳过该子项，不计失败）。
- 原生侧栏保留 DSH 自有入口（新会话、插件、自动化任务、工作区等）与平台补充的账户行/官网/退出登录/设置；平台中心不再向 `sidebar.panellist` 或 `sidebar.session.action` 注册任何行。
- 以上为本机固定实例验证；腾讯云生产发布后需复查。
