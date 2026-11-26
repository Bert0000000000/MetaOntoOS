STATUS: DONE

# Addendum 11 · Round6 独立复核（A8 / A10·F5 / E4）

- 复核时间：2026-11-26T08:35+08:00
- 复核角色：product-acceptance（独立产品验收；不改产品代码、不提交、不重启）
- 产品代码 HEAD：`77f95cf271ca8efa94ef17cb2c439c20966853c8`
- 运行态：3103/3104 healthy；`runningRevision=db484cdfea25b914a8b1df346ab45a6f1695e8b6`，`currentRevision=77f95cf271ca8efa94ef17cb2c439c20966853c8`
- 复核范围：A8 版本对比；A10 影响分析 / F5 版本过渡；E4 DSH 升级无回归与个人沙箱；A3/B2 是否仍阻断

## 11.1 结论

| 项 | 复核前 | 本次判定 | 说明 |
| --- | --- | --- | --- |
| A8 版本历史/比较 + 不可变 | PARTIAL | **PASS** | 独立 UI 探针通过；版本对比只读、无发布/回滚按钮；14/14 前端测试通过 |
| A10 影响分析覆盖下游消费方 | PARTIAL | **PARTIAL** | 23.2 草稿的 API 影响分析已含 data-service 消费者；但 active `snapshot-5` 与 `auto-23` 均超过 256 KiB，当前发布页影响摘要报 413，不能判 PASS |
| F5 影响分析→发布新版本→旧消费方过渡 | PARTIAL | **PARTIAL** | data-service 消费者已出现在 23.2 草稿影响分析；active 模型 UI 仍失败，且旧消费方过渡未演练 |
| E4 DSH 升级无回归、个人沙箱完好 | PARTIAL | **PARTIAL** | 功能/原生/沙箱检查通过；但运行中的 personal-runtime 容器仍是旧 127.0.0.1 HEALTHCHECK，`unhealthy`；`db484cdf` 只改了源码，镜像未重建 |
| A3 显式发布 already:true | PARTIAL | PARTIAL | 仍无第二次发布的运行态证据；非阻断 |
| B2 发布审计 old/new | PARTIAL | PARTIAL | 仍无 old/new 值证据；非阻断 |

**统计（53 项）：29 PASS / 24 PARTIAL / 0 BLOCKED / 0 FAIL。**
**总体验收：不通过。** 无 blocking finding；但 A10/F5/A11/C8/D4 等 P0/P1/P2 仍为 PARTIAL，不满足“所有 P0/P1 通过”，也不满足“有条件通过”的限定。

## 11.2 A8 · 版本对比独立复核（PARTIAL → PASS）

独立探针 `verification/2026-11-26-round1/tools/probe-a8-compare.mjs`，运行态 `db484cdf`，结果写入 `acceptance/a8-compare/result.json`：

- `versionTab=true`、`comparePanel=true`、`baseOptions=7`、`targetOptions=7`；
- 基准 `22`（rev23，已发布）→ 目标 `auto-23`（rev27，草稿）；
- `hasBase=true`、`hasTarget=true`、`hasDiff=true`；
- `mutatingButtons=0`、`readonly=true`；
- 差异渲染 18 项：对象类型 +5、属性 +13、关系 0。

前端测试：`node --test frontend/packages/workbench/tests/version-compare.test.mjs frontend/packages/workbench/tests/version-compare-panel.test.mjs` → 14/14 pass。

代码复核：`version-compare.ts` + `ModelVersionCompare.tsx` 按 id 比对对象类型/关系/属性，字段排序；页面只读，没有保存/发布/回滚操作；`sections` 不在对比范围内，这是范围说明，不是本次失败。

**判定：A8 PASS。** ACC-010 从“compare 缺失”关闭为 PASS/非阻断；保留范围 caveat：只比较 typed core，不比较 sections。

## 11.3 A10 / F5 · 影响分析独立复核（仍 PARTIAL）

### 11.3.1 API 正向证据

独立运行 `verification/2026-11-26-round1/tools/probe-a10-impact.mjs`（runtime `db484cdf`）：

- asset impact 200：包含 data-service consumer `8eb38e70-c223-4069-a2cc-0de5835c6d0e`；
- model impact（`local-ontology@23.2`）200：包含 semantic data-service `260b15d9-7577-466d-8e58-18aa6276e215` 与 asset data-service `8eb38e70…`；
- data-service consumer 数 3；
- 模型影响仍带 `ADDITIVE_TRUNCATED`：共 266 项新增定义，仅返回前 200 项；这是诚实截断，不是伪造完整。

后端定向测试：`npx tsx --test --test-concurrency=1 tests/data-impact-analysis.test.ts tests/model-impact.test.ts` → 15/15 pass，覆盖精确 source 匹配、草稿服务排除、无关类型排除、模型钉扎服务。

### 11.3.2 256 KiB 上限：当前 active 模型 UI 实际失败

独立尺寸/影响探针 `acceptance/round6-probes/a10-size.mjs` → `a10-size.json`（runtime `db484cdf`）：

| 版本 | 压缩后 candidateDefinition | `/data-api/impact/model` |
| --- | ---: | --- |
| `22` | 234,882 B | 200 |
| `23.1` | 236,565 B | 200 |
| `23.2` | 236,528 B | 200 |
| `auto-23` | 273,218 B | **413 `MODEL_IMPACT_TOO_LARGE`** |
| `snapshot-4` | 335,850 B | **413** |
| `snapshot-5` | 411,322 B | **413** |

