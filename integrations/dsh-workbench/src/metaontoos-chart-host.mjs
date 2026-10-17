import {ontologyChart,providedChart,validateAgentChart} from '../../../frontend/packages/workbench/src/contracts/agent-chart.mjs';
import {ontologyPath,validateAgentPath} from '../../../frontend/packages/workbench/src/contracts/agent-path.mjs';
import {boundedJson} from './recognition-inference.mjs';

const fail=(message='图表请求无效。',code='INVALID_CHART')=>Object.assign(new Error(message),{code});
const pathFail=(message='图谱路径请求无效。',code='INVALID_PATH')=>Object.assign(new Error(message),{code});
const exactArgs=(args,names)=>{if(!args||typeof args!=='object'||Array.isArray(args)||Object.keys(args).some(key=>!names.includes(key)))throw fail();};
const chart={type:'string',enum:['bar','line','pie']};
/** Tools borrow the current native session's existing account binding, never model-supplied identity. */
export function registerMetaOntoOSCharts(ctx,{config,origin,bindings}){
 if(!config||!bindings)throw fail('图表服务的账号绑定尚未就绪。','CHART_BINDING_UNAVAILABLE');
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
}
