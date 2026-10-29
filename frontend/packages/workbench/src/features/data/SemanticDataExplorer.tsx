import React,{useEffect,useRef,useState} from 'react';
import type {SemanticDataService,SemanticCatalog,SemanticStatus,SemanticPage,SemanticObject,SemanticRelation,SemanticModelRef} from '../../contracts/semantic-data.ts';
import {useWorkbenchUI} from '../../ui/WorkbenchUI';

type Kind='objects'|'relations';
type Entry=SemanticObject|SemanticRelation;
type Selection={kind:Kind;id:string;revision?:number;model:SemanticModelRef};
const errorText=(error:unknown)=>{const e=error as {message?:string;code?:string;status?:number};return [e.message??'本体数据读取失败。',e.status,e.code].filter(Boolean).join(' · ');};
const aborted=(error:unknown)=>(error as {name?:string})?.name==='AbortError';
const entryId=(entry:Entry)=>'objectId' in entry?entry.objectId:entry.relationId;
const matchModel=(a:SemanticModelRef,b:SemanticModelRef)=>a.modelId===b.modelId&&a.version===b.version&&a.digest===b.digest;

/** Read-only data execution surface; definitions remain in the ontology center. */
export function SemanticDataExplorer({service,identityKey,onOpenDataset}:{service:SemanticDataService;identityKey?:string;onOpenDataset?:(id:string)=>void}){
 const {Button,Input}=useWorkbenchUI();
 const identity=useRef({service,identityKey,generation:0});
 if(identity.current.service!==service||identity.current.identityKey!==identityKey)identity.current={service,identityKey,generation:identity.current.generation+1};
 const owner=identity.current;
 const [epoch,setEpoch]=useState(0);
 const [snapshot,setSnapshot]=useState<{owner:typeof owner;epoch:number;status?:SemanticStatus;catalog?:SemanticCatalog;error?:string}|null>(null);
 const current=snapshot?.owner===owner&&snapshot.epoch===epoch?snapshot:null,catalog=current?.catalog;
 const [query,setQuery]=useState<{owner:typeof owner;modelIndex:number;kind:Kind;typeId:string;page:number;pageSize:number}|null>(null);
 const q=query?.owner===owner?query:{owner,modelIndex:0,kind:'objects' as Kind,typeId:'',page:1,pageSize:20};
 const published=catalog?.models??[],selectedModel=published[q.modelIndex]??published[0];
 const queryKey=JSON.stringify([epoch,selectedModel?.model,q.kind,q.typeId,q.page,q.pageSize]);
 const [result,setResult]=useState<{owner:typeof owner;key:string;page?:SemanticPage<Entry>;error?:string}|null>(null);
 const visible=result?.owner===owner&&result.key===queryKey?result:null;
 const [selected,setSelected]=useState<{owner:typeof owner;queryKey:string;value:Selection}|null>(null);
 const selection=selected?.owner===owner&&selected.queryKey===queryKey?selected:null;
 const [detail,setDetail]=useState<{selection:typeof selected;value:Entry|null;error?:string}|null>(null);
 const visibleDetail=detail?.selection===selection?detail:null;
 const [revisionText,setRevisionText]=useState(''),[revisionError,setRevisionError]=useState('');
 const updateQuery=(next:Partial<typeof q>)=>{setQuery({...q,...next,owner,page:next.page??1});setSelected(null);setRevisionError('');};
 const refresh=()=>{setEpoch(v=>v+1);setQuery({...q,owner,page:1});setSelected(null);};
 const open=(value:Selection)=>{setSelected({owner,queryKey,value});setRevisionText(value.revision===undefined?'':String(value.revision));setRevisionError('');};

 useEffect(()=>{
  const abort=new AbortController();let active=true;
  void(async()=>{try{const status=await service.status(abort.signal);if(!active||identity.current!==owner)return;
   setSnapshot({owner,epoch,status});if(status.state!=='ready')return;
   const value=await service.catalog(abort.signal);if(active&&identity.current===owner)setSnapshot({owner,epoch,status,catalog:value});
  }catch(error){if(active&&identity.current===owner&&!aborted(error))setSnapshot({owner,epoch,error:errorText(error)});}})();
  return()=>{active=false;abort.abort();};
 },[owner,epoch]);
 useEffect(()=>{
  if(!catalog||!selectedModel)return;
  const abort=new AbortController();let active=true;
  const input={modelId:selectedModel.model.modelId,version:selectedModel.model.version,...(q.typeId?{typeId:q.typeId}:{}),page:q.page,pageSize:q.pageSize,dataRevision:catalog.dataRevision};
  void service[q.kind](input,abort.signal).then(page=>{if(active&&identity.current===owner)setResult(matchModel(page.model,selectedModel.model)?{owner,key:queryKey,page}:{owner,key:queryKey,error:'响应模型与已发布目录不一致，请重新读取。'});},error=>{if(active&&identity.current===owner&&!aborted(error))setResult({owner,key:queryKey,error:errorText(error)});});
  return()=>{active=false;abort.abort();};
 },[owner,catalog,queryKey]);
 useEffect(()=>{
  if(!selection)return;
  const abort=new AbortController();let active=true;
  const value=selection.value;
  void service[value.kind==='objects'?'object':'relation'](value.id,value.revision,abort.signal).then(record=>{
   if(!active||identity.current!==owner)return;
   if(record&&!catalog?.models.some(published=>matchModel(record.model,published.model)))throw Error('详情模型不在当前已发布目录中，请重新读取。');
   setDetail({selection,value:record});
  }).catch(error=>{if(active&&identity.current===owner&&!aborted(error))setDetail({selection,value:null,error:errorText(error)});});
  return()=>{active=false;abort.abort();};
 },[owner,selection,catalog]);

 const state=current?.status?.state,types=selectedModel?(q.kind==='objects'?selectedModel.objectTypes:selectedModel.relationTypes):[];
 const page=visible?.page,record=visibleDetail?.value;
 return <section className="moo-semantic moo-data-workspace" data-testid="semantic-data-explorer" data-metaontoos-scroll>
  <header className="moo-dc-page-head"><div><p className="moo-dc-eyebrow">数据中心 / 业务对象</p><h1>业务对象</h1><p className="moo-dc-description">按已发布模型查看业务对象与关系，追溯每项记录来自哪份数据；字段与历史数据均遵守当前权限。</p></div><Button size="sm" variant="outline" onClick={refresh}>重新读取</Button></header>
  <p className="moo-semantic-storage" role="status">本体权威存储 · {state==='ready'?'已就绪':state==='unconfigured'?'未配置':state==='unavailable'?'暂不可用':current?.error?'读取失败':'正在检查'}</p>
  {current?.error&&<p role="alert" className="moo-semantic-error">{current.error}</p>}
  {state==='unconfigured'&&<p>平台尚未配置本体权威存储，请联系管理员完成配置后重新读取。</p>}
  {state==='unavailable'&&<p>本体权威存储暂不可用，请稍后重新读取。</p>}
  {state==='ready'&&!catalog&&!current?.error&&<p role="status">正在读取已发布模型…</p>}
  {catalog&&published.length===0&&<p role="status">没有可读取的已发布模型。</p>}
  {catalog&&selectedModel&&<>
   <div className="moo-semantic-controls">
    <label>已发布模型／版本<select name="semantic-model" value={Math.min(q.modelIndex,published.length-1)} onChange={event=>updateQuery({modelIndex:Number(event.target.value),typeId:''})}>{published.map((m,index)=><option key={m.model.modelId+'@'+m.model.version} value={index}>{m.model.modelId} · {m.model.version}{m.active?' · 当前版本':''}</option>)}</select></label>
    <div role="group" aria-label="本体记录类别"><Button size="sm" variant={q.kind==='objects'?'primary':'ghost'} aria-pressed={q.kind==='objects'} onClick={()=>updateQuery({kind:'objects',typeId:''})}>对象</Button><Button size="sm" variant={q.kind==='relations'?'primary':'ghost'} aria-pressed={q.kind==='relations'} onClick={()=>updateQuery({kind:'relations',typeId:''})}>关系</Button></div>
    <label>类型<select name="semantic-type" value={q.typeId} onChange={event=>updateQuery({typeId:event.target.value})}><option value="">全部类型</option>{types.map(t=><option key={t.id} value={t.id}>{t.id}</option>)}</select></label>
    <label>每页<select name="semantic-page-size" value={q.pageSize} onChange={event=>updateQuery({pageSize:Number(event.target.value)})}>{[10,20,50].map(size=><option key={size} value={size}>{size}</option>)}</select></label>
   </div>
   <p className="moo-semantic-revision">数据修订 {page?.dataRevision??catalog.dataRevision} · 授权修订 {page?.authorizationRevision??catalog.authorizationRevision}</p>
   {visible?.error&&<p role="alert" className="moo-semantic-error">{visible.error}。请重新读取以核对当前权限与数据修订。</p>}
   {!visible&&<p role="status">正在查询{q.kind==='objects'?'对象':'关系'}…</p>}
   {page&&<div className="moo-semantic-layout" data-detail-open={Boolean(selection)}><div className="moo-dc-panel">
    {page.items.length===0?<p role="status">当前条件下没有可读取的{q.kind==='objects'?'对象':'关系'}。</p>:<ul className="moo-dc-record-list" aria-label={q.kind==='objects'?'本体对象':'本体关系'}>{page.items.map(item=>{const values='values' in item?item.values as Record<string,unknown>:undefined,label=String(values?.name??values?.code??entryId(item));return <li key={entryId(item)}><button type="button" className="moo-dc-run-title" aria-pressed={selection?.value.id===entryId(item)} onClick={()=>open({kind:q.kind,id:entryId(item),revision:item.revision,model:item.model})}><strong>{label}</strong><small>{entryId(item)}</small></button><span className="moo-dc-run-meta">{item.typeId} · 修订 {item.revision}{'participants' in item?` · ${item.participants.length} 个参与者`:''}</span></li>;})}</ul>}
    <nav className="moo-semantic-pagination" aria-label="本体数据分页"><Button size="sm" variant="outline" disabled={page.pagination.page<=1} onClick={()=>updateQuery({page:q.page-1})}>上一页</Button><span>第 {page.pagination.page} / {page.pagination.totalPages} 页 · 共 {page.pagination.total} 项</span><Button size="sm" variant="outline" disabled={page.pagination.page>=page.pagination.totalPages||page.pagination.page>=1000000} onClick={()=>updateQuery({page:q.page+1})}>下一页</Button></nav>
   </div>
   {selection&&<aside className="moo-semantic-detail" aria-label="本体记录详情"><header><h2>{selection.value.id}</h2><Button size="sm" variant="ghost" onClick={()=>setSelected(null)}>关闭详情</Button></header>
    <form onSubmit={event=>{event.preventDefault();if(!/^(?:0|[1-9][0-9]*)$/.test(revisionText)||!Number.isSafeInteger(Number(revisionText))){setRevisionError('请输入有效的非负整数修订。');return;}open({...selection.value,revision:Number(revisionText)});}}><label>历史修订<Input name="semantic-revision" inputMode="numeric" value={revisionText} onChange={event=>setRevisionText(event.target.value)}/></label><Button size="sm" variant="outline" type="submit">读取修订</Button><Button size="sm" variant="ghost" type="button" onClick={()=>open({...selection.value,revision:undefined})}>读取最新</Button></form>
    {revisionError&&<p role="alert">{revisionError}</p>}{visibleDetail?.error&&<p role="alert" className="moo-semantic-error">{visibleDetail.error}</p>}{!visibleDetail&&<p role="status">正在读取详情…</p>}{visibleDetail&&!record&&!visibleDetail.error&&<p role="status">此记录或修订不存在，或当前身份不可读取。</p>}
    {record&&<><p>{record.typeId} · 修订 {record.revision} · 模型 {record.model.modelId} / {record.model.version}</p>{'values' in record?<>{record.source&&<section className="moo-semantic-source"><h3>来源物化 · 只读来源对象</h3><p>{record.source.kind==='file-asset'?'此修订来自已保存的文件数据，普通业务写入不能覆盖。':'此修订来自已保存的 HTTP 快照，普通业务写入不能覆盖。'}</p><dl className="moo-mapping-facts"><dt>{record.source.kind==='file-asset'?'来源数据':'来源数据集'}</dt><dd>{record.source.kind==='file-asset'?record.source.assetId:record.source.datasetId}</dd>{record.source.kind==='http-snapshot'&&<><dt>快照运行</dt><dd>{record.source.runId}</dd></>}<dt>快照行</dt><dd>{record.source.row}</dd><dt>映射运行</dt><dd>{record.source.mappingRunId}</dd></dl>{onOpenDataset&&record.source.kind==='http-snapshot'&&<Button size="sm" variant="outline" onClick={()=>onOpenDataset(record.source!.datasetId)}>查看来源数据集与 HTTP 运行</Button>}</section>}<h3>可读取字段</h3>{Object.keys(record.values).length?<dl className="moo-semantic-values">{Object.entries(record.values).map(([key,value])=><React.Fragment key={key}><dt>{key}</dt><dd>{String(value)}</dd></React.Fragment>)}</dl>:<p>没有可读取的字段。</p>}</>:<><h3>参与者 · 平台权威关系</h3><ul className="moo-semantic-participants">{record.participants.map(p=><li key={p.roleId+'\0'+p.objectId}><strong>{p.roleId}</strong><span>固定修订 {p.objectRevision}</span><Button size="sm" variant="ghost" onClick={()=>open({kind:'objects',id:p.objectId,revision:p.objectRevision,model:record.model})}>{p.objectId} · 修订 {p.objectRevision}</Button></li>)}</ul></>}</>}
   </aside>}
   </div>}
  </>}
 </section>;
}
