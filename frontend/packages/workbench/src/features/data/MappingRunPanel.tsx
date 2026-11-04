import React,{useEffect,useRef,useState} from 'react';
import type {DataMappingService,MappingOutcome,MappingRun} from '../../contracts/data-mapping.ts';
import type {DataIntegrationRunListItem,DataIntegrationService,DataDataset,DataScheduleList} from '../../contracts/data-integration.ts';
import type {DataAsset,DataService,DataOperation,DataGovernanceReport} from '../../contracts/data.ts';
import {NativeSelect} from '../../ui/NativeSelect';
import {useWorkbenchUI} from '../../ui/WorkbenchUI';
import {DataMappingPanel} from './DataMappingPanel';
import {mappingError,useMappingOwner} from './mapping-state';
import {dataDate,dataNumber} from './DataAssetViews';
import {DcTag} from './DataCenterUI';
const runStatusLabel=(value:string)=>({pending:'等待中',running:'进行中',succeeded:'已完成',failed:'未完成',cancelled:'已取消',interrupted:'已中断'} as Record<string,string>)[value]??value;
const names:Record<string,string>={blocked:'预检阻断',ready:'预检就绪',committed:'已确认提交',unknown:'结果未知',rejected:'执行被拒绝',conflict:'依据已变化',not_committed:'已核对未提交'};
export function MappingRunDetails({service,run,identityKey,onRecheck,onOpenDataset,onOpenSemantic}:{service:DataMappingService;run:MappingRun;identityKey?:string;onRecheck?:(run:MappingRun)=>void;onOpenDataset?:(id:string)=>void;onOpenSemantic?:()=>void}){
 const {Button}=useWorkbenchUI(),owner=useMappingOwner(service,identityKey,run.id);
 const [state,setState]=useState<{owner:typeof owner;run:MappingRun;known?:MappingOutcome;busy?:boolean;error?:string}|null>(null);
 const current=state?.owner===owner?state:null,value=current?.run??run,outcome=current?.known??value.outcome,status=outcome?.state==='rejected'&&outcome.code==='NOT_COMMITTED'?'not_committed':outcome?.state??value.status;
 const operation=useRef(false);
 useEffect(()=>{operation.current=false;},[owner]);
 const merge=(fresh:MappingRun,known?:MappingOutcome):MappingRun=>known&&(known.state==='committed'||known.state==='unknown')?{...fresh,status:known.state,outcome:known}:fresh;
 async function read(){if(operation.current)return;operation.current=true;const known=outcome??undefined;setState({owner,run:value,known,busy:true});try{const fresh=await service.run(value.id,owner.abort.signal);if(!owner.abort.signal.aborted){const nextKnown=fresh.outcome?.state==='committed'?fresh.outcome:known;setState({owner,run:merge(fresh,nextKnown),known:nextKnown});}}catch(error){if(!owner.abort.signal.aborted)setState({owner,run:value,known,error:mappingError(error)});}finally{if(!owner.abort.signal.aborted)operation.current=false;}}
 async function act(kind:'apply'|'reconcile'){
  if(operation.current||!value.canAct||kind==='apply'&&status!=='ready')return;operation.current=true;setState({owner,run:value,known:current?.known,busy:true});
  try{const received=await service[kind](value.id,{revision:value.revision},owner.abort.signal);if(owner.abort.signal.aborted)return;const result=outcome?.state==='committed'?outcome:received,next={...value,status:result.state,outcome:result};setState({owner,run:next,known:result,busy:true});
   try{const fresh=await service.run(value.id,owner.abort.signal);if(!owner.abort.signal.aborted)setState({owner,run:merge(fresh,result),known:result});}catch(error){if(!owner.abort.signal.aborted)setState({owner,run:next,known:result,error:mappingError(error)+' 已收到的物化回执保留，请显式核对。'});}
  }catch(error){if(!owner.abort.signal.aborted)setState({owner,run:value,known:current?.known,error:mappingError(error)});}finally{if(!owner.abort.signal.aborted)operation.current=false;}
 }
 const s=value.summary;
 return <section className="moo-mapping-run" aria-label="映射运行详情"><header><h2>映射运行 · {names[status]}</h2><Button size="sm" variant="outline" disabled={Boolean(current?.busy)} onClick={()=>void read()}>重新读取运行</Button></header><p className="moo-mapping-id">{value.id}</p><p role="status">{names[status]} · 运行修订 {value.revision}</p><p>总记录 {s.totalRows} · 有效 {s.validRows} · 问题 {s.issueCount} · 创建 {s.createCount} · 更新 {s.updateCount}</p><dl className="moo-mapping-facts"><dt>{value.plan.assetId?'文件来源':'来源快照'}</dt><dd>{value.plan.assetId?value.plan.assetId:value.plan.sourceRunId}</dd><dt>模型／类型</dt><dd>{value.plan.model.modelId} / {value.plan.model.version} / {value.plan.typeId}</dd><dt>{value.plan.identityColumnIds?.length?'组合主键列':'主键列'}</dt><dd>{value.plan.identityColumnIds?.length?value.plan.identityColumnIds.join(' + '):value.plan.identityColumnId}</dd><dt>操作</dt><dd>{value.operationId}</dd></dl>
 {value.plan.assetId?<p className="moo-data-muted">来源：已保存的文件数据 · 冻结修订 {value.plan.assetRevision}</p>:onOpenDataset&&<Button size="sm" variant="ghost" onClick={()=>onOpenDataset(value.plan.datasetId)}>查看来源数据集与 HTTP 运行</Button>}
 {value.comparison&&<p>复检 {value.comparison.previousRunId}：已解决 {value.comparison.resolved} · 仍有问题 {value.comparison.remaining} · 未匹配 {value.comparison.unmatched}。未匹配不计为已修复。</p>}
 {value.issues.length>0&&<><h3>已保存的预检问题</h3><ul className="moo-mapping-issues">{value.issues.map(i=><li key={i.row}><strong>第 {i.row} 行{i.field?' · '+i.field:''}</strong><span>{i.code}</span><p>{i.message}</p></li>)}</ul></>}{value.issuesTruncated&&<p role="status">完整扫描发现 {s.issueCount} 条问题，当前仅展示前 {value.issues.length} 条。</p>}
 {current?.error&&<p role="alert">{current.error}</p>}{!value.canAct&&<p>当前账号不是此运行的执行者，不能物化或核对此操作。</p>}
 {status==='ready'&&<><p>预检不会创建业务对象。确认后，将按此固定快照与模型一次提交全部对象。</p><Button variant="primary" disabled={!value.canAct||Boolean(current?.busy)} onClick={()=>void act('apply')}>确认物化对象</Button></>}
 {status==='unknown'&&<p>提交结果尚未确认。请核对同一操作，不会自动重试物化。</p>}
 {(status==='unknown'||status==='committed')&&<Button variant="outline" disabled={!value.canAct||Boolean(current?.busy)} onClick={()=>void act('reconcile')}>核对物化回执</Button>}
 {outcome?.state==='committed'&&<p className="moo-mapping-receipt">{outcome.receipt.kind} · {outcome.receipt.entityId} · 修订 {outcome.receipt.revision}</p>}{(outcome?.state==='rejected'||outcome?.state==='conflict')&&<p role="alert">{outcome.code}</p>}
 {onRecheck&&status!=='unknown'&&<Button variant="outline" disabled={Boolean(current?.busy)} onClick={()=>onRecheck(value)}>选择新快照复检</Button>}{onOpenSemantic&&status==='committed'&&<Button variant="primary" onClick={onOpenSemantic}>查看本体数据与来源</Button>}
 </section>;
}
export function MappingRunPanel({service,identityKey,mode='runs',integration,onOpenDataset,onOpenSemantic,dataService,onOpenAsset}:{service:DataMappingService;identityKey?:string;mode?:'runs'|'governance';integration?:DataIntegrationService;onOpenDataset?:(id:string)=>void;onOpenSemantic?:()=>void;dataService?:DataService;onOpenAsset?:(id:string)=>void}){
 const {Button}=useWorkbenchUI(),owner=useMappingOwner(service,identityKey,mode),[page,setPage]=useState(1),[govPage,setGovPage]=useState(1),[epoch,setEpoch]=useState(0);
 const pageSize=20;
 const [datasetId,setDatasetId]=useState(''),[runStatus,setRunStatus]=useState(''),[view,setView]=useState<'active'|'resolved'>('active');
 const [state,setState]=useState<{owner:typeof owner;page:number;epoch:number;items?:MappingRun[];total?:number;scanned?:number;runTotal?:number;error?:string}|null>(null),[selection,setSelection]=useState<{owner:typeof owner;run:MappingRun;recheck?:boolean}|null>(null);
 const [http,setHttp]=useState<{owner:typeof owner;integration:DataIntegrationService;items?:DataDataset[];error?:string}|null>(null);
 const [httpRuns,setHttpRuns]=useState<{owner:typeof owner;integration:DataIntegrationService;value?:{items:DataIntegrationRunListItem[];total:number};error?:string}|null>(null);
 const [httpFailed,setHttpFailed]=useState<{owner:typeof owner;integration:DataIntegrationService;value?:{items:DataIntegrationRunListItem[];total:number};error?:string}|null>(null);
 const [imports,setImports]=useState<{owner:DataService;items?:DataAsset[];error?:string}|null>(null);
 const [operations,setOperations]=useState<{owner:DataService;items?:DataOperation[];error?:string}|null>(null);
 const [governance,setGovernance]=useState<{owner:DataService;report?:DataGovernanceReport;error?:string}|null>(null);
 const [schedules,setSchedules]=useState<{owner:DataIntegrationService;value?:DataScheduleList;error?:string}|null>(null);
 const current=state?.owner===owner&&state.epoch===epoch&&(mode==='governance'||state.page===page)?state:null,selected=selection?.owner===owner?selection:null;
 const scope=datasetId?{datasetId}:undefined;
 useEffect(()=>{
  const abort=new AbortController(),signal=AbortSignal.any([owner.abort.signal,abort.signal]);
  if(mode==='governance'){
   void(async()=>{
    const pageSizeScan=50,maxPages=20,scanned:MappingRun[]=[];
    const first=await service.runs({page:1,pageSize:pageSizeScan,...scope},signal);
    if(signal.aborted)return;
    const runTotal=first.total;scanned.push(...first.items);
    const pages=Math.min(maxPages,Math.max(1,Math.ceil(runTotal/pageSizeScan)));
    if(pages>1){
     const rest=await Promise.all(Array.from({length:pages-1},(_,index)=>service.runs({page:index+2,pageSize:pageSizeScan,...scope},signal)));
     if(signal.aborted)return;
     for(const value of rest)scanned.push(...value.items);
    }
    const count=Math.min(scanned.length,runTotal||scanned.length);
    const problems=scanned.filter(r=>r.summary.issueCount>0||Boolean(r.comparison));
    if(!signal.aborted)setState({owner,epoch,items:problems,page:1,total:problems.length,scanned:count,runTotal:runTotal||scanned.length});
   })().catch(error=>{if(!signal.aborted)setState({owner,epoch,page:1,error:mappingError(error)});});
  }else{
   void service.runs({page,pageSize,...scope,...(runStatus?{status:runStatus as MappingRun['status']}:{})},signal).then(value=>{if(!signal.aborted)setState({owner,epoch,items:value.items,page:value.page,total:value.total});},error=>{if(!signal.aborted)setState({owner,page,epoch,error:mappingError(error)});});
  }
  return()=>abort.abort();
 },[owner,page,epoch,mode,datasetId,runStatus]);
 useEffect(()=>{if(!integration)return;const abort=new AbortController(),signal=AbortSignal.any([owner.abort.signal,abort.signal]);
  void integration.datasets(signal).then(value=>{if(!signal.aborted)setHttp({owner,integration,items:value.items});},error=>{if(!signal.aborted)setHttp({owner,integration,error:mappingError(error)});});
  if(mode==='runs')void integration.runs({page:1,pageSize:20,...scope,status:runStatus?runStatus as DataIntegrationRunListItem['status']:undefined},signal).then(value=>{if(!signal.aborted)setHttpRuns({owner,integration,value:{items:value.items,total:value.total}});},error=>{if(!signal.aborted)setHttpRuns({owner,integration,error:mappingError(error)});});
  else void integration.runs({page:1,pageSize:20,...scope,status:'failed'},signal).then(value=>{if(!signal.aborted)setHttpFailed({owner,integration,value:{items:value.items,total:value.total}});},error=>{if(!signal.aborted)setHttpFailed({owner,integration,error:mappingError(error)});});
  return()=>abort.abort();
 },[owner,integration,epoch,runStatus,mode,datasetId]);
 useEffect(()=>{
  if(mode!=='runs'||typeof dataService?.list!=='function')return;const abort=new AbortController();
  void dataService.list({page:1,pageSize:50},abort.signal).then(value=>{if(!abort.signal.aborted)setImports({owner:dataService,items:[...value.items].sort((a,b)=>Date.parse(b.createdAt)-Date.parse(a.createdAt)).slice(0,10)});},error=>{if(!abort.signal.aborted)setImports({owner:dataService,error:mappingError(error)});});
  return()=>abort.abort();
 },[mode,dataService,epoch]);
 useEffect(()=>{
  if(mode!=='governance'||typeof dataService?.governance!=='function')return;const abort=new AbortController();
  void dataService.governance({staleAfterHours:24},abort.signal).then(value=>{if(!abort.signal.aborted)setGovernance({owner:dataService,report:value});},error=>{if(!abort.signal.aborted)setGovernance({owner:dataService,error:mappingError(error)});});
  return()=>abort.abort();
 },[mode,dataService,epoch]);
 useEffect(()=>{
  if(mode!=='runs'||!integration||typeof integration.schedules!=='function')return;const abort=new AbortController();
  void integration.schedules(abort.signal).then(value=>{if(!abort.signal.aborted)setSchedules({owner:integration,value});},error=>{if(!abort.signal.aborted)setSchedules({owner:integration,error:mappingError(error)});});
  return()=>abort.abort();
 },[mode,integration,epoch]);
 useEffect(()=>{
  if(mode!=='runs'||typeof dataService?.operations!=='function')return;const abort=new AbortController();
  void dataService.operations({limit:20},abort.signal).then(value=>{if(!abort.signal.aborted)setOperations({owner:dataService,items:value.items});},error=>{if(!abort.signal.aborted)setOperations({owner:dataService,error:mappingError(error)});});
  return()=>abort.abort();
 },[mode,dataService,epoch]);
 const allItems=current?.items??[],activeItems=allItems.filter(run=>!run.comparison||run.comparison.remaining>0),resolvedItems=allItems.filter(run=>run.comparison&&run.comparison.remaining===0);
 const govItems=view==='active'?activeItems:resolvedItems,govTotal=govItems.length,govPages=Math.max(1,Math.ceil(govTotal/pageSize)),govCurrent=Math.min(govPage,govPages),items=mode==='governance'?govItems.slice((govCurrent-1)*pageSize,govCurrent*pageSize):allItems,total=mode==='governance'?govTotal:current?.total??0;
 const truncation=current?.scanned!==undefined&&current.runTotal!==undefined&&current.scanned<current.runTotal?`已扫描前 ${dataNumber(current.scanned)} / 共 ${dataNumber(current.runTotal)} 次运行，仅列出其中的问题与复检记录。`:'';
 const failed=httpFailed?.owner===owner&&httpFailed.integration===integration?httpFailed:null;
 return <section className="moo-mapping moo-data-workspace" data-metaontoos-scroll><header className="moo-dc-page-head"><div><p className="moo-dc-eyebrow">{mode==='governance'?'数据中心 / 待处理':'数据中心 / 运行记录'}</p><h1>{mode==='governance'?'待处理':'运行记录'}</h1><p className="moo-dc-description">{mode==='governance'?'先看清问题影响，再沿着当前数据完成处理与核对。':'查看导入、检查、更新和业务关联的过程，核对每一次结果。'}</p></div><Button size="sm" variant="outline" onClick={()=>{setEpoch(v=>v+1);setGovPage(1);setPage(1);}}>刷新列表</Button></header>
  <div className="moo-dc-tools moo-dc-run-filters">{mode==='governance'?<><label>数据范围<NativeSelect name="issue-dataset" value={datasetId} onChange={event=>{setDatasetId(event.target.value);setGovPage(1);setSelection(null);}}><option value="">全部数据</option>{(http?.items??[]).map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</NativeSelect></label>{current?.items&&<div className="moo-dc-seg" role="group" aria-label="待处理分类"><Button size="sm" variant={view==='active'?'primary':'ghost'} aria-pressed={view==='active'} onClick={()=>{setView('active');setGovPage(1);setSelection(null);}}>需要处理 {dataNumber(activeItems.length)}</Button><Button size="sm" variant={view==='resolved'?'primary':'ghost'} aria-pressed={view==='resolved'} onClick={()=>{setView('resolved');setGovPage(1);setSelection(null);}}>已解决 {dataNumber(resolvedItems.length)}</Button></div>}</> :<><label>运行状态<NativeSelect name="run-status" value={runStatus} onChange={event=>{setRunStatus(event.target.value);setPage(1);setSelection(null);}}><option value="">全部状态</option>{Object.entries(names).map(([key,label])=><option key={key} value={key}>{label}</option>)}</NativeSelect></label><label>数据范围<NativeSelect name="run-dataset" value={datasetId} onChange={event=>{setDatasetId(event.target.value);setPage(1);setSelection(null);}}><option value="">全部数据</option>{(http?.items??[]).map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</NativeSelect></label></>}</div>
  {current?.error&&<p role="alert">{current.error}</p>}{truncation&&<p className="moo-data-muted" role="status">{truncation}</p>}{!current&&<p role="status">正在读取映射运行…</p>}
  {mode==='governance'&&dataService&&governance?.owner===dataService&&<section className="moo-dc-panel"><h2>来源覆盖与时效</h2><p className="moo-data-muted">覆盖按当前模型快照计算；时效按最近一次成功的数据获取运行计算。</p>{governance.error&&<p role="alert" className="moo-data-error">{governance.error}</p>}{governance.report&&<><p className="moo-dc-run-meta">模型来源 {governance.report.modelSource} · 修订 {dataNumber(governance.report.modelRevision??0)}</p>{governance.report.coverage?<p className="moo-dc-run-meta">来源覆盖：{dataNumber(governance.report.coverage.summary.covered)} / {dataNumber(governance.report.coverage.summary.externalProperties)} 个外部属性；未覆盖 {dataNumber(governance.report.coverage.summary.uncovered)}</p>:<p role="status">覆盖暂不可用：{governance.report.coverageReason??'模型读取未就绪'}。</p>}{governance.report.coverage&&governance.report.coverage.items.length>0&&<ul className="moo-dc-run-list">{governance.report.coverage.items.map(item=><li key={item.objectId+':'+item.propertyId}><span className="moo-dc-run-title"><strong>{item.objectName} · {item.propertyName}</strong><small>{item.required?'必填属性':'可选属性'}</small></span><DcTag tone="warning">未覆盖</DcTag></li>)}</ul>}{governance.report.freshness.items.length>0&&<p className="moo-dc-run-meta">时效：{dataNumber(governance.report.freshness.stale)} / {dataNumber(governance.report.freshness.items.length)} 个数据集超过 {dataNumber(governance.report.freshness.staleAfterHours)} 小时未成功更新</p>}{governance.report.freshness.items.filter(item=>item.stale).length>0&&<ul className="moo-dc-run-list">{governance.report.freshness.items.filter(item=>item.stale).map(item=><li key={item.id}><span className="moo-dc-run-title"><strong>{item.name}</strong><small>{item.id}</small></span><DcTag tone="warning">已过期</DcTag><span className="moo-dc-run-meta">{item.ageHours===null?'从未成功':`${dataNumber(item.ageHours)} 小时前`}</span></li>)}</ul>}</>}</section>}
  {mode==='governance'&&failed?.value&&failed.value.items.length>0&&<section className="moo-dc-panel moo-dc-http-runs"><h2>数据更新未完成</h2><p className="moo-data-muted">{dataNumber(failed.value.total)} 次来源更新失败，上一成功版本仍可查看。</p><ul className="moo-dc-run-list">{failed.value.items.map(run=><li key={run.id}><button type="button" className="moo-dc-run-title" onClick={()=>onOpenDataset?.(run.datasetId)}><strong>{run.datasetName}</strong><small>{run.kind==='sync'?'同步副本':'按需查询'} · {run.id}</small></button><DcTag tone="warning">更新未完成</DcTag><span className="moo-dc-run-meta">{run.error?.message??'来源更新失败'}</span><time>{dataDate(run.startedAt)}</time></li>)}</ul></section>}
  {mode==='governance'&&failed?.error&&<p role="alert" className="moo-data-error">{failed.error}</p>}
  {current?.items&&<section className="moo-dc-panel moo-dc-runs-panel"><ul className="moo-dc-run-list">{items.map(r=>{const warning=r.summary.issueCount>0||['blocked','conflict','unknown','rejected'].includes(r.status),good=r.status==='committed';return <li key={r.id}><button type="button" className="moo-dc-run-title" onClick={()=>setSelection({owner,run:r})}><strong>{r.comparison?'复检':mode==='governance'?'预检':'业务关联'} · {r.plan.typeId}</strong><small>{r.id}</small></button><DcTag tone={warning?'warning':good?'good':'neutral'}>{names[r.status]}</DcTag><span className="moo-dc-run-meta">{r.comparison?`已解决 ${r.comparison.resolved} · 仍有问题 ${r.comparison.remaining} · 未匹配 ${r.comparison.unmatched}`:`问题 ${r.summary.issueCount} · 记录 ${r.summary.totalRows}`}</span><time>{dataDate(r.createdAt)}</time></li>;})}</ul>{items.length===0&&<p role="status">{mode==='governance'?(view==='resolved'?'还没有已解决的问题。':'本页没有问题或复检运行。'):'本页没有映射运行。'}</p>}<nav aria-label="映射运行分页">{mode==='governance'?<><Button size="sm" variant="outline" disabled={govCurrent<=1} onClick={()=>{setGovPage(govCurrent-1);setSelection(null);}}>上一页</Button><span>第 {dataNumber(govCurrent)} / {dataNumber(govPages)} 页 · 共 {dataNumber(govTotal)} 项</span><Button size="sm" variant="outline" disabled={govCurrent>=govPages} onClick={()=>{setGovPage(govCurrent+1);setSelection(null);}}>下一页</Button></>:<><Button size="sm" variant="outline" disabled={page<=1} onClick={()=>{setPage(p=>p-1);setSelection(null);}}>上一页</Button><span>第 {page} 页 · 共 {dataNumber(total)} 项</span><Button size="sm" variant="outline" disabled={page*pageSize>=total} onClick={()=>{setPage(p=>p+1);setSelection(null);}}>下一页</Button></>}</nav></section>}
  {selected&&(selected.recheck?<DataMappingPanel key={'recheck-'+selected.run.id} service={service} identityKey={identityKey} previousRun={selected.run} onOpenDataset={onOpenDataset} onOpenSemantic={onOpenSemantic}/>:<MappingRunDetails key={selected.run.id} service={service} identityKey={identityKey} run={selected.run} onOpenDataset={onOpenDataset} onOpenSemantic={onOpenSemantic} onRecheck={run=>setSelection({owner,run,recheck:true})}/>)}
  {mode==='runs'&&integration&&schedules?.owner===integration&&<section className="moo-dc-panel"><h2>定时同步计划</h2><p className="moo-data-muted">按数据集声明的间隔计算到期时间；外部调度器读取此列表并调用同一幂等运行。</p>{schedules.error&&<p role="alert" className="moo-data-error">{schedules.error}</p>}{schedules.value&&(schedules.value.items.length?<ul className="moo-dc-run-list">{schedules.value.items.map(item=><li key={item.datasetId}><span className="moo-dc-run-title"><strong>{item.name}</strong><small>每 {dataNumber(item.intervalMinutes)} 分钟</small></span><DcTag tone={item.due?'warning':'neutral'}>{item.due?'已到期':'未到期'}</DcTag><span className="moo-dc-run-meta">{item.lastSuccessAt?`最近成功 ${dataDate(item.lastSuccessAt)}`:'从未成功'}{item.nextDueAt?` · 下次 ${dataDate(item.nextDueAt)}`:''}</span></li>)}</ul>:<p role="status">没有启用定时同步的数据集。</p>)}</section>}
  {mode==='runs'&&integration&&httpRuns?.owner===owner&&httpRuns.integration===integration&&<section className="moo-dc-panel moo-dc-http-runs"><h2>数据获取运行</h2><p className="moo-data-muted">HTTP 同步与查询的每次运行都保留在对应数据集中。</p>{httpRuns.error&&<p role="alert">{httpRuns.error}</p>}{httpRuns.value&&<><ul className="moo-dc-run-list">{httpRuns.value.items.map(r=><li key={r.id}><button type="button" className="moo-dc-run-title" onClick={()=>onOpenDataset?.(r.datasetId)}><strong>{r.datasetName}</strong><small>{r.kind==='sync'?'同步副本':'按需查询'} · {r.id}</small></button><DcTag tone={r.status==='succeeded'?'good':r.status==='failed'?'warning':'neutral'}>{runStatusLabel(r.status)}</DcTag><span className="moo-dc-run-meta">{dataNumber(r.rowCount)} 条记录</span><time>{dataDate(r.startedAt)}</time></li>)}</ul>{!httpRuns.value.items.length&&<p role="status">没有符合条件的数据获取运行。</p>}</>}</section>}
  {mode==='runs'&&dataService&&operations?.owner===dataService&&<section className="moo-dc-panel"><h2>统一运行视图</h2><p className="moo-data-muted">业务关联与数据获取在同一时间线上；定义、运行、尝试与回执并列显示。</p>{operations.error&&<p role="alert" className="moo-data-error">{operations.error}</p>}{operations.items&&<><ul className="moo-dc-run-list">{operations.items.map(item=><li key={item.source+':'+item.id}><span className="moo-dc-run-title"><strong>{item.source==='mapping'?'业务关联':'数据获取'} · {item.label||item.kind}</strong><small>{item.id} · 第 {dataNumber(item.attempt)} 次尝试</small></span><DcTag tone={item.problem?'warning':item.status==='committed'||item.status==='succeeded'?'good':'neutral'}>{item.status}</DcTag><span className="moo-dc-run-meta">{item.rowCount!==null?`${dataNumber(item.rowCount)} 条` : item.kind}{item.problem?` · ${item.problem}`:''}{item.operationId?` · ${item.operationId}`:''}</span><time>{dataDate(item.at)}</time></li>)}</ul>{!operations.items.length&&<p role="status">还没有运行记录。</p>}</>}</section>}
  {mode==='runs'&&dataService&&imports?.owner===dataService&&<section className="moo-dc-panel"><h2>数据导入记录</h2><p className="moo-data-muted">最近保存的数据文件或接口数据集；完整运行仍保留在对应数据中。</p>{imports.error&&<p role="alert" className="moo-data-error">{imports.error}</p>}{imports.items&&<><ul className="moo-dc-run-list">{imports.items.map(asset=><li key={asset.id}><button type="button" className="moo-dc-run-title" onClick={()=>onOpenAsset?.(asset.id)}><strong>{asset.name}</strong><small>{asset.sourceName} · {asset.kind==='table'?asset.sheet:'文本资料'}</small></button><DcTag tone={asset.status==='disabled'?'neutral':'good'}>{asset.status==='disabled'?'已停用':'已保存'}</DcTag><span className="moo-dc-run-meta">{dataNumber(asset.rowCount)} {asset.kind==='table'?'条记录':'个段落'}</span><time>{dataDate(asset.createdAt)}</time></li>)}</ul>{!imports.items.length&&<p role="status">还没有保存的数据。</p>}</>}</section>}
 </section>;
}
