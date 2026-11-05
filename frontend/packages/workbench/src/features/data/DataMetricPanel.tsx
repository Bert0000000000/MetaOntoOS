import React,{useEffect,useState} from 'react';
import type {
  DataService,MetricDefinition,MetricDefinitionView,MetricFilterOp,MetricGrainUnit,MetricMeasureType,
  MetricQueryResult,MetricSourceKind,MetricVersionDiff,MetricConsistencyResult,
} from '../../contracts/data.ts';
import type {DataIntegrationService} from '../../contracts/data-integration.ts';
import {useWorkbenchUI} from '../../ui/WorkbenchUI';
import {NativeSelect} from '../../ui/NativeSelect';
import {dataDate,dataNumber} from './DataAssetViews';

const operators:[MetricFilterOp,string][]=[['eq','等于'],['ne','不等于'],['contains','包含'],['gt','大于'],['gte','大于等于'],['lt','小于'],['lte','小于等于'],['in','属于集合']];
const measureTypes:[MetricMeasureType,string][]=[['count','计数'],['sum','求和'],['avg','平均'],['min','最小'],['max','最大']];
const grainUnits:[MetricGrainUnit,string][]=[['day','按日'],['week','按周'],['month','按月']];
const shortId=(id:string)=>id.length>8?id.slice(0,8)+'…':id;
const columnName=(columns:{id:string;name:string}[],id:string)=>columns.find(column=>column.id===id)?.name||shortId(id);
const readFailure=(reason:unknown):string=>{
 const failure=reason as {status?:number}|null;
 if(failure?.status===401)return '登录状态已失效，请重新登录后再读取指标定义。';
 if(failure?.status===403)return '当前账号没有读取指标定义的权限。';
 return reason instanceof Error?reason.message:'指标定义读取失败。';
};
const actionFailure=(reason:unknown):string=>{
 const failure=reason as {status?:number;code?:string}|null;
 if(failure?.status===401)return '登录状态已失效，请重新登录后再执行指标操作。';
 if(failure?.status===403)return '当前账号没有执行此指标操作的权限。';
 if(failure?.code==='METRIC_DEFINITION_DISABLED')return '指标定义已停用，不能查询；可先启用或查看历史版本。';
 if(failure?.code==='METRIC_UNDECLARED_COLUMN')return '只能过滤指标已声明的维度或度量列。';
 if(failure?.code==='METRIC_TYPE_MISMATCH')return '过滤值与列类型不匹配，请核对。';
 return reason instanceof Error?reason.message:'指标操作失败。';
};

type Option={id:string;label:string};
type DraftMeasure={id:string;name:string;type:MetricMeasureType;columnId:string};
type DraftDimension={id:string;name:string;columnId:string};
type DraftFilter={columnId:string;op:MetricFilterOp;value:string};
type FormState={name:string;sourceKind:MetricSourceKind;sourceId:string;measures:DraftMeasure[];dimensions:DraftDimension[];filters:DraftFilter[];grainEnabled:boolean;grainColumn:string;grainUnit:MetricGrainUnit};
const emptyForm=():FormState=>({name:'',sourceKind:'asset',sourceId:'',measures:[{id:'m1',name:'',type:'count',columnId:''}],dimensions:[],filters:[],grainEnabled:false,grainColumn:'',grainUnit:'day'});

