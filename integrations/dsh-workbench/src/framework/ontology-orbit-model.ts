import { dashboardStorageKeys } from './dashboard.ts';
import { readOntologyFrontendModel } from '../../../../frontend/packages/workbench/src/services/ontology-service.ts';

export interface OrbitProperty { id: string; key: string; name: string; type: string; required: boolean; identifier: boolean }
export interface OrbitObject { id: string; key: string; name: string; parentId: string; description: string; lifecycle: string[]; properties: OrbitProperty[]; index: number }
export interface OrbitRelation { a: string; b: string; name: string; type: 'relation'; direction: string }
export interface OrbitModel { status: 'ready' | 'unavailable' | 'loading'; source: 'saved' | 'seed'; objects: OrbitObject[]; relations: OrbitRelation[]; message: string }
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
    return {status:'ready',source,objects,relations,message:objects.length?'': '尚无本体对象，请在本体中心创建后返回首页。'};
  } catch { return unavailable(); }
}

/** JSON for first-party inline script data; names can never close the script element. */
export function serializeOrbitValue(value:unknown):string {
  return JSON.stringify(value).replace(/</g,'\\u003c').replace(/>/g,'\\u003e').replace(/&/g,'\\u0026').replace(/\u2028/g,'\\u2028').replace(/\u2029/g,'\\u2029');
}
