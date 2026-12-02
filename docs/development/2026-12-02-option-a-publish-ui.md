# Option A 发布入口语义与 viewer 入口修复（2026-12-02）

| 项 | 内容 |
| --- | --- |
| 范围 | option-a-demo worktree 前端：发布工具栏/弹窗语义、发布页 issue 文案、viewer 数据写入口 |
| 依据 | Pixel 视觉评审 §10、Prism dress v3 P1、Chief 批 1.6 |
| 边界 | 只改前端/测试；不改后端、seed；不提交、不 push；不碰主工作树/3103/生产 |

## 1 发布入口语义

文件：`OntologyWorkbenchEditor.tsx`、`ReleasesPage.tsx`、`model-workspace.css`

- 对象目录工具栏：`上传文档识别` 降为 outline；对象发布升为唯一 primary，文案 `发布「物料」对象版本 v1.1`；`发布校验` 改 `校验当前草稿`；移除工具栏里的整模型发布按钮。
- 整模型发布降级到「版本与发布」页脚：`发布整模型 v1.1 · 7 个对象`，outline；说明「不生成对象 release；对象 release 回对象目录；数据服务保持显式 pin」。
- 对象发布弹窗：标题 `发布「物料」对象版本`；说明改为「本次只产生该对象的对象级正式版本，合入新的整模型快照，其他对象定义不变」；补影响面三条（数据面 release、整模型快照、数据服务 pin）。
- 整模型确认弹窗：标题/按钮 `确认发布整模型`；说明「不会生成各对象 release，数据服务不自动升级」。
- 发布页 issue 列表改用 `modelIssue(code)（CODE）`，与工作台一致，不再只显示裸 code。

## 2 viewer 写入口

文件：`client.tsx`、`DataCenterPage.tsx`、`DataPage.tsx`

- `PlatformData` 沿用 demo 只读身份名单，向 `DataCenterPage` 传 `readOnly`。
- 只读时隐藏：顶部「添加数据」、数据目录「上传与登记」、行/空态「关联业务对象」「重新关联」「关联业务对象并检查」。保留数据目录、查看内容、只读导航。
- 服务端直连仍由权限判定拦截；UI 隐藏不是唯一防线（Sentinel 双验）。

## 3 验证

```text
npm run typecheck --prefix integrations/dsh-workbench        # 0 error
node --test frontend/packages/workbench/tests/*.test.mjs     # 774 pass
```

新增 `option-a-publish-ui.test.mjs`：
1. DataPage `readOnly` 隐藏上传与关联入口，保留刷新；
2. DataCenterPage `readOnly` 隐藏「添加数据」，保留导航；
3. ReleasesPage issue 显示「中文（CODE）」。

更新 `model-workspace-editor/components` 的发布测试到新标签与页脚路径。

3107 实拍：
- `03-publish-toolbar.jpg`：对象目录只有一个 primary（发布「物料」对象版本），校验按钮改名；
- `04-whole-model-footer.jpg`：整模型发布在版本页页脚，outline；
- `05-viewer-data-center.jpg`：客户访客数据目录无「添加数据」「上传与登记」，行操作只剩查看内容。

## 4 运维发现（需 Harbor/Prism 处理）

`D:/Hermes/Runtime/MetaOntoOS/demo-option-a/seed/identity-credentials.json` 的 viewer 口令登录返回 401；改用旧 `D:/Hermes/Runtime/MetaOntoOS/demo/seed/identity-credentials.json` 才能登录成功。说明 option-a 运行根的 seed 凭据与账号库不一致，reset/seed 时可能静默使用旧根配置；建议按 Vector 的提醒改为从 `demo/demo.json` 解析或强制 `--config`，并校正 `demo-option-a/seed` 文件。
