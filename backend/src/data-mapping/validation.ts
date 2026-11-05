import {canonicalDigest,fail,shape} from '../ontology-kernel/validation.ts';
import {KernelError,type ObjectType,type ModelDefinition,type RelationType} from '../ontology-kernel/contracts.ts';
import {publicSemanticId} from '../ontology-kernel/controller.ts';
import {integrationUuid,integrationDatasetId} from '../data/integration-records.ts';
import {decodeAssetIdentity} from '../data/domain.ts';
import {restoreOntologyModel} from '../ontology-kernel/model-projection.ts';
import type {MappingPlan,InternalIssue,Candidate} from './contracts.ts';
export const mappingObjectId=(datasetId:string,typeId:string,key:string)=>'src_'+canonicalDigest([datasetId,typeId,key]);
/** Normalize the legacy single column and the ordered composite form into one identity list. */
export const mappingIdentityColumns=(plan:MappingPlan):string[]=>plan.identityColumnIds?.length?plan.identityColumnIds:plan.identityColumnId?[plan.identityColumnId]:[];
/** Composite identities join their ordered column values with the unit separator. */
export const mappingIdentityValue=(values:(string|undefined)[],separator='\u001f')=>values.join(separator);
/** A file asset owns objects under a stable key derived from its identity, not its current revision. */
export const assetMappingDatasetId=(assetId:string)=>canonicalDigest(['file-asset',assetId]);
export function assetSnapshotRunId(assetId:string,revision:number){const value=canonicalDigest(['file-asset-run',assetId,revision]);return `${value.slice(0,8)}-${value.slice(8,12)}-4${value.slice(13,16)}-8${value.slice(17,20)}-${value.slice(20,32)}`;}
/** Relation instances are keyed by the source object and the foreign key, so a replay maps to the same edge. */
export const relationObjectId=(datasetId:string,relationTypeId:string,sourceObjectId:string,foreignKey:string)=>'relation_'+canonicalDigest([datasetId,relationTypeId,sourceObjectId,foreignKey]);
type MappingConversion='string'|'number'|'boolean'|'date'|'enum'|'reference';
export type MappingTransform={defaultValue?:string|number|boolean;lookup?:{from:string;to:string}[];unitScale?:{factor:number;offset?:number;from?:string;to?:string}};
export type RelationValueSpec=MappingTransform&{propertyId:string;columnId:string;conversion:MappingConversion;required:boolean};
const MAX_LOOKUP_ENTRIES=200,MAX_TRANSFORM_TEXT=512,MAX_UNIT_LABEL=64,MAX_UNIT_FACTOR=1e12;
const fieldKeys=['propertyId','columnId','conversion','defaultValue','lookup','unitScale'];
const safeText=(value:unknown,max:number):value is string=>typeof value==='string'&&value.length>0&&value.length<=max&&value.trim()===value&&!/[\p{Cc}\p{Cs}]/u.test(value);
/** Structural and kind checks for the additive transform keys; the property itself is checked later. */
function validateTransform(kind:MappingConversion,value:Record<string,unknown>){
 if(value.defaultValue!==undefined){
  const fallback=value.defaultValue,valid=kind==='number'?typeof fallback==='number'&&Number.isFinite(fallback):kind==='boolean'?typeof fallback==='boolean':safeText(fallback,MAX_TRANSFORM_TEXT)&&(kind!=='date'||Number.isFinite(Date.parse(fallback)));
  if(!valid)fail('UNSUPPORTED_MAPPING_TRANSFORM');
 }
 if(value.lookup!==undefined){
  const lookup=value.lookup;if(!Array.isArray(lookup)||lookup.length<1||lookup.length>MAX_LOOKUP_ENTRIES)fail('INVALID_MAPPING');
  const seen=new Set<string>();
  for(const entry of lookup){
   if(!entry||typeof entry!=='object'||Array.isArray(entry)||Object.keys(entry).length!==2||!Object.hasOwn(entry,'from')||!Object.hasOwn(entry,'to'))fail('INVALID_MAPPING');
   const from=(entry as Record<string,unknown>).from,to=(entry as Record<string,unknown>).to;
   if(!safeText(from,MAX_TRANSFORM_TEXT)||!safeText(to,MAX_TRANSFORM_TEXT)||seen.has(from))fail('INVALID_MAPPING');seen.add(from);
   // A lookup target the property kind cannot represent is an unsupported transform, not a typo.
   try{convertMappingValue(to,kind);}catch(error){if(error instanceof KernelError)fail('UNSUPPORTED_MAPPING_TRANSFORM');throw error;}
  }
 }
 if(value.unitScale!==undefined){
  if(kind!=='number')fail('UNSUPPORTED_MAPPING_TRANSFORM');
  const scale=value.unitScale;if(!scale||typeof scale!=='object'||Array.isArray(scale)||Object.keys(scale).some(key=>!['factor','offset','from','to'].includes(key)))fail('INVALID_MAPPING');
  const {factor,offset,from,to}=scale as Record<string,unknown>;
  if(typeof factor!=='number'||!Number.isFinite(factor)||factor===0||Math.abs(factor)>MAX_UNIT_FACTOR)fail('INVALID_MAPPING');
  if(offset!==undefined&&(typeof offset!=='number'||!Number.isFinite(offset)))fail('INVALID_MAPPING');
  if(from!==undefined&&!safeText(from,MAX_UNIT_LABEL)||to!==undefined&&!safeText(to,MAX_UNIT_LABEL))fail('INVALID_MAPPING');
 }
}
/** Plan-level checks that need the model: declared properties, kind match, required mapping. */
function relationValueSpecs(binding:NonNullable<MappingPlan['relations']>[number],type:RelationType):RelationValueSpec[]{
 const declared=type.properties??[],specs:RelationValueSpec[]=(binding.values??[]).map(value=>{
  const property=declared.find(candidate=>candidate.id===value.propertyId);if(!property)fail('UNKNOWN_RELATION_PROPERTY');
  if(property.kind!==value.conversion)fail('RELATION_PROPERTY_TYPE');
  return {...value,required:property.required};
 });
 for(const property of declared)if(property.required&&!specs.some(spec=>spec.propertyId===property.id))fail('RELATION_REQUIRED_VALUE');
 return specs;
}
export function relationBindings(plan:MappingPlan,definition:ModelDefinition){
 return (plan.relations??[]).map(binding=>{
  const type=definition.relationTypes.find(candidate=>candidate.id===binding.relationId);if(!type)fail('UNKNOWN_RELATION_TYPE');
  const sourceRole=type.roles.find(role=>role.objectTypeIds.includes(plan.typeId));
  const targetRole=type.roles.find(role=>role.id!==sourceRole?.id&&role.objectTypeIds.includes(binding.targetTypeId));
  if(!sourceRole||!targetRole)fail('INVALID_RELATION_BINDING');
  return {binding,sourceRole,targetRole,valueSpecs:relationValueSpecs(binding,type)};
 });
}
/** Convert one row's relation columns; a missing required value or bad conversion is a row issue. */
export function relationValuesForRow(specs:RelationValueSpec[],rowValues:(string|undefined)[],columns:{id:string}[],enumValues?:Map<string,Set<string>>):Record<string,string|number|boolean>|undefined{
 const values:Record<string,string|number|boolean>={};
 for(const spec of specs){
  const index=columns.findIndex(column=>column.id===spec.columnId),raw=index<0?undefined:rowValues[index];
  try{
   const converted=transformMappingValue(raw,spec.conversion,spec,enumValues?.get(spec.propertyId));
   if(converted===undefined){if(spec.required)fail('RELATION_REQUIRED_VALUE');continue;}
   values[spec.propertyId]=converted;
  }catch(error){
   if(error instanceof KernelError){
    // A lookup miss keeps its own code so a controlled table failure is not mistaken for a bad type.
    if(error.code==='LOOKUP_UNMATCHED')fail('LOOKUP_UNMATCHED');
    if(['INVALID_VALUE','REQUIRED_VALUE'].includes(error.code))fail('RELATION_VALUE_INVALID');
   }
   throw error;
  }
 }
 return Object.keys(values).length?values:undefined;
}
/** Allowed enum values per property, read from the lossless model snapshot. */
export function enumValueSets(definition:ModelDefinition):Map<string,Set<string>> {
 try{
  const source=restoreOntologyModel(definition),result=new Map<string,Set<string>>(),items=source.semantics?.items??[];
  const valuesOf=(semanticId:string,version?:string):Set<string>=>{const item=items.find(i=>i.id===semanticId);if(!item)return new Set();
   const snap=(item.draft??(version?item.versions.find(v=>v.version===version)?.snapshot:undefined)??item.versions.at(-1)?.snapshot) as Record<string,unknown>|null|undefined;
   const values=(snap?.settings as Record<string,unknown>|undefined)?.values;if(!Array.isArray(values))return new Set();
   return new Set(values.map(v=>(v as Record<string,unknown>)?.value).filter((v):v is string=>typeof v==='string'));};
  const collect=(properties:any[]|undefined)=>{for(const property of properties??[])if(property.type==='enum'&&typeof property.enumSemanticId==='string'){const set=valuesOf(property.enumSemanticId,property.enumSemanticIdVersion);if(set.size)result.set(property.id,set);}};
  for(const object of source.working?.objects??[])collect(object.properties);
  for(const relation of (source.working?.relations??[]) as any[])collect(relation.properties);
  return result;
 }catch{return new Map();}
}
export function convertMappingValue(value:unknown,kind:'string'|'number'|'boolean'|'date'|'enum'|'reference',allowed?:Set<string>):string|number|boolean {
 if(typeof value!=='string')fail('INVALID_VALUE');
 if(kind==='string'||kind==='reference')return value;
 if(kind==='enum'){if(allowed?.size&&!allowed.has(value))fail('INVALID_VALUE');return value;}
 if(kind==='number'&&/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(value)&&Number.isFinite(Number(value)))return Number(value);
 if(kind==='boolean'&&(value==='true'||value==='false'))return value==='true';
 if(kind==='date'&&Number.isFinite(Date.parse(value)))return value;
 fail('INVALID_VALUE');
}
function defaultValueFor(value:unknown,kind:MappingConversion,allowed?:Set<string>):string|number|boolean{
 if(kind==='number'){if(typeof value!=='number'||!Number.isFinite(value))fail('INVALID_VALUE');return value;}
 if(kind==='boolean'){if(typeof value!=='boolean')fail('INVALID_VALUE');return value;}
 if(typeof value!=='string')fail('INVALID_VALUE');
 if(kind==='enum'&&allowed?.size&&!allowed.has(value))fail('INVALID_VALUE');
 if(kind==='date'&&!Number.isFinite(Date.parse(value)))fail('INVALID_VALUE');
 return value;
}
/**
 * Base conversion, then the controlled lookup, then an explicit numeric scale.
 * An empty/missing source uses the configured default; a lookup miss without a default is a row issue.
 */
