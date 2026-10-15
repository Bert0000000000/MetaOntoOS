import { isRecord } from '../../services/modeling-helpers.ts';
export interface RecoveryConflict {path:string;before:unknown;mine:unknown;latest:unknown}
const equal=(a:unknown,b:unknown):boolean=>{
  if(Object.is(a,b))return true;
  if(Array.isArray(a)&&Array.isArray(b))return a.length===b.length&&a.every((v,i)=>equal(v,b[i]));
  if(isRecord(a)&&isRecord(b))return Object.keys(a).length===Object.keys(b).length&&Object.keys(a).every(k=>Object.hasOwn(b,k)&&equal(a[k],b[k]));
  return false;
};
function identity(v:unknown):string|undefined{
  if(!isRecord(v))return undefined;
  if(typeof v.semanticId==='string'&&typeof v.version==='string')return `pin:${v.semanticId}@${v.version}`;
  for(const k of ['id','propertyId','name','value'])if(typeof v[k]==='string'&&v[k])return `${k}:${v[k]}`;
  return undefined;
}
const pinSemantic=(v:unknown):string|undefined=>isRecord(v)&&typeof v.semanticId==='string'&&typeof v.version==='string'?v.semanticId:undefined;
/** Three-way replay by stable row identity. Returns a preview; never writes. */
export function rebaseModelingEdit<T>(base:T,mine:T,latest:T):{value:T;base:T;conflicts:RecoveryConflict[]}{
  const conflicts:RecoveryConflict[]=[];
  const align=(b:unknown,l:unknown):unknown=>{
    if(Array.isArray(b)&&Array.isArray(l))return l.map(row=>{
      if(!isRecord(row))return structuredClone(row);
      const prior=(identity(row)!==undefined?b.find(v=>identity(v)===identity(row)):undefined)||(!row.id?b.find(v=>isRecord(v)&&v.id&&['propertyId','name','value'].some(k=>row[k]!==undefined&&row[k]===v[k])):undefined);
      return align(prior,isRecord(prior)&&prior.id&&!row.id?{...row,id:prior.id}:row);
    });
    if(isRecord(b)&&isRecord(l))return Object.fromEntries(Object.entries(l).map(([k,v])=>[k,align(b[k],v)]));
    return structuredClone(l);
  };
  const alignedLatest=align(base,latest) as T;
  const replay=(b:unknown,m:unknown,l:unknown,path:string):unknown=>{
    if(equal(b,m))return structuredClone(l);
    if(isRecord(b)&&isRecord(m)&&isRecord(l)){
      const out=structuredClone(l);
      for(const k of new Set([...Object.keys(b),...Object.keys(m)]))if(!equal(b[k],m[k])){
        const next=replay(b[k],m[k],l[k],path?`${path}.${k}`:k);
        if(next===undefined)delete out[k];else out[k]=next;
      }
      return out;
    }
    if(Array.isArray(b)&&Array.isArray(m)&&Array.isArray(l)&&[...b,...m,...l].every(v=>identity(v)!==undefined)){
      const latestRows=l;
      const match=(row:unknown,list:unknown[])=>list.find(v=>identity(v)===identity(row));
      const pinArray=[...b,...m,...l].every(v=>pinSemantic(v)!==undefined);
      const overlaps=new Set<string>(),emitted=new Set<string>();
      if(pinArray)for(const id of new Set(b.map(pinSemantic))){
        const before=b.filter(v=>pinSemantic(v)===id),mine=m.filter(v=>pinSemantic(v)===id),latest=l.filter(v=>pinSemantic(v)===id);
        // A removed base tuple can have become a different version. Tuple identity
        // alone mistakes competing upgrades for independent additions. Without a
        // durable row ID, review the same semantic's whole selected version set.
        // Retained legacy multi-version pins are never globally collapsed.
        const sharedRemoval=before.some(v=>!match(v,mine)&&!match(v,latest));
        const sameSelection=mine.length===latest.length&&mine.every(v=>match(v,latest));
        if(sharedRemoval&&!sameSelection){overlaps.add(id!);conflicts.push({path:`${path}[semantic:${id}]`,before,mine,latest});}
      }
      const out:unknown[]=[];
      const emitSelection=(id:string)=>{
        if(emitted.has(id))return;emitted.add(id);
        for(const edit of m.filter(v=>pinSemantic(v)===id)){
          const prior=match(edit,b),saved=match(edit,l);
          const baseline=prior||(isRecord(edit)?{semanticId:edit.semanticId,version:edit.version}:undefined);
          out.push(saved?replay(baseline,edit,saved,`${path}[${identity(edit)}]`):structuredClone(edit));
        }
      };
      for(const row of latestRows){const id=pinSemantic(row);if(id!==undefined&&overlaps.has(id)){emitSelection(id);continue;}const prior=match(row,b),edit=match(row,m);if(prior&&!edit){if(!equal(prior,row))conflicts.push({path:`${path}[${identity(row)}]`,before:prior,mine:undefined,latest:row});continue;}out.push(prior&&edit?replay(prior,edit,row,`${path}[${identity(row)}]`):structuredClone(row));}
      for(const row of m){const id=pinSemantic(row);if(id!==undefined&&overlaps.has(id)){emitSelection(id);continue;}if(!match(row,latestRows)){const prior=match(row,b);if(!prior||!equal(prior,row))out.push(replay(prior,row,undefined,`${path}[${identity(row)}]`));}}
      // Fixed pins are a set; removing/upgrading one is not a row reorder.
      if(pinArray)return out;
      const beforeOrder=b.filter(v=>match(v,m)).map(identity),mineOrder=m.filter(v=>match(v,b)).map(identity);
      const lastExisting=m.reduce<number>((last,v,i)=>match(v,b)?i:last,-1),insertedBeforeExisting=m.some((v,i)=>i<lastExisting&&!match(v,b));
      if(!equal(beforeOrder,mineOrder)||insertedBeforeExisting){
        const latestOrder=latestRows.filter(v=>match(v,b)).map(identity);
        if(!equal(beforeOrder,latestOrder)&&!equal(mineOrder,latestOrder))conflicts.push({path:`${path}.顺序`,before:beforeOrder,mine:mineOrder,latest:latestOrder});
        return [...m.map(v=>match(v,out)).filter(v=>v!==undefined),...out.filter(v=>!match(v,m))];
      }
      return out;
    }
    if(!equal(b,l)&&!equal(m,l))conflicts.push({path,before:b,mine:m,latest:l});
    return structuredClone(m);
  };
  return {value:replay(base,mine,alignedLatest,'') as T,base:alignedLatest,conflicts};
}
export function publicationRevisionMatches(revision:number,check:{revision:number}):boolean{return revision===check.revision;}
