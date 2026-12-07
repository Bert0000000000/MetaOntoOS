# probe-06-records

generated: 2026-11-30T07:05:31.472Z

checks=7 pass=6 fail=1 blocked=0

- [fail] R10-09 内核对象分页读取
  - expected: 200
  - actual: 400 items=null
- [pass] R10-15 DELETE 不存在的平台记录到业务层（非宿主 403）
  - expected: 业务层应答 4xx/5xx 业务码
  - actual: 501 PLATFORM_RECORD_DELETE_UNSUPPORTED 语义内核尚无删除命令，本轮不支持删除平台记录；需先扩展内核命令并补充 ADR。
  - note: 501 PLATFORM_RECORD_DELETE_UNSUPPORTED=已记录设计决策
- [pass] R10-16 DELETE 未知类型的记录
  - expected: 业务层应答
  - actual: 501 PLATFORM_RECORD_DELETE_UNSUPPORTED
- [pass] R10-17 写入多余字段必须 422
  - expected: 422
  - actual: 422 INVALID_PLATFORM_RECORD
- [pass] R10-18 写入缺字段必须 422
  - expected: 422
  - actual: 422 INVALID_PLATFORM_RECORD
- [pass] R10-19 同源 POST 缺 Origin 必须 403
  - expected: 403
  - actual: 403 
- [pass] R10-20 跨源 POST 必须 403
  - expected: 403
  - actual: 403 UNTRUSTED_ORIGIN