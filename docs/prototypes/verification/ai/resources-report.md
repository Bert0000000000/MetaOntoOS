# AI 资源与数字员工状态验证

日期：2026-10-15（2026-10-14 初版，2026-10-15 独立复核修订）。范围：实施计划 Task 1，资源与数字员工状态层。结果：59 项资源测试通过；与实际 AIRuntime 及模块集成测试联跑共 107 项通过（资源 59、运行 44、集成 4）。此报告是本地模拟状态证据，页面与 49 项交互最终验收由主任务另外核验。

## 文件与命令

本任务仅创建以下文件，未暂存或提交，未修改其他中心文件，未请求远程服务或重启现有服务：

- `docs/prototypes/assets/ai-state.js`
- `docs/prototypes/tests/ai-state.test.cjs`
- `docs/prototypes/verification/ai/resources-report.md`

从仓库根执行：

```text
node --test docs/prototypes/tests/ai-state.test.cjs
# tests 59; pass 59; fail 0; skipped 0

node --test docs/prototypes/tests/ai-state.test.cjs docs/prototypes/tests/ai-runtime.test.cjs docs/prototypes/tests/ai-integration.test.cjs
# tests 107; pass 107; fail 0; skipped 0

node --check docs/prototypes/assets/ai-state.js
# exit 0
```

测试先于实现。最初 27 项以 `AI resource behavior must be implemented` 断言失败，退出 1；随后缺失工具声明、部分 MCP 结果、资料通用编辑索引失效、当前权限核对、默认评测集、草稿对旧装载的影响、损坏状态、结构声明、隐含版本与固定身份引用等增量测试逐次先看到相应断言失败，再实现并通过。测试检验实际状态变化、持久回执与不变量；错误及只读检查同时断言返回原状态引用和原输入未被修改。

2026-10-15 复核修订后的 SHA256：

```text
ai-state.js       29BAF663657FF1D6815D2180408D8CAC86819AC2EB685A5A87516A6EB0A86811
ai-state.test.cjs E851AC28986637FECDCDF6393F83529273AEF4B4382220F2B5004AB55AD75C1B
```

## 公共 API

浏览器全局 `AIResources`；CommonJS 同名 API。资源管理不依赖 AIRuntime 提前存在；运行动作在 dispatch 时才解析浏览器全局或 `require('./ai-runtime.js')`。

| 接口 | 结果与规则 |
| --- | --- |
| `createDemo()` | 独立 JSON 状态：schemaVersion 1、revision 0、十个固定资源、team-analysis、eval-evidence、完整记录数组 |
| `validateState(state)` | `{ok,message?}`；检查资源、资料/分段、历史、团队引用、评测集及模拟回执结构；来源尚未读取的严格失败装载可保留 null 快照；不修复原输入 |
| `dispatch(state,action,payload,context)` | `{ok,state,message,id?,details?}`；成功深拷贝且 revision 加 1；拒绝返回原状态引用 |
| `resource(state,id)` | 当前资源的独立拷贝；不存在返回 null |
| `config(state,id,version?)` | 缺省返回草稿；明确版本从 history 再从同版本 published 解析；不存在返回 null，禁止退回草稿 |
| `consumers(state,id)` | `{id,name,kind,version}` 数组；资源草稿/发布/历史、团队成员及记录/装载/任务/评测快照共同阻止引用删除 |
| `checkResource(state,id,context?)` | `{ok,issues}`；版本、缺失/停用、递归依赖、工具契约、身份、范围、语义、内容与兼容检查 |

资源保存保留 published 与历史。新资源为 draft、version 0、published null；发布形成新明确版本。已发布资源的草稿编辑保留旧版本 availability，额外 `draftAvailability:'unchecked'` 表示草稿待核对，避免把仍可引用的 v1 错误阻断。方法实现关联 `implementations` 不参与强制装载依赖图，允许 SKILL 引用该方法。

## 动作与负载

| 动作 | 负载 | 状态变化 |
| --- | --- | --- |
| resource-save | `{id?,type,name,config}` | 创建或修订同一资源草稿；同类型重名、变更稳定资源类型、非模拟端点和密钥字段拒绝 |
| resource-publish | `{id}` | 内容/依赖核对后复制新 published 和 history；旧版本保留 |
| resource-status | `{id,status}` | active / disabled / draft；未发布资源不能启用 |
| resource-delete | `{id}` | 无使用者才删除，保留其他资源和旧证据 |
| knowledge-document-save | `{id,document:{id?,title,content,source,sourceVersion,scope,tags?,expires?,status?}}` | 新资料或文档修订；更新 version，保留 document.history，索引待重新处理；部分编辑保留 semanticClaims/sourceStatus/sourceKind/停用或明确过期状态 |
| knowledge-document-delete | `{id,documentId}` | 删除草稿资料，不改已发布版本或历史检索出处 |
| knowledge-index | `{id,documentId?}` | 按固定 180 字符分段；独立 indexVersion 加 1；records 写入资料/来源/索引版本及分段定位；停用和明确过期资料不重新索引 |
| knowledge-search | `{id,query,scope?,version?}` | scope 支持字符串或数组；与当前授权、当前源范围交集；records 保留原文、命中片段、版本与语义差异 |
| resource-test | `{id,version?,input?}` | 按八种类型保存独立模拟试用回执；缺省为明确标注的草稿预览 |

