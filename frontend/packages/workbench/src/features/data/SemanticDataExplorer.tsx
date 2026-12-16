import React,{useEffect,useRef,useState} from 'react';
import type {SemanticDataService,SemanticCatalog,SemanticStatus,SemanticPage,SemanticObject,SemanticRelation,SemanticModelRef,SemanticPaths} from '../../contracts/semantic-data.ts';
import type {OntologyModel,OntologyLineage} from '../../contracts/ontology.ts';
import type {OntologyKernelService} from '../../contracts/ontology-kernel.ts';
import type {PlatformRecordsService} from '../../contracts/platform-records.ts';
import {workbenchModelFromDefinition} from '../../services/ontology-workbench-projection.ts';
import {catalogTypes} from '../../services/semantic-type-selection.ts';
import {catalogOnlyObjectTypeId,catalogParticipantObjectTypeId,catalogRelationOwnerTypeId} from '../../services/semantic-read-scope.ts';
import {objectTypeDisplayName} from '../ontology/kernel/ontology-display.ts';
import {useWorkbenchUI} from '../../ui/WorkbenchUI';
import {PlatformRecordsPanel} from './PlatformRecordsPanel';
import {fieldLabel,recordTitle} from './OntologyObjectDataPreview';

type Kind='objects'|'relations';
type Entry=SemanticObject|SemanticRelation;
type Selection={kind:Kind;id:string;revision?:number;model:SemanticModelRef;typeId?:string;ownerTypeId?:string};
const errorText=(error:unknown)=>{const e=error as {message?:string;code?:string;status?:number};return [e.message??'本体数据读取失败。',e.status,e.code].filter(Boolean).join(' · ');};
const aborted=(error:unknown)=>(error as {name?:string})?.name==='AbortError';
const businessTypeNames:Record<string,string>={'material':'物料','inventory':'库存情况','warehouse':'仓库','supplier':'供应商','purchase-order':'采购订单主体','purchase-order-line':'采购订单明细','bom':'BOM'};
/** The semantic catalog carries type ids only; show a readable business name until it carries labels. */
export function friendlyTypeName(id:string):string{
 const generated=objectTypeDisplayName(id);
 if(generated!==id)return generated;
 // Keep technical type ids intact instead of inventing words from their hyphens.
 if(id.startsWith('ot-'))return id;
 const key=id.replace(/^object-(?:poc-)?/,'').replace(/^poc-/,'');
 return businessTypeNames[key]??key.replace(/-/g,' ');
}
/** The catalog has no display order; prefer the common business objects over BOM on the first screen. */
export function preferredObjectType(ids:string[]):string|undefined{
 if(ids.length<2)return;
 for(const name of ['material','inventory','warehouse','supplier','purchase-order']){
  const found=ids.find(id=>id===name||id===`object-${name}`||id===`object-poc-${name}`||id.endsWith(`-${name}`));
  if(found)return found;
 }
 return ids.find(id=>!/bom/i.test(id));
}
const CATALOG_TIMEOUT_MS=10000;
const timeoutFailure=()=>Object.assign(Error('读取已发布本体版本超时，请重新读取。'),{name:'TimeoutError'});
/** One bounded read; the caller's abort still wins on unmount or identity change. */
const withTimeout=<T,>(run:(signal:AbortSignal)=>Promise<T>,outer:AbortSignal):Promise<T>=>{
 const control=new AbortController(),onAbort=()=>control.abort();
 outer.addEventListener('abort',onAbort,{once:true});
 let timer:ReturnType<typeof setTimeout>|undefined;
 const timeout=new Promise<never>((_,reject)=>{timer=setTimeout(()=>{reject(timeoutFailure());control.abort();},CATALOG_TIMEOUT_MS);});
 return Promise.race([run(control.signal),timeout]).finally(()=>{if(timer)clearTimeout(timer);outer.removeEventListener('abort',onAbort);});
};
/** A catalog read can fail after a healthy status; keep the storage state and name the failure. */
export function catalogFailureText(error:unknown):string{
 if((error as {name?:string})?.name==='TimeoutError')return '读取已发布本体版本超时，请重新读取。';
 return errorText(error);
}
const entryId=(entry:Entry)=>'objectId' in entry?entry.objectId:entry.relationId;
const matchModel=(a:SemanticModelRef,b:SemanticModelRef)=>a.modelId===b.modelId&&a.version===b.version&&a.digest===b.digest;
interface LineageBinding{objectId?:string;sourceId?:string;sourceEntity?:string;mappings?:{propertyId?:string;sourceField?:string}[]}
interface LineageMeasure{id?:string;objectId?:string;propertyId?:string;name?:string;aggregation?:string}
/**
 * Column-level source mapping derived from the kernel's published model definition.
 *
 * The old `/api/ontology/lineage` endpoint read the legacy PostgreSQL working copy. The data center
 * now reads the same published definition the semantic explorer already uses, keeps the page read-only,
 * and lets the kernel's `model:read` authorization decide visibility (this derivation never widens it).
 */
