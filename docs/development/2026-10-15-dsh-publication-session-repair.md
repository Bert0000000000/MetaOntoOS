# dsh 发布后的会话作用域修复

用户反馈：在共享配置保存或发布 dsh 开关后，会话再次不可用。3103 的原生会话恢复明确返回：

```text
agent-preset/invalid: metaontoos-dsh-feature-policy
dsh feature policy must be installed inside an Agent preset scope
```

一次受控重启暂时恢复了原会话，因此不能把重启本身视为修复。

## 作用域模块身份

此前策略通过固定的 `.local` 包路径加载 `dsh-scope`。两套物理安装各自使用私有 Symbol 标记作用域，固定路径解析出来的模块不一定属于当前 Host。新增回归使用两套真实 Cordis/Agent/ToolRuntime 和实际 Loader：修改前出现相同的作用域错误，修改后正确安装策略并限制新 Agent 的工具。

策略现在声明 `loader` 依赖，通过当前 `ctx.loader.import` 加载 scope API 与官方 Team 工具实现。保留预设作用域检查，不使用 Symbol 名称推断，也不放宽原生权限边界。持久化策略行同步声明 Loader 依赖；官方 Loader 会合并模块和配置行依赖，因此旧配置行仍可启动。

该回归证明了一个能产生相同错误的模块身份缺陷；原失效进程在重启前没有模块身份快照，不能据此断言它当时具体混用了哪两套安装。

## 完整插件组合中的终端开关

隔离验收改用当前开发实例启用的 13 个官方 bundle 后，还发现可选持久终端注册在根作用域。仅禁用预设内的 Shell 插件，不能隐藏继承的 `terminal_open/send/read/signal/close/list`，实例因此正确拒绝确认发布成功。

新策略在当前预设代际通过官方 `tools.restrict` 遮罩继承的六个终端工具，并在零 Agent 时也响应后续工具注册。根终端服务和旧代际会话保留。执行 guard 同时约束 Agent 自有同名工具；关闭后台任务时拒绝 `terminal_send(run_in_background: true)`，保留前台调用。宿主读回核对实际六个工具名。

## 验证范围

- 真实运行库回归覆盖两套安装、晚注册的根终端、旧/新代际和执行 guard。
- 独立 3133/3134、专用 GoTrue 账号及工作区运行完整插件组合；不更改 3103 的开关，不发送模型请求。
- 发布关闭能力后读回 standard/ptc/cordis/minimal；启用 Team 后核对官方工具与可编辑原生网页会话。
- 保存空会话后冷重启宿主，恢复相同会话，再创建新会话。
- 连续六次保存并发布实际变更，每次等待发布版本与实例版本一致，再创建原生网页会话并检查其策略版本。
- 验收结束仅清理该轮专用账号和工作区，并核对原业务、身份、Auth 用户与 Storage 数据。详见 `integrations/dsh-workbench/verification/dsh-runtime/report.json`。

扩展插件中的 Inspector 使用独立本机 Worker 端口的 `/ingest` 调试桥。退出验收先观测当前页面已收发的 `/api/remote.mux`，再核对退出前已收发的主工作台连接在退出后关闭或传输失效；不覆盖无帧连接与退出后重连。调试桥另记数量，不作为业务账号连接撤销的证据。

本轮不验证模型推理、外部 MCP 服务器或终端命令执行；原生会话与工具目录验证不等价于这些外部能力已连通。

本地结果：26/26 运行时回归、701/701 源码测试、前端/后端/dsh 类型检查通过；完整隔离账号与 dsh 验收 13/13，通过六个连续发布版本及冷恢复，无模型请求，原有业务与身份数据保留核对通过。

CI 在安装隔离运行库前只具备一套物理安装，此阶段暂不执行双安装回归。`setup` 后的运行库验证设置 `METAONTOOS_DSH_REQUIRE_DUAL_RUNTIME=true`，强制执行该回归；缺失隔离运行库或实际解析到同一个模块仍会失败。本地要求模式为 26/26，无跳过。