下列动作委托 AIRuntime，返回其同结构结果，不额外增加 revision：team-save / team-publish / team-status / team-delete / runtime-load / task-create / task-event / evaluation-set-save / evaluation-set-delete / evaluation-run。新 team-save 输入省略 members / taskPlan 时，仅在请求边界明确构造空数组；显式错误类型拒绝。运行模块成功结果通过统一状态校验后才返回成功，已损坏存储不做归一化。

context 支持计划内 scene，以及 scopes / allowedScopes / objectScope、allowedTools、allowedResourceIds / deniedResourceIds、identityStatus、credentialStatus、allowBackup、backupUnavailable、now。viewer、denied、saveFailure 拒绝管理和运行；applyFailure、sourceUnavailable、incompatible、loadFailure 在资源写入/调用路径拒绝且不变更状态。runtime-load 可成功写入明确的来源不可读失败回执，保留空成员与 null 快照。modelTimeout / partial / cancelUnknown 是可成功保存的模拟失败或不确定结果回执，`ok:true` 表示回执状态已生成，不表示模型/业务成功。

## 固定配置字段与试用结果

共同配置为 description / dependencies，dependencies 每项 `{id,version}`。固定资源标识与计划相同。

| 类型 / 标识 | 配置字段 | resource-test 输入与独立结果 |
| --- | --- | --- |
| knowledge / knowledge-handbook | documents、directories、tags、semantics；资料含 id/title/content/source/sourceVersion/scope/status/version/indexVersion/tags/expires/chunks/history/semanticClaims/sourceStatus | 输入 query 或 question、scope；results/omitted；结果含 original、text、start/end、sourceVersion、documentVersion、indexVersion、semanticDiffs |
| method / method-compare | goal、assumptions、conditions、steps、input、output、criteria、cases、restrictions、sources、semanticRefs、implementations | 输入 question、assumptionsMet；步骤完成记录、原文来源与 SKILL 实现；前提不满足拒绝 |
| skill / skill-evidence | instructions、conditions、inputSchema、outputSchema、compatible、dependencies、allowedTools、files、resourceBase | 输入 question；summaryStatus discovered 与 contentStatus loaded 分列，返回固定文件内容、相对定位、原文 citations、executedCode false |
| model / model-external, model-internal | mode、modelId、endpoint、credentialRef、contextLimit、timeoutMs、retries、backupModelId、backupModelVersion、allowBackup、capabilities、parameters | 输入 question、contextTokens、requiredCapabilities、allowBackup；attempts、actualModelId、modelVersion、modelIdentifier、backupDecision、configuration、usage、durationMs、output |
| mcp / mcp-business | provider、endpoint、credentialRef、scope、tools；工具含 id/name/kind/inputSchema/outputSchema/version/centre/status/scope | 输入 operation discover/call、query、toolId、arguments、toolVersion、businessRef；tools/matches 或 call/output；写动作仅产生 APP businessAction 待确认或 unknown，executed 与 businessSuccess 均 false |
| service / service-review | endpoint、capabilities、identityRef、timeoutMs、scope | 输入 question、message、event cancel；interactionKind external-service、externalTaskId、messages、progress、output.reference、externalStatus、cancelRequested/Confirmed、businessReverted false |
| dsh / dsh-platform | componentVersion、enabledCapabilities、source、endpoint、identityRef、objectScope、allowedTools | 输入 question、event interrupt/resume；mapping 的 platformTaskId/hostSessionId/hostTaskId/resultRef、事件与受约束上下文，realHostApplied false |
| employee / employee-analyst, employee-reviewer | job、responsibilities、conditions、instructions、identityRef、objectScope、outputSchema、allowedTools、dependencies、semanticRefs、owner | 输入 question；员工版本、主模型/调用尝试、各自知识/方法/工具/SKILL、原文 output.citations 与待核对产出；businessSuccess false |

每个试用/检索 details 即写入 records 的记录。共同字段：id、kind、resourceId、resourceType、resourceVersion（草稿为 null）、configSource（draft/published）、draftRevision、simulated true、status、at、snapshot.resources。快照逐项包含 id/type/version/config 深拷贝，后续保存或发布不会改写已有记录。

