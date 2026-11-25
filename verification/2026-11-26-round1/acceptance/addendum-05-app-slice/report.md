STATUS: DONE

# Addendum 05 — 应用中心 partner v1.1 纵切独立复核

- 触发：lead 于 2026-11-26 04:39 提交 Round 4 证据，声称在不改应用中心/内核产品逻辑的前提下，用既有 `saveModel` + `publishObjectRelease` 命令建立 partner 正式对象版本 1.1，并完成 capability → proposal → confirm → execute → UI 回执链路。
- 复核时间：2026-11-26T04:40+08:00（独立探针运行 2026-11-25T20:41:57Z，重试至 20:42:04Z）。
- 边界：只读复核 + 写 `acceptance/`；未修改产品代码、未提交、未重启实例、未再执行写业务。该路径是**环境数据纵切**（Neo4j 中的 draft/release + 既有内核命令 + 应用 API/UI），不是产品代码新增功能。
- 运行态：`npm run dev:status --silent` → `currentRevision=08031bac19e59ea0a133f94c355346ec83a2f745`，`runningRevision=b8eadde160c212b6ea3f48878b0f2cdbde895d8b`，3103/3104 healthy。

## 1. 逐项打开核验的证据

| 证据 | 核验结果 |
| --- | --- |
| `app-slice/v11-result.json` | active `revision=5, version=snapshot-4, releases=4`；draft 23.2 rev1；`saveModel` 200 `committed` rev2；`publishObjectRelease` 200 `committed` rev6；capability 200 `executable` / `HUMAN_CONFIRMATION_REQUIRED` / `humanConfirmationRequired:true` / provider `platform-property-update@1`；proposal `5dc89823-dbfa-4883-bea4-aadf7bb1bcf0` pending，targetCount 3。 |
| `app-slice/confirm-result.json` | list/read 200 pending；confirm 200 confirmed；execute 200 `succeeded`，`result.executionId=db52aad0-39ed-4b70-ac65-d398f2ec38fc`，`errorCode=null`，3 个 changes（业务伙伴示例 A / B / 平台内业务伙伴示例，均 `partner-status=active`、revision 1、同一 updatedAt）；after 200 保持一致；capability-after 200 仍 `executable`。 |
| `app-slice/ui.json` + `ui.png` + `ui-executed.png` | 应用中心页面不再出现 `APPLICATION_POLICY_UNAVAILABLE`；下拉含“业务伙伴 v1.0 / v1.1 · 维护业务伙伴基本信息 · 业务伙伴信息核对流程”；执行后卡片显示“执行成功（持久化回执）”“partner v1.1”“3 条”“5dc89823…”；`ui-executed.png` 另显示正式版本 v1.1、提案修订 2、发起身份 `local-operator · 人工发起`、3 条目标及 before/after。 |
| `app-slice/independent-round4.json`（本次独立探针） | 登录后 active 200（snapshot-5 rev6，partner releases 1.0/1.1 均 `formal`/`acceptance`）；capability v1.0 200 `unavailable` / `APPLICATION_VERSION_STALE`；capability v1.1 200 `executable` / `HUMAN_CONFIRMATION_REQUIRED`；实时读取 proposal 200 `succeeded`，3 changes 与 executionId 与 confirm-result 一致，targets 为三个**唯一**业务身份；`/ai-api/employees` 200 两员工，但响应无本体版本绑定字段。 |
| `app-slice/draft-23.2.json` | draft working 中 `maintain-partner` 的 `parameters=[]`、`execution` 为 `platform-property-update@1` assignments `partner-status=active`、`preconditions=[]`、nonmonetary；flow 为 start→action→end；`identity-partner.runtime={kind:'exact-tuple',version:1}`。与 lead 描述一致。 |
| `app-slice/release-snapshot.json` | **该文件不是 1.1 发布 payload 的可靠证据**：来源于第一次 `seed-partner-release.mjs` 尝试，snapshot 的 source-a/source-b/platform partner 记录仍都叫“业务伙伴示例 A”（重复身份），且文件时间早于 v11 脚本；它不能证明“1.1 snapshot 已改成唯一名称”。实际 1.1 的唯一性以运行态 proposal targets 为准（三个唯一名称），故不影响 D2 结论，但证据文件需替换/标注。 |

