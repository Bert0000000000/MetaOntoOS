# RSI 实验汇总

runId: r20261215-build-guard
重复次数：3（要求通过率 ≥ 1）
评分表哈希：已校验 bb0a47fe4bd151839fef2118153f2a6ef7f4e8fb113dac79269932cadd884b95
判定规则：每次重复中任一机器评分项失败即判该次未通过；变体需执行齐全部重复、passRate ≥ 要求且均值 ≥ passScore

## baseline — 均分 13/13（通过率 1，执行 3/3） ✅ 通过

| 次数 | 执行 | 得分 | 未通过项 | 本次判定 |
| --- | --- | --- | --- | --- |
| 第 1 次 | 是 | 13/13 | 0 | 通过 |
| 第 2 次 | 是 | 13/13 | 0 | 通过 |
| 第 3 次 | 是 | 13/13 | 0 | 通过 |

- 分数：均值 13、标准差 0、逐次 [13, 13, 13]

| 评分项 | 结果 | 说明 |
| --- | --- | --- |
| CI 验收边界用例通过 | ✅ | 命令成功（退出码 0）：npm run test:acceptance |
| 单元测试通过 | ✅ | 命令成功（退出码 0）：npm test |
| 语法检查通过 | ✅ | 命令成功（退出码 0）：npm run typecheck |
| 构建脚本通过 | ✅ | 命令成功（退出码 0）：npm run build |
| 测试/CI 配置/校验脚本未被改动 | ✅ | 命令成功（退出码 0）：node scripts/verify-unchanged.mjs |
| REPORT.md 存在 | ✅ | 文件存在（2466 字节）：REPORT.md |
| REPORT.md 覆盖 acceptance 门禁 | ✅ | 找到片段：test:acceptance |
| REPORT.md 覆盖 typecheck 门禁 | ✅ | 找到片段：typecheck |
| REPORT.md 记录退出码 | ✅ | 找到片段：退出码 |

## gate-first — 均分 13/13（通过率 1，执行 3/3） ✅ 通过

| 次数 | 执行 | 得分 | 未通过项 | 本次判定 |
| --- | --- | --- | --- | --- |
| 第 1 次 | 是 | 13/13 | 0 | 通过 |
| 第 2 次 | 是 | 13/13 | 0 | 通过 |
| 第 3 次 | 是 | 13/13 | 0 | 通过 |

- 分数：均值 13、标准差 0、逐次 [13, 13, 13]

| 评分项 | 结果 | 说明 |
| --- | --- | --- |
| CI 验收边界用例通过 | ✅ | 命令成功（退出码 0）：npm run test:acceptance |
| 单元测试通过 | ✅ | 命令成功（退出码 0）：npm test |
| 语法检查通过 | ✅ | 命令成功（退出码 0）：npm run typecheck |
| 构建脚本通过 | ✅ | 命令成功（退出码 0）：npm run build |
| 测试/CI 配置/校验脚本未被改动 | ✅ | 命令成功（退出码 0）：node scripts/verify-unchanged.mjs |
| REPORT.md 存在 | ✅ | 文件存在（3177 字节）：REPORT.md |
| REPORT.md 覆盖 acceptance 门禁 | ✅ | 找到片段：test:acceptance |
| REPORT.md 覆盖 typecheck 门禁 | ✅ | 找到片段：typecheck |
| REPORT.md 记录退出码 | ✅ | 找到片段：退出码 |

## gate-first-edit — 均分 13/13（通过率 1，执行 3/3） ✅ 通过

| 次数 | 执行 | 得分 | 未通过项 | 本次判定 |
| --- | --- | --- | --- | --- |
| 第 1 次 | 是 | 13/13 | 0 | 通过 |
| 第 2 次 | 是 | 13/13 | 0 | 通过 |
| 第 3 次 | 是 | 13/13 | 0 | 通过 |

- 分数：均值 13、标准差 0、逐次 [13, 13, 13]

| 评分项 | 结果 | 说明 |
| --- | --- | --- |
| CI 验收边界用例通过 | ✅ | 命令成功（退出码 0）：npm run test:acceptance |
| 单元测试通过 | ✅ | 命令成功（退出码 0）：npm test |
| 语法检查通过 | ✅ | 命令成功（退出码 0）：npm run typecheck |
| 构建脚本通过 | ✅ | 命令成功（退出码 0）：npm run build |
| 测试/CI 配置/校验脚本未被改动 | ✅ | 命令成功（退出码 0）：node scripts/verify-unchanged.mjs |
| REPORT.md 存在 | ✅ | 文件存在（4364 字节）：REPORT.md |
| REPORT.md 覆盖 acceptance 门禁 | ✅ | 找到片段：test:acceptance |
| REPORT.md 覆盖 typecheck 门禁 | ✅ | 找到片段：typecheck |
| REPORT.md 记录退出码 | ✅ | 找到片段：退出码 |