/** Versioned metric definitions: declared measures/dimensions only, server-compiled queries, diffs and consistency. */
export function DataMetricPanel({service,integration}:{service:DataService;integration?:DataIntegrationService}){
 const {Button,Input}=useWorkbenchUI();
 const [list,setList]=useState<{owner:DataService;loading:boolean;items?:MetricDefinitionView[];error?:string}>({owner:service,loading:true});
 const [assetOptions,setAssetOptions]=useState<Option[]>([]),[datasetOptions,setDatasetOptions]=useState<Option[]>([]);
 const [columns,setColumns]=useState<{id:string;name:string}[]>([]),[sourceLoading,setSourceLoading]=useState(false),[sourceError,setSourceError]=useState('');
 const [form,setForm]=useState<FormState>(emptyForm());
 const [editing,setEditing]=useState<{id:string;revision:number}|null>(null);
 const [saving,setSaving]=useState(false),[formError,setFormError]=useState(''),[notice,setNotice]=useState(''),[actionError,setActionError]=useState('');
 const [selected,setSelected]=useState<{owner:DataService;view:MetricDefinitionView;recentVersions:{revision:number;digest:string;createdBy:string;createdAt:string}[]}|null>(null);
 const [versions,setVersions]=useState<{loading:boolean;items?:{revision:number;digest:string;createdBy:string;createdAt:string}[];error?:string}>({loading:false});
 const [diff,setDiff]=useState<{from:number;to:number;loading:boolean;value?:MetricVersionDiff;error?:string}|null>(null);
 const [queryRevision,setQueryRevision]=useState(''),[queryFilters,setQueryFilters]=useState<DraftFilter[]>([]),[groupBy,setGroupBy]=useState<string[]>([]),[queryLimit,setQueryLimit]=useState('1000');
 const [query,setQuery]=useState<{owner:DataService;id:string;loading:boolean;value?:MetricQueryResult;error?:string}|null>(null);
 const [consistency,setConsistency]=useState<{owner:DataService;id:string;loading:boolean;value?:MetricConsistencyResult;error?:string}|null>(null);
 const [aRevision,setARevision]=useState(''),[bRevision,setBRevision]=useState('');

 const create=service.createMetricDefinition?.bind(service),update=service.updateMetricDefinition?.bind(service);
 const queryMetric=service.queryMetric?.bind(service),loadVersions=service.metricVersions?.bind(service),diffVersions=service.diffMetricVersions?.bind(service);
 const checkConsistency=service.checkMetricConsistency?.bind(service);
 const current=list.owner===service?list:null,items=current?.items??[];
 const selectedView=selected?.owner===service?selected.view:null;

 useEffect(()=>{
  if(typeof service.metricDefinitions!=='function'){setList({owner:service,loading:false,error:'当前数据服务不支持指标定义。'});return;}
  const abort=new AbortController();let active=true;
  setList(value=>value.owner===service?{...value,loading:true,error:undefined}:{owner:service,loading:true});
  void(async()=>{
   try{const value=await service.metricDefinitions!(abort.signal);if(active)setList({owner:service,loading:false,items:value.items});}
   catch(reason){if(active&&(reason as {name?:string})?.name!=='AbortError')setList({owner:service,loading:false,error:readFailure(reason)});}
  })();
  return()=>{active=false;abort.abort();};
 },[service]);

 useEffect(()=>{
  const abort=new AbortController();let active=true;
  void(async()=>{
   try{
    if(typeof service.list==='function'){const catalog=await service.list({page:1,pageSize:50,kind:'table'},abort.signal);if(active)setAssetOptions(catalog.items.map(item=>({id:item.id,label:item.name||shortId(item.id)})));}
   }catch{/* Options are conveniences; selection remains explicit. */}
   try{
    if(integration?.datasets){const value=await integration.datasets(abort.signal);if(active)setDatasetOptions(value.items.filter(item=>item.status==='active').map(item=>({id:item.id,label:item.name||shortId(item.id)})));}
   }catch{/* No pseudo-source is invented. */}
  })();
  return()=>{active=false;abort.abort();};
 },[service,integration]);

 async function loadColumns(kind:MetricSourceKind,id:string){
  setColumns([]);setSourceError('');
  if(!id)return;
  setSourceLoading(true);
  try{
   if(kind==='asset'){
    if(typeof service.get!=='function')throw new Error('资产服务未接入当前工作区。');
    setColumns((await service.get(id)).columns);
   }else{
    if(!integration?.getDataset)throw new Error('数据接入服务未接入当前工作区，不能读取数据集列。');
    setColumns((await integration.getDataset(id)).columns);
   }
  }catch(reason){setSourceError(actionFailure(reason));}
  finally{setSourceLoading(false);}
 }
 function patch(next:Partial<FormState>){setForm(value=>({...value,...next}));}
 async function chooseSource(kind:MetricSourceKind,id:string){patch({sourceKind:kind,sourceId:id});await loadColumns(kind,id);}

 function resetForm(){setForm(emptyForm());setEditing(null);setColumns([]);setSourceError('');setFormError('');}
 function edit(view:MetricDefinitionView){
  const definition=view.definition;
  setEditing({id:view.id,revision:view.revision});
  setForm({
   name:view.name,sourceKind:definition.source.kind,sourceId:definition.source.id,
   measures:definition.measures.map(measure=>({id:measure.id,name:measure.name,type:measure.type,columnId:measure.columnId??''})),
   dimensions:definition.dimensions.map(dimension=>({id:dimension.id,name:dimension.name,columnId:dimension.columnId})),
   filters:definition.filters.map(filter=>({columnId:filter.columnId,op:filter.op,value:Array.isArray(filter.value)?filter.value.join(','):String(filter.value)})),
   grainEnabled:Boolean(definition.grain),grainColumn:definition.grain?.columnId??'',grainUnit:definition.grain?.unit??'day',
  });
  setFormError('');setNotice('');
  void loadColumns(definition.source.kind,definition.source.id);
 }
 function buildDefinition():MetricDefinition{
  return {
   source:{kind:form.sourceKind,id:form.sourceId},
   measures:form.measures.filter(measure=>measure.id&&measure.name.trim()).map(measure=>({id:measure.id.trim(),name:measure.name.trim(),type:measure.type,...(measure.type==='count'?{}:{columnId:measure.columnId})})),
   dimensions:form.dimensions.filter(dimension=>dimension.id&&dimension.name.trim()&&dimension.columnId).map(dimension=>({id:dimension.id.trim(),name:dimension.name.trim(),columnId:dimension.columnId})),
   filters:form.filters.filter(filter=>filter.columnId&&(filter.op==='in'?filter.value.trim():filter.value!=='')).map(filter=>({columnId:filter.columnId,op:filter.op,value:filter.op==='in'?filter.value.split(',').map(value=>value.trim()).filter(Boolean):filter.value})),
   ...(form.grainEnabled?{grain:{columnId:form.grainColumn,unit:form.grainUnit}}:{}),
  };
 }
 function validateForm():string{
  if(!form.name.trim())return '请填写指标定义名称。';
  if(!form.sourceId)return '请选择指标来源。';
  if(!form.measures.filter(measure=>measure.id&&measure.name.trim()).length)return '至少需要一个有标识和名称的度量。';
  if(form.measures.some(measure=>measure.type!=='count'&&!measure.columnId))return '求和/平均/最小/最大度量需要选择列。';
  if(form.dimensions.some(dimension=>!dimension.id||!dimension.name.trim()||!dimension.columnId))return '维度需要填写标识、名称并选择列。';
  if(form.grainEnabled&&!form.grainColumn)return '启用时间粒度后需要选择时间列。';
  return '';
 }
 async function save(){
  if(saving)return;
  const failure=validateForm();if(failure){setFormError(failure);return;}
  const definition=buildDefinition();
  setSaving(true);setFormError('');setActionError('');setNotice('');
  try{
   if(editing&&update){
    const saved=await update(editing.id,{revision:editing.revision,name:form.name.trim(),definition});
    setList(value=>({...value,items:(value.items??[]).map(item=>item.id===saved.id?saved:item)}));
    setSelected(value=>value&&value.view.id===saved.id?{...value,view:saved}:value);
    setNotice(`已保存指标定义：${saved.name}（修订 ${saved.revision}）。`);
    resetForm();
   }else if(create){
    const created=await create({name:form.name.trim(),definition});
    setList(value=>({...value,items:[created,...(value.items??[]).filter(item=>item.id!==created.id)]}));
    setNotice(`已创建指标定义：${created.name}（修订 ${created.revision}）。`);
    resetForm();
   }
  }catch(reason){setFormError(actionFailure(reason));}
  finally{setSaving(false);}
 }
 async function open(view:MetricDefinitionView){
  setSelected({owner:service,view,recentVersions:[]});setVersions({loading:true});setDiff(null);setQuery(null);setConsistency(null);
  setQueryRevision('');setQueryFilters([]);setGroupBy([]);
  try{
   const value=typeof service.metricDefinition==='function'?await service.metricDefinition(view.id):null;
   if(value)setSelected({owner:service,view,recentVersions:value.recentVersions});
  }catch(reason){
   if(service.metricVersions)try{const value=await service.metricVersions(view.id);setSelected({owner:service,view,recentVersions:value.items});}catch{setVersions({loading:false,error:readFailure(reason)});}
   else setVersions({loading:false,error:readFailure(reason)});
  }
  if(loadVersions){
   try{const value=await loadVersions(view.id);setVersions({loading:false,items:value.items});}
   catch(reason){setVersions({loading:false,error:readFailure(reason)});}
  }else setVersions({loading:false,error:'当前数据服务不支持指标版本历史。'});
 }
 async function runQuery(){
  if(!queryMetric||!selectedView)return;
  setQuery({owner:service,id:selectedView.id,loading:true});
  try{
   const value=await queryMetric(selectedView.id,{
    ...(queryRevision?{revision:Number(queryRevision)}:{}),
    ...(queryFilters.filter(filter=>filter.columnId).length?{filters:queryFilters.filter(filter=>filter.columnId).map(filter=>({columnId:filter.columnId,op:filter.op,value:filter.op==='in'?filter.value.split(',').map(item=>item.trim()).filter(Boolean):filter.value}))}:{}),
    ...(groupBy.length?{groupBy}:{}),limit:Number(queryLimit),
   });
   setQuery({owner:service,id:selectedView.id,loading:false,value});
  }catch(reason){setQuery({owner:service,id:selectedView.id,loading:false,error:actionFailure(reason)});}
 }
 async function runDiff(){
  if(!diffVersions||!selectedView||!aRevision||!bRevision)return;
  setDiff({from:Number(aRevision),to:Number(bRevision),loading:true});
  try{const value=await diffVersions(selectedView.id,Number(aRevision),Number(bRevision));setDiff({from:Number(aRevision),to:Number(bRevision),loading:false,value});}
  catch(reason){setDiff({from:Number(aRevision),to:Number(bRevision),loading:false,error:actionFailure(reason)});}
 }
 async function runConsistency(){
  if(!checkConsistency||!selectedView||!aRevision||!bRevision)return;
  setConsistency({owner:service,id:selectedView.id,loading:true});
  try{
   const value=await checkConsistency(selectedView.id,{
    a:Number(aRevision),b:Number(bRevision),
    ...(queryFilters.filter(filter=>filter.columnId).length?{filters:queryFilters.filter(filter=>filter.columnId).map(filter=>({columnId:filter.columnId,op:filter.op,value:filter.op==='in'?filter.value.split(',').map(item=>item.trim()).filter(Boolean):filter.value}))}:{}),
    ...(groupBy.length?{groupBy}:{}),limit:Number(queryLimit),
   });
   setConsistency({owner:service,id:selectedView.id,loading:false,value});
  }catch(reason){setConsistency({owner:service,id:selectedView.id,loading:false,error:actionFailure(reason)});}
 }
 async function toggle(view:MetricDefinitionView){if(!update)return;try{const saved=await update(view.id,{revision:view.revision,status:view.status==='active'?'disabled':'active'});setList(value=>({...value,items:(value.items??[]).map(item=>item.id===saved.id?saved:item)}));setSelected(value=>value&&value.view.id===saved.id?{...value,view:saved}:value);setNotice(saved.status==='disabled'?'指标定义已停用，查询会被拒绝，历史仍可读。':'指标定义已启用。');}catch(reason){setActionError(actionFailure(reason));}}

 const activeDefinition=selectedView?.definition;
 const allColumns=columns.filter(column=>column.id);
 const queryColumns=activeDefinition?Array.from(new Set([
  ...activeDefinition.dimensions.map(dimension=>dimension.columnId),
  ...activeDefinition.measures.map(measure=>measure.columnId).filter((id):id is string=>Boolean(id)),
  ...(activeDefinition.grain?[activeDefinition.grain.columnId]:[]),
 ])):[];
 const groupOptions=activeDefinition?[...activeDefinition.dimensions.map(dimension=>({id:dimension.id,label:dimension.name})),...(activeDefinition.grain?[{id:'time',label:'时间（'+activeDefinition.grain.unit+'）'}]:[])]:[];
 const versionOptions=selected?.owner===service?selected.recentVersions:[];
 const measureName=(id:string)=>activeDefinition?.measures.find(measure=>measure.id===id)?.name||id;

 function measureRow(measure:DraftMeasure,index:number){
  return <div className="moo-data-query-row" key={index}>
   <Input aria-label={`度量标识 ${index+1}`} name={`metric-measure-id-${index}`} value={measure.id} onChange={event=>setForm(value=>({...value,measures:value.measures.map((item,position)=>position===index?{...item,id:event.target.value}:item)}))} placeholder="m1"/>
   <Input aria-label={`度量名称 ${index+1}`} name={`metric-measure-name-${index}`} value={measure.name} onChange={event=>setForm(value=>({...value,measures:value.measures.map((item,position)=>position===index?{...item,name:event.target.value}:item)}))} placeholder="例如：金额合计"/>
   <NativeSelect aria-label={`度量方式 ${index+1}`} name={`metric-measure-type-${index}`} value={measure.type} onChange={event=>setForm(value=>({...value,measures:value.measures.map((item,position)=>position===index?{...item,type:event.target.value as MetricMeasureType,columnId:event.target.value==='count'?'':item.columnId}:item)}))}>{measureTypes.map(([value,label])=><option key={value} value={value}>{label}</option>)}</NativeSelect>
   {measure.type!=='count'&&<NativeSelect aria-label={`度量列 ${index+1}`} name={`metric-measure-column-${index}`} value={measure.columnId} onChange={event=>setForm(value=>({...value,measures:value.measures.map((item,position)=>position===index?{...item,columnId:event.target.value}:item)}))}><option value="">选择列</option>{allColumns.map(column=><option key={column.id} value={column.id}>{column.name||shortId(column.id)}</option>)}</NativeSelect>}
   {form.measures.length>1&&<Button size="sm" variant="ghost" onClick={()=>setForm(value=>({...value,measures:value.measures.filter((_,position)=>position!==index)}))}>移除</Button>}
  </div>;
 }
 function dimensionRow(dimension:DraftDimension,index:number){
  return <div className="moo-data-query-row" key={index}>
   <Input aria-label={`维度标识 ${index+1}`} name={`metric-dimension-id-${index}`} value={dimension.id} onChange={event=>setForm(value=>({...value,dimensions:value.dimensions.map((item,position)=>position===index?{...item,id:event.target.value}:item)}))} placeholder="d1"/>
   <Input aria-label={`维度名称 ${index+1}`} name={`metric-dimension-name-${index}`} value={dimension.name} onChange={event=>setForm(value=>({...value,dimensions:value.dimensions.map((item,position)=>position===index?{...item,name:event.target.value}:item)}))} placeholder="例如：客户"/>
   <NativeSelect aria-label={`维度列 ${index+1}`} name={`metric-dimension-column-${index}`} value={dimension.columnId} onChange={event=>setForm(value=>({...value,dimensions:value.dimensions.map((item,position)=>position===index?{...item,columnId:event.target.value}:item)}))}><option value="">选择列</option>{allColumns.map(column=><option key={column.id} value={column.id}>{column.name||shortId(column.id)}</option>)}</NativeSelect>
   <Button size="sm" variant="ghost" onClick={()=>setForm(value=>({...value,dimensions:value.dimensions.filter((_,position)=>position!==index)}))}>移除</Button>
  </div>;
 }
 function filterRow(filter:DraftFilter,index:number,base:'metric'|'query'){
  const choices=(base==='metric'?allColumns.map(column=>column.id):queryColumns).map(id=>({id,label:columnName(columns,id)}));
  const setter=base==='metric'?((next:DraftFilter[])=>setForm(value=>({...value,filters:next}))):setQueryFilters;
  const values=base==='metric'?form.filters:queryFilters;
  return <div className="moo-data-query-row" key={index}>
   <NativeSelect aria-label={`${base==='metric'?'定义':'查询'}过滤列 ${index+1}`} name={`${base}-metric-filter-column-${index}`} value={filter.columnId} onChange={event=>setter(values.map((item,position)=>position===index?{...item,columnId:event.target.value}:item))}><option value="">选择列</option>{choices.map(choice=><option key={choice.id} value={choice.id}>{choice.label}</option>)}</NativeSelect>
   <NativeSelect aria-label={`${base==='metric'?'定义':'查询'}过滤方式 ${index+1}`} name={`${base}-metric-filter-op-${index}`} value={filter.op} onChange={event=>setter(values.map((item,position)=>position===index?{...item,op:event.target.value as MetricFilterOp}:item))}>{operators.map(([value,label])=><option key={value} value={value}>{label}</option>)}</NativeSelect>
   <Input aria-label={`${base==='metric'?'定义':'查询'}过滤值 ${index+1}`} name={`${base}-metric-filter-value-${index}`} value={filter.value} onChange={event=>setter(values.map((item,position)=>position===index?{...item,value:event.target.value}:item))} placeholder={filter.op==='in'?'用逗号分隔多个值':'过滤值'}/>
   <Button size="sm" variant="ghost" onClick={()=>setter(values.filter((_,position)=>position!==index))}>移除</Button>
  </div>;
 }

 return <section className="moo-dc-panel moo-data-metrics" data-testid="data-metric-panel">
  <div className="moo-object-section-heading"><h2>指标定义 <span>{dataNumber(items.length)}</span></h2><span className="moo-dc-actions"><Button size="sm" variant="outline" onClick={()=>setList(value=>({...value,loading:true,error:undefined}))}>刷新</Button></span></div>
  <p className="moo-data-muted">指标只声明来源、度量、维度、过滤与可选时间粒度；查询由服务端按当前来源结构与字段掩码编译，调用方不能提交 SQL 或表达式，也只能过滤已声明列。</p>
  {current?.loading&&<p role="status">正在读取指标定义…</p>}
  {current?.error&&<p role="alert" className="moo-data-error">{current.error}</p>}
  {actionError&&<p role="alert" className="moo-data-error">{actionError}</p>}
  {notice&&<p role="status" className="moo-data-muted">{notice}</p>}
  {current?.items&&items.length>0&&<ul className="moo-dc-run-list" aria-label="指标定义列表">{items.map(item=><li key={item.id}>
   <span className="moo-dc-run-title"><strong>{item.name}</strong><small>{item.definition.measures.length} 个度量 · {item.definition.dimensions.length} 个维度 · {item.definition.filters.length} 个过滤 · 修订 {item.revision} · {item.status==='active'?'启用':'已停用'}</small><small>摘要 {item.digest.slice(0,12)}… · 更新于 {dataDate(item.updatedAt)}</small></span>
   <span className="moo-dc-actions">
    <Button size="sm" variant={selectedView?.id===item.id?'primary':'outline'} aria-label={'查看指标定义 '+shortId(item.id)} aria-pressed={selectedView?.id===item.id} onClick={()=>void open(item)}>查询与版本</Button>
    {update&&<Button size="sm" variant="ghost" aria-label={'编辑指标定义 '+shortId(item.id)} onClick={()=>edit(item)}>编辑</Button>}
    {update&&<Button size="sm" variant="ghost" aria-label={(item.status==='active'?'停用':'启用')+'指标定义 '+shortId(item.id)} onClick={()=>void toggle(item)}>{item.status==='active'?'停用':'启用'}</Button>}
   </span>
  </li>)}</ul>}
  {current?.items&&!items.length&&<div className="moo-dc-empty"><h3>还没有指标定义</h3><p>在下方声明来源、度量与维度，保存后可按版本查询并做口径对比。</p></div>}

  {create?<section className="moo-dc-panel moo-data-metrics-form" data-testid="data-metric-form">
   <div className="moo-object-section-heading"><h2>{editing?'编辑指标定义':'新建指标定义'}</h2>{editing&&<span className="moo-dc-actions"><Button size="sm" variant="ghost" onClick={resetForm}>取消编辑</Button></span>}</div>
   <div className="moo-dc-filters">
    <label>名称<Input aria-label="指标定义名称" name="metric-name" value={form.name} onChange={event=>patch({name:event.target.value})} placeholder="例如：订单金额指标"/></label>
    <label>来源类型<NativeSelect aria-label="指标来源类型" name="metric-source-kind" value={form.sourceKind} onChange={event=>void chooseSource(event.target.value as MetricSourceKind,'')}><option value="asset">资产</option><option value="dataset">数据集</option></NativeSelect></label>
    <label>来源<NativeSelect aria-label="指标来源" name="metric-source" value={form.sourceId} onChange={event=>void chooseSource(form.sourceKind,event.target.value)}><option value="">{form.sourceKind==='asset'?'选择表资产':'选择数据集'}</option>{(form.sourceKind==='asset'?assetOptions:datasetOptions).map(option=><option key={option.id} value={option.id}>{option.label}</option>)}</NativeSelect></label>
   </div>
   {sourceLoading&&<p role="status">正在读取来源列…</p>}
   {sourceError&&<p role="alert" className="moo-data-error">{sourceError}</p>}
   <fieldset><legend>度量（1–10）</legend>
    {form.measures.map(measureRow)}
    {form.measures.length<10&&<Button size="sm" variant="outline" disabled={!allColumns.length} onClick={()=>patch({measures:[...form.measures,{id:'m'+(form.measures.length+1),name:'',type:'count',columnId:''}]})}>添加度量</Button>}
   </fieldset>
   <fieldset><legend>维度（0–20）</legend>
    {form.dimensions.map(dimensionRow)}
    {form.dimensions.length<20&&<Button size="sm" variant="outline" disabled={!allColumns.length} onClick={()=>patch({dimensions:[...form.dimensions,{id:'d'+(form.dimensions.length+1),name:'',columnId:''}]})}>添加维度</Button>}
   </fieldset>
   <fieldset><legend>基础过滤（0–20）</legend>
    {form.filters.map((filter,index)=>filterRow(filter,index,'metric'))}
    {form.filters.length<20&&<Button size="sm" variant="outline" disabled={!allColumns.length} onClick={()=>patch({filters:[...form.filters,{columnId:'',op:'eq',value:''}]})}>添加过滤</Button>}
   </fieldset>
   <fieldset><legend>时间粒度</legend>
    <div className="moo-data-query-row">
     <label><input type="checkbox" aria-label="启用时间粒度" checked={form.grainEnabled} onChange={event=>patch({grainEnabled:event.target.checked})}/> 启用</label>
     {form.grainEnabled&&<NativeSelect aria-label="时间粒度列" name="metric-grain-column" value={form.grainColumn} onChange={event=>patch({grainColumn:event.target.value})}><option value="">选择时间列</option>{allColumns.map(column=><option key={column.id} value={column.id}>{column.name||shortId(column.id)}</option>)}</NativeSelect>}
     {form.grainEnabled&&<NativeSelect aria-label="时间粒度单位" name="metric-grain-unit" value={form.grainUnit} onChange={event=>patch({grainUnit:event.target.value as MetricGrainUnit})}>{grainUnits.map(([value,label])=><option key={value} value={value}>{label}</option>)}</NativeSelect>}
    </div>
   </fieldset>
   {formError&&<p role="alert" className="moo-data-error">{formError}</p>}
   <div className="moo-dc-actions"><Button variant="primary" disabled={saving} onClick={()=>void save()}>{saving?'正在保存…':editing?'保存新修订':'保存指标定义'}</Button></div>
  </section>:<section className="moo-dc-panel"><p className="moo-data-muted">当前数据服务不支持指标定义。</p></section>}

  {selectedView&&<section className="moo-dc-panel" data-testid="data-metric-detail">
   <div className="moo-object-section-heading"><h2>{selectedView.name} <span>修订 {selectedView.revision} · {selectedView.status==='active'?'启用':'已停用'}</span></h2></div>
   <p className="moo-data-muted">来源 {selectedView.definition.source.kind==='asset'?'资产':'数据集'} · {shortId(selectedView.definition.source.id)} · 摘要 {selectedView.digest.slice(0,12)}…</p>
   {versions.loading&&<p role="status">正在读取版本历史…</p>}
   {versions.error&&<p role="alert" className="moo-data-error">{versions.error}</p>}
   {versions.items&&<p className="moo-data-muted">版本：{(versions.items).map(version=>'r'+version.revision).join('、')}</p>}
   <div className="moo-dc-filters">
    <label>对比起始版本<NativeSelect aria-label="指标对比起始版本" name="metric-diff-from" value={aRevision} onChange={event=>setARevision(event.target.value)}><option value="">选择版本</option>{versionOptions.map(version=><option key={version.revision} value={String(version.revision)}>r{version.revision}</option>)}</NativeSelect></label>
    <label>对比目标版本<NativeSelect aria-label="指标对比目标版本" name="metric-diff-to" value={bRevision} onChange={event=>setBRevision(event.target.value)}><option value="">选择版本</option>{versionOptions.map(version=><option key={version.revision} value={String(version.revision)}>r{version.revision}</option>)}</NativeSelect></label>
    {diffVersions&&<Button size="sm" variant="outline" disabled={!aRevision||!bRevision||diff?.loading} onClick={()=>void runDiff()}>{diff?.loading?'对比中…':'口径版本对比'}</Button>}
    {checkConsistency&&<Button size="sm" variant="outline" disabled={!aRevision||!bRevision||consistency?.loading||selectedView.status!=='active'} onClick={()=>void runConsistency()}>{consistency?.loading?'核对中…':'一致性对比'}</Button>}
   </div>
   {diff?.error&&<p role="alert" className="moo-data-error">{diff.error}</p>}
   {diff?.value&&<div data-testid="data-metric-diff">
    <p className="moo-data-muted">r{diff.value.from} → r{diff.value.to}：{diff.value.summary.breaking} 项破坏性变更、{diff.value.summary.compatible} 项兼容变更。</p>
    {diff.value.changes.length?<ul className="moo-dc-run-list">{diff.value.changes.map((change,index)=><li key={index}>
     <span className="moo-dc-run-title"><strong>{change.kind==='measure'?'度量':change.kind==='dimension'?'维度':change.kind==='filter'?'过滤':change.kind==='grain'?'时间粒度':'来源'} · {change.change==='added'?'新增':change.change==='removed'?'删除':'修改'} {change.id?`(${change.id})`:''}</strong><small>{change.details}</small></span>
     <span className={`moo-dc-tag ${change.classification==='BREAKING'?'moo-dc-tag--danger':''}`}>{change.classification}</span>
    </li>)}</ul>:<p role="status">两个版本的指标口径一致，没有定义差异。</p>}
   </div>}
   {consistency?.error&&<p role="alert" className="moo-data-error">{consistency.error}</p>}
   {consistency?.value&&<div data-testid="data-metric-consistency">
    <p role="status" className={consistency.value.consistent?'moo-data-muted':'moo-data-error'}>{consistency.value.consistent?'一致：两个版本在同一输入下返回相同的维度集合与度量值。':'不一致：两个版本在同一输入下存在差异，差异如下。'}</p>
    <p className="moo-data-muted">r{consistency.value.a.revision}：{dataNumber(consistency.value.a.rowCount)} 行 / {dataNumber(consistency.value.a.groupCount)} 组 · r{consistency.value.b.revision}：{dataNumber(consistency.value.b.rowCount)} 行 / {dataNumber(consistency.value.b.groupCount)} 组</p>
    {!consistency.value.consistent&&<>
     {consistency.value.differences.onlyInA.length>0&&<p className="moo-data-muted">仅起始版本有：{consistency.value.differences.onlyInA.join('；')}</p>}
     {consistency.value.differences.onlyInB.length>0&&<p className="moo-data-muted">仅目标版本有：{consistency.value.differences.onlyInB.join('；')}</p>}
     {Object.keys(consistency.value.differences.totals).length>0&&<p className="moo-data-muted">合计差异：{Object.entries(consistency.value.differences.totals).map(([id,diff])=>`${measureName(id)} ${diff.a??'—'} → ${diff.b??'—'}`).join('；')}</p>}
     {consistency.value.differences.rows.length>0&&<div className="moo-object-table-wrap"><table className="moo-object-table"><thead><tr><th>分组</th><th>度量</th><th>起始</th><th>目标</th></tr></thead><tbody>{consistency.value.differences.rows.slice(0,20).map((row,index)=><tr key={index}><td>{row.group}</td><td>{Object.keys(row.measures).map(measureName).join('、')}</td><td>{Object.values(row.measures).map(value=>value.a??'—').join('、')}</td><td>{Object.values(row.measures).map(value=>value.b??'—').join('、')}</td></tr>)}</tbody></table></div>}
    </>}
   </div>}

   {queryMetric&&<section className="moo-dc-panel moo-data-metrics-query">
    <div className="moo-object-section-heading"><h3>按版本查询</h3></div>
    <div className="moo-dc-filters">
     <label>版本<NativeSelect aria-label="指标查询版本" name="metric-query-revision" value={queryRevision} onChange={event=>setQueryRevision(event.target.value)}><option value="">当前版本</option>{versionOptions.map(version=><option key={version.revision} value={String(version.revision)}>r{version.revision}</option>)}</NativeSelect></label>
     <label>行数上限<Input aria-label="指标查询行数上限" name="metric-query-limit" value={queryLimit} onChange={event=>setQueryLimit(event.target.value)} inputMode="numeric"/></label>
    </div>
    <fieldset><legend>分组维度</legend>
     <div className="moo-dc-filters">{groupOptions.map(option=><label key={option.id}><input type="checkbox" aria-label={'分组 '+option.id} checked={groupBy.includes(option.id)} onChange={event=>setGroupBy(values=>event.target.checked?[...values,option.id]:values.filter(value=>value!==option.id))}/> {option.label}</label>)}{!groupOptions.length&&<span className="moo-data-muted">定义没有维度；查询返回合计。</span>}</div>
    </fieldset>
    <fieldset><legend>查询过滤（只能选择已声明列）</legend>
     {queryFilters.map((filter,index)=>filterRow(filter,index,'query'))}
     {queryFilters.length<20&&<Button size="sm" variant="outline" disabled={!queryColumns.length} onClick={()=>setQueryFilters(values=>[...values,{columnId:'',op:'eq',value:''}])}>添加查询过滤</Button>}
    </fieldset>
    <div className="moo-dc-actions"><Button variant="primary" disabled={query?.loading||selectedView.status!=='active'} onClick={()=>void runQuery()}>{query?.loading?'正在计算…':'执行指标查询'}</Button></div>
    {selectedView.status!=='active'&&<p role="status">指标定义已停用，不能查询；历史版本与口径对比仍可读取。</p>}
    {query?.error&&<p role="alert" className="moo-data-error">{query.error}</p>}
    {query?.value&&<div data-testid="data-metric-query">
     <p className="moo-data-muted">来源 {dataNumber(query.value.evidence.rowCount)} 行，命中 {dataNumber(query.value.evidence.matchedRowCount)} 行，{dataNumber(query.value.evidence.groupCount)} 组{query.value.evidence.truncated?'（结果超过上限，仅显示前 '+query.value.rows.length+' 组）':''}。</p>
     {query.value.rows.length?<div className="moo-object-table-wrap"><table className="moo-object-table"><thead><tr>{groupBy.map(id=><th key={id}>{id==='time'?'时间':groupOptions.find(option=>option.id===id)?.label||id}</th>)}{selectedView.definition.measures.map(measure=><th key={measure.id}>{measure.name}</th>)}</tr></thead><tbody>{query.value.rows.map((row,index)=><tr key={index}>{groupBy.map(id=><td key={id}>{row.dimensions[id]||'—'}</td>)}{selectedView.definition.measures.map(measure=><td key={measure.id}>{row.measures[measure.id]??'—'}</td>)}</tr>)}</tbody></table></div>:<p role="status">没有匹配的行。</p>}
     <p className="moo-data-muted">合计：{selectedView.definition.measures.map(measure=>`${measure.name}=${query.value!.totals.measures[measure.id]??'—'}`).join('；')} · 命中 {dataNumber(query.value.totals.rowCount)} 行</p>
     <p className="moo-data-muted">证据：修订 r{query.value.evidence.definitionRevision} · 定义摘要 {query.value.evidence.digest.slice(0,12)}… · 来源摘要 {query.value.evidence.sourceDigest.slice(0,12)}… · {dataDate(query.value.evidence.generatedAt)}</p>
    </div>}
   </section>}
  </section>}
 </section>;
}
