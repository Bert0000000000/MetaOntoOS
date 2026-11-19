# GitHub CI

工作流位于 [`.github/workflows/ci.yml`](../../.github/workflows/ci.yml)，对每个 Pull Request、`main` 推送和手动触发运行。使用 Ubuntu 24.04、Node.js 24 与锁定依赖；GitHub Actions 固定到完整提交 SHA，工作流仅持有代码读取权限。

检查包括：

- actionlint 校验工作流语法、表达式和 shell 命令。
- 合并质量门禁 `quality-gate`：`node scripts/quality-gate.mjs` 对 `base..HEAD` 增量做 18 项机械检查（迁移清单/不可变、宿主白名单同步、出站收口、秘密、守卫豁免面、幂等/失败不推进/完整性锚点、Conventional Commits、CI 自检等，清单见 [`docs/quality/technical-constraints.md`](../quality/technical-constraints.md)）。PR 以 `merge-base(origin/main, HEAD)` 为基线；`push[main]` 注入 `github.event.before` 防基线空跑。
- 官网、dsh 插件及原型的全部 Node 测试，官网与正式工作台的类型检查，以及官网、旧工作台和正式工作台构建。
- 本体、应用、数据及共享配置、AI 四个原型浏览器套件，覆盖当前独立原型的回归脚本。
- 独立官方 dsh + Vite 实例上的官网登记、登录入口、星图首页、五中心导航、悬浮输入、动效及移动布局回归，以及共享配置正式页面的数据库写入、跨浏览器、重启读回和服务端只读验证。

当前纳入 15 个独立原型浏览器脚本与 8 个官网/工作台脚本，包括 AI 配置、损坏数据恢复和星图状态读回。旧的 `test-dashboard-browser.mjs` 和 `test-icons-browser.mjs` 仍依赖已替换的指标卡首页，不列入当前星图首页的 CI 验收。

统一检查名 `CI` 在所有任务成功后通过。任务失败、取消或跳过都会使该检查失败。分支保护可将其设为必需检查；能否启用保护取决于仓库套餐。

`frontend-build` 保存构建产物，`browser-*` 保存本次运行新生成的截图、JSON 报告及经过脱敏的服务日志，保留 7 天。历史验收截图不作为本次 CI 的通过证据；运行目录、认证入口、cookie、企业配置和 dsh home 不上传。CI 不需要企业 Supabase 或模型密钥。

本地源码检查：

```powershell
npm ci --prefix frontend --ignore-scripts --no-audit --no-fund
npm ci --prefix integrations/dsh-workbench --ignore-scripts --no-audit --no-fund
node --test frontend/tests/*.test.mjs integrations/dsh-workbench/test/*.test.mjs docs/prototypes/tests/*.test.cjs
npm run build --prefix frontend
npm run typecheck --prefix integrations/dsh-workbench
npm run setup --prefix integrations/dsh-workbench
npm run build:platform --prefix integrations/dsh-workbench
```

本地浏览器检查：

```powershell
npm ci --prefix .github/ci --ignore-scripts --no-audit --no-fund
cd .github/ci
npm exec -- playwright install chromium
cd ../..
node .github/ci/run-browser.mjs prototype-ontology
node .github/ci/run-browser.mjs prototype-application
node .github/ci/run-browser.mjs prototype-data-shared
node .github/ci/run-browser.mjs prototype-ai
node .github/ci/run-browser.mjs platform
```

`platform` 需先完成上述源码构建，且 3101、5174 端口空闲。入口遇到端口占用直接失败，保留现有服务；结束时只关闭本次创建的进程。默认工作区的 Documents 目录通过官方 `api-workspace-controller.documentsDirectory` 配置指向本次 dsh home 内，不依赖 runner 的桌面 Documents 设置。建议在独立工作树运行，报告仍会写入各测试原有的 `verification/` 目录。Linux 首次安装 Chromium 时用 `playwright install --with-deps chromium`。

这些检查证明前端与明确的协议 fixture 能运行；企业认证、真实模型和业务后端接入仍需各自的验收证据。
