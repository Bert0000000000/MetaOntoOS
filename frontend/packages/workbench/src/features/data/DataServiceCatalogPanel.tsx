import React,{useEffect,useRef,useState} from 'react';
import type {
  DataService,DataServiceConsumer,DataServiceDefinition,DataServiceFilterOp,DataServiceInvocation,
  DataServiceInvokeResult,DataServiceSourceKind,DataServiceStatus,DataServiceView,ComputeDefinitionView,MetricDefinitionView,
} from '../../contracts/data.ts';
import type {DataIntegrationService} from '../../contracts/data-integration.ts';
import type {SemanticCatalog,SemanticDataService} from '../../contracts/semantic-data.ts';
import {useWorkbenchUI} from '../../ui/WorkbenchUI';
import {NativeSelect} from '../../ui/NativeSelect';
import {dataDate,dataNumber} from './DataAssetViews';

const sourceNames:Record<DataServiceSourceKind,string>={asset:'资产',dataset:'数据集',metric:'指标',compute:'计算定义',semantic:'语义对象'};
const statusNames:Record<DataServiceStatus,string>={draft:'草稿',published:'已发布',retired:'已停用'};
const operators:[DataServiceFilterOp,string][]=[['eq','等于'],['ne','不等于'],['contains','包含'],['gt','大于'],['gte','大于等于'],['lt','小于'],['lte','小于等于'],['in','属于集合']];
const PAGE=10;
/**
 * A bounded source scan reports `complete:false` with `total` as a lower bound. Printing
 * "共 N 行" over that number would present a partial result as the whole result (#85).
 */
function invokeCompleteness(result:DataServiceInvokeResult):{partial:boolean;scanned:number|null}{
 const pagination=result.pagination;
 const partial=result.complete===false||pagination?.complete===false;
 const scanned=typeof pagination?.scanned==='number'?pagination.scanned:null;
 return {partial,scanned};
}
const shortId=(id:string)=>id.length>8?id.slice(0,8)+'…':id;
type Option={id:string;label:string};
type DraftFilter={columnId:string;op:DataServiceFilterOp;value:string};
type Form={name:string;sourceKind:DataServiceSourceKind;sourceId:string;modelVersion:string;typeId:string;columns:string[];columnsText:string;maxRows:string;description:string;filters:DraftFilter[]};
const emptyForm=():Form=>({name:'',sourceKind:'asset',sourceId:'',modelVersion:'',typeId:'',columns:[],columnsText:'',maxRows:'100',description:'',filters:[]});
const semanticSourceValue=(modelId:string,version:string)=>`${modelId}@@${version}`;
const splitSemanticSource=(value:string):[string,string]|null=>{const at=value.lastIndexOf('@@');return at<1?null:[value.slice(0,at),value.slice(at+2)];};

function readFailure(reason:unknown):string{
 const failure=reason as {status?:number}|null;
 if(failure?.status===401)return '登录状态已失效，请重新登录后再读取数据服务。';
 if(failure?.status===403)return '当前账号没有读取数据服务的权限。';
 return reason instanceof Error?reason.message:'数据服务读取失败。';
}
function actionFailure(reason:unknown):string{
 const failure=reason as {status?:number;code?:string}|null;
 if(failure?.status===401)return '登录状态已失效，请重新登录后再执行数据服务操作。';
 if(failure?.status===403&&failure.code!=='CONSUMER_NOT_APPROVED')return '当前账号没有执行此数据服务操作的权限。';
 if(failure?.code==='SERVICE_NOT_PUBLISHED')return '数据服务尚未发布，不能调用；请先发布契约。';
 if(failure?.code==='CONSUMER_NOT_APPROVED')return '消费方尚未获准调用此数据服务；请由创建者批准。';
 if(failure?.code==='QUOTA_EXCEEDED')return '消费方每小时调用配额已用尽，请稍后再试或调整配额。';
 if(failure?.code==='SERVICE_UNKNOWN_COLUMN')return '列不在当前可读来源或契约输出列中，请核对来源结构与字段掩码。';
 if(failure?.code==='SERVICE_SOURCE_DISABLED')return '来源定义已停用，数据服务暂时不能调用。';
 if(failure?.code==='SERVICE_ALREADY_PUBLISHED')return '当前修订已经发布；修改契约会生成新的草稿修订。';
 if(failure?.code==='SERVICE_RETIRED')return '数据服务已停用，历史契约与调用记录仍可读取。';
 if(failure?.code==='SERVICE_RESULT_TOO_LARGE')return '本次返回结果超过 1 MiB，请缩小输出列或行数。';
 return reason instanceof Error?reason.message:'数据服务操作失败。';
}

