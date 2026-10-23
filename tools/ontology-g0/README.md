# G0 本体权威存储验证

仅运行合成数据。此工具为 TypeDB 3.14.1 与 Neo4j Community 2026.10.0 生成真实能力证据；不连接平台数据库，不迁移业务数据，不表示生产适配器已经完成。

## 环境

Node.js 26、Docker Desktop。无 npm 依赖。下面的 PowerShell 命令只创建专用资源；同名资源已存在时 `docker run` 会拒绝，不要删除原资源来绕过检查。现有资源可通过 runner 的身份校验后复用。

```powershell
docker pull typedb/typedb:3.14.1
docker pull neo4j:2026.10.0
docker volume create metaontoos-g0-typedb-20261023-data
docker volume create metaontoos-g0-neo4j-20261023-data
docker run -d --name metaontoos-g0-typedb-20261023 --label io.metaontoos.g0=20261023 --label io.metaontoos.g0.engine=typedb --cpus 1.5 --memory 1536m -p 127.0.0.1:56641:8000 -v metaontoos-g0-typedb-20261023-data:/var/lib/typedb/data typedb/typedb:3.14.1
$env:G0_NEO4J_TEST_PASSWORD = [guid]::NewGuid().ToString('N')
docker run -d --name metaontoos-g0-neo4j-20261023 --label io.metaontoos.g0=20261023 --label io.metaontoos.g0.engine=neo4j --cpus 1.5 --memory 1536m -p 127.0.0.1:56642:7474 -v metaontoos-g0-neo4j-20261023-data:/data -e "NEO4J_AUTH=neo4j/$env:G0_NEO4J_TEST_PASSWORD" -e NEO4J_server_memory_heap_initial__size=256m -e NEO4J_server_memory_heap_max__size=384m -e NEO4J_server_memory_pagecache_size=128m neo4j:2026.10.0
Remove-Item Env:G0_NEO4J_TEST_PASSWORD
```

TypeDB 使用该隔离实例的默认测试账号；修改后通过 `G0_TYPEDB_PASSWORD` 传入。Neo4j 测试凭据仅由 runner 在内存读取专用容器配置，不写证据。不得把这些实例或内部凭据用作平台用户授权边界。两端口只绑定本机回环；本机 Windows 排除了 56509–56608，因此选用 56641/56642。

## 执行与读结果

在仓库根目录执行，等两个引擎启动后再运行：

```powershell
node --test tools/ontology-g0/*.test.mjs
$env:METAONTOOS_G0 = '1'
node tools/ontology-g0/run.mjs --engine all --size 100
Remove-Item Env:METAONTOOS_G0
```

每轮独立 namespace，拒绝覆盖已有数据库／恢复空间。runner 在写入前验证容器名称、标签、配额、数据卷与端口。TypeDB 的 V9 会重启此专用实例，并核对原库及恢复库；不要同时运行其他探针。Neo4j V9 验证逻辑导出导入与事务回滚，进程重启证据单独登记。

`.local/g0/latest.json` 指向最新 `comparison.json`；各引擎目录保留结果和逻辑导出。记录实际运行容器 image ID、对应 RepoDigest、Git HEAD、dirty 状态、执行源码 SHA-256 及运行前后指纹是否一致。源代码清单独立于 Git HEAD，未提交状态也可准确核对。

`pass` 只表示该用例写明的范围。`partial`、`fail`、`unsupported`、`not-run`、缺失或重复用例均阻断总体通过；退出码非零是当前未通过 G0 的预期结果，不要改为忽略失败。`--engine typedb` 或 `neo4j` 可单独诊断，但单引擎运行不能给出总体通过。

基准 fixture 含两个工作区、两个模型版本、420 个对象、412 条二元关系及 4 条多元关系。TypeDB 声明类型／角色／基数；Neo4j 显式记录原生图与平台校验的差异。对象、路径和恢复与独立预期比对，原生负例仅接受明确错误码并读回状态。

## 已知边界

这是短时小数据能力探针，两个工作负载尚未统一，不能据延迟排名。发布准入、真实权限服务与撤权、模型演进、实际响应丢失、硬故障与原生备份恢复、来源映射修订和升级仍需后续验证。TypeDB HTTP 逻辑导出不等于原生二进制备份；Neo4j namespace 导入不等于 CE 离线 dump/load。

重复运行会保留更多合成数据库／namespace，影响启动与资源表现。证据需登记既有测试负载，禁止为了跑出更好结果清空数据。资源停止或清理由明确的所属名称及标签决定，保留本轮数据卷与原始失败记录；不要操作 Supabase 或其他工作区。

参见 [设计](../../docs/superpowers/specs/2026-10-21-ontology-first-database-design.md)、[实施计划](../../docs/superpowers/plans/2026-10-23-g0-semantic-store-validation.md)。
