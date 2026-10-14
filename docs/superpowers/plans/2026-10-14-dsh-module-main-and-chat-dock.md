# Module Main Page and Conversation Dock

> **For agentic workers:** Use subagent-driven-development for the independent dock, browser acceptance, and review tasks.

**Goal:** 点击模块后以模块为主页面；所有非对话主页面显示最右侧可收起的官方对话，收起后在页面底部保留快捷输入。

**Architecture:** 复用官方 `main` 主页面扩展和 `conversation.content` 工厂。中心不再自动切回对话或要求先建会话。非对话时以自有 `rightbar` 占位预留右列，单一对话工厂常驻 `shell.bottom`，展开使用自有占位的测量位置，收起回到底部正常文档流。回到原生对话时卸载该工厂并撤销临时右栏覆盖，恢复官方界面。

**Tech Stack:** 已锁定的官方 dsh 0.2.1-alpha.2、公开 Slot/Factory API、React、Playwright。

## Constraints

- 用户已明确指定本次布局，按其指令直接实施，无需再次确认同一意图。
- 不修改官方依赖核心、不替换发送服务、不自动调用模型、不读写模型密钥。
- 同一会话同时只挂一个可编辑工厂；展开与收起保留同一输入实例。
- 仅重建插件客户端，沿用已经验收的 `dec9e282…` 模块快照。
- 保留当前配置、原生会话、模块草稿及并行 WIP。
- 复用官方模型选择、附件、命令与审批输入链；审批出现时不可藏在限高快捷栏内。

## Tasks

- [x] 核对官方嵌入工厂、当前会话绑定、主页面与右侧布局的公开接口。
- [x] 添加真实宿主浏览器验收，先记录原布局不满足新要求。
- [x] 中心导航改为直接显示模块主页面，保留旧右栏页面类型以兼容已有会话。
- [x] 实现所有非对话页面共用的单实例对话栏与底部快捷输入。
- [x] 验证主区与右侧位置、五中心、收起展开、草稿、会话及原生页面切换、窄屏与错误边界。
- [x] 独立复核组件生命周期及更新说明，刷新用户当前页面并交付截图。

## Execution record

- 最终实际宿主浏览器 8/8，客户端和模块摘要核对通过，sourceChanged=false；边界测试 7/7 与宿主 smoke 通过。
- 独立复核修正加载态判定：不能以空 conversation snapshot 是否存在作为加载完成条件，采用 openState、summary.blank 和父会话状态。
- 首页/登录任务并行将共享入口改为 client.tsx。为保留其 WIP 并避免覆盖，本次新增 build-layout/start-layout/layout-host，使用独立内容寻址客户端包；原 build/start/lib 不回退。停止原所属 3099 进程前，官方只读会话检查 running=0。
- 已在用户当前浏览器刷新，实际打开本体主页面，并收起对话，确认底部快捷输入和“展开对话”入口可见。原生用户会话与配置保留。

## Acceptance boundary

页面内业务仍为已有原型。浏览器验收不发送模型消息；快捷输入必须使用真实官方输入组件及其原有提交处理，不用模拟发送替代。企业身份和业务服务边界不因布局变化而改变。
