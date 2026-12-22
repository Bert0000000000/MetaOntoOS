# 应用交付原型验证报告

- 时间：2026-12-22T14:33:36.427Z
- 结果：**20/20 通过**，失败 0
- 产物：`docs/prototypes/application-generation-demo.html`（292103 bytes）
- SHA-256：`ec1ce84fd692cfbbba4a4977d42e9e6547755760a3e96df304be9cf932231a81`
- 边界：离线单文件交互原型；不启动真实 DSH、不调用模型、不写入真实业务系统。

## 检查结果

| # | 检查项 | 结果 |
| --- | --- | --- |
| 01 | 构建产物自包含、离线、无宿主写入，并同步包含有界覆盖层样式 | 通过 |
| 02 | FDE 工作台是有界交付目录：六项目、六个唯一 DSH 工作区、无嵌套会话框架 | 通过 |
| 03 | FDE 项目状态筛选、关键词搜索、空态与清除筛选 | 通过 |
| 04 | DSH 交接须显式确认：弹窗带工作区与上下文，确认只交接不跳转、不创建会话 | 通过 |
| 05 | 新建交付项目校验、唯一工作区分配、未交付前不进入应用中心 | 通过 |
| 06 | 应用中心只展示四个已交付可运行版本，筛选与搜索真实联动 | 通过 |
| 07 | 进入应用为独立有界运行窗口：默认业务前台，不出现 FDE、DSH 或全局导航；退出保留筛选 | 通过 |
| 08 | 候选验收独立于应用中心：可试办、不改变应用中心，退出返还焦点 | 通过 |
| 09 | 候选发布必须人工确认与命名校验；新应用以试运行进入中心 | 通过 |
| 10 | 已有应用的候选升级需要确认，名称只读，发布后中心版本更新 | 通过 |
| 11 | 应用内运行管理可达全部五个页签，且运行态回项目仍走显式 DSH 交接 | 通过 |
| 12 | 暂停/恢复对外服务须显式确认、阻断业务动作并写入审计 | 通过 |
| 13 | 应用内 Agent 隔离在运行态：覆盖层不出运行窗口，先草稿、取消不留痕、确认才回执 | 通过 |
| 14 | 应用 Agent 配置校验、保存生效且只影响当前应用 | 通过 |
| 15 | 桌面原型无未命名控件，弹窗焦点可预测，重置恢复初始业务数据 | 通过 |
| 16 | 390×844 移动端 FDE 与导航：无横向溢出，工作区交接替代旧会话栏 | 通过 |
| 17 | 390×844 移动端进入独立运行窗口：默认业务前台，五管理页签可达且无横向溢出 | 通过 |
| 18 | 390×844 移动端交接弹窗与新建交付项目表单不溢出、操作按钮在视口内 | 通过 |
| 19 | 1024×768 FDE 有界窗口、应用中心与运行管理保持可用，管理操作可滚动抵达 | 通过 |
| 20 | 全流程浏览器控制台零 error、零未捕获异常 | 通过 |

## 截图

- [01-fde-projects-desktop.png](screenshots/01-fde-projects-desktop.png)
- [02-fde-filter-acceptance-desktop.png](screenshots/02-fde-filter-acceptance-desktop.png)
- [03-dsh-handoff-modal-desktop.png](screenshots/03-dsh-handoff-modal-desktop.png)
- [04-new-project-modal-desktop.png](screenshots/04-new-project-modal-desktop.png)
- [05-fde-created-project-desktop.png](screenshots/05-fde-created-project-desktop.png)
- [06-application-center-desktop.png](screenshots/06-application-center-desktop.png)
- [07-application-center-empty.png](screenshots/07-application-center-empty.png)
- [08-runtime-business-desktop.png](screenshots/08-runtime-business-desktop.png)
- [09-candidate-preview-desktop.png](screenshots/09-candidate-preview-desktop.png)
- [10-publish-confirm-modal-desktop.png](screenshots/10-publish-confirm-modal-desktop.png)
- [11-application-center-published-desktop.png](screenshots/11-application-center-published-desktop.png)
- [12-update-confirm-modal-desktop.png](screenshots/12-update-confirm-modal-desktop.png)
- [13-runtime-admin-overview-desktop.png](screenshots/13-runtime-admin-overview-desktop.png)
- [14-runtime-admin-members-desktop.png](screenshots/14-runtime-admin-members-desktop.png)
- [15-runtime-admin-agent-desktop.png](screenshots/15-runtime-admin-agent-desktop.png)
- [16-runtime-admin-data-desktop.png](screenshots/16-runtime-admin-data-desktop.png)
- [17-runtime-admin-audit-desktop.png](screenshots/17-runtime-admin-audit-desktop.png)
- [18-pause-confirm-modal-desktop.png](screenshots/18-pause-confirm-modal-desktop.png)
- [19-runtime-admin-paused-desktop.png](screenshots/19-runtime-admin-paused-desktop.png)
- [20-runtime-business-paused-desktop.png](screenshots/20-runtime-business-paused-desktop.png)
- [21-runtime-admin-audit-after-control-desktop.png](screenshots/21-runtime-admin-audit-after-control-desktop.png)
- [22-runtime-agent-drawer-desktop.png](screenshots/22-runtime-agent-drawer-desktop.png)
- [23-runtime-agent-draft-desktop.png](screenshots/23-runtime-agent-draft-desktop.png)
- [24-runtime-agent-receipt-desktop.png](screenshots/24-runtime-agent-receipt-desktop.png)
- [25-runtime-admin-agent-desktop.png](screenshots/25-runtime-admin-agent-desktop.png)
- [26-runtime-agent-config-saved.png](screenshots/26-runtime-agent-config-saved.png)
- [27-mobile-fde.png](screenshots/27-mobile-fde.png)
- [28-mobile-application-center.png](screenshots/28-mobile-application-center.png)
- [29-mobile-runtime-business.png](screenshots/29-mobile-runtime-business.png)
- [30-mobile-runtime-admin.png](screenshots/30-mobile-runtime-admin.png)
- [31-mobile-runtime-agent.png](screenshots/31-mobile-runtime-agent.png)
- [32-mobile-dsh-handoff.png](screenshots/32-mobile-dsh-handoff.png)
- [33-mobile-new-project-modal.png](screenshots/33-mobile-new-project-modal.png)
- [34-fde-1024.png](screenshots/34-fde-1024.png)
- [35-application-center-1024.png](screenshots/35-application-center-1024.png)
- [36-runtime-admin-1024-reachable.png](screenshots/36-runtime-admin-1024-reachable.png)
