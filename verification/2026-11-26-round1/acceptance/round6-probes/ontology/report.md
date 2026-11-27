# Round 6 · 本体 / 共享配置运行态验收证据（A1 / A3 / B2 / F1 / G6）

- 仓库：`D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology`
- 分支：`audit/round1-2026-11-26`
- 固定实例：3103（Web/工作台）+ 3104（Fastify API），实例 revision `162509dfb2d1e4329f1cab9b72480040b9959fb9`
- 探针时刻 HEAD：`db484cdfea25b914a8b1df346ab45a6f1695e8b6`（实例启动后又前进了提交；本轮全程未重启、未迁移、未切换分支、未合并）
- 时间窗：2026-11-25 23:46Z – 2026-11-26 00:12Z（本地 2026-11-26 07:46 – 08:12）
- 结论汇总：[summary.json](<D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/verification/2026-11-26-round1/acceptance/round6-probes/ontology/summary.json>)

## 0. 结论

| 项 | 状态 | 一句话结论 |
| --- | --- | --- |
| A1 | PASS | 新模型 `acceptance-r6-a1-*` 建对象类型→保存→整页刷新→内核读回 200、digest 不变；UI 重开可见对象；active 未动。附一次保存后读回 500（PERSISTENCE_FAILED）瞬断证据。 |
| A3 | PARTIAL | 重复发布同一已发布版本：HTTP 200 `{state:"rejected",code:"MODEL_IMMUTABLE"}`，未观察到 `already:true`；但「不产生第二版本」成立（版本数 1→1，revision/digest/catalog 不变）。唯一含 `already:true` 分支的旧路由已 410 `LEGACY_MODELING_RETIRED`。 |
| B2 | PARTIAL | `/shared-api/history` 仅有 `revision/at/actorId/action/targetId`；UI 列「时间/操作/目标/操作身份」。who（actorId→显示名）、when、版本号有；**缺 old/new 与字段级「改了什么」**。 |
| F1 | PASS | 2 对象类型 + 1 属性 + 1 关系 → 草稿 rev2 → 显式发布 rev3 → catalog 可见且 digest 匹配；对象查询 200；active 未切换。关系 `key` 未持久化、发布成功提示滞后为小缺口。 |
| G6 | PASS | 两个既有未跟踪脚本仍在（未删除）；最近 12/12 提交符合 Conventional Commits；本轮证据文件秘密扫描 15 个文件 0 命中；未执行任何 git 写操作。工作树另有其它会话的 15 个已跟踪修改（未回滚、未提交）。 |

## 1. 环境与方法

- 登录：`D:/Hermes/Runtime/MetaOntoOS/development/local-account.json`（admin@metaontoos.com），Playwright chromium headless 走 `/login` → 工作台。
- 页面内读接口走 dsh 宿主代理：`/metaontoos-platform/{ontology-kernel-api,semantic-data-api,shared-api,ontology-api}`；3103 的 `/api/*` 是 dsh 宿主路由（`/api/ontology/model/publish` 返回 405 `PERSONAL_RUNTIME_UNAVAILABLE`），**不是** MetaOntoOS 后端。
- 3104 直连：`Authorization: Bearer <backend-config.apiToken>` + 登录 cookie（`127.0.0.1` 跨端口共享）+ `Origin: http://127.0.0.1:3103`；写请求过 `webOrigin` 检查。
- 写隔离：仅创建 `acceptance-r6-a1-*` / `acceptance-r6-f1-*` 新模型；未激活、未发布到工作区 active；未修改 `local-ontology` 与共享配置。
- 工具（本轮新增，均在允许范围）：
  - [round6-ontology-lib.mjs](<D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/verification/2026-11-26-round1/tools/round6-ontology-lib.mjs>) — 登录/导航/向导/内核调用/脱敏助手
  - [round6-ontology-explore.mjs](<D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/verification/2026-11-26-round1/tools/round6-ontology-explore.mjs>) — 只读勘察
  - [round6-ontology-a1-draft.mjs](<D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/verification/2026-11-26-round1/tools/round6-ontology-a1-draft.mjs>) / [round6-ontology-a1-refresh.mjs](<D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/verification/2026-11-26-round1/tools/round6-ontology-a1-refresh.mjs>) — A1
  - [round6-ontology-f1-publish.mjs](<D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/verification/2026-11-26-round1/tools/round6-ontology-f1-publish.mjs>) — F1
  - [round6-ontology-a3-republish.mjs](<D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/verification/2026-11-26-round1/tools/round6-ontology-a3-republish.mjs>) — A3
  - [round6-ontology-b2-history.mjs](<D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/verification/2026-11-26-round1/tools/round6-ontology-b2-history.mjs>) — B2
  - [round6-ontology-g6-git.mjs](<D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/verification/2026-11-26-round1/tools/round6-ontology-g6-git.mjs>) — G6
  - [round6-ontology-finalize.mjs](<D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/verification/2026-11-26-round1/tools/round6-ontology-finalize.mjs>) — 从原始 JSON 重算派生判定（A1/A3/F1 final 文件）

