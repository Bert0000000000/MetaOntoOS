import {APPLICATION_INGRESS_HEADER,APPLICATION_LIMITS,validateApplicationRequest} from '../../../frontend/packages/workbench/src/contracts/application.mjs';
import {applicationUuid,validateApplicationResponse} from '../../../frontend/packages/workbench/src/contracts/application-response.mjs';
import {objectQueryParameters} from '../../../frontend/packages/workbench/src/contracts/object-query.mjs';
import {boundedJson} from './recognition-inference.mjs';
import {proposalHash} from './application-navigation.mjs';
const id={type:'string',minLength:1,maxLength:200};
const properties={objectId:id,version:id,actionId:id,flowId:id,filters:objectQueryParameters.properties.filters,parameters:{type:'object',maxProperties:100,additionalProperties:{anyOf:[{type:'string',maxLength:4000},{type:'boolean'}]}},idempotencyKey:{type:'string',minLength:1,maxLength:200}};
/** Deliberately only propose/read. A real human must confirm and execute in APP. */
export function registerMetaOntoOSApplication(ctx,{config,origin,bindings}){
 // Server-owned adapter choice, never a tool parameter. The private broker is
 // the sole authority that adds Agent ingress on its upstream connection.
 const transport=config.applicationTransport??'direct-backend';
 if(!['direct-backend','personal-broker'].includes(transport))throw Error('Unsupported application transport.');
 const ingress=transport==='direct-backend'?{[APPLICATION_INGRESS_HEADER]:'agent'}:{};
 for(const kind of ['create','read'])ctx.effect(()=>ctx.tools.register({
  name:kind==='create'?'metaontoos_propose_action':'metaontoos_get_proposal',
  description:kind==='create'?'按已发布正式版本与结构化条件生成待人工确认的业务提案。只保存提案，不修改业务状态。返回可信应用中心入口，由当前有资格的人明确确认和执行。禁止调用方身份、URL、SQL 或脚本。':'按精确提案 ID 读取当前账号获授权的提案、实际持久化回执与审计。只有 succeeded 回执和新查询能证明业务更新；不能确认或执行。',
  parameters:{type:'object',additionalProperties:false,properties:kind==='create'?properties:{id:{type:'string',pattern:'^[a-f0-9-]{36}$'}},required:kind==='create'?Object.keys(properties):['id']},timeoutMs:30000,
  output:{schema:{type:'object'},render:(_args,value)=>[{type:'text',text:`${value.message}\n\n[打开应用中心提案](${value.proposalTarget})\n\n${JSON.stringify(value)}`}]},
  async execute(args,exec){
   let input;if(kind==='create')input=validateApplicationRequest('create',args);else{if(!args||Object.keys(args).length!==1||!applicationUuid(args.id))throw Error('精确提案标识无效。');input={id:args.id};}
   exec.signal.throwIfAborted();const binding=await bindings.require(exec.agent),signal=AbortSignal.any([exec.signal,binding.abort.signal,AbortSignal.timeout(25000)]);
   const live=async()=>{signal.throwIfAborted();await bindings.require(exec.agent);signal.throwIfAborted();if(!bindings.valid(exec.agent,binding))throw Object.assign(Error('当前会话授权已失效。'),{code:'APPLICATION_BINDING_REVOKED'});};
   await live();const body=kind==='create'?JSON.stringify(input):undefined;if(body&&Buffer.byteLength(body)>APPLICATION_LIMITS.requestBytes)throw Error('提案请求过大。');
   const response=await fetch(config.origin+'/api/application/proposals'+(kind==='read'?'/'+input.id:''),{method:kind==='read'?'GET':'POST',headers:{Authorization:'Bearer '+config.token,Origin:origin,Accept:'application/json',...ingress,...(body?{'Content-Type':'application/json'}:{}),...(binding.cookie?{Cookie:binding.cookie}:{})},body,redirect:'error',signal});
   await live();if(!response.headers.get('content-type')?.includes('application/json')){await response.body?.cancel();throw Error('应用服务未返回可核验结果。');}
   const value=await boundedJson(response.body,APPLICATION_LIMITS.responseBytes,signal);await live();
   if(!response.ok)throw Object.assign(Error('当前账号应用请求被拒绝，请核对权限、正式版本和提案。'),{code:typeof value?.code==='string'?value.code:'APPLICATION_REQUEST_REJECTED',status:response.status});
   const verified=validateApplicationResponse(kind,value,input);if(verified.eligibility.canConfirm||verified.eligibility.canExecute)throw Error('Agent 响应不得授予人工决策资格。');
   return {...verified,proposalTarget:'/'+proposalHash(verified.proposal.id),message:verified.proposal.status==='pending'?'已生成待确认提案，业务状态尚未修改。':'已读取持久化提案与实际回执；请以状态和新查询为准。'};
  },
 }));
}
