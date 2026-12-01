# Round 13 · 本地 3103 UI 复测（agent-ui13）

- 时间：2026-12-01T16:50:56.840Z
- HEAD：`bb13152c`；运行 revision：`bb13152c597e9418e088c2f5dc58057bd7724aa1`；实例启动：2026-12-01T16:16:34.373Z
- 入口：http://127.0.0.1:3103；浏览器：chrome.exe headless，viewport 1440x820
- 结论：**PASS**（检查 24：pass 24 / fail 0 / blocked 0）
- 最高优先级：无 P0/P1 问题

## 关键耗时

| 路径 | 可交互耗时 |
| --- | --- |
| 冷浏览器 dev-login → HOME | 3341 ms（HOME 首现 3341 ms） |
| 热 dev-login → HOME | 2830 ms |
| 直接 /workbench → HOME | 2729 ms |
| 深链 ONTO | 3008 ms |
| 深链 DATA | 3162 ms |
| 深链 AI | 3198 ms |
| 深链 APP | 3066 ms |
| 深链 SHARED | 3543 ms |
| 应用中心深链 | 4302 ms |
| 共享配置深链 | 4517 ms |

## 检查结果

| id | 级别 | 结果 | 说明 |
| --- | --- | --- | --- |
| ENV-00 | P0 | PASS | 固定实例与运行版本可用 |
| COLD-01 | P1 | PASS | 首次 dev-login（冷浏览器）到 HOME 可交互 |
| HOME-10 | P1 | PASS | 平台首页 HOME 渲染（星图/五中心入口） |
| COLD-02 | P1 | PASS | 已有会话时 dev-login 热路径 |
| COLD-03 | P1 | PASS | 直接访问 /workbench（会话有效） |
| CENTER-ONTO | P0 | PASS | 五中心深链 · ONTO |
| CENTER-DATA | P0 | PASS | 五中心深链 · DATA |
| CENTER-AI | P0 | PASS | 五中心深链 · AI |
| CENTER-APP | P0 | PASS | 五中心深链 · APP |
| CENTER-SHARED | P0 | PASS | 五中心深链 · SHARED |
| DATA-20 | P0 | PASS | 数据目录加载与列表结构 |
| DATA-21 | P0 | PASS | 数据目录分页往返（1→2→1） |
| DATA-22 | P1 | PASS | 数据目录“业务关联”列状态 |
| DATA-23 | P0 | PASS | 数据目录底部 clearance（composer 不遮挡） |
| DATA-24 | P1 | PASS | 数据详情“业务关联”页 |
| RUN-30 | P0 | PASS | 数据中心 · 运行记录 |
| SVC-31 | P0 | PASS | 数据中心 · 数据服务 |
| AI-40 | P0 | PASS | AI 中心 · 知识库深链与来源读取 |
| AI-41 | P1 | PASS | AI 知识库 · 选择数据中心来源 |
| APP-50 | P0 | PASS | 应用中心深链落点 |
| APP-51 | P1 | PASS | 应用中心业务能力读取（已知 P1 回归） |
| SHARED-60 | P0 | PASS | 共享配置深链落点与主题 |
| SHARED-61 | P1 | PASS | 共享配置 · dsh 功能开关/运行版本 |
| LOG-70 | P2 | PASS | 浏览器日志与网络错误 |

## Findings

### F-NAV-16 · P3 · 五中心深链 URL 被工作台 shell 归一化回 /workbench（observation）

- 分类：product
- URL：http://127.0.0.1:3103/workbench/ontology
- 复现：直接导航到 /workbench/ontology、/workbench/data 等深链 → 等待页面可交互后读取地址栏
- 期望：地址栏保留深链 path（刷新/分享可回到同一中心）
- 实际：ONTO: /workbench/ontology -> /workbench | DATA: /workbench/data -> /workbench | AI: /workbench/ai -> /workbench | APP: /workbench/application -> /workbench | SHARED: /workbench/shared -> /workbench
- 截图：[screens-ui13/01-center-ontology.png](screens-ui13/01-center-ontology.png)

### F-VER-80 · P3 · UI 未展示平台 git revision（沿用 round11 U11-82）（observation）

- 分类：product
- URL：http://127.0.0.1:3103/workbench
- 复现：打开任意中心 → 在页面文本中检索当前 HEAD 短 SHA
- 期望：页脚/共享配置显示当前运行 revision
- 实际：页面文本未包含 bb13152c；从 instance.json 读到 revision bb13152c597e9418e088c2f5dc58057bd7724aa1
- 截图：[screens-ui13/41-shared.png](screens-ui13/41-shared.png)

## 页面状态与截图