## 2. A1 — 对象类型草稿保存 + 刷新不丢（PASS）

### 操作路径（UI）

1. 登录 3103 → 点 `button[aria-label="本体中心"]` → 落地页 `aria-label="本体列表"`（当时 `生效版本 snapshot-5 · 修订 6 · 共 34 个本体对象`）。
2. 点「新建本体」→ 进入工作台 `[data-testid="ontology-kernel-workbench"]`（空模型，版本 1）。
3. 「对象目录」空态点「创建对象」→ 四步向导（对象名称 验收设备对象 / 对象标识 `r6-a1-device-20261125234631` / 业务说明 → 对象身份说明 → 生命周期 → 「保存对象草稿并进入目录」）。
4. 版本与发布页填「本体标识」`acceptance-r6-a1-20261125234631`（版本固定 1）→ 工具栏「保存草稿」。
5. 整页刷新 → 重新「新建本体 → 版本与发布 → 点 `aside.model-directory` 中的草稿条目 → 「放弃输入并切换」」→ 对象目录确认对象仍在。

### 结果（内核 / UI）

| 检查 | 结果 |
| --- | --- |
| 模型版本 | `acceptance-r6-a1-20261125234631` v1，`status:draft`，`revision:1` |
| digest | `1808ab26c490de5bb70bacd0dbcc9519229b7b875879d80f6f16fecc66ff2d6b` |
| 刷新前内核读取 | `GET /metaontoos-platform/ontology-kernel-api/models/acceptance-r6-a1-20261125234631/versions/1?revision=1` → 200 |
| 刷新后内核读取 | 同一 GET → 200，digest 不变 |
| UI 重开 | 页面显示「版本 1 · 草稿 · 已保存 · 修订 1」，对象 验收设备对象 / `r6-a1-device-20261125234631` 可见 |
| active | before/after 均 `local-ontology` / `snapshot-5` rev6 digest `111e64f0…`，未变 |

截图：[landing](<D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/verification/2026-11-26-round1/acceptance/round6-probes/ontology/10-a1-01-landing.png>)、[保存后](<D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/verification/2026-11-26-round1/acceptance/round6-probes/ontology/10-a1-02-draft-saved.png>)、[刷新后](<D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/verification/2026-11-26-round1/acceptance/round6-probes/ontology/10-a1-03-after-reload.png>)、[刷新后落地](<D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/verification/2026-11-26-round1/acceptance/round6-probes/ontology/10-a1-06-after-reload-landing.png>)、[版本目录](<D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/verification/2026-11-26-round1/acceptance/round6-probes/ontology/10-a1-07-version-directory.png>)、[重开对象](<D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/verification/2026-11-26-round1/acceptance/round6-probes/ontology/10-a1-08-reopened-object.png>)

### 观察到的缺陷（已单列，不影响 A1 结论）

首次保存后，UI 立即 `GET .../versions/1?revision=1` 返回 **500**，页面显示 PERSISTENCE_FAILED /「提交已确认，读回待恢复」/「草稿 · 未保存」，但内核已 committed rev1，稍后同一请求 200。服务端日志（[a1-500-server-log.txt](<D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/verification/2026-11-26-round1/acceptance/round6-probes/ontology/a1-500-server-log.txt>)）：

