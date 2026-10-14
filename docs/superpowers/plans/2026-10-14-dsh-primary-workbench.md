# dsh Primary Workbench Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox syntax for tracking.

**Goal:** 将 MetaOntoOS 四中心和共享配置实际接入官方 dsh 主界面的右侧工作区。

**Architecture:** 官方 dsh 保持独立运行，由独立 MetaOntoOS 插件登记导航和右侧标签页。现有模块以同源嵌入模式复用，业务示例状态继续由原型自己的存储负责。UI 实接与企业登录、业务后端交付分别报告。

**Tech Stack:** Node.js、官方 dsh 0.2.1-alpha.2、Cordis client 插件、原有 HTML/JS/CSS、Playwright。

**Spec:** `docs/superpowers/specs/2026-10-14-dsh-primary-workbench.md`

## Global Constraints

- 保留当前未提交文件、原有全局 dsh 配置及会话；不重置仓库，不推送。
- 使用独立 `.local` home；锁版验证升级。
- 原型中的数据、权限与模型结果保持示例标识。
- 不自动调用模型，不请求或写入新的模型密钥。
- 使用官方右侧扩展接口，不直接修改官方核心。

## Task 1: 模块嵌入路由

**Files:** `docs/prototypes/index.html`、`assets/ontology-workbench.js`、独立嵌入样式及测试。

**Interfaces:** 消费 `?embed=dsh&center=ONTO&page=objects`；中心限定既有清单，本体工作主题与其他中心模块按实际登记校验。输出可被同源 iframe 装载的模块页面。

- [x] 先编写浏览器验收：嵌入模式与独立模式、五中心深链接、无效路由、保存后刷新、窄屏。
- [x] 验证新行为尚未实现时的失败，再实现最小路由与嵌入布局。
- [x] 复跑本体状态与浏览器回归，保留已有交互。

## Task 2: 官方 dsh 插件与独立运行

**Files:** `integrations/dsh-workbench/` 包、客户端/宿主入口、启动配置与测试。

**Interfaces:** 消费现有 ModuleCatalog 与 `/metaontoos/index.html?embed=dsh&center=...`，注册独立页面类型并调用 `ctx.sidebarRight.openTab`；host 静态根仅为原型目录。

- [x] 核对锁定版本的实际 client/host 包契约，添加可运行插件与边界测试。
- [x] 登记四中心及共享入口、右侧页签与无会话反馈；业务页面不携带访问凭据。
- [x] 提供独立 home 的启动器，安装本地锁定运行时，不修改全局安装。
- [x] 在官方 dsh 中验证插件加载与页面挂载；记录原生会话初始化方式。

## Task 3: 整体浏览器验收与文档

**Files:** 新增本次浏览器验收、`docs/prototypes/verification/dsh-workbench/`、ADR 与当前索引。

- [x] 实际浏览器验证五入口、右侧本体编辑、中心/会话切换、恢复、全屏与窄屏。
- [x] 由独立 reviewer 检查实现、静态根边界、导航生命周期及已有 WIP 保留。
- [x] 更新状态、操作说明和升级步骤，启动可操作的官方 dsh 工作台并请求在本聊天浏览器展示。
- [x] 最终仅依据实际验收报告完成情况与未接入的企业登录、模型和业务接口。

## 执行记录

- Ruling: 其他聊天持续更新同一原型文件，浮动目录的功能测试通过但源码一致性无法稳定。集成包构建内容寻址的原型快照，官方宿主加载已验证快照，测试从同一快照执行并把结果写到快照之外；原目录继续保留并行工作，后续重建即可纳入更新。
- 最终：官方宿主浏览器 7/7、嵌入 16/16、独立缺陷复核 9/9、状态引擎 155/155、本体回归 40/40、context 回归 24/24、集成包测试 7/7。固定版本为 `dec9e28243e99ae2b6191a65d22d2dd2129f32f5542ba86f902e056be371b29a`，259 文件完整性校验通过。最终依据、源码稳定性与边界见 `docs/prototypes/verification/dsh-workbench/README.md`。
- 基线：`node --test docs/prototypes/tests/ontology-state.test.cjs docs/prototypes/tests/semantic-state.test.cjs`，83/83 通过。
- 基线：`node docs/prototypes/tests/ontology-workbench-browser.cjs`，40/40 浏览器路径通过，控制台错误、页面异常、外部请求均为 0。
- Ruling: 继续在用户选定的当前目录实施，采用新增集成包和小范围原型修改；当前原型尚未跟踪且是本轮必要输入，另建基于旧提交的 checkout 会丢失这部分上下文。不提交或改写其他现有 WIP。
- Ruling: 用户已批准聊天内具体方案并要求执行，设计与计划作为实施记录，不再重复请求批准。
- Ruling: 实施期间当前目录新增应用中心与数据中心原型。嵌入适配复用这些实际页面，保留并行新增的业务逻辑，以独立共享脚本和精确小范围补丁接入；其余中心按当前实际进度展示，不把已有页面退回占位。
- 复审修复要求：保留多会话 iframe 时，干净页面需同步新草稿，旧快照保存需阻止覆盖；未保存表单缓冲按稳定的会话/标签 owner 隔离；自然语言、发布说明与例外核对等输入同样纳入保留范围。由独立 reviewer 的实际双页面复现驱动验证。
