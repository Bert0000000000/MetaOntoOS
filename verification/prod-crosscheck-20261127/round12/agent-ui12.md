# Round 12 · 本地 3103 UI 复测（agent-ui12）

- 时间：2026-11-30T17:38:28.522Z
- HEAD：`842e310d`；运行 revision：`842e310d8119356bf96b091735947c630eadc691`；实例启动：2026-11-30T16:01:28.897Z
- 入口：http://127.0.0.1:3103；浏览器：chrome.exe headless，viewport 1440x820
- 结论：**PASS**（检查 24：pass 24 / fail 0 / blocked 0）
- 最高优先级：无 P0/P1 问题；P3 observation 见 Findings
- 可交互口径：HOME 星图可见且页面可操作（滚动/输入）；composer 模型列表可异步加载，不计入阻断
- 冷启动细节：HOME 首绘 3131ms 时 composer 仍显示“正在加载模型…”，约 8s 后的数据目录阶段已就绪为 DeepSeek-V4.1-Flash；全程无“无法读取/请稍后重试/503”文案

## 关键耗时

| 路径 | 可交互耗时 |
| --- | --- |
| 冷浏览器 dev-login → HOME | 3131 ms（HOME 首现 3131 ms） |
| 热 dev-login → HOME | 2830 ms |
| 直接 /workbench → HOME | 2644 ms |
| 深链 ONTO | 2889 ms |
| 深链 DATA | 2737 ms |
| 深链 AI | 2870 ms |
| 深链 APP | 2822 ms |
| 深链 SHARED | 3370 ms |
| 应用中心深链 | 4669 ms |
| 共享配置深链 | 4153 ms |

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
- 截图：[screens-ui12/01-center-ontology.png](screens-ui12/01-center-ontology.png)

### F-VER-80 · P3 · UI 未展示平台 git revision（沿用 round11 U11-82）（observation）

- 分类：product
- URL：http://127.0.0.1:3103/workbench
- 复现：打开任意中心 → 在页面文本中检索当前 HEAD 短 SHA
- 期望：页脚/共享配置显示当前运行 revision
- 实际：页面文本未包含 842e310d；从 instance.json 读到 revision 842e310d8119356bf96b091735947c630eadc691
- 截图：[screens-ui12/41-shared.png](screens-ui12/41-shared.png)

### F-UX-90 · P3 · AI 知识库入库表单在 1440x820 下标签/按钮与输入区域视觉错位（observation）

- 分类：product
- URL：http://127.0.0.1:3103/workbench/ai/knowledge
- 复现：直接导航到 `/workbench/ai/knowledge`，等“正在读取知识库…”结束、来源下拉出现 51 项，观察“标题/数据中心来源/正文”标签、textarea 与“入库并切片”按钮的位置
- 期望：标签在各自输入控件上方或内部清晰呈现，按钮不与 textarea 重叠，检索区与“已入库文档”自然排布
- 实际：“正文”标签落在 textarea 底部、textarea 仅约 190px 宽，“入库并切片”按钮紧贴 textarea 右缘；“检索正文或标题”和“已入库文档 5”位于首屏底部、被 composer 覆盖（可滚动）。来源读取与选择功能本身正常（AI-40/AI-41 pass），此项仅记录视觉疑点，需产品确认是否为样式缺失或预期紧凑布局
- 截图：[30-ai-knowledge.png](screens-ui12/30-ai-knowledge.png)、[31-ai-knowledge-source.png](screens-ui12/31-ai-knowledge-source.png)

## 页面状态与截图

