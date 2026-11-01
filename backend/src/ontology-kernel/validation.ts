import {createHash} from 'node:crypto';
import {KernelError, type ModelDefinition,type ObjectInput,type ObjectRecord,type RelationInput,type RelationRecord} from './contracts.ts';

export function fail(code:string):never {throw new KernelError(code,'Semantic request rejected');}
export function identifier(value:unknown):asserts value is string {
  if(typeof value!=='string'||!value.trim()||value.length>200)fail('INVALID_IDENTIFIER');
}
export function revision(value:unknown){if(!Number.isSafeInteger(value)||Number(value)<0)fail('INVALID_REVISION');}
export function shape(value:unknown,allowed:string[]):asserts value is Record<string,unknown>{
  if(!value||typeof value!=='object'||Array.isArray(value))fail('INVALID_SHAPE');
  if(Object.keys(value).some(key=>!allowed.includes(key)))fail('UNKNOWN_FIELD');
}
function modelRef(value:unknown){shape(value,['modelId','version','digest']);identifier(value.modelId);identifier(value.version);identifier(value.digest);}
export function canonicalDigest(value:unknown):string {
  const seen=new Set<object>();
  function canonical(v:unknown):string {
    if(v===null)return 'null';
    if(typeof v==='string'||typeof v==='boolean'||(typeof v==='number'&&Number.isFinite(v)))return JSON.stringify(v);
    if(typeof v!=='object'||seen.has(v))fail('INVALID_JSON');
    if(!Array.isArray(v)&&Object.getPrototypeOf(v)!==Object.prototype&&Object.getPrototypeOf(v)!==null)fail('INVALID_JSON');
    if(Object.getOwnPropertySymbols(v).length)fail('INVALID_JSON');
    seen.add(v);
    let result:string;
    if(Array.isArray(v)){
      if(Object.keys(v).length!==v.length)fail('INVALID_JSON');
      result='['+Array.from(v,canonical).join(',')+']';
    }else{
      result='{'+Object.keys(v).sort().map(k=>{
        const d=Object.getOwnPropertyDescriptor(v,k)!;if(!('value' in d))fail('INVALID_JSON');
        return JSON.stringify(k)+':'+canonical(d.value);
      }).join(',')+'}';
    }
    seen.delete(v);return result;
  }
  return createHash('sha256').update(canonical(value)).digest('hex');
}
function entries(values:unknown):asserts values is any[]{if(!Array.isArray(values))fail('INVALID_DEFINITION');}
function unique(values:{id:string}[]){const ids=new Set<string>();for(const item of values){identifier(item?.id);if(ids.has(item.id))fail('DUPLICATE_DEFINITION');ids.add(item.id);}}
/**
 * Rules stay inside `sections.source` (the lossless model snapshot), so the typed core above cannot
 * see them. They are still part of the authoritative model: a rule that names a missing type,
 * property, source or semantic pin would be silently unusable, so the kernel rejects it here.
 */
