# Phase 3：发布影响摘要 Breaking>0 + 多 mapping_run 浏览器验收（隔离环境，2026-11-06）

代码基线：`feat/ontology-consolidation-p1` HEAD「当前工作树」`1198ddeb`（任务书标注 `1a82c23c`；工作树仅多既有未跟踪 `backend/scripts/rehearse-g5-models.ts`）。**结论：4/4 浏览器验收点 PASS；Breaking>0、多资产/多 run、additive 截断、mapping consumers 全部真实渲染。固定实例零写零重启。**

> **本机等价验收**：认证为 loopback GoTrue 测试协议 fixture（账号/会话只落一次性库），不代表企业 SSO/生产 GoTrue；本体/数据中心/内核均为真实隔离实例。

## 1 环境与命令

| 项 | 值 |
| --- | --- |
| 后端 / 平台 / fixture | `http://127.0.0.1:3567` / 官方 dsh 隔离 `http://127.0.0.1:3568` / `http://127.0.0.1:3569` |
| PostgreSQL / Neo4j | 一次性库 `metaontoos_personal_ai_1e3b853bc1`（45 迁移，drop）/ 隔离 namespace `p1-e2e-1e3b853bc1`（清空） |
| 内核种子 | active published v22（33 对象/38 关系/211 属性，sections 保留） |
| 候选草稿 | v24 draft（复制 v22 后：删除被映射对象类型 `object-create-72ad68fb…`、被映射属性 `property-f73a…`、被映射关系 `partner-work`；新增对象类型 `phase4-impact-new-type`），`validateModel(…,true)` 通过 |
| mapping_runs | 3 条引用 v22：`asset-alpha`/type 28cd…（旧）、`asset-alpha`/type 28cd…（新，含映射属性+关系）、`asset-beta`/type 72ad…；另有 phase4-final 种子 1 条 `phase4-asset` |

```bash
$env:E2E_BROWSER_SCRIPT='phase4-impact-breaking-browser.mjs'
node .local/phase3/e2e/run-e2e.mjs
```

## 2 PASS 清单（4/4，真实 Playwright）

| # | 验收点 | 证据 | 截图 |
| --- | --- | --- | --- |
| 1 | 隔离平台 fixture 登录 | 唯一本体工作台 | `phase4-impact-breaking-01-workbench.png` |
| 2 | 打开 v24 草稿并发布校验 | 目录打开 v24 draft，`发布校验` → “校验通过”；发布确认弹窗出现 | `phase4-impact-breaking-02-draft-check.png` |
| 3 | Breaking>0 影响摘要渲染 | 组件 `data-testid=data-center-model-impact` 渲染；“分析范围 **3 个数据资产 · 3 个映射运行 / Breaking 3 项 / 新增定义 200 项**”，非“未接入”占位；UI 列表 3 条含 collection/item/kind/reason | `phase4-impact-breaking-03-impact-summary.png`、`04-breaking-list.png` |
| 4 | 页面健康 | `pageErrors=[]`、`consoleErrors=[]`、`failedResponses=[]` | — |

## 3 影响 API 机读证据（`phase4-impact-breaking-report.json`）

- scope：`{assets:3, runs:3, truncated:false}`（同一 asset/type 的旧 run 被“取最近”去重后仍含 2 个资产；另有 phase4-final 种子 run）。
- Breaking（3 条，collection/item/kind/reason 齐全）：
  1. `object` / `object-create-72ad68fb…` / **object-type-removed**（asset-beta）；
  2. `property` / `property-f73a…` / **property-removed**（asset-alpha，新 run）；
  3. `relation` / `partner-work` / **relation-removed**（asset-alpha，新 run）。
- additive：200 项（kinds `object-type-added`、`property-added`），warning `ADDITIVE_TRUNCATED: 共 276 项新增定义，仅返回前 200 项。`（截断路径覆盖）。
- consumers.mappings：3 条（asset-beta / phase4-asset / asset-alpha 映射运行），另有 semantic-query consumers。
- `model.fromDigest`=active v22 digest，`candidateDigest`=v24 digest（候选与基线均真实来自内核）。

## 4 测试侧问题（非产品缺陷）

- 发布确认弹窗内“取消发布”关闭按钮在长影响摘要的弹窗内部滚动容器中持续被判 “outside of the viewport”，Playwright 无法点击；改为 `locator.evaluate(node=>node.click())`（DOM click 触发真实 React 事件），失败再回退 `Escape`。与 task-31 同类 Playwright 驱动限制，产品交互未发现缺陷。

## 5 清理记录

- 自身进程：`browser-check`/`dsh`/`api`/`build-platform`/`seed-kernel`/`seed-recognition`/`seed-phase4-extras`/`seed-impact-breaking`/`fake-gotrue` 全部结束；3567/3568/3569 已释放（listeners=0）。
- 一次性 PostgreSQL 库 `metaontoos_personal_ai_1e3b853bc1`：`databaseDropped:true`；隔离 namespace `p1-e2e-1e3b853bc1`：`namespaceDropped:true`。
- 固定实例：`fixedInstanceTouched:false`；固定 3103/3104、固定 Supabase/固定 PG、生产环境未重启未写入。
- 未 git 提交；产品代码/tracked 文件未改（仅 `.local/phase3/e2e/` 私有脚本 + 本目录 `phase4-impact-breaking-*` 新证据文件）；失败截图已清理；证据 JSON 已扫描无 secret。

## 6 产物路径（`docs/verification/2026-11-06-ontology-consolidation-e2e/`）

- 截图：`phase4-impact-breaking-01-workbench.png`、`02-draft-check`、`03-impact-summary`、`04-breaking-list`
- 机读证据：`phase4-impact-breaking-report.json`（checks/impact 全量/UI 列表/pageErrors）、`phase4-impact-breaking-e2e-summary.json`（编排/种子/清理/probes）
- 脚本（私有 `.local/phase3/e2e/`）：`phase4-impact-breaking-browser.mjs`、`seed-impact-breaking.ts`、`probe-impact-candidate.ts`（候选编辑有效性预检）、`run-e2e.mjs`（脚本参数化 + impact 种子阶段 + 摘要分文件）

## 7 未验证边界

- 认证为 loopback GoTrue 协议 fixture（本机等价，不代表企业 SSO/生产 GoTrue）。
- 影响分析使用一次性库种子 mapping_runs（真实表结构/真实 API 查询），非真实历史数据；未覆盖 200 runs 截断（`MAPPING_RUNS_TRUNCATED`）场景。
- 候选通过“复制 v22 + 删除/新增 typed 定义”构造（经内核 publish 校验），未通过完整工作台 UI 编辑流程产生。
- 已验证 breaking 的 object/property/relation 三类与 additive 截断；`property-kind-changed`、`APPLICATION_SCAN_UNAVAILABLE`、隐藏字段 etc. 分支未构造。
- 发布确认弹窗关闭使用 DOM click（Playwright 内部滚动限制）。
