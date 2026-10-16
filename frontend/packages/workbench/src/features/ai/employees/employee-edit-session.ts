import type {AiEmployeeResource,AiResource} from '../../../contracts/ai.ts';
import {emptyEmployeeConfig,type EmployeeConfig} from '../../../contracts/employee-config.ts';
export interface EmployeeEdit{key:string;name:string;revision?:number;config:EmployeeConfig}
export interface EmployeeSession{resource:AiEmployeeResource|null;edit:EmployeeEdit;command?:'publish'|'status';targetStatus?:'active'|'disabled';committed?:AiEmployeeResource;pending?:boolean;error?:string;conflicted?:boolean}
export function newEmployeeEdit():EmployeeEdit{return {key:'',name:'',config:emptyEmployeeConfig()};}
export function employeeEdit(resource:AiEmployeeResource):EmployeeEdit{return {key:resource.key,name:resource.name,revision:resource.revision,config:structuredClone(resource.draft)};}
export function employeeDirty(session:EmployeeSession){return JSON.stringify(session.edit)!==JSON.stringify(session.resource?employeeEdit(session.resource):newEmployeeEdit());}
/** Identity-bound edits and single-flight mutation receipts outlive a React mount. */
export function createEmployeeEditStore(){
 const entries=new WeakMap<object,{value:EmployeeSession;pending?:Promise<AiEmployeeResource>}>();
 return {
  get(owner:object){const entry=entries.get(owner);return entry?{...structuredClone(entry.value),pending:Boolean(entry.pending)}:null;},
  set(owner:object,value:EmployeeSession){const entry=entries.get(owner),copy=structuredClone(value);delete copy.pending;if(entry)entry.value={...copy,committed:entry.value.committed??copy.committed};else entries.set(owner,{value:copy});},
  clear(owner:object){entries.delete(owner);},
  write(owner:object,run:()=>Promise<AiResource>):Promise<AiEmployeeResource>{
   const entry=entries.get(owner);if(!entry)return Promise.reject(Error('编辑会话已结束。'));if(entry.pending)return entry.pending;if(entry.value.committed)return Promise.resolve(structuredClone(entry.value.committed));
   const pending=Promise.resolve().then(run).then(receipt=>{if(receipt.kind!=='employee')throw Error('数字员工响应类型无效。');if(entries.get(owner)===entry){entry.pending=undefined;entry.value={...entry.value,committed:structuredClone(receipt),error:undefined,conflicted:false};}return receipt;}).catch(error=>{if(entries.get(owner)===entry){entry.pending=undefined;entry.value={...entry.value,error:error instanceof Error?error.message:'操作失败，输入仍保留。',conflicted:Boolean(error&&typeof error==='object'&&'status' in error&&error.status===409)};}throw error;});entry.pending=pending;return pending;
  }
 };
}
export const employeeEditStore=createEmployeeEditStore();
