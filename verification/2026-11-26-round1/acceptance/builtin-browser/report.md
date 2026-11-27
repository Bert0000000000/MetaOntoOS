# 内置 Chrome 浏览器操作验证

时间：2026-11-26 13:00–13:02（北京时间）
运行态：3103/3104，`runningRevision=2e72fad0`
浏览器：本机 Google Chrome，无痕窗口 + 独立 `--user-data-dir`，CDP `127.0.0.1:9223`

## 方法

- 不使用 Playwright 渲染路径，直接启动本机 Chrome 无痕窗口，经 Chrome DevTools Protocol `Runtime.evaluate` 操作页面、`Page.captureScreenshot` 截取页面表面。
- 登录页输入使用原生 `HTMLInputElement.value` setter + `input` 事件，点击“登录并进入工作台”；凭据来自本机私有 `local-account.json`，未写入仓库。

## 结果

1. `/login` 真实渲染：工作邮箱、密码、登录按钮、返回官网与背景图均正常；无控制台异常。
   - 截图：`builtin-browser-login.png`
2. 登录成功，URL 变为 `/workbench`；DSH 工作台壳、左侧导航、会话列表、输入框正常加载。
   - 截图：`builtin-browser-workbench.png`
3. 点击“数据中心”，插件页加载成功；显示“138 份可访问的数据 / 114 个来源数据集 / 13,604 条已保存记录”，数据目录表格正常。
   - 截图：`builtin-browser-data-center.png`
4. 点击“运行记录”，通知收件箱与运行失败通知正常加载；无空白页或前端崩溃。
   - 截图：`builtin-browser-runs.png`

## 说明与限制

- 补充 `fresh-session-check.json`：Playwright headless Chromium 连续 3 个全新上下文执行 dev-login→`/workbench`，3/3 渲染五中心导航、无 `Loading plugins…`、无插件/ws 403，用于关闭 #44 的竞态回归。
- `cua` 窗口截图在 Chrome 页面被遮挡/非前台时会得到只含浏览器外框的空白图；改用 Chrome 自身的 `Page.captureScreenshot` 捕获页面表面，排除该截图工具限制。
- 本次只验证登录、工作台、数据中心目录、运行记录通知的浏览器可见性；A9 batchId 没有专门 UI 展示，仍以 `acceptance/a9-batch/` 的 API/落库证据为准。
- 不改变 53 项验收统计；属于交付前 UI 冒烟，不是新增功能验收。
