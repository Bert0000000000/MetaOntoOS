# Round 4 · 重启后三项复测（verify4-cross retest）

生成时间：2026-11-30 04:37 (+08:00)

环境：`http://127.0.0.1:3103`（网关）；源码/运行版本 `0fbdaf69f455e48c19239d37bf51dcc15db4dbef`；账号 `0c70afbb-ec57-4b6e-ae1a-ad77a12aec4e`。实例已重启，`/dsh-runtime` 实测 `publishedVersion:44 / appliedVersion:44`，`appliedAt:2026-11-29T20:33:23.936Z`，DSH `0.2.3-alpha.2`。lead 提供的 `imageId sha256:3d3146…`、`clientSha 8a44f53…` 仅作为环境说明引用，未独立读取容器元数据。

范围：只复测 **X-UI03、X-UI06、X-F04**。未改源码、未写业务数据、未删除数据、未重启实例、未重复其他矩阵。

## 结果

| ID | 级别 | 本轮 | 说明 |
| --- | --- | --- | --- |
| X-UI03 | P1 | **pass** | dsh-version / dsh-runtime 仅 Cookie 即 200，页面渲染 v0.2.3-alpha.2 + 运行时 v44 |
| X-UI06 | P1 | **pass** | 业务对象页正常渲染 20/21 行，无 INVALID_SEMANTIC_RESPONSE |
| X-F04 | P2 | **fail** | 已登录深链 200 但只显示“选择工作区”，未恢复目标页 |

Summary：total 3 / pass 2 / fail 1 / blocked 0；P0 0 / P1 0 / P2 1 / P3 0。round4 中 X-UI03、X-UI06 已转为 pass；X-F04 维持 fail。

## 1 X-UI03 共享配置 · dsh 功能开关 — pass

接口实测（同一 Cookie，分别不带/带 `x-metaontoos-account-match`）：

| 请求 | 状态 | 响应片段 |
| --- | --- | --- |
| `GET /metaontoos-platform/dsh-version`（仅 Cookie） | 200 | `{"current":"0.2.3-alpha.2","packageName":"@deepseek-ai/dsh","status":"current","updateAvailable":false,"message":"当前 0.2.3-alpha.2 已是同渠道最新版本。"}` |
| `GET /metaontoos-platform/dsh-runtime`（仅 Cookie） | 200 | `{"status":"applied","publishedVersion":44,"appliedVersion":44,"scope":"new-sessions","message":"已读回会话预设。请新建或重新打开会话使用；运行中的会话保留原配置。"}` |
| 同上两条 + 账号头 | 200 | 与仅 Cookie 一致 |
| 同上两条完全匿名（无 Cookie/无账号头） | 401 | `{"code":"UNAUTHORIZED"}`，未被匿名绕过 |

UI：`/workbench` → 共享配置 → dsh 功能开关。页面发出 `dsh-runtime`、`dsh-version` 请求，均未携带 `x-metaontoos-account-match`（`accountHeader=null`），响应均 200；Playwright 记录未暴露 Cookie 头，但完全匿名实测 401，说明页面由会话 Cookie 授权。页面文案：

- 版本与更新 · 已是最新；当前运行版本 `v0.2.3-alpha.2`；官方同渠道版本 `0.2.1-alpha.5`
- 实例应用状态 · 已应用；已发布版本 `v44`；实例应用版本 `v44`

不再出现“平台接口路径不存在”“读取失败”“账号已切换”。截图：`evidence-cross4/screens-retest/retest-ui03-dshflags.png`（sha256 `e0ed897d0640c4a8322648fbf07cc13bec8fcf7e356f95401daf58d414f0cf42`）。

## 2 X-UI06 数据中心 · 业务对象 — pass

UI：`/workbench` → 数据中心 → 业务对象。关键请求：

| 请求 | 状态 | 响应 |
| --- | --- | --- |
| `GET /semantic-data-api/objects?modelId=local-ontology&version=snapshot-5&page=1&pageSize=20&dataRevision=69` | 200 | `items=20`，`pagination.total=21`，`dataRevision=69` |
| `GET /semantic-data-api/catalog` | 200 | `dataRevision=69` |
| `GET /semantic-data-api/status` | 200 | 就绪 |

页面无 `INVALID_SEMANTIC_RESPONSE` / “本体数据响应无效”文案；渲染已发布本体版本 `local-ontology · snapshot-5 · 当前生效`、对象/关系切换、类型标签与对象表格，表格出现 `DEMO-E003`、`object-poc-finished-product` 等行，页脚“数据修订 69 · 授权修订 366”。截图：`evidence-cross4/screens-retest/retest-ui06-objects.png`（sha256 `8e9e8460d13606744dec2da6e516cdb722b4f05f93f55bbd50ecbaf1a5d0693e`）。

## 3 X-F04 已登录深链 — fail

已通过 `/metaontoos-platform/auth/dev-login` 建立会话，然后直接导航：

| 目标 | 最终 URL | HTTP | 页面文案 |
| --- | --- | --- | --- |
| `/workbench/ontology` | `http://127.0.0.1:3103/workbench/ontology` | 200 | 仅 `选择工作区 / 选择一个工作区开始`，无本体建模页 |
| `/workbench/knowledge?section=sources` | `http://127.0.0.1:3103/workbench/knowledge?section=sources` | 200 | 仅 `选择工作区 / 选择一个工作区开始`，无知识库来源页 |

深链已不再 404/503，但仍停留在工作区选择器，未恢复 workspace 与目标路由。截图：`screens-retest/retest-f04-ontology.png`、`screens-retest/retest-f04-knowledge-sources.png`（两张相同，sha256 `5acf83aba03070493d2d01e51e770de1a0fb38da067975363e0ac3225975953b`）。

## 证据

- 原始数据：`evidence-cross4/agent-cross-retest-raw.json`
- 复测脚本：`evidence-cross4/retest-ui03-06-f04.mjs`
- 截图目录：`evidence-cross4/screens-retest/`
- 上一轮报告：`round4/agent-cross.json`、`round4/agent-cross.md`
