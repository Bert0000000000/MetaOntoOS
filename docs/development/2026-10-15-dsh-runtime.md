# dsh 开关的正式运行时消费

共享配置原有实现只保存草稿和发布版本，dsh 没有消费者。现在固定 3103 宿主通过私有服务读取已发布值，使用 pinned dsh `0.2.1-alpha.2` 的官方 ConfigEditor 编辑会话预设，核验配置、插件激活、工具目录、Team 浏览器模块及已存在 Agent 的策略错误后返回应用版本。

在“共享配置 → dsh 功能开关”保存草稿后，点击“核对并发布开关”。页面分别显示草稿、发布版本和实例应用版本；宿主通常在 5 秒内调和。新会话、重新打开的会话使用已发布策略，进程中仍在使用旧代际的会话继续原配置；空白会话主动切换预设时会清理旧限制并采用新预设。日志开关用于后续官方模型请求。不能将保存草稿或仅发布版本称为工具已经改变。

| 开关 | 实际消费 |
| --- | --- |
| 规划、Goal | 预设原有 plan-mode、Goal 命令及工具；保留既有目标驱动器 |
| 直接委派 | 原有 spawn/fork、控制与间接 workflow 委派入口 |
| AgentTeam | 官方团队管理器、UI、按 Agent 持有的官方工具；与直接委派互斥 |
| MCP | 会话工具与资源准入；未配置服务器时明确提示，开启不代表连接成功 |
| 搜索、抓取 | 预设 tool-web 的 search/fetch |
| 文件编辑 | 隐藏并拒绝写入/编辑，保留读取；Shell 独立控制 |
| Shell | 原有命令工具，保留操作系统条件 |
| 后台任务 | 任务/调度工具及 Shell 的后台模式；保留既有任务注册表 |
| 模型会话日志 | 官方 session-log-deepseek 的 volatile enabled |

standard、ptc、cordis 保留各自组成与模型设置；minimal 原本只提供持续 Shell，不注入规划、文件、Web 或委派工具。页面展示各能力的预设范围。开启某项表示允许，仍受预设、模型和具体服务配置约束。受管字段按共享配置调和，其它原生插件字段保留。

后端 `GET /api/internal/dsh/config` 仅接受私有宿主 Bearer，固定 workspace，只返回 `{version,flags}`；不经浏览器代理，不提供参数、人员或凭据材料。浏览器读取 `/metaontoos-platform/dsh-runtime`，继续经过原生工作台准入和账号管理员检查。失联、读回不符或插件失败均不报告当前版本已应用。

## 版本与更新检查

“共享配置 → dsh 功能开关”顶部增加“版本与更新”面板。当前版本从实际安装的 `@deepseek-ai/dsh/package.json` 读取，不从发布文案或数据库复制；官方版本由宿主读取 npm 公共注册表的 `latest`、`next`、`alpha` dist-tags。页面按当前预发布渠道选择同渠道建议版本，例如 alpha 运行时只与 `alpha` 通道比较，并显示全部官方通道作为参考。

面板提供“检查官方版本”“更新到 vX”和“开启自动检查任务”。自动检查默认关闭，开启后每 6 小时读取一次注册表。检查结果和自动检查设置通过受信任宿主写入 `metaontoos_shared.workspaces.dsh_version`，不占用配置 revision，也不新增版本变更历史；若工作区尚未初始化，按现有流程建立 bootstrap 工作区记录。该列不保存秘密，宿主重启后恢复最近检查结果和任务设置。页面显示“已保存到共享配置服务”或明确的保存失败，不把内存结果称为持久化成功。任务只提示新版本，不下载、不替换、不重启运行中的 dsh。

更新按钮只应用平台已构建并打上 `metaontoos-personal-dsh:<version>` 标签的运行时镜像，不在浏览器或宿主中在线修改 npm 依赖。管理员确认后，网关核验镜像摘要，通过个人运行时池重建当前账号容器，保留 home/work 数据卷，并关闭旧原生通道；新镜像启动失败时尝试回滚到旧镜像。目标镜像不存在时按钮保持不可用并显示“更新镜像未就绪”，不得把检查到新版本称为已更新。运行时镜像的构建、兼容性验收和标签发布属于平台发布流程。

