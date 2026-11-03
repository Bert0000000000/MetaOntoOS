import type {OntologyModel,OntologyObjectReleaseSnapshot,OntologyRelease} from '../../../frontend/packages/workbench/src/contracts/ontology.ts';
import {definitionCollections} from '../../../frontend/packages/workbench/src/contracts/ontology-modeling.ts';
import {isRecord,records} from '../../../frontend/packages/workbench/src/services/modeling-helpers.ts';
import {DRAFT_SEMANTIC_VERSION,formalObjectReleases,objectDraftSnapshot,objectSemanticVersion,resolveSemanticDefinition,semanticPinsOf} from '../../../frontend/packages/workbench/src/services/object-publication.ts';
import {DomainError} from './domain.ts';

const text=(value:unknown):value is string=>typeof value==='string'&&!!value.trim();
export const ownsDefinition=(collection:typeof definitionCollections[number],item:Record<string,unknown>,objectId:string)=>collection==='objects'?item.id===objectId:collection==='relations'?item.from===objectId:item.objectId===objectId;

export function emptyObjectSnapshot():OntologyObjectReleaseSnapshot{
  return {objects:[],relations:[],actions:[],flows:[],bindings:[],rules:[],identityRules:[],valueRules:[],measures:[],references:[],semantics:{items:[]},sources:[]};
}

export function metricInputPinErrors(definition:Record<string,unknown>):string[]{
  if(definition.kind!=='metric'||!isRecord(definition.settings))return [];
  return records(definition.settings.inputConcepts).some(input=>Object.hasOwn(input,'semanticIdVersion')&&input.semanticIdVersion!==input.version)?['指标输入概念的版本字段 version 与 semanticIdVersion 必须一致。']:[];
}

/** Incomplete semantic content is durable; only the object's publication checks meaning. */
export function semanticErrors(draft:unknown,model:OntologyModel):string[]{
  if(!isRecord(draft))return ['请先保存语义草稿。'];
  const errors:string[]=[...metricInputPinErrors(draft)];
  for(const key of ['name','key','definition','scope','changeNote'])if(!text(draft[key]))errors.push(`请填写语义 ${key}。`);
  if(!['concept','term','unit','enum','time','metric'].includes(String(draft.kind)))errors.push('语义类型无效。');
  if(draft.synonyms!==undefined&&(!Array.isArray(draft.synonyms)||draft.synonyms.some(value=>typeof value!=='string')))errors.push('同义词格式无效。');
  const source=draft.source;
  if(!isRecord(source)||['title','version','location','excerpt'].some(key=>!text(source[key]))||source.available!==true)errors.push('语义依据缺失或来源不可用。');
  for(const mapping of records(draft.mappings)){
    if(mapping.available===false)errors.push('语义来源映射不可用。');
    if(mapping.sourceId&&!records(model.sources).some(source=>source.id===mapping.sourceId&&source.status==='available'))errors.push('语义来源映射的登记来源不可用。');
  }
  const settings=isRecord(draft.settings)?draft.settings:{};
  const need=(keys:string[])=>{for(const key of keys)if(!text(settings[key]))errors.push(`请填写 ${draft.kind} 口径 ${key}。`);};
  if(draft.kind==='unit')need(['symbol','meaning']);
  if(draft.kind==='enum'){
    const values=records(settings.values);
    if(!values.length||values.some(value=>['value','name','meaning'].some(key=>!text(value[key]))))errors.push('枚举需要值、名称与含义。');
    if(new Set(values.map(value=>value.value)).size!==values.length)errors.push('枚举值不能重复。');
  }
  if(draft.kind==='time'){
    need(['timezone','cycle','start','end']);
    if(text(settings.timezone))try{new Intl.DateTimeFormat('en',{timeZone:settings.timezone});}catch{errors.push('时间时区无效。');}
  }
  if(draft.kind==='metric'){
    need(['formula','unit','grain','time','inclusion','exclusion']);
    const inputs=records(settings.inputConcepts);
    if(!inputs.length)errors.push('指标需要输入概念版本或已保存的概念草稿。');
    for(const input of inputs)if(!text(input.semanticId)||!text(input.version)||!resolveSemanticDefinition(model,input.semanticId,input.version))errors.push('指标输入概念版本或草稿不存在。');
  }
  return errors;
}

