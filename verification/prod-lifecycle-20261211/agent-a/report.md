# A 路验收报告 · 本体建模与发布主流程

**结论：29/29 PASS，0 FAIL；3 条用户体验缺陷（均 minor/nit，不阻断发布）**

- runId：`20261211-214052`
- 验收类型：`ot-accept-20261211214052-a` / 验收工单-20261211-214052
- 版本：1.0（rev 5，已发布/非生效）→ 1.1（rev 3，已发布/**生效**）
- 环境：https://192.144.136.178 （腾讯云线上，自签证书）

## PASS / FAIL 清单

| # | 步骤 | 期望 | 实际 | 结论 |
| --- | --- | --- | --- | --- |
| 1 | login | 登录成功进入工作台 | 成功，用时 544ms，落到 https://192.144.136.178/workbench | PASS |
| 2 | step1 登录后读取本体列表 | 页面真实列出对象类型与版本 | summary=""; rows=0; typeRows=1; 演示类型可见=true | PASS |
| 3 | step2a 点击「新建 / 编辑本体」 | 出现新建本体对话框 | {"found":true} | PASS |
| 4 | step2b 创建对象类型草稿 | 草稿创建并进入工作台，展示标识 ot-accept-20261211214052-a | 已进入工作台；引导="已创建对象类型草稿  请添加属性后保存并发布。对象类型「验收工单-20261211-214052」的标识就是本体标识 ot-accept-20261211214052-a；发布后成为该类型的当前生效版本。"；摘要="本体版本 1.0 · 草稿 · 未保存" | PASS |
| 5 | step3 新增属性 工单编号 | 属性 workOrderNo 以 文本 类型保存 | 已保存（类型下拉=文本） | PASS |
| 6 | step3 新增属性 计划工时 | 属性 plannedHours 以 数值 类型保存 | 已保存（类型下拉=数值） | PASS |
| 7 | step3 新增属性 开工日期 | 属性 startDate 以 日期 类型保存 | 已保存（类型下拉=日期） | PASS |
| 8 | step3d 三个属性可见 | 属性表出现 3 行 | 表内 3 行 | PASS |
| 9 | step3e 保存草稿 | 提示已保存并显示内核修订 | 本体版本 1.0 · 草稿 · 已保存 · 内核修订 4 定义摘要 | PASS |
| 10 | step3f 发布校验 | 校验通过且无阻塞问题 | 校验通过  绑定修订 4，修改任一输入后须重新保存与校验。 | PASS |
| 11 | step4 发布 1.0 | 页面显示已发布并成为生效版本 | 本体版本 1.0 · 已发布 · 只读 · 内核修订 5 定义摘要 | PASS |
| 12 | step5a 内核目录包含新类型 | /models 出现 ot-accept-20261211214052-a | status=200, 包含=true | PASS |
| 13 | 会话复用 | 已登录会话直接进入工作台 | 无需重新登录 | PASS |
| 14 | resume 从本体列表打开已发布类型 | 点开 ot-accept-20261211214052-a 进入工作台 | 已打开 | PASS |
| 15 | step6-入口 本体版本页的「新版本标识」 | 可在该页填入 1.1 | {"found":true,"value":"1.1"} | PASS |
| 16 | step6a 创建 1.1 版本草稿 | 编辑器切到 1.1 草稿，1.0 内容被复制 | 本体版本 1.1 · 草稿 · 未保存 | PASS |
| 17 | step6c 1.1 新增第四个属性 | 属性表 3 → 4 行 | 表内 4 行 | PASS |
| 18 | step6d 保存 1.1 草稿 | 显示已保存与内核修订 | 本体版本 1.1 · 草稿 · 已保存 · 内核修订 2 定义摘要 | PASS |
| 19 | step6e 1.1 发布校验 | 校验通过 | 校验通过  绑定修订 2，修改任一输入后须重新保存与校验。 | PASS |
| 20 | step6f 发布 1.1 | 1.1 发布成功并成为生效版本 | 本体版本 1.1 · 已发布 · 只读 · 内核修订 3 定义摘要 | PASS |
| 21 | step7a 页面版本目录同时列出 1.0 与 1.1 | 两个版本都在页面上可见 | 含1.0=true, 含1.1=true | PASS |
| 22 | step8 发布后回到本体列表 | 列表出现该类型且版本号可读 | typeRows=["ot-accept-20261211214052-a版本 1.1 · 内核修订 3ot-accept-20261211214052-a","ot-demo-0001版本 1.0 · 内核修订 2ot-demo-0001"] | PASS |
| 23 | 复核R1 内核目录列出两个版本 | /models 返回该类型 1.0 与 1.1 | status=200; 版本=[{"version":"1.0","status":"published","active":false,"revision":5},{"version":"1.1","status":"published","active":true,"revision":3}] | PASS |
| 24 | 复核R2 生效版本唯一且为 1.1 | 1.1 active=true，1.0 active=false | 1.0:active=false, 1.1:active=true | PASS |
| 25 | 复核R3 按 typeId 读生效版本 | 200 且 version=1.1 | status=200; version=1.1 | PASS |
| 26 | 复核R4 工作区级 /models/active 无模型属预期 | 线上不存在工作区级 active 模型时返回 404 且不臆造数据 | status=404; message="当前工作区没有可读取的已发布 active 模型。" | PASS |
| 27 | 复核R5 1.0 有 3 个属性且含数值/日期 | 1.0 = workOrderNo(string), plannedHours(number), startDate(date) | 1.0 属性=["workOrderNo","plannedHours","startDate"] | PASS |
| 28 | 复核R6 1.1 完整继承 1.0 并新增一属性 | 1.1 含 1.0 全部 3 个 + actualHours | 1.1 属性=["workOrderNo:string","plannedHours:number","startDate:date","actualHours:number"] | PASS |
| 29 | 复核R7 页面版本目录对两个版本给出可读状态 | 1.0=已发布，1.1=已发布·当前版本 | 版本 1.1 · 已发布 · 只读 · 内核修订 3 \| 版本 1.0 · 内核修订 5 \| 版本 1.1 · 内核修订 3 \|\| 已发布 · 只读 · 内核修订 3 \| 已发布 \| 已发布 · 当前版本 | PASS |

## 缺陷

1. **minor**｜同一屏状态自相矛盾：页头写「已发布·只读」，左下对象树仍标「未发布草稿」
   - 现象：打开已发布的 ot-accept-20261211214052-a 1.0 时，编辑器摘要为「本体版本 1.0 · 已发布 · 只读 · 内核修订 5 定义摘要」，而左下对象树中同名对象下方标签显示「未发布草稿」。普通用户会直接怀疑“到底发布了没”。两者其实指不同层（类型版本发布 vs 对象级发布），但页面没有任何说明或区分。
   - 复现：1) 本体列表 → 点开已发布的类型；2) 看页头「本体版本 1.0 · 已发布 · 只读」；3) 看左下对象树同名对象下方的灰色标签。
2. **minor**｜发布 1.0 后顶栏「新建本体版本草稿」置灰，建 1.1 的可用入口藏在「本体版本」页
   - 现象：发布成功后编辑器进入只读，顶栏「新建本体版本草稿」「保存草稿」「发布校验」「发布本体版本」全部 disabled，点不动且没有说明原因。真正可用的入口是左侧导航「本体版本」页的「新版本标识」+「复制到新版本」。第一次发布的用户会以为无法继续建版本。
   - 复现：1) 发布任意类型 1.0；2) 观察顶栏「新建本体版本草稿」为禁用态；3) 点击无反应、无提示；4) 需自行发现要切到「本体版本」页。
3. **minor**｜「本体列表」只显示技术标识，不显示业务名称，同一标识还重复出现两次
   - 现象：后端 /models 对每个版本都返回了 objectTypeName（本次实测为「验收工单-20261211-214052」与「演示设备台账」），但列表行实际渲染为「ot-accept-20261211214052-a版本 1.1 · 内核修订 3ot-accept-20261211214052-a」——粗体是标识、末尾小字又是同一标识，业务名称一次都没出现。普通业务用户只能看到 ot-xxx 技术串，无法凭业务名辨认本体；建库时填的中文名称在这个最常用的入口等于白填。
   - 复现：1) 登录 → 本体中心；2) 观察「本体列表」两行；3) 对比 GET /metaontoos-platform/ontology-kernel-api/models 返回的 objectTypeName 字段。

## 初测断言纠正（非产品问题）

1. step6b 1.1 复制了 1.0 的属性 → 初测「表内 0 行」；原因：读属性表过早：切到「本体目录」后表格尚未渲染就读行数，得到 0 行；稍后同一表格显示 4 行，且 /models 返回的 1.1 定义含 1.0 全部 3 个属性。
2. step7b 内核目录返回两个版本 → 初测「接口版本=无」；原因：查询参数越界：pageSize=200 被后端以 400「本体数据查询参数无效。」拒绝；改用 pageSize=50 后返回两个版本。
3. step7c 生效版本与页面一致 → 初测「active={"message":"当前工作区没有可读取的已发布 active 模型。"}」；原因：误用工作区级接口：/models/active 在没有工作区级模型时按设计返回 404；按类型读取应使用 /models/active?typeId=<id>（200）。

## 截图

- `screens/30-login-filled.png`
- `screens/20-baseline-list.png`
- `screens/21-create-dialog.png`
- `screens/22-type-draft-created.png`
- `screens/40-property-modal-workOrderNo.png`
- `screens/40-property-modal-plannedHours.png`
- `screens/40-property-modal-startDate.png`
- `screens/41-three-properties.png`
- `screens/42-publish-check.png`
- `screens/43-publish-confirm.png`
- `screens/44-published-1.0.png`
- `screens/45-no-version-dialog.png`
- `screens/44b-opened-published-1.0.png`
- `screens/45-version-page.png`
- `screens/47-version-1.1-draft.png`
- `screens/48-version-1.1-copied-properties.png`
- `screens/46-property-modal-1.1.png`
- `screens/49-version-1.1-check.png`
- `screens/50-publish-1.1-confirm.png`
- `screens/51-published-1.1.png`
- `screens/52-version-directory.png`
- `screens/53-final-list.png`
- `screens/60-verify-landing.png`
- `screens/61-verify-version-directory.png`
- `screens/00-login-page.png`
- `screens/10-unauth-root.png`
- `screens/11-unauth-website.png`
- `screens/12-unauth-login-page.png`
- `screens/13-unauth-workbench.png`