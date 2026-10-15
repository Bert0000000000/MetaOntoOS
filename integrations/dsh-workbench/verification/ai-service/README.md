# AI 服务验收

2026-10-16。当前本地验收覆盖 AI-07.01、AI-07.02、AI-07.04、模型登记 AI-01.01及模型约束AI-01.02：目录、方法目标/前提、步骤、输入输出、判断依据、案例/限制、模型接入/参数配置、不可变发布历史及启停。登记/参数发布仅证明配置可引用；实际提供方调用、dsh 消费及团队执行仍待实现。main、CI 与固定实例的交付状态以交付记录为准。

## 最新版本及容量验收

交付组合版本b83c201包含并行首页更新0b7a260。重新构建后[浏览器23/23](versions/integrated/report.json)、[浮动输入13/13](versions/integrated/floating-input/report.json)及最新[真实账号7/7](../account-service/report.json)再次通过；实际客户端均为`dfee356a165c7e9a277bf2d54003f2cd29fc5d9cb388baa173e36bb681b28a0e`。两组严格启动器清理/保全通过，账号报告保留其既有轮换/审计例外。下方capacity组是合并前的完整修复证据，仍保留供追踪。

- 后端98/98、数据库47/47、前端246/246、宿主144/144通过；三处类型检查及构建通过。大配置真实Nest/DB/HTTP代理测试覆盖最大中文及JSON转义字段，未缩小已批准的字段容量。AI请求8MiB/响应9MiB，集合按20条和8MiB双重分页，其他领域原有限额保持。
- [最新浏览器报告](versions/capacity/report.json)23/23及[启动报告](versions/capacity/launcher.json)：在已有20条生命周期路径上，验证25条目录/25个版本的显式分页、全目录搜索、失败搜索后原游标继续、跨页输入恢复、跨页在途发布仅一次POST、历史加载失败重试且无重复。源码/实际送达客户端冻结一致，零页面错误及模型请求，严格既有行摘要保全和UUID清理通过。
- [最新浮动输入报告](versions/capacity/floating-input/report.json)13/13及[启动报告](versions/capacity/floating-input/launcher.json)：与23项使用同一客户端`7f0ab9f356891e552eafce516c25263bdd243bc6341f2ce69a4860dc8b84fb92`，长表单最后使用限制和保存按钮在桌面/390px均可达，所有既有几何/焦点/清除断言保留。
- [版本页面](versions/capacity/versions-desktop.png)、[目录分页](versions/capacity/catalog-pagination.png)、[历史分页](versions/capacity/history-pagination.png)均为真实服务与隔离验收资料。
- [真实GoTrue账号报告](../account-service/report.json)7/7：实际第二人员发布/启停，SQL与HTTP核对作者、只读/撤权、身份切换隔离、重启和退出；同一冻结客户端实际送达。业务/身份/用户/Storage保全通过，提供方审计/登录时间和加密Token轮换字段的原有比对例外在报告内公开，审计未删除。生成的三个账号及唯一工作区精确清理。
- 历史失败证据保留：`versions/pre-reenable-wait-*`为等待启用读回过早；`versions/capacity/pre-hash-path-*`为源文件哈希路径写错；`pre-search-wait-*`为搜索后过早读取旧DOM；`account-pre-setup-report.json`为新账号流程重载后未处理原生无密钥配置弹窗。均已修复验收脚本并重跑通过，没有弱化产品授权或断言。
- [固定工作区版本迁移复核](versions/capacity/active-workspace-version-migration.json)：显式外部配置、49张表完整行摘要及私有配置在重复迁移窗口均不变；版本表强制RLS，应用角色仅SELECT/INSERT，无UPDATE/DELETE。初始增量0006 DDL早于该复核，报告不补造其原始前后摘要。

## 早先方法目标和步骤验收

