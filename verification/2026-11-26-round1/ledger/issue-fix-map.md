# Issue → Fix / Evidence 映射（Round 1）

更新时间：2026-11-27 09:36（Asia/Shanghai）
分支：`audit/round1-2026-11-26`；当前 HEAD `bac3d504`；产品运行态 `f405c4af`。
最终验收：**53 PASS / 0 PARTIAL / 0 BLOCKED / 0 FAIL**；无 blocking finding。
GitHub ledger：40 条，**21 closed / 19 open**。剩余 open 为性能/日志卫生/目录刷新与产品设计缺口，不是本轮验收阻断。

## 已关闭

| Issue | 问题 | 修复 | 提交 | 验证 |
| --- | --- | --- | --- | --- |
| #17 | 审计基线前的历史测试 issue | 已关闭，不属本轮 | — | 历史记录 |
| #43 | 知识库 U+FFFD 乱码 | KB 拒绝 U+FFFD；旧演示数据重建 | `12762261` | `knowledge-api.test.ts` 3/3；搜索“设备”4 条 |
| #44 | 工作台卡 Loading plugins | 连续 3 个全新上下文渲染五中心 | 运行态验证 | `acceptance/builtin-browser/fresh-session-check.json` |
| #45 | DSH 0.2.3 测试迁移失败 | 8 个测试迁到 0.2.3 真 API | `fee3de9e` | 580/579/0/1 skip |
| #46 | digest 断言过期 | 从 Dockerfile 解析真实 digest | `fee3de9e` | 随 #45 全量通过 |
| #47 | 固定实例仍 0.2.1-alpha.5 | 重启到 0.2.3-alpha.2 | `0b6bbb6d` | 冒烟 9/9 |
| #48 | 草稿工作台无返回路径 | `closeEditor()` + 返回本体列表 | `12762261` | 18/18；3103 实测 |
| #49 | 缺失模型版本 200 null | `null` → 404 `MODEL_NOT_FOUND` | `12762261` | targeted 5/5；3103 404 |
| #51 | 工作树生成物/备用 lock | `.gitignore`；历史脚本入库 | `301046fd` | `git status` 干净 |
| #52 | 3104 缺安全头 | 全局 no-store / nosniff | `12762261` | `api.test.ts` 3/3 |
| #53 | platform.log 无时间戳 | `scripts/log-prefix.cjs` 加 UTC 时间戳 | `dbe48338` | 重启日志带时间戳；scripts 57/57 |
| #56 | Neo4j 端口漂移 | 文档改 57443 并注明以私有配置为准 | `fee3de9e` | REL-03 消除 |
| #57 | 测试未声明依赖 | 显式声明 agent-team 0.2.3 | `fee3de9e` | 全量 DSH 通过 |
| #58 | 登录配置失败无提示 | 8s 超时 + 重新加载 | `12762261` | 运行态 8.36s alert |
| #59 | `/employees` 代理 404 | 白名单补 GET | `12762261` | 1/1；3103 实测 200 |
| #77 | F3 语义数据服务 | semantic source、字段掩码、分页、越界/混用拒绝 | `0ff7ce34`、`4da5141b` | 独立复签 F3/C7/ACC-001 PASS |
| #78 | 应用中心无正式动作 | D1 应用 authoring + D2 补偿闭环 | `90368525`、`b423b61d`、`bac3d504` | 独立验收 D1/D2 PASS；应用发布/提案/补偿运行态 |
| #79 | execution/runtime 数值 version 被误拒 | `semanticCommand` 放行数值 schema version | `08031bac` | 5/5；LINT-06 |
| #80 | D4 AI 故障/出网未验证 | D4 原文复判：故障码/超时/限流/密钥/出网策略 | `d4-local`、`addendum-25` | 独立 PASS；生产安全组为部署前置项 |
| #81 | AI 解析无法读取本体对象 | broker 有界只读 kernel/semantic GET；binding key 含 expiresAt；识别提示清理 | `015651f3`、`3ba7e0b1` | Chrome 实测 6 个设备对象；DSH 584/583/1 |
| #82 | 授权读 FOR SHARE 与写冲突致 503 | `FOR KEY SHARE` + `NO KEY UPDATE` + LOCK-01 | `8fc68f69` | 旧锁 2s 超时、新锁 25ms；backend 581/572/0/9 |

## 仍开放（非验收阻断）

| Issue | 状态 | 说明 |
| --- | --- | --- |
| #50 | open，P2 | 目录读取 4.8–12.9s，未做性能优化；锁修复可能改善但不作为验收证据 |
| #54 | open，P2（部分修复） | HEALTHCHECK 已修（`db484cdf`，容器 healthy）；明文 HTTP / inspector 日志卫生未处理 |
| #55 | open，P2 | 个人容器内模型目录刷新失败未复现/修复 |
| #60–#75 | open，设计缺口 | PM 5 P0 / 6 P1 / 5 P2 产品设计；未进入本轮实现，不宣称完成 |

## 最终验收证据

- 报告：`acceptance/report.md` §36（`STATUS: DONE`）
- 覆盖：`acceptance/coverage.json`（53/53/0/0）
- Findings：`acceptance/findings.json`（47 条，blocking=[]）
- Round 7：`acceptance/addendum-24-round7/`、`acceptance/addendum-25-f4-d4/`
- D1/D2：`acceptance/d1-authoring-*.json`、`acceptance/d1d2-app-flow.json`
- D3：`acceptance/d3-knowledge-source.json`
- D4：`acceptance/d4-local/`、`acceptance/addendum-10-d4-local/`
- F4：`acceptance/f4-controlled-switch/`
- F5：`acceptance/f5-transition/`、`acceptance/f5-retired-runtime.json`
- 发布态设备：`acceptance/ai-device-list-published.png`、`acceptance/ai-published-device-list.json`
- 锁：`acceptance/lock-contention/`
- 内置浏览器：`acceptance/builtin-browser/`

## 外部边界

- GitHub Actions 因 Billing 在 0 steps 失败；本地/运行态门禁全绿，不伪造远程绿。
- 生产安全组/防火墙/代理与真实外部 provider 属部署前置项，不在 D4 验收原文内。
