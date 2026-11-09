# 腾讯云生产发布记录（2026-11-06，手动绕过 CI）

## 1 发布来源

| 项 | 值 |
| --- | --- |
| 分支 | `main`（`feat/ontology-consolidation-p1` 已合入并推送） |
| 发布 SHA | `a2b0ea9611c46d2714708590f8c2db671fa87f1e` |
| 远端 | `origin/main` 已更新至同一 SHA |
| 发布包 | `.local/metaontoos-source-a2b0ea96.tar.gz`（仅 git 对象，179,108,568 B） |
| 发布包 sha256 | `b15d8730f13872df5388095a09fff972125015f4ef974afcdaa7469d3304663f` |
| 控制器回执 job | `0e2c135e02ee474d9676657afb452e08` |
| 前一版本 | `6bf19bbeb168642b09eb2db61b8286033438e3ac` |
| 当前 active | `a2b0ea9611c46d2714708590f8c2db671fa87f1e` |
| 结果 | `success`（release_status=success, exit_code=0） |

### 1.1 第二次发布（UI 视觉打磨，2026-11-06）

| 项 | 值 |
| --- | --- |
| 发布 SHA | `961d17766c099b1ad461990ad4aa57a32d4a9b2b`（`main`，已推送 `origin/main`） |
| 发布包 | `.local/metaontoos-source-961d1776.tar.gz`（179,583,572 B） |
| 发布包 sha256 | `0fa9fa99a5f87ac19333a7ca198beced567ffcc05211f8491913dc0b24ac1739` |
| 控制器回执 job | `c09d1157f7f5416e8d891a2e65b9e414` |
| 前一版本 | `a2b0ea9611c46d2714708590f8c2db671fa87f1e` |
| 当前 active | `961d17766c099b1ad461990ad4aa57a32d4a9b2b` |
| 结果 | `success`（release_status=success, exit_code=0） |

本次内容：本体工作台 landing 视觉重构（hero/版本卡/快速入口）、对象目录上传按钮升级、识别面板全屏覆盖+dropzone/卡片化任务/统一 alert；同版本已在本地固定实例 `961d1776` 验证（workbench 679/679、隔离浏览器 8/8）。

### 1.2 第三次发布（上传文档识别入口开放，2026-11-06）

| 项 | 值 |
| --- | --- |
| 发布 SHA | `71e6107ea6beec98a6f17afe58bbc53619d9e6da`（`main`，已推送 `origin/main`） |
| 发布包 | `.local/metaontoos-source-71e6107e.tar.gz`（179,584,480 B） |
| 发布包 sha256 | `e767916970fc1b3873358a8910420227030d4d724d144af681fc68a4cfb0f513` |
| 控制器回执 job | `99431ad3cb684593a054728c610b3ade` |
| 前一版本 | `961d17766c099b1ad461990ad4aa57a32d4a9b2b` |
| 当前 active | `71e6107ea6beec98a6f17afe58bbc53619d9e6da` |
| 结果 | `success`（release_status=success, exit_code=0） |

本次内容：landing hero 主按钮与 editor 顶栏新增“上传文档识别”入口（对象目录侧栏保留），打开识别面板后即为 dropzone 上传区；本地与隔离浏览器验证通过。

### 1.3 第四次发布（修复生产上传 503 超时，2026-11-06）

| 项 | 值 |
| --- | --- |
| 发布 SHA | `a48dfc28d756f671c3a4a9036bfee8bc5731b7a9`（`main`，已推送 `origin/main`） |
| 发布包 | `.local/metaontoos-source-a48dfc28.tar.gz`（179,585,715 B） |
| 发布包 sha256 | `9bd471eea77c13ee984f755378f4e77b6f99f48c9eed0024204810b87a249633` |
| 控制器回执 job | `8a887f313ded48c5ae67949e39306e99` |
| 前一版本 | `71e6107ea6beec98a6f17afe58bbc53619d9e6da` |
| 当前 active | `a48dfc28d756f671c3a4a9036bfee8bc5731b7a9` |
| 结果 | `success`（release_status=success, exit_code=0） |

内容：`ontology-api-host` 的上传/准备上游超时由 15s 提升到 120s（仅 `POST /recognition/tasks` 与 `/prepare`），修复真实文件解析超过 15s 时被宿主中断、前端显示“本体业务服务暂不可用，请重试；当前输入仍保留。”的问题；host 全量 553 tests / 552 pass / 1 skip。

### 1.4 第五次发布（恢复识别“AI 分析”动作，2026-11-06）

| 项 | 值 |
| --- | --- |
| 发布 SHA | `943658dfe5a3a84f09f2a1be0987fcff48fdd9e2`（`main`，已推送 `origin/main`） |
| 发布包 | `.local/metaontoos-source-943658df.tar.gz`（179,588,121 B） |
| 发布包 sha256 | `58d67a47d3139c4ce710e2dfc253270db44ea3157a0a759966506666df505858` |
| 控制器回执 job | `34063e61aefb4dbfb900bb54a5063386` |
| 前一版本 | `a48dfc28d756f671c3a4a9036bfee8bc5731b7a9` |
| 当前 active | `943658dfe5a3a84f09f2a1be0987fcff48fdd9e2` |
| 结果 | `success`（release_status=success, exit_code=0） |