运行态发布页（A8/A10 UI）直接显示：

> 数据中心消费者影响摘要
> 影响摘要读取失败：候选模型定义超过 256 KiB。发布前请到数据中心核对映射运行与应用动作。

`backend/src/data/impact-analysis.ts:482`：

```ts
if (Buffer.byteLength(JSON.stringify(values.candidateDefinition), 'utf8') > 256 * 1024) {
  throw new DomainError('候选模型定义超过 256 KiB。', 413, 'MODEL_IMPACT_TOO_LARGE');
}
```

而前端 `http-data-service.ts:1035` 只拒绝超过 512 KiB 的候选定义，因此 256–512 KiB 的模型会先通过前端校验、再被服务端 413 拒绝。

### 11.3.3 判定

- **A10 PARTIAL**：data-service consumer kind 已补齐，23.2 草稿 API 正向验证通过；但当前 active `snapshot-5`（411,322 B）和 `auto-23`（273,218 B）的发布页影响摘要实际返回 413，不能写成“影响分析可用”。错误文案是诚实的，没有把部分结果当完整，因此不是数据一致性问题，但仍是功能覆盖缺口。
- **F5 PARTIAL**：23.2 草稿影响分析已列 data-service 消费者；但 active 模型 UI 失败，且旧版本消费方过渡未演练。
- 新增 **ACC-033 P2**：影响摘要 256 KiB 上限导致 active 大模型 UI 失败；非阻断（诚实报错、无伪数据）。

## 11.4 E4 · DSH 升级与个人沙箱（仍 PARTIAL）

功能与沙箱证据 `acceptance/round6-probes/ai-dsh/e4-result.json`：

- `workbenchLoaded`、`themeServiceWorks`、`pluginServiceWorks`、`bundleServiceWorks`、`nativeSettingsWorks`、`workspacePickerConfined`、`personalRuntimeReady`、`noPageErrors`、`e4Overall` 均为 true；
- 插件 243 个（203 enabled），bundles 25，settings 11 个 namespace；
- `/metaontoos-platform/personal-runtime` 200 ready；
- 沙箱：uid/gid 1000、只读 rootfs、无 docker socket、`CapEff=0`、`NoNewPrivs=1`、seccomp 2、仅 workspace 可写。

镜像测试：`node --test integrations/dsh-workbench/test/personal-runtime-image.test.mjs` → 10 tests / 9 pass / 1 skip（win32 POSIX umask），exit 0。

但运行态容器证据：

- `docker-health.json`：`Status=unhealthy`，`FailingStreak=58`，最近 5 次探测 `ExitCode=1`、无输出；
- `docker-inspect.json`：容器 `/metaontoos-personal-412ae1eb045a-f77c564128f78337e53b`，镜像 `sha256:2d9a7d…`，创建于 `2026-11-25T23:13:12.759Z`，`Config.Healthcheck.Test` 仍是旧的 `connect(3080,'127.0.0.1')`；
- `healthcheck-repro.txt`：容器内 `127.0.0.1 → ECONNREFUSED`，`172.27.0.2 → connected`；
- `db484cdf` 已把 Dockerfile HEALTHCHECK 改为从 `os.networkInterfaces()` 取非 internal IPv4 再 `net.connect(3080,address)`，源码修复正确，但镜像未重建、容器未重启，运行态仍是旧健康检查。

**判定：E4 PARTIAL。** 功能回归、原生能力、个人沙箱均通过；但个人运行时容器 `unhealthy`（镜像未重建）是部署缺口，不能写成 E4 全通过。新增 **ACC-034 P2**，非阻断。

## 11.5 A3 / B2 是否仍阻断

- **A3 PARTIAL，非阻断**：`platform-service.ts:64-74` 的 `already:true` 代码存在，但未做第二次发布的运行态断言；属于证据缺口，不影响本轮修复结论。
- **B2 PARTIAL，非阻断**：共享配置历史有 who/when/target，但未见 old/new 值；属于审计字段缺口，不构成本轮 blocking。

当前 blocking findings = 0；总体验收仍为不通过，原因是“未全部通过”，不是因为存在 blocking 缺陷。

## 11.6 证据与命令

- `acceptance/a8-compare/result.json`、`ui.png`
- `node verification/2026-11-26-round1/tools/probe-a8-compare.mjs`
- `acceptance/round6-probes/a10-size.json`、`a10-size.mjs`
- `node verification/2026-11-26-round1/tools/probe-a10-impact.mjs`
- `acceptance/round6-probes/ai-dsh/{e4-result.json,docker-health.json,docker-inspect.json,healthcheck-source.txt,healthcheck-repro.txt,e4-probe.log}`
- `node --test integrations/dsh-workbench/test/personal-runtime-image.test.mjs`
- `npx tsx --test --test-concurrency=1 tests/data-impact-analysis.test.ts tests/model-impact.test.ts`（backend）
- 运行时截图：A8/A10 发布页（影响摘要 413 错误）

## 11.7 边界

- 未修改产品代码、未提交、未重启实例；只读取和写 `acceptance/**`。
- `snapshot-5` / `auto-23` 的 413 是当前实现上限下的真实行为；不据此推断发布/回滚逻辑错误。
- 旧消费方版本过渡仍没有运行态演练，F5 不能升级为 PASS。
- E4 的 healthcheck 修复需要重建镜像并在新容器上复核，当前不能以源码修复替代运行态健康证据。
