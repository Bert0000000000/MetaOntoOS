# 数据原型工作接口（实施约定）

供本轮分工使用；属于前端模拟实现接口，不是正式产品契约。

## 模块及状态

`assets/data-state.js`同时暴露`window.DataState`和CommonJS导出；不访问DOM或本地存储。

导出`createDemo()`、`dispatch(state, action, payload={}, context={})`、`query(state, options)`、`convert(value, mapping)`、`dependencies(state, collection, id)`。

`dispatch`在成功时原地修改state，返回`{ok:true,message,...}`；失败返回`{ok:false,message,errors?}`且不修改事实。返回涉及的`id`/`job`/`result`/`receipt`供界面定位。所有新增id由状态模块生成。

context为`{role:'editor'|'viewer'|'no-execute', saveFailure:false, applyFailure:false}`。viewer只读，no-execute可改专业配置、不能实施业务写。模拟读取不受维护权限限制；请求授权仍由payload明确携带。

state包含：

- schemaVersion:1；meta:{name,...}；sources:[]；assets:[]；jobs:[]；capabilities:[]；receipts:[]；events:[]；publishedModels:[]。
- source:{id,name,kind:'database'|'api'|'file'|'platform',address,credentialRef,scope,mode:'sync'|'live'|'both',version,status:'available'|'disabled'|'unavailable',checkStatus,readable,writable,...}。
- asset:{id,name,kind:'table'|'api'|'platform'|'documents',sourceId,entity,primaryKey,objectRef,modelVersion,status,fields:[{name,type}],mappings:[{id,sourceField,targetField,transform:'identity'|'date'|'number'|'unit',factor?,...}],records:[{id,values:{...},version,sourceRecordId,updatedAt,archived?,links?:[]}],files:[],quality:[],consumers:[],draftConfig:{mode,scope,frequency,incremental,limit,alert},effectiveConfig:{...},configVersion,configHistory:[],structureVersion,...}。
- asset.records的values包括id/name/amount/date/status等通用字段；UI根据fields和values渲染，不依赖所有资产同构。
- job:{id,assetId,type,status,progress,checkpoint,configSnapshot,configVersion,batchId,startedAt,updatedAt,counts,events?,...}。
- capability:{id,name,sourceId,assetId,operation,input,output,limits,idempotent,readback,...}。
- receipt:{id,requestId,assetId,capabilityId,operation,target,status:'success'|'failure'|'partial'|'unknown'|'rejected',originalStatus,results:[],currentResults:[],targets:[],inputs,readback,modelVersion,recordVersion,verifications:[],...}。results保留原实施，currentResults保留当前核对，核对不再次写入。
- publishedModels为固定明确已发布示例：{id,version,status:'published',fields,metrics,relations,...}；不能自动从本体草稿生效。

## 动作

| action | payload（标量字段除特殊说明） | 行为 |
| --- | --- | --- |
| source-save | id?,name,kind,address,credentialRef,scope,mode,version | 新建/编辑来源 |
| source-delete | id | 检查资产/能力引用 |
| source-status | id,status | 启停/失效，并显示作业影响 |
| connection-check | id,scenario:'success'|'credential'|'permission'|'failure' | 可见检查结果 |
| discover | sourceId | 返回固定结构，或登记到资产；UI依据返回信息定位 |
| asset-save | id?,name,kind,sourceId,entity,primaryKey,objectRef,modelVersion | 新建/编辑资产，示例结构初始化 |
| asset-delete | id | 消费者/作业/能力引用检查 |
| mapping-save | assetId,id?,sourceField,targetField,transform,factor? | 新建/编辑技术映射 |
| mapping-delete | assetId,id | 移除映射 |
| config-save | assetId,mode,scope,frequency,incremental,limit,alert | 只保存待应用修订 |
| config-apply | assetId | 核对→应用新版本；失败保留旧版，运行快照不变 |
| structure-change | assetId | 模拟源字段删除/类型变化，记录影响 |
| sync-start | assetId,incremental?,scenario:'success'|'failure'|'partial' | 创建运行批次，冻结配置 |
| job-pause / job-resume / job-step | id | 暂停、从检查点恢复、推进模拟批次；step产生源变更/删除/重复示例，去重 |
| job-save | id,frequency,limit,alert | 专业调度/限制/告警配置 |
| query | assetId,filter?,sort?,direction?,page?,pageSize?,aggregate?,metric?,scenario:'success'|'timeout'|'unavailable'|'partial'|'denied' | 保存查询作业与结果；读取可调用纯query |
| quality-check | assetId | 四类技术检查写入asset.quality |
| quality-note | assetId,index,note | 核对解释，不修改原事实 |
| capability-save / capability-delete | id?,name,sourceId,assetId,operation,input,output,limits,idempotent,readback | 能力维护与依赖检查 |
| record-request | assetId,requestId,operation:'create'|'update'|'link'|'unlink'|'import'|'archive'|'delete',recordId?,values?,expectedVersion?,modelVersion,authorized:true,confirmed:true,targetId?,records? | 应用协调后的请求；校验后改示例事实并回执；失败不改 |
| operation-request | assetId,capabilityId,requestId,authorized,confirmed,modelVersion,params:{targetId,status?},targets?:[{targetId,authorized:true}],scenario:'success'|'failure'|'partial'|'unknown' | 参数满足能力契约；目标集合逐项授权，partial要求至少两项；源实施结果不判业务完成，重复幂等有边界 |
| operation-verify | id,scenario:'success'|'failure'|'unknown' | 只核对回执，不再次写，不重复实施 |
| file-add | assetId,name,type,size,content,scope,duplicate:'reject'|'version',scenario:'success'|'failure'|'cancel' | 内置示例文件模拟上传 |
| file-status | assetId,id,status:'available'|'unavailable',newVersion? | 资料版本更新/失效，保留历史 |

`query`返回`{ok,rows,total,page,pageSize,aggregate,complete,gaps,source,queriedAt,latency,scope,modelVersion,configVersion,message}`，聚合针对明确筛选集合；partial、denied、timeout不可伪装为完整零值。`convert`返回`{ok,value,error?}`，原始值不变。

生效配置包含mappings、structure、structureVersion快照。已发布metric优先于临时aggregate；限额截断先限定明确读取集合，结果complete=false并附limit缺口。job.schedule是明示运行限制覆盖，不修改configSnapshot，超限生成告警示例事件。来源scope缩减使不匹配的旧配置和旧批次失效。平台内记录不得调用sync-start或通过历史技术批次推进。

固定凭据检查使用明确的示例可读/可写能力；来源专业配置readable/writable的显式限制仍有效。能力输入输出接受字段数组、有效JSON数组或逗号字段清单，保存后规范为字段数组。

具体返回扩展可加字段，但不要删改约定；必要变化先消息通知主代理和界面实现者。界面可以从数据模块获得较完整的错误，不能用成功toast掩盖未实现的动作。