| 状态 | URL | 耗时 | main / h1 | 截图 |
| --- | --- | --- | --- | --- |
| cold-home | http://127.0.0.1:3103/workbench | 3341 ms | HOME /  | [00-cold-home.png](screens-ui13/00-cold-home.png) |
| center-onto | http://127.0.0.1:3103/workbench | 3008 ms |  / 本体列表 | [01-center-ontology.png](screens-ui13/01-center-ontology.png) |
| center-data | http://127.0.0.1:3103/workbench | 3162 ms | DATA / 数据目录 | [02-center-data.png](screens-ui13/02-center-data.png) |
| center-ai | http://127.0.0.1:3103/workbench | 3198 ms | AI / AI 中心 | [03-center-ai.png](screens-ui13/03-center-ai.png) |
| center-app | http://127.0.0.1:3103/workbench | 3066 ms | APP / 提案、人工确认与执行 | [04-center-application.png](screens-ui13/04-center-application.png) |
| center-shared | http://127.0.0.1:3103/workbench | 3543 ms | SHARED / 成员与身份 | [05-center-shared.png](screens-ui13/05-center-shared.png) |
| data-catalog | http://127.0.0.1:3103/workbench | — | DATA / 数据目录 | [10-data-catalog.png](screens-ui13/10-data-catalog.png) |
| data-catalog-bottom | http://127.0.0.1:3103/workbench/data | — |  /  | [10b-data-catalog-bottom.png](screens-ui13/10b-data-catalog-bottom.png) |
| data-catalog-page2 | http://127.0.0.1:3103/workbench/data | — |  /  | [11-data-catalog-page2.png](screens-ui13/11-data-catalog-page2.png) |
| data-catalog-page2-bottom | http://127.0.0.1:3103/workbench/data | — |  /  | [11b-data-catalog-page2-bottom.png](screens-ui13/11b-data-catalog-page2-bottom.png) |
| data-catalog-back | http://127.0.0.1:3103/workbench/data | — |  /  | [12-data-catalog-back.png](screens-ui13/12-data-catalog-back.png) |
| data-asset-business | http://127.0.0.1:3103/workbench/data | — |  /  | [13-data-asset-business.png](screens-ui13/13-data-asset-business.png) |
| data-runs | http://127.0.0.1:3103/workbench/data | — |  / 运行记录 | [20-data-runs.png](screens-ui13/20-data-runs.png) |
| data-service | http://127.0.0.1:3103/workbench/data | — |  / 数据服务 | [21-data-service.png](screens-ui13/21-data-service.png) |
| ai-knowledge | http://127.0.0.1:3103/workbench | 2712 ms |  / AI 中心 | [30-ai-knowledge.png](screens-ui13/30-ai-knowledge.png) |
| ai-knowledge-source | http://127.0.0.1:3103/workbench/ai/knowledge | — |  /  | [31-ai-knowledge-source.png](screens-ui13/31-ai-knowledge-source.png) |
| application | http://127.0.0.1:3103/workbench | 4302 ms |  / 提案、人工确认与执行 | [40-application-center.png](screens-ui13/40-application-center.png) |
| shared | http://127.0.0.1:3103/workbench | 4517 ms |  / 成员与身份 | [41-shared.png](screens-ui13/41-shared.png) |
| shared-dsh | http://127.0.0.1:3103/workbench/shared | — |  / dsh 功能开关 | [42-shared-dsh.png](screens-ui13/42-shared-dsh.png) |

## 数据目录 clearance 原始值

```json
{
  "clearanceInitial": {
    "scrollContainer": "moo-data-page",
    "scrollerTop": 49,
    "scrollerBottom": 642,
    "scrollTop": 565,
    "maxScroll": 565,
    "atBottom": true,
    "viewportBottom": 820,
    "dockTop": 666,
    "dockHeight": 130,
    "contentBottom": 448,
    "clearance": 218,
    "lastChild": "moo-dc-panel moo-dc-catalog",
    "lastRowBottom": 2110,
    "pagerBottom": 385,
    "pageSizeBottom": 429,
    "dataPaddingBottom": "194px",
    "mainPaddingBottom": "178px",
    "clearanceVar": "178px"
  },
  "clearancePage2": {
    "scrollContainer": "moo-data-page",
    "scrollerTop": 49,
    "scrollerBottom": 642,
    "scrollTop": 565,
    "maxScroll": 565,
    "atBottom": true,
    "viewportBottom": 820,
    "dockTop": 666,
    "dockHeight": 130,
    "contentBottom": 448,
    "clearance": 218,
    "lastChild": "moo-dc-panel moo-dc-catalog",
    "lastRowBottom": 2037,
    "pagerBottom": 385,
    "pageSizeBottom": 429,
    "dataPaddingBottom": "194px",
    "mainPaddingBottom": "178px",
    "clearanceVar": "178px"
  },
  "clearanceBack": {
    "scrollContainer": "moo-data-page",
    "scrollerTop": 49,
    "scrollerBottom": 642,
    "scrollTop": 565,
    "maxScroll": 565,
    "atBottom": true,
    "viewportBottom": 820,
    "dockTop": 666,
    "dockHeight": 130,
    "contentBottom": 448,
    "clearance": 218,
    "lastChild": "moo-dc-panel moo-dc-catalog",
    "lastRowBottom": 2110,
    "pagerBottom": 385,
    "pageSizeBottom": 429,
    "dataPaddingBottom": "194px",
    "mainPaddingBottom": "178px",
    "clearanceVar": "178px"
  }
}
```

