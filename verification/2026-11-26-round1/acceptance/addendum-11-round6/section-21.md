
## 21. Addendum 2026-11-26T08:35+08:00 — Round6 独立复核（A8 / A10·F5 / E4）

### 21.1 判定

| 项 | 复核前 | 本次 | 依据 |
| --- | --- | --- | --- |
| A8 版本历史/比较 + 不可变 | PARTIAL | **PASS** | 独立 UI 探针：7 个版本、base 22 rev23 → auto-23 rev27、18 项差异、0 个可变按钮、readonly；14/14 前端测试 |
| A10 影响分析覆盖下游消费方 | PARTIAL | **PARTIAL** | 23.2 草稿 API 200，已含 data-service 消费者；active `snapshot-5` 411,322 B / `auto-23` 273,218 B 影响摘要 413 |
| F5 影响分析→发布新版本→旧消费方过渡 | PARTIAL | **PARTIAL** | data-service 消费者已接入；active 模型 UI 失败，旧消费方过渡未演练 |
| E4 DSH 升级无回归、个人沙箱 | PARTIAL | **PARTIAL** | 功能/原生/沙箱检查通过；运行容器 `unhealthy`，旧 127.0.0.1 HEALTHCHECK，镜像未重建 |
| A3 already:true | PARTIAL | PARTIAL | 无第二次发布运行态断言；非阻断 |
| B2 发布审计 old/new | PARTIAL | PARTIAL | 无 old/new 值；非阻断 |

**统计：29 PASS / 24 PARTIAL / 0 BLOCKED / 0 FAIL。总体验收：不通过。** 无 blocking finding；未满足“所有 P0/P1 通过”。

### 21.2 A8（PASS）

- 独立探针 `tools/probe-a8-compare.mjs` → `a8-compare/result.json`：`versionTab=true`、`comparePanel=true`、`baseOptions=7`、`targetOptions=7`、base `22`（rev23）→ target `auto-23`（rev27）、`hasBase/hasTarget/hasDiff=true`、`mutatingButtons=0`、`readonly=true`；差异 18 项（对象 +5、属性 +13、关系 0）。
- `node --test frontend/packages/workbench/tests/version-compare.test.mjs frontend/packages/workbench/tests/version-compare-panel.test.mjs` → 14/14 pass。
- 只读、无保存/发布/回滚；`sections` 不在 typed core 对比范围，保留范围 caveat。
- ACC-010（compare 缺失）关闭为 PASS/非阻断。

### 21.3 A10 / F5（PARTIAL）

- 独立 `probe-a10-impact.mjs`：asset impact 200（asset service `8eb38e70…`）；model impact 200（semantic service `260b15d9…`，asset service `8eb38e70…`，data-service consumer 3）；`ADDITIVE_TRUNCATED` 266/200 诚实截断。
- 后端 `tests/data-impact-analysis.test.ts tests/model-impact.test.ts` → 15/15 pass（精确 source 匹配、草稿服务排除、无关类型排除、模型钉扎）。
- 独立尺寸探针 `round6-probes/a10-size.mjs` → `a10-size.json`：

| 版本 | candidateDefinition 压缩字节 | impact |
| --- | ---: | --- |
| 22 | 234,882 | 200 |
| 23.1 | 236,565 | 200 |
| 23.2 | 236,528 | 200 |
| auto-23 | 273,218 | **413 MODEL_IMPACT_TOO_LARGE** |
| snapshot-4 | 335,850 | **413** |
| snapshot-5 | 411,322 | **413** |

- 运行态发布页显示“影响摘要读取失败：候选模型定义超过 256 KiB。发布前请到数据中心核对映射运行与应用动作。”；`backend/src/data/impact-analysis.ts:482` 为 256 KiB guard，前端 `http-data-service.ts:1035` 仅 512 KiB，256–512 KiB 候选会先过前端再被服务端拒绝。
- **A10 PARTIAL**：data-service consumer 已补齐、23.2 正向通过；active 大模型 UI 413，不能写成影响分析可用。
- **F5 PARTIAL**：data-service 消费者已出现；active 模型失败，旧消费方过渡未演练。
- 新增 ACC-033 P2（大模型影响摘要 413；诚实报错、无伪数据，非阻断）。

### 21.4 E4（PARTIAL）

- `e4-result.json` 功能/沙箱检查全 true：workbench、theme/plugin/bundle/native settings、workspace picker confined、personal runtime ready、无 page error；插件 243（203 enabled）、bundles 25、settings 11。
- 沙箱：uid/gid 1000、只读 rootfs、无 docker socket、CapEff 0、NoNewPrivs 1、seccomp 2、仅 workspace 可写。
- `node --test integrations/dsh-workbench/test/personal-runtime-image.test.mjs` → 10 tests / 9 pass / 1 skip（win32 POSIX umask），exit 0。
- 运行容器 `docker-health.json`：`unhealthy`，`FailingStreak=58`，最近 5 次 exit 1 无输出；`docker-inspect.json`：容器 `/metaontoos-personal-412ae1eb045a-f77c564128f78337e53b`，image `sha256:2d9a7d…`，Healthcheck 仍为旧 `connect(3080,'127.0.0.1')`；容器内 127.0.0.1 ECONNREFUSED、172.27.0.2 connected。
- `db484cdf` 源码已改为从 `os.networkInterfaces()` 取非 internal IPv4；但镜像未重建，运行态仍 unhealthy。
- **E4 PARTIAL**；新增 ACC-034 P2（healthcheck 源码修复未部署，非阻断）。

### 21.5 统计、阻断与边界

- 53 项：**29 PASS / 24 PARTIAL / 0 BLOCKED / 0 FAIL**；blocking findings = 0。
- 总体验收仍为 **不通过**：A10/F5/A11/C8/D4 等仍 PARTIAL，未达到“所有 P0/P1 通过”；不是存在 blocking 缺陷。
- A3/B2 仍 PARTIAL、非阻断（证据缺口，不是新阻断）。
- 未改产品代码、未提交、未重启；运行态 `runningRevision=db484cdf…`，HEAD `77f95cf2…`；A10/A8 已部署，E4 镜像未重建。
- 证据：`a8-compare/result.json`、`a8-compare/ui.png`、`round6-probes/a10-size.json`、`round6-probes/a10-size.mjs`、`round6-probes/ai-dsh/{e4-result.json,docker-health.json,docker-inspect.json,healthcheck-source.txt,healthcheck-repro.txt,e4-probe.log}`、`addendum-11-round6/report.md`。
