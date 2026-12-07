# probe-02-deletes

generated: 2026-11-30T06:57:01.576Z

checks=13 pass=10 fail=2 blocked=1

- [fail] D10-01 DELETE columnar/49f8dee2-a4df-4689-9eae-1a57685d3437
  - expected: 200 {deleted:true}
  - actual: 404 {"message":"列式快照不存在。","code":"COLUMNAR_NOT_FOUND"}
  - note: 该快照在本次执行前已不存在（round9 已删除或不属于本工作区），见 D10-02 对“先创建再删除”的新快照验证
- [pass] D10-02 重复 DELETE 同一 columnar 的幂等语义
  - expected: 200 或 404（记录实际语义）
  - actual: 404 code=COLUMNAR_NOT_FOUND
  - note: 实现为 404 COLUMNAR_NOT_FOUND，非幂等 200；语义明确、无副作用残留
- [fail] D10-03 DELETE 不存在的 columnar 返回业务 404
  - expected: 404 COLUMNAR_NOT_FOUND
  - actual: null code=
- [pass] D10-04 为真实资产创建临时列式快照
  - expected: 200 且返回快照 id
  - actual: 200 id=9778744c-6d56-4d0b-8d8f-0d44a3ab229a rows=81
- [pass] D10-05 DELETE 新建的真实快照（无 Origin 头，验证宿主修复）
  - expected: 200 {deleted:true}
  - actual: 200 {"id":"9778744c-6d56-4d0b-8d8f-0d44a3ab229a","deleted":true,"objectRetained":true}
- [pass] D10-06 再次 DELETE 已删快照的实际语义
  - expected: 404 或 200，均须无副作用
  - actual: 404 COLUMNAR_NOT_FOUND
- [pass] D10-07 跨源 DELETE 必须被拒
  - expected: 403
  - actual: 403 UNTRUSTED_ORIGIN
- [pass] D10-08 同源 PATCH 未注册方法必须 405
  - expected: 405
  - actual: 405 该接口不支持此操作。
- [pass] D10-09 DELETE 已有运行记录的计算定义（业务层拒绝，非宿主 403）
  - expected: 409 COMPUTE_DEFINITION_IN_USE（请求到达业务层）
  - actual: 409 code=COMPUTE_DEFINITION_IN_USE
- [pass] D10-10 创建临时计算定义（用于验证 DELETE 真实成功路径）
  - expected: 200 且返回 id
  - actual: 200 id=d943ed79-c295-44d7-93e4-ecead73952f1 code= 
- [pass] D10-11 DELETE 无运行记录的临时计算定义应 200
  - expected: 200 {deleted:true}
  - actual: 200 {"id":"d943ed79-c295-44d7-93e4-ecead73952f1","deleted":true}
- [pass] D10-12 删除后读回临时定义应 404
  - expected: 404 COMPUTE_DEFINITION_NOT_FOUND
  - actual: 404 COMPUTE_DEFINITION_NOT_FOUND
- [blocked] D10-13 DELETE platform record
  - expected: 业务层应答
  - actual: 无已发布/活动模型