```text
status: 500, method: 'GET', path: '/api/ontology/kernel/models/acceptance-r6-a1-20261125234631/versions/1'
cause: { name: 'Error', code: null,
  message: 'Failed query: select state from metaontoos_shared.workspaces where id=$1 for share',
  params: [ 'local-ontology' ] }
```

同一 api.log 中还有 28 条同类 `request failed`（data/services、data/assets、kernel/models、dev-session、semantic/status 等），即共享库 `metaontoos_shared.workspaces` 的 FOR SHARE 读取间歇失败，属系统性瞬断而非 A1 专属。lead 已定位根因（Drizzle 包装 PG 取消错误后 `databaseBusy` 只看外层 code，57014 被误报 500）并修复+加 LINT-08；本轮按要求不再深挖。

原始证据：[a1-refresh-readback.final.json](<D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/verification/2026-11-26-round1/acceptance/round6-probes/ontology/a1-refresh-readback.final.json>)、[a1-draft-persistence.json](<D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/verification/2026-11-26-round1/acceptance/round6-probes/ontology/a1-draft-persistence.json>)

## 3. A3 — 重复发布 already:true（PARTIAL）

目标：F1 已发布模型 `acceptance-r6-f1-20261126000349` v1（`published`，rev3，digest `7934e389…`）。

### HTTP 证据

| # | 请求 | 响应 |
| --- | --- | --- |
| 1 | `POST /metaontoos-platform/ontology-kernel-api/commands` body `{"operationId":"round6-a3-republish-81bb76ed-dbe9-4e3d-8359-82be6da52b93","expectedRevision":3,"kind":"publishModel","payload":{"modelId":"acceptance-r6-f1-20261126000349","version":"1"}}` | **HTTP 200** `{"state":"rejected","operationId":"round6-a3-republish-81bb76ed-dbe9-4e3d-8359-82be6da52b93","code":"MODEL_IMMUTABLE"}` |
| 2 | 同一 operationId 重放（合同一 payload） | HTTP 200，同样 `state:"rejected"` / `MODEL_IMMUTABLE` |
| 3 | `POST http://127.0.0.1:3104/api/ontology/model/publish` body `{revision:0}` | **HTTP 410** `{"message":"旧建模已冻结为只读归档，用户写入通道已关闭。","code":"LEGACY_MODELING_RETIRED"}` |
| 4 | 同上 body `{revision:0,modelId:"…"}` | HTTP 410，同上 |

### 数据不变量

| 指标 | before | after |
| --- | --- | --- |
| 该模型版本数 | 1 | 1 |
| revision | 3 | 3 |
| digest | `7934e389d166a4227f861d0f6a51aafae578601ad8f2509ecc81e1f3cab20368` | 同左 |
| status | published | published |
| catalog 该模型条目数 | 1 | 1 |

→ **「不产生第二个版本」成立**；`already:true` 未观察到。

### 缺口与原因

- `already:true` 仅存在于 `backend/src/ontology-kernel/platform-service.ts:64-69` 的 `publishModelVersion()`，由 `backend/src/app.ts:275-287` 的 `POST /api/ontology/model/publish` 调用；该路由运行态已 **410 退役**，且 body 只接受 `{revision}`，version 由内部草稿（`internalChannelVersion()`）推导，无法指定「同一已发布版本」。
- 当前产品宿主边界只暴露内核命令 `publishModel`，其对已发布版本在 `backend/src/ontology-kernel/service.ts:81` `fail('MODEL_IMMUTABLE')`，且代理把业务拒绝包成 **200 + state:rejected**（不是 HTTP 4xx）。
- 结论：按契约「重复发布返回 already:true」判 PARTIAL；按「不产生第二版本」判通过。A3 判定需产品决策（恢复幂等路由或修改契约），本轮不改产品。

原始证据：[a3-republish.final.json](<D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/verification/2026-11-26-round1/acceptance/round6-probes/ontology/a3-republish.final.json>)、[a3-republish.json](<D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/verification/2026-11-26-round1/acceptance/round6-probes/ontology/a3-republish.json>)、截图 [30-a3-01](<D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/verification/2026-11-26-round1/acceptance/round6-probes/ontology/30-a3-01-republish-after.png>)

