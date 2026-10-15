import type {MethodConfig,MethodStep} from './ai.ts';

export const methodKeyPattern=/^[A-Za-z][A-Za-z0-9_-]{0,79}$/;
const legacyKeys=['description','goal','situations','assumptions'];
const currentKeys=[...legacyKeys,'steps','input','output','criteria'];
function exact(value:unknown,keys:string[]):value is Record<string,unknown>{return value!==null&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));}
function text(value:unknown,max:number,min=1):value is string{return typeof value==='string'&&value.trim().length>=min&&value.length<=max;}
function lines(value:unknown,min:number):value is string[]{return Array.isArray(value)&&value.length>=min&&value.length<=50&&value.every(item=>text(item,2000));}

/** Accept only the complete current contract or the complete Task 1 contract.
 * For an older save, previous must be the resource locked by the repository.
 * Read normalization returns a new object; stored drafts and snapshots are untouched.
 */
export function parseMethodConfig(value:unknown,previous?:MethodConfig):MethodConfig|null{
 const legacy=exact(value,legacyKeys);
 if(!legacy&&!exact(value,currentKeys))return null;
 const v=value as Record<string,unknown>;
 if(!text(v.description,4000,0)||!text(v.goal,2000)||!lines(v.situations,1)||!lines(v.assumptions,1))return null;
 const base={description:v.description.trim(),goal:v.goal.trim(),situations:v.situations.map(s=>s.trim()),assumptions:v.assumptions.map(s=>s.trim())};
 if(legacy)return {...base,steps:previous?.steps.map(step=>({...step}))??[],input:previous?.input??'',output:previous?.output??'',criteria:[...(previous?.criteria??[])]};
 if(!Array.isArray(v.steps)||v.steps.length>100||!text(v.input,4000,0)||!text(v.output,4000,0)||!lines(v.criteria,0))return null;
 const ids=new Set<string>(),steps:MethodStep[]=[];
 for(const step of v.steps){
  if(!exact(step,['id','title','instructions'])||typeof step.id!=='string'||!methodKeyPattern.test(step.id)||ids.has(step.id)||!text(step.title,200)||!text(step.instructions,4000))return null;
  ids.add(step.id);steps.push({id:step.id,title:step.title.trim(),instructions:step.instructions.trim()});
 }
 return {...base,steps,input:v.input.trim(),output:v.output.trim(),criteria:v.criteria.map(s=>s.trim())};
}
