# main 合并验证记录

用户在初次本地交付后明确要求合入 `main` 并推送。本记录补充该次集成的源码、验证和资源边界；原有模块报告、历史验收与决策记录保持原样。

合并源码：`acd5da118f02ec8c1e7e9cf4dd1d129b267ddefa`。父提交分别是原 `main` 的 `4932b3cccd8941954e385186729b73798bfcbe9f` 和验收修复分支的 `0ec1c6bdbc47004f3af19fc8c667958ec772928d`。合并保留数据集／HTTP 集成、两笔布局修正，以及 A1–C3 的逐项提交。本报告及验收文档作为后续纯文档提交，不改变已测试源码。

## 冲突处理

- 数据控制器组合独立登记与资产保存回调，保留停用资产时取消 HTTP 获取运行。
- 注册应用、文件数据及 HTTP 集成控制器，合并请求大小、身份守卫和资源关闭逻辑。
- 宿主同时保留集成路由、24 MiB 文件导入与 16 KiB 常规请求；文件登记使用原有精确参数验证。
- 正式 DATA 继续挂载 `DataCenterPage`，向其资产页传递识别、本体和当前账号恢复上下文；APP 页面及账号切换保护保留。实际客户端组合入口与账号替换回归覆盖该连接。
- CI、云端及本地迁移清单包含全部 19 个 SQL 文件，既有 `0015_data_integration.sql` 未改名、未改内容，同时保留 `0015_object_state.sql` 和 `0016_application.sql`。迁移身份使用完整文件名。
- 后端两类测试命令均取双方清单的并集，没有丢失 HTTP 集成或应用／状态测试；原有 CSS 修正保留。

## 合并版本验证

机器可读结果见 [main-merge-checks.json](main-merge-checks.json)。

| 检查 | 结果 | 执行记录 |
| --- | --- | --- |
| 全部前端、宿主、开发脚本及原型源码测试 | 1293 通过，1 个既有 Windows 跳过 | [源码日志](reports/main-merge-source.log) |
| 后端 `npm test` | 294/294 | [后端日志](reports/main-merge-backend-test.log) |
| 后端 `npm run test:db`，顺序执行 | 151/151 | [数据库日志](reports/main-merge-backend-db.log) |
| 后端、工作台前端、dsh 集成类型检查 | 三项 exit 0，控制器终端观察 | [检查摘要](main-merge-checks.json) |
| 隔离工作台构建 | 通过 | [构建日志](reports/main-merge-build.log) |
| Tencent 发布与迁移测试 | 27 通过，10 个既有 Windows/Bash 跳过 | [发布测试日志](reports/main-merge-tencent.log) |

新增组合入口测试首轮因其 React 夹具缺少 `useContext` 失败；补齐夹具后聚焦 2/2，再完整复跑得到上述 1293 通过／1 跳过。此项不冒充产品缺陷。

隔离构建 client SHA-256 为 `f8ee0a34396bbfc8cd54cd7e0d9e18087188ef28b272bb804864cb6e605b4171`，属于 **build-only**。先前真实账号／官方工作台 11/11 仍明确对应 `f143cdc`／client `743fac1b…`，没有将历史浏览器结果改标为本次合并源码。三项类型检查为同一生产源码上的控制器终端结果，无独立原始日志。

## 集成审查

[独立集成审查](reports/main-merge-review.md) 的规格符合性和代码质量均 PASS，Critical／Important／Minor 均为 None，确认所审查合并源码可推送 main。审查范围是实际冲突处理与组合入口，未重复整个九项任务审查，也未重新执行套件或操作运行资源。

## 测试资源与并行工作

后端测试复用独立检出目录，在新建专用库 `metaontoos_personal_ai_911a343aef` 中执行 19 项仅限 schema 的迁移，复用既有限制角色，不运行 `configure-ci` 或伪造 CI。测试后已恢复私有配置的原始字节和 realpath，并在零连接时删除自有库，未使用 FORCE。[独立资源核对](reports/main-merge-resources.json) 再次确认库实际不存在、限制角色及原连接有效。

固定 3103／3104 的 PID 与启动时间保持本次检查前状态，见 [服务记录](reports/main-merge-services.json)。本轮 Git 集成检查没有重启固定环境或部署云端，不能把合并后的源码或 build-only client 当作固定服务已经运行的版本。

并行数据中心任务的四份验收文档仍在主目录保持未提交状态，本次仅提交验收闭环的合并记录，保留对应任务的文档工作。控制器核对其正式页面验收、基线恢复和私有配置恢复回执均为 true；其 `4932b3c` 等历史验收不替代本次合并测试。

此前自动审批以 `blocked by policy` 拒绝删除的四个隔离 home/documents 目录及计划草稿继续保留，没有重试或替代删除。历史清理记录保持原样；本轮专用数据库已独立完成删除和配置恢复，未复制私有配置、备份或数据库连接到本交付目录。

最终推送以远端精确 SHA 为准，GitHub CI 应针对该 SHA 实时核对；历史账单限制不代表本次 CI 已通过。本记录不声明云上验收、固定环境升级或新外部模型会话。