/** Walk only reachable definitions, including transitive metric inputs. */
export function objectSemanticErrors(model:OntologyModel,snapshot:OntologyObjectReleaseSnapshot):string[]{
  const errors:string[]=[],visited=new Set<string>(),visiting=new Set<string>();
  const visit=(id:string,version:string)=>{
    const key=JSON.stringify([id,version]);
    if(visiting.has(key)){errors.push(`语义 ${id} 的输入依赖形成循环。`);return;}
    if(visited.has(key))return;
    visited.add(key);visiting.add(key);
    const item=model.semantics.items.find(item=>item.id===id),definition=resolveSemanticDefinition(model,id,version);
    if(!definition)errors.push(`语义 ${id} 的引用版本或草稿不存在。`);
    else{
      if(version===DRAFT_SEMANTIC_VERSION){
        if(item?.deprecated)errors.push(`停用语义 ${id} 的草稿不能随本体发布。`);
        errors.push(...semanticErrors(definition,model).map(error=>`语义 ${id}：${error}`));
      }else errors.push(...metricInputPinErrors(definition).map(error=>`语义 ${id}：${error}`));
      for(const pin of semanticPinsOf(definition)){
        if(version!==DRAFT_SEMANTIC_VERSION&&pin.version===DRAFT_SEMANTIC_VERSION)errors.push(`固定语义 ${id} 不能引用草稿。`);
        visit(pin.semanticId,pin.version);
      }
    }
    visiting.delete(key);
  };
  for(const pin of semanticPinsOf(Object.fromEntries(definitionCollections.map(key=>[key,snapshot[key]]))))visit(pin.semanticId,pin.version);
  return [...new Set(errors)];
}

/** Preserve imported extension rows while rewriting every supported semantic pin. */
function fixedPins(value:unknown,version:string):unknown{
  if(Array.isArray(value))return value.map(item=>fixedPins(item,version));
  if(!isRecord(value))return value;
  const result=Object.fromEntries(Object.entries(value).map(([key,item])=>[key,fixedPins(item,version)]));
  for(const field of ['semanticId','unitSemanticId','enumSemanticId'])if(text(value[field])){
    const versionField=`${field}Version`;
    if(value[versionField]===DRAFT_SEMANTIC_VERSION)result[versionField]=version;
    if(field==='semanticId'&&value.version===DRAFT_SEMANTIC_VERSION&&(value[versionField]===undefined||value[versionField]===DRAFT_SEMANTIC_VERSION))result.version=version;
  }
  return result;
}

/** Mutates only the command's private clone; the repository persists it in one CAS transaction. */
export function freezeObjectSemantics(model:OntologyModel,objectId:string,objectVersion:string,now:string):OntologyObjectReleaseSnapshot{
  const selected=objectDraftSnapshot(model,objectId);
  if(!selected)throw new DomainError('本体对象草稿不存在。',404,'NOT_FOUND');
  const errors=objectSemanticErrors(model,selected);
  if(errors.length)throw new DomainError(errors.join('\n'));
  const version=objectSemanticVersion(objectId,objectVersion),compiled=new Set<string>();
  const compile=(id:string)=>{
    if(compiled.has(id))return;
    compiled.add(id);
    const item=model.semantics.items.find(item=>item.id===id)!;
    if(item.versions.some(fixed=>fixed.version===version))throw new DomainError(`语义 ${id} 的本体发布版本已存在。`);
    const draft=resolveSemanticDefinition(model,id,DRAFT_SEMANTIC_VERSION)!;
    for(const input of semanticPinsOf(draft))if(input.version===DRAFT_SEMANTIC_VERSION)compile(input.semanticId);
    item.versions.push({version,snapshot:fixedPins(draft,version) as Record<string,unknown>,publishedAt:now,publication:'formal',objectId,objectVersion});
  };
  for(const pin of semanticPinsOf(selected))if(pin.version===DRAFT_SEMANTIC_VERSION)compile(pin.semanticId);
  for(const collection of definitionCollections){
    const items=model.working[collection] as Record<string,unknown>[];
    for(let index=0;index<items.length;index++)if(ownsDefinition(collection,items[index]!,objectId))items[index]=fixedPins(items[index],version) as Record<string,unknown>;
  }
  return objectDraftSnapshot(model,objectId)!;
}

export function objectRelease(model:OntologyModel,objectId:string,version:string):OntologyRelease|undefined{
  return formalObjectReleases(model,objectId).find(release=>release.version===version);
}
export function restoreObjectDraft(model:OntologyModel,release:OntologyRelease):OntologyModel{
  if(!release.objectId||release.deleted)throw new DomainError('请选择本体对象的非删除正式历史版本。');
  const restored=structuredClone(model),objectId=release.objectId;
  for(const collection of definitionCollections){
    const retained=restored.working[collection].filter(item=>!ownsDefinition(collection,item,objectId));
    (restored.working[collection] as Record<string,unknown>[])=retained.concat(structuredClone(records(release.snapshot[collection])));
  }
  return restored;
}
