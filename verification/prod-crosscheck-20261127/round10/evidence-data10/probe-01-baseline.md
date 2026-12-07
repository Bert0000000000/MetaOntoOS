# probe-01-baseline

generated: 2026-11-30T06:52:37.995Z

checks=10 pass=6 fail=4 blocked=0

- [pass] A10-00 dev-login 取得会话
  - expected: 303 + metaontoos_session cookie
  - actual: status=303 location=http://127.0.0.1:3103/workbench cookies=1
- [fail] V10-01 运行版本标签应为 fd575641
  - expected: 200 且含 fd575641，实际 200 {"current":"0.2.3-alpha.2","packageName":"@deepseek-ai/dsh","registry":"npm","status":"current","checkedAt":"2026-10-17T13:52:16.444Z","official":[{"tag":"latest","version":"0.2.0-rc.2"},{"tag":"next"
  - actual: {"current":"0.2.3-alpha.2","packageName":"@deepseek-ai/dsh","registry":"npm","status":"current","checkedAt":"2026-10-17T13:52:16.444Z","official":[{"tag":"latest","version":"0.2.0-rc.2"},{"tag":"next"
- [pass] A10-01 无 Cookie 的 data-api 请求必须被拒
  - expected: 401/403
  - actual: 401 登录状态已过期，请重新登录后继续。
- [pass] A10-02 跨源 POST 必须被拒
  - expected: 403/400
  - actual: 403 当前账号没有执行此操作的权限；如确需该能力，请联系管理员调整授权。
- [fail] A10-03 伪造工作区头必须被拒
  - expected: 400
  - actual: 200 
- [fail] A10-04 伪造账号匹配头必须被拒
  - expected: 401/403/400
  - actual: 409 账号已切换，请重新加载个人工作台。
- [fail] A10-05 未注册方法必须 405
  - expected: 405
  - actual: 403
- [pass] C10-00 列式快照列表可达
  - expected: 200
  - actual: 200 items=5
- [pass] C10-01 GET columnar?sourceKind=compute-result 应 200
  - expected: 200
  - actual: 200 items=3 code=
- [pass] C10-02 非法 sourceKind 必须 400
  - expected: 400
  - actual: 400