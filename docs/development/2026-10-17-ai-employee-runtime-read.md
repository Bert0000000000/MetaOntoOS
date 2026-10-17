# AI 中心员工运行时读取基座

日期：2026-10-17。状态：已实现，待本轮 CI 与 3103 验收。

## 本次补充

个人 dsh 运行时在容器内没有平台浏览器 Cookie，原先只能通过 broker 读取 ontology 业务路径，无法读取 AI 中心已发布员工。现补充两个仅读、无查询参数的运行时端点：

- `GET /api/ai/employees`：只返回当前工作区中启用且已发布员工的固定元数据，角色和描述取自发布版本，不读取较新的可编辑草稿；目录上限 100。
- `GET /api/ai/employees/:id/versions/:version`：返回当前身份有权读取的固定员工版本；停用、越界或不存在版本明确失败。

broker 只放行上述精确路径，且只允许 `GET`；通用 `/api/ai/resources`、带查询参数、错误 UUID 和 `POST` 请求均在 broker 层拒绝。读取沿用当前登录授权和当前账号匹配，不接受调用方声明的身份。

`integrations/dsh-workbench/host/employee-team/config-client.mjs` 提供个人运行时客户端，严格校验目录、版本和 `EmployeeConfig` DTO，限制响应字节并保留稳定的失败码；不返回或记录 bearer、Cookie 或上游错误正文。

## 边界

本次只完成“个人 dsh 能合法读取固定员工发布版”的基座，不创建 Team 成员、不装载 SKILL、不应用工具策略，也不代表 EMP-03/04 已交付。下一步仍是用原生 `agentTeams.spawnTeammate` 和自定义 subagent provider 做两人竖切，并证明成员实际使用固定版本、技能正文、工具范围和发起人模型。

## 验证

- 后端数据库测试：发布后修改草稿，运行时目录仍返回发布角色；固定版本返回不可变配置；停用后目录不再出现，版本解析返回 409。
- broker 测试：精确路径、仅 GET、活动账号授权、查询/错误路径/未知能力拒绝。
- 客户端测试：目录/版本解析、额外字段、重复项、越界、超限响应、取消与 HTTP 失败码。
