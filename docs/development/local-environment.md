# 固定本地开发环境

2026-10-15 起，日常开发和模块验收统一使用主目录 main 的固定实例。

| 项目 | 固定值 |
| --- | --- |
| 源码 | `D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology`，`main` |
| 官网、登录、工作台 | [3103](http://127.0.0.1:3103/website/login) |
| 业务 API | `127.0.0.1:3104` |
| 既有 Supabase PostgreSQL | `127.0.0.1:56422` |
| 数据工作区 | `local-ontology`，保留已有本体对象和草稿 |
| 私有运行目录 | `D:/Hermes/Runtime/MetaOntoOS/development` |

端口、源码及运行目录由仓库根目录 `development.json` 统一登记。在根目录运行：

```powershell
npm run dev          # 构建并启动；已运行时返回状态
npm run dev:restart  # 先构建成功，再重启固定实例，加载最新前后端
npm run dev:status   # 查看运行状态、运行版本与当前源码版本
npm run dev:stop     # 仅停止登记且进程身份匹配的实例，保留数据
```

模块合入 main 后执行 `npm run dev:restart`，在同一 3103 入口验收。官网产物与业务客户端均在启动前构建，不需要另开 Vite 页面。其他工作树与 CI 可使用隔离端口；3106/3107 等历史验收端口不再作为日常入口。

首次配置需由维护者将可信私有 API 配置写入运行目录的 `backend-config.json`：延续现有受限数据库角色、API 凭据、工作区和操作员，保管 `vaultKey`，端口固定 3104。秘密不提交仓库，运行目录应仅允许当前维护者和系统访问。API 通过 `METAONTOOS_API_CONFIG` 读取该文件，宿主通过 `METAONTOOS_ONTOLOGY_CONFIG` 读取同一文件；浏览器无法读取服务凭据。默认的 `backend/.local/runtime-config.json` 仍供隔离命令与验收使用。

`dsh-home/` 保存正式开发会话和配置；本次从原 3103 home 完整复制并核对，原目录保留。`api.log`、`platform.log` 保存启动日志；`instance.json` 只保存源码版本、进程号和启动身份，不保存秘密。官方浏览器准入回执仍在集成包 `.local/development/runtime.json`，不要分享其 `entryUrl`。打开登录页后使用现有本机预览入口建立准入即可。

启动命令不会修改数据库、切换分支、更新依赖、重置工作树或关闭未登记进程。端口被其他进程占用时会报错，由维护者核实归属。命令运行时用 `command.lock` 防止并发；若执行器异常终止，先确认没有其他启动命令运行，再删除该锁文件。

本次核验：475项源码测试、16项后端测试、前后端类型和构建通过；3103实际浏览器验证7个共享配置主题、管理员操作能力、当前客户端字节及1440/390宽度布局。统一启动和重启后再次读回通过，原7个对象、10条草稿及全部本体/Auth/Storage行摘要一致，其他共享工作区保持一致；仅为既有工作区建立必要的共享授权初始记录。原home的51个文件复制后逐个SHA256一致，原目录保留。没有发送模型消息或写入业务示例。

本机预览准入、共享配置授权与企业 SSO 的边界沿用各模块说明；固定地址不代表企业身份或未接入的配置消费者已经上线。
