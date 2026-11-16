import type { OntologyModel } from '../contracts/ontology.ts';
import { definitionCollections,type DefinitionCollection,type ModelingDiff,type ModelingImpact } from '../contracts/ontology-modeling.ts';
export const isRecord=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
export const records=(v:unknown):Record<string,unknown>[]=>Array.isArray(v)?v.filter(isRecord):[];
/**
 * Legacy snapshots saved before a definition collection existed may miss that array. Every read
 * path iterates all collections, so normalize once at the boundary instead of guessing per view.
 */
export function normalizeOntologyModel(model:OntologyModel):OntologyModel{
  const working={...model.working} as Record<string,unknown>;
  for(const key of definitionCollections)if(!Array.isArray(working[key]))working[key]=[];
  return {...model,working:working as OntologyModel['working']};
}
/** Imported simulated releases are never queryable as formal models. */
export const formalReleases=(model:OntologyModel)=>(model.releases??[]).filter(r=>r.publication==='formal'&&r.simulated!==true&&r.importProvenance?.kind!=='browser-import');
export function modelDiff(before:unknown,after:unknown,path=''):ModelingDiff[]{
  if(JSON.stringify(before)===JSON.stringify(after)) return [];
  if(isRecord(before)&&isRecord(after)) return [...new Set([...Object.keys(before),...Object.keys(after)])].sort().flatMap(k=>modelDiff(before[k],after[k],path?`${path}.${k}`:k));
  if(Array.isArray(before)&&Array.isArray(after)&&[...before,...after].every(v=>isRecord(v)&&typeof v.id==='string')){
    const ids=[...new Set([...before,...after].map(v=>String(v.id)))];
    return ids.flatMap(id=>modelDiff(before.find(v=>v.id===id),after.find(v=>v.id===id),`${path}[${id}]`));
  }
  if(Array.isArray(before)&&Array.isArray(after)&&before.length===after.length) return before.flatMap((v,i)=>modelDiff(v,after[i],`${path}[${i}]`));
  return [{path,...(before===undefined?{}:{before}),...(after===undefined?{}:{after})}];
}
const pluralRefs:Record<string,DefinitionCollection>={relationIds:'relations',actionIds:'actions',flowIds:'flows',bindingIds:'bindings',ruleIds:'rules',dependsOnRuleIds:'rules',identityRuleIds:'identityRules',valueRuleIds:'valueRules'};
const singleRefs:Record<string,DefinitionCollection>={actionId:'actions',flowId:'flows',bindingId:'bindings',relationId:'relations',ruleId:'rules',identityRuleId:'identityRules',valueRuleId:'valueRules',objectId:'objects',from:'objects',to:'objects',parentId:'objects',targetObjectId:'objects',referenceObjectId:'objects'};
function refers(value:unknown,collection:DefinitionCollection,id:string):boolean{
  if(Array.isArray(value)) return value.some(v=>refers(v,collection,id));
  if(!isRecord(value)) return false;
  return Object.entries(value).some(([k,v])=>(singleRefs[k]===collection&&v===id)||(pluralRefs[k]===collection&&Array.isArray(v)&&v.includes(id))||refers(v,collection,id));
}
/** Only current drafts block editing. Immutable historical definitions remain intact. */
export function definitionDependencies(model:OntologyModel,collection:DefinitionCollection,id:string):ModelingImpact[]{
  const impacts:ModelingImpact[]=[];
  for(const key of definitionCollections) for(const item of model.working[key]??[]) if(!(key===collection&&item.id===id)&&refers(item,collection,id)) impacts.push({collection:key,id:String(item.id),name:String(item.name),message:'定义仍引用此项。'});
  // Value rules depend on concrete source/property bindings even without bindingId.
  if(collection==='bindings'){
    const binding=model.working.bindings.find(b=>b.id===id);
    if(binding) for(const rule of model.working.valueRules) if(rule.objectId===binding.objectId&&[rule.authoritativeSourceId,...(Array.isArray(rule.prioritySources)?rule.prioritySources:[])].includes(binding.sourceId)&&records(binding.mappings).some(m=>m.propertyId===rule.propertyId)) impacts.push({collection:'valueRules',id:String(rule.id),name:String(rule.name),message:'取值规则依赖此属性来源绑定。'});
  }
  return impacts;
}
export function semanticConsumers(model:OntologyModel,id:string):ModelingImpact[]{
  const result:ModelingImpact[]=[];
  for(const o of model.working.objects){
    if(o.semanticRefs.some(r=>r.semanticId===id)) result.push({collection:'objects',id:o.id,name:o.name,message:'对象引用该语义，随本体对象发布固定版本。'});
    for(const p of o.properties) if([p.semanticId,p.unitSemanticId,p.enumSemanticId].includes(id)) result.push({collection:'properties',id:p.id,name:`${o.name} / ${p.name}`,message:'属性引用该语义，随本体对象发布固定版本。'});
  }
  for(const collection of ['rules','identityRules','valueRules'] as const) for(const rule of model.working[collection]) if(records(rule.semanticRefs).some(r=>r.semanticId===id)) result.push({collection,id:String(rule.id),name:String(rule.name||rule.id),message:'规则引用该语义，随本体发布固定版本。'});
  for(const item of model.semantics.items) if(item.id!==id&&refersSemantic(item,id)) result.push({collection:'semantics',id:item.id,name:String(item.name||item.id),message:'语义口径依赖该概念。'});
  return result;
}
function refersSemantic(value:unknown,id:string):boolean{return Array.isArray(value)?value.some(v=>refersSemantic(v,id)):isRecord(value)?value.semanticId===id||Object.values(value).some(v=>refersSemantic(v,id)):false;}
export function assertNoNewDeprecatedReferences(before:OntologyModel,after:OntologyModel):void{
  for(const item of [...before.semantics.items,...after.semantics.items].filter(i=>i.deprecated===true)){
    const oldRefs=referencePins(before,item.id);
    for(const pin of referencePins(after,item.id)) if(!oldRefs.has(pin)) throw new Error('停用语义禁止新增引用。');
  }
}
function referencePins(model:OntologyModel,id:string):Set<string>{
  const pins=new Set<string>();
  for(const o of model.working.objects){for(const r of o.semanticRefs) if(r.semanticId===id) pins.add(JSON.stringify([o.id,r.semanticId,r.version]));for(const p of o.properties) for(const f of ['semanticId','unitSemanticId','enumSemanticId']) if(p[f]===id) pins.add(JSON.stringify([o.id,p.id,f,p[`${f}Version`]]));}
  for(const collection of ['rules','identityRules','valueRules'] as const) for(const rule of model.working[collection]) for(const ref of records(rule.semanticRefs)) if(ref.semanticId===id) pins.add(JSON.stringify([collection,rule.id,ref.semanticId,ref.version]));
  // A metric's draft and fixed versions are the same consumer identity: editing
  // an existing pin is allowed; a new consumer or new version pin is not.
  for(const item of [...model.semantics.items,...records(model.archivedSemantics)]){
    const definitions=[item.draft,...records(item.versions).map(v=>v.snapshot)];
    for(const definition of definitions) if(isRecord(definition)&&definition.kind==='metric'&&isRecord(definition.settings)) for(const pin of records(definition.settings.inputConcepts)) if(pin.semanticId===id) pins.add(JSON.stringify(['semantic-input',item.id,id,pin.version]));
  }
  return pins;
}
