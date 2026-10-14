# AI 中心智能资源与数字员工交互原型实施计划

> **For agentic workers:** Use writing-plans and dispatching-parallel-agents for the independent domains below, then integrate and verify in this session. Steps use checkbox syntax for tracking.

**Goal:** 完成用户已确认的智能资源主线 AI 原型，包括数字员工配置、团队引用、dsh 配置读取与逐成员 SKILL 装载预览、智能任务和评测。

**Architecture:** 静态页面复用现有原型外壳。资源状态模块与运行状态模块输出可序列化独立 AI 状态，页面通过统一 dispatch 使用；类型专属视图与控制器分开。团队装载明确解析员工与资源版本，读取、摘要发现、内容装载和运行分别记录。

**Tech Stack:** 本轮原型的 HTML / CSS / JavaScript、Node test runner、Playwright；正式 React + TypeScript 方向不变。

**Spec:** [AI 中心设计](../../prototypes/ai/design.md)、[49 项映射](../../prototypes/ai/coverage.md)、[ADR 0016](../../adr/0016-ai-center-digital-employee-source.md)。用户于本轮明确“OK。完成原型设计”，授权依此制作，不再请求制作确认。

## Global Constraints

- 工作根：`D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology`，当前 `codex/metaontoos-prototypes-and-frontend-20261014` 分支；基线 `8a9b2c6`。不重置、清理、操作其他中心存储或重启正在运行的 3099 / 3101 / 8770 服务。
- 首版为本地模拟，不调用真实模型、资料源、MCP 或 A2A，不执行上传代码，不采集密钥。端点使用 `.invalid`，凭据仅固定引用。
- 49 个领域编号不增造，P01–P14 逐项提供交互与失败状态；实际制作和核验后才更新覆盖数。
- 每个协作任务只编辑指定文件，不提交或暂存其他任务文件。当前目录已有用户全部中心资料与运行依赖，采用独立 AI 文件和明确所有权完成；不迁移 checkout 或更换宿主 home。
- 页面存储键 `metaontoos-ai-center-v1`；先成功持久化再显示保存成功，跨标签写冲突阻止旧表单覆盖，损坏状态显式恢复。
- 390px 窄屏 / 短屏无页面横向溢出，表格与页签内部滚动；所有编辑、返回、关闭有焦点及未保存保护。

## 固定数据与模块契约

浏览器全局为 `AIResources` 和 `AIRuntime`，Node 同时通过 CommonJS 导出。`ai-runtime.js` 在 `ai-state.js` 前加载；资源模块可在 Node 中 require 运行模块。

```js
AIResources.createDemo();
AIResources.validateState(state); // {ok, message?}; 不静默修复损坏存储
AIResources.dispatch(state, action, payload, context); // {ok, state, message, id?, details?}
AIResources.resource(state, id); // 当前资源记录
AIResources.config(state, id, version); // 显式版本配置；无版本才返回草稿
AIResources.consumers(state, id); // [{id,name,kind,version}]
AIResources.checkResource(state, id, context); // {ok, issues:[string]}
AIRuntime.dispatch(state, action, payload, context); // 同一返回结构
AIRuntime.resolveTeam(state, teamId, context); // {ok,status,members,issues,snapshot}
```

失败返回原状态不修改；成功 clone 后 revision + 1。只读 context.role=`viewer` 时管理及运行 action 均拒绝。context.scene 支持 `normal`, `saveFailure`, `applyFailure`, `sourceUnavailable`, `denied`, `incompatible`, `modelTimeout`, `loadFailure`, `partial`, `cancelUnknown`。

```js
state = {
  schemaVersion: 1, revision: 0,
  resources: [{id,type,name,status:'active',availability:'available',version:1,
    draft:{description:'',dependencies:[]},
    published:{description:'',dependencies:[]},
    history:[{version:1,config:{description:'',dependencies:[]}}]}],
  teams: [{id:'team-analysis',name:'分析与核对团队',status:'active',version:1,
    draft:{goal:'分析并核对业务资料',leadId:'employee-analyst',
      members:[{employeeId:'employee-analyst',version:1,role:'分析'},
        {employeeId:'employee-reviewer',version:1,role:'核对'}],
      taskPlan:[{id:'step-evidence',subject:'整理依据',employeeId:'employee-analyst',blockedBy:[]},
        {id:'step-review',subject:'核对产出',employeeId:'employee-reviewer',blockedBy:['step-evidence']}]},
    published:{/* 与初始 draft 相同 */},history:[]}],
  records: [], loads: [], tasks: [], evaluationSets: [], evaluations: []
};
```

