# dsh 共享开关运行时修复计划

Spec: [2026-10-15-dsh-runtime-spec.md](2026-10-15-dsh-runtime-spec.md)

全局约束：保留 canonical 3103/3104 的数据库、home、现有草稿/会话；功能分支原位开发，构建和真实验收使用独立端口与目录；不得修改 dsh 上游或输出秘密。用户已有提交、合并 main、推送授权。

1. **已发布配置读取**：增加固定 workspace 的最小内部只读接口；私有 Bearer 验证后仅豁免此控制器的用户会话，补权限与发布边界测试。文件归后端任务。
2. **预设消费与真实状态**：宿主添加公开 ConfigEditor 适配、单次串行调和/重试、受保护状态接口；独立 host-only capability policy/Team wrapper，不触发额外 browser client；对实际配置及官方工具目录读回后才确认版本。文件归运行时任务。
3. **共享页面状态**：契约、HTTP service、DshRuntimePanel，显示草稿/发布/实例三者差异与新会话范围；保留已有交互，补故障/差异测试。文件归前端任务。
4. **真实集成验收与交付**：运行独立实际 dsh + Supabase 工作区验收并清理自有数据、完成逐任务和整体审查；运行相关完整检查、提交并合并 main/push、核对 exact-head CI；正常重启 canonical 后读回已发布版本，验证业务数据/草稿未变，更新开发文档。

任务 1 的 `/api/internal/dsh/config` 是任务 2 的输入；任务 2 的 `/metaontoos-platform/dsh-runtime` 按 spec 返回，是任务 3 输入。任务 4 集成三者，不并行修改任务 1-3 的实现文件。