## 2. D1 / D2 / F4 判定

| 项 | 判定 | 理由 |
| --- | --- | --- |
| D1 应用/流程/表单/任务 CRUD+发布+本体引用校验 | **PARTIAL** | 正式 action/flow 已发布，app capability 能按 objectId/version/actionId/flowId 解析并执行，说明本体引用校验在消费侧生效；但本纵切是用内核 `saveModel` + `publishObjectRelease` 构造的，**没有验证应用中心对 action/flow/form/task 的创建、编辑、发布**，也没有 form/task 证据。 |
| D2 业务写经应用中心、回执/补偿 | **PARTIAL** | 通过应用中心执行了真实业务写：proposal confirm/execute 200，3 条目标持久化，`errorCode=null`，持久化回执含 executionId/changes/修订号，执行后 capability 仍可执行；**未验证失败/补偿路径**，也没有第二种 provider 或回滚证据。 |
| F4 应用/AI 同本体版本、版本切换一致 | **PARTIAL** | 应用侧 v1.1 可执行、v1.0 在 v1.1 发布后为 `APPLICATION_VERSION_STALE`，说明应用侧有版本选择/失效语义；但 AI 员工响应没有本体版本绑定，无法验证“应用与 AI 同版本”，也没有做受控版本切换演练。 |

结论：**ACC-002 可从 BLOCKED 降为 PARTIAL，但不能判 PASS**；原 `APPLICATION_POLICY_UNAVAILABLE` 阻断已解除，残余是 D1 authoring、D2 补偿、F4 AI 版本一致性三项覆盖缺口，按非阻断 PARTIAL 处理。

## 3. 统计与结论

| 状态 | §13 后 | 本次 Addendum 05 后 |
| --- | ---: | ---: |
| PASS | 24 | **24** |
| PARTIAL | 22 | **25**（D1/D2/F4） |
| BLOCKED | 7 | **4**（C5/C6/D4/F3） |
| FAIL | 0 | 0 |
| 合计 | 53 | 53 |

- **总体验收仍为“不通过”**：唯一剩余阻断是 **ACC-001 / F3**——已发布数据服务 `d25a8606-717d-4b94-8cbc-09cd178eaf8f` 的 source 仍是 raw asset `9cf9aed8…`，不能按 `local-ontology@23.1` 查询 F2 物化事实；应用中心策略阻断已解除，但 F3 仍不成立。
- 本纵切证据**不能**用于把 D1/D2/F4 写成 PASS；它是环境演示数据纵切，不是产品代码新增功能，也不改变 F3 的 raw asset 结论。
- 对 PR #76：建议把统计从 **24/22/7/0、blocking ACC-001/002** 更新为 **24/25/4/0、blocking ACC-001**；同时注明 ACC-002 为 PARTIAL（环境纵切可执行，authoring/补偿/AI 版本一致性未覆盖），不要把 D1/D2/F4 写成 PASS。

## 4. 本次实际命令

```bash
node verification/2026-11-26-round1/acceptance/app-slice/independent-round4.mjs   # 独立只读探针，输出 independent-round4.json
node verification/2026-11-26-round1/acceptance/app-slice/independent-round4.mjs   # 重试（首次 active 502 为瞬时，重试 200）
npm run dev:status --silent                                                       # currentRevision 08031bac / runningRevision b8eadde1
git status --porcelain                                                            # 仅 acceptance/tools/scripts 变更；未改产品代码
node -e "…"                                                                       # 解析 v11-result / confirm-result / draft / release snapshot
```

## 5. 残余风险 / P2

- **ACC-027（P2，证据卫生）**：`release-snapshot.json` 来自首次 seed 尝试，仍含重复 partner 名称；不能作为“1.1 唯一身份”证据。实际 1.1 以 live proposal targets 为准，但应替换该文件或在报告中删除引用。
- **ACC-028（P2，F4 覆盖缺口）**：`APPLICATION_VERSION_STALE` 的旧版本消费者过渡语义未说明；AI 员工未暴露本体版本绑定，F4 不能升级 PASS。
- **D1/D2 残余**：应用中心 authoring（action/flow/form/task 创建编辑发布）与 D2 补偿/失败路径未构造；需要产品 UI 或专用验收脚本补证。