function publishedObjectLineage(model:OntologyModel,modelVersion:string|null,revision:number,objectId:string):OntologyLineage{
 const working=model.working,object=working.objects.find(candidate=>candidate.id===objectId);
 if(!object)throw Object.assign(Error('所选已发布本体版本中没有此对象，可能已归档或版本已切换。'),{code:'OBJECT_NOT_FOUND'});
 const bindings=(working.bindings??[]) as LineageBinding[],measures=(working.measures??[]) as LineageMeasure[],sources=((model as unknown as {sources?:{id?:string;name?:string}[]}).sources??[]);
 const sourceName=(id:unknown)=>{const source=sources.find(item=>item.id===id);return typeof source?.name==='string'?source.name:String(id);};
 const properties=object.properties.map(property=>{
  const mapped:{sourceName:string;sourceEntity:string;sourceField:string}[]=[];
  for(const binding of bindings)if(binding.objectId===objectId)for(const mapping of binding.mappings??[])if(mapping.propertyId===property.id)mapped.push({sourceName:sourceName(binding.sourceId),sourceEntity:String(binding.sourceEntity??''),sourceField:String(mapping.sourceField??'')});
  const measured=measures.filter(measure=>measure.objectId===objectId&&measure.propertyId===property.id).map(measure=>({measureId:String(measure.id),name:typeof measure.name==='string'?measure.name:String(measure.id),aggregation:String(measure.aggregation)}));
  return {propertyId:property.id,name:typeof property.name==='string'?property.name:String(property.id),type:typeof property.type==='string'?property.type:'string',origin:typeof property.origin==='string'?property.origin:'source',sources:mapped,measures:measured};
 });
 return {objectId,objectName:typeof object.name==='string'?object.name:objectId,mode:'published',modelVersion,revision,properties};
}


/** Read-only data execution surface; definitions remain in the ontology center.
 * The published model and lineage come from the semantic kernel; there is no legacy ontology reader
 * on this surface anymore. */
