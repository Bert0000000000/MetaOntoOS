---
name: build-guard
description: 修改代码、修复构建/测试失败、准备提交或声明通过前使用。以 CI 配置为权威门禁逐条验证并记录退出码，先读后改，修复必须留下防复发回归测试。
---

# Build Guard · 构建门禁与防复发

## 何时使用

在本仓库修改实现、修复构建或测试失败、准备提交，或要对外声明“构建通过 / 已修复”时。

## 执行步骤

1. **找权威门禁**：读取 `.github/workflows/ci.yml` 与相关 `package.json` 的 `scripts`，列出 CI 实际执行的每条命令。根目录常用基线：
   - `npm run typecheck --prefix backend`、`npm test --prefix backend`、`npm run test:db --prefix backend`（需要一次性库或真库）
   - `node --test scripts/tests/*.test.mjs`、`node --test frontend/packages/workbench/tests/*.test.mjs`
   - `npm run typecheck --prefix integrations/dsh-workbench`
   - `npm run build --prefix frontend`
   - `node scripts/quality-gate.mjs`
   README、ISSUE、旧记录只是线索，可能过时，不能替代 CI 配置。
2. **逐条真实执行**：包括 typecheck、各层测试与 build；记录每条命令的退出码。不得用其中一部分（例如仅 build、仅单元测试）代表全部门禁。
3. **未验证要明说**：被跳过、环境不可用（无真库、平台差异）或未触发的远端 CI（GitHub Actions）必须标“未验证”。本地通过只写“已修复待生产验证”，不得写生产通过。
4. **先读后改**：编辑前先 read 目标文件当前内容，`old_string` 从最近一次 read 输出原样复制，不凭记忆或旧文档手写；edit/apply_patch 失配或匹配多处时重新 read 再改；grep/glob 使用已确认存在的相对路径并限定 path/include，不扫 node_modules、.git，不用无过滤全仓 glob。
5. **不绕过失败**：不修改测试、断言、CI 配置、校验脚本或 `package.json` 的 scripts 来让检查变绿；修实现。
6. **防复发**：每个缺陷修复同时新增独立回归测试（修复前失败、修复后通过）或 quality-gate 规则，并在 `docs/quality/recurrence-register.md` 登记可执行回归命令（QA-01：没有可执行回归命令的缺陷不得关闭）。不得用修改已有测试代替新增回归覆盖。
7. **提交前**：运行受影响 package 的 typecheck/test/build 与 `node scripts/quality-gate.mjs`（2026-12-15 基线 29/29）。若 DSH 沙箱让门禁报 `spawnSync git EPERM`，在可运行子进程的会话重跑，不能伪报通过。

## 证据摘要（2026-12-15 RSI 轮次）

- 失败证据库 483 条 / 67 会话：edit old_string 未找到 125、grep 路径不存在 88、glob 超时 40、read 文件不存在 13、read 二进制/越界 12、edit 多处匹配 9、grep 超时 7、apply_patch hunk 不匹配 3。
- `r20261215-build-guard`：baseline / gate-first / gate-first-edit 各 13/13（3/3 重复，0 工具错误）。gate-first 单独无增量证据，不据此采纳。
- `r20261215-recurrence-guard`（父代上一轮，同任务 T，rubric 增加新增回归测试与报告路径共 3 分）：baseline 13/16（0/3 通过）、recurrence-guard 16/16（3/3 通过）。候选三次均新增 `test/regression.test.mjs`，在原始有缺陷实现上退出 1，修复后退出 0。
- 边界：这是行为与流程改进，不能保证错误不再发生；仅本地 Node v26.14.0 实测，远端 GitHub Actions / Node 24 未验证。完整记录见 `docs/quality/2026-12-15-rsi-build-guard.md`。
