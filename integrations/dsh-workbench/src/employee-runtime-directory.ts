import type {EmployeeRuntimeDirectory,EmployeeModelCatalog} from '../../../frontend/packages/workbench/src/contracts/employee-runtime.ts';
type Options={catalog:()=>Promise<unknown>;current:()=>boolean;openWorkbench:()=>void};
const object=(v:unknown):v is Record<string,unknown>=>Boolean(v)&&typeof v==='object'&&!Array.isArray(v);
const text=(v:unknown,max=200):v is string=>typeof v==='string'&&Boolean(v.trim())&&v.length<=max&&!/[\0\r\n]/.test(v);
/** Remote is account scoped; only explicitly public catalogue metadata enters employee UI. */
export function createEmployeeRuntimeDirectory(options:Options):EmployeeRuntimeDirectory{
 const current=(signal?:AbortSignal)=>{if(signal?.aborted||!options.current())throw new Error('个人模型目录请求已失效。');};
 return {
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
