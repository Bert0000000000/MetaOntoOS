import type {AiCreateInput,AiSaveInput,AiMethodResource} from '../../contracts/ai.ts';
export interface MethodEdit{key:string;name:string;description:string;goal:string;situations:string[];assumptions:string[];revision?:number}
export function newMethodEdit():MethodEdit{return {key:'',name:'',description:'',goal:'',situations:[''],assumptions:['']};}
export function methodEditFromResource(record:AiMethodResource):MethodEdit{return {key:record.key,name:record.name,revision:record.revision,...structuredClone(record.draft)};}
export function isMethodDirty(edit:MethodEdit,initial:MethodEdit){return JSON.stringify(edit)!==JSON.stringify(initial);}
export function methodEditInput(edit:MethodEdit):AiCreateInput|AiSaveInput{
 const text=(v:string,max:number,min=1)=>{if(v.trim().length<min||v.length>max)throw Error(`请填写完整方法；每项内容不超过${max}字。`);return v.trim();};
 const lines=(v:string[])=>{if(v.length<1||v.length>50)throw Error('适用情形和假设各需要1至50条。');return v.map(x=>text(x,2000));};
 const value={name:text(edit.name,100),config:{description:text(edit.description,4000,0),goal:text(edit.goal,2000),situations:lines(edit.situations),assumptions:lines(edit.assumptions)}};
 if(edit.revision!==undefined)return {revision:edit.revision,...value};
 if(!/^[A-Za-z][A-Za-z0-9_-]{0,79}$/.test(edit.key))throw Error('标识以字母开头，仅含字母、数字、下划线和短横线，最多80位。');return {key:edit.key,kind:'method',...value};
}