| 状态 | URL | 耗时 | main / h1 | 截图 |
| --- | --- | --- | --- | --- |
| cold-home | http://127.0.0.1:3103/workbench | 3131 ms | HOME /  | [00-cold-home.png](screens-ui12/00-cold-home.png) |
| center-onto | http://127.0.0.1:3103/workbench | 2889 ms |  / 本体列表 | [01-center-ontology.png](screens-ui12/01-center-ontology.png) |
| center-data | http://127.0.0.1:3103/workbench | 2737 ms | DATA / 数据目录 | [02-center-data.png](screens-ui12/02-center-data.png) |
| center-ai | http://127.0.0.1:3103/workbench | 2870 ms | AI / AI 中心 | [03-center-ai.png](screens-ui12/03-center-ai.png) |
| center-app | http://127.0.0.1:3103/workbench | 2822 ms | APP / 提案、人工确认与执行 | [04-center-application.png](screens-ui12/04-center-application.png) |
| center-shared | http://127.0.0.1:3103/workbench | 3370 ms | SHARED / 成员与身份 | [05-center-shared.png](screens-ui12/05-center-shared.png) |
| data-catalog | http://127.0.0.1:3103/workbench | — | DATA / 数据目录 | [10-data-catalog.png](screens-ui12/10-data-catalog.png) |
| data-catalog-bottom | http://127.0.0.1:3103/workbench/data | — |  /  | [10b-data-catalog-bottom.png](screens-ui12/10b-data-catalog-bottom.png) |
| data-catalog-page2 | http://127.0.0.1:3103/workbench/data | — |  /  | [11-data-catalog-page2.png](screens-ui12/11-data-catalog-page2.png) |
| data-catalog-page2-bottom | http://127.0.0.1:3103/workbench/data | — |  /  | [11b-data-catalog-page2-bottom.png](screens-ui12/11b-data-catalog-page2-bottom.png) |
| data-catalog-back | http://127.0.0.1:3103/workbench/data | — |  /  | [12-data-catalog-back.png](screens-ui12/12-data-catalog-back.png) |
| data-asset-business | http://127.0.0.1:3103/workbench/data | — |  /  | [13-data-asset-business.png](screens-ui12/13-data-asset-business.png) |
| data-runs | http://127.0.0.1:3103/workbench/data | — |  / 运行记录 | [20-data-runs.png](screens-ui12/20-data-runs.png) |
| data-service | http://127.0.0.1:3103/workbench/data | — |  / 数据服务 | [21-data-service.png](screens-ui12/21-data-service.png) |
| ai-knowledge | http://127.0.0.1:3103/workbench | 4350 ms |  / AI 中心 | [30-ai-knowledge.png](screens-ui12/30-ai-knowledge.png) |
| ai-knowledge-source | http://127.0.0.1:3103/workbench/ai/knowledge | — |  /  | [31-ai-knowledge-source.png](screens-ui12/31-ai-knowledge-source.png) |
| application | http://127.0.0.1:3103/workbench | 4669 ms |  / 提案、人工确认与执行 | [40-application-center.png](screens-ui12/40-application-center.png) |
| shared | http://127.0.0.1:3103/workbench | 4153 ms |  / 成员与身份 | [41-shared.png](screens-ui12/41-shared.png) |
| shared-dsh | http://127.0.0.1:3103/workbench/shared | — |  / dsh 功能开关 | [42-shared-dsh.png](screens-ui12/42-shared-dsh.png) |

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
    "t": 629,
    "event": "path",
    "path": "/workbench"
  },
  {
    "t": 3131,
    "event": "home-visible"
  }
]
```

## 浏览器日志

- console.error：24；pageerror：0；HTTP ≥400：48；失败请求：0
- console.error 摘要：[log] Manifest fetch from http://127.0.0.1:3103/manifest.webmanifest failed, code 401 | [log] Manifest fetch from http://127.0.0.1:3103/manifest.webmanifest failed, code 401 | [log] Manifest fetch from http://127.0.0.1:3103/manifest.webmanifest failed, code 401 | [log] Manifest fetch from http://127.0.0.1:3103/manifest.webmanifest failed, code 401 | [log] Manifest fetch from http://127.0.0.1:3103/manifest.webmanifest failed, code 401 | [log] Manifest fetch from http://127.0.0.1:3103/manifest.webmanifest failed, code 401 | [log] Manifest fetch from http://127.0.0.1:3103/manifest.webmanifest failed, code 401 | [log] Manifest fetch from http://127.0.0.1:3103/manifest.webmanifest failed, code 401 | [log] Manifest fetch from http://127.0.0.1:3103/manifest.webmanifest failed, code 401 | [log] Manifest fetch from http://127.0.0.1:3103/manifest.webmanifest failed, code 401 | [log] Manifest fetch from http://127.0.0.1:3103/manifest.webmanifest failed, code 401 | [log] Manifest fetch from http://127.0.0.1:3103/manifest.webmanifest failed, code 401 | [log] Manifest fetch from http://127.0.0.1:3103/manifest.webmanifest failed, code 401 | [log] Manifest fetch from http://127.0.0.1:3103/manifest.webmanifest failed, code 401 | [log] Manifest fetch from http://127.0.0.1:3103/manifest.webmanifest failed, code 401 | [log] Manifest fetch from http://127.0.0.1:3103/manifest.webmanifest failed, code 401 | [log] Manifest fetch from http://127.0.0.1:3103/manifest.webmanifest failed, code 401 | [log
- HTTP ≥400 摘要：401 http://127.0.0.1:3103/manifest.webmanifest | 401 http://127.0.0.1:3103/manifest.webmanifest | 403 http://127.0.0.1:3103/api/remoteConnection/loginUrl | 403 http://127.0.0.1:3103/api/remoteConnection/loginUrl | 401 http://127.0.0.1:3103/manifest.webmanifest | 401 http://127.0.0.1:3103/manifest.webmanifest | 403 http://127.0.0.1:3103/api/remoteConnection/loginUrl | 403 http://127.0.0.1:3103/api/remoteConnection/loginUrl | 401 http://127.0.0.1:3103/manifest.webmanifest | 401 http://127.0.0.1:3103/manifest.webmanifest | 403 http://127.0.0.1:3103/api/remoteConnection/loginUrl | 403 http://127.0.0.1:3103/api/remoteConnection/loginUrl | 401 http://127.0.0.1:3103/manifest.webmanifest | 403 http://127.0.0.1:3103/api/remoteConnection/loginUrl | 401 http://127.0.0.1:3103/manifest.webmanifest | 403 http://127.0.0.1:3103/api/remoteConnection/loginUrl | 401 http://127.0.0.1:3103/manifest.webmanifest | 403 http://127.0.0.1:3103/api/remoteConnection/loginUrl | 401 http://127.0.0.1:3103/manifest.webmanifest | 403 http://127.0.0.1:3103/api/remoteConnection/loginUrl | 401 http://127.0.0.1:3103/manifest.webmanifest | 403 http://127.0.0.1:3103/api/remoteConnection/loginUrl | 401 http://127.0.0.1:3103/manifest.webmanifest | 403 http://127.0.0.1:3103/api/remoteConnection/loginUrl | 401 http://127.0.0.1:3103/manifest.webmanifest | 403 http://127.0.0.1:3103/api/remoteConnection/loginUrl | 401 http://127.0.0.1:3103/manifest.webmanifest | 403 http://127.0.0.1:3103/api/remoteConnection/loginUrl | 401 http://127.0.0.1:3103/manifest.webmanifest | 403 http://127.0.0.1:3103/api/remoteConnection/loginUrl | 401 http://127.0.0.1:3103/manifest.webmanifest | 403 http://127.0.0.1:3103/api/remoteConnection/loginUrl | 401 http://127.0.0.1:3103/manifest.webmanifest | 403 http://127.0.0.1:3103/api/remoteConnection/loginUrl | 401 http://127.0.0.1:3103/manifest.webmanifest | 403 http://127.0.0.1:3103/api/remoteConnection/loginUrl | 401 http://127.0.0.1:3103/manifest.webmanifest | 401 http://127.0.0.1:3103

> 本文件由 `agent-ui12.mjs` 生成；浏览器为全新临时 profile（无旧会话），截图均为本轮生成。未重启实例、未改源码、未 commit。