记录样例说明中的注释是数据结构解释，不是实际待填充要求。资源 type 为 `knowledge`, `skill`, `method`, `model`, `mcp`, `service`, `dsh`, `employee`。固定资源 id：`knowledge-handbook`, `method-compare`, `skill-evidence`, `model-external`, `model-internal`, `mcp-business`, `service-review`, `dsh-platform`, `employee-analyst`, `employee-reviewer`。两名员工均引用明确模型 / 知识 / 方法 / SKILL 版本，工具范围分别配置；团队从员工取得资源，不拷贝另一个员工记录。

config.dependencies 使用 `{id,version}`。知识库 config.documents 含 `{id,title,content,source,sourceVersion,scope,status,version,indexVersion,tags,expires}`。方法含 goal / assumptions / steps / input / output / criteria / cases / restrictions；SKILL 含 instructions / conditions / inputSchema / outputSchema / compatible / dependencies / allowedTools / files（相对资源路径及固定内容）；模型含 mode / modelId / endpoint / credentialRef / contextLimit / timeoutMs / retries / backupModelId / capabilities；MCP 含 provider / endpoint / credentialRef / tools（id/name/kind/inputSchema/outputSchema/version/centre/status）；service 含 endpoint / capabilities / identityRef / timeoutMs；dsh 含 componentVersion / enabledCapabilities / source=`AI 中心`；employee 含 job / responsibilities / instructions / identityRef / objectScope / outputSchema / allowedTools / dependencies。

记录保留采用版本和明确 `simulated:true`。团队装载成员结果含 employeeId / employeeVersion / hostSessionId / model / knowledge / methods / tools / skills（id/version/summaryStatus/contentStatus/content/resourceBase）/ status / issues。快照包含所有引用资源配置的深拷贝，任务和评测不被后续发布改写。

## Task 1：资源与数字员工状态（独立任务 A）

**Files:** `docs/prototypes/assets/ai-state.js`, `docs/prototypes/tests/ai-state.test.cjs`。

**Produces:** 上述 `AIResources` 接口与固定数据。动作：`resource-save`（{id?,type,name,config}）、`resource-publish`、`resource-status`（{id,status}）、`resource-delete`、`knowledge-document-save` / `knowledge-document-delete`、`knowledge-index`、`knowledge-search`（{id,query,scope}）、`resource-test`（{id,input?}）。检索及试用结果写入 records，原文和片段可定位。resource-test 按类型演示模型主备 / 超时、SKILL 内容装载核对、MCP 发现与读调用 / 写动作关联、外部服务委托、dsh 映射及员工试运行。

- [x] 先写有意义的失败测试：引用删除阻断；缺失依赖发布拒绝；检索范围 / 版本保留；模型备用受约束；失败不改原状态；只读拒绝。
- [x] 用 `node --test docs/prototypes/tests/ai-state.test.cjs` 验证缺失实现失败。
- [x] 制作资源 / 员工维护、核对、版本、依赖查询和类型专属试用；输出结构稳定，原状态不可变。
- [x] 复跑状态测试并记录命令、测试数和实际边界到 `docs/prototypes/verification/ai/resources-report.md`。

## Task 2：团队读取、任务与评测状态（独立任务 B）

**Files:** `docs/prototypes/assets/ai-runtime.js`, `docs/prototypes/tests/ai-runtime.test.cjs`。

**Consumes:** 上述纯 JSON state，不依赖 AIResources 方法；显式按 history / published 解析版本。

**Produces:** AIRuntime 接口。动作：`team-save`（{id?,name,config}）、`team-publish`、`team-status`、`team-delete`；`runtime-load`（{teamId}）；`task-create`（{teamId?,employeeId?,question,goal,objectScope,outputRequirements,constraints,businessRef?}）；`task-event`（{id,event,content?,stepId?,employeeId?}，event 为 start / claim / assign / message / step-complete / wait / supplement / interrupt / resume / fail / complete / review / cancel / retry）；`evaluation-set-save` / `evaluation-set-delete`；`evaluation-run`（{setId,targetId,targetKind,baselineId?}）。