function validateRules(model:ModelDefinition):void {
  const source=(model.sections as Record<string,unknown>|undefined)?.source;
  if(source===undefined)return;
  if(!source||typeof source!=='object'||Array.isArray(source))fail('INVALID_SECTIONS');
  const working=(source as Record<string,unknown>).working;
  if(working===undefined)return;
  if(!working||typeof working!=='object'||Array.isArray(working))fail('INVALID_SECTIONS');
  const objectIds=new Set(model.objectTypes.map(type=>type.id));
  const propertiesOf=(objectId:string)=>new Set((model.objectTypes.find(type=>type.id===objectId)?.properties??[]).map(property=>property.id));
  const sourceIds=new Set<string>();
  for(const item of Array.isArray((source as Record<string,unknown>).sources)?(source as Record<string,unknown>).sources as unknown[]:[]) if(item&&typeof item==='object'&&typeof (item as Record<string,unknown>).id==='string')sourceIds.add((item as Record<string,unknown>).id as string);
  const semantics=new Map<string,Set<string>>();
  const items=(source as Record<string,unknown>).semantics;
  for(const item of items&&typeof items==='object'&&Array.isArray((items as Record<string,unknown>).items)?(items as Record<string,unknown>).items as unknown[]:[]){
    if(!item||typeof item!=='object')continue;const entry=item as Record<string,unknown>;if(typeof entry.id!=='string')continue;
    const versions=new Set<string>();if(entry.draft!==undefined)versions.add('__draft__');
    for(const version of Array.isArray(entry.versions)?entry.versions as unknown[]:[]) if(version&&typeof version==='object'&&typeof (version as Record<string,unknown>).version==='string')versions.add((version as Record<string,unknown>).version as string);
    semantics.set(entry.id,versions);
  }
  for(const collection of ['rules','identityRules','valueRules'] as const){
    const list=(working as Record<string,unknown>)[collection];if(list===undefined)continue;
    if(!Array.isArray(list))fail('INVALID_RULE');
    for(const item of list as unknown[]){
      if(!item||typeof item!=='object'||Array.isArray(item))fail('INVALID_RULE');
      const rule=item as Record<string,unknown>;identifier(rule.objectId);
      if(!objectIds.has(rule.objectId))fail('UNKNOWN_OBJECT_TYPE');
      const properties=propertiesOf(rule.objectId);
      const refs=(ids:unknown)=>{if(ids===undefined)return;if(!Array.isArray(ids))fail('INVALID_RULE');for(const id of ids){identifier(id);if(!properties.has(id))fail('UNKNOWN_PROPERTY');}};
      if(collection==='rules')refs(rule.propertyIds);
      if(collection==='identityRules')refs(rule.keys);
      if(collection==='valueRules'){identifier(rule.propertyId);if(!properties.has(rule.propertyId))fail('UNKNOWN_PROPERTY');if(rule.authoritativeSourceId!==undefined){identifier(rule.authoritativeSourceId);if(sourceIds.size&&!sourceIds.has(rule.authoritativeSourceId))fail('UNKNOWN_SOURCE');}}
      if(rule.semanticRefs!==undefined){
        if(!Array.isArray(rule.semanticRefs))fail('INVALID_RULE');
        for(const pin of rule.semanticRefs as unknown[]){
          if(!pin||typeof pin!=='object'||Array.isArray(pin))fail('INVALID_RULE');
          const ref=pin as Record<string,unknown>;identifier(ref.semanticId);identifier(ref.version);
          const versions=semantics.get(ref.semanticId);
          if(!versions||!versions.has(ref.version))fail('UNKNOWN_SEMANTIC');
        }
      }
    }
  }
}
export function validateModel(model:ModelDefinition,publish:boolean):void {
  canonicalDigest(model);shape(model,['modelId','version','objectTypes','relationTypes','sections']);identifier(model?.modelId);identifier(model?.version);
  entries(model.objectTypes);entries(model.relationTypes);if(!model.objectTypes.length)fail('EMPTY_MODEL');
  unique(model.objectTypes);unique(model.relationTypes);
  for(const type of model.objectTypes){shape(type,['id','properties','name','key','parentId','description']);entries(type.properties);unique(type.properties);for(const p of type.properties){
    shape(p,['id','kind','required','name','key','origin','description']);
    if(!['string','number','boolean','date','enum','reference'].includes(p.kind)||typeof p.required!=='boolean')fail('INVALID_PROPERTY');
  }}
  for(const type of model.relationTypes){shape(type,['id','roles','name','from','to','cardinality','direction','condition','description']);entries(type.roles);unique(type.roles);if(!type.roles.length)fail('EMPTY_ROLES');
    for(const role of type.roles){
      shape(role,['id','objectTypeIds','min','max','maxRelationsPerObject']);
      entries(role.objectTypeIds);const seen=new Set<string>();for(const id of role.objectTypeIds){identifier(id);if(seen.has(id))fail('DUPLICATE_DEFINITION');seen.add(id);}
      if(!Number.isSafeInteger(role.min)||!Number.isSafeInteger(role.max)||role.min<0||role.max<role.min)fail('CARDINALITY');
      if(role.maxRelationsPerObject!==undefined&&(!Number.isSafeInteger(role.maxRelationsPerObject)||role.maxRelationsPerObject<1))fail('CARDINALITY');
      if(publish&&(!role.objectTypeIds.length||role.objectTypeIds.some(id=>!model.objectTypes.some(t=>t.id===id))))fail('UNKNOWN_OBJECT_TYPE');
    }
  }
  validateRules(model);
}
export function validateObject(input:ObjectInput,model:ModelDefinition):void {
  shape(input,['objectId','model','typeId','values']);identifier(input.objectId);identifier(input.typeId);canonicalDigest(input);modelRef(input.model);
  const type=model.objectTypes.find(t=>t.id===input.typeId);if(!type)fail('UNKNOWN_OBJECT_TYPE');
  if(!input.values||Array.isArray(input.values)||typeof input.values!=='object')fail('INVALID_VALUES');
  for(const p of type.properties){if(p.required&&!Object.hasOwn(input.values,p.id))fail('REQUIRED_PROPERTY');}
  for(const [key,value] of Object.entries(input.values)){
    const p=type.properties.find(p=>p.id===key);if(!p)fail('UNKNOWN_PROPERTY');
    if(typeof value!==p.kind||(typeof value==='number'&&!Number.isFinite(value)))fail('PROPERTY_TYPE');
  }
}
export function validateRelation(input:RelationInput,model:ModelDefinition,objects:ObjectRecord[],relations:RelationRecord[]):RelationRecord['participants'] {
  shape(input,['relationId','model','typeId','participants','authority']);identifier(input.relationId);identifier(input.typeId);canonicalDigest(input);modelRef(input.model);
  if(input.authority?.kind!=='platform')fail('AUTHORITY_FORBIDDEN');
  shape(input.authority,['kind']);
  const type=model.relationTypes.find(t=>t.id===input.typeId);if(!type)fail('UNKNOWN_RELATION_TYPE');
  entries(input.participants);const seen=new Set<string>();
  const participants=input.participants.map(p=>{
    shape(p,['roleId','objectId']);
    identifier(p.roleId);identifier(p.objectId);const role=type.roles.find(r=>r.id===p.roleId);if(!role)fail('UNKNOWN_ROLE');
    const key=JSON.stringify([p.roleId,p.objectId]);if(seen.has(key))fail('DUPLICATE_PARTICIPANT');seen.add(key);
    const o=objects.find(o=>o.objectId===p.objectId);if(!o)fail('OBJECT_NOT_FOUND');
    if(canonicalDigest(o.model)!==canonicalDigest(input.model))fail('MODEL_MISMATCH');
    if(!role.objectTypeIds.includes(o.typeId))fail('PARTICIPANT_TYPE');
    if(role.maxRelationsPerObject!==undefined){
      const count=relations.filter(r=>r.relationId!==input.relationId&&r.model.modelId===input.model.modelId&&r.model.version===input.model.version&&r.typeId===input.typeId&&r.participants.some(q=>q.roleId===p.roleId&&q.objectId===p.objectId)).length;
      if(count>=role.maxRelationsPerObject)fail('RELATION_LIMIT');
    }
    return {...p,objectRevision:o.revision};
  });
  for(const role of type.roles){const count=participants.filter(p=>p.roleId===role.id).length;if(count<role.min||count>role.max)fail('CARDINALITY');}
  return participants;
}
