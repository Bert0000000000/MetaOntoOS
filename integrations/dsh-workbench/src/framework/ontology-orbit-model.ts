import { dashboardStorageKeys } from './dashboard.ts';
import { readOntologyFrontendModel } from '../../../../frontend/packages/workbench/src/services/ontology-service.ts';

export interface OrbitProperty { id: string; key: string; name: string; type: string; required: boolean; identifier: boolean }
export interface OrbitObject { id: string; key: string; name: string; parentId: string; description: string; lifecycle: string[]; properties: OrbitProperty[]; index: number }
export interface OrbitRelation { a: string; b: string; name: string; type: 'relation'; direction: string }
export interface OrbitModel { status: 'ready' | 'unavailable' | 'loading'; source: 'saved' | 'seed' | 'live'; objects: OrbitObject[]; relations: OrbitRelation[]; message: string }
type Entry=Record<string,unknown>;
const entry=(value:unknown):Entry|null=>value!==null&&typeof value==='object'&&!Array.isArray(value)?value as Entry:null;
const text=(value:unknown)=>typeof value==='string'?value.trim():'';
const unavailable=():OrbitModel=>({status:'unavailable',source:'saved',objects:[],relations:[],message:'本体模型暂时无法读取，请在本体中心检查后返回首页。'});
const typeNames:Record<string,string>={string:'文本',text:'文本',decimal:'数值',number:'数值',integer:'整数',int:'整数',boolean:'布尔',bool:'布尔',date:'日期',datetime:'日期时间',timestamp:'日期时间',enum:'枚举',reference:'引用',object:'对象',array:'列表'};

/** Read only. The center's saved working copy is authoritative, including an empty save. */
export function readOntologyOrbit(storage:Pick<Storage,'getItem'>,createSeed?:()=>unknown):OrbitModel {
  try {
    const formal=readOntologyFrontendModel(storage);
    const raw=formal ? null : storage.getItem(dashboardStorageKeys.ontology),source=formal || raw!==null?'saved':'seed';
    const state=entry(formal || (raw===null?createSeed?.():JSON.parse(raw))),working=entry(state?.working);
    if(state?.schemaVersion!==2||!working||!Array.isArray(working.objects)||!Array.isArray(working.relations))return unavailable();
    const objects:OrbitObject[]=[];
    for(const [index,value] of working.objects.entries()) {
      const object=entry(value);
      if(!object||!text(object.id)||!text(object.name)||!Array.isArray(object.properties))return unavailable();
      const properties:OrbitProperty[]=[];
      for(const value of object.properties) {
        const property=entry(value);
        if(!property||!text(property.id)||!text(property.name))return unavailable();
        properties.push({id:text(property.id),key:text(property.key)||text(property.id),name:text(property.name),type:typeNames[text(property.type)]||text(property.type)||'文本',required:property.required===true,identifier:property.identifier===true||text(property.key)===text(object.identifier)});
      }
      if(new Set(properties.map(property=>property.id)).size!==properties.length)return unavailable();
      objects.push({id:text(object.id),key:text(object.key)||text(object.id),name:text(object.name),parentId:text(object.parentId),description:text(object.description),lifecycle:Array.isArray(object.lifecycle)?object.lifecycle.map(text).filter(Boolean):[],properties,index});
    }
    const byId=new Map(objects.map(object=>[object.id,object]));
    if(byId.size!==objects.length)return unavailable();
    for(const object of objects) {
      const visited=new Set<string>();let current:OrbitObject|undefined=object;
      while(current) {
        if(visited.has(current.id))return unavailable();visited.add(current.id);
        if(current.parentId&&!byId.has(current.parentId))return unavailable();
        current=byId.get(current.parentId);
      }
    }
    const relations:OrbitRelation[]=[];
    for(const value of working.relations) {
      const relation=entry(value);
      if(!relation||!byId.has(text(relation.from))||!byId.has(text(relation.to)))return unavailable();
      const reverse=relation.direction==='reverse'||relation.direction==='backward';
      relations.push({a:text(reverse?relation.to:relation.from),b:text(reverse?relation.from:relation.to),name:text(relation.name),type:'relation',direction:text(relation.direction)});
    }
     return {status:'ready',source,objects,relations,message:objects.length?'': '尚无本体，请在本体中心创建后返回首页。'};
 } catch { return unavailable(); }
}

