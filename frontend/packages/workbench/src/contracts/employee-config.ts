export type EmployeeProviderSelection={mode:'initiator-default'}|{mode:'named';providerId:string;modelId:string};
export interface EmployeeSkill{id:string;name:string;description:string;content:string}
/** Published ontology version this employee is pinned to. It never follows the active pointer silently. */
export type EmployeeOntologyBinding={modelId:string;version:string};
export interface EmployeeConfig{description:string;role:string;responsibilities:string[];instructions:string;useCases:string[];boundaries:string[];inputRequirements:string;outputRequirements:string;provider:EmployeeProviderSelection;skills:EmployeeSkill[];allowedTools:string[];ontology:EmployeeOntologyBinding|null}
export function emptyEmployeeConfig():EmployeeConfig{return {description:'',role:'',responsibilities:[],instructions:'',useCases:[],boundaries:[],inputRequirements:'',outputRequirements:'',provider:{mode:'initiator-default'},skills:[],allowedTools:[],ontology:null};}
const keys=Object.keys(emptyEmployeeConfig());
// Drafts created before the ontology binding existed are still readable; they normalize to `ontology:null`
// so a save does not rewrite old evidence and a publish can still demand an explicit binding.
const legacyKeys=keys.filter(key=>key!=='ontology');
function object(v:unknown,expected:string[]):v is Record<string,unknown>{return v!==null&&typeof v==='object'&&!Array.isArray(v)&&Reflect.ownKeys(v).length===expected.length&&expected.every(k=>Object.hasOwn(v,k))&&Object.keys(v).length===expected.length;}
function text(v:unknown,max:number){return typeof v==='string'&&v.length<=max&&!v.includes('\0');}
function array(v:unknown,max:number):v is unknown[]{return Array.isArray(v)&&v.length<=max&&Reflect.ownKeys(v).length===v.length+1&&Array.from({length:v.length},(_,i)=>String(i)).every(k=>Object.hasOwn(v,k));}
const metadata=(v:unknown)=>text(v,200)&&!/[\r\n]|:\/\//.test(v as string);
const modelId=(v:unknown)=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
/** Strict, detached JSON DTO. Drafts may be incomplete; publication has a separate completeness gate. */
export function parseEmployeeConfig(input:unknown):EmployeeConfig|null{
 if(!object(input,keys)&&!object(input,legacyKeys))return null;
 const raw=input as Record<string,unknown>,source=(object(input,keys)?raw:{...raw,ontology:null});
 for(const [key,max] of Object.entries({description:2000,role:100,instructions:32768,inputRequirements:4000,outputRequirements:4000}))if(!text(source[key],max))return null;
 for(const key of ['responsibilities','useCases','boundaries']){const v=source[key];if(!array(v,50)||v.some(x=>!text(x,1000)))return null;}
 const tools=source.allowedTools;if(!array(tools,100)||tools.some(x=>!text(x,200)||!(x as string).trim()||x!==(x as string).trim())||new Set(tools).size!==tools.length)return null;
 const provider=source.provider;if(!provider||typeof provider!=='object'||Array.isArray(provider))return null;
 const p=provider as Record<string,unknown>;
 if(p.mode==='initiator-default'){if(!object(p,['mode']))return null;}else if(p.mode==='named'){if(!object(p,['mode','providerId','modelId'])||!metadata(p.providerId)||!metadata(p.modelId))return null;}else return null;
 const ontology=source.ontology;
 if(ontology!==null){if(!object(ontology,['modelId','version'])||!modelId(ontology.modelId)||!metadata(ontology.version)||!(ontology.version as string).trim())return null;}
 const skills=source.skills;if(!array(skills,20))return null;
 const ids=new Set<string>(),names=new Set<string>();
 for(const s of skills){if(!object(s,['id','name','description','content'])||typeof s.id!=='string'||s.id.length>64||!/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(s.id)||!text(s.name,100)||!text(s.description,2000)||!text(s.content,32768)||ids.has(s.id)||(Boolean((s.name as string).trim())&&names.has((s.name as string).trim())))return null;ids.add(s.id);names.add((s.name as string).trim());}
 try{const json=JSON.stringify(source);if(new TextEncoder().encode(json).byteLength>256*1024)return null;return JSON.parse(json) as EmployeeConfig;}catch{return null;}
}
