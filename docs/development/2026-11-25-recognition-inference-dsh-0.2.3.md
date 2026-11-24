# 修复本体中心「上传文档识别 → AI 分析」在 dsh 0.2.3 下的不可用

- 日期：2026-11-25
- 范围：`integrations/dsh-workbench`（兼容层、个人运行时识别推理、Employee Team 适配）
- 结论：一次故障叠了三层原因，均为 dsh 0.2.1 → 0.2.3 迁移引入；修复后 UI 端到端可用。

## 1 现象

在本体中心点「上传文档识别」，选择 xlsx 后可以上传、解析成功，但点「开始 AI 分析」约 2–3 秒即失败，界面提示：

```
INFERENCE_UNAVAILABLE：模型连接暂不可用，请检查工作台模型配置后重试。
```

任务状态停在「分析失败」，候选为 0；换文件、重建任务、刷新页面都不恢复。

## 2 排查路径

1. 上传链路正常：`POST /metaontoos-platform/ontology-api/recognition/tasks` 200，文件状态 `parsed`；
   说明问题不在入口、不在 `recognition` 服务注入，也不在对象级 landing。
2. 直接调用 `POST /metaontoos-platform/recognition-inference` 复现 503，耗时 ~100 ms；同路径 GET 返回
   405 JSON，说明路由已注册但 POST 在 handler 之前就被拒绝。
3. 用 inspector + `setPauseOnExceptions` 抓容器内真实异常，得到三层根因（见下）。

## 3 根因与修复

### 3.1 `connection-compat` 在 0.2.3 下重复做 admission，异常被吞成空 400

dsh 0.2.3 的 `dsh-host-webserver` 在调用 handler 之前已经执行
`this.authorize(request, responder.auth)`（路由默认 `auth: 'required'`），并把 `peer` 作为第三参传给
handler。仓库的兼容层却在 handler 内调用 `connection.admit(request)`；`admit()` 会以**调用方插件的
ctx** 解析 `connection.authentication`，该 ctx 没有 inject 这个服务，Cordis 抛：

```
Error: cannot get property "connection.authentication" without inject
    at Proxy.admit (.../dsh-client-connection/lib/index.js:415)
    at requestRejection (.../src/connection-compat.mjs:33)
    at authorize (.../host.mjs:51)
```

webserver 的 `dispatch().catch` 把它吞成 **400 + 空 body**；后端 `transport.ts` 看到的不是 JSON，
于是报「模型连接暂不可用」。仓库里 20 处 `requestRejection` 调用因此全部不可用。

修复：`src/connection-compat.mjs` 的 shim 在 0.2.3 下直接返回 `undefined`（请求能进 handler 就说明
已被官方 admission 放行），并保留 `authenticatedUrl` 桥接；`test/connection-compat.test.mjs` 改为断言
「不调用 admit」。

### 3.2 Employee Team 适配器仍要求 0.2.1 的 `agentTeams.spawnTeammate`

0.2.3 的 `dsh-agent-team` 只保留任务板（`createTask/getTask/listTasks/updateTask`），队友创建改由官方
subagent 承载。`host/employee-team/adapter.mjs` 的构造守卫仍要求 `agentTeams.spawnTeammate`，不满足时
抛 `Employee Team adapter dependencies are invalid.`；`feature-policy` 在预设激活时调用该构造函数且未
try/catch，于是整个 MetaOntoOS 预设行挂载失败，识别 Agent 无法创建。

修复：`adapter.mjs` 增加 `teammateSpawner(agentTeams, subagents)` —— 优先旧的 `spawnTeammate`，否则用
`subagents.startActivation({provider,label,name,prompt,parent,delivery:'parent',signal})`，以返回的
`childId` 作为成员身份；构造守卫改为检查该选择器。`test/employee-team-adapter.test.mjs` 增 0.2.3 分支
用例，`test/employee-team-seam.test.mjs` 在真实 0.2.3 runtime 上通过。

### 3.3 识别 Agent 的 setup 仍调用已移除的 `tools.presentAs`

`src/recognition-inference.mjs` 在 `agents.create` 的 `setup` 回调第一行调用
`agentCtx.tools.presentAs('native')`；0.2.3 已移除该 API（presentation 移到 preset 的 executor 行，
如 `dsh-tool-executor-native`），setup 抛 `TypeError: agentCtx.tools.presentAs is not a function`，
agent 会话只写头、没有回合。

修复：改为 `if (typeof agentCtx.tools.presentAs === 'function') ...`，0.2.1 行为不变；
`test/recognition-engine-stage.test.mjs` 增「preset 承担 presentation」用例。

## 4 验证

- `node --test integrations/dsh-workbench/test/{connection-compat,employee-team-adapter,recognition-engine-stage}.test.mjs`：28/28 通过。
- `node --test integrations/dsh-workbench/test/employee-team-seam.test.mjs`：真实 dsh 0.2.3 runtime 通过。
- `npm run typecheck --prefix integrations/dsh-workbench`：0 error。
- 重建镜像（`npm run dev:restart`）并删除旧运行时容器后：
  - 用真实 `engineRequest` 回放 `POST /metaontoos-platform/recognition-inference`：**200**，28.9 s，返回
    `schemaVersion: 2` 的「设备与位置基础本体」。
  - UI 端到端：上传 `backend/tests/fixtures/recognition-equipment.xlsx` → 已解析 → 开始 AI 分析 →
    run `succeeded`、任务 `ready`、生成 3 个候选。

## 5 边界与遗留

- 运行时容器没有 bind mount，源码改动必须重建镜像；`pool.ensure` 只 inspect 到 `Running` 就复用旧容器，
  不会校验镜像，因此重建镜像后需要显式删除旧的 `metaontoos-personal-*` 容器。
- 容器重启后 published 端口会重新分配，而 pool 缓存旧 `origin`；改容器端口后要整体重启网关。
- 面板首次打开时 `GET /recognition/tasks` 可能在 `recognition-session` 绑定期间以
  `net::ERR_EMPTY_RESPONSE` 失败，且该错误被吞成「暂无可审核的识别任务」。上传一次触发刷新即恢复；
  这是独立的 UI 健壮性问题，本次未改。
- 重启后第一次 xlsx 解析在冷进程下曾触发 `PARSE_LIMIT`（20 s 超时），随后同文件 0.14 s 解析成功；
  属于解析 worker 冷启动开销，未在本轮定位，建议后续给首次解析预热或放宽首包超时。
- 0.2.3 移除了 `tryMembership`，`feature-policy` 里 Lead 成员判定被 try/catch 吞掉，数字员工 Lead
  工具暂不注册；不影响识别链路，记为后续工作。