说明：A3 探针的 UI 只读检查未执行成功（login 后直接读接口、未导航本体中心，找不到「新建本体」），不影响上述 HTTP/数据结论；探针初版 helper 误读 directory 嵌套，finalize 已从原始 items 重算版本数为 1→1（final JSON 中 `versionCountsCorrected`）。

## 4. B2 — 配置历史 who / when / old / new（PARTIAL）

`GET /metaontoos-platform/shared-api/history` → 200，共 36 条；每条键集合固定为：

```json
{"action":"policy-publish","actorId":"local-operator","at":"2026-11-25T19:00:54.419Z","revision":39,"targetId":"policy-application-default"}
```

| 维度 | 结果 |
| --- | --- |
| when | ✅ `at`（ISO）+ `revision`（版本号 39） |
| who | ⚠️ 仅 `actorId:"local-operator"`；UI 映射显示名「工作台操作员」，无独立姓名/邮箱 |
| what（目标） | ✅ `action:"policy-publish"` + `targetId:"policy-application-default"` |
| what（字段级变更） | ❌ 无 changes/diff |
| old/new | ❌ 无 old/new/当前值/本次值字段 |

UI「变更记录」表头为 `['时间','操作','目标','操作身份']`，首行 `2026/11/26 03:00:54 发布 policy-application-default 工作台操作员`（截图 [40-b2-01-shared-history.png](<D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/verification/2026-11-26-round1/acceptance/round6-probes/ontology/40-b2-01-shared-history.png>)）。

缺口根因：`frontend/packages/workbench/src/contracts/shared.ts:75` `SharedChange {revision;at;actorId;action;targetId}`，UI 只渲染这 4 列；发布前确认弹窗虽有「变更项/当前值/本次值」，但不写入 history。→ B2 PARTIAL（版本号与 who/when/target 有，old/new 缺）。

原始证据：[b2-shared-history.json](<D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/verification/2026-11-26-round1/acceptance/round6-probes/ontology/b2-shared-history.json>)（本轮只读 GET，未改共享配置）。

## 5. F1 — 对象类型+关系→草稿→发布→语义目录（PASS）

模型：`acceptance-r6-f1-20261126000349` v1（隔离、未激活）。

| 元素 | 值 |
| --- | --- |
| 对象类型 A | `object-f4cad2e8-7009-4fe7-81e2-c70c4c7dc118` / key `r6-f1-device-a-20261126000349` / 验收设备甲 |
| 对象类型 B | `object-6c281cc3-aeca-4ab4-9c1c-698cc6505377` / key `r6-f1-device-b-20261126000349` / 验收设备乙 |
| 属性 | `property-40a65983-eae5-42fb-bf7d-815560bc9ad4` / key `r6-f1-device-code` / 设备编号（TEXT） |
| 关系 | `relations-8f01a2fd-e82f-4e00-8b9b-804a896d9c18` / 设备归属产线 / A→B / forward / n:1 |
| 草稿 | rev2，digest `7934e389d166a4227f861d0f6a51aafae578601ad8f2509ecc81e1f3cab20368` |
| 发布 | 「发布校验通过，确认后可发布。」→「发布版本→确认发布」→ rev3 published，digest 同草稿 |
| catalog | `/metaontoos-platform/semantic-data-api/catalog` 200，可见该模型：`active:true, activeInModel:true, workspaceActive:false`，2 objectTypes（propertyCount 1/0），1 relationType（from/to roles） |
| 对象查询 | `/semantic-data-api/objects?modelId=…&version=1&typeId=object-f4cad2e8…` → 200，`items:[]`，`model.digest` 与发布 digest 一致，`dataRevision:"41"`、`authorizationRevision:"39"` |
| active | before/after 均 `local-ontology/snapshot-5` rev6 digest `111e64f0…`，未被切换 |

