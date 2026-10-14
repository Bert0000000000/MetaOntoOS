# 本体整合工作台：本轮验证记录

日期：2026-10-14。整合原型已展示待反馈；45/45 功能为页面与关键路径范围核验，用户确认仍为 0/47。

本轮实际结果：43/43 本体状态测试、26/26 语义状态测试、40/40 浏览器验收路径通过，0 失败/跳过。控制台、页面、资源错误与外部请求均为 0；浏览器报告运行前后源文件一致。桌面 1536×1080 与手机 390×844 的工作页及嵌套表单没有页面横向溢出。

[完整浏览器报告](report.json) · [45 个功能点覆盖](../../ontology/workbench-coverage.md) · [原型状态](../../status.md) · [首轮历史证据](../README.md)

所有数据、身份、能力引用、AI 候选、查询和发布均为本地示例或模拟。检查验证前端定义管理与展示，不代表真实事实存取、权限、能力实施、运行任务迁移或云端部署完成。除语义独立发布外，组合发布、删除依赖与兼容处理仍为本轮可评审方案。

## 可以连续体验的路径

1. 选择对象，创建/修改属性、语义、关系、动作、流程、绑定、规则、识别和取值定义；在图谱与对象页查看同一草稿。
2. 删除定义，查看当前及已发布语义历史依赖；无依赖时模拟删除，保留快照与来源事实。
3. 输入业务知识与资料依据，修订候选及核对说明，再明确采用到草稿；候选不自动生效。
4. 查询固定对象记录，核对各源原值、采用值、时间、维护位置及同一消费者契约；来源失效时保留例外。修订例外结论并查看历次依据。
5. 核对说明、依据、范围、安排与模型依赖后发布；比较旧新定义，查看记录/分析/任务的固定影响样本与迁移建议，还原仅形成草稿。

## 浏览器证据编号

| 编号 | 本轮实际验收路径 | 结果 |
| --- | --- | --- |
| C01 | five centers, six ontology pages and same-object tabs stay connected | 通过 |
| C02 | object and property CRUD preserves model history and synchronizes graph nodes | 通过 |
| C03 | existing property edits preserve seeded type and linked semantic versions | 通过 |
| C04 | untouched definition editors close without a false unsaved warning | 通过 |
| C05 | relations CRUD synchronizes graph edges and supports keyboard selection | 通过 |
| C06 | graph search and selected property labels follow edits from object details | 通过 |
| C07 | action parameters and flow steps support create edit reorder delete with shared references | 通过 |
| C08 | action parameter constraints and seven result meanings are explanatory only | 通过 |
| C09 | flow graph connections follow next-step references and nodes open editing | 通过 |
| C10 | source binding mapping CRUD keeps actual source records unchanged | 通过 |
| C11 | binding owner and source selectors update property and entity choices | 通过 |
| C12 | value source ordering persists after reopening its editor | 通过 |
| C13 | rule identity and value definitions support CRUD within the current object | 通过 |
| C14 | rule conflicts and dependency cycles block release then clear after user correction | 通过 |
| C15 | object semantic independent publication and explicit reference update remain separate | 通过 |
| C16 | new semantic CRUD and specialized meaning editors remain linked to object workbench | 通过 |
| C17 | six semantic editors preserve independent history and validate specialized settings | 通过 |
| C18 | semantic source and all three mapping types support editing and release blocking | 通过 |
| C19 | data preview retains raw sources and published query meaning despite draft edits | 通过 |
| C20 | exception revisions retain value evidence history and restore unavailable source scenario | 通过 |
| C21 | unavailable authority keeps raw values and three consumer contracts stay identical | 通过 |
| C22 | record lookup distinguishes query absence from independent instance samples and identity grouping | 通过 |
| C23 | model check publish comparison and restore preserve prior snapshots and source facts | 通过 |
| C24 | release arrangement is checked before publication and retirement records only impacts | 通过 |
| C25 | release basis changes invalidate review before the changed basis is published | 通过 |
| C26 | blank release note basis or arrangement blocks checking until each field is restored | 通过 |
| C27 | retirement impact links actual sample records analyses and tasks to their proper historical versions | 通过 |
| C28 | changed release notes invalidate the previous model check | 通过 |
| C29 | model comparison displays deep property changes with concrete before and after values | 通过 |
| C30 | model comparison detects action parameter order without field edits | 通过 |
| C31 | definition deletion reports object action and source binding dependencies | 通过 |
| C32 | referenced property deletion retains property and gives dependency evidence | 通过 |
| C33 | all four natural language candidate kinds require explicit apply or reject before draft change | 通过 |
| C34 | candidate failure resource context and editable clarification remain separate from model application | 通过 |
| C35 | viewer and no-publish roles prevent edits or publication while retaining browsing | 通过 |
| C36 | empty loading failure and simulated save failure remain recoverable | 通过 |
| C37 | unsaved editor exit supports continue discard save and subsequent navigation | 通过 |
| C38 | local refresh retains edits and storage failure warns without overwriting old prototype state | 通过 |
| C39 | desktop object workbench graph screenshots and keyboard modal focus | 通过 |
| C40 | mobile pages object tabs and nested definition forms have no page overflow | 通过 |

## 重现与截图

从仓库目录运行：

```powershell
node --test docs/prototypes/tests/ontology-state.test.cjs docs/prototypes/tests/semantic-state.test.cjs
node docs/prototypes/tests/ontology-workbench-browser.cjs
```

浏览器脚本使用现有 Node Playwright 和临时本机服务，结束后关闭自身测试资源。不会停止用户预览服务、访问外部系统或修改旧语义原型存储。

[桌面对象工作台](desktop.png) · [本体图谱](graph.png) · [手机布局](mobile.png) · [动作契约说明](action-contract.png) · [迁移影响说明](migration.png)

首轮与中间 34 路径证据分别保留在上级历史目录及 [round-34](round-34/report.json)，不覆盖为新版本的完成证明。