内容：识别任务详情新增“AI 分析”卡片（开始/重新分析 + 刷新任务，轮询到 ready/failed），修复上传成功停在“已解析”但面板没有分析入口、用户看起来像“解析有问题”的功能缺失；workbench **681/681**、隔离浏览器 8/8 + adoption 校验 PASS。

### 1.5 第六次发布（本体中心对象优先首屏，2026-11-09）

| 项 | 值 |
| --- | --- |
| 发布 SHA | `54202efafe253ff244b49aaac8244932a36a764d`（`main`，已推送 `origin/main`） |
| 发布包 | `.local/metaontoos-source-54202efa.tar.gz`（179,971,229 B） |
| 发布包 sha256 | `0193f70bb44083ab1e54f88e49cee06f989bf728de729fa9b08ce74c33638b5f` |
| 控制器回执 job | `029677aa6fc848c1b2b05bce86602b27` |
| 前一版本 | `8a42424d3a3881707a939656993421d42a658ad0` |
| 当前 active | `54202efafe253ff244b49aaac8244932a36a764d` |
| 结果 | `success`（release_status=success, exit_code=0） |

内容：进入本体中心存在 active 模型时，首屏自动打开该模型的对象目录；工作台顶栏新增「模型版本」返回版本目录/新建/复制版本；无 active 模型时保留版本目录 + 快速入口页。

### 1.6 第七次发布（跨界面 active 模型一致性，2026-11-09）

| 项 | 值 |
| --- | --- |
| 发布 SHA | `b3d6f78d9d229aaad12f374d3601c93470d1404c`（`main`，已推送 `origin/main`） |
| 发布包 | `.local/metaontoos-source-b3d6f78d.tar.gz`（180,123,250 B） |
| 发布包 sha256 | `d8d469a53a1f26bec96cf25935fec21767580d63f000bf3718dc04d5c2706dd1` |
| 控制器回执 job | `4a4843b648514817a760fc70af58f1ce` |
| 前一版本 | `54202efafe253ff244b49aaac8244932a36a764d` |
| 当前 active | `b3d6f78d9d229aaad12f374d3601c93470d1404c` |
| 结果 | `success`（release_status=success, exit_code=0） |

内容：本体中心首屏改用宿主 `models/active`（工作区绑定模型）而非目录中第一个 active 模型；版本目录仅对该工作区模型标“当前生效”；修复平台首页星图/本体中心首屏/对象目录可能对应不同 modelId 的数据不一致。本地实测首页与首屏均为 33 对象。

## 2 CI 绕过方式（按用户明确决定）

- GitHub Actions CI 因账单停摆；用户 2026-11-06 明确“跳过 CI”，并要求完成合并与腾讯云部署。
- 未修改 `ci.yml`/`ci_gate.py`/deployment workflow，也未伪造 CI 结果；改用**既有的服务器受限命令接收器手动发布路径**：
  - 本地 `~/.ssh/id_ed25519` + `.local/tencent-known-hosts` → `metaontoos-ci@192.144.136.178`（forced command，仅允许 `release <SHA> <sha256>`、`status <SHA>`、`rollback`）；
  - `.local/deploy-release.py` 上传 bundle 并轮询回执，**跳过 GitHub 侧 `ci_gate.py` 的“当前 main + 最新成功 CI”检查**；
  - 服务器仍校验：完整 SHA、bundle sha256、git 归档 revision、大小/路径、发布台账与互斥锁、发布后运行验证。
- 该路径不影响 GitHub 工作流；后续 CI 恢复后仍可走正常 `Tencent Deploy`（环境变量 `TENCENT_DEPLOY_ENABLED`/secrets 未改）。

## 3 发布后验证（公网真实请求）

```
curl -s https://192.144.136.178/_metaontoos/release.json
{"revision":"b3d6f78d9d229aaad12f374d3601c93470d1404c"}

https://192.144.136.178/          -> 200
https://192.144.136.178/login     -> 200
https://192.144.136.178/website/  -> 200
https://192.144.136.178/workbench -> 401（未登录正确拒绝）
```

发布控制器在切换前后执行既有 `verify.mjs` 验收（官网/账号配置/匿名拒绝/跨域拒绝/应用数据库非特权角色/事务写入读回/RLS/数据与语义存储门禁），回执 `status=success`。

## 4 风险与回滚

- **CI 跳过**：本次没有 CI 证据，仅有本地等价门禁（backend typecheck/unit、workbench、host、build、聚焦真库 41/41、隔离浏览器多轮 PASS）与服务器发布验证；生产运行风险由用户承担。
- **数据库迁移**：发布脚本自动执行并校验迁移（含 main 新增 0043/0044）；**应用回滚不会自动回退数据库迁移**，回滚前需按运行手册评估 `pg_dumpall`/`pre-<sha>.sql`。
- **应用回滚**：受限接收器 `rollback` 命令恢复 `previous`（`6bf19bbe…`），保留当前数据库与应用重验证；或 CI 恢复后使用 `Tencent Deploy` 工作流 `operation=rollback`（rollback 不需要 CI 成功）。
- 本次未做真实业务 UAT、未验证生产模型推理链路；监控告警按既有运行手册执行。

## 5 证据位置

- 本地回执：`.local/deploy-receipt-a2b0ea96.json`（私有，不入库）
- 部署日志：`.local/deploy-a2b0ea96.log`
- 发布包与校验：`.local/metaontoos-source-a2b0ea96.tar.gz(.sha256)`
- 公网验收：上述 curl 结果（2026-11-06）
