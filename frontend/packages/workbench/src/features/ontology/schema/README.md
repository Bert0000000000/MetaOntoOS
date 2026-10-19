# 来源与适配

复用自 MetaPlatform 的 `metaplatform-frontend/apps/web/src/pages/ontology/model/graph/` 下同名组件、布局与样式（2026-10-19 本地工作区快照）。

保留布局、拖拽位置保存、聚焦、缩放及展开；平台宿主统一注入样式，颜色取平台主题变量，取消用途分类。对象级别仍表示平台组织归属。`discovery.parentClassId` 仅展示为“是一种（识别建议）”虚线，不写入parentId，也不启用继承语义。业务关系保留方向及基数。
