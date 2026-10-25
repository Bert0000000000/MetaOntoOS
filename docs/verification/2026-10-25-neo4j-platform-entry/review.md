# 审查与修复记录

本批按三个任务独立审查，再进行整个分支的集成审查。审查者只读源码与已有证据，没有重复全量测试或操作数据库、进程、账号与配置。

| 任务 | 初审 | 修复与复核 |
| --- | --- | --- |
| 平台身份、权限租约及 API | Approved；未发现 Critical／Important／Minor | 检查映射权限、Shared／持久会话锁序、清理失败保留 Graph 回执、固定工作区与目录投影；实际 HTTP、租约并发、Graph 读回由独立验收补证 |
| 数据中心、客户端与宿主 | 两项 Important | `45fb11d5` 修复后两项均 ADDRESSED，无新增阻断问题；76 项定向测试及构建通过 |
| 实际账号验收工具 | 两项 Important | `d79534c8` 修复后两项均 ADDRESSED，无新增问题；4 项预期 RED → 新旧 guard 合计 12/12 GREEN |

## 已修复的具体问题

1. 历史详情把模型强制限定为当前对象所选模型，错误拒绝合法的跨模型版本历史。现在验证历史记录的实际模型与已发布目录一致，保留 ID、修订、当前账号、取消及迟到响应保护；未发布模型仍拒绝。
2. 宿主只验证命令返回可解析 JSON，可能把其他 operation 的 committed 或 `{}` 透传。现在验证全部 CommandResult 分支和 operationId；committed 额外核对 kind、entityId、expectedRevision+1。无法确认的已派发成功响应返回原 operationId 的 unknown，不自动重试；合法业务结果和明确非成功 HTTP 响应保留。真实 HTTP 定向测试覆盖 17 类无效回执与四类命令。
3. 回归工具记录子进程失败却以 0 退出。现在先保存全部 receipt，再对非零 code 或 signal 明确失败；测试包含真实 exit 7 子进程、signal outcome、落盘及独立 CLI 退出。
4. 工具只核对基准／管理员配置，未核对进程实际使用的 UI 配置。现在在停止或启动进程前全等核对生成配置；unknown 和跨工作区实验使用进程内不可伪造的受限许可，不能放宽 DB、namespace、密钥及固定端口等约束。负例包含主库、主工作区、Graph／Auth origin、namespace、端口、secret 漂移和伪造许可。当前真实 UI 配置一直匹配隔离计划，没有发现实际正式数据写入。

真实 HTTP 首轮还发现 namespaced 身份头未被已有统一守卫拒绝。后端实现者在首次独立提交前补 RED/GREEN，实际重测通过；旧失败记录保留。

## 证据归属

后端 315 项与数据库 151 项全套由主控在新库分别实际执行，均 exit 0、0 跳过；前端 76 项及构建由实现者在对应源代码上执行，审查者核对差异、测试和输出。真实用户、原生 Graph 锁、PG 租约、commit bookmark 丢失、独立 Graph 查询与官方 UI 是独立证据，未以契约 mock 或 HTTP 200 代替。

最终跨版本 UI 刷新 10/10，宿主真实回执与直接 API 逐项一致。整个分支 `fe883668..d1122a9` 最终审查 **Ready to merge: Yes**，无新增 Critical／Important／Minor，见 [完整最终审查](final-review.md)。该结论不代表已合并、部署或通过生产迁移门槛。