- 正式 React 页面直接挂载到官方 dsh 主区，经保护代理访问 NestJS/Drizzle API，使用现有真实 PostgreSQL。
- 以下为b8ca577之前的独立步骤交付证据；当时后端98、实际数据库34、前端228及宿主144项通过。
- `METAONTOOS_ACCEPTANCE_MUTATIONS=true node scripts/ai-acceptance.mjs --browser`：14/14 浏览器路径通过，启动器两项检查通过。在既有保存/读回、在途响应恢复、键盘、刷新、409、503、未保存保护、只读/撤权、API重启、390px深浅主题基础上，新增步骤增删排序/输入输出/依据的真实持久化，以及重复步骤422不改修订、旧页面保存保留新字段。
- [浏览器报告](method/report.json)保存当前源码哈希与客户端哈希，运行前后一致，零页面错误和模型请求；[启动报告](method/launcher.json)确认 UUID 测试工作区清理，以及既有本体/共享/账号/AI/Auth/Storage 行的数量和摘要保持一致。
- [桌面](method/saved-desktop.png)、[窄屏深色](method/mobile-dark.png)、[窄屏浅色](method/mobile-light.png)为本次实际服务端保存路径的截图，内容是隔离验收数据。
- [步骤桌面截图](method/steps-desktop.png)展示真实服务保存后读回的步骤顺序、输入输出和判断依据。
- `--floating` 在同样的独立API/dsh及严格清理窗口内运行完整浮动输入回归；可用`METAONTOOS_AI_OUTPUT`指定独立报告目录。[13/13报告](steps/floating-input/report.json)和[启动报告](steps/floating-input/launcher.json)确认同一客户端2418092d…在桌面/390px长表单末项与保存按钮可达、数据保全和清理通过。保留的preflight失败来自测试客户端路径选择；pre-task2-field失败来自新增字段后原“最后假设”已不在表单末尾，两项测试配置均已修正，既有几何断言未删除。
- [当前工作区迁移复核](method/active-workspace-migration.json)：外部配置指向local-ontology，登记修订5→6且仅一条追加历史；重复执行保持不变，复核窗口48张表摘要及私有配置一致。初次迁移已提交后，验收比较SQL Result与Array原型时中断，初次完整前后摘要未保留；报告明确区分不可变历史核对和随后重复执行保全，未虚报初次摘要通过。

验收使用独立测试工作区、3143/3144 端口及独立 dsh home；未重启固定服务或修改原会话。运行配置及准入信息仅保存在忽略的私有目录，不进入报告。API 重启证明记录在浏览器报告中。

早先这组浏览器验证使用可信宿主绑定的测试身份。当时真实GoTrue账号6/6检查现已扩展为上方最新7/7；真实账号授权改变和退出会关闭原生连接，报告保留对应401/503诊断。

## 模型登记验收（AI-01.01）

组合源码725bb3d保留并行文件识别修复1e18399；模型实现58dbf39、编辑状态/搜索修复197c8fa经过独立复核，剩余C/I/M为0。后端106/106、数据库47/47、前端272/272、宿主145/145及三处类型/构建通过，详见[本地检查](model-registry/local-validation.json)。

- [模型浏览器12/12](model-registry/report.json)覆盖DeepSeek基址/模型标识和声明能力真实保存及SQL读回、最小凭据选项、错误/跨类型写入原子拒绝、409显式比较与采纳、未保存类型切换、不可变版本/启停、在途创建、23模型分页和全目录搜索、失败类型切换重试、首屏外编辑及在途保存、独立浏览器/重载、390px主题和凭据撤销。
- [方法回归23/23](model-registry/method-regression/report.json)和[浮动输入13/13](model-registry/floating-input/report.json)使用同一实际客户端`3d45f10c8a73d5aadc1f21eb094e628f7b87e75b99a3422d8d7ebe99e5f04862`；三组启动报告均保留严格既有行摘要检查与精确UUID清理。
- [真实GoTrue账号9/9及保全](model-registry/accounts/before-carrier-hash-report.json)额外验证模型的旧账号迟到响应隔离、实际第二人员发布作者及SQL版本、无Shared读取权的AI只读人员仅见获准引用、撤销立即失效。首轮有实际送达完整Buffer匹配但未内嵌SHA；[载体关联复核](model-registry/accounts/carrier-association.json)将事前冻结stage及复核时stage/live/platform同一SHA关联，独立复核认可。随后仅增强报告元数据的两轮仍9项行为及显式载体通过，但[最新严格保全失败](model-registry/accounts/report.json)和concurrent-recognition-report因并行主工作区识别变动保留为失败，未冒充通过。首轮保全仍按报告明确排除提供方审计/登录时间及加密会话轮换字段，审计未删除；原UUID所有14张作用域表及对应提供方账号再次只读核验均为0。
- [固定工作区迁移复核](model-registry/schema-migration.json)执行受支持0005/0006/0007全链；49张表完整摘要和私有配置不变，恢复版本表强制RLS与SELECT/INSERTonly。0007初次增量DDL早于此复核，不补造初次完整摘要。
- 历史及失败窗口保留在before-shared-editor、first-repair-attempt、pre-grant-restoration、before-recognition-merge、concurrent-primary-recognition和concurrent-session-refresh。分别区分旧构建、测试同名定位、并行迁移后的缺失权限、主工作区识别任务变动和正常提供方会话轮换。保全断言未放宽，也未回滚其他工作区记录；后续空闲窗口独立取得完整通过记录。