export function transformMappingValue(raw:unknown,kind:MappingConversion,transform?:MappingTransform,allowed?:Set<string>):string|number|boolean|undefined{
 if(raw===undefined||raw===null||raw==='')return transform?.defaultValue===undefined?undefined:defaultValueFor(transform.defaultValue,kind,allowed);
 let value=convertMappingValue(raw,kind,allowed);
 if(transform?.lookup?.length){
  const entry=transform.lookup.find(candidate=>candidate.from===String(value));
  if(entry)value=convertMappingValue(entry.to,kind,allowed);
  else if(transform.defaultValue!==undefined)value=defaultValueFor(transform.defaultValue,kind,allowed);
  else fail('LOOKUP_UNMATCHED');
 }
 if(transform?.unitScale)value=Number(value)*transform.unitScale.factor+(transform.unitScale.offset??0);
 if(typeof value==='number'&&!Number.isFinite(value))fail('INVALID_VALUE');
 return value;
}
export function validateMappingPlan(input:unknown):MappingPlan {
 const asset=typeof input==='object'&&input!==null&&!Array.isArray(input)&&Object.hasOwn(input,'assetId');
 shape(input,asset?['datasetId','sourceRunId','model','typeId','identityColumnId','identityColumnIds','fields','ruleIds','relations','assetId','assetRevision']:['datasetId','sourceRunId','model','typeId','identityColumnId','identityColumnIds','fields','ruleIds','relations']);integrationDatasetId(input.datasetId);integrationUuid(input.sourceRunId);
 if(asset){
  const assetId=input.assetId;if(typeof assetId!=='string')fail('INVALID_SOURCE');decodeAssetIdentity(assetId);
  if(!Number.isSafeInteger(input.assetRevision)||Number(input.assetRevision)<0)fail('INVALID_SOURCE');
  if(assetMappingDatasetId(assetId)!==input.datasetId||assetSnapshotRunId(assetId,Number(input.assetRevision))!==input.sourceRunId)fail('INVALID_SOURCE');
 }
 shape(input.model,['modelId','version','digest']);publicSemanticId(input.model.modelId);publicSemanticId(input.model.version);if(typeof input.model.digest!=='string'||!/^[a-f0-9]{64}$/.test(input.model.digest))fail('INVALID_MODEL');
 publicSemanticId(input.typeId);
 // Exactly one identity form: ordered composite columns (1–8, no duplicates) or the legacy single column.
 const single=input.identityColumnId,multiple=input.identityColumnIds;
 if((single===undefined)===(multiple===undefined))fail('INVALID_MAPPING');
 if(multiple!==undefined){
  if(!Array.isArray(multiple)||multiple.length<1||multiple.length>8)fail('INVALID_MAPPING');
  const identity=new Set<string>();for(const id of multiple){publicSemanticId(id);if(identity.has(id))fail('INVALID_MAPPING');identity.add(id);}
 }else publicSemanticId(single);
 if(!Array.isArray(input.fields)||input.fields.length>200)fail('INVALID_MAPPING');
 const seen=new Set<string>();for(const raw of input.fields){
  if(!raw||typeof raw!=='object'||Array.isArray(raw)||Object.keys(raw).some(key=>!fieldKeys.includes(key)))fail('INVALID_MAPPING');
  const f=raw as Record<string,unknown>;publicSemanticId(f.propertyId);publicSemanticId(f.columnId);
  const kind=String(f.conversion);if(!['string','number','boolean','date','enum','reference'].includes(kind)||seen.has(f.propertyId as string))fail('INVALID_MAPPING');seen.add(f.propertyId as string);
  validateTransform(kind as MappingConversion,f);
 }
 if(input.ruleIds!==undefined){if(!Array.isArray(input.ruleIds)||input.ruleIds.length>50)throw new KernelError('INVALID_MAPPING','Invalid rule selection');const rules=new Set<string>();for(const id of input.ruleIds){publicSemanticId(id);if(rules.has(id))throw new KernelError('INVALID_MAPPING','Duplicate rule');rules.add(id);}}
 if(input.relations!==undefined){if(!Array.isArray(input.relations)||input.relations.length>50)throw new KernelError('INVALID_MAPPING','Invalid relation selection');const relations=new Set<string>();for(const raw of input.relations){const binding=raw as Record<string,unknown>;shape(binding,['relationId','foreignKeyColumnId','targetTypeId','targetIdentityColumnId','values']);for(const key of ['relationId','foreignKeyColumnId','targetTypeId','targetIdentityColumnId'] as const)publicSemanticId(binding[key]);if(relations.has(binding.relationId as string))throw new KernelError('INVALID_MAPPING','Duplicate relation');relations.add(binding.relationId as string);
  // Relation property columns are declared per binding. Whether they name a real relation property
  // and cover every required one needs the model, so `relationBindings` checks that later.
  if(binding.values!==undefined){if(!Array.isArray(binding.values)||binding.values.length>50)throw new KernelError('INVALID_MAPPING','Invalid relation values');const properties=new Set<string>();for(const rawValue of binding.values){if(!rawValue||typeof rawValue!=='object'||Array.isArray(rawValue)||Object.keys(rawValue).some(key=>!fieldKeys.includes(key)))throw new KernelError('INVALID_MAPPING','Invalid relation value');const value=rawValue as Record<string,unknown>;publicSemanticId(value.propertyId);publicSemanticId(value.columnId);const kind=String(value.conversion);if(!['string','number','boolean','date','enum','reference'].includes(kind)||properties.has(value.propertyId as string))throw new KernelError('INVALID_MAPPING','Invalid relation value');properties.add(value.propertyId as string);validateTransform(kind as MappingConversion,value);}}}}
 return structuredClone(input) as MappingPlan;
}
export function scanMapping(plan:MappingPlan,type:ObjectType,columns:{id:string;name:string}[],rows:{row:number;values:string[]}[],enumValues?:Map<string,Set<string>>){
 if(rows.length>2000)fail('MAPPING_INPUT_TOO_LARGE');
 const identityColumns=mappingIdentityColumns(plan);const keyIndexes=identityColumns.map(id=>columns.findIndex(c=>c.id===id));
 if(!identityColumns.length||keyIndexes.some(index=>index<0))fail('UNKNOWN_COLUMN');
 const props=new Map(type.properties.map(p=>[p.id,p]));const fields=new Set<string>();
 for(const f of plan.fields){const p=props.get(f.propertyId);if(!p||p.kind!==f.conversion||fields.has(f.propertyId))fail('INVALID_MAPPING');if(!columns.some(c=>c.id===f.columnId))fail('UNKNOWN_COLUMN');fields.add(f.propertyId);}
 if(type.properties.some(p=>p.required&&!fields.has(p.id)))fail('REQUIRED_MAPPING');
 const validKey=(key:unknown):key is string=>typeof key==='string'&&key.length>0&&key.length<=512&&key.trim()===key&&!/[\p{Cc}\p{Cs}]/u.test(key);
 // Each identity part follows the single-column rule; the ordered join must also fit the same bound.
 const keyOf=(row:{values:string[]}):string|undefined=>{const parts=keyIndexes.map(index=>row.values[index]);return parts.every(part=>validKey(part))&&mappingIdentityValue(parts).length<=512?mappingIdentityValue(parts):undefined;};
 const counts=new Map<string,number>();for(const row of rows){const key=keyOf(row);if(key!==undefined)counts.set(key,(counts.get(key)??0)+1);}
 const issues:InternalIssue[]=[],objects:Candidate[]=[],identities:string[]=[];
 if(!rows.length)issues.push({row:0,code:'EMPTY_INPUT',message:'来源快照没有记录。'});
 for(const row of rows){const key=keyOf(row),keyDigest=key!==undefined?canonicalDigest(key):undefined;if(keyDigest)identities.push(keyDigest);
  let field:string|undefined;try{
   if(key===undefined)fail('INVALID_IDENTITY');if(counts.get(key)!>1)fail('DUPLICATE_IDENTITY');
   const values:Candidate['values']={};for(const f of plan.fields){field=f.propertyId;const value=row.values[columns.findIndex(c=>c.id===f.columnId)];const converted=transformMappingValue(value,f.conversion,f,enumValues?.get(f.propertyId));if(converted===undefined){if(props.get(f.propertyId)!.required)fail('REQUIRED_VALUE');continue;}Object.defineProperty(values,f.propertyId,{value:converted,enumerable:true});}
   objects.push({objectId:mappingObjectId(plan.datasetId,plan.typeId,key),typeId:plan.typeId,model:plan.model,values,row:row.row,keyDigest:keyDigest!});
  }catch(error){if(!(error instanceof KernelError))throw error;issues.push({row:row.row,code:error.code,message:'此行未通过映射检查，请修正来源后重新同步。',...(field?{field}:{}),...(keyDigest?{keyDigest}:{} )});}
 }
 if(Buffer.byteLength(JSON.stringify(objects),'utf8')>2*1024*1024)fail('MAPPING_INPUT_TOO_LARGE');return {issues,objects,identities};
}
export function compareIssues(previousRunId:string,issues:InternalIssue[],next:ReturnType<typeof scanMapping>){let resolved=0,remaining=0,unmatched=0;const valid=new Set(next.objects.map(o=>o.keyDigest)),present=new Set(next.identities);for(const issue of issues){if(!issue.keyDigest||!present.has(issue.keyDigest))unmatched++;else if(valid.has(issue.keyDigest))resolved++;else remaining++;}return {previousRunId,resolved,remaining,unmatched};}
