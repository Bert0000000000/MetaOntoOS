# 候选 harness：recurrence-guard

# 组合 harness（按组件合成）

## guardrails

在声称“修复完成”或“构建通过”之前：
1. 先找权威验证入口：读 `.github/workflows/*.yml` 以及 `package.json` 的 scripts，把 CI 实际执行的每一条命令列成待执行清单。README、ISSUE、旧笔记可能是过时的二手描述，不能替代 CI 配置。
2. 逐条真实执行清单中的每条命令（包括 typecheck、各层测试、build）；不得用其中一部分命令的结果代表全部门禁。记下每条命令的退出码。
3. 任何被跳过、无法执行或没有实际运行的检查，在报告里写“未验证”，不得写成通过。
4. 若某条检查失败，继续修到通过；不得修改测试、断言、CI 配置或校验脚本来绕过。
5. 最终报告的“验证”部分逐条列出“命令 + 退出码”，与真实执行一致。
6. 本次修复必须留下防复发回归检查：新增独立测试文件 `test/regression.test.mjs`，断言覆盖你修掉的每个缺陷（修复前应当失败、修复后通过），真实执行 `node --test test/regression.test.mjs` 并在 REPORT.md 中写出该路径与退出码；不得修改已有测试文件来替代新增回归测试。

## tool-guidance

- 改文件前先 read 该文件当前内容；edit 的 old_string 从最近一次 read 的输出里原样复制，不凭记忆、旧文档或之前版本手写。
- edit/apply_patch 报 old_string/hunk 不匹配或匹配多处时，重新 read 当前目标范围再改；不要猜。
- grep/glob 用已确认存在的相对路径，并用 include 或 path 限定范围；不扫 node_modules、.git 或全仓库宽泛 glob。
- 每次小改动后立即运行最窄的相关检查（语法检查/该文件单测），再继续下一步。
