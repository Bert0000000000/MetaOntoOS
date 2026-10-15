# 个人 dsh 模型配置与会话隔离

用户确认的入口是「个人配置 → 模型」。该页直接使用 dsh 官方 Models 页面，保留内置提供方、自定义 Provider、模型目录和只写 API Key 交互。先前模块1的自定义表单保留为历史实现，不再挂载到产品入口。

## 运行与数据边界

| 内容 | 当前实现 |
| --- | --- |
| 账号身份 | 网关通过现有后端账号会话验证；请求头仅做页面账号相等校验，不能选择用户 |
| 模型设置 | 每个账号独立原生进程、HOME 与配置；保持官方 `llm-pi-ai`、`llm-deepseek` namespace |
| API Key 与原生认证记录 | 后端加密、账号/工作区 RLS、不可变版本和 CAS；AAD 包含账号、引用及版本 |
| 会话、附件和工作目录 | 每账号独立 Linux Docker 容器、HOME/work 命名卷及网络，不挂载宿主目录或 Docker socket |
| 模型消费 | 官方 `llm/stream` 扩展在调用前要求本人凭据；对话与文件识别都走所属实例，不回退到管理员或环境凭据 |
| 账号切换/退出 | 页面冻结账号匹配；HTTP、上传、WebSocket 及业务代理验证当前身份，退出中止所属连接 |
| 官方更新 | 锁定官方发行版 `0.2.1-alpha.2`，通过配置、CredentialProvider、公开事件与 UI slots 扩展，未修改官方核心源码 |

容器允许 `standard`、`ptc`、`minimal` 预设，禁用依赖宿主管理服务的 Cordis 预设，并关闭插件管理、动态插件运行和原始配置文件入口。管理能力的限制同时覆盖网关接口。独立卷不等于磁盘硬配额；完整出口限制与生产容量治理仍需单独完成。

当前凭据消费覆盖原生 DeepSeek、OpenAI Chat Completions / Responses 和 Anthropic Messages 协议。多 Provider 使用官方目录及自定义提供方配置；其他依赖环境凭据或 SDK 自动认证的路径在个人实例中拒绝，不借用宿主凭据。

## 本地交付

固定环境由主 checkout 的 `npm run dev:restart` 管理，入口3103、API3104。启动器先检查个人凭据表，再完成站点/插件/镜像构建，成功后仅停止 receipt 记录且 PID 代际匹配的进程。实际实例使用检查后的不可变镜像 ID。

镜像构建仅对两份 npm JSON 依赖清单统一换行格式，以复用经过验证的依赖层；其他批准输入保持原字节，摘要对应实际构建内容，工作树文件无需临时转换。此次处理避免 LF/CRLF checkout 差异触发重复下载，未更改依赖内容或版本。

新增数据库迁移先核对现有 Supabase 目标，再执行：

```powershell
npm run migrate:personal-ai --prefix backend
npm run dev:restart
```

旧 `D:/Hermes/Runtime/MetaOntoOS/development/dsh-home` 保留，不自动认领或复制其中的管理员配置、Key、会话或附件。

## 验收记录

固定3103当前使用的最终镜像 `sha256:34718d6e471445cce8afc58feb52fe532fa8610c150287efc619625012c6891e` 已通过官方聊天与技术识别两套完整验收。源码测试833项、后端测试125项及类型检查通过，之前登录浏览器测试15项通过；实际 Docker 双实例、沙箱、PTY、持久化和管理进程意外退出恢复已有独立证据。完整分支评审和实际运行修复复审均无 Critical / Important 项；非阻塞的 ABA 测试显式后继创建屏障增强保留为待办。

技术识别消费者最终报告 `verification/personal-recognition/report.json` 已为 `completed=true`、清理全通过：双用户分别使用两个提供方通道，10次真实 Agent 执行的终态 hash 经官方 Jsonl 读取器独立读回；实际调用 `load_skill` 后产出识别结果，冷恢复保留默认模型和会话选择。四次活跃/冷恢复策略均读回 `publishedVersion=appliedVersion=1`，非法身份、缺失及撤销 Key 无跨账号或管理员回退。该证据不包含企业业务 CRUD。

官方聊天报告 `verification/personal-runtime/report.json` 的11项门槛、18次真实受控模型请求、`checksCompleted` / `completed` 和自有资源清理全部通过。它验证官方界面配置双提供方、A/B 请求重叠、两通道选择、保存默认、刷新/重新登录、冷恢复、缺失/撤销/不可达的终态失败与独立恢复、账号切换和过期连接中止。图片上传使用官方转码后的持久附件，自己两次读取、浏览器解码像素一致，另一账号不能读取同一引用。390px 下实际打开并取消自定义 Provider 编辑，检查字段及按钮可用；截图在 Key 编辑关闭后生成。

上述报告中的身份和提供方均为专用验收资源，清理后不保留可登录的测试账号。固定3103已切换为 `personal-runtime`，已用现有真实平台会话打开「个人配置 → 模型」展示官方 Key 和新增 Provider 入口。个人凭据表增量迁移已完成；旧 home 和八项并行未提交修改的校验值保留。当前源码、进程和镜像以主 checkout 的 `npm run dev:status`、受管运行 receipt 及 `.local/personal-delivery-receipt.json` 为准；构建验证在停止旧进程之前完成。

部署镜像 curation 为 `0d2cf77b3f31241b9547c105edb991fd1901002508976852e641264324e190ba`，客户端 SHA-256 为 `9b0aa58fffea0d64617f95fcfb077584ba6f4fa3f846d020a785b0c0c71d6ce5`。聊天验收在实际账号容器中按不可变 ID 校验了同一客户端摘要。

验收使用受控 Auth/模型服务和真实 NestJS、PostgreSQL、容器及官方浏览器。它证明配置到消费者的实际调用，不代表外部商业模型已经验证。当前会话未提供用户本人的真实外部 API Key，应在交付后的个人配置页面输入。

本次选择容器边界的代价是每用户资源占用和镜像构建；选择凭据 CAS 冲突不重放回调的代价是遇到不确定的令牌轮换需重新读取后明确操作。3103 交付采用可回退源码与受管进程切换，保留旧数据；未来官方升级仍须执行适配、隔离和持久化兼容验收。
