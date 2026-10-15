# 本体对象发布与草稿规则

用户确认：**对象目录中的每个本体对象分别发布版本，未发布的编辑均为草稿。** 此规则取代模型整体发布与语义独立发布。

## 发布边界

- 每个对象维护独立版本号。A v1.0 和 B v1.0 可以同时存在。
- 对象、属性、以该对象为起点的关系、所属动作、编排、绑定及规则保存到数据库草稿。其他对象的传入关系归起点对象维护和发布。
- 发布只冻结所选对象及上述内容；外部对象仅保存标识、名称、编码的引用说明，不包含其草稿定义。
- 关联语义可先保存并引用草稿；仅随本体发布生成固定语义副本。该副本标记所属本体与本体版本，没有独立发布入口。已有语义固定记录继续可读，不自动改写。
- 发布后继续编辑仍只改变草稿，正式查询默认读取该对象最后一次正式版本。发布 B 不改变 A 的正式版本。
- 发布核对凭据绑定对象、工作区及当前修订；正式历史不可通过普通保存修改。

## 删除与恢复

- 删除属性或定义可以改变草稿；历史保留旧定义，不作为阻止草稿编辑的依赖。当前草稿中的有效依赖仍须先解除。
- 删除已发布对象的草稿后，其正式版本继续有效，版本页显示待发布删除。发布删除生成不可变的删除版本，显式版本查询仍可读取此前历史。
- 恢复某对象的历史只生成该对象的新草稿，保留其他对象、来源副本及发布历史。删除版本本身不能作为恢复来源。
- 原有模型整体发布记录仅作只读历史，不自动拆成正式对象版本。

## 页面行为

目录和对象详情显示未发布、已发布版本、有未发布变更。四步创建完成后进入目录草稿，不等于正式发布。全局版本页先选择本体；对象版本页固定当前本体，两处使用相同发布、比较和恢复流程。语义页可编辑草稿、查看随本体冻结的副本，发布操作统一跳转本体版本页。

## 验收要求

用 UUID 独立 Supabase 工作区验证：A 发布时 B 仍未发布；两者可使用相同版本号；A 修改属性/语义/绑定后正式读取不变；发布 A 下一版后正式读取改变；B 发布/恢复不改 A；旧核对凭据或其他对象核对凭据被拒绝；删除草稿、发布删除及恢复历史均持久化。API 重启并使用新浏览器核对 SQL 镜像和历史。保留已有正常数据、账号、配置和原生会话。

## Acceptance

- Frontend source tests: 175 passed; backend source/API tests: 73 passed. Type checks and frontend build passed.
- Real Supabase acceptance covered two objects with the same version, draft semantic freezing, current dependency protection, stale/cross-owner review rejection, scoped restore and deletion, immutable histories and transactional rollback.
- Native browser acceptance passed 22 main checks, then two further checks after replacing the API process and browser context; two read-only checks passed. Coverage includes all six navigation entries, nine object tabs, SQL/model-history readback, light/dark themes, keyboard focus and 390px layouts.
- UUID fixture rows and owned ports were cleaned up. Normal ontology, shared configuration, Auth and Storage inventories retained identical counts and hashes.
- Independent review findings for cross-owner restore protection, ambiguous semantic input versions and retained-editor owner disclosure were fixed and verified.
