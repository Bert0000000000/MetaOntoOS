# dsh 共享开关运行时接入

用户报告共享配置修改未在 dsh 生效。当前草稿与已发布值不同，且没有运行时消费者。本修复保留草稿/发布边界，让当前固定开发实例消费已发布版本，并返回官方运行时的实际读回结果。

## 行为与边界

- 只消费 `dsh.effective` 与 `dsh.version`。草稿保存不改变实例，也不自动替用户发布已有草稿。
- 后端提供仅受私有宿主 Bearer 保护的 `GET /api/internal/dsh/config`，固定服务配置的 workspace，只返回 `{version, flags}`。不经浏览器代理、不接受调用者身份/workspace、不扩大其它账号接口权限。
- 宿主启动及定时调和已发布配置，通过官方 `ConfigEditor.edit` 修改 Web 会话预设；保留名称、模型、persona、其它插件和原平台条件表达式。每次仅编辑受管字段。
- 大多数能力作用于新建/恢复会话的预设 generation；进程中已绑定的会话保留原 generation，正在运行的任务和连接不因开关被杀掉。空白会话主动切换预设时清理旧策略并重新绑定。日志开关是官方 volatile 配置，作用于后续模型请求。
- 11 项：规划/Goal 控制既有预设插件；直接委派与 Team 互斥；Team 使用官方管理器、UI 和隔离初始化扫描的工具适配；MCP 是新会话准入，不创建服务器；搜索/抓取控制 tool-web；文件编辑仅禁写/编辑，保留读取；Shell 保留平台选择；后台任务控制工具与 shell 后台模式，保留任务注册表；日志使用官方 enabled。
- standard/ptc/cordis 保留自身组成，minimal 不注入原本不存在的规划、委派、文件、web 能力。作用范围在状态页可见。
- 不复制官方工具实现，不修改 pinned dsh node_modules，不读取/输出私有模型配置或连接材料。调用失败、读回不符、预设 broken 均不得报 applied。

## 状态协议

宿主 `GET /metaontoos-platform/dsh-runtime` 使用现有官方宿主和账号管理员准入，拒绝跨源和其它方法，返回无凭据的状态：

```ts
interface DshRuntimeStatus {
  status: 'not-connected' | 'applying' | 'applied' | 'error';
  publishedVersion: number | null;
  appliedVersion: number | null;
  checkedAt: string | null;
  appliedAt: string | null;
  scope: 'new-sessions';
  message: string;
  flags: DshFlags | null; // 仅验证成功的实际读回版本；发生后续失败不能冒充最新版本
  features: {id: keyof DshFlags; availableIn: string[]; detail: string}[];
}
```

页面在 dsh 标签读回并刷新状态，显示草稿尚未发布、发布版本、实例应用版本、每项应用值和预设范围。发布确认说明新会话生效。加载失败保留草稿，不能退回静态成功标记。

### 官方版本检查

宿主从实际安装的官方包读取 `current`，并从 npm 公共 dist-tags 读取 `latest`、`next`、`alpha`。`GET /metaontoos-platform/dsh-version` 返回无凭据的当前版本、官方通道、同渠道建议版本、最近检查时间和自动检查状态；`GET ...?check=1` 强制执行一次检查。`POST /metaontoos-platform/dsh-version` 仅接受 `{autoCheck:boolean}`，用于保存自动检查任务，不执行升级。自动检查默认关闭，开启后每 6 小时读取一次。

检查结果和自动检查设置由受信任宿主通过 `GET/POST /api/internal/dsh/version` 持久化到 `metaontoos_shared.workspaces.dsh_version`。该操作只更新该 JSONB 列，不改变共享配置 revision，不新增版本变更历史；若工作区尚未初始化，沿用现有 bootstrap 流程。它不保存凭据，宿主重启后从该列恢复。`sharedReadOnly` 拒绝写入。浏览器状态包含 `updatedAt` 与 `persistence`（saved/pending/failed/unavailable），页面不得把仅内存结果称为已持久化。注册表或持久化失败分别显示，保留当前运行版本。检测到新版本只提示，替换运行中的官方 dsh 仍属于平台发布流程。

更新按钮使用 `GET/POST /metaontoos-platform/dsh-update`。`GET ?version=<official-version>` 预检 `metaontoos-personal-dsh:<version>` 镜像并返回当前镜像、目标镜像摘要和是否可应用；`POST {version}` 仅允许当前账号管理员，核验目标镜像后重建当前个人容器，保留 home/work 数据卷并关闭旧原生通道。目标镜像不存在返回 `IMAGE_UNAVAILABLE`，新容器启动失败时回滚到旧镜像。该路径不更新 npm 依赖、不构建镜像，也不接受调用者指定的镜像摘要；镜像构建、兼容性验收和标签发布属于平台发布流程。

## 验收

后端验证私有读取隔离、草稿不泄漏、发布版本、账号路由仍需会话。官方运行时隔离验收覆盖开关正反变化、工具 schema/lookup 和拒绝执行、新旧 generation、Team 多预设无重复及保留旧会话、MCP 未配置提示与拒绝策略、重启读回、故障不误报。页面通过真实浏览器验证发布、状态及刷新。固定 3103/3104 最后从合并后的 main 重启，只应用当前已发布值，保留人类草稿和业务数据。完成后常规提交、合并 main、推送并核对 exact-head CI。
