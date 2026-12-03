import React,{useEffect,useMemo,useRef,useState} from 'react';
import type {ObjectFilter,ObjectQueryResult,ObjectQueryRow,ReleaseObjectPage} from '../../contracts/object-query.mjs';
import type {ModelRecord,OntologyKernelService} from '../../contracts/ontology-kernel.ts';
import type {OntologyObject,OntologyRelease} from '../../contracts/ontology.ts';
import type {ObjectQueryService} from '../../services/http-object-query-service';
import {workbenchModelFromDefinition} from '../../services/ontology-workbench-projection';
import {formalObjectReleases} from '../../services/object-publication';
import {useWorkbenchUI} from '../../ui/WorkbenchUI';
import {fieldLabel} from './OntologyObjectDataPreview';
import {releaseObjectFailure,type ReleaseObjectFailure} from './release-object-messages';

interface ReleaseTypeEntry{id:string;name:string;object:OntologyObject;releases:OntologyRelease[]}
type Failure=ReleaseObjectFailure;
const businessOrder=['物料','库存情况','仓库','供应商','采购订单主体','采购订单明细','BOM'];
const typeRank=(name:string,id:string)=>{const index=businessOrder.indexOf(name);if(index>=0)return index;return 100+businessOrder.findIndex(label=>id.toLowerCase().includes(label.toLowerCase()))+1;};
const sortReleases=(left:OntologyRelease,right:OntologyRelease)=>left.version.localeCompare(right.version,undefined,{numeric:true});
const display=(value:unknown)=>value===null||value===undefined?'—':typeof value==='boolean'?(value?'是':'否'):String(value);
const record=(value:unknown):value is Record<string,unknown>=>Boolean(value&&typeof value==='object'&&!Array.isArray(value));
/** The release snapshot is the authoritative field set for this data version. */
function releaseFieldNames(release:OntologyRelease|undefined,typeId:string):Array<{id:string;name:string}>{
 const objects=record(release?.snapshot)&&Array.isArray(release.snapshot.objects)?release.snapshot.objects:[];
 const object=objects.find(item=>record(item)&&item.id===typeId);
 const properties=record(object)&&Array.isArray(object.properties)?object.properties:[];
 return properties.filter(record).map(property=>({id:String(property.id),name:String(property.name||fieldLabel(String(property.id)))}));
}

/** Convert the bounded ObjectQuery result into the page-level release view. Rows never gain a model field. */
export function buildReleaseObjectPage(result:ObjectQueryResult,meta:{typeId:string;typeName:string;activeModelVersion:string;releaseVersion:string}):ReleaseObjectPage{
 if(result.mode!=='published'||result.objectId!==meta.typeId)throw Object.assign(Error('对象发布数据与所选对象不一致。'),{code:'RELEASE_VERSION_MISMATCH'});
 const releaseVersion=result.modelVersion??meta.releaseVersion;
 if(releaseVersion!==meta.releaseVersion)throw Object.assign(Error('对象发布数据版本与所选发布版本不一致。'),{code:'RELEASE_VERSION_MISMATCH'});
 return {typeId:meta.typeId,typeName:meta.typeName,releaseVersion,activeModelVersion:meta.activeModelVersion,
  snapshotRevision:result.revision,page:result.page,pageSize:result.pageSize,matchingCount:result.matchingCount,totalRows:result.totalRows,
  rows:result.rows,fields:result.fields,evidence:result.evidence,limits:result.limits,...(result.hiddenFields?{hiddenFields:result.hiddenFields}:{})};
}

/**
 * Business-object surface backed by the object-release data plane.
 *
 * The page-level release version is the only data version. Rows intentionally
 * have no `model` field, so a 1.1 page containing 1.0 materialized rows can no
 * longer be rejected as an invalid semantic page.
 */
