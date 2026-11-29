# Round4 F04 定向复测（303 版本 · verify4-ui）

- 时间：2026-11-30 04:40–04:42（Asia/Shanghai）
- 实例：`http://127.0.0.1:3103`
- 变更声明：`/workbench/<client-route>` 经会话校验后 **303 → /workbench**；3103 已重启
- 范围：仅 F04（两个深链）；未改源码/数据
- 证据：`screens-ui-retest2/`、`agent-ui-retest2.json`

## 结果：PASS（2/2）

| 深链 | 导航链 | 最终 URL | 壳页面 | 结果 |
| --- | --- | --- | --- | --- |
| `/workbench/ontology/model` | 303 → `/workbench` (200) | `/workbench` | 否 | pass |
| `/workbench/data/catalog` | 303 → `/workbench` (200) | `/workbench` | 否 | pass |

两个深链均在会话校验后 303 到 `/workbench`，浏览器最终 URL 为 `/workbench`，页面完整渲染工作台首页（侧栏平台首页/本体中心/数据中心/AI 中心/应用中心/共享配置、历史会话列表、输入区），**不再出现“选择工作区 / 选择一个工作区开始”聊天壳**，因此无需点击工作区；页面无可点击的壳入口。

## 逐项记录

### F04-ontology

- 请求：`GET /workbench/ontology/model` → **303**，`Location: /workbench`
- 随后：`GET /workbench` → **200**
- 最终 URL：`http://127.0.0.1:3103/workbench`
- 可见文案：`平台首页 | 本体中心 | 数据中心 | AI 中心 | 应用中心 | 共享配置`；历史会话（发布态设备清单及来源说明 2天、查询平台设备台账清单 2天、入库单明细查询与物料编码相关对象排查 28天…）；输入区 `描述你想要构建的内容, / 调用指令, @ 文件或对话`
- 壳检查：`选择一个工作区开始` = false
- 截图：`screens-ui-retest2/R2-f04-model.png`

### F04-catalog

- 请求：`GET /workbench/data/catalog` → **303**，`Location: /workbench`
- 随后：`GET /workbench` → **200**
- 最终 URL：`http://127.0.0.1:3103/workbench`
- 可见文案：同上，工作台首页与侧栏完整；无壳页面
- 壳检查：`选择一个工作区开始` = false
- 截图：`screens-ui-retest2/R2-f04-catalog.png`

## 控制台

- pageerror：0
- console：无新增致命错误（既有 `remoteConnection/loginUrl` 403 噪音不计）

## 备注

- 未执行“点击工作区”，因为 303 后页面已不是壳，页面中没有“选择一个工作区开始”入口；这符合本轮修复预期。
- 直接用 `page.request`（不带浏览器 Cookie）请求两个深链得到 404，这是未鉴权请求的兜底路径，不代表浏览器带会话行为；判定以浏览器导航链 303 → 200 为准。
- 结合上一轮复测：UI-03 / UI-04 / UI-06 已 pass，本轮 F04 通过，round4 四项回归全部闭环。

## 证据

- `screens-ui-retest2/R2-f04-model.png`
- `screens-ui-retest2/R2-f04-catalog.png`
- `agent-ui-retest2.json`
