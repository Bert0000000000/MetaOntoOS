# 个人 AI 配置：模块 1

本页保留模块 1 当时的实现与验收边界。用户后续确认复用官方 Models；本轮已移除产品入口中的自定义提供方表单，并实现个人运行环境。当前入口、运行证据和 3103 交付状态见[最新开发记录](2026-10-16-personal-dsh-runtime.md)，下文的「AI 配置」、共享管理员准入和未接入运行环境均为历史状态。

2026-10-15，在 `codex/dsh-personal-ai-config` 独立工作树完成个人配置持久化、页面验收及独立代码评审。普通账号可从 `/website/ai-settings` 登录并管理本人提供商、模型列表、默认项和 API Key，无需 `shared.manage`。共享原生 dsh 的管理员准入保持原样。

按用户后续要求，工作台入口已移入原生个人配置面板：**左下角「设置」→「AI 配置」**，侧栏不再单独显示「个人 AI 设置」按钮。通过官方 `settings.section` 扩展槽挂载现有配置组件，复用相同账号/API，不复制表单或改写官方核心。面板内省去官网页头与重复退出按钮，跟随平台明暗主题；390px 时只在本节激活期间调整导航与内容布局。独立网址继续服务尚无原生准入权限的普通账号。

提供商新建自动生成 UUID；高级设置允许指定标识，编辑保留原标识。Key 留空保留、填写替换、勾选明确移除；读回仅显示是否配置，不回填已存 Key。保存响应、结果不确定、账号变化、失效、退出及页面卸载后不保留秘密表单。冲突保留非秘密编辑，提示重新读取后核对，不自动重试秘密写入。

配置归属取自验证后的工作区、账号及人员，服务端使用 PostgreSQL 强制 RLS、修订比较和 AES-256-GCM 加密。页面在会话验证后以必填 `accountId` 创建个人配置客户端；每次读取和命令附带受限的 `X-MetaOntoOS-Account-Match`。该值只声明预期账号，不能选择归属或授予权限：真实身份仍由 Cookie 验证，后端在读取/写入前比较，两者不符或缺失即拒绝。此条件防止会话检查响应延迟期间 Cookie 切到另一账号，将旧草稿/Key 写入新账号。代理只额外允许这一明确头，其余调用者身份头仍拒绝。API 固定报告 `runtime.status=not-connected`、`appliedRevision=null`。页面说明保存将在个人运行环境接入后生效；当前没有模型调用，也没有连接测试。

## 真实浏览器范围

使用专用测试数据库 `metaontoos_personal_ai_928cde4c85`；测试在写入前检查 test 模式、明确数据库名及应用/清理连接目标。CI 仅接受明确配置且与迁移连接一致的临时 fixture。所有测试 HTTP 服务绑定 `127.0.0.1` 动态端口，清理仅删除本轮 UUID 工作区的行并核对为空。未启动、停止或修改当前 3103/3104 服务、正式 Auth、DSH_HOME 或现有业务数据。

认证提供方为受控 HTTP fixture，**不是正式 GoTrue 服务验收**。账号初始化、登录、验证、授权、会话和个人配置由真实 NestJS API 处理，保存及刷新读回使用真实 PostgreSQL；浏览器通过生产 `createAccountAuthHandler`、`createPersonalAiApiHandler` 和 `createWebsiteHandler` 访问。没有模拟保存接口。异常测试在真实写入后丢弃或延迟响应，验证结果不确定及账号切换竞争。

11 组浏览器验收覆盖：匿名页先验证账号、普通账号保存、1440/390 响应式布局与刷新、发送命令前在相同修订下切换 Cookie 后拒绝旧账号草稿/Key 且双方状态不变、Key 轮换/保留/移除和默认模型、修订冲突、真实提交后响应丢失、A/B 相同提供商标识的独立状态、旧账号延迟响应、删除默认项及会话到期、默认登录/恶意返回地址保持原生管理员门禁。检查保存后 DOM、输入值、浏览器存储及其写入记录不含测试 Key，页面无外部请求、无未捕获异常。截图在 Key 输入已清空后生成。

新增 4 组原生面板验收，与上述合计 15 组：启动锁定版本的真实官方 dsh，以本轮独立管理员、动态端口和全新 home 验证设置页签挂载与实际交付的客户端一致、Key 保存/读回、切换到通用设置再返回时清空未提交 Key、1440/390 及明暗主题。仍使用同一专用 PostgreSQL 与受控身份提供方；仅本轮 fixture 通过官方 `credentialOnboarding:false` 关闭自动原生凭据引导，未配置原生模型 Key，未更改正式启动策略。子进程仅继承必要系统环境，未继承终端中的模型凭据；测试结束停止本人进程、清除临时传输配置并核对本轮数据库行清理。

