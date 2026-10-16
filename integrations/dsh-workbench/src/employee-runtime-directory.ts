import type {EmployeeRuntimeDirectory,EmployeeModelCatalog,EmployeeBuiltinPreset} from '../../../frontend/packages/workbench/src/contracts/employee-runtime.ts';
import definition from '../../../frontend/packages/workbench/src/contracts/metaontoos-agent.json' with {type:'json'};
import {parseEmployeeConfig} from '../../../frontend/packages/workbench/src/contracts/employee-config.ts';
type Options={catalog:()=>Promise<unknown>;current:()=>boolean;openWorkbench:()=>void;presetCatalog?:()=>Promise<unknown>;presetStatus?:()=>Promise<unknown>;startPreset?:(id:string)=>Promise<void>|void};
const object=(v:unknown):v is Record<string,unknown>=>Boolean(v)&&typeof v==='object'&&!Array.isArray(v);
const text=(v:unknown,max=200):v is string=>typeof v==='string'&&Boolean(v.trim())&&v.length<=max&&!/[\0\r\n]/.test(v);
/** Remote is account scoped; only explicitly public catalogue metadata enters employee UI. */
export function createEmployeeRuntimeDirectory(options:Options):EmployeeRuntimeDirectory{
 const current=(signal?:AbortSignal)=>{if(signal?.aborted||!options.current())throw new Error('个人模型目录请求已失效。');};
 const builtin=(available:boolean,message?:string):EmployeeBuiltinPreset=>({id:definition.id,name:definition.name,description:definition.description,config:parseEmployeeConfig(definition.employee)!,available,...(message?{message}:{})});
 async function presets(signal?:AbortSignal):Promise<EmployeeBuiltinPreset[]>{
  current(signal);if(!options.presetCatalog)return [builtin(false,'当前个人实例未提供原生预设目录。')];
  let response:unknown;try{response=await options.presetCatalog();}catch{current(signal);return [builtin(false,'当前个人实例的原生预设目录不可用。')];}current(signal);
  if(!object(response)||response.ok!==true||!object(response.value)||!Array.isArray(response.value.presets)||response.value.presets.length>5000)return [builtin(false,'当前个人实例的原生预设目录不可用。')];
  const matches=response.value.presets.filter(row=>object(row)&&row.id===definition.id);
  if(matches.length!==1)return [builtin(false,'当前个人实例未注册可用的 MetaOntoOS 预设。')];
  const row=matches[0] as Record<string,unknown>;
  if(typeof row.isDefault!=='boolean'||row.broken!==undefined||(row.name!==undefined&&!text(row.name))||(row.description!==undefined&&!text(row.description,2000)))return [builtin(false,'当前个人实例的 MetaOntoOS 预设不可用，请核对原生预设配置。')];
  if(!options.presetStatus)return [builtin(false,'当前个人实例无法确认 MetaOntoOS 预设的平台归属。')];
  let status:unknown;current(signal);try{status=await options.presetStatus();}catch{current(signal);return [builtin(false,'当前个人实例无法确认 MetaOntoOS 预设的平台归属。')];}current(signal);
  if(!object(status)||!object(status.metaontoosPreset)||status.metaontoosPreset.id!==definition.id||status.metaontoosPreset.managed!==true||status.metaontoosPreset.ready!==true)return [builtin(false,'当前个人实例的 MetaOntoOS 预设未通过平台归属与就绪核对。')];
  return [options.startPreset?builtin(true):builtin(false,'当前个人实例未提供预设启动入口。')];
 }
 let starting:Promise<void>|null=null;
 return {
  presets,
  startPreset(id){
   try{current();if(id!==definition.id)throw Error('不支持此内置员工预设。');}catch(error){return Promise.reject(error);}
   if(starting)return starting;
   const request=(async()=>{const [preset]=await presets();current();if(!preset.available||!options.startPreset)throw Error('当前个人实例的 MetaOntoOS 预设不可用。');try{await options.startPreset(id);}catch(error){current();if(object(error)&&error.code==='METAONTOOS_WORKSPACE_REQUIRED')throw Object.assign(Error('请先在侧边栏打开一个工作区内的会话，再启动 MetaOntoOS。'),{code:'METAONTOOS_WORKSPACE_REQUIRED'});throw Error('MetaOntoOS 对话启动失败，请重试。');}current();})();
   starting=request;void request.then(()=>{if(starting===request)starting=null;},()=>{if(starting===request)starting=null;});return request;
  },
  async models(signal){current(signal);let response:unknown;try{response=await options.catalog();}catch{current(signal);throw new Error('当前个人模型目录不可用。');}current(signal);
   if(!object(response)||response.ok!==true||!object(response.value))throw new Error('当前个人模型目录不可用。');const value=response.value;
   if(!Array.isArray(value.groups)||value.groups.length>200||!Array.isArray(value.failures)||value.failures.length>200)throw new Error('个人模型目录格式无效。');
   const groups:EmployeeModelCatalog['groups']=[],unavailableProviders:EmployeeModelCatalog['unavailableProviders']=[];
   for(const group of value.groups){if(!object(group)||!text(group.id)||!text(group.name)||!Array.isArray(group.models)||group.models.length>10000)throw new Error('个人模型目录格式无效。');const models:EmployeeModelCatalog['groups'][number]['models']=[];for(const m of group.models){if(!object(m)||!text(m.id)||!text(m.name))throw new Error('个人模型目录格式无效。');models.push({id:m.id,name:m.name});}if(new Set(models.map(m=>m.id)).size!==models.length)throw new Error('个人模型目录格式无效。');groups.push({id:group.id,name:group.name,models});}
   for(const failure of value.failures){if(!object(failure)||!text(failure.id)||!text(failure.name))throw new Error('个人模型目录格式无效。');unavailableProviders.push({id:failure.id,name:failure.name});}
   if(new Set(groups.map(p=>p.id)).size!==groups.length)throw new Error('个人模型目录格式无效。');
   const selection=value.default,selected=object(selection)&&text(selection.provider)&&text(selection.model)?{providerId:selection.provider,modelId:selection.model}:null;
   return {default:selected,groups,unavailableProviders};
  },
  openWorkbench(){current();options.openWorkbench();}
 };
}
