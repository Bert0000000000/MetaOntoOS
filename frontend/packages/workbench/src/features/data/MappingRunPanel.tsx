import React,{useEffect,useRef,useState} from 'react';
import type {DataMappingService,MappingOutcome,MappingRun} from '../../contracts/data-mapping.ts';
import type {DataIntegrationService,DataDataset} from '../../contracts/data-integration.ts';
import {useWorkbenchUI} from '../../ui/WorkbenchUI';
import {DataMappingPanel} from './DataMappingPanel';
import {mappingError,useMappingOwner} from './mapping-state';
import {dataNumber} from './DataAssetViews';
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
 return <section className="moo-mapping-run" aria-label="映射运行详情"><header><h2>映射运行 · {names[status]}</h2><Button size="sm" variant="outline" disabled={Boolean(current?.busy)} onClick={()=>void read()}>重新读取运行</Button></header><p className="moo-mapping-id">{value.id}</p><p role="status">{names[status]} · 运行修订 {value.revision}</p><p>总记录 {s.totalRows} · 有效 {s.validRows} · 问题 {s.issueCount} · 创建 {s.createCount} · 更新 {s.updateCount}</p><dl className="moo-mapping-facts"><dt>来源快照</dt><dd>{value.plan.sourceRunId}</dd><dt>模型／类型</dt><dd>{value.plan.model.modelId} / {value.plan.model.version} / {value.plan.typeId}</dd><dt>主键列</dt><dd>{value.plan.identityColumnId}</dd><dt>操作</dt><dd>{value.operationId}</dd></dl>
 {onOpenDataset&&<Button size="sm" variant="ghost" onClick={()=>onOpenDataset(value.plan.datasetId)}>查看来源数据集与 HTTP 运行</Button>}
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
export function MappingRunPanel({service,identityKey,mode='runs',integration,onOpenDataset,onOpenSemantic}:{service:DataMappingService;identityKey?:string;mode?:'runs'|'governance';integration?:DataIntegrationService;onOpenDataset?:(id:string)=>void;onOpenSemantic?:()=>void}){
 const {Button}=useWorkbenchUI(),owner=useMappingOwner(service,identityKey,mode),[page,setPage]=useState(1),[govPage,setGovPage]=useState(1),[epoch,setEpoch]=useState(0);
 const pageSize=20;
 const [state,setState]=useState<{owner:typeof owner;page:number;epoch:number;items?:MappingRun[];total?:number;scanned?:number;runTotal?:number;error?:string}|null>(null),[selection,setSelection]=useState<{owner:typeof owner;run:MappingRun;recheck?:boolean}|null>(null);
 const [http,setHttp]=useState<{owner:typeof owner;integration:DataIntegrationService;items?:DataDataset[];error?:string}|null>(null);
 const current=state?.owner===owner&&state.epoch===epoch&&(mode==='governance'||state.page===page)?state:null,selected=selection?.owner===owner?selection:null;
 useEffect(()=>{
  const abort=new AbortController(),signal=AbortSignal.any([owner.abort.signal,abort.signal]);
  if(mode==='governance'){
   void(async()=>{
    const pageSizeScan=50,maxPages=20,items:MappingRun[]=[];
    const first=await service.runs({page:1,pageSize:pageSizeScan},signal);
    if(signal.aborted)return;
    const runTotal=first.total;items.push(...first.items);
    const pages=Math.min(maxPages,Math.max(1,Math.ceil(runTotal/pageSizeScan)));
    if(pages>1){
     const rest=await Promise.all(Array.from({length:pages-1},(_,index)=>service.runs({page:index+2,pageSize:pageSizeScan},signal)));
     if(signal.aborted)return;
     for(const value of rest)items.push(...value.items);
    }
    const scanned=Math.min(items.length,runTotal||items.length);
    const problems=items.filter(r=>r.summary.issueCount>0||Boolean(r.comparison));
    if(!signal.aborted)setState({owner,epoch,items:problems,page:1,total:problems.length,scanned,runTotal:runTotal||items.length});
   })().catch(error=>{if(!signal.aborted)setState({owner,epoch,page:1,error:mappingError(error)});});
  }else{
   void service.runs({page,pageSize},signal).then(value=>{if(!signal.aborted)setState({owner,epoch,items:value.items,page:value.page,total:value.total});},error=>{if(!signal.aborted)setState({owner,page,epoch,error:mappingError(error)});});
  }
  return()=>abort.abort();
 },[owner,page,epoch,mode]);
 useEffect(()=>{if(mode!=='runs'||!integration)return;const abort=new AbortController(),signal=AbortSignal.any([owner.abort.signal,abort.signal]);void integration.datasets(signal).then(value=>{if(!signal.aborted)setHttp({owner,integration,items:value.items});},error=>{if(!signal.aborted)setHttp({owner,integration,error:mappingError(error)});});return()=>abort.abort();},[owner,integration,epoch]);
 const allItems=current?.items??[],total=current?.total??0,govPages=Math.max(1,Math.ceil(total/pageSize)),govCurrent=Math.min(govPage,govPages),items=mode==='governance'?allItems.slice((govCurrent-1)*pageSize,govCurrent*pageSize):allItems;
 const truncation=current?.scanned!==undefined&&current.runTotal!==undefined&&current.scanned<current.runTotal?`已扫描前 ${dataNumber(current.scanned)} / 共 ${dataNumber(current.runTotal)} 次运行，仅列出其中的问题与复检记录。`:'';
 return <section className="moo-mapping moo-data-workspace" data-metaontoos-scroll><header className="moo-data-heading"><div><h1>{mode==='governance'?'数据治理':'运行中心'}</h1><p>{mode==='governance'?'完整快照的实际预检问题与新版本复检记录。':'平台保存的映射运行、物化回执与 HTTP 数据集运行入口。'}</p></div><Button size="sm" variant="outline" onClick={()=>{setEpoch(v=>v+1);setGovPage(1);setPage(1);}}>刷新运行列表</Button></header>{current?.error&&<p role="alert">{current.error}</p>}{truncation&&<p className="moo-data-muted" role="status">{truncation}</p>}{!current&&<p role="status">正在读取映射运行…</p>}{current?.items&&<><ul className="moo-mapping-runs">{items.map(r=><li key={r.id}><Button size="sm" variant="ghost" onClick={()=>setSelection({owner,run:r})}>{r.id}</Button><span>{names[r.status]}</span><small>{r.plan.typeId} · 问题 {r.summary.issueCount} · {r.createdAt}</small></li>)}</ul>{items.length===0&&<p role="status">本页没有{mode==='governance'?'问题或复检':'映射'}运行。</p>}<nav aria-label="映射运行分页">{mode==='governance'?<><Button size="sm" variant="outline" disabled={govCurrent<=1} onClick={()=>{setGovPage(govCurrent-1);setSelection(null);}}>上一页</Button><span>第 {dataNumber(govCurrent)} / {dataNumber(govPages)} 页 · 共 {dataNumber(total)} 项</span><Button size="sm" variant="outline" disabled={govCurrent>=govPages} onClick={()=>{setGovPage(govCurrent+1);setSelection(null);}}>下一页</Button></>:<><Button size="sm" variant="outline" disabled={page<=1} onClick={()=>{setPage(p=>p-1);setSelection(null);}}>上一页</Button><span>第 {page} 页 · 共 {dataNumber(total)} 项</span><Button size="sm" variant="outline" disabled={page*pageSize>=total} onClick={()=>{setPage(p=>p+1);setSelection(null);}}>下一页</Button></>}</nav></>}
 {selected&&(selected.recheck?<DataMappingPanel key={'recheck-'+selected.run.id} service={service} identityKey={identityKey} previousRun={selected.run} onOpenDataset={onOpenDataset} onOpenSemantic={onOpenSemantic}/>:<MappingRunDetails key={selected.run.id} service={service} identityKey={identityKey} run={selected.run} onOpenDataset={onOpenDataset} onOpenSemantic={onOpenSemantic} onRecheck={run=>setSelection({owner,run,recheck:true})}/>)}
 {mode==='runs'&&integration&&http?.owner===owner&&http.integration===integration&&<section><h2>HTTP 同步与查询</h2><p>各次 HTTP 运行与快照保存在对应数据集中。</p>{http.error&&<p role="alert">{http.error}</p>}<ul className="moo-mapping-runs">{http.items?.map(d=><li key={d.id}><Button size="sm" variant="ghost" onClick={()=>onOpenDataset?.(d.id)}>{d.name}</Button><span>{d.mode==='copy'?'同步副本':'按需查询'}</span></li>)}</ul></section>}
 </section>;
}
