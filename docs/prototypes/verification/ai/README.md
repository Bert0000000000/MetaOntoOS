# AI 中心原型验证

日期：2026-10-15。用户确认按智能资源主线完成原型，并追加数字员工配置及 dsh 启用 AgentTeam 后从 AI 中心读取资源的要求。当前交互原型已完成，范围核验 49/49，待用户体验反馈。

[原型页面](../../ai-center.html) · [设计](../../ai/design.md) · [49 项逐项覆盖](../../ai/coverage.md) · [当前完整浏览器报告](browser-report.json)

## 当前结果

| 实际检查 | 结果 | 证据 |
| --- | --- | --- |
| 资源状态、团队任务评测及真实种子联合检查 | 107/107，exit 0：59 资源、44 运行、4 集成 | [完整输出](state-test-output.txt)、[资源报告](resources-report.md)、[运行报告](runtime-report.md) |
| AI 独立浏览器路径 | 26/26，exit 0：P01–P14 与 E01–E12 | [完整报告](browser-report.json)、[脚本](../../tests/ai-browser.cjs) |
| 直接涉及的其他中心与嵌入回归 | 5/5，exit 0 | [独立回归报告](regression/report.json) |
| dsh 五中心导航和表单缓存归属 | 3/3，exit 0 | [导航测试](../../../../integrations/dsh-workbench/test/navigation.test.mjs)、[输出](navigation-test-output.txt) |
| 独立定向代码复核 | 无阻断项，已修复全部确认问题 | [复核记录](review.md) |

浏览器页面、控制台及资源错误、外部请求均为 0。26 组 AI 验证运行前后 21 个源码指纹一致；回归运行前后 9 个资产指纹一致。当前报告与源码的独立比对见 [最终指纹核对](final-evidence.json)。桌面 1536×1000、手机 390×844、短屏 768×480 及 dsh 嵌入均实际操作。每项检查使用临时本地端口与独立浏览器 context，不读取用户浏览器状态。

## 可以体验的内容

- 智能资源包含知识库、方法、SKILL、内外部模型、MCP、外部 Agent 服务、dsh 适配和数字员工；目录提供搜索、筛选、分页、维护、试用、发布版本及依赖删除保护。
- 知识资料管理目录、标签、接入方式、原文、来源版本和时效；索引序号独立，检索返回出处、片段及已发布语义差异候选。过期或无授权的原文不能通过历史版本继续检索。
- 数字员工入口与资源目录使用同一记录；团队引用明确员工版本及分工。装载回执逐成员显示模型、知识、方法、工具、SKILL 摘要、内容、定位与宿主关联，失败成员不显示为已启动。
- 智能任务支持依赖领取、成员消息、等待补充、中断恢复、失败新尝试、汇总和结果核对；业务委托与业务完成状态独立。
- 评测维护样本、来源、参考和规则；报告保留六个分项、评分性质、资源快照和比较条件。无参考样本保持待核对，条件不同不作严格分数比较。
- 保存失败保留输入，多标签修改阻止旧输入覆盖并允许重新读取核对，损坏状态显式恢复只影响 AI 示例；嵌入刷新保留动态表单行与未保存的引用选择。

## 路径与实际边界

P01–P12 分别覆盖资源目录、知识、方法、SKILL、模型、MCP、外部 Agent、dsh、员工、团队、任务和评测。P13 检查小屏、键盘、保护和刷新；P14 检查来源失败、正常重试、配置未应用、内容装载失败及部分成员失败。

E01–E12 补充新建与启停删除、真实 Storage 写异常、多标签冲突、损坏恢复、只读及空目录、MCP 固定版本采用、索引与资料过期、任务异常与新尝试、全部 11 条 AI 嵌入路由及旧入口迁移、团队损坏数据、动态表单恢复和四中心导航。

状态测试提供各类型缺失输入、版本不存在、权限或工具撤销、源失效、兼容性、依赖及快照的额外行为依据；49 个编号对应已制作的前端模拟功能范围，不能据此认定企业后端、授权、dsh 协议或正式产品集成完成。

全部模型调用、索引检索、MCP、外部服务、dsh 读取 / 成员装载及模型评分是固定前端模拟；仅本地规则判断与存储读回真实执行。没有联网调用、真实文件上传、凭据录入或能力包代码执行。相关耗时与用量带模拟标识，智能完成不推定业务成功。

宿主源码 AI 入口现指向 `ai-center.html?embed=dsh&center=AI&page=AI-05`，其他中心和旧 AI 深链接可到达新页面。没有重启 3099 / 3101 / 8770、替换现有 dsh 运行包、变更会话或数据库。当前可用独立预览为 `http://127.0.0.1:8770/ai-center.html`；实际 dsh 从此处消费配置仍需后续实现及单独验收。

## 截图

[桌面资源目录](desktop-resources.png) · [数字员工](desktop-employees.png) · [团队读取与装载](desktop-team-load.png) · [部分成员失败](partial-team-load.png) · [知识出处](knowledge-citations.png) · [任务产出](task-outputs.png) · [评测比较](evaluation-comparison.png) · [390px 页面](mobile-employee.png) · [短屏编辑](short-screen-form.png)

## 可复跑命令

```powershell
node --test docs/prototypes/tests/ai-state.test.cjs docs/prototypes/tests/ai-runtime.test.cjs docs/prototypes/tests/ai-integration.test.cjs
node docs/prototypes/tests/ai-browser.cjs
node --test integrations/dsh-workbench/test/navigation.test.mjs
$env:DSH_EMBED_TEST_FILTER='standalone keeps|embedded ontology hides|AI and shared|application routes|data routes'
$env:DSH_EMBED_OUTPUT_DIR=(Join-Path (Get-Location) 'docs/prototypes/verification/ai/regression')
node docs/prototypes/tests/dsh-embed-browser.cjs
```

浏览器脚本采用本机已配置的 Playwright 包。`progress/` 为构建期间定向检查，不代替本目录当前完整报告；UI 自查数量不与主验收路径重复相加。工作保留在本地，未提交或发布。
