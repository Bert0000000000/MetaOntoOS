# Round8：修复后三路回归与 composer 安全区收口

日期：2026-11-30
基线：`1299f5da`（代码修复 `0a447607`）

## 背景

Round7 修复了 `/workbench` 根路由与 DATA/AI 底部被聊天浮层遮挡的问题，三路复测后仍有 P3 观察项：应用中心、共享配置内容也能滚到 composer 下方。Round8 用三个独立 agent 做修复后回归，并把安全区扩展到 APP/SHARED。

## 结果

- API：39 检查，37 pass / 0 fail / 2 blocked；阻塞是运行版本标签与 UI bundle 的交叉验证限制。
- UI：27/27 pass；P3 增量 7/7。
- 跨中心：16 条，14 pass / 1 blocked / 1 expectation-only fail。
- 唯一 fail 是伪造 `x-metaontoos-account-match` 返回 409 而非测试期望的 422；网关在 account binding 处拒绝，语义正确，登记为测试期望问题，不作为产品缺陷。
- 度量 metadata 因无已发布 fixture 阻塞，不伪造数据。

## 修复

`integrations/dsh-workbench/src/client.mjs` 的 composer 安全区从 DATA/AI 扩展到 APP/SHARED，避免中心页最后一行/按钮落入浮层。

## 验证

- host typecheck 0 error。
- 浏览器增量：应用中心 gap 542、共享配置 gap 262、数据中心 gap 218、AI 知识库 gap 252；根路径仍 HOME。
- 三路产物：`verification/prod-crosscheck-20261127/round8/`。

## 边界

生产仍受 #91/#83/#94 阻断；CI #105 仍为账户计费 0-step。未部署、未写生产。
