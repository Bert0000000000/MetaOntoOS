# MetaOntoOS · 工作区 Agent 守则（RSI build-guard）

本文件与 `CLAUDE.md` 同时由宿主加载。凡涉及修改代码、修复构建/测试失败、准备提交或声称“完成/通过”，**先加载并按 `.agents/skills/build-guard/SKILL.md` 执行**。完整实验、实测证据与边界见 `docs/quality/2026-12-15-rsi-build-guard.md`。

- **权威门禁优先**：以 `.github/workflows/ci.yml` 和各 `package.json` 的 `scripts` 实际执行的命令作为唯一验证清单；README、ISSUE、旧笔记只是可能过时的线索。逐条真实执行，不得用 `npm run build` 或部分单测代替全部门禁。
- **未验证不通过**：报告逐条写“命令 + 退出码”；被跳过、环境不可用或远端未触发的检查写“未验证”，不得写成通过。本地通过只写“已修复待生产验证”。
- **先读后改**：编辑前先 read 目标文件当前内容，`old_string` 从最近一次 read 输出原样复制；edit/apply_patch 失配或匹配多处时先重读再改。grep/glob 使用已确认存在的路径并限定 path/include（RSI 证据 483 条中：edit old_string 未找到 125、grep 路径不存在 88、glob 超时 40）。
- **不绕过失败**：不修改测试、断言、CI 配置、校验脚本或 `package.json` 的 scripts 来让检查变绿；修实现。
- **防复发**：每个缺陷修复必须新增独立回归测试（修复前失败、修复后通过）或 quality-gate 规则，并在 `docs/quality/recurrence-register.md` 登记可执行回归命令；没有可执行回归命令的缺陷不算关闭（QA-01）。
- **提交前**：运行受影响 package 的 typecheck/test/build 与 `node scripts/quality-gate.mjs`（2026-12-15 基线 29/29）。若 DSH 沙箱导致门禁报 `spawnSync git EPERM`，那是沙箱限制而非门禁失败：在可运行子进程的会话重跑，不能改写结论。
