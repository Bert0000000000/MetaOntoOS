# 应用详情对外 API 原型验证

日期：2026-10-14。要求见 [ADR 0015](../../../adr/0015-application-external-api.md)，设计见[应用方案](../../application/design.md)。

应用详情新增“对外 API”，同时可由应用概览进入。先选择当前应用，查看应用信息、表单定义、流程定义、启动任务和查询任务结果五种接口。接口清单、地址、鉴权与发布关系是可评审方案。

## 当前结果

- 对外 API 浏览器路径 **6/6** 通过，见[报告](report.json)。15 个页面资产在运行前后均相同，并已与当前源码独立比对。
- 应用浏览器回归 **37/37** 通过，见[回归报告](regression/report.json)。包含新增 API 的 12 个应用工作主题；20 个关联资产在运行前后均相同，并已与当前源码独立比对。
- API 契约状态测试 **12/12** 通过；与原有应用、流程引用、本体及语义状态测试合计 **140/140**。
- 两份浏览器报告中控制台、页面、资源、请求失败与外部请求均为 0。当前对照见[资产指纹](current-fingerprints.json)。

## 已走通的路径

1. 应用详情进入 API → 配置开放接口 → 保存草稿 → 发布应用 → 查询采用的应用、表单与流程版本；复制调用示例及下载接口文档。
2. 按独立流程 ID 启动任务 → 查询同一任务 → 返回应用内对应任务；业务事实和动作没有因启动而改变。
3. 相同请求标识与参数再次调用返回原任务；更改参数提示冲突；新标识创建新任务。
4. 缺失、其他应用及只读模拟凭证拒绝启动。切换应用后根地址、资源和结果保持所属应用隔离。
5. 嵌入页面刷新恢复未保存的开放配置，保存与刷新后仍属于同一应用；恢复缓冲不会自动保存应用草稿。
6. 390 像素视口完成资源查询及键盘操作，没有页面横向溢出。

[桌面模拟界面](api-detail.png) · [手机界面](mobile.png)。桌面预览从已有本地静态服务独立打开，以实际界面启用和发布后截取；未修改用户浏览器数据或停止现有服务。

## 复现与边界

```powershell
node --test docs/prototypes/tests/application-api.test.cjs docs/prototypes/tests/application-state.test.cjs docs/prototypes/tests/application-flow-reference.test.cjs docs/prototypes/tests/ontology-state.test.cjs docs/prototypes/tests/semantic-state.test.cjs
node docs/prototypes/tests/application-api-browser.cjs
$env:APPLICATION_TEST_OUTPUT='verification/application-api/regression'
node docs/prototypes/tests/application-browser.cjs
```

浏览器测试使用各自临时静态服务与隔离 context，不访问示例 API 域名；历史应用归属报告未被本轮回归覆盖。首轮测试基准未持久化导致生成时间比较失败，以及重复按钮选择不唯一，记录保留在 [首轮报告](report-initial-fixture-errors.json)；修正测试基准和选择后重新完整运行。

这些结果证明接口设计及本地模拟可交互，不证明 HTTP API、真实令牌签发、租户/记录授权、正式幂等存储、流程引擎、业务提供者或云端部署已经接入。用户要求仅确认应用详情提供接口；具体协议、接口清单、鉴权及正式发布机制继续待细化。