export function SemanticDataExplorer({service,records,kernel,identityKey,onOpenDataset,initialObject}:{service:SemanticDataService;records?:PlatformRecordsService;kernel?:OntologyKernelService;identityKey?:string;onOpenDataset?:(id:string)=>void;initialObject?:{objectId:string;modelId?:string;version?:string;typeId?:string}}){
 const {Button,Input}=useWorkbenchUI();
 const identity=useRef({service,identityKey,generation:0});
 if(identity.current.service!==service||identity.current.identityKey!==identityKey)identity.current={service,identityKey,generation:identity.current.generation+1};
 const owner=identity.current;
 const [epoch,setEpoch]=useState(0);
 const [deepLink,setDeepLink]=useState<{owner:typeof owner;status:'resolving'|'pending-open'|'opened'|'error';objectId:string;record?:SemanticObject;error?:string}|null>(null);
 const deepLinkStarted=useRef('');
 const [snapshot,setSnapshot]=useState<{owner:typeof owner;epoch:number;status?:SemanticStatus;catalog?:SemanticCatalog;catalogError?:string;error?:string}|null>(null);
 const current=snapshot?.owner===owner&&snapshot.epoch===epoch?snapshot:null,catalog=current?.catalog;
 const [query,setQuery]=useState<{owner:typeof owner;modelIndex:number;kind:Kind;typeId:string;page:number;pageSize:number;search:string}|null>(null);
 // -1 means "no explicit user choice yet"; the workspace marker (or the legacy active fallback)
 // supplies the default. Never use list order as a proxy for the platform current model.
 const q=query?.owner===owner?query:{owner,modelIndex:-1,kind:'objects' as Kind,typeId:'',page:1,pageSize:20,search:''};
 // ADR 0024: the selector lists object types (one active version each), not hundreds of versions.
 const published=catalog?.models??[],typeEntries=catalogTypes(published);
 const preferredIndex=typeEntries.findIndex(entry=>entry.active);
 const selectedIndex=q.modelIndex>=0&&q.modelIndex<typeEntries.length?q.modelIndex:preferredIndex;
 const selectedModel=selectedIndex>=0?typeEntries[selectedIndex]:undefined;
 const [typeNames,setTypeNames]=useState<{owner:typeof owner;modelKey:string;values:Record<string,string>}|null>(null);
 const selectedModelKey=selectedModel?`${selectedModel.model.modelId}@${selectedModel.model.version}`:'';
 const currentTypeNames=typeNames?.owner===owner&&typeNames.modelKey===selectedModelKey?typeNames.values:{};
 const displayTypeName=(id:string)=>currentTypeNames[id]||friendlyTypeName(id);
 const queryKey=JSON.stringify([epoch,selectedModel?.model,q.kind,q.typeId,q.page,q.pageSize,q.search]);
 const [result,setResult]=useState<{owner:typeof owner;key:string;page?:SemanticPage<Entry>;error?:string}|null>(null);
 const visible=result?.owner===owner&&result.key===queryKey?result:null;
 const [selected,setSelected]=useState<{owner:typeof owner;queryKey:string;value:Selection}|null>(null);
 const selection=selected?.owner===owner&&selected.queryKey===queryKey?selected:null;
 const [detail,setDetail]=useState<{selection:typeof selected;value:Entry|null;error?:string}|null>(null);
 const visibleDetail=detail?.selection===selection?detail:null;
 const [revisionText,setRevisionText]=useState(''),[revisionError,setRevisionError]=useState(''),[terms,setTerms]=useState('');
 const [lineage,setLineage]=useState<{owner:typeof owner;objectId:string;value?:OntologyLineage;error?:string}|null>(null);
 const currentLineage=lineage?.owner===owner?lineage:null;
 const [pathFrom,setPathFrom]=useState(''),[pathTo,setPathTo]=useState(''),[pathDepth,setPathDepth]=useState(3),[pathLimit,setPathLimit]=useState(10),[pathNotice,setPathNotice]=useState('');
 const [pathRequest,setPathRequest]=useState<{owner:typeof owner;key:string;from:string;to:string;maxDepth:number;limit:number}|null>(null);
 const [pathResult,setPathResult]=useState<{owner:typeof owner;key:string;from:string;to:string;loading?:boolean;value?:SemanticPaths;error?:string}|null>(null);
 const pathKey=pathRequest?.owner===owner?pathRequest.key:'';
 const currentPath=pathResult?.owner===owner&&pathResult.key===pathKey?pathResult:null;
 const updateQuery=(next:Partial<typeof q>)=>{setQuery({...q,...next,owner,page:next.page??1});setSelected(null);setRevisionError('');setPathRequest(null);setPathResult(null);setPathNotice('');};
 const refresh=()=>{setEpoch(v=>v+1);setQuery({...q,owner,page:1});setSelected(null);setPathRequest(null);setPathResult(null);setPathNotice('');};
 const open=(value:Selection)=>{setSelected({owner,queryKey,value});setRevisionText(value.revision===undefined?'':String(value.revision));setRevisionError('');};

 // A chart/AI deep link names one object; resolve it against the verified published catalog first,
 // then filter the object list to its type and open the same read-only detail the user could click.
 useEffect(()=>{
  if(!initialObject||!catalog||typeEntries.length===0)return;
  const key=JSON.stringify([initialObject.objectId,initialObject.modelId??'',initialObject.version??'',initialObject.typeId??'']);
  if(deepLinkStarted.current===key)return;
  deepLinkStarted.current=key;
  // Resolve the exact published type version named by the link, then switch the page to that type's
  // selector entry (its active version). The detail still opens the exact record.
  const exact=initialObject.modelId&&initialObject.version?published.findIndex(entry=>entry.model.modelId===initialObject.modelId&&entry.model.version===initialObject.version):-1;
  const target=exact>=0?published[exact]:undefined;
  let index=target?typeEntries.findIndex(entry=>entry.model.modelId===target.model.modelId):-1;
  if(index<0)index=typeEntries.findIndex(entry=>entry.model.modelId===initialObject.modelId);
  if(index<0)index=0;
  if(index<0||!typeEntries[index]){setDeepLink({owner,status:'error',objectId:initialObject.objectId,error:'没有可读取的已发布对象类型，无法打开深层链接对象。'});return;}
  let pageTarget=target??typeEntries[index]!;
  // Some chart links name only the object type. Resolve that declared type against the
  // verified active catalog instead of checking it against the alphabetically first page
  // target; refuse to guess when two active models declare the same type id.
  if(initialObject.typeId!==undefined&&!initialObject.modelId&&!target){
   const matches=typeEntries.filter(entry=>entry.active&&entry.objectTypes.some(type=>type.id===initialObject.typeId));
   if(matches.length===1){pageTarget=matches[0]!;index=typeEntries.indexOf(pageTarget);}
   else if(matches.length>1){setDeepLink({owner,status:'error',objectId:initialObject.objectId,error:'多个已发布对象类型均声明了该对象类型，无法只凭深层链接确定读取范围。'});return;}
  }
  if(initialObject.typeId!==undefined&&!pageTarget.objectTypes.some(type=>type.id===initialObject.typeId)){setDeepLink({owner,status:'error',objectId:initialObject.objectId,error:'深层链接指定的对象类型不属于该已发布对象类型版本，无法打开。'});return;}
  const typeId=initialObject.typeId??catalogOnlyObjectTypeId(pageTarget);
  const abort=new AbortController();let active=true;
  setDeepLink({owner,status:'resolving',objectId:initialObject.objectId});
  void(async()=>{
   try{
    const record=await service.object(initialObject.objectId,undefined,abort.signal,typeId?{typeId}:undefined);
    if(!active||identity.current!==owner)return;
    if(!record)throw Object.assign(Error('深层链接的对象不存在或当前身份不可读取。'),{code:'OBJECT_NOT_READABLE'});
    if(!matchModel(record.model,pageTarget.model))throw Object.assign(Error('深层链接的对象不属于该已发布对象类型版本，可能已归档或版本已切换。'),{code:'OBJECT_MODEL_MISMATCH'});
    if(typeId&&record.typeId!==typeId)throw Object.assign(Error('详情响应与请求的对象类型不一致，请重新读取。'),{code:'INVALID_SEMANTIC_RESPONSE'});
    setQuery({owner,modelIndex:index,kind:'objects',typeId:record.typeId,page:1,pageSize:20,search:''});
    setDeepLink({owner,status:'pending-open',objectId:record.objectId,record});
   }catch(error){if(active&&identity.current===owner&&!aborted(error))setDeepLink({owner,status:'error',objectId:initialObject.objectId,error:errorText(error)});}
  })();
  return()=>{active=false;abort.abort();};
 },[owner,catalog,initialObject,service,identityKey,published,typeEntries,preferredIndex]);
 useEffect(()=>{
  if(deepLink?.owner!==owner||deepLink.status!=='pending-open'||!deepLink.record)return;
  if(q.typeId!==deepLink.record.typeId)return;
  open({kind:'objects',id:deepLink.record.objectId,revision:deepLink.record.revision,model:deepLink.record.model,typeId:deepLink.record.typeId});
  setDeepLink({...deepLink,status:'opened'});
 },[owner,deepLink,q.typeId,queryKey]);

 useEffect(()=>{
  const abort=new AbortController();let active=true,status:SemanticStatus|undefined;
  void(async()=>{try{status=await withTimeout(signal=>service.status(signal),abort.signal);if(!active||identity.current!==owner)return;
   setSnapshot({owner,epoch,status});if(status.state!=='ready')return;
   const value=await withTimeout(signal=>service.catalog(signal),abort.signal);if(active&&identity.current===owner)setSnapshot({owner,epoch,status,catalog:value});
  }catch(error){
   if(!active||identity.current!==owner)return;
   // A catalog failure keeps the ready storage status and becomes an explicit, retryable error.
   if(status?.state==='ready'){if(!aborted(error))setSnapshot({owner,epoch,status,catalogError:catalogFailureText(error)});return;}
   if(!aborted(error))setSnapshot({owner,epoch,error:errorText(error)});
  }})();
  return()=>{active=false;abort.abort();};
 },[owner,epoch]);
 // First screen: with several object types, open a business object instead of
 // the alphabetically first one (which is BOM in the demo seed). An explicit
 // user choice, including "全部类型", wins and is never overwritten.
 const defaultTypeApplied=useRef('');
 useEffect(()=>{
  if(!catalog||!selectedModel||q.typeId)return;
  const types=selectedModel.objectTypes.map(type=>type.id);
  if(types.length<2)return;
  const key=selectedModel.model.modelId+'@'+selectedModel.model.version;
  if(defaultTypeApplied.current===key)return;
  const preferred=preferredObjectType(types);
  if(!preferred)return;
  defaultTypeApplied.current=key;
  setQuery({...q,owner,modelIndex:selectedIndex,typeId:preferred,page:1});
 },[catalog,selectedModel,q.typeId,owner,selectedIndex]);
 useEffect(()=>{
  if(!catalog||!selectedModel)return;
  const abort=new AbortController();let active=true;
  const input={modelId:selectedModel.model.modelId,version:selectedModel.model.version,...(q.typeId?{typeId:q.typeId}:{}),...(q.search?{search:q.search}:{}),page:q.page,pageSize:q.pageSize,dataRevision:catalog.dataRevision};
  void service[q.kind](input,abort.signal).then(page=>{if(active&&identity.current===owner)setResult(matchModel(page.model,selectedModel.model)?{owner,key:queryKey,page}:{owner,key:queryKey,error:'响应模型与已发布目录不一致，请重新读取。'});},error=>{if(active&&identity.current===owner&&!aborted(error))setResult({owner,key:queryKey,error:errorText(error)});});
  return()=>{active=false;abort.abort();};
 },[owner,catalog,queryKey]);
 useEffect(()=>{
  if(!selection)return;
  const abort=new AbortController();let active=true;
  const value=selection.value;
  const request:Promise<Entry|null>=value.kind==='objects'?service.object(value.id,value.revision,abort.signal,value.typeId?{typeId:value.typeId}:undefined):service.relation(value.id,value.revision,abort.signal,value.ownerTypeId?{ownerTypeId:value.ownerTypeId}:undefined);
  void request.then(record=>{
   if(!active||identity.current!==owner)return;
   if(record&&value.kind==='objects'&&value.typeId&&(record as SemanticObject).typeId!==value.typeId)throw Object.assign(Error('详情响应与请求的对象类型不一致，请重新读取。'),{code:'INVALID_SEMANTIC_RESPONSE'});
   if(record&&!catalog?.models.some(published=>matchModel(record.model,published.model)))throw Error('详情模型不在当前已发布目录中，请重新读取。');
   setDetail({selection,value:record});
  }).catch(error=>{if(active&&identity.current===owner&&!aborted(error))setDetail({selection,value:null,error:errorText(error)});});
  return()=>{active=false;abort.abort();};
 },[owner,selection,catalog]);
 useEffect(()=>{
  if(!pathRequest||pathRequest.owner!==owner||!selectedModel)return;
  const abort=new AbortController();let active=true,key=pathRequest.key;
  setPathResult({owner,key,from:pathRequest.from,to:pathRequest.to,loading:true});
  void(async()=>{
   // The path endpoint returns readable paths only. Verify both ends first so an
   // unknown or out-of-model identity is reported instead of looking like an empty path.
   const scopeTypeId=catalogOnlyObjectTypeId(selectedModel);
   for(const objectId of [pathRequest.from,pathRequest.to]){
    const record=await service.object(objectId,undefined,abort.signal,scopeTypeId?{typeId:scopeTypeId}:undefined);
    if(!record)throw Object.assign(Error(`对象「${objectId}」不存在或当前身份不可读取。`),{code:'OBJECT_NOT_READABLE'});
    if(!matchModel(record.model,selectedModel.model))throw Object.assign(Error(`对象「${objectId}」不属于当前选择的已发布本体版本。`),{code:'OBJECT_MODEL_MISMATCH'});
   }
   const value=await service.paths({modelId:selectedModel.model.modelId,version:selectedModel.model.version,from:pathRequest.from,to:pathRequest.to,maxDepth:pathRequest.maxDepth,limit:pathRequest.limit,dataRevision:catalog?.dataRevision},abort.signal);
   if(active&&identity.current===owner)setPathResult({owner,key,from:pathRequest.from,to:pathRequest.to,value});
  })().catch(error=>{if(active&&identity.current===owner&&!aborted(error))setPathResult({owner,key,from:pathRequest.from,to:pathRequest.to,error:errorText(error)});});
  return()=>{active=false;abort.abort();};
 },[owner,service,selectedModel,pathRequest,catalog?.dataRevision]);

  useEffect(()=>{
   if(!kernel||!selectedModel)return;
   const abort=new AbortController();let active=true;
   if(q.typeId)setLineage({owner,objectId:q.typeId});
   void (async()=>{
    try{
     const record=await kernel.model(selectedModel.model.modelId,selectedModel.model.version,undefined,abort.signal);
     if(!active||identity.current!==owner)return;
     if(!record)throw Object.assign(Error('所选已发布本体版本不可读取，请重新读取目录。'),{code:'MODEL_NOT_FOUND'});
     const published=workbenchModelFromDefinition(record.definition);
     setTypeNames({owner,modelKey:`${selectedModel.model.modelId}@${selectedModel.model.version}`,values:Object.fromEntries(published.working.objects.map(object=>[object.id,typeof object.name==='string'&&object.name.trim()?object.name.trim():object.id]))});
     if(q.typeId)setLineage({owner,objectId:q.typeId,value:publishedObjectLineage(published,selectedModel.model.version,record.revision,q.typeId)});
    }catch(error){if(active&&identity.current===owner&&!aborted(error)&&q.typeId)setLineage({owner,objectId:q.typeId,error:errorText(error)});}
   })();
   return()=>{active=false;abort.abort();};
  },[owner,kernel,selectedModel,q.modelIndex,q.typeId,epoch]);

 const queryPaths=(event:React.FormEvent)=>{
  event.preventDefault();
  const from=pathFrom.trim(),to=pathTo.trim();
  setPathResult(null);
  if(!from||!to){setPathNotice('请输入起点与终点的对象 ID，或从当前页对象中选择。');return;}
  if(from===to){setPathNotice('起点与终点必须是两个不同的对象。');return;}
  setPathNotice('');
  setPathRequest({owner,key:JSON.stringify([selectedModel?.model.modelId,selectedModel?.model.version,from,to,pathDepth,pathLimit,Date.now()]),from,to,maxDepth:pathDepth,limit:pathLimit});
 };

 const state=current?.status?.state,types=selectedModel?(q.kind==='objects'?selectedModel.objectTypes:selectedModel.relationTypes):[];
 const currentLabel=(item:SemanticCatalog['models'][number])=>item.active?' · 当前版本':'';
  const modelSelect=<label>对象类型<select name="semantic-model" value={selectedIndex>=0?selectedIndex:''} onChange={event=>updateQuery({modelIndex:Number(event.target.value),typeId:''})}>{selectedIndex<0&&<option value="" disabled>请选择对象类型</option>}{typeEntries.map((m,index)=><option key={m.model.modelId+'@'+m.model.version} value={index}>{displayTypeName(m.model.modelId)} · {m.model.version}{currentLabel(m)}</option>)}</select></label>;
 const page=visible?.page,record=visibleDetail?.value,recordCatalog=record?published.find(entry=>matchModel(entry.model,record.model)):undefined;
 const items=page?.items??[];
 const pathOptions=items.flatMap(item=>'objectId' in item?[{id:entryId(item),typeId:item.typeId,name:recordTitle(item.values as Record<string,string|number|boolean>,entryId(item))}]:[]);
 const fieldKeys=q.kind==='objects'?[...new Set((page?.items??[]).flatMap(item=>'objectId' in item?Object.keys(item.values as Record<string,unknown>):[]))].slice(0,3):[];
 const propertyNames=currentLineage?.value?Object.fromEntries(currentLineage.value.properties.map(property=>[property.propertyId,property.name])):{};
  const headerLabel=(key:string)=>propertyNames[key]??fieldLabel(key);
  const kindName=q.kind==='objects'?'对象':'关系';
  const selectedScopeId=selectedModel?(q.typeId||(selectedModel.objectTypes.length===1?selectedModel.objectTypes[0].id:selectedModel.model.modelId)):'';
  const selectedTypeLabel=displayTypeName(selectedScopeId);
  const alternateTypeIndex=typeEntries.findIndex((entry,index)=>index!==selectedIndex&&entry.active);
 return <section className="moo-semantic moo-data-workspace" data-testid="semantic-data-explorer" data-metaontoos-scroll>
  <header className="moo-dc-page-head"><div><p className="moo-dc-eyebrow">数据中心 / 业务对象</p><h1>业务对象</h1><p className="moo-dc-description">按对象类型查看业务对象与关系，追溯每项记录来自哪份数据；字段与历史数据均遵守当前权限。</p></div><Button size="sm" variant="outline" onClick={refresh}>重新读取</Button></header>
  <p className="moo-semantic-storage" role="status">本体权威存储 · {state==='ready'?'已就绪':state==='unconfigured'?'未配置':state==='unavailable'?'暂不可用':current?.error?'读取失败':'正在检查'}</p>
  {deepLink?.owner===owner&&deepLink.status==='resolving'&&<p role="status" className="moo-semantic-storage">正在打开深层链接对象 {deepLink.objectId}…</p>}
  {deepLink?.owner===owner&&deepLink.status==='error'&&<p role="alert" className="moo-semantic-error">无法打开深层链接对象：{deepLink.error}</p>}
  {current?.error&&<p role="alert" className="moo-semantic-error">{current.error}</p>}
  {current?.catalogError&&<div role="alert" className="moo-semantic-error" data-testid="semantic-catalog-error"><p>{current.catalogError}</p><Button size="sm" variant="outline" onClick={refresh}>重新读取</Button></div>}
  {state==='unconfigured'&&<p>平台尚未配置本体权威存储，请联系管理员完成配置后重新读取。</p>}
  {state==='unavailable'&&<p>本体权威存储暂不可用，请稍后重新读取。</p>}
  {state==='ready'&&!catalog&&!current?.error&&!current?.catalogError&&<p role="status">正在读取已发布本体版本…</p>}
  {catalog&&typeEntries.length===0&&<p role="status">没有可读取的已发布对象类型。</p>}
  {catalog&&typeEntries.length>0&&!selectedModel&&<>
   <div className="moo-semantic-controls">{modelSelect}</div>
   <p role="status">当前工作区尚无已发布生效本体版本；请从已发布版本中明确选择要浏览的本体版本。</p>
  </>}
  {catalog&&selectedModel&&<>
   <div className="moo-semantic-controls">
    {modelSelect}
    <div role="group" aria-label="本体记录类别"><Button size="sm" variant={q.kind==='objects'?'primary':'ghost'} aria-pressed={q.kind==='objects'} onClick={()=>updateQuery({kind:'objects',typeId:''})}>对象</Button><Button size="sm" variant={q.kind==='relations'?'primary':'ghost'} aria-pressed={q.kind==='relations'} onClick={()=>updateQuery({kind:'relations',typeId:''})}>关系</Button></div>
    <label>每页<select name="semantic-page-size" value={q.pageSize} onChange={event=>updateQuery({pageSize:Number(event.target.value)})}>{[10,20,50].map(size=><option key={size} value={size}>{size}</option>)}</select></label>
   </div>
   <div className="moo-dc-type-tabs" role="group" aria-label="对象类型"><Button size="sm" variant={q.typeId===''?'primary':'ghost'} aria-pressed={q.typeId===''} onClick={()=>updateQuery({typeId:''})}>全部类型</Button>{types.map(t=><Button key={t.id} size="sm" variant={q.typeId===t.id?'primary':'ghost'} aria-pressed={q.typeId===t.id} title={t.id} onClick={()=>updateQuery({typeId:t.id})}>{displayTypeName(t.id)}</Button>)}</div>
   {kernel&&q.typeId&&selectedModel&&<section className="moo-lineage moo-dc-panel" aria-label="属性来源映射"><h3>属性来源映射 · 列级血缘 <small>只读 · 内核已发布本体版本 {selectedModel.model.version}</small></h3>{currentLineage?.error&&<p role="alert" className="moo-semantic-error">{currentLineage.error}</p>}{!currentLineage&&<p role="status">正在读取已发布本体的来源映射…</p>}{currentLineage?.value&&<dl className="moo-mapping-facts">{currentLineage.value.properties.map(p=><React.Fragment key={p.propertyId}><dt title={p.propertyId}>{p.name}<small> · {p.type}</small></dt><dd>{p.sources.length?p.sources.map(s=>`${s.sourceName} · ${s.sourceEntity} · ${s.sourceField}`).join('；'):'无来源映射'}{p.measures.length?` · 度量：${p.measures.map(m=>`${m.name}(${m.aggregation})`).join('、')}`:''}</dd></React.Fragment>)}</dl>}</section>}
   <form className="moo-dc-object-search" aria-label="搜索业务对象" onSubmit={event=>{event.preventDefault();updateQuery({search:terms.trim(),page:1});}}><span>搜索全部已发布记录</span><div className="moo-dc-object-search-row"><Input name="semantic-search" aria-label="搜索业务对象" placeholder="按编号、名称或字段值" maxLength={100} value={terms} onChange={event=>setTerms(event.target.value)}/><Button size="sm" variant="outline" type="submit">搜索</Button>{q.search&&<Button size="sm" variant="ghost" type="button" onClick={()=>{setTerms('');updateQuery({search:'',page:1});}}>清除</Button>}</div>{q.search&&<small>当前按「{q.search}」过滤全部记录</small>}</form>
   <p className="moo-semantic-revision">数据修订 {page?.dataRevision??catalog.dataRevision} · 授权修订 {page?.authorizationRevision??catalog.authorizationRevision}</p>
   {visible?.error&&<p role="alert" className="moo-semantic-error">{visible.error}。请重新读取以核对当前权限与数据修订。</p>}
   {!visible&&<p role="status">正在查询{q.kind==='objects'?'对象':'关系'}…</p>}
   {page&&<div className="moo-semantic-layout" data-detail-open={Boolean(selection)}><div className="moo-dc-panel">
    {page.items.length===0?<div className="moo-dc-empty" role="status" data-testid="semantic-object-empty">
     {q.search?<><h3>没有匹配「{q.search}」的{kindName}</h3><p>搜索范围是全部已发布记录；请更换关键词，或清除搜索后查看当前类型。</p><div className="moo-dc-empty-action"><Button size="sm" variant="outline" type="button" onClick={()=>{setTerms('');updateQuery({search:'',page:1});}}>清除搜索</Button></div></>:<>
      <h3>「{selectedTypeLabel}」当前没有可读取的{kindName}</h3>
      <p>当前只查看「{selectedTypeLabel}」（版本 {selectedModel.model.version}）。该类型可能尚未新增或物化{kindName}，或当前身份没有可见记录；这不代表其他已发布类型的数据丢失。</p>
      {alternateTypeIndex>=0&&<div className="moo-dc-empty-action"><Button size="sm" variant="outline" type="button" onClick={()=>updateQuery({modelIndex:alternateTypeIndex,typeId:''})}>查看其他已发布类型</Button></div>}
     </>}
    </div>:<div className="moo-data-table-scroll" tabIndex={0} aria-label="本体记录，可横向滚动"><table className="moo-data-table moo-dc-object-table"><thead><tr><th>对象</th>{fieldKeys.map(key=><th key={key} title={key}>{headerLabel(key)}</th>)}<th>类型与修订</th></tr></thead><tbody>{items.map(item=>{const values='objectId' in item?item.values as Record<string,unknown>:undefined;const entryCatalog=published.find(entry=>matchModel(entry.model,item.model));const ownerTypeId=q.kind==='relations'&&'relationId' in item&&entryCatalog?catalogRelationOwnerTypeId(entryCatalog,item.typeId):undefined;const scope=q.kind==='objects'?{typeId:item.typeId}:ownerTypeId?{ownerTypeId}:undefined;return <tr key={entryId(item)}><td><Button size="sm" variant="ghost" className="moo-dc-object-name" title={entryId(item)} aria-pressed={selection?.value.id===entryId(item)} onClick={()=>open({kind:q.kind,id:entryId(item),revision:item.revision,model:item.model,...scope})}><strong>{recordTitle(values??{},entryId(item))}</strong><small>业务记录 · 修订 {item.revision}</small></Button></td>{fieldKeys.map(key=><td key={key}>{values&&values[key]!==undefined?String(values[key]):'—'}</td>)}<td>{displayTypeName(item.typeId)} · 修订 {item.revision}{'participants' in item?` · ${item.participants.length} 个参与者`:''}</td></tr>;})}</tbody></table></div>}
    <nav className="moo-semantic-pagination" aria-label="本体数据分页"><Button size="sm" variant="outline" disabled={page.pagination.page<=1} onClick={()=>updateQuery({page:q.page-1})}>上一页</Button><span>第 {page.pagination.page} / {page.pagination.totalPages} 页 · 共 {page.pagination.total} 项</span><Button size="sm" variant="outline" disabled={page.pagination.page>=page.pagination.totalPages||page.pagination.page>=1000000} onClick={()=>updateQuery({page:q.page+1})}>下一页</Button></nav>
   </div>
   {selection&&<aside className="moo-semantic-detail" aria-label="本体记录详情"><header><h2>{record&&'objectId' in record?recordTitle(record.values,selection.value.id):selection.value.id}</h2><Button size="sm" variant="ghost" onClick={()=>setSelected(null)}>关闭详情</Button></header>
    <form aria-label="读取历史修订" onSubmit={event=>{event.preventDefault();if(!/^(?:0|[1-9][0-9]*)$/.test(revisionText)||!Number.isSafeInteger(Number(revisionText))){setRevisionError('请输入有效的非负整数修订。');return;}open({...selection.value,revision:Number(revisionText)});}}><label>历史修订<Input name="semantic-revision" inputMode="numeric" value={revisionText} onChange={event=>setRevisionText(event.target.value)}/></label><Button size="sm" variant="outline" type="submit">读取修订</Button><Button size="sm" variant="ghost" type="button" onClick={()=>open({...selection.value,revision:undefined})}>读取最新</Button></form>
    {revisionError&&<p role="alert">{revisionError}</p>}{visibleDetail?.error&&<p role="alert" className="moo-semantic-error">{visibleDetail.error}</p>}{!visibleDetail&&<p role="status">正在读取详情…</p>}{visibleDetail&&!record&&!visibleDetail.error&&<p role="status">此记录或修订不存在，或当前身份不可读取。</p>}
    {record&&<><p>{record.typeId} · 修订 {record.revision} · 模型 {record.model.modelId} / {record.model.version}</p>{'objectId' in record?<>{record.source&&<section className="moo-semantic-source"><h3>来源物化 · 只读来源对象</h3><p>{record.source.kind==='file-asset'?'此修订来自已保存的文件数据，普通业务写入不能覆盖。':'此修订来自已保存的 HTTP 快照，普通业务写入不能覆盖。'}</p><dl className="moo-mapping-facts"><dt>{record.source.kind==='file-asset'?'来源数据':'来源数据集'}</dt><dd>{record.source.kind==='file-asset'?record.source.assetId:record.source.datasetId}</dd>{record.source.kind==='http-snapshot'&&<><dt>快照运行</dt><dd>{record.source.runId}</dd></>}<dt>快照行</dt><dd>{record.source.row}</dd><dt>映射运行</dt><dd>{record.source.mappingRunId}</dd></dl>{onOpenDataset&&record.source.kind==='http-snapshot'&&<Button size="sm" variant="outline" onClick={()=>onOpenDataset(record.source!.datasetId)}>查看来源数据集与 HTTP 运行</Button>}</section>}<h3>可读取字段</h3>{Object.keys(record.values).length?<dl className="moo-semantic-values">{Object.entries(record.values).map(([key,value])=><React.Fragment key={key}><dt>{key}</dt><dd>{String(value)}</dd></React.Fragment>)}</dl>:<p>没有可读取的字段。</p>}</>:<><h3>参与者 · 平台权威关系</h3><ul className="moo-semantic-participants">{record.participants.map(p=>{const typeId=recordCatalog?catalogParticipantObjectTypeId(recordCatalog,record.typeId,p.roleId):undefined;return <li key={p.roleId+'\0'+p.objectId}><strong>{p.roleId}</strong><span>固定修订 {p.objectRevision}</span><Button size="sm" variant="ghost" onClick={()=>open({kind:'objects',id:p.objectId,revision:p.objectRevision,model:record.model,...(typeId?{typeId}:{})})}>{p.objectId} · 修订 {p.objectRevision}</Button></li>;})}</ul>{record.values&&Object.keys(record.values).length>0&&<section className="moo-semantic-relation-values"><h3>关系属性</h3><dl className="moo-semantic-values">{Object.entries(record.values).map(([key,value])=><React.Fragment key={key}><dt>{key}</dt><dd>{String(value)}</dd></React.Fragment>)}</dl></section>}</>}</>}
   </aside>}
   </div>}
   <section className="moo-semantic-paths moo-dc-panel" aria-label="路径查询">
    <h3>路径查询</h3>
    <p className="moo-semantic-path-note">在已发布本体版本内查找两个业务对象之间的路径。服务端按当前权限逐节点核验，只返回完整可读路径；当前接口不按关系类型或方向过滤。</p>
    <form className="moo-semantic-path-form" aria-label="路径查询" onSubmit={queryPaths}>
     <label>起点对象<Input name="path-from" list="semantic-path-objects" aria-label="路径起点对象 ID" placeholder="从当前页选择或输入对象 ID" maxLength={128} value={pathFrom} onChange={event=>setPathFrom(event.target.value)}/></label>
     <label>终点对象<Input name="path-to" list="semantic-path-objects" aria-label="路径终点对象 ID" placeholder="从当前页选择或输入对象 ID" maxLength={128} value={pathTo} onChange={event=>setPathTo(event.target.value)}/></label>
     <label>最大深度<select name="path-depth" value={pathDepth} onChange={event=>setPathDepth(Number(event.target.value))}>{[1,2,3,4].map(depth=><option key={depth} value={depth}>{depth} 跳</option>)}</select></label>
     <label>最多路径<select name="path-limit" value={pathLimit} onChange={event=>setPathLimit(Number(event.target.value))}>{[5,10,20].map(limit=><option key={limit} value={limit}>{limit} 条</option>)}</select></label>
     <Button size="sm" variant="outline" type="submit">查询路径</Button>
    </form>
    <datalist id="semantic-path-objects">{pathOptions.map(option=><option key={option.id} value={option.id}>{option.name} · {displayTypeName(option.typeId)}</option>)}</datalist>
    {pathNotice&&<p role="alert" className="moo-semantic-error">{pathNotice}</p>}
    {currentPath?.loading&&<p role="status">正在查询路径…</p>}
    {currentPath?.error&&<p role="alert" className="moo-semantic-error">{currentPath.error}</p>}
    {currentPath?.value&&<>
     <p className="moo-semantic-revision">{currentPath.value.paths.length} 条路径 · {currentPath.from} → {currentPath.to} · 最大深度 {currentPath.value.limits.maxDepth} · 上限 {currentPath.value.limits.limit} · 数据修订 {currentPath.value.dataRevision}</p>
     {currentPath.value.truncated&&<p role="status" className="moo-semantic-path-truncated">结果已截断：服务端只返回上限内的路径；未显示的部分不代表不存在。</p>}
     {currentPath.value.paths.length===0?<p role="status">当前深度与权限条件下没有可读路径。这可能表示对象之间没有关系，或路径经过当前身份不可读取的节点。</p>:<ol className="moo-semantic-path-list">{currentPath.value.paths.map((path,index)=>{const key=path.objects.map(object=>object.objectId).join('\0')+'|'+path.relations.map(relation=>relation.relationId).join('\0');return <li key={key}><strong>路径 {index+1} · {path.relations.length} 跳</strong><ol className="moo-semantic-path-chain">{path.objects.map((object,position)=><React.Fragment key={object.objectId+'@'+position}><li className="moo-semantic-path-node"><span className="moo-semantic-path-kind">对象</span><strong>{String(object.values.name??object.values.code??object.objectId)}</strong><small>{object.typeId} · {object.objectId} · 修订 {object.revision}</small></li>{position<path.relations.length&&<li className="moo-semantic-path-edge"><span className="moo-semantic-path-kind">关系</span><strong>{path.relations[position].typeId}</strong><small>{path.relations[position].relationId}</small></li>}</React.Fragment>)}</ol></li>;})}</ol>}
    </>}
   </section>
  </>}
  {catalog&&records&&<PlatformRecordsPanel service={records} kernel={kernel} catalog={catalog} identityKey={identityKey}/>}
 </section>;
}