步骤截图：[新建模型](<D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/verification/2026-11-26-round1/acceptance/round6-probes/ontology/20-f1-01-new-model.png>)、[对象A](<D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/verification/2026-11-26-round1/acceptance/round6-probes/ontology/20-f1-02-object-a.png>)、[对象B](<D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/verification/2026-11-26-round1/acceptance/round6-probes/ontology/20-f1-03-object-b.png>)、[属性弹窗](<D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/verification/2026-11-26-round1/acceptance/round6-probes/ontology/20-f1-04-property-dialog.png>)、[属性保存](<D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/verification/2026-11-26-round1/acceptance/round6-probes/ontology/20-f1-05-property-saved.png>)、[关系弹窗](<D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/verification/2026-11-26-round1/acceptance/round6-probes/ontology/20-f1-06-relation-dialog.png>)、[关系保存](<D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/verification/2026-11-26-round1/acceptance/round6-probes/ontology/20-f1-07-relation-saved.png>)、[发布前](<D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/verification/2026-11-26-round1/acceptance/round6-probes/ontology/20-f1-08-before-publish.png>)、[发布校验](<D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/verification/2026-11-26-round1/acceptance/round6-probes/ontology/20-f1-09-publish-check.png>)、[确认发布](<D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/verification/2026-11-26-round1/acceptance/round6-probes/ontology/20-f1-10-publish-confirm.png>)、[发布后](<D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/verification/2026-11-26-round1/acceptance/round6-probes/ontology/20-f1-11-after-publish.png>)

### 小缺口（不影响 PASS）

1. **关系 key 未持久化**：`definition.relationTypes` 只有 id/name/from/to/direction/cardinality，没有「定义编码」key。
2. **发布成功提示滞后**：命令已 committed（后续 GET rev3 200；重发 publishModel 返回 MODEL_IMMUTABLE 反证已发布），但页面 60s 观察窗仍显示「正在提交」，成功 notice 未及时出现。
3. **首次运行瞬断**：`acceptance-r6-f1-20261125235911` 发布时 POST `/commands` 命中共享库 FOR SHARE 500（与 A1 同源），留下 [attempt1 证据](<D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/verification/2026-11-26-round1/acceptance/round6-probes/ontology/f1-model-publish-attempt1-transient500.json>) 与 [f1-publish-500-server-log.txt](<D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/verification/2026-11-26-round1/acceptance/round6-probes/ontology/f1-publish-500-server-log.txt>)；重跑通过。

原始证据：[f1-model-publish.final.json](<D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/verification/2026-11-26-round1/acceptance/round6-probes/ontology/f1-model-publish.final.json>)、[f1-model-publish.json](<D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/verification/2026-11-26-round1/acceptance/round6-probes/ontology/f1-model-publish.json>)

## 6. G6 — git 卫生与秘密扫描（PASS）

```text
分支: audit/round1-2026-11-26
HEAD: db484cdfea25b914a8b1df346ab45a6f1695e8b6
实例 revision: 162509dfb2d1e4329f1cab9b72480040b9959fb9
porcelain: 15 个已跟踪修改 + 31 个未跟踪条目，0 删除
```

- 两个既有未跟踪脚本均在且未删除：
  - `backend/scripts/rehearse-g5-models.ts`
  - `scripts/verify-phase5-local.ps1`
- 最近 12 条提交 **12/12** 符合 Conventional Commits；最新：`db484cdf fix(dsh): probe the runtime bridge address in HEALTHCHECK`（2026-11-26T07:51:24+08:00）。
- 秘密扫描：本轮 evidence 目录 15 个 json/txt/md/log 文件，命中 **0**；无 secret-like 未跟踪文件名；证据 JSON 中 apiToken/cookie/authorization 已脱敏。
- 未执行任何 git 写操作（无 add/commit/checkout/merge/restore）。

**注意（并发写入）**：工作树的 15 个已跟踪修改（如 `backend/src/app.ts`、`backend/src/data/impact-analysis.ts`、`ReleasesPage.tsx`、`kernel/workspace-state.ts`、`scripts/quality-gate.mjs` 等）与多数未跟踪条目**不是本轮产出**，来自其它并行会话；本轮未回滚、未提交、未触碰。HEAD 也在本轮期间由 `162509df` 前进到 `db484cdf`。原始证据：[g6-git-hygiene.json](<D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/verification/2026-11-26-round1/acceptance/round6-probes/ontology/g6-git-hygiene.json>)

