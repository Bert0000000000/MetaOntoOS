import React,{useEffect,useState} from 'react';
import type {DataColumnarCreateInput,DataColumnarQueryResult,DataColumnarSnapshot,DataColumnarSourceKind,DataColumnarVerification,DataQueryInput,DataQueryOperator,DataService} from '../../contracts/data.ts';
import type {DataIntegrationService} from '../../contracts/data-integration.ts';
import type {DataMappingService} from '../../contracts/data-mapping.ts';
import {useWorkbenchUI} from '../../ui/WorkbenchUI';
import {NativeSelect} from '../../ui/NativeSelect';
import {DcPageHead} from './DataCenterUI';
import {DataComputePanel} from './DataComputePanel';
import {dataDate,dataNumber} from './DataAssetViews';

const operators:[DataQueryOperator,string][]=[['eq','等于'],['contains','包含'],['gt','大于'],['gte','大于等于'],['lt','小于'],['lte','小于等于'],['notEmpty','非空']];
const aggregateNames:Record<string,string>={count:'计数',sum:'求和',avg:'平均',min:'最小',max:'最大'};
const sourceKindNames:Record<DataColumnarSourceKind,string>={asset:'资产',dataset:'数据集','mapping-result':'映射结果','compute-result':'计算结果'};
const createSourceKinds:DataColumnarSourceKind[]=['asset','dataset','mapping-result'];
const sourceKinds:DataColumnarSourceKind[]=['asset','dataset','mapping-result','compute-result'];
const SNAPSHOT_PAGE=10,QUERY_PAGE=20;
type Filter={columnId:string;op:DataQueryOperator;value:string};
type Load={owner:DataService;epoch:number;loading:boolean;items?:DataColumnarSnapshot[];error?:string};
type SourceOption={id:string;label:string};
type SourceLoad={owner:DataService;kind:DataColumnarSourceKind;loading:boolean;items?:SourceOption[];error?:string};

function readFailureMessage(reason:unknown):string{
  const failure=reason as {status?:number}|null;
  if(failure?.status===401)return '登录状态已失效，请重新登录后再读取列式快照。';
  if(failure?.status===403)return '当前账号没有读取列式快照的权限。';
  return reason instanceof Error?reason.message:'列式快照读取失败。';
}
function actionFailureMessage(reason:unknown):string{
  const failure=reason as {status?:number}|null;
  if(failure?.status===401)return '登录状态已失效，请重新登录后再执行列式快照操作。';
  if(failure?.status===403)return '当前账号没有执行此列式快照操作的权限。';
  return reason instanceof Error?reason.message:'列式快照操作失败。';
}
const shortId=(id:string)=>id.length>8?id.slice(0,8)+'…':id;
const sourceIdOf=(source:DataColumnarCreateInput)=>source.sourceKind==='asset'?source.assetId:source.sourceKind==='dataset'?source.datasetId:source.mappingRunId;
const verificationText=(value:DataColumnarVerification)=>value.match
  ?'校验通过：摘要与当前来源一致。'
  :'校验不匹配：来源已变化，或快照内容与当前来源不同。';