本功能只登记/发布配置引用；凭据材料为UUID验收用临时参考令牌，没有真实提供方推理，不代表可用性、参数执行、用量或dsh消费已完成。[模型桌面](model-registry/model-saved-desktop.png)与[实际账号隔离](model-registry/accounts/model-real-account-switch.png)均为隔离验收资料。

交付前main继续推进到0aafdd3，正常合并为f3294a5并保留两次本体推理修复。25个AI来源文件摘要保持，认证路径未改；识别策略输出限制改变了完整客户端哈希。组合后后端107、前端272、宿主149及类型/构建通过；[当前模型浏览器12/12](model-registry/integrated/report.json)使用实际新客户端`f15f58ff692de8e801a9d56fdc5e89588b995932a970ae6764e6fd496f5c5737`，[严格清理/保全](model-registry/integrated/launcher.json)通过。早先方法/浮动/账号报告保留其原3d45载体，不改写为新哈希；[组合记录](model-registry/integration-validation.json)明确区分，当前完整方法/模型组合仍由推送后CI再次核验。

GitHub main、对应 CI 与固定入口发布状态见交付记录，不从本地测试推定已发布。

## 模型约束验收（AI-01.02）

实现522b749及后端边界修复af87071/cacb536经独立复核，最终C/I/M0/0/0。完整旧七字段shape和新四字段扩展分开；旧客户端保存保留新约束，完整配置parameters:{}显式清空；旧不可变版本如实显示尚未配置执行参数。初始完整后端110/前端278/宿主149及类型/构建通过；最终后端专用JSON预算/数组修复另有聚焦7/7与类型检查。客户端始终`1f926fc99e7dd49b7c2887eafb33b06e9d1b6721177bbd4f598f2295f2e550ab`，详见[分层检查记录](model-constraints/local-validation.json)。

- [浏览器15/15](model-constraints/report.json)及[严格清理/保全](model-constraints/launcher.json)覆盖表单参数/任务实际保存和SQL读回，非法输入与DeepSeek不受支持Temperature发布拒绝均不写历史，显式清空、旧客户端合并、旧版本保留、390px深浅主题及末项/保存按钮位于原生输入框上方。旧版本fixture只在新UUID验收作用域INSERT，未修改任何已有版本。该浏览器报告来源为af87071，随后只修复服务端工具schema畸形数组；未改UI/持久化路径或客户端，当前完整组合另由CI核验，未重标本地报告来源。
- [真实GoTrue账号9/9](model-constraints/accounts/report.json)在最终cacb536后端与同一显式SHA客户端上完成：第二账号的约束输入不会被第一账号迟到响应覆盖，第一账号保存约束、第二实际发布作者和不可变版本经HTTP/SQL核对；无Shared读取权的AI只读者仅见获准引用，撤销后立即失效；API进程重启后草稿和版本参数仍读回一致。既有业务/身份/用户/Storage保全、三个临时账号及UUID作用域清理通过。沿用原先明确的提供方审计/登录时间及加密Token轮换字段例外，审计未删除。
- [390px参数表单](model-constraints/model-constraints-mobile-light.png)、[DeepSeek发布拒绝](model-constraints/deepseek-temperature-rejected.png)均为隔离资料，真实提供方请求数为0。当前只实现参数声明和有界服务端预检helper；后续调用协调器接入、实际参数效果、用量及dsh消费仍未完成。
- 失败证据保留：accounts/before-proxy-ready为7项完成后健康检查与受保护配置冷启动就绪的竞态；provider-outage为真实身份提供方连接中断，含清理请求失败；before-specific-navigation-ready为模型行为已核对但恢复账号时networkidle等待失败。测试现在等待实际同cookie会话/账号/受保护配置就绪，401/403仍直接失败；不等全局网络空闲。若产品配置重试按钮出现，仅可在恢复就绪后使用一次并记录次数；最终通过窗口未使用这项重试。
- [中断后独立清理](model-constraints/accounts/after-provider-outage-cleanup.json)确认原失败UUID没有剩余提供方用户，仅删除1条该测试账号绑定及2条该测试共享记录；独立窗口49张其他表摘要不变。该恢复证明不将原失败窗口改写为通过。before-context-fix保留两次边界修复前的浏览器原始结果。
