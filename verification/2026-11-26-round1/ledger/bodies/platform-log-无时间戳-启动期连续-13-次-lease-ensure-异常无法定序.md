## 严重级 P2 · platform · 个人运行时 lease/日志可观测性

### 期望
平台日志每行带 ISO 时间戳/级别；lease 冲突可定位到具体启动时刻与实例。

### 实际
D:/Hermes/Runtime/MetaOntoOS/development/platform.log 所有行均无时间戳；line 594-605 连续 13 行 'metaontoos-personal-runtime-ensure another live or uninspectable manager owns the runtime'，之后才出现 'Personal runtime config' 与 'Personal dsh gateway ready'；文件 LastWriteTime=2026-11-25 23:17:32（与进程启动一致），无法判断冲突是本次启动重试还是历史残留。

### 复现
Get-Content D:/Hermes/Runtime/MetaOntoOS/development/platform.log | Select-Object -Skip 593 -First 13

### 证据
- D:/Hermes/Runtime/MetaOntoOS/development/platform.log:594-605; 文件 LastWriteTime 2026-11-25 23:17:32

### 疑似文件
- 待定位

### 建议 lint / 回归
- 待补
- 置信度：0.85

---
来源：R1-013（audit-dsh/aud-dsh-06）· 2026-11-26 Round 1 只读审核。
修复时必须补测试；合并前必须通过本地质量门禁。