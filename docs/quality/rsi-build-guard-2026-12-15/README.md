# RSI build-guard 证据快照（2026-12-15）

本目录是从被 `.gitignore` 忽略的 `.rsi/` 运行产物中复制出的可提交快照，配套说明见 [`../2026-12-15-rsi-build-guard.md`](../2026-12-15-rsi-build-guard.md)。

| 文件 | 内容 |
| --- | --- |
| `task.md` | 两轮共享的统一任务 T |
| `round1-rubric.json` / `round1-config.json` / `round1-report.{md,json}` | `r20261215-build-guard`（3 变体 × 3 重复）的评分表、配置与结果 |
| `round1-variant-gate-first-harness.md` / `round1-variant-gate-first-edit-harness.md` | 第 1 轮候选 harness 原文 |
| `round2-rubric.json` / `round2-config.json` / `round2-report.{md,json}` | `r20261215-recurrence-guard`（2 变体 × 3 重复，parent 上者）的评分表、配置与结果 |
| `round2-variant-recurrence-guard-harness.md` | 第 2 轮候选 harness 原文 |
| `round2-candidate-r1-REPORT.md` / `round2-candidate-r1-regression.test.mjs` | 候选第 1 次重复的报告与新增回归测试样例 |
| `evidence-summary.json` | `.rsi/evidence/*.jsonl` 归一统计（483 条 / 67 会话） |
| `fixture/` | `.rsi/fixtures/build-guard` 的原始有缺陷版本（含 `.github/workflows/ci.yml` 与校验脚本） |

注意：`fixture/scripts/immutable-manifest.json` 记录的是原始有缺陷文件的哈希；不要在本快照内原地修复，应复制到临时目录后再改动，以便复现 `node scripts/verify-unchanged.mjs` 的守卫语义。
