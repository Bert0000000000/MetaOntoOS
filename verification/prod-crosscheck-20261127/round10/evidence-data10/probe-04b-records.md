# probe-04b-records

generated: 2026-11-30T07:03:26.399Z

checks=3 pass=2 fail=1 blocked=0

- [pass] R10-00 读取语义内核活动模型
  - expected: 200
  - actual: 200 
- [pass] R10-00b 分页读取语义模型列表
  - expected: 200
  - actual: 200 items=null total=null
- [fail] R10-00c 模型列表缺少分页参数必须 400
  - expected: 400
  - actual: 200 