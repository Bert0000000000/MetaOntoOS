# AI 模型服务实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task.

**Goal:** 将原型的模型登记、调用约束、可用性检查与调用记录逐项实现为真实服务（AI-01.01–04）。本计划依赖方法版本功能完成，不提前改变正在实施的契约。

**Architecture:** 扩展现有AI资源/不可变版本模型，复用事务内共享身份授权、凭据保险库、CAS、RLS和受保护宿主代理。模型配置进入发布版本；服务端适配器按明确协议调用实际端点。后续dsh适配消费同一已发布配置与调用边界，不能用原生默认模型静默替代平台配置。

**Tech stack:** 当前锁版React/WorkbenchUI、NestJS/Fastify、Drizzle/PostgreSQL、官方dsh0.2.1-alpha.2。

## 已有依据和约束

- 用户已批准完整正式化设计与逐功能提交/推送main；不再请求启动许可。
- 用户已指定首个真实提供方为DeepSeek。2026-10-15核对[官方首次调用说明](https://api-docs.deepseek.com/)及[Chat Completions契约](https://api-docs.deepseek.com/api/create-chat-completion/)：默认接入`https://api.deepseek.com`，模型标识`deepseek-flash`，使用`POST /chat/completions`。页面显示的模型名称只证明选择，实际调用须另验；不使用旧知识猜测模型名。该默认可在草稿中明确调整，凭据通过共享配置录入或选择，聊天中不索要密钥。
- 原型`docs/prototypes/assets/ai-state.js`的模型明确区分external/internal，包含modelId、endpoint、credentialRef、capabilities、contextLimit、timeoutMs、retries和固定版本备用；模拟调用结果不可进入正式路径。
- 现有`SharedRepository.readCredential`仅供可信服务，在当前身份/资源范围检查后解密；不得增加返回秘密的浏览器路由。共享凭据scope仍由共享中心管理。
- 已安装dsh公开`LlmAdapter`、`LlmRuntime.registerAdapter/prepareCall/stream`和`GenerateOptions`接口；pi-ai公开协议包括`openai-completions`与`openai-responses`。使用锁版源码核实实际映射，不依赖未验证的宿主私有状态。
- 首版配置至少支持OpenAI兼容Chat Completions与Responses；能力未实现的协议不能只保存成“已生效”。内部模式允许明确的内部推理端点；不因“内部”跳过凭据/身份检查。
- `endpoint`沿用原型语义，表示API基址（可含`/v1`等固定路径前缀），UI明确命名“服务API基址”。适配器在已验证基址下追加所选协议的固定`chat/completions`或`responses`路径，不能把用户输入当完整任意请求路径。URL不得携带userinfo、query或fragment，出站请求不跟随携带凭据的重定向。端点来自当前获准发布配置，任务输入不能覆盖URL或credentialRef。实施网络校验，拒绝元数据/管理端口等越权目的地，同时保留用户已要求的内部推理接入。
- 每个功能独立实现、复核、真实API/DB/浏览器验证、提交和推送；CI与固定3103/3104验收由父级完成。保留现有WIP、服务、数据库、账号、凭据与dsh home。
- 所有验收写入使用生成UUID工作区和显式`METAONTOOS_ACCEPTANCE_MUTATIONS=true`，精确清理并比对既有数据。正式真实提供方调用所需端点/凭据在调用前核实，未配置时明确不可用；fixture仅证明协议/故障规则，不冒充真实提供方。

## Task 1：模型登记和接入方式（AI-01.01）

**Files:** AI共享契约、资源校验/仓储/版本解析、增量迁移、迁移runner/CI、模型编辑器/详情与目录筛选、HTTP客户端、相关领域/API/DB/前端测试。

- [x] 先写真实API RED：创建`kind:'model'`，实际保存/新服务读回；错误协议/URL/字段拒绝且无修订历史变化；已发布模型版本不可修改；当前权限/停用规则同方法。
- [x] 用类型判别联合扩展资源与版本，保留所有已有方法字段/历史/旧客户端行为。现有`kind=method`数据库约束必须用增量迁移扩展；不重建资源表。共享资源仍为受保护的`ai`。
- [x] 复用当前20条/8MiB分页和AI专用传输限额。模型/方法筛选在服务器进行，游标绑定资源类型、搜索和当前身份；目录及版本历史不得重新引入无界读取。旧客户端省略类型时仍获取方法目录。
- [x] 初始`ModelConfig`：`description:string`（0–4000），`mode:'external'|'internal'`，`protocol:'openai-completions'|'openai-responses'`，`modelId:string`（1–200），`endpoint:string`（合法绝对URL，最长2048），`credentialRef:string`（有效共享凭据ID），`capabilities:('text'|'structured'|'tools'|'vision')[]`（唯一、至少text）。接入方式与协议分别说明，模型标识不是平台资源UUID。
- [x] 选用凭据只展示当前允许该身份/AI资源使用的有效元数据；服务器在保存/发布重新核对scope与状态；每次实际调用检查属于后续Task3。没有共享读取权限时通过AI受保护的精简选项接口返回允许引用的ID/名称/版本，不扩大为整个共享配置读取。
- [x] 目录正式开放模型筛选/创建/详情/编辑/版本/停用，方法保持可用；身份切换、未保存保护、pending receipt和409比较规则覆盖新模型表单。登记/发布只证明配置可引用，不显示尚无检查的“服务可用”。
- [x] 覆盖相关类型/构建/测试，提交本功能，报告选择器与当前限制。实现58dbf39、修复197c8fa、组合725bb3d，独立复核0/0/0；本地12/23/13及真实账号9项证据见model-registry，账号首轮载体关联与后续并行保全失败保留原始区别。main/CI/固定交付由父级记录。

## Task 2：任务适用范围、上下文与调用参数（AI-01.02）

**Files:** 模型契约/校验/编辑器/详情、相关API与前端测试。

- [x] 先写保存/读取上下文、输出限制、temperature和适用任务的RED，检查边界/类型/未知字段与失败不写入。
- [x] 扩展`contextLimit`（整数256–2,000,000）、`maxOutputTokens`（整数1–contextLimit）、`parameters:{temperature?:number}`（0–2）、`taskTypes:('conversation'|'analysis'|'extraction'|'generation')[]`（唯一、至少一项）。协议不接受的参数在发布和服务端预检中明确拒绝；实际调用前复核由Task3接入，不显示参数已经实际执行。
- [x] 旧模型草稿/发布版本按精确已知旧七字段shape兼容，完整新shape可显式清空可选参数。保留旧字段，不改历史；旧版本明确未配置执行参数，编辑时提示平台默认预算并须显式保存/重新发布。真实执行还须检查任务要求。
- [x] 提供服务端`preflightModelContext`，对真实输入、系统说明和工具声明做有界保守估算并预留输出，返回估算方法；不接受浏览器Token数，不冒充提供方用量。累计JSON字节在遍历中检查，畸形数组拒绝。实际调用入口尚未存在，接入每次调用及提供方上下文错误持久化由Task3/4完成。
- [x] UI可维护约束并清楚展示发布值；实际读回/刷新/冲突/390px验证通过。实现522b749、边界修复af87071/cacb536；独立复核0/0/0、模型浏览器15及真实GoTrue账号9项通过，证据见model-constraints。main/对应CI/固定入口交付由父级另行记录。

## Task 3：真实可用性检查、超时重试与受约束备用（AI-01.03）

**Files:** 服务端模型协议适配器、调用协调/持久记录及迁移、当前授权/凭据解析、保护路由/客户端、模型检查与记录面板、真实协议故障测试。

- [x] 先写可控本地HTTP提供方的行为RED：请求协议/模型/参数/凭据真实送达；无/撤销凭据不发请求；超时取消；重试次数固定；重定向不转发key；禁用/撤权后的后续尝试立即拒绝；不满足约束的备用不调用。测试明确标记fixture，不冒充外部提供方验收。
- [x] 配置`timeoutMs`（100–300000）、`retries`（0–3），可选`backup:{resourceId,version}`与`allowBackup:boolean`。备用必须是明确的已发布模型版本，活跃、当前有权限/凭据，能力/任务/上下文满足本次要求；禁止环形链、隐式最新版本及无限备用。
- [x] 可用性检查明确选择保存草稿修订或已发布版本，持久化所检查的准确快照。对提供方发送最小实际请求并验证相应协议的输出；仅HTTP200、非空错误HTML或模型列表不等于可推理。检查不会自动发布配置。
- [x] 调用协调在请求前持久化ID/快照/actor，当前状态与授权每次尝试重新检查；仅对明确定义的可重试错误做有限重试，未知结果明确记录。取消可中止请求但不伪造“提供方没有执行”。当前操作超时/取消后迟到结果不覆盖终态。
- [ ] 与共享凭据相连的真实提供方至少跑一次当前调用/读回验收；未具备凭据时保持该项联验待完成，先继续不依赖此输入的知识等功能。不要用fixture结果把此项登记为完整交付。
- [x] 对真实API/DB、协议、当前授权与表单进行复核/验证后独立提交。实现9cd389a、修复558d98b/913c479/4c90fc4；独立复核无剩余发现，原冻结载体实际浏览器17及真实GoTrue账号10项通过，保留个人原生运行服务的组合源138/288/211及类型/构建通过。工程提交不替代上一项真实DeepSeek凭据联验；main/CI/固定入口另附交付证据。

## Task 4：实际调用用量、延迟与采用配置记录（AI-01.04）

**Files:** 调用结果/attempt契约、仓储/事件与查询、模型记录UI、相关真实接口与浏览器测试。

- [ ] 先写调用后重启读回、多个attempt/备用实际配置、提供方缺失usage、错误与只读/跨工作区不可见的RED。
- [ ] 每次调用/尝试记录实际resourceId/version/modelId/protocol、当前credential版本引用（不含材料）、状态、开始/结束/延迟、稳定错误码、提供方requestId及其实际usage。缺失用量为unknown/null，不能写0冒充已测。
- [ ] 原始key、Authorization头和可能回显秘密的错误体不进入历史/页面/日志。展示安全错误类别与诊断关联ID；输出归任务/调用结果，不推定业务写入成功。
- [ ] 记录查询按当前AI读取授权及RLS，历史保留而停用阻止新调用；并发、重启、取消/迟到结果和重复请求不能重复记作完成。后续dsh调用沿用此边界及快照关联。
- [ ] 真实UI可读采用配置、attempt、用量/未知、延迟和失败原因；独立验证提交并取得main/CI/固定入口证据。

## 完成判据

四项各自附实施提交、真实持久化和独立复核；有实际提供方的调用证据才能完成相应调用功能。模型登记与调用服务不代表dsh成员已消费，AI-02需另行证明真实适配、资源传递、执行/中断恢复和宿主记录关联。
