# 共享配置中心原型制作步骤

> **For agentic workers:** Use inline execution for this local prototype. Steps use checkbox syntax for tracking.

**Goal:** 提供身份、授权、凭据与公共参数的完整可交互示例，公共运维暂缓。

**Architecture:** 复用当前 HTML 原型外壳与 dsh 嵌入协议，新增纯状态模块、视图、交互和作用域样式。页面采用独立本地存储，模拟判断不实施真实业务动作。

**Tech Stack:** 本地 HTML/CSS/JavaScript、Node 原生测试、现有 Playwright。

**Spec:** `docs/prototypes/shared/design.md`

## Global Constraints

- 首版制作 SHARED-01–05 的可交互示例；公共运维 SHARED-07 暂缓。
- 不采集真实密钥；原型标识始终可见。
- 保存草稿不修改生效版本；失败保留原值与输入。
- 保留现有并行修改、服务、身份、数据库与所有中心示例；只修改必要入口。

## 1. 可复核的模拟领域状态

- [x] 添加 `docs/prototypes/tests/shared-state.test.cjs`，先运行确认缺少能力导致失败。
- [x] 添加 `assets/shared-state.js`：`createDemo()`、`dispatch(state, action, payload={}, context={})` 返回 `{ok,state,message}`；`evaluate(state, request)` 返回 `{decision,access,reason,roles,scope,hiddenFields,policyVersion}`；`credentialCheck(state, request)` 返回 `{ok,reason,version}`。
- [x] 用字面请求检查撤权、代理交集、字段/记录范围、自动/确认策略、凭据轮换和参数草稿隔离。
- [x] 运行 `node --test docs/prototypes/tests/shared-state.test.cjs`，确认全部通过。

## 2. 五个工作主题与完整交互

- [x] 新增 `shared-center.html`、`assets/shared-center.css`、`assets/shared-views.js`、`assets/shared-center.js`。
- [x] 列表/详情、编辑表单、草稿生效、试算、变更记录、失败恢复、只读和键盘关闭使用同一状态接口。
- [x] localStorage 写入前核对已读版本，写失败不显示成功；不保存凭据材料。dsh 注册未保存检查与主题路由。
- [x] 仅在现有本体路由和数据/应用中心导航加入共享入口，不覆盖其他修改。

## 3. 浏览器核验与展示

- [x] 新增 `tests/shared-browser.cjs`，用独立 loopback 临时端口检查覆盖表 B01–16；报告记录页面/资源错误、外部请求、源文件哈希和截图。
- [x] 运行 `node docs/prototypes/tests/shared-browser.cjs`，修复实际失败后核验。
- [x] 运行相关本体状态回归和路由检查；对截图作视觉核对。
- [x] 添加 `verification/shared/README.md`，按实际结果更新覆盖表、原型状态和入口说明。
- [x] 仅启动自己的独立预览端口，在 Codex 打开共享配置页面；现有 3099/3101/5174 进程保留。