- [原生个人配置 1440px](../../integrations/dsh-workbench/verification/personal-ai/personal-settings-desktop.png)
- [原生个人配置深色](../../integrations/dsh-workbench/verification/personal-ai/personal-settings-dark.png)
- [原生个人配置 390px](../../integrations/dsh-workbench/verification/personal-ai/personal-settings-mobile.png)
- [桌面 1440px](../../integrations/dsh-workbench/verification/personal-ai/personal-ai-desktop.png)
- [手机 390px](../../integrations/dsh-workbench/verification/personal-ai/personal-ai-mobile.png)
- [机器报告及逐项检查](../../integrations/dsh-workbench/verification/personal-ai/report.json)

视觉检查反馈已纳入：主界面采用普通中文说明，凭据技术版本不出现在主列表，标识移入折叠高级设置，页首返回官网。重跑后更新截图。

## 复现与验证

本地设置 `NODE_ENV=test`、`METAONTOOS_TEST_DATABASE_NAME` 为专用数据库名，然后执行：

```text
npm run build --prefix frontend
npm run build:platform --prefix integrations/dsh-workbench
node backend/node_modules/tsx/dist/cli.mjs --tsconfig backend/tsconfig.json backend/scripts/verify-personal-ai-browser.ts
```

Playwright 从 `.github/ci/package.json` 解析，也可通过 `METAONTOOS_PLAYWRIGHT_PACKAGE` 指定。浏览器测试作为独立步骤加入既有 platform-browser CI，不替换原套件，并上传个人配置截图与报告。

本地可使用 `--native-only` 定向运行新增四组，报告写入忽略的 `.local/personal-ai-native-report.json`；CI 拒绝该过滤参数，始终运行完整 15 组并输出正式机器报告。主题截图等待原生下拉框的过渡动画结束后生成。

已完成本地验证：前端 228 项、后端 98 项、数据库 20 项、宿主集成 146 项、其余源码/原型 336 项；前后端及宿主类型检查、官网和 dsh 客户端构建通过。新增客户端 5 项验证预期账号必填/绑定、同源传输、严格响应契约、固定安全错误及转义秘密回显拒绝。真实 PostgreSQL API 额外验证缺少/不匹配断言拒绝，并检查目标账号没有配置和 Key 行。远程 exact-head CI 尚未运行。

## 评审与实现决定

后端、页面均完成规范与质量评审及修复复审；初版全分支评审覆盖 `494823e..2a50826`，未留下 Critical、Important 或 Minor 项。初版功能代码修订为 `cc53af8`；已解决最大合法 Unicode 响应被错误拒绝、短 Key 回显过滤遗漏、发送前切换账号导致旧表单写入新账号三项问题。详见[初版最终评审](../../integrations/dsh-workbench/verification/personal-ai/review.md)。

随后按用户要求将入口移入个人配置，功能提交 `1a11b9a`；独立复审覆盖 `ffcafb0..1a11b9a`，无 Critical、Important 或 Minor 项。前端 228 项、宿主 146 项、本轮完整 15 组浏览器验收及构建/类型检查通过，实际交付客户端摘要与本地构建一致。详见[入口调整复审](../../integrations/dsh-workbench/verification/personal-ai/settings-review.md)。后续提交只保存评审记录与说明。这些记录不是远程 CI 或部署验收。

本轮采用两项明确决定：

1. 仅在 `NODE_ENV=test` 且明确指定名称相符的专用数据库时允许测试目标例外，保留原有主机、端口、角色与正式默认目标限制。用于取得真实数据库证据而不复用现有业务库；如果该约束不再适用，需要调整测试入口和对应验证。
2. 个人配置读写必须携带预期账号一致性断言，后端先与 Cookie 验证身份比较；断言只可拒绝错号，不能选择归属或授予权限。用于关闭身份预检与实际请求之间的切号竞争；如果传输协议调整，需要同步修改接口、代理和回归用例。

按约定先保留独立分支供模块反馈，尚未合并或切换当前运行服务。

## 尚未交付

个人 dsh 运行环境隔离、配置应用/重载、聊天与子 Agent/Team/识别消费者归属、真实外部模型推理、双用户原生工具与目录隔离、升级/回退仍属于后续模块。前 11 组直接托管生产处理器；新增四组启动完整原生 dsh，但只验证独立验收管理员的设置页面，不构成生产用户运行隔离。此处证据证明配置归属、服务端保存及原生入口；没有开放普通用户进入共享原生工作台，也没有宣称已使用用户 Key 发起模型请求。