## 7. 证据索引

| 文件 | 内容 |
| --- | --- |
| [summary.json](<D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/verification/2026-11-26-round1/acceptance/round6-probes/ontology/summary.json>) | 机器可读逐项结论 + 证据路径 |
| [report.md](<D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/verification/2026-11-26-round1/acceptance/round6-probes/ontology/report.md>) | 本文件 |
| [a1-refresh-readback.final.json](<D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/verification/2026-11-26-round1/acceptance/round6-probes/ontology/a1-refresh-readback.final.json>) | A1 刷新读回与 UI 重开 |
| [a1-draft-persistence.json](<D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/verification/2026-11-26-round1/acceptance/round6-probes/ontology/a1-draft-persistence.json>) | A1 首次保存与 PERSISTENCE_FAILED 细节 |
| [a1-500-server-log.txt](<D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/verification/2026-11-26-round1/acceptance/round6-probes/ontology/a1-500-server-log.txt>) | 500 服务端 cause 摘录 |
| [a3-republish.final.json](<D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/verification/2026-11-26-round1/acceptance/round6-probes/ontology/a3-republish.final.json>) | A3 HTTP 与不变量 |
| [b2-shared-history.json](<D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/verification/2026-11-26-round1/acceptance/round6-probes/ontology/b2-shared-history.json>) | B2 历史字段与 UI |
| [f1-model-publish.final.json](<D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/verification/2026-11-26-round1/acceptance/round6-probes/ontology/f1-model-publish.final.json>) | F1 全链路 |
| [f1-model-publish-attempt1-transient500.json](<D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/verification/2026-11-26-round1/acceptance/round6-probes/ontology/f1-model-publish-attempt1-transient500.json>) | F1 首次瞬断 |
| [g6-git-hygiene.json](<D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/verification/2026-11-26-round1/acceptance/round6-probes/ontology/g6-git-hygiene.json>) | G6 原始数据 |

## 8. 约束遵守与未决

- 未修改产品代码；未提交 git；未重启/迁移实例；未切分支/合并；未修改共享配置；未关闭 issue。
- 写盘范围仅 `verification/2026-11-26-round1/acceptance/round6-probes/ontology/**` 与 `verification/2026-11-26-round1/tools/round6-ontology-*.mjs`。
- 未决：
  1. A3 若以 `already:true` 为外部契约，需要产品决策（恢复幂等路由/改契约）；当前运行态不可达。
  2. B2 old/new 需要 `SharedChange` 扩展与 UI 列，非本轮可改。
  3. A1 读回 500 根因已由 lead 修复，需在重启到新 revision 后复测保存后立即读回。
  4. F1 关系 key 未持久化、发布成功提示滞后，建议记后续小缺陷。

## 9. 复现

```powershell
# 只读勘察
node verification/2026-11-26-round1/tools/round6-ontology-explore.mjs

# A1（创建 + 首次保存）
node verification/2026-11-26-round1/tools/round6-ontology-a1-draft.mjs

# A1（刷新后读回 + UI 重开）
node verification/2026-11-26-round1/tools/round6-ontology-a1-refresh.mjs

# F1（会创建新模型 acceptance-r6-f1-<ts> 并发布，不激活）
node verification/2026-11-26-round1/tools/round6-ontology-f1-publish.mjs

# A3（对最新已发布 acceptance-r6-f1 模型重复发布）
node verification/2026-11-26-round1/tools/round6-ontology-a3-republish.mjs

# B2
node verification/2026-11-26-round1/tools/round6-ontology-b2-history.mjs

# G6
node verification/2026-11-26-round1/tools/round6-ontology-g6-git.mjs

# 派生判定
node verification/2026-11-26-round1/tools/round6-ontology-finalize.mjs
```

> 注意：A3/F1 探针会写内核新模型（隔离命名），运行前确认实例可用；本报告结果来自 2026-11-26 08:07 前完成的探针，lead 随后重启实例到新 revision（含 A10/A8 修复），重启后需复测 A1 读回路径。
