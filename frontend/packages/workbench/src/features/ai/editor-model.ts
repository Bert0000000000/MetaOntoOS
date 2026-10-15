import type {AiCreateInput,AiSaveInput,AiMethodResource,MethodConfig} from '../../contracts/ai.ts';
import {parseMethodConfig} from '../../contracts/method-config.ts';
export interface MethodEdit extends MethodConfig{key:string;name:string;revision?:number}
export function newMethodEdit():MethodEdit{return {key:'',name:'',description:'',goal:'',situations:[''],assumptions:[''],steps:[],input:'',output:'',criteria:[],cases:[],restrictions:[]};}
export function methodEditFromResource(record:AiMethodResource):MethodEdit{const config=parseMethodConfig(record.draft);if(!config)throw Error('方法草稿内容无效。');return {key:record.key,name:record.name,revision:record.revision,...config};}
export function isMethodDirty(edit:MethodEdit,initial:MethodEdit){return JSON.stringify(edit)!==JSON.stringify(initial);}
export function methodEditInput(edit:MethodEdit):AiCreateInput|AiSaveInput{
 const text=(v:string,max:number,min=1)=>{if(v.trim().length<min||v.length>max)throw Error(`请填写完整方法；每项内容不超过${max}字。`);return v.trim();};
 const config=parseMethodConfig({description:edit.description,goal:edit.goal,situations:edit.situations,assumptions:edit.assumptions,steps:edit.steps,input:edit.input,output:edit.output,criteria:edit.criteria,cases:edit.cases,restrictions:edit.restrictions});
 if(!config)throw Error('请核对方法目标与前提；步骤标识须唯一且有效，每步需填写标题和说明。输入输出最多4000字，判断依据最多50条且每条1至2000字。');
 const value={name:text(edit.name,100),config};
 if(edit.revision!==undefined)return {revision:edit.revision,...value};
 if(!/^[A-Za-z][A-Za-z0-9_-]{0,79}$/.test(edit.key))throw Error('标识以字母开头，仅含字母、数字、下划线和短横线，最多80位。');return {key:edit.key,kind:'method',...value};
}
