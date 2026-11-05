import type {DataMappingService,MappingContext,MappingPlan,MappingRun,MappingOutcome,MappingCoverage} from '../contracts/data-mapping.ts';
const LIMIT=2*1024*1024;
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const exact=(v:unknown,ks:string[]):v is Record<string,unknown>=>record(v)&&Object.keys(v).length===ks.length&&ks.every(k=>Object.hasOwn(v,k));
const count=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
const text=(v:unknown):v is string=>typeof v==='string'&&v.length<=2000&&!/[\p{Cc}\p{Cs}]/u.test(v);
const id=(v:unknown):v is string=>text(v)&&v.length>0&&v.length<=128&&v.trim()===v&&!/[/\\%]/u.test(v)&&v!=='.'&&v!=='..';
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(v);
const digest=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const model=(v:unknown)=>exact(v,['modelId','version','digest'])&&id(v.modelId)&&id(v.version)&&digest(v.digest);
const unique=(vs:unknown[],key:(v:any)=>unknown)=>new Set(vs.map(key)).size===vs.length;
const conversion=(v:unknown)=>v==='string'||v==='number'||v==='boolean'||v==='date'||v==='enum'||v==='reference';
const transformText=(v:unknown,max:number):v is string=>typeof v==='string'&&v.length>0&&v.length<=max&&v.trim()===v&&!/[\p{Cc}\p{Cs}]/u.test(v);
const transformKeys=(v:Record<string,unknown>)=>['defaultValue','lookup','unitScale'].filter(key=>Object.hasOwn(v,key));
/** The additive transform keys stay optional; a plan without them is byte-for-byte the old shape. */
function transformOk(v:Record<string,unknown>,kind:unknown):boolean{
 if(Object.hasOwn(v,'defaultValue')){
  const fallback=v.defaultValue;
  if(kind==='number'?!Number.isFinite(fallback):kind==='boolean'?typeof fallback!=='boolean':!(transformText(fallback,512)&&(kind!=='date'||Number.isFinite(Date.parse(fallback as string)))))return false;
 }
 if(Object.hasOwn(v,'lookup')){
  const lookup=v.lookup;
  if(!Array.isArray(lookup)||lookup.length<1||lookup.length>200)return false;
  const seen=new Set<unknown>();
  for(const entry of lookup){if(!record(entry)||!exact(entry,['from','to'])||!transformText(entry.from,512)||!transformText(entry.to,512)||seen.has(entry.from))return false;seen.add(entry.from);}
 }
 if(Object.hasOwn(v,'unitScale')){
  if(kind!=='number')return false;
  const scale=v.unitScale;
  if(!record(scale)||Object.keys(scale).some(key=>!['factor','offset','from','to'].includes(key)))return false;
  if(typeof scale.factor!=='number'||!Number.isFinite(scale.factor)||scale.factor===0||Math.abs(scale.factor)>1e12)return false;
  if(scale.offset!==undefined&&(typeof scale.offset!=='number'||!Number.isFinite(scale.offset)))return false;
  for(const key of ['from','to'] as const)if(scale[key]!==undefined&&!transformText(scale[key],64))return false;
 }
 return true;
}
const invalid=()=>Object.assign(Error('对象映射响应无效或与请求不一致，请重新读取。'),{code:'INVALID_DATA_MAPPING_RESPONSE'});
const bad=()=>Error('对象映射参数无效，请核对来源版本、模型与修订。');
function validPlan(v:unknown):v is MappingPlan{
 if(!record(v))return false;
 const asset=Object.hasOwn(v,'assetId'),composite=Object.hasOwn(v,'identityColumnIds'),keys=['datasetId','sourceRunId','model','typeId',composite?'identityColumnIds':'identityColumnId','fields',...(Object.hasOwn(v,'ruleIds')?['ruleIds']:[]),...(Object.hasOwn(v,'relations')?['relations']:[]),...(asset?['assetId','assetRevision']:[])];
 const identityOk=composite?Array.isArray(v.identityColumnIds)&&v.identityColumnIds.length>=1&&v.identityColumnIds.length<=8&&unique(v.identityColumnIds,x=>x)&&v.identityColumnIds.every(id):id(v.identityColumnId);
 const rulesOk=!Object.hasOwn(v,'ruleIds')||(Array.isArray(v.ruleIds)&&v.ruleIds.length<=50&&unique(v.ruleIds,x=>x)&&v.ruleIds.every(id));
 const relationValuesOk=(r:Record<string,unknown>)=>!Object.hasOwn(r,'values')||(Array.isArray(r.values)&&r.values.length<=50&&unique(r.values,x=>x?.propertyId)&&r.values.every(x=>record(x)&&exact(x,['propertyId','columnId','conversion',...transformKeys(x)])&&id(x.propertyId)&&id(x.columnId)&&conversion(x.conversion)&&transformOk(x,x.conversion)));
 const relationsOk=!Object.hasOwn(v,'relations')||(Array.isArray(v.relations)&&v.relations.length<=50&&unique(v.relations,x=>x?.relationId)&&v.relations.every(r=>exact(r,['relationId','foreignKeyColumnId','targetTypeId','targetIdentityColumnId',...(record(r)&&Object.hasOwn(r,'values')?['values']:[])])&&id(r.relationId)&&id(r.foreignKeyColumnId)&&id(r.targetTypeId)&&id(r.targetIdentityColumnId)&&relationValuesOk(r)));
 return exact(v,keys)&&digest(v.datasetId)&&uuid(v.sourceRunId)&&model(v.model)&&id(v.typeId)&&identityOk&&(!asset||text(v.assetId)&&count(v.assetRevision))&&Array.isArray(v.fields)&&v.fields.length<=200&&unique(v.fields,f=>f?.propertyId)&&v.fields.every(f=>record(f)&&exact(f,['propertyId','columnId','conversion',...transformKeys(f)])&&id(f.propertyId)&&id(f.columnId)&&conversion(f.conversion)&&transformOk(f,f.conversion))&&rulesOk&&relationsOk;
}
function validContext(v:unknown):v is MappingContext{
 if(!exact(v,['canManage','sources','targets'])||typeof v.canManage!=='boolean'||!Array.isArray(v.sources)||!Array.isArray(v.targets))return false;
 const relationTypesOk=(t:Record<string,unknown>)=>!Object.hasOwn(t,'relationTypes')||(Array.isArray(t.relationTypes)&&t.relationTypes.every(r=>record(r)&&exact(r,['id','roles',...(Object.hasOwn(r,'properties')?['properties']:[]),...(Object.hasOwn(r,'name')?['name']:[]),...(Object.hasOwn(r,'from')?['from']:[]),...(Object.hasOwn(r,'to')?['to']:[])])&&id(r.id)&&(!Object.hasOwn(r,'name')||text(r.name))&&(!Object.hasOwn(r,'properties')||Array.isArray(r.properties)&&unique(r.properties,p=>p?.id)&&r.properties.every(p=>exact(p,['id','kind','required'])&&id(p.id)&&conversion(p.kind)&&typeof p.required==='boolean'))&&Array.isArray(r.roles)&&r.roles.every(role=>exact(role,['id','objectTypeIds','min','max'])&&id(role.id)&&Array.isArray(role.objectTypeIds)&&role.objectTypeIds.every(id)&&count(role.min)&&count(role.max))));
 const rulesOk=(t:Record<string,unknown>)=>!Object.hasOwn(t,'rules')||(Array.isArray(t.rules)&&t.rules.every(r=>record(r)&&exact(r,['id','name','kind','objectId','executable',...(Object.hasOwn(r,'requiresSourceIdentity')?['requiresSourceIdentity']:[]),...(Object.hasOwn(r,'reason')?['reason']:[])])&&id(r.id)&&text(r.name)&&['identity','value','business'].includes(String(r.kind))&&id(r.objectId)&&typeof r.executable==='boolean'&&(!Object.hasOwn(r,'requiresSourceIdentity')||typeof r.requiresSourceIdentity==='boolean')&&(!Object.hasOwn(r,'reason')||text(r.reason))));
 return unique(v.sources,s=>s?.datasetId)&&v.sources.every(s=>{const asset=s?.kind==='asset';const expected=asset?['datasetId','datasetName','sourceName','runId','rowCount','columns','kind','assetId','assetRevision']:['datasetId','datasetName','sourceName','runId','rowCount','columns','kind'];return exact(s,expected)&&digest(s.datasetId)&&text(s.datasetName)&&text(s.sourceName)&&uuid(s.runId)&&count(s.rowCount)&&s.rowCount<=2000&&(!asset||text(s.assetId)&&count(s.assetRevision))&&Array.isArray(s.columns)&&unique(s.columns,c=>c?.id)&&s.columns.every(c=>exact(c,['id','name'])&&id(c.id)&&text(c.name))})&&unique(v.targets,t=>JSON.stringify(t?.model))&&v.targets.every(t=>{const target=record(t)?t:{};return exact(t,['model','objectTypes',...(Object.hasOwn(target,'relationTypes')?['relationTypes']:[]),...(Object.hasOwn(target,'rules')?['rules']:[])])&&model(t.model)&&Array.isArray(t.objectTypes)&&unique(t.objectTypes,o=>o?.id)&&t.objectTypes.every(o=>exact(o,['id','properties'])&&id(o.id)&&Array.isArray(o.properties)&&unique(o.properties,p=>p?.id)&&o.properties.every(p=>exact(p,['id','kind','required'])&&id(p.id)&&conversion(p.kind)&&typeof p.required==='boolean'))&&relationTypesOk(target)&&rulesOk(target)});
}
export function validMappingOutcome(v:unknown,runId:string):v is MappingOutcome{
 if(!record(v)||v.operationId!=='mapping-'+runId)return false;
 if(v.state==='committed')return exact(v,['state','operationId','receipt'])&&exact(v.receipt,['kind','entityId','revision'])&&v.receipt.kind==='materializeObjects'&&v.receipt.entityId===runId&&v.receipt.revision===1;
 if(v.state==='unknown')return exact(v,['state','operationId','reconciliationRequired'])&&v.reconciliationRequired===true;
 if(v.state==='rejected')return exact(v,['state','operationId','code'])&&id(v.code);
 return v.state==='conflict'&&exact(v,['state','operationId','code',...(Object.hasOwn(v,'actualRevision')?['actualRevision']:[])])&&id(v.code)&&(!Object.hasOwn(v,'actualRevision')||count(v.actualRevision));
}
function validRun(v:unknown):v is MappingRun{
 if(!exact(v,['id','revision','createdAt','updatedAt','canAct','plan','source','graphRevision','status','summary','issues','issuesTruncated','comparison','operationId','outcome'])||!uuid(v.id)||!count(v.revision)||!text(v.createdAt)||!Number.isFinite(Date.parse(v.createdAt))||!text(v.updatedAt)||!Number.isFinite(Date.parse(v.updatedAt))||typeof v.canAct!=='boolean'||!validPlan(v.plan)||v.operationId!=='mapping-'+v.id||typeof v.graphRevision!=='string'||!/^(0|[1-9][0-9]{0,19})$/.test(v.graphRevision)||!['blocked','ready','committed','rejected','conflict','unknown','not_committed'].includes(String(v.status)))return false;
 const s=record(v.source)?v.source:{},n=v.summary,asset=Object.hasOwn(s,'assetId');
 const sourceOk=asset?exact(s,['assetId','assetRevision','rowCount','inputDigest'])&&text(s.assetId)&&count(s.assetRevision)&&count(s.rowCount)&&s.rowCount<=2000&&digest(s.inputDigest):exact(s,['sourceId','datasetRevision','sourceRevision','rowCount','inputDigest'])&&uuid(s.sourceId)&&count(s.datasetRevision)&&count(s.sourceRevision)&&count(s.rowCount)&&s.rowCount<=2000&&digest(s.inputDigest);
 if(!sourceOk||!exact(n,['totalRows','validRows','issueCount','createCount','updateCount'])||!Object.values(n).every(count)||!count(n.totalRows)||!count(n.validRows)||!count(n.issueCount)||!count(n.createCount)||!count(n.updateCount)||n.totalRows!==s.rowCount||(n.totalRows===0?n.validRows!==0||n.issueCount!==1:n.validRows+n.issueCount!==n.totalRows)||n.createCount+n.updateCount>n.validRows)return false;
 if(!Array.isArray(v.issues)||v.issues.length!==Math.min(200,n.issueCount)||v.issuesTruncated!==(n.issueCount>200)||!unique(v.issues,i=>i?.row)||!v.issues.every(i=>exact(i,['row','code','message',...(Object.hasOwn(i??{},'field')?['field']:[]),...(Object.hasOwn(i??{},'objectId')?['objectId']:[])])&&count(i.row)&&(n.totalRows===0?i.row===0&&i.code==='EMPTY_INPUT':i.row>=1)&&id(i.code)&&text(i.message)&&(!Object.hasOwn(i,'field')||id(i.field))&&(!Object.hasOwn(i,'objectId')||id(i.objectId))))return false;
 if(v.comparison!==null&&(!exact(v.comparison,['previousRunId','resolved','remaining','unmatched'])||!uuid(v.comparison.previousRunId)||v.comparison.previousRunId===v.id||![v.comparison.resolved,v.comparison.remaining,v.comparison.unmatched].every(count)))return false;
 if(v.outcome!==null&&!validMappingOutcome(v.outcome,v.id))return false;
 if(['committed','rejected','conflict','unknown'].includes(String(v.status))&&(v.outcome as MappingOutcome|null)?.state!==v.status)return false;
 return (v.status!=='ready'||n.issueCount===0)&&(v.status!=='blocked'||n.issueCount>0||n.totalRows===0);
}
function same(a:unknown,b:unknown):boolean{if(a===b)return true;if(Array.isArray(a)&&Array.isArray(b))return a.length===b.length&&a.every((v,i)=>same(v,b[i]));return record(a)&&record(b)&&Object.keys(a).length===Object.keys(b).length&&Object.keys(a).every(k=>Object.hasOwn(b,k)&&same(a[k],b[k]));}
async function bounded(response:Response,signal?:AbortSignal):Promise<unknown>{
 if(Number(response.headers.get('Content-Length'))>LIMIT){await response.body?.cancel();throw invalid();}if(!response.body)return null;
 const reader=response.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true}),cancel=()=>{void reader.cancel().catch(()=>{});};let size=0,body='';signal?.addEventListener('abort',cancel,{once:true});
 try{while(true){signal?.throwIfAborted();const part=await reader.read();signal?.throwIfAborted();if(part.done)break;size+=part.value.byteLength;if(size>LIMIT){await reader.cancel();throw invalid();}body+=decoder.decode(part.value,{stream:true});}body+=decoder.decode();try{return JSON.parse(body);}catch{throw invalid();}}finally{signal?.removeEventListener('abort',cancel);reader.releaseLock();}
}
/** Immutable server runs only; uncertain writes retain the same operation and never retry. */
export function createHttpDataMappingService(options:{fetch?:typeof globalThis.fetch;baseUrl?:string}={}):DataMappingService{
 const fetcher=options.fetch??globalThis.fetch,base=(options.baseUrl??'/metaontoos-platform/semantic-data-api/mapping').replace(/\/$/,'');
 if(!/^\/(?!\/)[A-Za-z0-9_/-]+$/.test(base)||base.includes('//')||base.split('/').some(p=>p==='.'||p==='..'))throw Error('对象映射服务必须使用同源规范路径。');
 // Keep only operation evidence received by this identity's service instance. Server
 // reads still supply every plan, permission and revision; no browser facts persist.
 const evidence=new Map<string,MappingOutcome>();
 const remember=(id:string,result:MappingOutcome)=>{const previous=evidence.get(id);const known=previous?.state==='committed'?previous:result;evidence.set(id,known);return known;};
 function withEvidence(run:MappingRun):MappingRun{
  if(run.outcome?.state==='committed'||!evidence.has(run.id)&&run.outcome)remember(run.id,run.outcome);
  const known=evidence.get(run.id);if(!known)return run;
  return{...run,status:known.state==='rejected'&&known.code==='NOT_COMMITTED'?'not_committed':known.state,outcome:known};
 }
 async function request(path:string,body?:unknown,signal?:AbortSignal){
  signal?.throwIfAborted();const encoded=body===undefined?undefined:JSON.stringify(body);if(encoded&&new TextEncoder().encode(encoded).length>65536)throw bad();
  const response=await fetcher(base+path,{method:encoded?'POST':'GET',credentials:'same-origin',cache:'no-store',redirect:'error',headers:{Accept:'application/json',...(encoded?{'Content-Type':'application/json'}:{})},body:encoded,signal});
  let v:unknown;try{v=await bounded(response,signal);}catch(error){signal?.throwIfAborted();if(response.ok)throw error;}signal?.throwIfAborted();
  if(!response.ok)throw Object.assign(Error(record(v)&&text(v.message)?v.message:`对象映射请求失败（${response.status}）。`),{status:response.status,code:record(v)&&id(v.code)?v.code:'DATA_MAPPING_UNAVAILABLE'});
  if(response.headers.get('Content-Type')?.split(';',1)[0].trim().toLowerCase()!=='application/json')throw invalid();return v;
 }
 const path=(id:string)=>{if(!uuid(id))throw bad();return '/runs/'+id;};
 async function action(id:string,input:{revision:number},kind:'apply'|'reconcile',signal?:AbortSignal):Promise<MappingOutcome>{
  const target=path(id)+'/'+kind;if(!exact(input,['revision'])||!count(input.revision))throw bad();signal?.throwIfAborted();
  try{const v=await request(target,input,signal);return remember(id,validMappingOutcome(v,id)?v:{state:'unknown',operationId:'mapping-'+id,reconciliationRequired:true});}
  catch(e){signal?.throwIfAborted();if(record(e)&&(typeof e.status==='number'||e.name==='AbortError'))throw e;return remember(id,{state:'unknown',operationId:'mapping-'+id,reconciliationRequired:true});}
 }
 return{
  async context(signal){const v=await request('/context',undefined,signal);if(!validContext(v))throw invalid();return v;},
  async coverage(assetIds,signal){
   if(!Array.isArray(assetIds)||!assetIds.length||assetIds.length>50||new Set(assetIds).size!==assetIds.length||assetIds.some(id=>typeof id!=='string'||!/^[a-f0-9]{64}\.(?:d|t\.[A-Za-z0-9_-]+)$/.test(id)))throw bad();
   const v=await request('/coverage?assetIds='+encodeURIComponent(assetIds.join(',')),undefined,signal);
   if(!exact(v,['items'])||!Array.isArray(v.items)||!unique(v.items,item=>item?.assetId))throw invalid();
   if(!v.items.every((raw:unknown)=>{const item=raw as Record<string,unknown>;return exact(item,['assetId','typeId','status','issueCount','updatedAt'])&&typeof item.assetId==='string'&&assetIds.includes(item.assetId)&&id(item.typeId)&&typeof item.status==='string'&&['blocked','ready','committed','rejected','conflict','unknown','not_committed'].includes(item.status)&&count(item.issueCount)&&typeof item.updatedAt==='string'&&Number.isFinite(Date.parse(item.updatedAt));}))throw invalid();
   return v as unknown as {items:MappingCoverage[]};
  },
  async runs(query={},signal){
   if(!record(query)||Object.keys(query).some(k=>!['page','pageSize','datasetId','assetId','status'].includes(k)))throw bad();const page=query.page??1,pageSize=query.pageSize??20;if(!count(page)||page<1||page>1000000||!count(pageSize)||pageSize<1||pageSize>50)throw bad();
   const datasetId=query.datasetId===undefined?undefined:String(query.datasetId);if(datasetId!==undefined&&!/^[a-f0-9]{64}$/.test(datasetId))throw bad();
   const assetId=query.assetId===undefined?undefined:String(query.assetId);if(assetId!==undefined&&!/^[a-f0-9]{64}\.(?:d|t\.[A-Za-z0-9_-]+)$/.test(assetId))throw bad();
   const status=query.status===undefined?undefined:String(query.status);if(status!==undefined&&!['blocked','ready','committed','rejected','conflict','unknown','not_committed'].includes(status))throw bad();
   const v=await request('/runs?page='+page+'&pageSize='+pageSize+(datasetId?'&datasetId='+encodeURIComponent(datasetId):'')+(assetId?'&assetId='+encodeURIComponent(assetId):'')+(status?'&status='+encodeURIComponent(status):''),undefined,signal);if(!exact(v,['items','page','pageSize','total'])||v.page!==page||v.pageSize!==pageSize||!count(v.total)||!Array.isArray(v.items)||v.items.length!==Math.min(pageSize,Math.max(0,v.total-(page-1)*pageSize))||!unique(v.items,r=>r?.id)||!v.items.every(validRun))throw invalid();
   return{items:(v.items as MappingRun[]).map(withEvidence),page,pageSize,total:v.total};
  },
  async check(input,signal){if(!exact(input,['requestId','plan',...(Object.hasOwn(input??{},'previousRunId')?['previousRunId']:[])])||!uuid(input.requestId)||!validPlan(input.plan)||input.previousRunId!==undefined&&!uuid(input.previousRunId))throw bad();const v=await request('/checks',input,signal);if(!validRun(v)||v.id!==input.requestId||!same(v.plan,input.plan)||(v.comparison?.previousRunId??undefined)!==input.previousRunId)throw invalid();return withEvidence(v);},
  async run(id,signal){const v=await request(path(id),undefined,signal);if(!validRun(v)||v.id!==id)throw invalid();return withEvidence(v);},
  apply:(id,input,signal)=>action(id,input,'apply',signal),reconcile:(id,input,signal)=>action(id,input,'reconcile',signal)
 };
}