知识资料为 doc-handbook / doc-upload；访问范围 business。语义为 semantic-customer v1，published，差异只产生 candidate true / formalDefinitionCreated false。两名员工共同采用明确知识/方法/SKILL 版本，但分析员工主模型 model-external、只允许 business-read；核对员工主模型 model-internal、允许 business-read 与 business-write。dsh 组件为 0.2.1-alpha.2，能力 AgentTeam / SKILL / task / interrupt / resume。eval-evidence 含有参考与无参考样本；真实模块联跑证明无参考样本保留 pending-human。

固定凭据引用：credential-model-demo / credential-ai-demo / credential-business-demo。固定执行身份引用：identity-analyst-demo / identity-reviewer-demo / identity-service-demo / identity-review-demo / identity-employee-demo。其他凭据或身份值拒绝进入配置；所有服务端点使用 https 与 .invalid。

## 行为证据与覆盖边界

| 资源侧范围 | 关键测试 |
| --- | --- |
| P01 维护、只读、引用删除与失败 | R01–R08、R25–R27、R35、R40、R42、R45–R49、R55–R59 |
| P02 来源/资料/索引独立版本、权限缩减、历史依据与语义候选 | R09–R14、R30、R36、R38、R41、R50–R52 |
| P03 方法前提、步骤、出处、实现和版本 | R15、R43、R52、R54 |
| P04 内容发现/装载、输入输出、兼容和工具契约 | R16–R17、R28、R37 |
| P05 主模型、受限重试、备用许可及明确版本 | R18–R19、R32、R44 |
| P06 工具发现、契约、读调用、应用写引用与不确定结果 | R20–R21、R29、R39 |
| P07 外部委托/消息/产出、超时和取消未知 | R22、R31 |
| P08 dsh 映射、中断与能力/范围核对 | R23、R31 |
| P09 同一员工配置、逐员工资源及输出结构 | R01–R02、R24、R34、R53 |
| P12 / P14 与真实本地运行模块连接 | R33–R34、R45–R49、R55–R59；与 AIRuntime 和模块集成测试全部 107 项联跑 |

## 独立复核后的实际修复

复核发现之前的校验把 AIRuntime 合法的来源不可读失败回执判为存储损坏。R45–R47 通过实际 AIResources → AIRuntime dispatch 先重现失败，再验证修复后的 JSON 保存/刷新与后续正常操作。null 快照仅允许 loads 中 status/readStatus 为 failed、source/read 阶段 failed、空成员、未应用/摘要受阻/内容未完成、teamVersion null、明确问题和固定元数据字段的回执。活跃装载、资源记录及内容承载回执仍必须保留有效资源快照；R48–R49、R55 检验错误放宽、缺失集合和损坏快照均被拒绝。

R50–R52 重现并修复未来有效日期下明确 expired 状态被保存/索引静默改为有效的问题。明确过期保持资料历史和可维护配置，排除新索引、当前/历史版本检索与方法原文试用；只有明确把生命周期改回 pending 并重新处理才能恢复检索。过期资料不把仍有其他可用资料的整个知识库配置阻断。

R53 证明员工 public 范围不能因为委托人的 business 权限而取得业务原文、方法依据或业务工具。员工声明与调用者授权取交集后用于资源核对及每个实际嵌套调用，拒绝不生成记录或泄露快照。R54 证明方法 sources 即使没有重复登记到 dependencies，也参与当前授权、来源状态、明确版本解析与使用快照；反向 SKILL implementations 继续保持普通关联，避免强制装载循环。

最终 P13 复核发现团队 draft / published / history 配置缺失 members 或 taskPlan 时，旧校验会通过而页面直接访问数组造成异常。R56–R59 四项先重现失败，再验证所有持久化团队配置都必须有明确数组，历史版本必须是唯一正整数且配置完整；JSON 删除字段仍被拒绝，原数据不变。新保存的不完整空草稿只在请求边界生成空集合，能持久化读回但不能发布；显式 null / 非数组不被静默改写。联跑 I03 与 R45–R47 继续证明合法来源不可读的 null 装载快照没有被这次收紧阻断。

来源处理、模型调用、MCP、A2A、dsh、成员会话、用量与耗时均为固定本地模拟。结构校验实现本轮声明使用的基本 JSON Schema 类型、required、properties、items、enum；不宣称完整 JSON Schema 引擎。资源状态不读写浏览器存储、不写回本体/数据/应用/共享中心，不执行能力包代码。保存后浏览器持久化、跨标签冲突、未保存保护、390px/短屏/嵌入和页面 49 项覆盖需引用主任务浏览器报告。本报告不能证明真实模型、宿主 Team、企业授权、协议互通或正式业务闭环。
