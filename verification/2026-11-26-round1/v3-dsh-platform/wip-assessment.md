# 0.2.3-alpha.2 WIP 审计（未提交工作树）

- 仓库：`D:\Hermes\Workspace\10_Projects\MetaPlatform-Ontology`
- 分支：`audit/round1-2026-11-26`，HEAD `fe794d58`（仅文档提交）
- 工作树：23 文件（含 lock）修改，+4856 / -3463；另有多份未跟踪生成物
- 结论：**需修复，当前不可提交**。依赖升级主线自洽（旧 CSS 变量、旧 agent-team bundle 引用已清理），但测试迁移未完成（31/578 失败，至少 4 项在 CI 确定性复现）、镜像 digest 断言漏改、本地依赖与声明版本漂移、生成物混入工作树。建议拆成 3 个实现提交 + 1 个文档提交。

## 逐文件结论

| 文件 | 变更 | 结论 |
| --- | --- | --- |
| `integrations/dsh-workbench/package.json` | dsh 及 client 包 0.2.1-alpha.5 → 0.2.3-alpha.2 | 自洽；但仅声明 `@deepseek-ai/dsh`，测试直接 resolve 的 `dsh-agent-team` 未显式声明（见 aud-dsh-10） |
| `integrations/dsh-workbench/package-lock.json` | 8182 行 | 与 package.json 根依赖一致；需 `npm ci` 重建，本地仍装 0.2.1 |
| `integrations/dsh-workbench/host/feature-policy/index.mjs` | runtimeLoad 改 `@deepseek-ai/dsh-tool-agent-team` | 与 0.2.3 包名一致，OK |
| `integrations/dsh-workbench/src/dsh-runtime-patch.mjs` | `nativeTeamToolPackage` 去 experimental 前缀 | OK |
| `integrations/dsh-workbench/src/dsh-runtime-host.mjs` | 改用 `@deepseek-ai/dsh-agent-team` / `@deepseek-ai/dsh-client-ui-agent-team` | OK；需在 0.2.3 真实实例上验证 |
| `integrations/dsh-workbench/src/dsh-native-sync.mjs` | 删除 `agentTeamBundle` 导出，`nativeFeatureBindings` 为空 Map | 与 0.2.3 官方内置一致；全仓无 `agentTeamBundle` 运行代码残留 |
| `integrations/dsh-workbench/src/personal-runtime-policy.mjs` | `configurableBundles` 移除 `experimental-agent-team-profile` | OK |
| `integrations/dsh-workbench/personal-runtime/entrypoint.mjs` | `teamToolGuard` 包名同步 | OK |
| `integrations/dsh-workbench/personal-runtime/Dockerfile` | 基础镜像 digest `a5f4366e…` → `dc26ae92…` | 变更本身合理；**漏改** build-mirror 测试断言（aud-dsh-02） |
| `integrations/dsh-workbench/test/dsh-feature-policy.test.mjs` | 包名与层级断言同步 | 功能断言合理；`:96` 从包根 resolve 未声明传递依赖，脆弱（aud-dsh-10） |
| `integrations/dsh-workbench/test/dsh-native-sync.test.mjs` | 23 行，断言不再绑定 agent-team bundle | OK；保留 `experimental-agent-team-profile` 负向断言可接受 |
| `integrations/dsh-workbench/test/dsh-runtime-host.test.mjs` | 包名同步 | OK |
| `integrations/dsh-workbench/test/personal-runtime-gateway.test.mjs` | 改用 `subagents`/`listPlugins` | OK |
| `integrations/dsh-workbench/test/personal-runtime-image.test.mjs` | 仅 2 行改动 | **未完成**：`:61-62`/`:93` 仍用 `overlays`（0.2.3 读 `overlayPaths`），`:75` 仍用已移除的 `PROFILE_TEMPLATES`（aud-dsh-01） |
| `integrations/dsh-workbench/test/personal-runtime-policy.test.mjs` | 改用 inspector-profile | OK |
| `frontend/packages/workbench/src/features/ai/employees/employee.css` | 旧变量 → `--moo-color-*` | OK；全前端无 `--text-secondary/--text-primary/--border-color/--background-*` 残留 |
| `frontend/packages/workbench/src/features/application/application.css` | 16 行，含 `color-mix` | OK；`.moo-application color-scheme` 由 light 改为 inherit 合理 |
| `frontend/packages/workbench/src/features/data/data.css` | 旧变量替换 | OK |
| `frontend/tests/entry-routing.browser.mjs` | 断言随 CSS 变量更新 | OK |
| `backend/scripts/fixtures/dsh-runtime-probe.mjs` | 期望 bundle 列表去掉 experimental profile | OK |
| `backend/scripts/verify-account-browser.mjs` | 同步包名/选择器 | OK |
| `scripts/ai-acceptance.mjs` | `initProfile` 去掉 agent-team-profile | OK |
| `scripts/recognition-acceptance.mjs` | 同上 | OK |

## 未跟踪物（不得随本次提交）

- `.archify/`（58 文件，7.7MB）、`graphify-out/`（57 文件，18.7MB）、`.rsi/`（26 文件，54KB）
- `integrations/dsh-workbench/package-lock.npmmirror.json`（508KB，备用 registry lock）
- `backend/scripts/rehearse-g5-models.ts`、`scripts/verify-phase5-local.ps1`
- `verification/`（本轮证据目录，按仓库惯例可另行归档）

## 建议提交拆分

1. **commit 1 — `chore(dsh): upgrade official runtime to 0.2.3-alpha.2`**
   package.json + package-lock.json + host/feature-policy + `src/dsh-native-sync.mjs`、`dsh-runtime-host.mjs`、`dsh-runtime-patch.mjs`、`personal-runtime-policy.mjs`、`personal-runtime/entrypoint.mjs` + 对应 6 个测试 + backend probe/verify + 两个 acceptance 脚本。
   **合并前必须补齐**：`personal-runtime-image.test.mjs` 的 `overlayPaths`/模板迁移、`dsh-feature-policy.test.mjs:96` 依赖声明或改为从 `.local` 解析。
2. **commit 2 — `fix(personal-runtime): pin rebuilt base image digest`**
   `personal-runtime/Dockerfile` + `test/personal-runtime-build-mirror.test.mjs`（改新 digest）。两者必须同一提交，否则该测试必红。
3. **commit 3 — `style(workbench): migrate legacy color tokens to --moo-color-*`**
   3 个 CSS + `frontend/tests/entry-routing.browser.mjs`，可独立回滚，不涉及运行时。
4. **commit 4 — `docs: record 2026-11-26 dsh 0.2.3 upgrade`**
   更新 `docs/development/`（清理 REL-03 WARN），并修正 Neo4j 端口漂移（`CLAUDE.md` 56643 vs 运行时 57443）。

## 提交前门禁（实测）

- `npm run typecheck --prefix backend`：0
- `node --test frontend/packages/workbench/tests/*.test.mjs`：724 pass
- `npm run typecheck --prefix integrations/dsh-workbench`：0
- `npm run build --prefix frontend`：0
- `node scripts/quality-gate.mjs`：17 PASS / 1 WARN / 0 FAIL（exit 0）
- `node --test integrations/dsh-workbench/test/*.test.mjs`：**31 fail（exit 1）→ 阻断**
