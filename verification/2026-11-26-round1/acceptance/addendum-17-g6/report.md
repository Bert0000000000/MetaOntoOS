STATUS: DONE

# Addendum 17 — G6 仓库卫生独立复核（2026-11-26T10:20+08:00）

## 触发与范围

lead m03528 要求独立复核 G6：工作区 `D:\Hermes\Workspace\10_Projects\MetaPlatform-Ontology`，分支 `audit/round1-2026-11-26`，HEAD=运行态=`b9436bf7`，3103/3104 healthy。只写 `verification/2026-11-26-round1/acceptance/**`；不改产品代码、不提交、不重启、不合并。

## 环境

```text
npm run dev:status --silent
sourceRoot       D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology
currentRevision  b9436bf7ee249beaf5f5952ffa740d5bcc357c40
runningRevision  b9436bf7ee249beaf5f5952ffa740d5bcc357c40
platformRunning  true
apiRunning       true
```

`git rev-parse HEAD` = `b9436bf7ee249beaf5f5952ffa740d5bcc357c40`，与运行态一致。

## 探针与独立核对

### 1. 探针

```bash
node verification/2026-11-26-round1/tools/probe-g6-hygiene.mjs
```

- exit 0，verdict `true`。
- `checks.cleanWorkingTree=true`，`headMatchesRunning=true`，`conventionalCommits=true`，`noForbiddenCredentialFiles=true`。
- `porcelain` 仅 `?? verification/2026-11-26-round1/acceptance/g6-hygiene/`；`unexpectedWorkingTreeEntries=[]`。
- 输出保存于 `acceptance/g6-hygiene/result.json`（未跟踪，探针自身产物）。

### 2. 工作树逐文件核对

```bash
git status --porcelain -uall
# ?? verification/2026-11-26-round1/acceptance/g6-hygiene/result.json

git diff --stat
# (empty)

git diff --cached --stat
# (empty)
```

`-uall` 确认目录内只有 `result.json`，没有其他未跟踪文件；已跟踪文件无修改、无 staged diff。该未跟踪文件是本轮 G6 探针自己的证据产物，符合“只包含本轮文件”，不构成卫生违规。

> 时点说明：以上 `git status` 是探针运行时的快照。随后按验收要求写入本轮 `acceptance/**` 证据，最终工作树只增加 acceptance 下的本轮文件/修改（`M coverage.json`、`M findings.json`、`M report.md`、`?? addendum-17-g6/`、`?? g6-hygiene/result.json`），无产品代码改动。探针自带的 `cleanWorkingTree` 白名单只允许其自身输出，若在验收证据写入后重跑，会把 acceptance 证据计为 unexpected；因此 G6 判定采用“复核时点”快照，写入后的 acceptance 差异不属于产品/仓库卫生回归。

两个历史未跟踪脚本已由 `301046fd test(dev): add phase5 local verification scripts` 纳入版本库：

```text
backend/scripts/rehearse-g5-models.ts
scripts/verify-phase5-local.ps1
```

`git ls-files` 可确认两者均被跟踪。

### 3. Conventional Commits

```bash
git log fe794d58..HEAD --pretty=%s
```

- 共 **41** 个提交，非 Conventional 提交 **0**。
- 探针抽样的最近 12 个提交 `nonConventional=[]`。
- 直接看到的关键提交：`b9436bf7 test(verification): ...`、`301046fd test(dev): ...`、`4ae0a76e docs(verification): ...`、`d879b6d8 fix(quality): ...`、`4ac0bbc3 fix(data): ...`。

### 4. 凭据文件

```bash
git ls-files | Select-String -Pattern '(^|/)\.env(\.|$)|\.(pem|p12|pfx|jks|key|crt|cer|der|ppk)$|(^|/)(id_rsa|id_ed25519|\.netrc|credentials|secrets?|kubeconfig)(\.|$)|token|password|api[-_]?key|vault'
```

- 没有 `.env` / `.pem` / `.p12` / `.jks` / `id_rsa` 等凭据文件被跟踪。
- 仅命中 4 个代码/样式/截图路径：`backend/src/shared/vault.ts`（代码）、`frontend/apps/website/src/styles/tokens.css`（CSS token）、`integrations/dsh-workbench/personal-runtime/credentials.mjs`（运行时凭据逻辑代码）、`integrations/dsh-workbench/verification/shared-service/credentials.png`（凭据引用 UI 截图，已查看，仅显示引用名/ID/状态，无可使用秘密）。
- 全仓库内容扫描（`BEGIN PRIVATE KEY`、`AKIA…`、`sk-…`、`ghp_…`、`xox…`）唯一命中是 `scripts/tests/quality-gate.test.mjs:50-52,153` 的**测试夹具字符串**，不是真实凭据。
- 运行期 `.local/` 已被 `.gitignore` 忽略，`git ls-files` 中无 `.local/` 或 `.agents/` 文件；`.agents/worktrees` 也有独立 ignore。磁盘上的本地 `.env`/快照属于私有运行目录，未进入版本库。

## 判定

- **G6 = PASS**。
- ACC-017 关闭（两个历史未跟踪脚本已纳入、工作树只剩 G6 本产物）。
- A–G 统计：**38 PASS / 15 PARTIAL / 0 BLOCKED / 0 FAIL**。
- 无 blocking finding；总体验收仍为 **不通过**（A9/A11/B6/C1/C2/C3/C8/C10/D1/D2/D3/D4/F4/F5/F6 等仍 PARTIAL，不满足“所有 P0/P1 通过”）。

## 证据索引

- `verification/2026-11-26-round1/acceptance/g6-hygiene/result.json`
- `verification/2026-11-26-round1/tools/probe-g6-hygiene.mjs`
- `git status --porcelain -uall`、`git diff --stat`、`git diff --cached --stat`
- `git log fe794d58..HEAD --pretty=%s`
- `git ls-files` 凭据扫描与内容扫描
- 提交 `301046fd`（历史脚本入库）、`b9436bf7`（G6 探针）
