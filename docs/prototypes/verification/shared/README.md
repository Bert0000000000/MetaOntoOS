# 共享配置中心首版与 dsh 开关增量验收

日期：2026-10-14。结论：SHARED-01–05 的 20 项前端示例路径已核验，待用户体验反馈。公共运维按用户选择暂缓；独立公共审计工作台留待后续，配置操作保留必要的本地变更记录。

[原型](../../shared-center.html) · [设计](../../shared/design.md) · [逐项覆盖](../../shared/coverage.md) · [浏览器报告](browser-report.json)

## 实际结果

| 检查 | 结果 | 证据 |
| --- | --- | --- |
| 共享配置与 dsh 开关状态 | 26/26 通过 | [原始输出](state-test-output.txt) |
| 完整浏览器路径及 dsh 增量 | 21/21 通过 | [报告](browser-report.json) |
| 本体、应用、流程引用和数据状态回归 | 137/137 通过 | [原始输出](regression-test-output.txt) |
| 页面 / 控制台 / 资源错误 | 0 / 0 / 0 | 浏览器报告 |
| 外部请求 | 0 | 浏览器报告 |
| 检查前后源码 | 一致 | 报告的逐文件 SHA256 和 `sourceStable=true` |

浏览器覆盖成员和用户组管理、身份草稿与会话有效性、角色分配与撤销、字段与记录范围、Agent 委托交集、自动条件与应用确认要求、凭据轮换及责任中心核对、公共默认与中心覆盖、刷新读回、保存及应用失败、只读、未保存关闭、多标签页冲突、损坏存储恢复、实际存储写失败、执行身份管理、凭据失效及最后管理员保护。

桌面 1536×1000、手机 390×844 均检查页面宽度与表单。五中心入口、`embed=dsh` 隐藏重复外壳、无效路由和 SHARED-07 暂缓页面通过。主题检查提取当前宿主的实际适配 CSS，模拟注入暗色变量，确认强调色与按钮文字跟随宿主。源码主题已改为蓝青色，独立预览默认同步；此项不是现有 3101 实例加载新快照的证明。

## 预览与复现

独立本机预览：[http://127.0.0.1:8770/shared-center.html](http://127.0.0.1:8770/shared-center.html)。本轮预览进程 PID `101884`，只监听 loopback；启动时 8770 空闲。现有 3099 / 3101 / 5174 进程保留，本轮没有重启或改动它们的内容快照。

在仓库根目录运行：

```powershell
node docs/prototypes/shared/preview.cjs --port 8770
node --test docs/prototypes/tests/shared-state.test.cjs
node --test docs/prototypes/tests/shared-dsh.test.cjs
node docs/prototypes/tests/shared-browser.cjs
```

已有预览占用 8770 时直接使用现有页面，或选择另一个空闲端口。浏览器检查使用自己的临时端口、独立浏览器上下文和虚构资料。原型保存键为 `metaontoos-shared-center-v1`，不会重置其他中心的存储。

## 页面截图

[桌面成员页](desktop-members.png) · [凭据引用](desktop-credentials.png) · [公共参数](desktop-settings.png) · [手机成员页](mobile-members.png) · [手机凭据表单](mobile-credential-form.png) · [主题变量模拟](desktop-dark-theme.png)

## dsh 功能开关增量

本轮新增[开关页面](http://127.0.0.1:8770/shared-center.html#dsh)，包含 11 项功能。实际本机包与入口核对见[来源映射](dsh-source-map.json)，目录引用的包均存在；运行时版本为 `0.2.1-alpha.2`，不把此版本推导为每个包都共享相同版本。

新增 D01–08 与 B17–21 检查通过，覆盖草稿/生效、团队入口联动、Goal 与后台任务独立、权限条件、错误格式、失败回退、只读、跨标签页、旧存储兼容、390px 和嵌入主题。21 组浏览器核验前后源码哈希一致，页面、控制台和资源错误及外部请求均为 0。

首次增量核验期间应用中心源码有并行修改，曾记录 `sourceStable=false`；该结果未当作稳定快照验收。之后以当前源码完整重跑通过，当前报告对应最后稳定核验。

[桌面 dsh 开关](desktop-dsh-features.png) · [手机 dsh 开关](mobile-dsh-features.png)

当前是平台能力开关的设计与模拟，不直接写入 profile、停止已有任务或上传日志，也不伪造宿主应用回执。模拟生效后 `runtime.status=not-connected`、`appliedVersion=null`；真实宿主配置下发、重载与消费者读回待后续适配。现有 3099/3101 服务配置未改变。

## 验证边界

全部身份、会话、授权、执行条件、凭据材料、消费者通知和配置生效均为本地模拟。真实身份服务、授权服务、凭据库、配置后端和业务消费者尚未接入；本次报告不证明正式登录、真实权限执行或产品交付。未取得用户对页面、策略细则和后端契约的最终确认。

现有 dsh 3101 使用启动时固定的旧快照。本轮已更新源码中的共享入口，并提供独立预览；将新页面加载到现有实例需要后续更新快照，不能把独立原型核验记为线上或现有实例已验收。