/**
 * Build the home orbit from the kernel's active-library overview: every active published object
 * type becomes one node and every active relation type becomes an edge between its declared roles.
 * The kernel directory pages by version, but this input is already the complete active set at one
 * data revision, so home counts and cards always agree with the type-first ontology center.
 */
export function orbitModelFromActiveOverview(payload:unknown):OrbitModel {
 const invalid=():OrbitModel=>({status:'unavailable',source:'live',objects:[],relations:[],message:'已发布对象类型总览响应无效，请刷新后重试。'});
 const root=entry(payload);
 if(!root||!Array.isArray(root.models))return invalid();
 const objects:OrbitObject[]=[],relations:OrbitRelation[]=[];
 const byId=new Map<string,OrbitObject>();
 for(const item of root.models){
  const overview=entry(item),definition=entry(overview?.definition);
  if(!definition||!Array.isArray(definition.objectTypes)||!Array.isArray(definition.relationTypes))return invalid();
  const declaredIds=new Set<string>();
  for(const value of definition.objectTypes){
   const type=entry(value),id=text(type?.id),name=text(type?.name)||id;
   if(!type||!id||!name||declaredIds.has(id)||!Array.isArray(type.properties))return invalid();
   declaredIds.add(id);
   // Existing libraries can contain the same object type id in two active model records.
   // Keep the first definition (models are ordered by modelId) so the whole home graph stays usable.
   if(byId.has(id))continue;
   const properties:OrbitProperty[]=[],seenProperties=new Set<string>();
   for(const propertyValue of type.properties){
    const property=entry(propertyValue),propertyId=text(property?.id),propertyName=text(property?.name);
    if(!propertyId||!propertyName||seenProperties.has(propertyId))return invalid();seenProperties.add(propertyId);
    properties.push({id:propertyId,key:text(property?.key)||propertyId,name:propertyName,type:typeNames[text(property?.type)]||text(property?.type)||'文本',required:property?.required===true,identifier:property?.identifier===true||text(property?.key)===text(type.identifier)});
   }
   const object:OrbitObject={id,key:text(type.key)||id,name,parentId:text(type.parentId),description:text(type.description),lifecycle:Array.isArray(type.lifecycle)?type.lifecycle.map(text).filter(Boolean):[],properties,index:objects.length};
   byId.set(id,object);objects.push(object);
  }
 }
 // A stale parent reference must not break an otherwise readable library. Keep only parent links
 // that resolve inside the active set and do not form a cycle.
 for(const object of objects){
  if(!object.parentId)continue;
  if(!byId.has(object.parentId)||object.parentId===object.id){object.parentId='';continue;}
  const visited=new Set<string>([object.id]);let current=byId.get(object.parentId);
  while(current){if(visited.has(current.id)){object.parentId='';break;}visited.add(current.id);current=current.parentId?byId.get(current.parentId):undefined;}
 }
 for(const item of root.models){
  const overview=entry(item),definition=entry(overview?.definition);
  if(!definition||!Array.isArray(definition.relationTypes))return invalid();
  for(const value of definition.relationTypes){
   const relation=entry(value),name=text(relation?.name)||text(relation?.id);
   if(!name)return invalid();
   const roles:Array<Entry|null>=Array.isArray(relation?.roles)?relation.roles.map(entry):[];
   const roleType=(role:Entry|null)=>Array.isArray(role?.objectTypeIds)?text(role.objectTypeIds[0]):'';
   const rawFrom=text(relation?.from)||roleType(roles[0]),rawTo=text(relation?.to)||roleType(roles[1]);
   if(!byId.has(rawFrom)||!byId.has(rawTo))continue; // never draw or count a relation with a missing active endpoint
   const direction=text(relation?.direction)||'forward',reverse=direction==='reverse'||direction==='backward';
   relations.push({a:reverse?rawTo:rawFrom,b:reverse?rawFrom:rawTo,name,type:'relation',direction});
  }
 }
 return {status:'ready',source:'live',objects,relations,message:objects.length?'':'尚无已发布对象类型，请在本体中心创建并发布后返回首页。'};
}

/** JSON for first-party inline script data; names can never close the script element. */
export function serializeOrbitValue(value:unknown):string {
  return JSON.stringify(value).replace(/</g,'\\u003c').replace(/>/g,'\\u003e').replace(/&/g,'\\u0026').replace(/\u2028/g,'\\u2028').replace(/\u2029/g,'\\u2029');
}
