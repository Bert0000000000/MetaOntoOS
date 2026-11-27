import type {SharedChangeDetail} from '../../../frontend/packages/workbench/src/contracts/shared.ts';

const COLLECTIONS=['members','groups','resources','roles','policies','credentials'] as const;

function records(value:unknown):Record<string,unknown>[]{
  return Array.isArray(value)?value.filter((item):item is Record<string,unknown>=>item!==null&&typeof item==='object'&&!Array.isArray(item)):[];
}

function scalar(value:unknown):unknown{
  if(value===null||['string','number','boolean'].includes(typeof value))return typeof value==='string'?value.slice(0,200):value;
  if(Array.isArray(value))return `[${value.length} 项]`;
  return '[对象]';
}

function isRecord(value:unknown):value is Record<string,unknown>{
  return value!==null&&typeof value==='object'&&!Array.isArray(value);
}

function changedFields(before:Record<string,unknown>,after:Record<string,unknown>,prefix='',depth=0):{fields:string[];beforeValues:Record<string,unknown>;afterValues:Record<string,unknown>}{
  const fields:string[]=[],beforeValues:Record<string,unknown>={},afterValues:Record<string,unknown>={};
  for(const key of new Set([...Object.keys(before),...Object.keys(after)])){
    if(JSON.stringify(before[key])===JSON.stringify(after[key]))continue;
    const name=prefix?`${prefix}.${key}`:key;
    // One nested level keeps role grants/settings readable without dumping an unbounded graph.
    if(depth<2&&isRecord(before[key])&&isRecord(after[key])){
      const nested=changedFields(before[key] as Record<string,unknown>,after[key] as Record<string,unknown>,name,depth+1);
      fields.push(...nested.fields);Object.assign(beforeValues,nested.beforeValues);Object.assign(afterValues,nested.afterValues);continue;
    }
    fields.push(name);
    beforeValues[name]=scalar(before[key]);
    afterValues[name]=scalar(after[key]);
  }
  return {fields,beforeValues,afterValues};
}

/** Bounded field-level summary of the snapshots already retained in the shared history. */
export function diffSharedState(before:Record<string,unknown>|null,after:Record<string,unknown>):SharedChangeDetail[]{
  const out:SharedChangeDetail[]=[];
  for(const collection of COLLECTIONS){
    const left=new Map(records(before?.[collection]).map(item=>[String(item.id??''),item]));
    const right=new Map(records(after[collection]).map(item=>[String(item.id??''),item]));
    for(const [id,item] of right){
      const previous=left.get(id);
      if(!previous){out.push({collection,id,kind:'added',fields:['*'],after:Object.fromEntries(Object.entries(item).map(([key,value])=>[key,scalar(value)]))});continue;}
      const changed=changedFields(previous,item);
      if(changed.fields.length)out.push({collection,id,kind:'modified',fields:changed.fields,before:changed.beforeValues,after:changed.afterValues});
    }
    for(const [id] of left)if(!right.has(id))out.push({collection,id,kind:'removed',fields:['*'],before:Object.fromEntries(Object.entries(left.get(id)??{}).map(([key,value])=>[key,scalar(value)]))});
  }
  for(const key of ['identity','settings','brand','dsh'] as const){
    const previous=before?.[key],current=after[key];
    if(JSON.stringify(previous)!==JSON.stringify(current)){
      const p=previous&&typeof previous==='object'&&!Array.isArray(previous)?previous as Record<string,unknown>:{};
      const c=current&&typeof current==='object'&&!Array.isArray(current)?current as Record<string,unknown>:{};
      const changed=changedFields(p,c);
      if(changed.fields.length)out.push({collection:'settings',id:key,kind:'modified',fields:changed.fields,before:changed.beforeValues,after:changed.afterValues});
    }
  }
  return out.slice(0,100);
}