export function ReleaseObjectExplorer({kernel,query,identityKey,initialTypeId,onOpenDataset}:{kernel:OntologyKernelService;query:ObjectQueryService;identityKey?:string;initialTypeId?:string;onOpenDataset?:(id:string)=>void}){
 const {Button,Input}=useWorkbenchUI();
 const identity=useRef({kernel,query,identityKey,generation:0});
 if(identity.current.kernel!==kernel||identity.current.query!==query||identity.current.identityKey!==identityKey)identity.current={kernel,query,identityKey,generation:identity.current.generation+1};
 const owner=identity.current;
 const [active,setActive]=useState<{owner:typeof owner;key:string;status:'loading'|'ready'|'error';record?:ModelRecord;model?:ReturnType<typeof workbenchModelFromDefinition>;failure?:Failure}|null>(null);
 const [selectedTypeId,setSelectedTypeId]=useState('');
 const [releaseVersion,setReleaseVersion]=useState('');
 const [page,setPage]=useState(1),[pageSize,setPageSize]=useState(20);
 const [draftFilters,setDraftFilters]=useState<ObjectFilter[]>([]),[filters,setFilters]=useState<ObjectFilter[]>([]);
 const [attempt,setAttempt]=useState(0);
 const [result,setResult]=useState<{owner:typeof owner;key:string;value:ReleaseObjectPage}|null>(null);
 const [failure,setFailure]=useState<{owner:typeof owner;key:string;value:Failure}|null>(null);
 const [busy,setBusy]=useState(false);
 const [selectedRow,setSelectedRow]=useState<ObjectQueryRow|null>(null);
 const current=active?.owner===owner?active:null;
 const model=current?.model;

 useEffect(()=>{
  if(!kernel.activeModel){setActive({owner,key:'active',status:'error',failure:{text:'当前服务不支持读取生效本体版本。'}});return;}
  const abort=new AbortController();let live=true;
  setActive({owner,key:'active',status:'loading'});
  void kernel.activeModel(abort.signal).then(record=>{
   if(!live||!record)return;
   const projected=workbenchModelFromDefinition(record.definition);
   setActive({owner,key:'active',status:'ready',record,model:projected});
  }).catch(error=>{if(live&&!abort.signal.aborted)setActive({owner,key:'active',status:'error',failure:releaseObjectFailure(error)});});
  return()=>{live=false;abort.abort();};
 },[owner,kernel]);

 const types=useMemo<ReleaseTypeEntry[]>(()=>{
  if(!model)return [];
  return model.working.objects.map(object=>({id:object.id,name:object.name||object.id,object,releases:formalObjectReleases(model,object.id).filter(release=>!release.deleted).sort(sortReleases)}))
   .filter(entry=>entry.releases.length>0)
   .sort((left,right)=>typeRank(left.name,left.id)-typeRank(right.name,right.id)||left.name.localeCompare(right.name,'zh-Hans'));
 },[model]);

 useEffect(()=>{
  if(!types.length)return;
  if(selectedTypeId&&types.some(entry=>entry.id===selectedTypeId))return;
  const preferred=initialTypeId&&types.some(entry=>entry.id===initialTypeId)?initialTypeId:types[0]!.id;
  setSelectedTypeId(preferred);
  setReleaseVersion('');
  setPage(1);setDraftFilters([]);setFilters([]);
 },[types,selectedTypeId,initialTypeId]);

 const selectedType=types.find(entry=>entry.id===selectedTypeId)??types[0];
 const releases=selectedType?.releases??[];
 const effectiveRelease=releases.find(release=>release.version===releaseVersion)??releases.at(-1);
 useEffect(()=>{
  if(!selectedType)return;
  const next=selectedType.releases.find(release=>release.version===releaseVersion)??selectedType.releases.at(-1);
  if(next&&next.version!==releaseVersion)setReleaseVersion(next.version);
 },[selectedType,releaseVersion]);

 const fieldMeta=useMemo(()=>{
  const properties=selectedType?.object.properties??[];
  return properties.map(property=>({id:property.id,name:property.name||fieldLabel(property.id),type:property.type}));
 },[selectedType]);
 const queryKey=JSON.stringify([selectedType?.id,effectiveRelease?.version,page,pageSize,filters,attempt]);
 useEffect(()=>{
  if(!selectedType||!effectiveRelease){setResult(null);setFailure(null);setBusy(false);return;}
  const abort=new AbortController();let live=true,key=queryKey;
  setBusy(true);setFailure(null);setSelectedRow(null);
  void query.query({objectId:selectedType.id,mode:'published',version:effectiveRelease.version,page,pageSize,filters},abort.signal).then(value=>{
   if(!live||abort.signal.aborted)return;
   try{setResult({owner,key,value:buildReleaseObjectPage(value,{typeId:selectedType.id,typeName:selectedType.name,activeModelVersion:current?.record?.definition.version??'',releaseVersion:effectiveRelease.version})});}
   catch(error){setFailure({owner,key,value:releaseObjectFailure(error)});}
  }).catch(error=>{if(live&&!abort.signal.aborted)setFailure({owner,key,value:releaseObjectFailure(error)});}).finally(()=>{if(live&&!abort.signal.aborted)setBusy(false);});
  return()=>{live=false;abort.abort();};
 },[owner,query,selectedType,effectiveRelease,page,pageSize,filters,attempt,queryKey]);
 const visibleResult=result?.owner===owner&&result.key===queryKey?result.value:null;
 const visibleFailure=failure?.owner===owner&&failure.key===queryKey?failure.value:null;
 const totalPages=visibleResult&&visibleResult.matchingCount>0?Math.ceil(visibleResult.matchingCount/visibleResult.pageSize):0;
 const displayFields=visibleResult?visibleResult.fields.slice(0,8):[];
 const expectedFields=effectiveRelease&&selectedType?(()=>{const fromRelease=releaseFieldNames(effectiveRelease,selectedType.id);return fromRelease.length?fromRelease:fieldMeta;})():[];
 const maskedSignal=visibleResult?.hiddenFields;
 // The server may report both the property id and its display token; count one masked field once.
 const maskedEntries=Array.isArray(maskedSignal)?[...new Map(maskedSignal.map(token=>{const field=expectedFields.find(candidate=>candidate.id===token||candidate.name===token)??{id:token,name:fieldLabel(token)};return [field.id,field];})).values()]:[];
 const showIdentity=Boolean(visibleResult?.rows.some(row=>row.identityStatus==='missing'));
 const activeLabel=current?.record?`${current.record.definition.modelId} / ${current.record.definition.version}`:'—';
 const releaseLabel=effectiveRelease?`v${effectiveRelease.version}`:'—';
 const changeType=(id:string)=>{setSelectedTypeId(id);setReleaseVersion('');setPage(1);setDraftFilters([]);setFilters([]);setSelectedRow(null);};
 const changeRelease=(version:string)=>{setReleaseVersion(version);setPage(1);setDraftFilters([]);setFilters([]);setSelectedRow(null);};
 const addFilter=()=>setDraftFilters(old=>old.length>=10?old:[...old,{propertyId:'',op:'eq',value:''}]);
 const updateFilter=(index:number,next:Partial<ObjectFilter>)=>setDraftFilters(old=>old.map((filter,position)=>position===index?{...filter,...next}:filter));
 const applyFilters=()=>{setFilters(draftFilters.filter(filter=>filter.propertyId&&String(filter.value).length>0));setPage(1);setSelectedRow(null);};
 const clearFilters=()=>{setDraftFilters([]);setFilters([]);setPage(1);setSelectedRow(null);};
 const retry=()=>setAttempt(value=>value+1);

 return <section className="moo-semantic moo-data-workspace moo-release-objects" data-testid="release-object-explorer" data-metaontoos-scroll aria-busy={busy}>
  <header className="moo-dc-page-head"><div><p className="moo-dc-eyebrow">数据中心 / 业务对象</p><h1>业务对象 · 对象发布数据面</h1><p className="moo-dc-description">按对象发布版本读取冻结数据。数据版本是页面级 releaseVersion；生效本体只用于类型与版本选择，不参与行数据校验。</p></div><Button size="sm" variant="outline" disabled={busy} onClick={retry}>重新读取</Button></header>
  <p className="moo-semantic-storage" role="status">{current?.status==='loading'?'正在读取生效本体定义…':current?.status==='error'?'生效本体定义读取失败':`定义上下文：active ${activeLabel}（仅用于类型与版本选择）`}</p>
  {current?.status==='error'&&current.failure&&<div role="alert" className="moo-semantic-error"><p>{current.failure.text}</p>{current.failure.code&&<details><summary>技术详情</summary><code>{current.failure.code}{current.failure.status?` · HTTP ${current.failure.status}`:''}</code></details>}<Button size="sm" variant="outline" onClick={retry}>重新读取</Button></div>}
  {current?.status==='ready'&&!types.length&&<div className="moo-dc-empty"><h3>当前生效定义没有可读取的对象发布版本</h3><p>请先在本体中心发布对象版本；发布数据面不会回退到语义实例面。</p></div>}
  {!!types.length&&<>
   <div className="moo-dc-type-tabs" role="group" aria-label="对象类型">{types.map(entry=><Button key={entry.id} size="sm" variant={selectedType?.id===entry.id?'primary':'ghost'} aria-pressed={selectedType?.id===entry.id} onClick={()=>changeType(entry.id)}>{entry.name}</Button>)}</div>
   <div className="moo-semantic-controls">
    <label>对象发布版本<select name="release-version" value={effectiveRelease?.version??''} onChange={event=>changeRelease(event.target.value)}>{releases.map(release=><option key={release.version} value={release.version}>v{release.version}{release.publishedAt?` · ${release.publishedAt.slice(0,10)}`:''}</option>)}</select></label>
    <label>每页<select name="release-page-size" value={pageSize} onChange={event=>{setPageSize(Number(event.target.value));setPage(1);}}>{[20,50,100].map(size=><option key={size} value={size}>{size}</option>)}</select></label>
    <span className="moo-semantic-revision">数据版本：{selectedType?.name} 对象发布 {releaseLabel}{visibleResult?` · 快照修订 ${visibleResult.snapshotRevision}`:''}</span>
   </div>
   <form className="moo-release-filters" aria-label="对象发布属性过滤" onSubmit={event=>{event.preventDefault();applyFilters();}}>
    <span className="moo-release-filters-title">属性精确过滤（eq）</span>
    {draftFilters.map((filter,index)=><div className="moo-release-filter" key={index}><select aria-label={`过滤属性 ${index+1}`} value={filter.propertyId} onChange={event=>updateFilter(index,{propertyId:event.target.value})}><option value="">选择属性</option>{fieldMeta.map(field=><option key={field.id} value={field.id}>{field.name}</option>)}</select><Input aria-label={`过滤值 ${index+1}`} value={String(filter.value??'')} onChange={event=>updateFilter(index,{value:event.target.value})}/><Button size="sm" variant="ghost" type="button" onClick={()=>setDraftFilters(old=>old.filter((_,position)=>position!==index))}>移除</Button></div>)}
    <div className="moo-release-filter-actions"><Button size="sm" variant="outline" type="button" disabled={draftFilters.length>=10} onClick={addFilter}>添加过滤</Button><Button size="sm" variant="primary" type="submit">应用过滤</Button>{filters.length>0&&<Button size="sm" variant="ghost" type="button" onClick={clearFilters}>清除过滤</Button>}</div>
   </form>
   {busy&&!visibleResult&&<p role="status">正在读取对象发布数据…</p>}
   {visibleFailure&&<div role="alert" className="moo-semantic-error" data-testid="release-object-error"><p>{visibleFailure.text}</p>{visibleFailure.code&&<details><summary>技术详情</summary><code>{visibleFailure.code}{visibleFailure.status?` · HTTP ${visibleFailure.status}`:''}</code></details>}<Button size="sm" variant="outline" onClick={retry}>重新读取</Button></div>}
   {visibleResult&&<>
    <p className="moo-semantic-revision" data-testid="release-object-summary">共 {visibleResult.matchingCount} 条匹配 · 扫描 {visibleResult.totalRows} 行 · 页面 {visibleResult.page} / {totalPages||1}{visibleResult.fields.length>displayFields.length?` · 表头显示前 ${displayFields.length} 个字段，详情含 ${visibleResult.fields.length} 个可读字段`:''}</p>
    {expectedFields.length>0&&<p className="moo-release-mask-line" data-testid="release-mask-visibility">{!Array.isArray(maskedSignal)?'掩码信息不可用，请重新读取':maskedEntries.length?`当前身份可见 ${visibleResult.fields.length} 个字段，另有 ${maskedEntries.length} 个因权限掩码：🔒 ${maskedEntries.map(field=>field.name).join('、')}`:`${visibleResult.fields.length} 个字段全部可见`}</p>}
    {visibleResult.rows.length===0?<div className="moo-dc-empty" role="status" data-testid="release-object-empty"><h3>{visibleResult.totalRows>0?'当前过滤条件没有匹配记录':'当前对象发布版本没有可读取记录'}</h3><p>{visibleResult.totalRows>0?`已扫描 ${visibleResult.totalRows} 行，过滤条件无匹配；这不是发布失败。`:'该发布版本没有数据行，或来源绑定暂不可读；请核对来源与发布记录。'}</p></div>:<div className="moo-semantic-layout" data-detail-open={Boolean(selectedRow)}>
     <div className="moo-dc-panel"><div className="moo-data-table-scroll" tabIndex={0} aria-label="对象发布记录，可横向滚动"><table className="moo-data-table moo-release-table"><thead><tr><th>业务记录</th>{displayFields.map(field=><th key={field.id} title={field.id}>{field.name||fieldLabel(field.id)}</th>)}{showIdentity&&<th>身份</th>}<th>详情</th></tr></thead><tbody>{visibleResult.rows.map(row=><tr key={row.canonicalRowId} data-record-id={row.recordId} aria-selected={selectedRow?.canonicalRowId===row.canonicalRowId}>
      <td><strong>{row.recordId}</strong></td>
      {displayFields.map(field=><td key={field.id}>{display(row.values[field.id])}{row.missingFields.includes(field.id)&&<small className="moo-release-missing">缺失</small>}</td>)}
      {showIdentity&&<td>{row.identityStatus==='missing'?<span className="moo-release-warning">身份缺失</span>:'—'}</td>}
      <td><Button size="sm" variant="ghost" onClick={()=>setSelectedRow(row)}>查看</Button></td>
     </tr>)}</tbody></table></div>
     <nav className="moo-semantic-pagination" aria-label="对象发布数据分页"><Button size="sm" variant="outline" disabled={page<=1} onClick={()=>setPage(value=>Math.max(1,value-1))}>上一页</Button><span>第 {page} / {totalPages||1} 页 · 共 {visibleResult.matchingCount} 条匹配</span><Button size="sm" variant="outline" disabled={totalPages===0||page>=totalPages} onClick={()=>setPage(value=>value+1)}>下一页</Button></nav></div>
     {selectedRow&&<aside className="moo-semantic-detail" aria-label="对象发布记录详情"><header><h2>{selectedRow.recordId}</h2><Button size="sm" variant="ghost" onClick={()=>setSelectedRow(null)}>关闭详情</Button></header>
      <p>身份状态：{selectedRow.identityStatus==='missing'?'缺失':`已识别${selectedRow.missingFields.length?` · ${selectedRow.missingFields.length} 个字段缺失`:''}`}{selectedRow.state?.revision!==undefined?` · 平台状态修订 ${selectedRow.state.revision}`:''}</p>
      {selectedRow.identityStatus==='missing'&&<p role="alert" className="moo-release-warning">该记录没有业务身份；只读展示，不执行写操作。</p>}
      <details className="moo-object-technical"><summary>技术标识</summary><p>canonicalRowId：{selectedRow.canonicalRowId}</p><p>身份指纹：{selectedRow.state?.identitySchemaFingerprint||'—'}</p></details>
      <h3>字段</h3><dl className="moo-semantic-values">{visibleResult.fields.map(field=><React.Fragment key={field.id}><dt title={field.id}>{field.name||fieldLabel(field.id)}</dt><dd>{display(selectedRow.values[field.id])}{selectedRow.missingFields.includes(field.id)&&<small className="moo-release-missing">缺失</small>}</dd></React.Fragment>)}</dl>
      <details className="moo-object-technical"><summary>原始值</summary><dl className="moo-semantic-values">{Object.entries(selectedRow.rawValues).map(([key,value])=><React.Fragment key={key}><dt title={key}>{fieldLabel(key)}</dt><dd>{value||'—'}</dd></React.Fragment>)}</dl></details>
      <h3>来源与证据</h3><dl className="moo-mapping-facts"><dt>来源</dt><dd>{selectedRow.provenance.sourceId}</dd>{selectedRow.provenance.dataSetId&&<><dt>数据集</dt><dd>{selectedRow.provenance.dataSetId}</dd></>}<dt>工作表 / 原始行</dt><dd>{selectedRow.provenance.sheet||'—'}{selectedRow.provenance.originalRow!==undefined?` · 第 ${selectedRow.provenance.originalRow} 行`:''}</dd><dt>绑定</dt><dd>{selectedRow.provenance.bindingIds.join('、')||'—'}</dd>{selectedRow.provenance.sha256&&<><dt>内容摘要</dt><dd><code>{selectedRow.provenance.sha256}</code></dd></>}<dt>更新时间</dt><dd>{selectedRow.updatedAt||selectedRow.state?.updatedAt||'—'}</dd></dl>
      {onOpenDataset&&selectedRow.provenance.dataSetId&&<Button size="sm" variant="outline" onClick={()=>onOpenDataset(selectedRow.provenance.dataSetId!)}>查看来源数据集</Button>}
     </aside>}
    </div>}
   </>}
  </>}
 </section>;
}
