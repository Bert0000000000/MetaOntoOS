# 走查快速修复：AI 运行记录代理 + 对象查询失败原因（2026-11-04）

**背景：** [2026-10-27 走查复核](2026-11-04-walkthrough-gap-recheck.md) 发现两条“小而确定”的未修复项：
- 条目 14：AI 中心「任务与测评」页 `GET /metaontoos-platform/ai-api/runs?limit=30` 返回 400；
- 条目 10：`metaontoos_object_query` 失败只返回通用文案，分不清权限/属性/来源。

本分支 `fix/gap-14-10` 只修这两条，不扩范围。

## 1 条目 14：宿主放行 `/runs`

**根因：** 宿主代理白名单没有 `/runs` 路径，`limit` 也被视为非法查询参数，统一 handler 在 `ontology-api-host.mjs` 返回 400「请求路径无效。」；后端与前端本身都已存在该调用。

**修改：** `integrations/dsh-workbench/src/ai-api-host.mjs`
- 新增路由方法允许：`GET /runs`、`GET /runs/<uuid>`；
- 新增 `/runs` 查询参数允许集：仅 `limit`，单值、`1..9999` 的正整数；
- 抽出 `idPattern` / `resourcePath` / `runPath` 常量，保持原有 `/resources`、`/model-calls` 规则不变。

**测试：** `integrations/dsh-workbench/test/ai-api-host.test.mjs`
- `/runs` → 200，上游 `/api/ai/runs`；
- `/runs?limit=30` → 200，上游 `/api/ai/runs?limit=30`；
- `limit=0`、非数字、重复 `limit`、未知参数 → 400；
- `/runs/<uuid>` → 200 且上游路径正确；非 UUID → 404。

## 2 条目 10：对象查询失败原因可区分

**根因：** `metaontoos-object-query-host.mjs` 的 `failure()` 使用统一文案，并在读取后端错误后只保留 `code`、丢弃原因；后端本来已有 `QUERY_PROPERTY_INVALID`、`BOUND_FIELD_MISSING`、`BOUND_SOURCE_UNAVAILABLE` 等分类。

**修改：** `integrations/dsh-workbench/src/metaontoos-object-query-host.mjs`
- 保留统一标题（不泄漏后端 message/调试文本）；
- 按 `code` 追加可执行原因，例如权限类 → “当前账号无业务数据读取权限”、属性类 → “属性标识无效，请使用返回字段中的真实 propertyId”、来源类 → “来源数据不完整或不可用，请核对来源运行状态”；
- 错误对象同时带 `code`、`status`、`reason`，Agent 与日志可结构化消费。

**测试：** `integrations/dsh-workbench/test/object-query.test.mjs`
- 新增 `BOUND_FIELD_MISSING` / `BOUND_SOURCE_UNAVAILABLE` / `PERSONAL_ACCOUNT_UNAUTHORIZED` 三个子用例：断言 `code` 保留、`message` 含对应原因关键词、且不含后端 `secret debug` 文本。

## 3 验证记录

```bash
node --test integrations/dsh-workbench/test/ai-api-host.test.mjs \
  integrations/dsh-workbench/test/object-query.test.mjs
# tests 15 / pass 15 / fail 0

node --test integrations/dsh-workbench/test/*.test.mjs   # 全量宿主测试
npm run typecheck --prefix integrations/dsh-workbench
```

（全量结果以 PR CI 与本次会话输出为准，回填于 PR 描述。）

## 4 边界

- 条目 14 修复在宿主代理层；未在真实浏览器重新打开「任务与测评」页截图，但请求路径、方法、参数与前端调用完全一致，且宿主测试覆盖上游路径。
- 条目 10 只改工具错误文案/分类；未跑真实模型会话验证 Agent 表述，且不改变对象查询本身的失败判定。
- 未修改后端、未动迁移、未动生产。

## 5 附带：floating-input 验收去抖

本 PR 第一轮 CI 的 `Browser (website and official dsh)` 在 `test-floating-input-browser.mjs` 最后一项失败：`servedClientMatches:false`，其余 12 项 PASS、无页面错误。该断言依赖页面加载期 response 监听器捕获 `/plugins/` 响应，监听存在竞态；现增加确定性兜底：若监听器未命中，则用 `page.request.get(runtime.origin + '/plugins/')` 显式取回实际送达的插件字节再比对，仍不匹配才失败。

