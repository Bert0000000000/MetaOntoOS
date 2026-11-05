import React,{useEffect,useState} from 'react';
import type {
  ComputeDefinition,ComputeDefinitionView,ComputeFilterOp,ComputeRun,ComputeSourceKind,
  DataColumn,DataColumnarQueryResult,DataService,
} from '../../contracts/data.ts';
import type {DataIntegrationService} from '../../contracts/data-integration.ts';
import {useWorkbenchUI} from '../../ui/WorkbenchUI';
import {NativeSelect} from '../../ui/NativeSelect';
import {dataDate,dataNumber} from './DataAssetViews';

const operators:[ComputeFilterOp,string][]=[['eq','等于'],['ne','不等于'],['contains','包含'],['gt','大于'],['gte','大于等于'],['lt','小于'],['lte','小于等于'],['in','属于集合']];
const aggregateNames:Record<string,string>={count:'计数',sum:'求和',avg:'平均',min:'最小',max:'最大'};
const longId=(id:string)=>id.length>8?id.slice(0,8)+'…':id;
const sourceLabel=(source:{kind:ComputeSourceKind;id:string})=>(source.kind==='asset'?'资产':'数据集')+' · '+(source.id.length>16?longId(source.id):source.id);

type Option={id:string;label:string};
type DraftSource={kind:ComputeSourceKind;id:string};
type DraftFilter={columnId:string;op:ComputeFilterOp;value:string};
type DraftSort={columnId:string;direction:'asc'|'desc'};
type DraftJoin={left:string;right:string};
interface SchemaState {loading:boolean;error?:string;columns?:DataColumn[]}
interface RunState {definition:ComputeDefinitionView;loading:boolean;items?:ComputeRun[];error?:string}
interface EvidenceState {run:ComputeRun;result?:DataColumnarQueryResult|null;resultError?:string}

function readFailure(reason:unknown):string{
 const failure=reason as {status?:number;code?:string}|null;
 if(failure?.status===401)return '登录状态已失效，请重新登录后再读取计算定义。';
 if(failure?.status===403)return '当前账号没有读取计算定义的权限。';
 return reason instanceof Error?reason.message:'计算定义读取失败。';
}
function actionFailure(reason:unknown):string{
 const failure=reason as {status?:number;code?:string}|null;
 if(failure?.status===401)return '登录状态已失效，请重新登录后再执行计算操作。';
 if(failure?.status===403)return '当前账号没有执行此计算操作的权限。';
 return reason instanceof Error?reason.message:'计算操作失败。';
}
const boundCode=(reason:unknown)=>{
 const code=(reason as {code?:string}|null)?.code;
 if(code==='COMPUTE_RESULT_TOO_LARGE')return '结果超过 5 万行上限，请增加过滤或降低连接范围。';
 if(code==='COMPUTE_SOURCE_TOO_LARGE')return '来源超过 2 万行上限，请先缩小来源。';
 if(code==='COMPUTE_RESULT_TOO_LARGE'||code==='COMPUTE_SOURCE_TOO_LARGE')return '计算超出允许范围。';
 return '';
};

