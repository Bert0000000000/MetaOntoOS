# 本体模型工作区接入设计

用户在上一轮确认本体中心接入 Neo4j 内核、草稿/校验/发布/历史和数据中心模型消费，本轮以此为授权。该文档细化实现，不改变已经选定的数据库权威。基线 main `ad389d86`。

## 目标与产品边界

本体中心默认打开“本体模型”，管理 Neo4j 模型定义和版本；“既有建模”明确打开原有 PostgreSQL 建模和识别功能。两个入口不自动转换、合并或双写；识别/图表对象深链接继续定位既有建模。本轮不迁移已有业务数据，不实现来源关系导入、身份合并或图算法。

新工作区提供模型版本目录、创建草稿、编辑对象类型/属性/关系类型/关系属性/参与角色、保存、发布校验、显式发布、新版本复制以及指定修订历史读取。标识支持中文，使用内核现有 identifier，不另造 displayName 权威。对象属性和关系属性使用同一 PropertyDefinition（string/number/boolean/date/enum/reference + required），关系属性描述关联本身（如 BOM 单台用量），关系实例的值随修订保存；角色保留 objectTypeIds、min、max、可选 maxRelationsPerObject。发布记录只读，复制到新版本后修改。

目录、保存、校验、发布和操作核对都通过平台当前账号和 Shared 授权。浏览器不能提交 workspace/principal/数据库地址。未配置服务显示可重试状态；不得降级到本地假模型或旧存储。

## 服务契约

在现有 `/api/ontology/kernel` 和严格宿主 `/metaontoos-platform/ontology-kernel-api` 增补：

- `GET /models?page=1&pageSize=20[&dataRevision=R]`：返回 `engine:'neo4j'`、`dataRevision`、`authorizationRevision`、`items`、`pagination:{page,pageSize,total,totalPages}`。每条目录项为 `{modelId,version,digest,revision,status,active}`。包括当前草稿和已发布版本。每页最大 50，页码最大 1000000；稳定排序 modelId/version。空目录一页，越界明确拒绝。Graph 修订变化返回 409，不输出混合结果。
- `POST /models/:modelId/versions/:version/check`，JSON `{expectedRevision:number}`：在当前 model:read 授权下读取固定草稿，检查预期修订并调用同一 `validateModel(definition,true)`。返回 `{model:{modelId,version,digest},revision,status,valid,issues:[{code}]}`；结构无效产生业务校验结果，找不到/修订冲突/服务异常分别拒绝。无 Graph 写入或操作标记。发布仍使用已有 publishModel 命令，并由后端再次校验和原子切换 active。
- 已有 `GET /models/:modelId/versions/:version[?revision=N]`、`POST /commands`、`GET /operations/:id` 保留。

新增存储可选 `listModels({offset,limit}):Promise<{items:ModelRecord[];total:number}>` 能力。列表在 model:read 授权后访问，逐模型检查权限，最终重查授权/租约和 Graph 修订；旧仅内核适配器不强制实现浏览能力。全部响应限制 2 MiB，命令和校验体限制 64 KiB。同源、身份头拒绝、严格路径、查询和字段校验继续生效。

前端契约在独立 `ontology-kernel.ts` 中定义，不依赖 backend 源码。HTTP 客户端严格校验响应形状、请求身份/版本/修订、目录唯一性和分页、SHA256 定义摘要、命令回执。只接受同源规范 baseUrl。

## 写入与交互

每次保存/发布固定 operationId、expectedRevision、kind、payload；发送后输入冻结到结果确认。传输失败或响应无效视为 unknown，保留同一命令供操作读回；读不到标记仍是未确认，不能声称回滚。本轮页面仅按原 operationId 查询标记，标记不存在时保持冻结并可继续查询；不提供页面重发入口。内核同 ID 幂等能力保留，后续重发入口不得换 ID 或改变原载荷。已知 conflict/rejected 显示原因并保留输入，重读与放弃由用户操作。committed 以后核对指定新修订，失败时保留“提交已确认，读回待恢复”，不能重发新命令。

校验绑定已保存的 definition/revision/digest。未保存的修改不允许发布；更改任一输入使旧校验失效。查看历史记录为只读，不得用历史 revision 直接覆盖当前草稿。模型/版本切换时未保存输入必须明确保留或放弃；请求取消和 generation 令牌防止晚到结果覆盖新选择。账号变化立即清理记录和 pending operation，禁止保存跨账号缓冲。页面重载前有未保存/未核对操作时提示；不向 localStorage 写模型或凭证。

数据中心仍读取同一 semantic catalog/mapping context；草稿不会出现为可写目标，发布后刷新即可出现。旧版本实例和关系保持自己的 ModelRef/固定对象修订，新版本不改写旧定义或事实。

## 验收

1. 服务、严格宿主、HTTP 客户端及页面测试验证草稿列表、权限撤销、修订冲突、只读历史、发布后不可变、校验失效、unknown 核对、账号隔离及晚到响应。
2. 独立账号/工作区/Neo4j namespace，在专用 PG 测试库中启动独立 API/UI，不修改 main 配置和既有预览。
3. 官方工作台页面创建“产品/供应商/供货”模型，编辑属性与角色，保存、校验、发布；数据中心刷新能选到这个精确模型并完成真实 HTTP 快照对象映射。已有服务创建合法关系，数据页查询角色/固定对象修订/历史；错误类型、基数和未发布写入拒绝。
4. 新版本发布后旧模型/对象/关系历史仍可读，API 重启后读回相同；桌面和手机布局、控制台和页面错误单列。记录提交/构建/运行摘要和实际截图，不把单测或 HTTP 200 称为全链路验收。
