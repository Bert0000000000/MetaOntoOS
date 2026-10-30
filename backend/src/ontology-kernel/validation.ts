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
