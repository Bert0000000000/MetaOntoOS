/** Synthetic logical model shared by engines; never consumes production records. */
export function createFixture({size=100}={}){
 if(!Number.isSafeInteger(size)||size<6||size>100000)throw new RangeError('Fixture size must be 6..100000');
 const fixture={models:[],entities:[],relations:[],supplies:[]};
 for(const workspace of ['g0_a','g0_b'])for(const version of [1,2]){
  const key=(kind,id)=>`${workspace}:${version}:${kind}:${id}`;
  fixture.models.push({workspace,version,state:version===1?'published':'draft'});
  const add=(kind,id,visibility='public',value=0)=>fixture.entities.push({workspace,version,kind,id,key:key(kind,id),name:`${kind}-${id}-v${version}`,visibility,value:value+version*1000});
  for(let n=0;n<4;n++)add('product',`p${n}`,n===1?'private':'public',n);
  for(let n=0;n<size;n++)add('material',`m${n}`,'public',n);
  add('supplier','s0');
  const edge=(id,fromKind,from,toKind,to,authority='source')=>fixture.relations.push({workspace,version,kind:'composition',id:`${workspace}:${version}:${id}`,from:key(fromKind,from),to:key(toKind,to),quantity:1,authority,visibility:'public'});
  edge('r0','product','p0','product','p1');edge('r1','product','p1','material','m0');
  edge('r2','product','p0','material','m1');edge('r3','product','p0','material','m2');
  edge('r4','product','p0','product','p2');edge('r5','product','p2','material','m3');
  edge('r6','product','p2','product','p3','platform');
  for(let n=4;n<size;n++)edge(`r${n+3}`,'product','p3','material',`m${n}`);
  fixture.supplies.push({workspace,version,id:`${workspace}:${version}:supply0`,supplier:key('supplier','s0'),material:key('material','m1'),product:key('product','p0')});
 }
 return fixture;
}

/** Independent in-memory oracle: adapters must execute native queries, not call this as implementation. */
export function expectedDescendants(fixture,start,{workspace,version,maxDepth=3,publicOnly=false}={}){
 if(!Number.isSafeInteger(maxDepth)||maxDepth<1||maxDepth>6)throw new RangeError('Traversal depth must be 1..6');
 const entities=new Map(fixture.entities.filter(e=>e.workspace===workspace&&e.version===version&&(!publicOnly||e.visibility==='public')).map(e=>[e.key,e]));
 if(!entities.has(start))return [];
 const edges=fixture.relations.filter(r=>r.workspace===workspace&&r.version===version&&(!publicOnly||r.visibility!=='private')&&entities.has(r.from)&&entities.has(r.to));
 const seen=new Set([start]),queue=[[start,0]],result=[];
 for(let i=0;i<queue.length;i++){const [key,depth]=queue[i];if(depth===maxDepth)continue;for(const edge of edges){if(edge.from!==key||seen.has(edge.to))continue;seen.add(edge.to);result.push(edge.to);queue.push([edge.to,depth+1]);}}
 return result.sort();
}

export function summarizeEvidence({checks=[]}={}){
 const expected=Array.from({length:12},(_,i)=>`V${i+1}`),seen=new Set(),duplicates=[],invalid=[],counts={pass:0,fail:0,partial:0,unsupported:0,'not-run':0};
 for(const c of checks){
  if(seen.has(c.id))duplicates.push(c.id);seen.add(c.id);
  if(!expected.includes(c.id)||!Object.hasOwn(counts,c.status)||!['native','adapter','platform','mixed'].includes(c.layer)||!c.evidence||typeof c.evidence!=='object'||!Object.keys(c.evidence).length)invalid.push(c.id??'unknown');
  if(Object.hasOwn(counts,c.status))counts[c.status]++;
 }
 const missing=expected.filter(id=>!seen.has(id));
 const valid=!missing.length&&!duplicates.length&&!invalid.length;
 return {passed:valid&&counts.pass===12,complete:valid&&!counts['not-run']&&!counts.partial,required:12,missing,duplicates,invalid,counts};
}