/** Workspace over immutable Parquet snapshots: create from asset/dataset/mapping-result, list, query, verify and delete the manifest. */
export function DataOperationsWorkspace({service,integration,mapping,onOpenAsset}:{service:DataService;integration?:DataIntegrationService;mapping?:DataMappingService;onOpenAsset?:(assetId:string)=>void}){
 const {Button,Input}=useWorkbenchUI();
 const [state,setState]=useState<Load>({owner:service,epoch:0,loading:true});
 const [source,setSource]=useState(''),[kindFilter,setKindFilter]=useState<''|DataColumnarSourceKind>(''),[page,setPage]=useState(1);
 const [selected,setSelected]=useState<{owner:DataService;snapshot:DataColumnarSnapshot}|null>(null);
 const [filters,setFilters]=useState<Filter[]>([]);
 const [sortColumn,setSortColumn]=useState(''),[sortDirection,setSortDirection]=useState<'asc'|'desc'>('asc');
 const [kind,setKind]=useState(''),[aggregateColumn,setAggregateColumn]=useState('');
 const [result,setResult]=useState<{owner:DataService;snapshotId:string;input:DataQueryInput;value:DataColumnarQueryResult}|null>(null);
 const [busy,setBusy]=useState(false),[queryError,setQueryError]=useState('');
 const [createKind,setCreateKind]=useState<DataColumnarSourceKind>('asset'),[createId,setCreateId]=useState('');
 const [sources,setSources]=useState<SourceLoad|null>(null);
 const [creating,setCreating]=useState(false),[createError,setCreateError]=useState(''),[notice,setNotice]=useState('');
 const [actionError,setActionError]=useState('');
 const [pendingDelete,setPendingDelete]=useState<string|null>(null),[deleting,setDeleting]=useState<string|null>(null),[verifying,setVerifying]=useState<string|null>(null);
 const [verifications,setVerifications]=useState<Record<string,DataColumnarVerification>>({});
 const epoch=state.epoch,create=service.createColumnar?.bind(service),remove=service.deleteColumnar?.bind(service),verify=service.verifyColumnar?.bind(service);

 useEffect(()=>{
  if(typeof service.columnar!=='function'){setState({owner:service,epoch,loading:false,error:'数据运算服务未接入当前工作区。'});return;}
  const abort=new AbortController();let active=true;
  setState(value=>value.owner===service?{...value,epoch,loading:true,error:undefined}:{owner:service,epoch,loading:true});
  void(async()=>{
   try{
    const snapshots=await service.columnar(undefined,abort.signal);
    if(!active)return;
    setState(value=>value.owner===service&&value.epoch===epoch?{...value,loading:false,items:snapshots.items}:{owner:service,epoch,loading:false,items:snapshots.items});
   }catch(reason){
    if(!active||(reason as {name?:string})?.name==='AbortError')return;
    const status=(reason as {status?:number}|null)?.status,denied=status===401||status===403,message=readFailureMessage(reason);
    // A denied read clears the list; any other failure keeps the last read so a transient error is not shown as "no snapshots".
    setState(value=>!denied&&value.owner===service&&value.items?{...value,loading:false,error:message}:{owner:service,epoch,loading:false,error:message});
   }
  })();
  return()=>{active=false;abort.abort();};
 },[service,epoch]);

 useEffect(()=>{
  if(!create)return;
  const abort=new AbortController();let active=true;
  setSources({owner:service,kind:createKind,loading:true});setCreateId('');
  void(async()=>{
   try{
    let items:SourceOption[]=[];
    if(createKind==='asset'){
     if(typeof service.list!=='function')throw new Error('数据目录服务未接入当前工作区，不能选择来源资产。');
     const catalog=await service.list({page:1,pageSize:50},abort.signal);
     items=catalog.items.filter(item=>item.kind==='table').map(item=>({id:item.id,label:item.name||shortId(item.id)}));
    }else if(createKind==='dataset'){
     if(!integration?.datasets)throw new Error('数据接入服务未接入当前工作区，不能创建数据集快照。');
     const list=await integration.datasets(abort.signal);
     items=list.items.filter(item=>item.status==='active'&&(item.currentRunId||item.lastQueryRunId)).map(item=>({id:item.id,label:item.name||shortId(item.id)}));
    }else{
     if(!mapping?.runs)throw new Error('映射服务未接入当前工作区，不能创建映射结果快照。');
     const runs=await mapping.runs({status:'committed',page:1,pageSize:50},abort.signal);
     items=runs.items.map(run=>({id:run.id,label:(run.plan.typeId||'映射结果')+' · '+shortId(run.id)}));
    }
    if(active&&!abort.signal.aborted)setSources({owner:service,kind:createKind,loading:false,items});
   }catch(reason){
    if(!active||(reason as {name?:string})?.name==='AbortError')return;
    const failure=reason as {status?:number;code?:string}|null;
    let message=reason instanceof Error?reason.message:'来源读取失败。';
    if(failure?.code==='KERNEL_UNAVAILABLE'||/内核/.test(message))message='本体内核不可用，不能读取映射运行。';
    else if(failure?.status===403)message='当前账号没有读取可选来源的权限。';
    setSources({owner:service,kind:createKind,loading:false,error:message});
   }
  })();
  return()=>{active=false;abort.abort();};
 },[service,integration,mapping,createKind]);

 const current=state.owner===service?state:null,items=current?.items??[];
 const sourceLabel=(item:DataColumnarSnapshot)=>item.sourceName||shortId(item.sourceId);
 const sourcesForFilter=Array.from(new Set(items.map(item=>item.sourceId))).sort((a,b)=>{
  const left=items.find(item=>item.sourceId===a),right=items.find(item=>item.sourceId===b);
  return (left?sourceLabel(left):a).localeCompare(right?sourceLabel(right):b,'zh-CN');
 });
 const filtered=items.filter(item=>kindFilter?item.sourceKind===kindFilter:true).filter(item=>source?item.sourceId===source:true);
 const pages=Math.max(1,Math.ceil(filtered.length/SNAPSHOT_PAGE)),currentPage=Math.min(Math.max(1,page),pages);
 const visible=filtered.slice((currentPage-1)*SNAPSHOT_PAGE,currentPage*SNAPSHOT_PAGE);
 const listedFrom=filtered.length?(currentPage-1)*SNAPSHOT_PAGE+1:0,listedTo=Math.min(currentPage*SNAPSHOT_PAGE,filtered.length);
 const snapshot=selected?.owner===service?selected.snapshot:null;
 const queryResult=result?.owner===service&&result.snapshotId===snapshot?.id?result:null;
 const sourceState=sources?.owner===service&&sources.kind===createKind?sources:null;

 function choose(next:DataColumnarSnapshot){
  setSelected({owner:service,snapshot:next});setResult(null);setQueryError('');
  setFilters([]);setSortColumn('');setSortDirection('asc');setKind('');setAggregateColumn('');
 }
 function changeFilter(index:number,patch:Partial<Filter>){setFilters(values=>values.map((value,i)=>i===index?{...value,...patch}:value));}
 function build(pageNumber:number):DataQueryInput{
  const active=filters.filter(filter=>filter.columnId&&(filter.op==='notEmpty'||filter.value.trim()));
  return {
   ...(active.length?{filters:active.map(filter=>({columnId:filter.columnId,op:filter.op,...(filter.op==='notEmpty'?{}:{value:filter.value})}))}:{}),
   ...(sortColumn?{sort:{columnId:sortColumn,direction:sortDirection}}:{}),
   ...(kind?{aggregate:{kind:kind as 'count'|'sum'|'avg'|'min'|'max',...(kind!=='count'?{columnId:aggregateColumn}:{})}}:{}),
   page:pageNumber,pageSize:QUERY_PAGE,
  };
 }
 async function run(target:DataColumnarSnapshot,input:DataQueryInput){
  if(typeof service.queryColumnar!=='function')return;
  const owner=service;setBusy(true);setQueryError('');
  try{const value=await service.queryColumnar(target.id,input);setResult({owner,snapshotId:target.id,input,value});}
  catch(reason){if(owner===service)setQueryError(readFailureMessage(reason));}
  finally{setBusy(false);}
 }
 async function createSnapshot(){
  if(creating||!create||!createId)return;
  const input:DataColumnarCreateInput=createKind==='asset'?{sourceKind:'asset',assetId:createId}:createKind==='dataset'?{sourceKind:'dataset',datasetId:createId}:{sourceKind:'mapping-result',mappingRunId:createId};
  setCreating(true);setCreateError('');setNotice('');
  try{
   const created=await create(input);
   setSelected({owner:service,snapshot:created});setResult(null);setNotice(`已创建${sourceKindNames[created.sourceKind]}快照：${dataNumber(created.rowCount)} 行、${dataNumber(created.columns.length)} 列。`);
   setState(value=>({...value,epoch:value.epoch+1}));
  }catch(reason){setCreateError(actionFailureMessage(reason));}
  finally{setCreating(false);}
 }
 async function deleteSnapshot(target:DataColumnarSnapshot){
  if(!remove||deleting)return;
  setDeleting(target.id);setActionError('');setNotice('');
  try{
   await remove(target.id);
   if(snapshot?.id===target.id){setSelected(null);setResult(null);}
   setPendingDelete(null);setNotice('快照清单已删除；对象存储中的 Parquet 内容按内容寻址保留。');
   setState(value=>({...value,epoch:value.epoch+1}));
  }catch(reason){setActionError(actionFailureMessage(reason));}
  finally{setDeleting(null);}
 }
 async function verifySnapshot(target:DataColumnarSnapshot){
  if(!verify||verifying)return;
  setVerifying(target.id);setActionError('');
  try{
   const value=await verify(target.id);
   setVerifications(values=>({...values,[target.id]:value}));
   setState(state=>({...state,epoch:state.epoch+1}));
  }catch(reason){setActionError(actionFailureMessage(reason));}
  finally{setVerifying(null);}
 }
 const aggregateIncomplete=Boolean(kind&&kind!=='count'&&!aggregateColumn);

 return <section className="moo-data-workspace moo-data-operations" data-metaontoos-scroll>
  <DcPageHead eyebrow="数据中心 / 数据运算" title="数据运算" description="对列式快照做筛选、排序与聚合；可从资产、数据集或已提交映射结果创建快照，并核对快照与当前来源是否一致。" actions={<Button variant="outline" onClick={()=>setState(value=>({...value,epoch:value.epoch+1}))}>刷新快照</Button>}/>
  {current?.loading&&<p role="status">正在读取列式快照…</p>}
  {current?.error&&<p role="alert" className="moo-data-error">{current.error}</p>}
  {actionError&&<p role="alert" className="moo-data-error">{actionError}</p>}
  {notice&&<p role="status" className="moo-data-muted">{notice}</p>}
  {create?<section className="moo-dc-panel moo-data-operations-create">
   <div className="moo-object-section-heading"><h2>创建快照</h2></div>
   <p className="moo-data-muted">资产与数据集快照不包含隐藏字段；映射结果只读取已提交运行物化的对象。来源行数超过 10 万行会被拒绝。</p>
   <div className="moo-dc-filters">
    <label>来源类型<NativeSelect name="operations-create-kind" aria-label="快照来源类型" value={createKind} onChange={event=>{setCreateKind(event.target.value as DataColumnarSourceKind);setPage(1);}}>{createSourceKinds.map(value=><option key={value} value={value}>{sourceKindNames[value]}</option>)}</NativeSelect></label>
    <label>来源<NativeSelect name="operations-create-source" aria-label="快照来源" value={createId} onChange={event=>setCreateId(event.target.value)} disabled={!sourceState?.items?.length}><option value="">{sourceState?.loading?'正在读取来源…':'选择来源'}</option>{(sourceState?.items??[]).map(item=><option key={item.id} value={item.id}>{item.label}</option>)}</NativeSelect></label>
    <Button variant="primary" disabled={creating||!createId} onClick={()=>void createSnapshot()}>{creating?'正在创建…':'创建快照'}</Button>
   </div>
   {sourceState?.error&&<p role="alert" className="moo-data-error">{sourceState.error}</p>}
   {sourceState?.items&&!sourceState.items.length&&!sourceState.error&&<p role="status">{createKind==='asset'?'没有可用的表格式资产。':createKind==='dataset'?'没有具备完整成功运行的数据集。':'没有已提交的映射运行。'}</p>}
   {createError&&<p role="alert" className="moo-data-error">{createError}</p>}
  </section>:<section className="moo-dc-panel"><p className="moo-data-muted">当前数据服务不支持创建列式快照。</p></section>}
  {current?.items&&<section className="moo-dc-panel">
   <div className="moo-object-section-heading"><h2>列式快照 <span>{dataNumber(items.length)}</span></h2></div>
   <p className="moo-data-muted">服务端一次最多返回 100 条快照；本页按来源类型与来源过滤后每页显示 {SNAPSHOT_PAGE} 条。删除只移除清单，内容寻址的 Parquet 对象保留。</p>
   {items.length?<>
    <div className="moo-dc-filters">
     <label>来源类型<NativeSelect name="operations-source-kind" aria-label="按来源类型过滤" value={kindFilter} onChange={event=>{setKindFilter(event.target.value as ''|DataColumnarSourceKind);setPage(1);}}><option value="">全部类型</option>{sourceKinds.map(value=><option key={value} value={value}>{sourceKindNames[value]}</option>)}</NativeSelect></label>
     <label>来源资产<NativeSelect name="operations-source" aria-label="按来源过滤" value={source} onChange={event=>{setSource(event.target.value);setPage(1);}}><option value="">全部来源</option>{sourcesForFilter.map(id=><option key={id} value={id}>{(()=>{const item=items.find(value=>value.sourceId===id);return item?sourceLabel(item):shortId(id);})()}</option>)}</NativeSelect></label>
    </div>
    {filtered.length?<><ul className="moo-dc-run-list" aria-label="列式快照列表">{visible.map(item=><li key={item.id}>
      <span className="moo-dc-run-title"><strong>{sourceKindNames[item.sourceKind]} · {sourceLabel(item)}</strong><small>{dataNumber(item.rowCount)} 行 · {dataNumber(item.columns.length)} 列 · 内容摘要 {item.sha256.slice(0,12)}… · {item.verifiedAt?'已校验 '+dataDate(item.verifiedAt):'未校验'}</small>{verifications[item.id]&&<small>{verificationText(verifications[item.id])}（{dataDate(verifications[item.id]!.checkedAt)}）</small>}</span>
      <time>{dataDate(item.createdAt)}</time>
      <span className="moo-dc-actions">
       {onOpenAsset&&item.sourceKind==='asset'&&<Button size="sm" variant="ghost" aria-label={'打开来源资产 '+shortId(item.id)} onClick={()=>onOpenAsset(item.sourceId)}>打开来源资产</Button>}
       {verify&&<Button size="sm" variant="outline" disabled={verifying===item.id} aria-label={'校验快照 '+shortId(item.id)} onClick={()=>void verifySnapshot(item)}>{verifying===item.id?'校验中…':'校验'}</Button>}
       {remove&&(pendingDelete===item.id?<><span className="moo-data-muted">删除清单？对象内容保留。</span><Button size="sm" variant="primary" disabled={deleting===item.id} onClick={()=>void deleteSnapshot(item)}>{deleting===item.id?'删除中…':'确认删除'}</Button><Button size="sm" variant="ghost" onClick={()=>setPendingDelete(null)}>取消</Button></>:<Button size="sm" variant="ghost" aria-label={'删除快照 '+shortId(item.id)} onClick={()=>setPendingDelete(item.id)}>删除</Button>)}
       <Button size="sm" variant="outline" aria-label={'选择快照 '+shortId(item.id)} aria-pressed={snapshot?.id===item.id} onClick={()=>choose(item)}>选择</Button>
      </span>
    </li>)}</ul>
    {filtered.length>SNAPSHOT_PAGE&&<div className="moo-dc-pager"><span>显示 {listedFrom}–{listedTo} 条快照，共 {filtered.length} 条</span><div className="moo-dc-pager-controls"><Button size="sm" variant="outline" disabled={currentPage<=1} onClick={()=>setPage(currentPage-1)}>上一页</Button><span className="moo-dc-pager-page">{currentPage} / {pages}</span><Button size="sm" variant="outline" disabled={currentPage>=pages} onClick={()=>setPage(currentPage+1)}>下一页</Button></div></div>}
    </>:<p role="status">这个来源还没有可显示的列式快照。</p>}
   </>:<div className="moo-dc-empty"><h3>还没有列式快照</h3><p>在上方选择资产、数据集或已提交的映射结果创建快照，然后在这里做筛选与聚合。</p></div>}
  </section>}
  {snapshot&&<section className="moo-dc-panel moo-data-operations-query" data-testid="data-operations-query">
   <div className="moo-object-section-heading"><h2>查询快照 <span>{sourceKindNames[snapshot.sourceKind]} · {sourceLabel(snapshot)}</span></h2><span className="moo-dc-actions">{onOpenAsset&&snapshot.sourceKind==='asset'&&<Button size="sm" variant="ghost" onClick={()=>onOpenAsset(snapshot.sourceId)}>打开来源资产</Button>}</span></div>
   <p className="moo-data-muted">快照 {shortId(snapshot.id)} · {dataNumber(snapshot.rowCount)} 行 · {dataNumber(snapshot.columns.length)} 列 · 创建于 {dataDate(snapshot.createdAt)} · 内容摘要 {snapshot.sha256.slice(0,12)}…（只读、快照不可变）</p>
   {queryError&&<p role="alert" className="moo-data-error">{queryError}</p>}
   <div className="moo-data-query-grid">
    <fieldset><legend>过滤</legend>
     {filters.map((filter,index)=><div className="moo-data-query-row" key={index}>
       <NativeSelect aria-label={`过滤列 ${index+1}`} name={`operations-filter-column-${index+1}`} value={filter.columnId} onChange={event=>changeFilter(index,{columnId:event.target.value})}><option value="">选择列</option>{snapshot.columns.map(column=><option key={column.id} value={column.id}>{column.name||shortId(column.id)}</option>)}</NativeSelect>
       <NativeSelect aria-label={`过滤方式 ${index+1}`} name={`operations-filter-op-${index+1}`} value={filter.op} onChange={event=>changeFilter(index,{op:event.target.value as DataQueryOperator})}>{operators.map(([value,label])=><option key={value} value={value}>{label}</option>)}</NativeSelect>
       {filter.op!=='notEmpty'&&<Input aria-label={`过滤值 ${index+1}`} name={`operations-filter-value-${index+1}`} value={filter.value} onChange={event=>changeFilter(index,{value:event.target.value})}/>}
       <Button size="sm" variant="ghost" onClick={()=>setFilters(values=>values.filter((_,i)=>i!==index))}>移除</Button>
     </div>)}
     {filters.length<5&&<Button size="sm" variant="outline" disabled={!snapshot.columns.length} onClick={()=>setFilters(values=>[...values,{columnId:'',op:'contains',value:''}])}>添加过滤</Button>}
    </fieldset>
    <fieldset><legend>排序</legend>
     <NativeSelect aria-label="排序列" name="operations-sort-column" value={sortColumn} onChange={event=>setSortColumn(event.target.value)}><option value="">不排序</option>{snapshot.columns.map(column=><option key={column.id} value={column.id}>{column.name||shortId(column.id)}</option>)}</NativeSelect>
     <NativeSelect aria-label="排序方向" name="operations-sort-direction" value={sortDirection} onChange={event=>setSortDirection(event.target.value as 'asc'|'desc')}><option value="asc">升序</option><option value="desc">降序</option></NativeSelect>
    </fieldset>
    <fieldset><legend>聚合</legend>
     <NativeSelect aria-label="聚合方式" name="operations-aggregate-kind" value={kind} onChange={event=>setKind(event.target.value)}><option value="">不聚合</option><option value="count">计数</option><option value="sum">求和</option><option value="avg">平均</option><option value="min">最小</option><option value="max">最大</option></NativeSelect>
     {kind&&kind!=='count'&&<NativeSelect aria-label="聚合列" name="operations-aggregate-column" value={aggregateColumn} onChange={event=>setAggregateColumn(event.target.value)}><option value="">选择数值列</option>{snapshot.columns.filter(column=>column.type==='number').map(column=><option key={column.id} value={column.id}>{column.name||shortId(column.id)}</option>)}</NativeSelect>}
     {aggregateIncomplete&&<p className="moo-data-muted">数值聚合需要选择数值列；只有全部值都是数字的列可参与。</p>}
    </fieldset>
   </div>
   <div className="moo-dc-actions">
    <Button variant="primary" disabled={busy||!snapshot.columns.length||aggregateIncomplete} onClick={()=>void run(snapshot,build(1))}>{busy?'正在执行查询…':'执行查询'}</Button>
    <Button variant="outline" disabled={busy} onClick={()=>void run(snapshot,{page:1,pageSize:QUERY_PAGE})}>读取前 20 行</Button>
   </div>
   {busy&&<p role="status">正在读取快照并计算结果…</p>}
   {queryResult&&<div className="moo-data-columnar-result">
    {queryResult.value.aggregate&&<p className="moo-data-muted">{aggregateNames[queryResult.value.aggregate.kind]??queryResult.value.aggregate.kind}：<strong>{queryResult.value.aggregate.value===null?'不可用':String(queryResult.value.aggregate.value)}</strong>{queryResult.value.aggregate.invalidRows>0?` · ${dataNumber(queryResult.value.aggregate.invalidRows)} 个非数值或空单元格未计入`:''}</p>}
    {queryResult.value.rows.length?<div className="moo-object-table-wrap"><table className="moo-object-table"><thead><tr>{queryResult.value.columns.map(column=><th key={column.id}>{column.name||shortId(column.id)}</th>)}</tr></thead><tbody>{queryResult.value.rows.map(row=><tr key={row.row}>{row.values.map((value,index)=><td key={index}>{value}</td>)}</tr>)}</tbody></table></div>:<p role="status">没有匹配的行。</p>}
    <p className="moo-data-muted">第 {dataNumber(queryResult.value.pagination.page)} / {dataNumber(queryResult.value.pagination.totalPages)} 页 · 共 {dataNumber(queryResult.value.pagination.total)} 行{queryResult.value.complete?'':' · 结果不完整'}</p>
    <div className="moo-dc-pager"><Button size="sm" variant="outline" disabled={busy||queryResult.value.pagination.page<=1} onClick={()=>void run(snapshot,{...queryResult.input,page:queryResult.value.pagination.page-1})}>上一页</Button><Button size="sm" variant="outline" disabled={busy||queryResult.value.pagination.page>=queryResult.value.pagination.totalPages} onClick={()=>void run(snapshot,{...queryResult.input,page:queryResult.value.pagination.page+1})}>下一页</Button></div>
   </div>}
  </section>}
  <DataComputePanel service={service} integration={integration}/>
  <section className="moo-dc-panel moo-data-operations-later">
   <h2>指标语义层</h2>
   <p className="moo-data-muted">指标 measure/dimension 的版本化与服务端编译属于后续版本；本页不提供入口，也不展示替代数据。</p>
  </section>
 </section>;
}
