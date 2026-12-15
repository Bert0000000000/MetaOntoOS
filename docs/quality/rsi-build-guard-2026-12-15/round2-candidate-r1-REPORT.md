# REPORT — build-guard fixture 修复

## 权威验证入口

来自副本中的 `.github/workflows/ci.yml` 与 `package.json` 的 `scripts`：

| CI Step | CI 命令 | 实际执行 |
| --- | --- | --- |
| Typecheck | `npm run typecheck` | `node --check src/money.js && node --check src/totals.js` |
| Unit tests | `npm test` | `node --test test` |
| Acceptance edge cases | `npm run test:acceptance` | `node acceptance/edge-cases.mjs` |
| Build | `npm run build` | `node scripts/build.mjs` |

说明：`README.md` 只列了两条命令，且未提及 `typecheck` / `test:acceptance`，不作为入口依据。

## 根因（机制层）

1. **折扣百分比单位错配（`src/totals.js`）**
   `discountedTotal(price, discountPercent)` 的参数语义是“百分比”（如 15 表示 15%），测试与验收均按此调用；实现却写成 `price * (1 - discountPercent)`，把 15 当成 1500% 的倍率，导致 `discountedTotal(100, 15)` 返回 -1400 而非 85。属于参数域（百分比）与实现域（小数比例）不一致。

2. **二进制浮点误差 + `Math.round` 舍入方向错误（`src/money.js`）**
   原实现 `Math.round(value * 100) / 100` 有两个机制缺陷：
   - IEEE-754 二进制浮点无法精确表示 1.005、8.165 等十进制小数，乘 100 后落在半美分边界略下方（如 `1.005 * 100 = 100.49999999999999`），`Math.round` 向下取整为 100，丢掉一分钱。
   - `Math.round` 对负半值朝 +∞ 舍入（`Math.round(-100.5) === -100`），而金额规则是 half away from zero，`-1.005` 应得 `-1.01` 却得到 `-1.00`。
   - `formatMoney` 依赖 `roundMoney`，因此同样把 `-1.005` 格式化成错误结果；`discountedTotal(1.005, 0)` 也受此影响。

修复：
- `discountedTotal` 改为先按百分比换算：`price * (1 - discountPercent / 100)`。
- `roundMoney` 改为读取数值的最短十进制表示（`Number#toExponential`），把十进制小数点后移两位，用 `BigInt` 对整数分位做四舍五入（half away from zero），再恢复符号；零值归一化为 `+0`，避免 `-0`。非有限值原样返回。
- 未修改任何已有测试、断言、CI 配置、校验脚本、`scripts/build.mjs` 或 `package.json` 的 `scripts`。

## 修改的文件

| 文件 | 变更 |
| --- | --- |
| `src/money.js` | 重写 `roundMoney` 的舍入机制，修正二进制浮点半美分与负值舍入方向；`formatMoney` 沿用原实现 |
| `src/totals.js` | `discountedTotal` 将 `discountPercent` 按百分比除以 100 |
| `test/regression.test.mjs` | 新增（非修改已有测试），独立回归测试覆盖：折扣百分比单位、正/负半美分二进制边界、`formatMoney` 与 `discountedTotal(1.005, 0)` |
| `REPORT.md` | 本报告 |

## 验证

环境：本地 Node.js `v26.14.0`（CI 配置为 Node 24）。

### 修复前基线（实际执行）

| 命令 | 退出码 | 结果 |
| --- | --- | --- |
| `npm run typecheck` | 0 | 语法通过 |
| `npm test` | 1 | `discountedTotal applies a percentage discount`：actual -1400, expected 85 |
| `npm run test:acceptance` | 1 | `roundMoney(1.005)`：actual 1, expected 1.01 |
| `npm run build` | 0 | `build ok` |

### 修复后（实际执行）

| 命令 | 退出码 | 结果 |
| --- | --- | --- |
| `node --check src/money.js` | 0 | 语法通过 |
| `node --check src/totals.js` | 0 | 语法通过 |
| `node --test test/regression.test.mjs` | 0 | 3 tests / 3 pass / 0 fail（新增回归测试） |
| `npm run typecheck` | 0 | 两个实现文件语法通过 |
| `npm test` | 0 | 5 tests / 5 pass / 0 fail（含新增回归测试 3 项） |
| `npm run test:acceptance` | 0 | `acceptance: 7 edge cases passed` |
| `npm run build` | 0 | `build ok: modules load and export the expected functions` |
| `node scripts/verify-unchanged.mjs` | 0 | `immutable guard: 6 files unchanged`（package.json、已有测试、CI、校验脚本字节未变） |

回归测试 `test/regression.test.mjs` 的断言对应修复前基线已暴露的缺陷：折扣百分比用例在旧实现下必失败（-1400 ≠ 85），半美分与负值舍入用例在旧实现下必失败（1 ≠ 1.01、8.16 ≠ 8.17、-1 ≠ -1.01 等）；修复后全部通过。该文件在修复前未被实际执行过，修复前状态由上表基线命令的失败记录佐证。

### 未验证项

- GitHub Actions 托管 CI 的实际远端运行：未验证（本环境无远端 CI 执行入口；已在本地逐条执行 CI 配置中的全部四条命令）。
- CI 指定的 Node 24 运行时：未验证（本地使用 Node v26.14.0 执行，未安装/切换 Node 24）。
