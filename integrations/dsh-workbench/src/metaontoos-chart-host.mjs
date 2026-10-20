import {ontologyChart,providedChart,validateAgentChart} from '../../../frontend/packages/workbench/src/contracts/agent-chart.mjs';
import {ontologyPath,validateAgentPath} from '../../../frontend/packages/workbench/src/contracts/agent-path.mjs';
import {boundedJson} from './recognition-inference.mjs';
import {registerMetaOntoOSObjectQuery} from './metaontoos-object-query-host.mjs';
import {registerMetaOntoOSApplication} from './metaontoos-application-host.mjs';

const fail=(message='图表请求无效。',code='INVALID_CHART')=>Object.assign(new Error(message),{code});
const pathFail=(message='图谱路径请求无效。',code='INVALID_PATH')=>Object.assign(new Error(message),{code});
const instanceFail=(message='对象数据查询无效。',code='INVALID_OBJECT_DATA')=>Object.assign(new Error(message),{code});
const objectReadCodes=['PERSONAL_RUNTIME_UNAVAILABLE','PERSONAL_ACCOUNT_UNAUTHORIZED','PERSONAL_ACCOUNT_FORBIDDEN'];
async function objectReadRejection(response,signal){
 let payload;try{if(response.headers.get('content-type')?.includes('application/json'))payload=await boundedJson(response.body,64*1024,signal);else await response.body?.cancel();}catch(error){if(signal.aborted)throw error;}
 return {code:objectReadCodes.includes(payload?.code)?payload.code:[401,403].includes(response.status)?'OBJECT_DATA_BUSINESS_READ_REJECTED':'OBJECT_DATA_UNAVAILABLE',status:response.status};
}
function instanceSummary(data,bindings,sources){
 const local=data.localData,rawFiles=Array.isArray(local?.files)?local.files:[];
 const files=rawFiles.map(file=>({name:file.name,previewStatus:file.previewStatus,sheets:(Array.isArray(file.tables)?file.tables:[]).map(table=>{
  // A saved sample or one page of rows never establishes the full row count.
  const value=table.pagination?table.pagination.scope==='original'?table.pagination.totalRows:null:table.dataRowCount;
  return {sheet:table.sheet,totalRows:Number.isSafeInteger(value)&&value>=0?value:null};
 })}));
 // Local previews enumerate adopted files, not every modeled source. A bound
 // inline/unresolved source cannot disappear from the object total as zero.
 const covered=bindings.filter(binding=>{
  const source=sources.find(source=>source.id===binding.sourceId),entity=source?.entities?.find(entity=>entity.id===binding.sourceEntity);
  const reference=binding.assetRef??entity?.assetRef??source?.assetRef;
  if(source?.status!=='available'||source.mode!=='file'||!entity||reference?.provider!=='local-file'||reference.sheet&&reference.sheet!==binding.sourceEntity)return false;
  return rawFiles.some(file=>{
   const sameData=reference.dataSetId!==undefined?typeof reference.dataSetId==='string'&&reference.dataSetId.length>0&&reference.dataSetId===file.dataSetId:typeof reference.taskId==='string'&&reference.taskId.length>0&&typeof reference.fileId==='string'&&reference.fileId.length>0&&reference.taskId===file.taskId&&reference.fileId===file.fileId;
   return sameData&&typeof reference.sha256==='string'&&reference.sha256===file.sha256&&file.tables?.some(table=>table.sheet===binding.sourceEntity);
  });
 });
 const complete=local?.boundDataComplete!==false&&files.length>0&&covered.length===bindings.length&&['available','empty'].includes(data.status)&&Array.isArray(data.sources)&&data.sources.every(source=>['available','empty'].includes(source?.status)&&covered.some(binding=>binding.id===source.bindingId&&binding.sourceId===source.sourceId&&binding.sourceEntity===source.sourceEntity))&&local?.storage?.status==='available'&&local.omittedFiles===0&&Array.isArray(local.files)&&rawFiles.every((file,index)=>{
  const sheets=files[index].sheets;
  return file.available!==false&&file.previewStatus==='saved'&&sheets.length>0&&sheets.every(table=>table.totalRows!==null)&&(!Array.isArray(file.tableSheets)||file.tableSheets.every(sheet=>sheets.some(table=>table.sheet===sheet)));
 });
 const count=complete?files.reduce((sum,file)=>sum+file.sheets.reduce((total,table)=>total+table.totalRows,0),0):null;
 return {totalRows:Number.isSafeInteger(count)?count:null,files};
}
const exactArgs=(args,names)=>{if(!args||typeof args!=='object'||Array.isArray(args)||Object.keys(args).some(key=>!names.includes(key)))throw fail();};
const chart={type:'string',enum:['bar','line','pie']};
/** Tools borrow the current native session's existing account binding, never model-supplied identity. */
export function registerMetaOntoOSCharts(ctx,{config,origin,bindings}){
 if(!config||!bindings)throw fail('图表服务的账号绑定尚未就绪。','CHART_BINDING_UNAVAILABLE');
 registerMetaOntoOSObjectQuery(ctx,{config,origin,bindings});
 registerMetaOntoOSApplication(ctx,{config,origin,bindings});
 function register(name,description,properties,required,run){
  ctx.effect(()=>ctx.tools.register({name,description,parameters:{type:'object',properties,required,additionalProperties:false},timeoutMs:20000,
   output:{schema:{type:'object'},render:(_args,value)=>[{type:'text',text:JSON.stringify(value)}],presentationMeta:(_args,value)=>({metaontoosChart:validateAgentChart(value)})},
   async execute(args,exec){
    exactArgs(args,Object.keys(properties));exec.signal.throwIfAborted();
    const binding=await bindings.require(exec.agent),signal=AbortSignal.any([exec.signal,binding.abort.signal]);
    const requireLive=async()=>{signal.throwIfAborted();await bindings.require(exec.agent);if(!bindings.valid(exec.agent,binding))throw fail('当前会话授权已失效。','CHART_BINDING_REVOKED');};
    await requireLive();
    const readModel=async()=>{
     const response=await fetch(config.origin+'/api/ontology/model',{method:'GET',headers:{Authorization:`Bearer ${config.token}`,Accept:'application/json',Origin:origin,...(binding.cookie?{Cookie:binding.cookie}:{})},redirect:'error',signal:AbortSignal.any([signal,AbortSignal.timeout(15000)])});
     if(!response.ok||!response.headers.get('content-type')?.includes('application/json')){await response.body?.cancel();throw fail('当前账号无法读取本体数据，请核对登录与业务权限。','CHART_BUSINESS_READ_REJECTED');}
     const snapshot=await boundedJson(response.body,24*1024*1024,signal);await requireLive();return snapshot;
    };
    const value=validateAgentChart(await run(args,{readModel,signal}));await requireLive();return value;
   }}));
 }
 register('metaontoos_ontology_chart','读取当前账号获授权的真实本体草稿，按对象统计属性或关系数量并展示可点击详情的图表。统计是建模数量，不是业务实例或销售数据；不接受身份、路径或 URL。',{
  chart,metric:{type:'string',enum:['properties','relations']},objectIds:{type:'array',items:{type:'string',pattern:'^[A-Za-z0-9_-]{1,160}$'},minItems:1,maxItems:50,uniqueItems:true}
 },['chart','metric'],async(args,{readModel})=>ontologyChart(await readModel(),args));
 register('metaontoos_show_chart','将用户提供或 Agent 整理的数据展示为柱状、折线或饼图。必须填写诚实来源；界面标注未经平台取数核验。无业务详情跳转。不接受 HTML、脚本、URL 或对象目标。',{
  chart,title:{type:'string',maxLength:200,minLength:1},unit:{type:'string',maxLength:40},source:{type:'string',maxLength:500,minLength:1},points:{type:'array',maxItems:50,items:{type:'object',properties:{label:{type:'string',minLength:1,maxLength:120},value:{type:'number',minimum:-1e15,maximum:1e15}},required:['label','value'],additionalProperties:false}}
 },['chart','title','unit','source','points'],async args=>providedChart(args));
 ctx.effect(()=>ctx.tools.register({
  name:'metaontoos_ontology_path',
  description:'读取当前账号获授权的本体草稿，返回两个本体对象之间的最短关系路径，供解释“为什么相关”或展示图谱证据链。返回的是本体关系定义路径，不是业务实例证据；节点可点击查看对象和实际数据实例。不接受身份、URL 或任意页面目标。',
  parameters:{type:'object',properties:{from:{type:'string',minLength:1,maxLength:160},to:{type:'string',minLength:1,maxLength:160},maxDepth:{type:'integer',minimum:1,maximum:5}},required:['from','to'],additionalProperties:false},
  timeoutMs:20000,
  output:{schema:{type:'object'},render:(_args,value)=>[{type:'text',text:JSON.stringify(value)}],presentationMeta:(_args,value)=>({metaontoosPath:validateAgentPath(value)})},
  async execute(args,exec){
   if(!args||typeof args!=='object'||Array.isArray(args)||Object.keys(args).some(key=>!['from','to','maxDepth'].includes(key)))throw pathFail();
   exec.signal.throwIfAborted();
   const binding=await bindings.require(exec.agent),signal=AbortSignal.any([exec.signal,binding.abort.signal]);
   const requireLive=async()=>{signal.throwIfAborted();await bindings.require(exec.agent);if(!bindings.valid(exec.agent,binding))throw pathFail('当前会话授权已失效。','PATH_BINDING_REVOKED');};
   await requireLive();
   const response=await fetch(config.origin+'/api/ontology/model',{method:'GET',headers:{Authorization:`Bearer ${config.token}`,Accept:'application/json',Origin:origin,...(binding.cookie?{Cookie:binding.cookie}:{})},redirect:'error',signal:AbortSignal.any([signal,AbortSignal.timeout(15000)])});
   if(!response.ok||!response.headers.get('content-type')?.includes('application/json')){await response.body?.cancel();throw pathFail('当前账号无法读取本体数据，请核对登录与业务权限。','PATH_BUSINESS_READ_REJECTED');}
   const snapshot=await boundedJson(response.body,24*1024*1024,signal);await requireLive();
   const value=validateAgentPath(ontologyPath(snapshot,args));await requireLive();return value;
  }
 }));
 ctx.effect(()=>ctx.tools.register({
  name:'metaontoos_object_instances',
  description:'查询当前账号可读对象的实际数据实例摘要：来源绑定、数据状态、文件/工作表和总行数。未绑定或未发布不等于无数据；判断对象是否有数据前应先调用本工具。只返回摘要，不返回原始行。',
  parameters:{type:'object',properties:{objectIds:{type:'array',items:{type:'string',pattern:'^[A-Za-z0-9_-]{1,160}$'},minItems:1,maxItems:20,uniqueItems:true}},required:['objectIds'],additionalProperties:false},
  timeoutMs:30000,
  output:{schema:{type:'object'},render:(_args,value)=>[{type:'text',text:JSON.stringify(value)}]},
  async execute(args,exec){
   if(!args||typeof args!=='object'||Array.isArray(args)||Object.keys(args).some(key=>key!=='objectIds')||!Array.isArray(args.objectIds)||!args.objectIds.length||args.objectIds.length>20||new Set(args.objectIds).size!==args.objectIds.length||args.objectIds.some(id=>typeof id!=='string'||!/^[A-Za-z0-9_-]{1,160}$/.test(id)))throw instanceFail();
   exec.signal.throwIfAborted();
   const binding=await bindings.require(exec.agent),signal=AbortSignal.any([exec.signal,binding.abort.signal]);
   const requireLive=async()=>{signal.throwIfAborted();await bindings.require(exec.agent);if(!bindings.valid(exec.agent,binding))throw instanceFail('当前会话授权已失效。','OBJECT_DATA_BINDING_REVOKED');};
   await requireLive();
   const headers={Authorization:`Bearer ${config.token}`,Accept:'application/json',Origin:origin,...(binding.cookie?{Cookie:binding.cookie}:{})};
   const response=await fetch(config.origin+'/api/ontology/model',{method:'GET',headers,redirect:'error',signal:AbortSignal.any([signal,AbortSignal.timeout(15000)])});
   if(!response.ok||!response.headers.get('content-type')?.includes('application/json')){const error=await objectReadRejection(response,signal);throw Object.assign(instanceFail('当前账号无法读取本体数据，请核对登录与业务权限。',error.code),{status:error.status});}
   const snapshot=await boundedJson(response.body,24*1024*1024,signal);await requireLive();
   const working=snapshot?.model?.working,objects=Array.isArray(working?.objects)?working.objects:[],sources=Array.isArray(snapshot?.model?.sources)?snapshot.model.sources:[];
   const readData=async objectId=>{
    try{
     const result=await fetch(config.origin+'/api/ontology/modeling/preview',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({request:{objectId,mode:'local',pagination:{page:1,pageSize:1}}}),redirect:'error',signal:AbortSignal.any([signal,AbortSignal.timeout(20000)])});
     if(!result.ok||!result.headers.get('content-type')?.includes('application/json'))return {status:'unavailable',message:'数据预览请求被拒绝或业务服务不可用。',error:await objectReadRejection(result,signal)};
     const data=await boundedJson(result.body,8*1024*1024,signal);await requireLive();
     if(!data||typeof data!=='object'||Array.isArray(data))throw instanceFail();
     return {status:data.status,message:data.message,sources:data.sources,localData:data.localData};
    }catch(error){if(signal.aborted)throw error;return {status:'unavailable',message:'数据预览暂时不可用。',error:{code:'OBJECT_DATA_UNAVAILABLE'}};}
   };
   const values=[];for(const objectId of args.objectIds){
    const object=objects.find(item=>item.id===objectId);
    if(!object){values.push({objectId,status:'missing',message:'当前本体修订不包含此对象。',bindings:[],data:null});continue;}
    const currentBindings=(Array.isArray(working.bindings)?working.bindings:[]).filter(item=>item.objectId===objectId);
    const objectBindings=currentBindings.map(item=>{
     const source=sources.find(value=>value.id===item.sourceId);
     return {id:item.id,name:item.name,sourceId:item.sourceId,sourceName:source?.name||item.sourceId,sourceMode:source?.mode||item.assetRef?.provider||'unknown',sourceEntity:item.sourceEntity,mappings:Array.isArray(item.mappings)?item.mappings.length:0};
    });
    const data=await readData(objectId);
    values.push({objectId,name:object.name,key:object.key,status:data.status||'unavailable',message:data.message||'',bindings:objectBindings,data:instanceSummary(data,currentBindings,sources),...(data.error?{error:data.error}:{})});
   }
   await requireLive();
   return {revision:snapshot.revision,readAt:new Date().toISOString(),objects:values};
  }
 }));
}