## 冷启动轨迹（关键节点）

```json
[
  {
    "t": 464,
    "event": "path",
    "path": "/metaontoos-platform/auth/dev-login/starting"
  },
  {
    "t": 916,
    "event": "path",
    "path": "/workbench"
  },
  {
    "t": 3341,
    "event": "home-visible"
  }
]
```

## 浏览器日志

- console.error：24；pageerror：0；HTTP ≥400：48；失败请求：0
- console.error 摘要：[log] Manifest fetch from http://127.0.0.1:3103/manifest.webmanifest failed, code 401 | [log] Manifest fetch from http://127.0.0.1:3103/manifest.webmanifest failed, code 401 | [log] Manifest fetch from http://127.0.0.1:3103/manifest.webmanifest failed, code 401 | [log] Manifest fetch from http://127.0.0.1:3103/manifest.webmanifest failed, code 401 | [log] Manifest fetch from http://127.0.0.1:3103/manifest.webmanifest failed, code 401 | [log] Manifest fetch from http://127.0.0.1:3103/manifest.webmanifest failed, code 401 | [log] Manifest fetch from http://127.0.0.1:3103/manifest.webmanifest failed, code 401 | [log] Manifest fetch from http://127.0.0.1:3103/manifest.webmanifest failed, code 401 | [log] Manifest fetch from http://127.0.0.1:3103/manifest.webmanifest failed, code 401 | [log] Manifest fetch from http://127.0.0.1:3103/manifest.webmanifest failed, code 401 | [log] Manifest fetch from http://127.0.0.1:3103/manifest.webmanifest failed, code 401 | [log] Manifest fetch from http://127.0.0.1:3103/manifest.webmanifest failed, code 401 | [log] Manifest fetch from http://127.0.0.1:3103/manifest.webmanifest failed, code 401 | [log] Manifest fetch from http://127.0.0.1:3103/manifest.webmanifest failed, code 401 | [log] Manifest fetch from http://127.0.0.1:3103/manifest.webmanifest failed, code 401 | [log] Manifest fetch from http://127.0.0.1:3103/manifest.webmanifest failed, code 401 | [log] Manifest fetch from http://127.0.0.1:3103/manifest.webmanifest failed, code 401 | [log
- HTTP ≥400 摘要：401 http://127.0.0.1:3103/manifest.webmanifest | 403 http://127.0.0.1:3103/api/remoteConnection/loginUrl | 401 http://127.0.0.1:3103/manifest.webmanifest | 403 http://127.0.0.1:3103/api/remoteConnection/loginUrl | 401 http://127.0.0.1:3103/manifest.webmanifest | 403 http://127.0.0.1:3103/api/remoteConnection/loginUrl | 401 http://127.0.0.1:3103/manifest.webmanifest | 403 http://127.0.0.1:3103/api/remoteConnection/loginUrl | 401 http://127.0.0.1:3103/manifest.webmanifest | 403 http://127.0.0.1:3103/api/remoteConnection/loginUrl | 401 http://127.0.0.1:3103/manifest.webmanifest | 403 http://127.0.0.1:3103/api/remoteConnection/loginUrl | 401 http://127.0.0.1:3103/manifest.webmanifest | 403 http://127.0.0.1:3103/api/remoteConnection/loginUrl | 401 http://127.0.0.1:3103/manifest.webmanifest | 403 http://127.0.0.1:3103/api/remoteConnection/loginUrl | 401 http://127.0.0.1:3103/manifest.webmanifest | 403 http://127.0.0.1:3103/api/remoteConnection/loginUrl | 401 http://127.0.0.1:3103/manifest.webmanifest | 403 http://127.0.0.1:3103/api/remoteConnection/loginUrl | 401 http://127.0.0.1:3103/manifest.webmanifest | 403 http://127.0.0.1:3103/api/remoteConnection/loginUrl | 401 http://127.0.0.1:3103/manifest.webmanifest | 403 http://127.0.0.1:3103/api/remoteConnection/loginUrl | 401 http://127.0.0.1:3103/manifest.webmanifest | 403 http://127.0.0.1:3103/api/remoteConnection/loginUrl | 401 http://127.0.0.1:3103/manifest.webmanifest | 403 http://127.0.0.1:3103/api/remoteConnection/loginUrl | 401 http://127.0.0.1:3103/manifest.webmanifest | 403 http://127.0.0.1:3103/api/remoteConnection/loginUrl | 401 http://127.0.0.1:3103/manifest.webmanifest | 403 http://127.0.0.1:3103/api/remoteConnection/loginUrl | 401 http://127.0.0.1:3103/manifest.webmanifest | 403 http://127.0.0.1:3103/api/remoteConnection/loginUrl | 401 http://127.0.0.1:3103/manifest.webmanifest | 403 http://127.0.0.1:3103/api/remoteConnection/loginUrl | 401 http://127.0.0.1:3103/manifest.webmanifest | 403 http://127.0.0.1:3103

> 本文件由 `agent-ui13.mjs` 生成；浏览器为全新临时 profile（无旧会话），截图均为本轮生成。未重启实例、未改源码、未 commit。
