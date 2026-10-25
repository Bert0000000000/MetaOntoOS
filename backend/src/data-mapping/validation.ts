import {canonicalDigest,fail,shape} from '../ontology-kernel/validation.ts';
import {KernelError,type ObjectType} from '../ontology-kernel/contracts.ts';
import {publicSemanticId} from '../ontology-kernel/controller.ts';
import {integrationUuid,integrationDatasetId} from '../data/integration-records.ts';
import type {MappingPlan,InternalIssue,Candidate} from './contracts.ts';
export const mappingObjectId=(datasetId:string,typeId:string,key:string)=>'src_'+canonicalDigest([datasetId,typeId,key]);
export function convertMappingValue(value:unknown,kind:'string'|'number'|'boolean'):string|number|boolean {
 if(typeof value!=='string')fail('INVALID_VALUE');
 if(kind==='string')return value;
 if(kind==='number'&&/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(value)&&Number.isFinite(Number(value)))return Number(value);
 if(kind==='boolean'&&(value==='true'||value==='false'))return value==='true';fail('INVALID_VALUE');
}
export function validateMappingPlan(input:unknown):MappingPlan {
 shape(input,['datasetId','sourceRunId','model','typeId','identityColumnId','fields']);integrationDatasetId(input.datasetId);integrationUuid(input.sourceRunId);
 shape(input.model,['modelId','version','digest']);publicSemanticId(input.model.modelId);publicSemanticId(input.model.version);if(typeof input.model.digest!=='string'||!/^[a-f0-9]{64}$/.test(input.model.digest))fail('INVALID_MODEL');
 publicSemanticId(input.typeId);publicSemanticId(input.identityColumnId);if(!Array.isArray(input.fields)||input.fields.length>200)fail('INVALID_MAPPING');
 const seen=new Set<string>();for(const f of input.fields){shape(f,['propertyId','columnId','conversion']);publicSemanticId(f.propertyId);publicSemanticId(f.columnId);if(!['string','number','boolean'].includes(String(f.conversion))||seen.has(f.propertyId as string))fail('INVALID_MAPPING');seen.add(f.propertyId as string);}
 return structuredClone(input) as MappingPlan;
}
export function scanMapping(plan:MappingPlan,type:ObjectType,columns:{id:string;name:string}[],rows:{row:number;values:string[]}[]){
 if(rows.length>2000)fail('MAPPING_INPUT_TOO_LARGE');
 const keyIndex=columns.findIndex(c=>c.id===plan.identityColumnId);if(keyIndex<0)fail('UNKNOWN_COLUMN');
 const props=new Map(type.properties.map(p=>[p.id,p]));const fields=new Set<string>();
 for(const f of plan.fields){const p=props.get(f.propertyId);if(!p||p.kind!==f.conversion||fields.has(f.propertyId))fail('INVALID_MAPPING');if(!columns.some(c=>c.id===f.columnId))fail('UNKNOWN_COLUMN');fields.add(f.propertyId);}
 if(type.properties.some(p=>p.required&&!fields.has(p.id)))fail('REQUIRED_MAPPING');
 const validKey=(key:unknown):key is string=>typeof key==='string'&&key.length>0&&key.length<=512&&key.trim()===key&&!/[\p{Cc}\p{Cs}]/u.test(key);
 const counts=new Map<string,number>();for(const row of rows){const key=row.values[keyIndex];if(validKey(key))counts.set(key,(counts.get(key)??0)+1);}
 const issues:InternalIssue[]=[],objects:Candidate[]=[],identities:string[]=[];
 if(!rows.length)issues.push({row:0,code:'EMPTY_INPUT',message:'来源快照没有记录。'});
 for(const row of rows){const key=row.values[keyIndex],keyDigest=validKey(key)?canonicalDigest(key):undefined;if(keyDigest)identities.push(keyDigest);
  let field:string|undefined;try{
   if(!validKey(key))fail('INVALID_IDENTITY');if(counts.get(key)!>1)fail('DUPLICATE_IDENTITY');
   const values:Candidate['values']={};for(const f of plan.fields){field=f.propertyId;const value=row.values[columns.findIndex(c=>c.id===f.columnId)];if(value===undefined||value===null||value===''){if(props.get(f.propertyId)!.required)fail('REQUIRED_VALUE');continue;}Object.defineProperty(values,f.propertyId,{value:convertMappingValue(value,f.conversion),enumerable:true});}
   objects.push({objectId:mappingObjectId(plan.datasetId,plan.typeId,key),typeId:plan.typeId,model:plan.model,values,row:row.row,keyDigest:keyDigest!});
  }catch(error){if(!(error instanceof KernelError))throw error;issues.push({row:row.row,code:error.code,message:'此行未通过映射检查，请修正来源后重新同步。',...(field?{field}:{}),...(keyDigest?{keyDigest}:{} )});}
 }
 if(Buffer.byteLength(JSON.stringify(objects),'utf8')>2*1024*1024)fail('MAPPING_INPUT_TOO_LARGE');return {issues,objects,identities};
}
export function compareIssues(previousRunId:string,issues:InternalIssue[],next:ReturnType<typeof scanMapping>){let resolved=0,remaining=0,unmatched=0;const valid=new Set(next.objects.map(o=>o.keyDigest)),present=new Set(next.identities);for(const issue of issues){if(!issue.keyDigest||!present.has(issue.keyDigest))unmatched++;else if(valid.has(issue.keyDigest))resolved++;else remaining++;}return {previousRunId,resolved,remaining,unmatched};}
