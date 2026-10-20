# 独立建集与 HTTP JSON 接入验收

源码范围见 `docs/development/2026-10-20-data-http-integration.md`；总体数据治理、运算与调度不计本模块完成。

正式 3103 入口已在用户正常登录后完成建集、来源、同步／按需读取与窄屏验收。本目录保存版本对应、受控 HTTP、数据库读回和既有数据保持收据；生成的 JSON／图片／日志作为本地证据，不提交真实数据或私有配置。

- `copy-last-record-desktop-1280x800.jpg`：取消保持旧版本、第三页及第 55 条记录。
- `sync-last-page-desktop-1280x720.jpg`：短窗口的独立记录滚动区域。
- `create-dataset-mobile-390.jpg`、`source-config-mobile-390.jpg`、`live-last-page-mobile-390.jpg`、`file-import-mobile-390.jpg`：手机建集、来源、查询快照和 CSV 零值。
- `browser-report.json`、`final-readback.json`、`cleanup.json`、`verification-status.json`、`ci.json`：实际验收、基线保持、精确源码／运行版本与 CI 状态；早期布局截图只作修复前证据。

代码验证：后端 262/262、前端 387/387、相关数据库及真实会话 35/35、宿主 388 通过／1 环境跳过；HTTP 无写入独立审阅发现已全部修复。完整测试输出与专库生命周期记录另存 `.local/data-http-acceptance/`。

通用连接器对受控真实 HTTP 服务验证，不代表具体企业系统已接通。正式本地入口、远端源码、CI 和云部署分别核对；CI 账单阻塞不计为通过，腾讯云未部署。

结束已清理精确验收来源、两个 HTTP 数据集、两次 CSV 导入及其规范数据集；相关 14 张表摘要恢复基线。临时网络批准按原始字节撤回、SHA256 核对，测试 HTTP 服务关闭，原 13,369 行文件事实与本体修订 21 保持。