/** Service catalogue: draft/publish lifecycle, consumers, quotas, invocation tests and records. */
export function DataServiceCatalogPanel({service,integration,semantic}:{service:DataService;integration?:DataIntegrationService;semantic?:SemanticDataService}){
 const {Button,Input}=useWorkbenchUI();
 const [list,setList]=useState<{owner:DataService;loading:boolean;items?:DataServiceView[];error?:string}>({owner:service,loading:true});
 const [form,setForm]=useState<Form>(emptyForm());
 const [editing,setEditing]=useState<{id:string;revision:number}|null>(null);
 const [saving,setSaving]=useState(false),[formError,setFormError]=useState(''),[notice,setNotice]=useState(''),[actionError,setActionError]=useState('');
 const [sourceOptions,setSourceOptions]=useState<{kind:DataServiceSourceKind;loading:boolean;items:Option[];error?:string}>({kind:'asset',loading:false,items:[]});
 const [columnOptions,setColumnOptions]=useState<{loading:boolean;items:Option[];error?:string}>({loading:false,items:[]});
 const [filterOptions,setFilterOptions]=useState<Option[]>([]);
 const metricItems=useRef<MetricDefinitionView[]>([]);
 const computeItems=useRef<ComputeDefinitionView[]>([]);
 const [sourceEpoch,setSourceEpoch]=useState(0);
 const [semanticCatalog,setSemanticCatalog]=useState<SemanticCatalog|null>(null);
 const [selected,setSelected]=useState<{owner:DataService;view:DataServiceView}|null>(null);
 const [consumers,setConsumers]=useState<{loading:boolean;items?:DataServiceConsumer[];error?:string}>({loading:false});
 const [consumerForm,setConsumerForm]=useState({consumerId:'',label:'',quota:'0'});
 const [consumerBusy,setConsumerBusy]=useState(false);
 const [invoke,setInvoke]=useState<{consumerId:string;limit:string;page:string;pageSize:string;filters:DraftFilter[];loading:boolean;result?:DataServiceInvokeResult;error?:string}>({consumerId:'',limit:'10',page:'1',pageSize:'10',filters:[],loading:false});
 const [invokeFilterOptions,setInvokeFilterOptions]=useState<Option[]>([]);
 const [records,setRecords]=useState<{loading:boolean;page:number;items?:DataServiceInvocation[];total?:number;totalPages?:number;error?:string}>({loading:false,page:1});

 const current=list.owner===service?list:null,items=current?.items??[];
 const selectedView=selected?.owner===service?selected.view:null;
 const create=service.createDataService?.bind(service),update=service.updateDataService?.bind(service);
 const publish=service.publishDataService?.bind(service),retire=service.retireDataService?.bind(service);
 const loadConsumers=service.serviceConsumers?.bind(service),registerConsumer=service.registerServiceConsumer?.bind(service);
 const approveConsumer=service.approveServiceConsumer?.bind(service),revokeConsumer=service.revokeServiceConsumer?.bind(service);
 const invokeService=service.invokeDataService?.bind(service),loadRecords=service.serviceInvocations?.bind(service);

 useEffect(()=>{
  if(typeof service.dataServices!=='function'){setList({owner:service,loading:false,error:'当前数据服务不支持服务目录。'});return;}
  const abort=new AbortController();let active=true;
  setList(value=>value.owner===service?{...value,loading:true,error:undefined}:{owner:service,loading:true});
  void(async()=>{
   try{const value=await service.dataServices!(abort.signal);if(active)setList({owner:service,loading:false,items:value.items});}
   catch(reason){if(active&&(reason as {name?:string})?.name!=='AbortError')setList({owner:service,loading:false,error:readFailure(reason)});}
  })();
  return()=>{active=false;abort.abort();};
 },[service]);

 useEffect(()=>{
  if(form.sourceKind!=='semantic'||!semantic)return;
  const abort=new AbortController();let active=true;
  void(async()=>{try{const value=await semantic.catalog(abort.signal);if(active)setSemanticCatalog(value);}catch{/* Option loading reports the actionable error. */}})();
  return()=>{active=false;abort.abort();};
 },[form.sourceKind,semantic]);

 useEffect(()=>{
  const abort=new AbortController();let active=true;
  setSourceOptions({kind:form.sourceKind,loading:true,items:[]});
  void(async()=>{
   try{
    let options:Option[]=[];
    if(form.sourceKind==='asset'){
     if(typeof service.list!=='function')throw new Error('数据目录服务未接入当前工作区。');
     const catalog=await service.list({page:1,pageSize:50,kind:'table'},abort.signal);
     options=catalog.items.map(item=>({id:item.id,label:item.name||shortId(item.id)}));
    }else if(form.sourceKind==='dataset'){
     if(!integration?.datasets)throw new Error('数据接入服务未接入当前工作区。');
     const value=await integration.datasets(abort.signal);
     options=value.items.filter(item=>item.status==='active').map(item=>({id:item.id,label:item.name||shortId(item.id)}));
    }else if(form.sourceKind==='metric'){
     if(typeof service.metricDefinitions!=='function')throw new Error('指标服务未接入当前工作区。');
     const value=await service.metricDefinitions(abort.signal);
     if(active)metricItems.current=value.items;
     options=value.items.filter(item=>item.status==='active').map(item=>({id:item.id,label:`${item.name}（修订 ${item.revision}）`}));
    }else if(form.sourceKind==='semantic'){
     if(!semantic)throw new Error('语义数据服务未接入当前工作区。');
     const value=await semantic.catalog(abort.signal);
     if(active)setSemanticCatalog(value);
     options=value.models.map(item=>({id:semanticSourceValue(item.model.modelId,item.model.version),label:`${item.model.modelId} · ${item.model.version}`}));
    }else{
     if(typeof service.computeDefinitions!=='function')throw new Error('计算定义服务未接入当前工作区。');
     const value=await service.computeDefinitions(abort.signal);
     if(active)computeItems.current=value.items;
     options=value.items.filter(item=>item.status==='active').map(item=>({id:item.id,label:`${item.name}（修订 ${item.revision}）`}));
    }
    if(active&&!abort.signal.aborted){setSourceOptions({kind:form.sourceKind,loading:false,items:options});setSourceEpoch(value=>value+1);}
   }catch(reason){if(active&&!abort.signal.aborted)setSourceOptions({kind:form.sourceKind,loading:false,items:[],error:actionFailure(reason)});}
  })();
  return()=>{active=false;abort.abort();};
 },[service,integration,form.sourceKind]);

 useEffect(()=>{
  const abort=new AbortController();let active=true;
  setColumnOptions({loading:false,items:[]});setFilterOptions([]);
  if(!form.sourceId||form.sourceKind==='semantic'&&!form.typeId)return;
  setColumnOptions({loading:true,items:[]});
  void(async()=>{
   try{
    let options:Option[]=[],filters:Option[]=[];
    if(form.sourceKind==='asset'){
     if(typeof service.get!=='function')throw new Error('资产服务未接入当前工作区。');
     const detail=await service.get(form.sourceId,abort.signal);
     options=detail.columns.map(column=>({id:column.id,label:column.name||shortId(column.id)}));
     filters=options;
    }else if(form.sourceKind==='dataset'){
     if(!integration?.getDataset)throw new Error('数据接入服务未接入当前工作区。');
     const detail=await integration.getDataset(form.sourceId,abort.signal);
     options=detail.columns.map(column=>({id:column.id,label:column.name||shortId(column.id)}));
     filters=options;
    }else if(form.sourceKind==='metric'){
     const metric=metricItems.current.find(item=>item.id===form.sourceId);
     options=[
      ...metric?.definition.measures.map(measure=>({id:measure.id,label:`${measure.name}（度量）`}))??[],
      ...metric?.definition.dimensions.map(dimension=>({id:dimension.id,label:`${dimension.name}（维度）`}))??[],
      ...(metric?.definition.grain?[{id:'time',label:'时间（粒度）'}]:[]),
     ];
     filters=[
      ...metric?.definition.dimensions.map(dimension=>({id:dimension.columnId,label:dimension.name}))??[],
      ...metric?.definition.measures.filter(measure=>measure.columnId).map(measure=>({id:measure.columnId!,label:measure.name}))??[],
      ...(metric?.definition.grain?[{id:metric.definition.grain.columnId,label:'时间列'}]:[]),
     ];
    }else if(form.sourceKind==='semantic'){
     if(!semantic)throw new Error('语义数据服务未接入当前工作区。');
     const page=await semantic.objects({modelId:form.sourceId,version:form.modelVersion,typeId:form.typeId,pageSize:1},abort.signal);
     const values=page.items[0]?Object.keys(page.items[0].values):[];
     options=['objectId','revision',...values].map(id=>({id,label:id==='objectId'?'对象ID':id==='revision'?'修订':id}));
     filters=options;
    }else{
     const compute=computeItems.current.find(item=>item.id===form.sourceId);
     options=compute?.definition.fields.map(id=>({id,label:id}))??[];
     filters=options;
     if(compute&&!form.columnsText)setForm(value=>({...value,columnsText:compute.definition.fields.join(',')}));
    }
    if(active&&!abort.signal.aborted){setColumnOptions({loading:false,items:options});setFilterOptions(filters);}
   }catch(reason){if(active&&!abort.signal.aborted)setColumnOptions({loading:false,items:[],error:actionFailure(reason)});}
  })();
  return()=>{active=false;abort.abort();};
 },[service,integration,form.sourceId,form.sourceKind,form.modelVersion,form.typeId,sourceEpoch]);

 function patch(next:Partial<Form>){setForm(value=>({...value,...next}));}
 function resetForm(){setForm(emptyForm());setEditing(null);setFormError('');}
 function chooseKind(kind:DataServiceSourceKind){patch({sourceKind:kind,sourceId:'',modelVersion:'',typeId:'',columns:[],columnsText:'',filters:[]});}
 function chooseSource(id:string){
  if(form.sourceKind==='semantic'){
   const parsed=splitSemanticSource(id);
   patch({sourceId:parsed?.[0]??'',modelVersion:parsed?.[1]??'',typeId:'',columns:[],columnsText:'',filters:[]});
   return;
  }
  patch({sourceId:id,columns:[],columnsText:'',filters:[]});
 }
 function edit(view:DataServiceView){
  const definition=view.definition;
  setEditing({id:view.id,revision:view.revision});
  setForm({
   name:view.name,sourceKind:definition.source.kind,sourceId:definition.source.id,
   modelVersion:definition.source.modelVersion??'',typeId:definition.source.typeId??'',
   columns:[...definition.columns],columnsText:definition.columns.join(','),
   maxRows:String(definition.maxRows),description:definition.description??'',
   filters:(definition.filters??[]).map(filter=>({columnId:filter.columnId,op:filter.op,value:Array.isArray(filter.value)?filter.value.join(','):String(filter.value)})),
  });
  setFormError('');setNotice('');
 }
 function buildFilters(filters:DraftFilter[]):DataServiceDefinition['filters']{
  return filters.filter(filter=>filter.columnId&&(filter.op==='in'?filter.value.trim():filter.value!=='')).map(filter=>({
   columnId:filter.columnId,op:filter.op,value:filter.op==='in'?filter.value.split(',').map(value=>value.trim()).filter(Boolean):filter.value,
  }));
 }
 function buildDefinition():DataServiceDefinition{
  const columns=form.sourceKind==='compute'?form.columnsText.split(',').map(value=>value.trim()).filter(Boolean):form.columns;
  return {
   source:{kind:form.sourceKind,id:form.sourceId,...(form.sourceKind==='semantic'?{modelVersion:form.modelVersion,typeId:form.typeId}:{})},columns,
   filters:buildFilters(form.filters),maxRows:Number(form.maxRows),
   ...(form.description.trim()?{description:form.description.trim()}:{}),
  };
 }
 function validateForm():string{
  if(!form.name.trim())return '请填写数据服务名称。';
  if(!form.sourceId)return '请选择数据服务来源。';
  if(form.sourceKind==='semantic'&&(!form.modelVersion.trim()||!form.typeId.trim()))return '请选择本体版本与语义对象类型。';
  if(form.sourceKind==='compute'?!form.columnsText.trim():!form.columns.length)return '请至少选择一个输出列。';
  const rows=Number(form.maxRows);
  if(!Number.isSafeInteger(rows)||rows<1||rows>1000)return '行数上限必须是 1–1000 的整数。';
  return '';
 }
 async function save(){
  if(saving)return;
  const failure=validateForm();if(failure){setFormError(failure);return;}
  setSaving(true);setFormError('');setActionError('');setNotice('');
  try{
   const definition=buildDefinition();
   if(editing&&update){
    const saved=await update(editing.id,{revision:editing.revision,name:form.name.trim(),definition});
    setList(value=>({...value,items:(value.items??[]).map(item=>item.id===saved.id?saved:item)}));
    if(selectedView?.id===saved.id)setSelected({owner:service,view:saved});
    setNotice(`已保存数据服务：${saved.name}（修订 ${saved.revision}${saved.status==='draft'?'，请重新发布':''}）。`);
   }else if(create){
    const created=await create({name:form.name.trim(),definition});
    setList(value=>({...value,items:[created,...(value.items??[]).filter(item=>item.id!==created.id)]}));
    setNotice(`已创建数据服务草稿：${created.name}（修订 ${created.revision}）。`);
   }
   resetForm();
  }catch(reason){setFormError(actionFailure(reason));}
  finally{setSaving(false);}
 }
 async function open(view:DataServiceView){
  setSelected({owner:service,view});setNotice('');setActionError('');
  setInvoke({consumerId:'',limit:'10',page:'1',pageSize:String(Math.min(10,view.definition.maxRows)),filters:[],loading:false});
  setInvokeFilterOptions(view.definition.columns.map(id=>({id,label:id})));
  if(view.definition.source.kind==='metric'&&typeof service.metricDefinition==='function'){
   try{
    const detail=await service.metricDefinition(view.definition.source.id);
    const metric=detail.definition;
    setInvokeFilterOptions([
     ...metric.dimensions.map(dimension=>({id:dimension.columnId,label:dimension.name})),
     ...metric.measures.filter(measure=>measure.columnId).map(measure=>({id:measure.columnId!,label:measure.name})),
     ...(metric.grain?[{id:metric.grain.columnId,label:'时间列'}]:[]),
    ]);
   }catch{/* Fallback to contract ids; the server still validates every filter. */}
  }
  if(loadConsumers){
   setConsumers({loading:true});
   try{const value=await loadConsumers(view.id);setConsumers({loading:false,items:value.items});}
   catch(reason){setConsumers({loading:false,error:readFailure(reason)});}
  }
  void loadInvocations(view.id,1);
 }
 async function loadInvocations(id:string,page:number){
  if(!loadRecords)return;
  setRecords({loading:true,page});
  try{const value=await loadRecords(id,{page,pageSize:PAGE});setRecords({loading:false,page,items:value.items,total:value.pagination.total,totalPages:value.pagination.totalPages});}
  catch(reason){setRecords({loading:false,page,error:readFailure(reason)});}
 }
 async function togglePublished(view:DataServiceView,publishing:boolean){
  const action=publishing?publish:retire;if(!action)return;
  setActionError('');setNotice('');
  try{
   const saved=await action(view.id);
   setList(value=>({...value,items:(value.items??[]).map(item=>item.id===saved.id?saved:item)}));
   if(selectedView?.id===saved.id)setSelected({owner:service,view:saved});
   setNotice(publishing?'数据服务已发布：契约版本已冻结。':'数据服务已停用；历史契约与调用记录保留。');
   if(loadConsumers){const value=await loadConsumers(view.id);setConsumers({loading:false,items:value.items});}
  }catch(reason){setActionError(actionFailure(reason));}
 }
 async function recover(view:DataServiceView){
  if(!create)return;
  setActionError('');setNotice('');
  try{
   const created=await create({name:`${view.name}（恢复）`,definition:view.definition});
   setList(value=>({...value,items:[created,...(value.items??[]).filter(item=>item.id!==created.id)]}));
   setNotice(`已按旧契约创建恢复草稿：${created.name}（修订 ${created.revision}），发布后即可继续调用。`);
  }catch(reason){setActionError(actionFailure(reason));}
 }
 async function register(){
  if(consumerBusy||!selectedView||!registerConsumer)return;
  const quota=Number(consumerForm.quota);
  if(!Number.isSafeInteger(quota)||quota<0||quota>1_000_000){setActionError('每小时配额必须是 0–1000000 的整数（0 表示不限）。');return;}
  setConsumerBusy(true);setActionError('');setNotice('');
  try{
   const consumer=await registerConsumer(selectedView.id,{
    ...(consumerForm.consumerId.trim()?{consumerId:consumerForm.consumerId.trim()}:{}),
    ...(consumerForm.label.trim()?{label:consumerForm.label.trim()}:{}),quotaPerHour:quota,
   });
   setConsumers(value=>({...value,items:[consumer,...(value.items??[]).filter(item=>item.consumerId!==consumer.consumerId)]}));
   setNotice(`消费方 ${consumer.consumerId} 已注册，等待批准。`);
   setConsumerForm({consumerId:'',label:'',quota:'0'});
  }catch(reason){setActionError(actionFailure(reason));}
  finally{setConsumerBusy(false);}
 }
 async function decide(consumer:DataServiceConsumer,approve:boolean){
  if(!selectedView||!(approve?approveConsumer:revokeConsumer))return;
  setActionError('');setNotice('');
  try{
   const saved=approve?await approveConsumer!(selectedView.id,consumer.consumerId):await revokeConsumer!(selectedView.id,consumer.consumerId);
   setConsumers(value=>({...value,items:(value.items??[]).map(item=>item.consumerId===saved.consumerId?saved:item)}));
   setNotice(approve?`消费方 ${saved.consumerId} 已批准。`:`消费方 ${saved.consumerId} 已撤销，新调用会被拒绝。`);
  }catch(reason){setActionError(actionFailure(reason));}
 }
 async function runInvoke(id:string){
  if(!selectedView||!invokeService||invoke.loading)return;
  const limit=Number(invoke.limit),page=Number(invoke.page),pageSize=Number(invoke.pageSize);
  const paginated=selectedView.definition.source.kind==='semantic';
  if(paginated&&(!Number.isSafeInteger(page)||page<1||!Number.isSafeInteger(pageSize)||pageSize<1||pageSize>1000)){setInvoke(value=>({...value,error:'页码必须 ≥1，每页行数必须是 1–1000 的整数。'}));return;}
  if(!paginated&&(!Number.isSafeInteger(limit)||limit<1||limit>1000)){setInvoke(value=>({...value,error:'调用行数上限必须是 1–1000 的整数。'}));return;}
  setInvoke(value=>({...value,loading:true,error:undefined,result:undefined}));
  try{
   const result=await invokeService(selectedView.id,{
    requestId:globalThis.crypto.randomUUID(),
    ...(invoke.consumerId?{consumerId:invoke.consumerId}:{}),
    filters:buildFilters(invoke.filters)??[],...(paginated?{page,pageSize}:{limit}),
   });
   setInvoke(value=>({...value,loading:false,result}));
   if(loadConsumers){const value=await loadConsumers(selectedView.id);setConsumers({loading:false,items:value.items});}
   void loadInvocations(selectedView.id,1);
  }catch(reason){setInvoke(value=>({...value,loading:false,error:actionFailure(reason)}));}
 }
 function changeFilter(target:'form'|'invoke',index:number,patchValue:Partial<DraftFilter>){
  if(target==='form')setForm(value=>({...value,filters:value.filters.map((filter,position)=>position===index?{...filter,...patchValue}:filter)}));
  else setInvoke(value=>({...value,filters:value.filters.map((filter,position)=>position===index?{...filter,...patchValue}:filter)}));
 }
 function filterRow(target:'form'|'invoke',filter:DraftFilter,index:number,options:Option[]){
  const label=target==='form'?'契约':'调用';
  return <div className="moo-data-query-row" key={index}>
   <NativeSelect aria-label={`${label}过滤列 ${index+1}`} name={`service-${target}-filter-column-${index}`} value={filter.columnId} onChange={event=>changeFilter(target,index,{columnId:event.target.value})}><option value="">选择列</option>{options.map(option=><option key={option.id} value={option.id}>{option.label}</option>)}</NativeSelect>
   <NativeSelect aria-label={`${label}过滤方式 ${index+1}`} name={`service-${target}-filter-op-${index}`} value={filter.op} onChange={event=>changeFilter(target,index,{op:event.target.value as DataServiceFilterOp})}>{operators.map(([value,text])=><option key={value} value={value}>{text}</option>)}</NativeSelect>
   <Input aria-label={`${label}过滤值 ${index+1}`} name={`service-${target}-filter-value-${index}`} value={filter.value} onChange={event=>changeFilter(target,index,{value:event.target.value})} placeholder={filter.op==='in'?'用逗号分隔多个值':'过滤值'}/>
   <Button size="sm" variant="ghost" onClick={()=>{if(target==='form')setForm(value=>({...value,filters:value.filters.filter((_,position)=>position!==index)}));else setInvoke(value=>({...value,filters:value.filters.filter((_,position)=>position!==index)}));}}>移除</Button>
  </div>;
 }

 const columnChoices=columnOptions.items;
 const semanticTypeOptions=semanticCatalog?.models.find(item=>item.model.modelId===form.sourceId&&item.model.version===form.modelVersion)?.objectTypes??[];
 const activeConsumers=(consumers.items??[]).filter(consumer=>consumer.status==='active');

 return <section className="moo-dc-panel moo-data-service-catalog" data-testid="data-service-catalog">
  <div className="moo-object-section-heading"><h2>已发布服务与契约 <span>{dataNumber(items.length)}</span></h2><span className="moo-dc-actions"><Button size="sm" variant="outline" onClick={()=>setList(value=>({...value,loading:true,error:undefined}))}>刷新</Button></span></div>
  <p className="moo-data-muted">数据服务是只读契约：选择来源、输出列、基础过滤与行数上限；发布后契约版本不可变，修改会生成新的草稿修订。调用方不能提交 SQL 或表达式，返回结果始终经过底层来源授权与字段掩码。</p>
  {current?.loading&&<p role="status">正在读取数据服务…</p>}
  {current?.error&&<p role="alert" className="moo-data-error">{current.error}</p>}
  {actionError&&<p role="alert" className="moo-data-error">{actionError}</p>}
  {notice&&<p role="status" className="moo-data-muted">{notice}</p>}
  {current?.items&&items.length>0&&<ul className="moo-dc-run-list" aria-label="数据服务列表">{items.map(item=><li key={item.id}>
   <span className="moo-dc-run-title"><strong>{item.name}</strong><small>{statusNames[item.status]} · 修订 {item.revision} · 来源 {sourceNames[item.definition.source.kind]} · 输出 {item.definition.columns.length} 列 · 上限 {dataNumber(item.definition.maxRows)} 行</small><small>摘要 {item.digest.slice(0,12)}… · 调用 {dataNumber(item.invocationCount)} 次 · 更新于 {dataDate(item.updatedAt)}</small></span>
   <span className="moo-dc-actions">
    <Button size="sm" variant={selectedView?.id===item.id?'primary':'outline'} aria-label={'查看数据服务 '+shortId(item.id)} aria-pressed={selectedView?.id===item.id} onClick={()=>void open(item)}>详情与调用</Button>
    {update&&item.status!=='retired'&&<Button size="sm" variant="ghost" aria-label={'编辑数据服务 '+shortId(item.id)} onClick={()=>edit(item)}>编辑</Button>}
    {publish&&item.status==='draft'&&<Button size="sm" variant="outline" aria-label={'发布数据服务 '+shortId(item.id)} onClick={()=>void togglePublished(item,true)}>发布</Button>}
    {retire&&item.status!=='retired'&&<Button size="sm" variant="ghost" aria-label={'停用数据服务 '+shortId(item.id)} onClick={()=>void togglePublished(item,false)}>停用</Button>}
    {create&&item.status==='retired'&&<Button size="sm" variant="outline" aria-label={'以旧定义重建数据服务 '+shortId(item.id)} onClick={()=>void recover(item)}>以旧定义重建</Button>}
   </span>
  </li>)}</ul>}
  {current?.items&&!items.length&&<div className="moo-dc-empty"><h3>还没有数据服务</h3><p>在下方选择来源与输出列创建契约，发布并批准消费方后即可调用。</p></div>}

  {create?<section className="moo-dc-panel" data-testid="data-service-form">
   <div className="moo-object-section-heading"><h2>{editing?'编辑数据服务':'新建数据服务草稿'}</h2>{editing&&<span className="moo-dc-actions"><Button size="sm" variant="ghost" onClick={resetForm}>取消编辑</Button></span>}</div>
   <div className="moo-dc-filters">
    <label>名称<Input aria-label="数据服务名称" name="service-name" value={form.name} onChange={event=>patch({name:event.target.value})} placeholder="例如：订单金额只读服务"/></label>
    <label>来源类型<NativeSelect aria-label="数据服务来源类型" name="service-source-kind" value={form.sourceKind} onChange={event=>chooseKind(event.target.value as DataServiceSourceKind)}>{(Object.keys(sourceNames) as DataServiceSourceKind[]).map(kind=><option key={kind} value={kind}>{sourceNames[kind]}</option>)}</NativeSelect></label>
    <label>来源<NativeSelect aria-label="数据服务来源" name="service-source" value={form.sourceKind==='semantic'&&form.modelVersion?semanticSourceValue(form.sourceId,form.modelVersion):form.sourceId} onChange={event=>chooseSource(event.target.value)}><option value="">{sourceOptions.loading?'正在读取来源…':'选择来源'}</option>{sourceOptions.items.map(option=><option key={option.id} value={option.id}>{option.label}</option>)}</NativeSelect></label>
    {form.sourceKind==='semantic'&&<label>对象类型<NativeSelect aria-label="语义对象类型" name="service-semantic-type" value={form.typeId} onChange={event=>patch({typeId:event.target.value,columns:[],filters:[]})}><option value="">选择对象类型</option>{semanticTypeOptions.map(type=><option key={type.id} value={type.id}>{type.id}</option>)}</NativeSelect></label>}
    <label>行数上限<Input aria-label="数据服务行数上限" name="service-max-rows" value={form.maxRows} onChange={event=>patch({maxRows:event.target.value})} inputMode="numeric"/></label>
   </div>
   {sourceOptions.error&&<p role="alert" className="moo-data-error">{sourceOptions.error}</p>}
   {sourceOptions.items.length===0&&!sourceOptions.loading&&!sourceOptions.error&&<p role="status">这个来源类型没有可用来源。</p>}
   <label>说明<Input aria-label="数据服务说明" name="service-description" value={form.description} onChange={event=>patch({description:event.target.value})} placeholder="可选，最多 500 字"/></label>
   {columnOptions.loading&&<p role="status">正在读取来源列…</p>}
   {columnOptions.error&&<p role="alert" className="moo-data-error">{columnOptions.error}</p>}
   {form.sourceKind==='compute'?<fieldset><legend>输出列（编译后的输出标识，逗号分隔）</legend><Input aria-label="数据服务输出列" name="service-columns-text" value={form.columnsText} onChange={event=>patch({columnsText:event.target.value})} placeholder="例如：column-1,column-3"/></fieldset>:<fieldset><legend>输出列（1–50）</legend><div className="moo-dc-filters">{columnChoices.map(option=><label key={option.id}><input type="checkbox" aria-label={'输出列 '+option.id} checked={form.columns.includes(option.id)} onChange={event=>patch({columns:event.target.checked?[...form.columns,option.id]:form.columns.filter(id=>id!==option.id)})}/> {option.label}</label>)}{!columnChoices.length&&<span className="moo-data-muted">请先选择来源。</span>}</div></fieldset>}
   <fieldset><legend>基础过滤（0–20）</legend>
    {form.filters.map((filter,index)=>filterRow('form',filter,index,filterOptions))}
    {form.filters.length<20&&<Button size="sm" variant="outline" disabled={!filterOptions.length} onClick={()=>patch({filters:[...form.filters,{columnId:'',op:'eq',value:''}]})}>添加过滤</Button>}
   </fieldset>
   {formError&&<p role="alert" className="moo-data-error">{formError}</p>}
   <div className="moo-dc-actions"><Button variant="primary" disabled={saving} onClick={()=>void save()}>{saving?'正在保存…':editing?'保存新修订':'保存数据服务'}</Button></div>
  </section>:<section className="moo-dc-panel"><p className="moo-data-muted">当前数据服务不支持创建契约。</p></section>}

  {selectedView&&<section className="moo-dc-panel" data-testid="data-service-detail">
   <div className="moo-object-section-heading"><h2>{selectedView.name} <span>{statusNames[selectedView.status]} · 修订 {selectedView.revision}</span></h2></div>
   <p className="moo-data-muted">来源 {sourceNames[selectedView.definition.source.kind]} · {shortId(selectedView.definition.source.id)}{selectedView.definition.source.modelVersion?` · ${selectedView.definition.source.modelVersion} · ${selectedView.definition.source.typeId}`:''}{selectedView.definition.source.version?` · 固定版本 ${selectedView.definition.source.version}`:''} · 输出 {selectedView.definition.columns.join('、')} · 上限 {dataNumber(selectedView.definition.maxRows)} 行 · 摘要 {selectedView.digest.slice(0,12)}…{selectedView.publishedAt?` · 发布于 ${dataDate(selectedView.publishedAt)}`:''}</p>
   {selectedView.definition.description&&<p className="moo-data-muted">{selectedView.definition.description}</p>}
   <div className="moo-dc-actions">
    {publish&&selectedView.status==='draft'&&<Button variant="primary" onClick={()=>void togglePublished(selectedView,true)}>发布契约</Button>}
    {retire&&selectedView.status!=='retired'&&<Button variant="outline" onClick={()=>void togglePublished(selectedView,false)}>停用服务</Button>}
    {selectedView.status==='retired'&&<span className="moo-data-muted">服务已停用；历史契约与调用记录仍可读取。可按旧契约重建草稿并重新发布。</span>}
    {create&&selectedView.status==='retired'&&<Button variant="outline" aria-label="以旧定义重建恢复草稿" onClick={()=>void recover(selectedView)}>以旧定义重建</Button>}
   </div>

   <section className="moo-dc-panel" data-testid="data-service-consumers">
    <div className="moo-object-section-heading"><h3>消费方与配额</h3></div>
    <p className="moo-data-muted">新注册消费方为待批准状态；批准后才能调用。每小时配额按最近 60 分钟成功调用数计算，0 表示不限。</p>
    {consumers.loading&&<p role="status">正在读取消费方…</p>}
    {consumers.error&&<p role="alert" className="moo-data-error">{consumers.error}</p>}
    {consumers.items&&consumers.items.length>0&&<div className="moo-object-table-wrap"><table className="moo-object-table"><thead><tr><th>消费方</th><th>状态</th><th>配额/最近 60 分钟</th><th>批准</th><th>操作</th></tr></thead><tbody>{consumers.items.map(consumer=><tr key={consumer.consumerId}><td>{consumer.label?`${consumer.label}（${consumer.consumerId}）`:consumer.consumerId}</td><td>{consumer.status==='active'?'已批准':consumer.status==='pending'?'待批准':'已撤销'}</td><td>{consumer.quotaPerHour===0?`不限 · 已用 ${dataNumber(consumer.usedLastHour)}`:`${dataNumber(consumer.usedLastHour)} / ${dataNumber(consumer.quotaPerHour)}`}</td><td>{consumer.approvedBy?`${consumer.approvedBy}${consumer.approvedAt?' · '+dataDate(consumer.approvedAt):''}`:'—'}</td><td className="moo-dc-actions">{approveConsumer&&consumer.status==='pending'&&<Button size="sm" variant="outline" aria-label={'批准消费方 '+consumer.consumerId} onClick={()=>void decide(consumer,true)}>批准</Button>}{revokeConsumer&&consumer.status!=='revoked'&&<Button size="sm" variant="ghost" aria-label={'撤销消费方 '+consumer.consumerId} onClick={()=>void decide(consumer,false)}>撤销</Button>}</td></tr>)}</tbody></table></div>}
    {consumers.items&&!consumers.items.length&&<p role="status">还没有消费方；注册后需要创建者批准。</p>}
    {registerConsumer&&selectedView.status!=='retired'&&<div className="moo-dc-filters">
     <label>消费方标识<Input aria-label="注册消费方标识" name="service-consumer-id" value={consumerForm.consumerId} onChange={event=>setConsumerForm(value=>({...value,consumerId:event.target.value}))} placeholder="留空表示当前身份"/></label>
     <label>显示名称<Input aria-label="注册消费方名称" name="service-consumer-label" value={consumerForm.label} onChange={event=>setConsumerForm(value=>({...value,label:event.target.value}))} placeholder="可选"/></label>
     <label>每小时配额<Input aria-label="注册消费方配额" name="service-consumer-quota" value={consumerForm.quota} onChange={event=>setConsumerForm(value=>({...value,quota:event.target.value}))} inputMode="numeric"/></label>
     <Button variant="outline" disabled={consumerBusy} onClick={()=>void register()}>{consumerBusy?'正在注册…':'注册消费方'}</Button>
    </div>}
   </section>

   {invokeService&&<section className="moo-dc-panel" data-testid="data-service-invoke">
    <div className="moo-object-section-heading"><h3>调用测试</h3></div>
    <p className="moo-data-muted">调用请求只包含 requestId、消费方、附加过滤与分页/行数上限；页码从 1 开始，越界返回 422；同一 requestId 会返回相同结果且不重复计数。</p>
    <div className="moo-dc-filters">
     <label>消费方<NativeSelect aria-label="调用消费方" name="service-invoke-consumer" value={invoke.consumerId} onChange={event=>setInvoke(value=>({...value,consumerId:event.target.value,error:undefined}))}><option value="">当前身份</option>{activeConsumers.map(consumer=><option key={consumer.consumerId} value={consumer.consumerId}>{consumer.label||consumer.consumerId}</option>)}</NativeSelect></label>
     {selectedView.definition.source.kind==='semantic'?<>
      <label>页码<Input aria-label="调用页码" name="service-invoke-page" value={invoke.page} onChange={event=>setInvoke(value=>({...value,page:event.target.value}))} inputMode="numeric"/></label>
      <label>每页行数<Input aria-label="调用每页行数" name="service-invoke-page-size" value={invoke.pageSize} onChange={event=>setInvoke(value=>({...value,pageSize:event.target.value}))} inputMode="numeric"/></label>
     </>:<label>行数上限<Input aria-label="调用行数上限" name="service-invoke-limit" value={invoke.limit} onChange={event=>setInvoke(value=>({...value,limit:event.target.value}))} inputMode="numeric"/></label>}
     <Button variant="primary" disabled={invoke.loading||selectedView.status!=='published'} onClick={()=>void runInvoke(selectedView.id)}>{invoke.loading?'正在调用…':'调用服务'}</Button>
    </div>
    {selectedView.status!=='published'&&<p role="status">服务未发布，不能调用。</p>}
    <fieldset><legend>附加过滤（只能选择契约输出列）</legend>
     {invoke.filters.map((filter,index)=>filterRow('invoke',filter,index,invokeFilterOptions))}
     {invoke.filters.length<20&&<Button size="sm" variant="outline" disabled={!invokeFilterOptions.length} onClick={()=>setInvoke(value=>({...value,filters:[...value.filters,{columnId:'',op:'eq',value:''}]}))}>添加调用过滤</Button>}
    </fieldset>
    {invoke.error&&<p role="alert" className="moo-data-error">{invoke.error}</p>}
    {invoke.result&&<div data-testid="data-service-invoke-result">
     <p className="moo-data-muted">{invoke.result.replayed?'重复 requestId：返回首次调用的结果，未重复计数。':'调用成功。'} · 状态 {invoke.result.invocation.status} · {dataNumber(invoke.result.invocation.rowCount??0)} 行{invoke.result.pagination?` · 第 ${dataNumber(invoke.result.pagination.page)}/${dataNumber(invoke.result.pagination.totalPages)} 页 · ${invokeCompleteness(invoke.result).partial?'至少':'共'} ${dataNumber(invoke.result.pagination.total)} 行`:''} · 耗时 {dataNumber(invoke.result.invocation.durationMs)} ms</p>
     {invokeCompleteness(invoke.result).partial&&<p role="status" className="moo-data-muted" data-testid="data-service-invoke-incomplete">结果不完整：{invokeCompleteness(invoke.result).scanned!==null?`来源只扫描了前 ${dataNumber(invokeCompleteness(invoke.result).scanned!)} 行，`:'来源只扫描了有界范围，'}上面的总行数只是下限。需要完整结果时，请缩小过滤范围或降低行数上限后重新调用。</p>}
     {invoke.result.rows.length?<div className="moo-object-table-wrap"><table className="moo-object-table"><thead><tr>{invoke.result.columns.map(column=><th key={column.id}>{column.name||shortId(column.id)}</th>)}</tr></thead><tbody>{invoke.result.rows.map(row=><tr key={row.row}>{row.values.map((value,index)=><td key={index}>{value}</td>)}</tr>)}</tbody></table></div>:<p role="status">没有匹配的行。</p>}
     <p className="moo-data-muted">证据：服务修订 {invoke.result.invocation.serviceRevision} · 契约摘要 {invoke.result.invocation.evidence.service.digest.slice(0,12)}… · 来源摘要 {invoke.result.invocation.evidence.source.digest.slice(0,12) || '不可用'}…{invoke.result.invocation.evidence.maskedColumns.length?` · 掩码字段 ${invoke.result.invocation.evidence.maskedColumns.join('、')}`:' · 无字段掩码'}</p>
    </div>}
   </section>}

   {loadRecords&&<section className="moo-dc-panel" data-testid="data-service-records">
    <div className="moo-object-section-heading"><h3>调用记录</h3></div>
    <p className="moo-data-muted">服务级调用证据（不替换语义调用日志）；不返回查询串或结果正文。</p>
    {records.loading&&<p role="status">正在读取调用记录…</p>}
    {records.error&&<p role="alert" className="moo-data-error">{records.error}</p>}
    {records.items&&records.items.length>0?<ul className="moo-dc-run-list" aria-label="数据服务调用记录">{records.items.map(item=><li key={item.id}>
     <span className="moo-dc-run-title"><strong>{item.consumerId} · {item.status==='succeeded'?'成功':item.status==='quota_exceeded'?'超配额':item.status==='denied'?'拒绝':'失败'}</strong><small>请求 {item.requestId} · 服务修订 {item.serviceRevision} · {item.rowCount===null?'无数据':dataNumber(item.rowCount)+' 行'} · {dataNumber(item.durationMs)} ms{item.errorCode?` · ${item.errorCode}`:''}</small></span>
     <time>{dataDate(item.at)}</time>
    </li>)}</ul>:records.items&&<p role="status">还没有调用记录。</p>}
    {records.items&&records.totalPages&&records.totalPages>1&&<div className="moo-dc-pager"><span>第 {records.page} / {dataNumber(records.totalPages)} 页 · 共 {dataNumber(records.total??0)} 条</span><div className="moo-dc-pager-controls"><Button size="sm" variant="outline" disabled={records.page<=1} onClick={()=>void loadInvocations(selectedView.id,records.page-1)}>上一页</Button><Button size="sm" variant="outline" disabled={records.page>=records.totalPages} onClick={()=>void loadInvocations(selectedView.id,records.page+1)}>下一页</Button></div></div>}
   </section>}
  </section>}
 </section>;
}
