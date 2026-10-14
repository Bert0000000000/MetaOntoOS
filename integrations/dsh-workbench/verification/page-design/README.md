# 平台子页面设计一致性验收

日期：2026-10-14。用户确认保留当前 React 官网青蓝与灰阶设计，其他平台页面继承相同基准。

## 本次补齐

共享主题适配覆盖模块自身声明的颜色变量；本体树小圆点、层级说明、辅助图标、列表分隔线、流程计数、图谱悬停、按钮阴影与评审卡片统一消费语义色。原生复选框也使用共享强调色。页面结构和业务数据保持原有行为。

## 实际检查

| 范围 | 每种外观的页面状态数量 |
| --- | ---: |
| 本体中心：六模块、对象九页签、图谱悬停 | 16 |
| 数据中心：五导航、资产六页签 | 11 |
| 应用中心：目录与应用内页面、页面设计 | 13 |
| AI 中心：现有模块页面 | 11 |
| 共享配置：现有模块页面 | 7 |
| 合计 | 58 |

每个状态核对宿主主题同步、唯一主题样式、主操作颜色和可见卡片表面；本体层级说明与选中小圆点额外核对实际颜色，图谱核对悬停反馈。数据资产编辑和应用创建表单分别打开、检查表面并关闭，不保存业务内容。

- 正在运行的 `3101` 平台：58 个浅色页面状态、2 个弹窗通过，页面脚本错误 0；实际服务的客户端与本次构建一致。见 [运行实例报告](live-light/report.json)。
- 隔离 `3102` 平台：使用相同客户端与固定模块快照、独立工作目录，58 个状态分别检查浅色和深色，共 116 个状态、4 个弹窗通过，页面脚本错误 0。见 [明暗报告](report.json)。检查结束后已停止该临时实例。
- 严格类型检查与平台客户端构建通过；固定快照仍为 `dec9e28243e99ae2b6191a65d22d2dd2129f32f5542ba86f902e056be371b29a`（259 文件）。

检查使用独立浏览器上下文，不改变用户的外观偏好、浏览器草稿或现有服务。页面状态数量包含页签和悬停状态，并非 58 个独立业务页面；AI 与共享配置沿用当前原型，本报告只验收显示与切换一致性，不表示其业务交互或后端已经完成。

## 效果

当前运行平台的数据资产详情：

![浅色数据资产详情](live-light/data-details-light.png)

独立实例的深色应用页面设计：

![深色应用页面设计](application-designer-dark.png)

## 复跑

本次检查脚本在工作区忽略目录 `.local/verify-page-design.mjs`，隔离实例助手为 `.local/run-isolated-theme-verification.mjs`。现有平台运行时，在此插件目录执行：

```powershell
npm run typecheck
npm run build:platform
$env:METAONTOOS_VERIFY_DETAILS='true'
$env:METAONTOOS_THEME_CHECK=(Resolve-Path .local/verify-page-design.mjs).Path
$env:METAONTOOS_THEME_OUTPUT=(Join-Path (Get-Location) 'verification/page-design')
node .local/run-isolated-theme-verification.mjs
```

助手保留原平台实例，临时实例需要 `3102` 空闲。脚本不会发送模型消息或执行表单保存。