宿主接口 `GET/POST /api/internal/dsh/version` 仅接受私有宿主 Bearer；浏览器接口 `GET /metaontoos-platform/dsh-version` 返回无凭据状态，`POST` 仅允许当前实例管理员修改自动检查设置。更新预检与执行使用 `GET/POST /metaontoos-platform/dsh-update`，要求当前账号管理员和同源请求；网络、注册表、镜像或持久化失败均明确显示，不虚构官方版本。

本轮实际检查结果：安装版本 `0.2.1-alpha.2`，官方 alpha 通道 `0.2.1-alpha.5`，因此页面显示可更新；next 为 `0.2.1-rc.2`，latest 为 `0.2.0-rc.2`。本轮只交付版本检查、持久化与提醒，未替换 pinned 官方运行时。

团队服务按需装载，关闭新会话 Team 不卸载正在服务旧会话的管理器。持久化 Team 预设显式声明团队服务依赖，冷启动时先等待服务，避免一次初始化失败留下不可恢复预设。动态 MCP 注册会刷新继承工具遮罩，执行 guard 继续拦截后注册的同名自有工具。

如果用户已选用原生 `dsh-experimental-agent-team-profile`，其全局 `tool-agent-team` 会与会话策略的工具注册冲突，导致网页新建/恢复会话报 `team:policy` 重复注册。正式启动入口现在使用统一的高优先级覆盖，仅禁用这一原生全局工具行，保留原生团队管理器、面板、已有插件参数和 profile 选择；团队工具继续由共享配置按 Agent 持有。原生插件页因此会显示该全局组件被启动覆盖禁用，实际会话能力以共享配置和会话工具为准。宿主也核验全局工具没有再次启用，避免仅预设读回成功就报告已应用。

AgentTeam 与直接子 Agent 委派没有第二套开关：共享配置的 `agentTeams`/`subagents` 与官方插件页的「智能体团队」/「子智能体」读取和写入同一个已发布值。官方插件页的开关写请求在 3103 网关映射为一次 `dsh-native-sync` 发布，同时更新草稿与生效版本；共享配置发布后，官方插件页的 `listBundles`/`listPlugins` 读回同一值。该同步只覆盖有直接对应关系的官方插件项；共享配置中规划、Goal、文件编辑、Shell、后台任务、MCP 和会话日志仍由能力策略层管理，官方插件页不存在同名开关。其他官方实验性插件仍在插件页独立管理，启用/停用不再被网关统一拒绝；移除官方组合包继续被拒绝。

首页入口在主面板注册时选择。身份加载完成后再次跳转首页会中断官方正在恢复的空白会话，因此登录桥不再发起这次延迟导航；冷启动验收核对持久化列表、恢复后的同一会话 ID 和可编辑输入区。

真实验收脚本使用专用 GoTrue 账号、PostgreSQL 工作区、3133/3134、独立 home 和工作目录，预先选用原生 Team bundle，覆盖草稿/发布、四种预设、官方 Agent 工具、旧代际、空白预设切换、网页新建可编辑会话、Team 开启时冷启动恢复原网页会话与再次新建、官方 UI 模块及账号权限/退出/后端重启。不发送模型请求，不连接外部 MCP；MCP 检查使用真实工具注册表中的专用探针。结束后仅删除测试账号和自有行，核对既有业务、身份绑定、Auth 账号及 Storage 摘要；正常会话令牌轮换字段不纳入内容不变断言。

```powershell
$env:METAONTOOS_PLATFORM_DIR='.local/dsh-runtime-check'
node integrations/dsh-workbench/scripts/build.mjs --platform --client-only
# 网站先构建到 frontend/.local/dsh-runtime-frontend/dist，勿覆盖运行中的网站。
$env:METAONTOOS_ACCEPTANCE_MUTATIONS='true'
$env:METAONTOOS_DSH_RUNTIME_ACCEPTANCE='true'
node backend/scripts/verify-account-browser.mjs
```

证据见[运行时验收报告](../../integrations/dsh-workbench/verification/dsh-runtime/README.md)。本机验收与 GitHub 一次性 PostgreSQL/Chromium CI 是独立证据，不表示云端部署。
