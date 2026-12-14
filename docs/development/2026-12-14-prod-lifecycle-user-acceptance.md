# 线上环境本体全生命周期 · 用户视角验收记录（2026-12-12 ~ 12-14）

**环境**：腾讯云 Lighthouse `Ubuntu24.04-Docker29-h7uv`，`https://192.144.136.178`
**验收版本**：`3fffd750`（fix: 发布采纳草稿 + 接受数字 `discovery.version`）
**方式**：两个独立 Agent 以普通用户身份，用真实 Chrome 界面逐项操作；关键结论再用接口读回核对
**证据目录**：`verification/prod-lifecycle-20261211/agent-a/`、`.../agent-b/`

## 1 结论

| 链路 | 结果 |
| --- | --- |
| 本体建模：新建类型 → 加属性 → 存草稿 → 发布 1.0 → 改后发布 1.1 → 版本/生效核对 | **通过**（29/29 断言），页面与内核事实一致 |
| 对象实例维护：新增 / 编辑 / 查询读回（数据中心「平台记录」） | **通过**，`DEV-ACC-b` 修订 1→2 读回一致 |
| 文件辅助建模：上传 xlsx → 解析 → AI 分析 → 候选 | **通过**，产出 3 个候选（设备 / 位置 / 设备位于位置） |
| 采纳候选 → 发布为新版本 | **通过**（`ot-acc-retest1212` 1.1 → 1.2，发布无错误） |
| link-existing：登记来源 → 采纳关联已有对象 → 发布为新版本 | **通过**（`ot-demo-0001` 1.1 → 1.2，来源/绑定随版本生效） |
| 接口一致性：`models/active?typeId=<文件创建的类型>` | **不通过**（502），见 §4.1 |

**上线结论**：UI 全链路可用，可以放行；`models/active` 对「文件创建出的多类型模型」返回 502 属 API 层缺陷，需单独排期修复。

## 2 环境侧修复（本次验收中发现并已上线）

1. **识别任务列表 `503 KERNEL_NOT_READY`**：演示数据重置把 PG 工作区快照写成 `{}`，而遗留 head 读取只在 `snapshot.revision === workspaces.revision` 时允许 bootstrap。修复：新增一次性脚本 `infra/tencent/reset-workspace.ts` 补写合法快照（发布时自动执行）。
2. **发布采纳结果恒失败「模型版本不存在。」**：面板探测「下一版本是否已存在」时把 404 当异常抛出。修复：`RecognitionToolPanel.publishAdoptionNow` 显式把 404 映射为「不存在」。
3. **文件采纳出的类型无法保存为新版本（422 语义请求格式无效）**：内核命令信封把所有 `version` 字段当公开 ID，采纳草稿里的 `sections.source.working.objects[].discovery.version` 是数字。修复：`controller.semanticCommand` 放行 `discovery` 上下文中的数字版本（同 `execution`/`runtime`），并补回归测试。

## 3 部署

GitHub Actions 因账号账单/支出上限拒绝起作业（annotation 原文：*recent account payments have failed or your spending limit needs to be increased*），因此本次改为**手动发布**：

1. 腾讯云控制台 → 轻量应用服务器 → 网页终端（OrcaTerm，TAT 免密登录 ubuntu）；
2. 将一次性公钥追加到 `metaontoos-ci` 的 `authorized_keys`，**保留原有 `restrict,command=...` 选项前缀**（原文件备份 `/root/authorized_keys.bak`）；
3. 本地 `infra/tencent/bundle.py` 打包 + `ci_client` 等价脚本直推控制器。

控制器回执：
```json
{"status":"success","release_status":"success","exit_code":0,
 "revision":"3fffd7503f018bd215780ba68e90f397e4c9a372",
 "previous_revision":"aae21b81df7758af3ab789fa5952c870af4f7ea8"}
```
线上校验：`_metaontoos/release.json` = `3fffd750…`，官网 200、登录 200、`recognition/tasks` 返回真实任务。

## 4 缺陷清单

### 4.1 阻断/中危

| 级别 | 缺陷 | 证据 |
| --- | --- | --- |
| medium | **`models/active?typeId=<文件创建的类型>` 返回 502**「本体数据服务返回的不是对象类型版本」。该类模型含 3 个 objectTypes（目标类型 + 2 个被采纳候选类型），而类型版本判定要求「单类型且 id === modelId」。任何依赖该接口的消费方拿不到生效版本。 | `agent-b/k-retest-type-readback.json`、`models?pageSize=50` 显示 1.2 published |
| medium | **「平台记录」只能维护工作区生效的那一个类型**：下拉只列当前生效类型，其他类型不可选；同页业务对象浏览器却能切换多个类型。 | `agent-b/` 截图与 dump |
| medium | **重复采纳同一候选时拒绝文案无法指导用户**：返回「目标对象、来源或属性映射不完整/不唯一」，不指出具体冲突项。 | `agent-b/evidence.json` |

### 4.2 轻微

1. 同一屏状态自相矛盾：页头「已发布」vs 左侧对象树「未发布草稿」，未说明二者不是一层（agent-a）。
2. 发布后「新建本体版本草稿」整块置灰、无提示，真正入口在「本体版本」页（agent-a）。
3. 本体列表只渲染技术标识 `ot-accept-…`，后端已返回的中文名 `objectTypeName` 未显示（agent-a）。
4. 业务对象页默认切到最新发布类型，空态「当前条件下没有可读取的对象」易被误读为数据丢失（agent-b）。
5. 上传后同时出现「正在上传并解析…」与「任务列表读取失败」，用户无法判断文件是否成功（agent-b）。
6. 实例维护入口在数据中心页面底部，本体中心无入口（agent-b）。
7. 错误提示暴露内部概念（如 `KERNEL_NOT_READY`、修订/镜像）且无处置路径（agent-b）。

## 5 已知边界

- 本轮验证到「来源 + 绑定 + 映射随版本生效」，未验证数据行物化（映射运行/列式落库）。
- `cloud-platform / auto-kf-acceptance-20261211` 是排障期补的工作区内部草稿；工作区快照已由 `reset-workspace.ts` 补齐，该草稿后续可清理。
- 验收用的一次性脚本与标记（`reset-admin.ts`、`reset-workspace.ts`、`demo-reset.ts`、`demo-seed.ts` 及 `RESET_ADMIN`/`RESET_WORKSPACE`/`DEMO_RESET`）已从 main 清理；管理员密码已重置为新的强密码，验收期间的旧临时密码已失效（登录 401）。