- [x] 先写失败测试：两名员工读取各自资源；SKILL 摘要与内容区分；权限 / 缺失技能阻断；草稿不改旧装载快照；成员任务依赖与领取；恢复保留版本；评分出处及条件可比。
- [x] 用 `node --test docs/prototypes/tests/ai-runtime.test.cjs` 验证缺失实现失败。
- [x] 制作逐成员读取 / 兼容 / 装载、快照及回执；新任务明确版本及业务委托，取消不等于业务撤回；消息和恢复记录可核对。
- [x] 评测至少包含固定有参考 / 无参考样本，明确规则判断 / 模型模拟评分 / 人工核对；比较只在同评测集和评分规则下有效。
- [x] 用自包含 fixture 测试，不等待 Task 1；集成后再通过真实 createDemo 验证。报告到 `docs/prototypes/verification/ai/runtime-report.md`。

## Task 3：完整界面（独立任务 C）

**Files:** `ai-center.html`, `assets/ai-center.css`, `assets/ai-resource-views.js`, `assets/ai-runtime-views.js`, `assets/ai-views.js`, `assets/ai-center.js`（均位于 docs/prototypes）。允许增加自己拥有的 type-specific view 文件，但不得修改 Task 1/2 文件。

**Consumes:** AIResources / AIRuntime 与上述 payload。先查看模块实际接口再集成；接口缺口反馈协调，不自行修改别的任务文件。

- [x] 新增资源目录、八类资源详情和管理表单；知识资料 / 索引 / 检索、方法步骤 / 出处、SKILL 依赖 / 输入输出、模型调用记录、MCP 工具契约、外部 Agent 及 dsh 适配均能操作。
- [x] 数字员工入口使用同一资源记录；团队维护员工引用、分工与依赖；读取 / 装载逐成员显示版本和失败；任务包含进展、消息、成员归属、补充 / 中断 / 恢复 / 取消、产出引用与核对。
- [x] 评测集可维护，执行报告可定位样本与来源、评分性质、版本快照与比较。
- [x] 存储读回 / 损坏恢复 / 保存失败 / 并发冲突 / 未保存保护 / 键盘焦点；按需详情抽屉，窄屏与短屏使用完整可用区域。
- [x] 页面控件使用真实工作语言，始终原型标识；演示异常只放独立评审面板。记录首版 UI 自查到 verification/ai/ui-report.md。

## Task 4：导航、预览与独立验收（主代理）

**Files:** 现有中心的 AI 入口、ontology-workbench.js 的旧 AI 转向、navigation.mjs 的 AI 路由及其相关测试；`tests/ai-browser.cjs`；verification/ai 证据和 AI 设计 / 覆盖 / 状态文档。

- [x] 先为 dsh AI URL 改向新页面写失败 route 测试，执行看到旧 URL 失败；小范围修改导航，保留其他中心行为与未保存检查。
- [x] 新增隔离浏览器 runner，临时端口与独立 context，覆盖 P01–P14、失败 / 引用版本 / 员工分组 / 并发存储 / 刷新 / 390px / 短屏 / 嵌入；录入页面、资源、控制台错误及外部请求，运行前后代码 SHA256。
- [x] 运行 Task 1/2 全部状态测试、AI 浏览器及直接涉及的导航 / 中心路径回归。发现失败先定位原因再修复并重跑相关路径，不将异常按钮文字当成功。
- [x] 分配独立代码与范围复核，修复真实缺口；49 项根据实际路径逐项标记，存储 / 协议与真实业务边界保持清楚。
- [x] 选择现有可用静态预览或独立空闲端口提供页面，在 Codex 打开结果；不重启现有 dsh。核验当前页脚、已制作功能、证据及最终限制后完成。

## Progress

- 2026-10-14：用户方案与制作授权已确认；资源 / 运行 / UI 文件职责无重叠，JSON 契约共享。A 与 B 以独立测试 fixture 开发，C 用固定契约写视图，后续依实际模块整合；只修改本轮 AI 及必要导航。
- 2026-10-15：四入口 / 八类型及数字员工、团队、任务、评测制作完成。107/107 状态与种子集成、26/26 AI 浏览器、5/5 相关中心回归、3/3 当前导航检查通过；独立复核的全部确定问题修复，当前主报告源码稳定。49/49 表示前端原型范围核验，真实 dsh 配置消费和业务后端仍未接入。预览沿用现有 8770 服务，完整证据见 `docs/prototypes/verification/ai/README.md`；未提交或发布，保留其他在途修改与服务。
