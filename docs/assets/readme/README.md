# README 界面截图素材

本目录保存根目录 [README](../../README.md) 中「界面样例」一节引用的截图。图片均为平台实际运行页面的浏览器截图，不是设计稿或合成图；图中数据来自开发环境的本地示例或隔离验收数据，不代表生产部署或真实企业数据。

## 素材来源

| 文件 | 页面 | 采集日期 | 来源 |
| --- | --- | --- | --- |
| `website-home.png` | 官网首页（1440×960） | 2026-11-04 | 固定开发环境 `http://127.0.0.1:3103/` 实际浏览器采集 |
| `website-login.png` | 登录平台（1440×960） | 2026-11-04 | 固定开发环境 `http://127.0.0.1:3103/login` 实际浏览器采集 |
| `website-home-mobile.png` | 移动端官网（390×844） | 2026-11-04 | 同上，390×844 视口采集 |
| `platform-home.png` | 平台首页（本体星图） | 2026-10-17 | `integrations/dsh-workbench/verification/orbit-home/desktop-initial.png` |
| `ontology-center.png` | 本体中心对象目录与建模 | 2026-10-15 | `integrations/dsh-workbench/verification/ontology-persistence/directory-initial.png` |
| `data-center.png` | 数据中心对象读取与来源追溯 | 2026-10-25 | `docs/verification/2026-10-25-data-mapping-governance/source-history-desktop.png` |
| `ai-center.png` | AI 中心模型登记 | 2026-10-15 | `integrations/dsh-workbench/verification/ai-service/model-registry/model-saved-desktop.png` |
| `shared-config.png` | 共享配置成员与身份 | 2026-10-15 | `integrations/dsh-workbench/verification/shared-service/members-initial.png` |
| `application-center.png` | 应用中心页面设计（交互原型） | 2026-10-14 | `integrations/dsh-workbench/verification/page-design/live-light/application-designer-light.png` |

`website-*` 为面向 README 的现场采集；其余图片取自既有验收目录中已提交的实际运行截图，复制到本目录以保证 README 链接稳定。原始验收记录与完整报告仍保留在对应目录。

## 采集边界

- 截图使用开发环境的隔离或示例数据；本地预览与验收环境不建立企业账号身份，不能作为企业认证或生产部署证据。
- 2026-10-18 起产品界面品牌名调整为 HuntianOS；部分 10 月中旬的验收截图采集时仍显示 MetaOntoOS，页面结构与功能以当前源码和对应验收记录为准。
- 应用中心截图来自交互原型（页面明确标注“原型 · 示例数据”），不代表真实业务写执行已实现。
- 截图不包含账号密码、API Token、数据库凭据或私有 Feishu 内容。

## 刷新方式

- 官网与登录：在固定开发环境运行后，用浏览器按 1440×960（移动端 390×844）打开对应地址重新截图。
- 工作台页面：按各验收目录 README 中的复跑命令重新采集，将对应 PNG 复制到本目录并更新上表。
