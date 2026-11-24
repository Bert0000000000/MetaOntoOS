# 个人运行时租约回收：不可探测的失效 manager 应视为已退出

- 日期：2026-11-25
- 范围：`integrations/dsh-workbench/src/personal-runtime-pool.mjs`
- 结论：宿主进程树被回收后，pool 因 Windows 的 `EPERM` 语义把已退出的 manager 当成存活，导致旧租约永远无法回收；修复后重启即可自愈。

## 1 现象

宿主进程（platform 36704 / api 89124）被环境回收后，`npm run dev:restart` 能把实例重新拉起
（runningRevision `9eb6d2b5`，3104 `/health` ready），但所有登录态运行时路由仍返回 503
`PERSONAL_RUNTIME_UNAVAILABLE`，包括 `/workbench`、`/metaontoos-platform/personal-runtime` 与
`POST /metaontoos-platform/recognition-session`。

`D:/Hermes/Runtime/MetaOntoOS/development/platform.log` 每个请求重复：

```
metaontoos-personal-runtime-ensure another live or uninspectable manager owns the runtime
```

旧 lease 容器标签记录 `manager-pid=89124`，该 PID 已经不存在；重启实例、重建镜像都不恢复，只能手工
`docker rename`/`stop` 旧容器才能让 pool 重新申请租约。

## 2 根因

`personal-runtime-pool.mjs:44` 的 `exited(pid)` 只在 `error.code === 'ESRCH'` 时判定进程已退出：

```js
function exited(pid){if(pid===process.pid)return false;try{process.kill(pid,0);return false;}catch(error){return error.code==='ESRCH';}}
```

Windows 对不可访问的 PID 抛的是 `EPERM`，而不是 `ESRCH`（Node 文档：`EPERM` 表示“无权限”；本机实测
`process.kill(89124,0)` 与 `process.kill(36704,0)` 均为 `EPERM`，而新退出、尚未回收句柄的子进程是 `ESRCH`）。
这两个 PID 在 `tasklist /FI "PID eq <pid>"` 与 CIM 中都查不到，属于“已退出但仍被不可访问对象占用”的窗口。
于是 `acquire()`（`:96`）认为仍有存活 manager，拒绝回收租约并抛
`another live or uninspectable manager owns the runtime`；`dev:restart` 也无法清除这条记录。

这不是识别链路引入的回归：该文件最后一次提交是 `b0aba9b5`（2026-10-18），本次修复只改回收判定。

## 3 修复

新增 `managerAlive(pid)`（导出，便于单测）替代内联的 `process.kill` 判定：

- `pid === process.pid` → 存活；
- `kill(pid,0)` 成功 → 存活；
- `ESRCH` → 已退出；
- `EPERM` 且平台为 Windows → 用 `tasklist /FI "PID eq <pid>" /NH /FO CSV` 查进程表：查不到即已退出；
  查表本身失败时保持保守（视为存活）；
- 其它平台/错误码 → 保持保守（视为存活）。

`createPersonalRuntimePool` 新增 `processProbe` 选项（默认 `managerAlive`），`exited(pid)` 改为
`!processProbe(pid)`。租约创建、所有权校验、释放协议均未改动。

## 4 证据

- 真实 PID 探针（`probe-manager-alive.mjs`）：
  `kill(89124,0) → EPERM`、`managerAlive(89124) → false`、`managerAlive(self) → true`、
  `managerAlive(live child) → true`。
- `node --test integrations/dsh-workbench/test/personal-runtime-pool.test.mjs` → 21/21 pass
  （新增“EPERM 死 manager 不再阻塞回收”与 liveness 语义两个用例；原“live but uninspectable”用例改为注入
  存活探针，验证 pool 尊重探针结论）。
- `node --test …/personal-runtime-gateway.test.mjs …/personal-runtime-key-policy.test.mjs` → 30/30 pass。
- `npm run typecheck --prefix integrations/dsh-workbench` → 0 error。

## 5 边界

- `EPERM` 且进程表中能查到该 PID 时仍视为存活，保护其它账户或受保护进程，不会误删活租约。
- PID 复用只会让判定偏向“存活”（继续 fail-closed），不会误回收活租约；代价是极端情况下需要继续手工清理。
- 已知残余风险：若 `tasklist` 因权限把“无权枚举的存活进程”也打印成 `No tasks` 并 exit 0，该 PID 会被判死。
  当前 manager 都是同账号 node 进程，实际不可达；彻底消除需要在租约标签里记录进程启动时间并与 CIM
  `Win32_Process.CreationDate` 比对（列为后续改进，本次不做）。
- 非 Windows 平台没有“不可访问 PID 仍可能存在”的语义，保持原有保守判断。
- 该修复只缩短“宿主重启后必须手工清理”的恢复路径；若 Docker 守护进程本身不可用，仍按原错误处理。
- 手工恢复流程仍然有效（`docker rename <id> <id>-stale` + `docker stop`，保留 `-home`/`-work` volume），
  但不再是必需步骤。