/** Saved query/join definitions, bounded execution, run evidence and result reuse. */
export function DataComputePanel({service,integration}:{service:DataService;integration?:DataIntegrationService}){
 const {Button,Input}=useWorkbenchUI();
 const [definitions,setDefinitions]=useState<{owner:DataService;loading:boolean;items?:ComputeDefinitionView[];error?:string}>({owner:service,loading:true});
 const [actionError,setActionError]=useState(''),[notice,setNotice]=useState('');
 const [assetOptions,setAssetOptions]=useState<Option[]>([]),[datasetOptions,setDatasetOptions]=useState<Option[]>([]);
 const [sources,setSources]=useState<DraftSource[]>([{kind:'asset',id:''}]);
 const [schemas,setSchemas]=useState<Record<number,SchemaState>>({});
 const [kind,setKind]=useState<'query'|'join'>('query');
 const [name,setName]=useState(''),[limit,setLimit]=useState('1000');
 const [fields,setFields]=useState<string[]>(['']);
 const [filters,setFilters]=useState<DraftFilter[]>([]);
 const [sorts,setSorts]=useState<DraftSort[]>([]);
 const [aggregateType,setAggregateType]=useState(''),[aggregateColumn,setAggregateColumn]=useState('');
 const [groupBy,setGroupBy]=useState<string[]>([]);
 const [joins,setJoins]=useState<DraftJoin[]>([]);
 const [saving,setSaving]=useState(false),[formError,setFormError]=useState('');
 const [runs,setRuns]=useState<RunState|null>(null);
 const [evidence,setEvidence]=useState<EvidenceState|null>(null);
 const [busyRun,setBusyRun]=useState<string|null>(null);
 const [pendingDelete,setPendingDelete]=useState<string|null>(null),[deleting,setDeleting]=useState<string|null>(null);
 const [selectedId,setSelectedId]=useState<string|null>(null);
 const create=service.createComputeDefinition?.bind(service),update=service.updateComputeDefinition?.bind(service),remove=service.deleteComputeDefinition?.bind(service);
 const loadRuns=service.computeRuns?.bind(service),loadRun=service.computeRun?.bind(service),runDefinition=service.runComputeDefinition?.bind(service);

 useEffect(()=>{
  if(typeof service.computeDefinitions!=='function'){setDefinitions({owner:service,loading:false,error:'当前数据服务不支持计算定义。'});return;}
  const abort=new AbortController();let active=true;
  setDefinitions(value=>value.owner===service?{...value,loading:true,error:undefined}:{owner:service,loading:true});
  void(async()=>{
   try{const value=await service.computeDefinitions!(abort.signal);if(active)setDefinitions({owner:service,loading:false,items:value.items});}
   catch(reason){if(active&&(reason as {name?:string})?.name!=='AbortError')setDefinitions({owner:service,loading:false,error:readFailure(reason)});}
  })();
  return()=>{active=false;abort.abort();};
 },[service]);

 useEffect(()=>{
  const abort=new AbortController();let active=true;
  void(async()=>{
   try{
    const catalog=typeof service.list==='function'?await service.list({page:1,pageSize:50,kind:'table'},abort.signal):null;
    if(active&&catalog)setAssetOptions(catalog.items.map(item=>({id:item.id,label:item.name||longId(item.id)})));
   }catch{/* Source options are conveniences; a failed list still allows retry by re-selecting. */}
   try{
    if(integration?.datasets){const value=await integration.datasets(abort.signal);if(active)setDatasetOptions(value.items.filter(item=>item.status==='active').map(item=>({id:item.id,label:item.name||longId(item.id)})));}
   }catch{/* Same: no pseudo-source is invented when the integration service is unavailable. */}
  })();
  return()=>{active=false;abort.abort();};
 },[service,integration]);

 const current=definitions.owner===service?definitions:null,items=current?.items??[];
 const columnsFor=(index:number)=>schemas[index]?.columns??[];
 const allRefs=():{ref:string;index:number;column:DataColumn}[]=>sources.flatMap((_,index)=>columnsFor(index).map(column=>({ref:kind==='join'?`s${index}.${column.id}`:column.id,index,column})));
 const refLabel=(entry:{ref:string;index:number;column:DataColumn})=>`来源 ${entry.index+1} · ${entry.column.name||longId(entry.column.id)}`;

 async function chooseSource(index:number,next:Patch<DraftSource>){
  const value={...sources[index]!,...next};setSources(values=>values.map((item,position)=>position===index?value:item));
  setSchemas(values=>{const copy={...values};delete copy[index];return copy;});
  resetReferences();
  if(!value.id)return;
  setSchemas(values=>({...values,[index]:{loading:true}}));
  try{
   let columns:DataColumn[];
   if(value.kind==='asset'){
    if(typeof service.get!=='function')throw new Error('资产服务未接入当前工作区。');
    columns=(await service.get(value.id)).columns;
   }else{
    if(!integration?.getDataset)throw new Error('数据接入服务未接入当前工作区，不能读取数据集列。');
    columns=(await integration.getDataset(value.id)).columns;
   }
   setSchemas(values=>({...values,[index]:{loading:false,columns}}));
  }catch(reason){
   setSchemas(values=>({...values,[index]:{loading:false,error:actionFailure(reason)}}));
  }
 }
 function resetReferences(){setFields(['']);setFilters([]);setSorts([]);setAggregateType('');setAggregateColumn('');setGroupBy([]);}
 function changeKind(next:'query'|'join'){
  setKind(next);setSources(next==='query'?[{kind:'asset',id:''}]:[{kind:'asset',id:''},{kind:'asset',id:''}]);
  setJoins(next==='join'?[{left:'',right:''}]:[]);setSchemas({});resetReferences();
 }
 function addSource(){
  if(kind!=='join'||sources.length>=4)return;
  setSources(values=>[...values,{kind:'asset',id:''}]);setJoins(values=>[...values,{left:'',right:''}]);resetReferences();
 }
 function removeSource(){
  if(kind!=='join'||sources.length<=2)return;
  setSources(values=>values.slice(0,-1));setJoins(values=>values.slice(0,-1));
  setSchemas(values=>Object.fromEntries(Object.entries(values).filter(([key])=>Number(key)<sources.length-1)));resetReferences();
 }
 function buildDefinition():ComputeDefinition{
  const activeFilters=filters.filter(filter=>filter.columnId&&(filter.op==='in'?filter.value.trim():filter.value!==''));
  return {
   kind,sources:sources.map(source=>({kind:source.kind,id:source.id})),
   fields:fields.filter(Boolean),
   filters:activeFilters.map(filter=>({columnId:filter.columnId,op:filter.op,value:filter.op==='in'?filter.value.split(',').map(value=>value.trim()).filter(Boolean):filter.value})),
   sort:sorts.filter(sort=>sort.columnId).map(sort=>({columnId:sort.columnId,direction:sort.direction})),
   ...(aggregateType?{aggregation:{type:aggregateType as 'count'|'sum'|'avg'|'min'|'max',...(aggregateType!=='count'?{columnId:aggregateColumn}:{}),...(groupBy.filter(Boolean).length?{groupBy:groupBy.filter(Boolean)}:{})}}:{}),
   ...(kind==='join'?{joins:joins.filter(join=>join.left&&join.right)}:{}),
   limit:Number(limit),
  };
 }
 function validateForm():string{
  if(!name.trim())return '请填写计算定义名称。';
  if(sources.some(source=>!source.id))return '请选择全部来源。';
  if(!fields.filter(Boolean).length)return '至少选择一个输出字段。';
  if(!Number.isSafeInteger(Number(limit))||Number(limit)<1||Number(limit)>50000)return '结果行数上限必须是 1–50000 的整数。';
  if(aggregateType&&aggregateType!=='count'&&!aggregateColumn)return '请选择聚合列。';
  if(kind==='join'&&joins.some(join=>!join.left||!join.right))return '请为每个新增来源选择等值连接列。';
  return '';
 }
 async function save(){
  if(!create||saving)return;
  const failure=validateForm();if(failure){setFormError(failure);return;}
  setSaving(true);setFormError('');setActionError('');setNotice('');
  try{
   const created=await create({name:name.trim(),definition:buildDefinition()});
   setNotice(`已保存计算定义：${created.name}（修订 ${created.revision}）。`);
   setSelectedId(created.id);setName('');
   setDefinitions(value=>({...value,loading:false,items:[created,...(value.items??[]).filter(item=>item.id!==created.id)]}));
  }catch(reason){setFormError(actionFailure(reason));}
  finally{setSaving(false);}
 }
 async function execute(definition:ComputeDefinitionView){
  if(!runDefinition||busyRun)return;
  setBusyRun(definition.id);setActionError('');setNotice('');
  try{
   const run=await runDefinition(definition.id,{requestId:globalThis.crypto.randomUUID()});
   const result=run.resultSnapshotId?await fetchResult(run.resultSnapshotId):{result:null};
   setSelectedId(definition.id);
   setEvidence({run,result:result.result,resultError:result.error});
   setNotice(run.status==='succeeded'?`执行完成：${dataNumber(run.resultRowCount??0)} 行结果，可复用结果快照。`:`执行未完成：${run.status}`);
   setRuns(value=>value&&value.definition.id===definition.id?{...value,items:[run,...(value.items??[]).filter(item=>item.id!==run.id)]}:value);
  }catch(reason){setActionError(boundCode(reason)||actionFailure(reason));}
  finally{setBusyRun(null);}
 }
 async function fetchResult(snapshotId:string):Promise<{result:DataColumnarQueryResult|null;error?:string}>{
  try{return {result:typeof service.queryColumnar==='function'?await service.queryColumnar(snapshotId,{page:1,pageSize:20}):null};}
  catch(reason){return {result:null,error:actionFailure(reason)};}
 }
 async function openRuns(definition:ComputeDefinitionView){
  if(!loadRuns)return;
  setSelectedId(definition.id);setRuns({definition,loading:true});setEvidence(null);
  try{const value=await loadRuns({definitionId:definition.id,limit:20});setRuns({definition,loading:false,items:value.items});}
  catch(reason){setRuns({definition,loading:false,error:readFailure(reason)});}
 }
 async function openRun(definition:ComputeDefinitionView,id:string){
  if(!loadRun)return;
  setBusyRun(id);
  try{
   const run=await loadRun(id);
   const result=run.resultSnapshotId?await fetchResult(run.resultSnapshotId):{result:null};
   setEvidence({run,result:result.result,resultError:result.error});
  }catch(reason){setActionError(actionFailure(reason));}
  finally{setBusyRun(null);}
 }
 async function toggle(definition:ComputeDefinitionView){
  if(!update)return;
  try{
   const saved=await update(definition.id,{revision:definition.revision,status:definition.status==='active'?'disabled':'active'});
   setDefinitions(value=>({...value,items:(value.items??[]).map(item=>item.id===saved.id?saved:item)}));
   setNotice(saved.status==='disabled'?'计算定义已停用。':'计算定义已启用。');
  }catch(reason){setActionError(actionFailure(reason));}
 }
 async function destroy(definition:ComputeDefinitionView){
  if(!remove||deleting)return;
  setDeleting(definition.id);setActionError('');setNotice('');
  try{
   await remove(definition.id);
   setDefinitions(value=>({...value,items:(value.items??[]).filter(item=>item.id!==definition.id)}));
   if(selectedId===definition.id){setSelectedId(null);setRuns(null);setEvidence(null);}
   setPendingDelete(null);setNotice('计算定义已删除。');
  }catch(reason){setActionError(actionFailure(reason));}
  finally{setDeleting(null);}
 }
 const refs=allRefs();
 const aggregateColumns=refs;
 const joinLeft=(index:number)=>refs.filter(entry=>entry.index<=index);
 const joinRight=(index:number)=>refs.filter(entry=>entry.index===index+1);
 const active=items.filter(item=>item.status==='active');

 return <section className="moo-dc-panel moo-data-compute" data-testid="data-compute-panel">
  <div className="moo-object-section-heading"><h2>计算定义 <span>{dataNumber(items.length)}</span></h2><span className="moo-dc-actions"><Button size="sm" variant="outline" onClick={()=>setDefinitions(value=>({...value,loading:true,error:undefined}))}>刷新</Button></span></div>
  <p className="moo-data-muted">保存的查询/等值连接只引用已有资产或数据集字段；执行时由服务端编译，不接受调用方 SQL 或表达式。每个来源最多 2 万行，结果最多 5 万行，执行结果写入列式快照并可复用。</p>
  {current?.loading&&<p role="status">正在读取计算定义…</p>}
  {current?.error&&<p role="alert" className="moo-data-error">{current.error}</p>}
  {actionError&&<p role="alert" className="moo-data-error">{actionError}</p>}
  {notice&&<p role="status" className="moo-data-muted">{notice}</p>}
  {current?.items&&items.length>0&&<ul className="moo-dc-run-list" aria-label="计算定义列表">{items.map(item=><li key={item.id}>
   <span className="moo-dc-run-title"><strong>{item.name}</strong><small>{item.definition.kind==='join'?'跨来源等值连接':'单来源查询'} · {item.definition.sources.length} 个来源 · {item.definition.fields.length} 个字段 · 修订 {item.revision} · {item.status==='active'?'启用':'已停用'}</small><small>摘要 {item.digest.slice(0,12)}… · 更新于 {dataDate(item.updatedAt)}</small></span>
   <span className="moo-dc-actions">
    {runDefinition&&<Button size="sm" variant="primary" disabled={item.status!=='active'||busyRun===item.id} aria-label={'执行计算定义 '+longId(item.id)} onClick={()=>void execute(item)}>{busyRun===item.id?'执行中…':'执行'}</Button>}
    {loadRuns&&<Button size="sm" variant="outline" aria-label={'运行记录 '+longId(item.id)} aria-pressed={selectedId===item.id} onClick={()=>void openRuns(item)}>运行记录</Button>}
    {update&&<Button size="sm" variant="ghost" aria-label={(item.status==='active'?'停用':'启用')+'计算定义 '+longId(item.id)} onClick={()=>void toggle(item)}>{item.status==='active'?'停用':'启用'}</Button>}
    {remove&&(pendingDelete===item.id?<><span className="moo-data-muted">删除定义？</span><Button size="sm" variant="primary" disabled={deleting===item.id} onClick={()=>void destroy(item)}>{deleting===item.id?'删除中…':'确认删除'}</Button><Button size="sm" variant="ghost" onClick={()=>setPendingDelete(null)}>取消</Button></>:<Button size="sm" variant="ghost" aria-label={'删除计算定义 '+longId(item.id)} onClick={()=>setPendingDelete(item.id)}>删除</Button>)}
   </span>
  </li>)}</ul>}
  {current?.items&&!items.length&&<div className="moo-dc-empty"><h3>还没有计算定义</h3><p>在下方选择来源、字段与过滤条件，保存后即可执行并复用结果。</p></div>}
  {create&&active.length===0&&items.length>0&&<p role="status">没有启用的计算定义；可先启用已有定义或新建一个。</p>}

  {create?<section className="moo-dc-panel moo-data-compute-form">
   <div className="moo-object-section-heading"><h2>新建计算定义</h2></div>
   <div className="moo-dc-filters">
    <label>名称<Input aria-label="计算定义名称" name="compute-name" value={name} onChange={event=>setName(event.target.value)} placeholder="例如：物料成本汇总"/></label>
    <label>类型<NativeSelect name="compute-kind" aria-label="计算定义类型" value={kind} onChange={event=>changeKind(event.target.value as 'query'|'join')}><option value="query">单来源查询</option><option value="join">跨来源等值连接</option></NativeSelect></label>
    <label>结果行数上限<Input aria-label="结果行数上限" name="compute-limit" value={limit} onChange={event=>setLimit(event.target.value)} inputMode="numeric"/></label>
   </div>
   <fieldset><legend>来源</legend>
    {sources.map((source,index)=><div className="moo-data-query-row" key={index}>
     <NativeSelect aria-label={`来源 ${index+1} 类型`} name={`compute-source-kind-${index}`} value={source.kind} onChange={event=>void chooseSource(index,{kind:event.target.value as ComputeSourceKind,id:''})}><option value="asset">资产</option><option value="dataset">数据集</option></NativeSelect>
     <NativeSelect aria-label={`来源 ${index+1}`} name={`compute-source-${index}`} value={source.id} onChange={event=>void chooseSource(index,{id:event.target.value})}><option value="">{source.kind==='asset'?'选择表资产':'选择数据集'}</option>{(source.kind==='asset'?assetOptions:datasetOptions).map(option=><option key={option.id} value={option.id}>{option.label}</option>)}</NativeSelect>
     {kind==='join'&&sources.length>2&&<Button size="sm" variant="ghost" onClick={removeSource}>移除来源</Button>}
    </div>)}
    {kind==='join'&&sources.length<4&&<Button size="sm" variant="outline" onClick={addSource}>添加来源</Button>}
    {Object.entries(schemas).map(([index,state])=>state.loading?<p role="status" key={index}>正在读取来源 {Number(index)+1} 的列…</p>:state.error?<p role="alert" className="moo-data-error" key={index}>{state.error}</p>:null)}
   </fieldset>
   {kind==='join'&&<fieldset><legend>等值连接</legend>
    {joins.map((join,index)=><div className="moo-data-query-row" key={index}>
     <NativeSelect aria-label={`连接 ${index+1} 左侧列`} name={`compute-join-left-${index}`} value={join.left} onChange={event=>setJoins(values=>values.map((item,position)=>position===index?{...item,left:event.target.value}:item))}><option value="">左侧列（已加入来源）</option>{joinLeft(index).map(entry=><option key={entry.ref} value={entry.ref}>{refLabel(entry)}</option>)}</NativeSelect>
     <NativeSelect aria-label={`连接 ${index+1} 右侧列`} name={`compute-join-right-${index}`} value={join.right} onChange={event=>setJoins(values=>values.map((item,position)=>position===index?{...item,right:event.target.value}:item))}><option value="">右侧列（来源 {index+2}）</option>{joinRight(index).map(entry=><option key={entry.ref} value={entry.ref}>{refLabel(entry)}</option>)}</NativeSelect>
    </div>)}
    <p className="moo-data-muted">连接从来源 1 开始依次并入，最多 4 个来源、3 个连接；两侧列类型必须一致。</p>
   </fieldset>}
   <fieldset><legend>输出字段</legend>
    {fields.map((field,index)=><div className="moo-data-query-row" key={index}>
     <NativeSelect aria-label={`输出字段 ${index+1}`} name={`compute-field-${index}`} value={field} onChange={event=>setFields(values=>values.map((item,position)=>position===index?event.target.value:item))}><option value="">选择字段</option>{refs.map(entry=><option key={entry.ref} value={entry.ref}>{refLabel(entry)}</option>)}</NativeSelect>
     {fields.length>1&&<Button size="sm" variant="ghost" onClick={()=>setFields(values=>values.filter((_,position)=>position!==index))}>移除</Button>}
    </div>)}
    {fields.length<50&&<Button size="sm" variant="outline" disabled={!refs.length} onClick={()=>setFields(values=>[...values,''])}>添加字段</Button>}
   </fieldset>
   <fieldset><legend>过滤</legend>
    {filters.map((filter,index)=><div className="moo-data-query-row" key={index}>
     <NativeSelect aria-label={`过滤列 ${index+1}`} name={`compute-filter-column-${index}`} value={filter.columnId} onChange={event=>setFilters(values=>values.map((item,position)=>position===index?{...item,columnId:event.target.value}:item))}><option value="">选择列</option>{refs.map(entry=><option key={entry.ref} value={entry.ref}>{refLabel(entry)}</option>)}</NativeSelect>
     <NativeSelect aria-label={`过滤方式 ${index+1}`} name={`compute-filter-op-${index}`} value={filter.op} onChange={event=>setFilters(values=>values.map((item,position)=>position===index?{...item,op:event.target.value as ComputeFilterOp}:item))}>{operators.map(([value,label])=><option key={value} value={value}>{label}</option>)}</NativeSelect>
     <Input aria-label={`过滤值 ${index+1}`} name={`compute-filter-value-${index}`} value={filter.value} onChange={event=>setFilters(values=>values.map((item,position)=>position===index?{...item,value:event.target.value}:item))} placeholder={filter.op==='in'?'用逗号分隔多个值':'过滤值'}/>
     <Button size="sm" variant="ghost" onClick={()=>setFilters(values=>values.filter((_,position)=>position!==index))}>移除</Button>
    </div>)}
    {filters.length<20&&<Button size="sm" variant="outline" disabled={!refs.length} onClick={()=>setFilters(values=>[...values,{columnId:'',op:'eq',value:''}])}>添加过滤</Button>}
   </fieldset>
   <fieldset><legend>排序</legend>
    {sorts.map((sort,index)=><div className="moo-data-query-row" key={index}>
     <NativeSelect aria-label={`排序列 ${index+1}`} name={`compute-sort-column-${index}`} value={sort.columnId} onChange={event=>setSorts(values=>values.map((item,position)=>position===index?{...item,columnId:event.target.value}:item))}><option value="">选择列</option>{refs.map(entry=><option key={entry.ref} value={entry.ref}>{refLabel(entry)}</option>)}</NativeSelect>
     <NativeSelect aria-label={`排序方向 ${index+1}`} name={`compute-sort-direction-${index}`} value={sort.direction} onChange={event=>setSorts(values=>values.map((item,position)=>position===index?{...item,direction:event.target.value as 'asc'|'desc'}:item))}><option value="asc">升序</option><option value="desc">降序</option></NativeSelect>
     <Button size="sm" variant="ghost" onClick={()=>setSorts(values=>values.filter((_,position)=>position!==index))}>移除</Button>
    </div>)}
    {sorts.length<5&&<Button size="sm" variant="outline" disabled={!refs.length} onClick={()=>setSorts(values=>[...values,{columnId:'',direction:'asc'}])}>添加排序</Button>}
   </fieldset>
   <fieldset><legend>聚合</legend>
    <div className="moo-data-query-row">
     <NativeSelect aria-label="聚合方式" name="compute-aggregate-type" value={aggregateType} onChange={event=>setAggregateType(event.target.value)}><option value="">不聚合</option><option value="count">计数</option><option value="sum">求和</option><option value="avg">平均</option><option value="min">最小</option><option value="max">最大</option></NativeSelect>
     {aggregateType&&aggregateType!=='count'&&<NativeSelect aria-label="聚合列" name="compute-aggregate-column" value={aggregateColumn} onChange={event=>setAggregateColumn(event.target.value)}><option value="">选择列</option>{aggregateColumns.map(entry=><option key={entry.ref} value={entry.ref}>{refLabel(entry)}</option>)}</NativeSelect>}
    </div>
    {aggregateType&&<div>
     {groupBy.map((value,index)=><div className="moo-data-query-row" key={index}>
      <NativeSelect aria-label={`分组列 ${index+1}`} name={`compute-group-${index}`} value={value} onChange={event=>setGroupBy(values=>values.map((item,position)=>position===index?event.target.value:item))}><option value="">选择分组列</option>{refs.map(entry=><option key={entry.ref} value={entry.ref}>{refLabel(entry)}</option>)}</NativeSelect>
      <Button size="sm" variant="ghost" onClick={()=>setGroupBy(values=>values.filter((_,position)=>position!==index))}>移除</Button>
     </div>)}
     {groupBy.length<10&&<Button size="sm" variant="outline" onClick={()=>setGroupBy(values=>[...values,''])}>添加分组列</Button>}
    </div>}
   </fieldset>
   {formError&&<p role="alert" className="moo-data-error">{formError}</p>}
   <div className="moo-dc-actions"><Button variant="primary" disabled={saving} onClick={()=>void save()}>{saving?'正在保存…':'保存计算定义'}</Button></div>
  </section>:<section className="moo-dc-panel"><p className="moo-data-muted">当前数据服务不支持保存计算定义。</p></section>}

  {runs&&<section className="moo-dc-panel" data-testid="data-compute-runs">
   <div className="moo-object-section-heading"><h2>运行记录 <span>{runs.definition.name}</span></h2></div>
   {runs.loading&&<p role="status">正在读取运行记录…</p>}
   {runs.error&&<p role="alert" className="moo-data-error">{runs.error}</p>}
   {runs.items&&!runs.items.length&&<p role="status">这个计算定义还没有运行记录。</p>}
   {runs.items&&runs.items.length>0&&<ul className="moo-dc-run-list">{runs.items.map(run=><li key={run.id}>
    <span className="moo-dc-run-title"><strong>{run.status==='succeeded'?'成功':run.status==='failed'?'失败':run.status==='running'?'执行中':'等待中'} · {longId(run.id)}</strong><small>修订 {run.definitionRevision} · {(run.evidence?.durationMs??0)} ms · {run.resultRowCount===null?'无结果行数':dataNumber(run.resultRowCount)+' 行'}{run.errorCode?' · '+run.errorCode:''}</small></span>
    <time>{dataDate(run.createdAt)}</time>
    <span className="moo-dc-actions"><Button size="sm" variant="outline" disabled={busyRun===run.id} aria-label={'查看运行证据 '+longId(run.id)} onClick={()=>void openRun(runs.definition,run.id)}>{busyRun===run.id?'读取中…':'查看证据'}</Button></span>
   </li>)}</ul>}
  </section>}

  {evidence&&<section className="moo-dc-panel" data-testid="data-compute-evidence">
   <div className="moo-object-section-heading"><h2>执行证据</h2><span className="moo-dc-actions"><Button size="sm" variant="ghost" onClick={()=>setEvidence(null)}>关闭</Button></span></div>
   <p className="moo-data-muted">运行 {longId(evidence.run.id)} · {evidence.run.status} · 用时 {dataNumber(evidence.run.evidence?.durationMs??0)} ms · 定义修订 {evidence.run.definitionRevision}</p>
   {evidence.run.errorCode&&<p role="alert" className="moo-data-error">错误码 {evidence.run.errorCode}：{evidence.run.evidence?.error?.message??'执行失败。'}</p>}
   {evidence.run.evidence?.sources?.length?<p className="moo-data-muted">来源：{evidence.run.evidence.sources.map(source=>`${source.kind==='asset'?'资产':'数据集'} ${source.name}（${dataNumber(source.rowCount)} 行 / ${dataNumber(source.columnCount)} 列）`).join('；')}</p>:null}
   {evidence.run.evidence?.output&&<p className="moo-data-muted">结果快照 {evidence.run.resultSnapshotId?longId(evidence.run.resultSnapshotId):'—'} · {dataNumber(evidence.run.evidence.output.rowCount)} 行 · 摘要 {evidence.run.evidence.output.sha256.slice(0,12)}…</p>}
   {evidence.resultError&&<p role="alert" className="moo-data-error">{evidence.resultError}</p>}
   {evidence.result&&<>
    {evidence.result.columns.length?<div className="moo-object-table-wrap"><table className="moo-object-table"><thead><tr>{evidence.result.columns.map(column=><th key={column.id}>{column.name||longId(column.id)}</th>)}</tr></thead><tbody>{evidence.result.rows.map(row=><tr key={row.row}>{row.values.map((value,index)=><td key={index}>{value}</td>)}</tr>)}</tbody></table></div>:<p role="status">结果没有可显示的列。</p>}
    <p className="moo-data-muted">结果共 {dataNumber(evidence.result.pagination.total)} 行；此视图显示前 {dataNumber(evidence.result.rows.length)} 行，可复用结果快照继续查询。</p>
   </>}
  </section>}
 </section>;
}
type Patch<T>={[K in keyof T]?:T[K]};
