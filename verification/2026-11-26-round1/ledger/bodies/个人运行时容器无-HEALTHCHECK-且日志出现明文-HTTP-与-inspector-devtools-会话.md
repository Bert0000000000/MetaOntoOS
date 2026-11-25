## 严重级 P2 · platform · 镜像健康检查 / 运维边界

### 期望
容器有 HEALTHCHECK；生产镜像不启用 inspector；监听说明与实际暴露边界一致。

### 实际
docker inspect metaontoos-personal-412ae1eb045a-f77c564128f78337e53b：Healthcheck=null，RestartCount=0，仅发布 127.0.0.1:52046->3080，NODE_ENV=production；Dockerfile 无 HEALTHCHECK（:1-20）。docker logs 出现 'dsh web: listening on 172.27.0.2 over plain HTTP; restrict this port to a trusted proxy or network' 与 'dsh inspector: devtools://devtools/bundled/...ws=127.0.0.1:9231'。inspector 绑定容器内 127.0.0.1，未发布到宿主，风险受限但仍属生产镜像卫生问题。

### 复现
docker inspect metaontoos-personal-412ae1eb045a-f77c564128f78337e53b --format '{{json .State.Health}}'; docker logs --tail 25 metaontoos-personal-412ae1eb045a-f77c564128f78337e53b

### 证据
- integrations/dsh-workbench/personal-runtime/Dockerfile:1-20; docker inspect（Healthcheck null）; docker logs 输出

### 疑似文件
- 待定位

### 建议 lint / 回归
- 待补
- 置信度：0.9

---
来源：R1-014（audit-dsh/aud-dsh-07）· 2026-11-26 Round 1 只读审核。
修复时必须补测试；合并前必须通过本地质量门禁。