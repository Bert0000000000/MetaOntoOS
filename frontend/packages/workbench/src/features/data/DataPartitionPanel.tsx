import React,{useEffect,useRef,useState} from 'react';
import type {DataBackfill,DataDataset,DataDatasetPartitionList,DataIntegrationService} from '../../contracts/data-integration.ts';
import {useWorkbenchUI} from '../../ui/WorkbenchUI';
import {integrationError} from './DataIntegrationViews';
import {dataDate,dataNumber} from './DataAssetViews';
import {DcTag} from './DataCenterUI';

const backfillLabel=(value:string)=>({queued:'待执行',running:'执行中',succeeded:'已完成',failed:'有失败分区',cancelled:'已取消'} as Record<string,string>)[value]??value;
const partitionLabel=(value:string)=>({queued:'待执行',running:'更新中',succeeded:'已完成',failed:'失败',cancelled:'已取消',interrupted:'已中断',pending:'等待中'} as Record<string,string>)[value]??value;
const tone=(value:string):'good'|'warning'|'neutral'=>value==='succeeded'?'good':value==='failed'||value==='cancelled'?'warning':'neutral';
const MAX_DAYS=31;
const dayMs=86_400_000;
/** Client-side mirror of the server bound; the server remains authoritative. */
function rangeProblem(start:string,end:string):string|undefined{
  if(!start||!end)return '请选择回填起止日期。';
  if(!/^\d{4}-\d{2}-\d{2}$/.test(start)||!/^\d{4}-\d{2}-\d{2}$/.test(end))return '请填写有效的日期。';
  const days=(Date.parse(end+'T00:00:00Z')-Date.parse(start+'T00:00:00Z'))/dayMs;
  if(!(days>0))return '结束日期必须晚于开始日期（结束日期不包含）。';
  if(days>MAX_DAYS)return `单次回填最多覆盖 ${MAX_DAYS} 天。`;
  return undefined;
}

/**
 * Partition list and bounded backfill control for one dataset. The panel never fabricates a
 * partition result: an empty partition is shown as a successful empty partition, and an
 * unconfigured dataset keeps its previous behaviour instead of offering a partial control.
 */
export function DataPartitionPanel({service,dataset,canManage,onOpenRun}:{service:DataIntegrationService;dataset:DataDataset;canManage:boolean;onOpenRun?:(runId:string)=>void}){
 const {Button}=useWorkbenchUI();
 const configured=Boolean(dataset.partitioning),id=dataset.id;
 const [epoch,setEpoch]=useState(0);
 const [partitions,setPartitions]=useState<{owner:DataIntegrationService;id:string;epoch:number;value?:DataDatasetPartitionList;error?:string}|null>(null);
 const [backfills,setBackfills]=useState<{owner:DataIntegrationService;id:string;epoch:number;value?:DataBackfill[];error?:string}|null>(null);
 const [form,setForm]=useState<{owner:DataIntegrationService;id:string;startDate:string;endDate:string;busy:boolean;error?:string;notice?:string}|null>(null);
 const [selected,setSelected]=useState<{owner:DataIntegrationService;id:string;value:DataBackfill}|null>(null);
 const [action,setAction]=useState<{owner:DataIntegrationService;id:string;busy?:string;error?:string;notice?:string}|null>(null);
 const request=useRef<{signature:string;id:string}|null>(null);
 const currentPartitions=partitions?.owner===service&&partitions.id===id&&partitions.epoch===epoch?partitions:null;
 const currentBackfills=backfills?.owner===service&&backfills.id===id&&backfills.epoch===epoch?backfills:null;
 const currentForm=form?.owner===service&&form.id===id?form:null,currentAction=action?.owner===service&&action.id===id?action:null;
 const currentSelected=selected?.owner===service&&selected.id===id?selected.value:null;
 useEffect(()=>{
  if(!configured)return;const abort=new AbortController();setPartitions({owner:service,id,epoch});setBackfills({owner:service,id,epoch});
  void service.partitions(id,{page:1,pageSize:20},abort.signal).then(value=>{if(!abort.signal.aborted)setPartitions({owner:service,id,epoch,value});},error=>{if(!abort.signal.aborted)setPartitions({owner:service,id,epoch,error:integrationError(error)});});
  void service.backfills(id,{page:1,pageSize:10},abort.signal).then(value=>{if(!abort.signal.aborted)setBackfills({owner:service,id,epoch,value:value.items});},error=>{if(!abort.signal.aborted)setBackfills({owner:service,id,epoch,error:integrationError(error)});});
  return()=>abort.abort();
 },[service,id,epoch,configured]);
 const active=currentBackfills?.value?.find(item=>item.state==='queued'||item.state==='running');
 useEffect(()=>{
  if(!active)return;const timer=setTimeout(()=>setEpoch(value=>value+1),1500);return()=>clearTimeout(timer);
 },[active?.id,active?.updatedAt,active?.state]);
 useEffect(()=>{setSelected(null);setAction(null);setForm(null);request.current=null;},[service,id]);
 async function create(){
  if(!canManage||currentForm?.busy)return;
  const startDate=currentForm?.startDate??'',endDate=currentForm?.endDate??'',problem=rangeProblem(startDate,endDate);
  if(problem){setForm({owner:service,id,startDate,endDate,busy:false,error:problem});return;}
  setForm({owner:service,id,startDate,endDate,busy:true});
  const signature=id+':'+dataset.revision+':'+startDate+':'+endDate;
  if(request.current?.signature!==signature)request.current={signature,id:crypto.randomUUID()};
  try{
   const value=await service.createBackfill(id,{requestId:request.current.id,revision:dataset.revision,startDate,endDate});
   request.current=null;setSelected({owner:service,id,value});
   setForm({owner:service,id,startDate:'',endDate:'',busy:false,notice:`已提交 ${dataNumber(value.plan.length)} 个分区的回填；分区将串行执行。`});
   setEpoch(value=>value+1);
  }catch(error){setForm({owner:service,id,startDate,endDate,busy:false,error:integrationError(error)+' 结果未确认，重试会核对同一次请求。'});}
 }
 async function run(verb:'cancel'|'retry',backfill:DataBackfill){
  if(currentAction?.busy)return;setAction({owner:service,id,busy:verb+':'+backfill.id});
  try{
   const value=await(verb==='cancel'?service.cancelBackfill(backfill.id):service.retryBackfill(backfill.id));
   setSelected({owner:service,id,value});
   setAction({owner:service,id,notice:verb==='cancel'?'已取消待执行分区；执行中的分区经既有运行取消语义中止。':'失败分区已重新排队，将串行重试。'});
   setEpoch(value=>value+1);
  }catch(error){setAction({owner:service,id,error:integrationError(error)});}
 }
 const show=(backfill:DataBackfill)=>setSelected({owner:service,id,value:backfill});
 return <section className="moo-data-contract" aria-label="分区与回填">
  <h2>分区与回填</h2>
  {!configured?<p className="moo-data-muted" role="status">此数据集未配置分区：运行与读取保持原有“最新可用版本”语义，不提供分区回填。分区需要数据库来源中已声明的 date / timestamp / timestamptz 列。</p>:<>
   <p className="moo-data-muted">按天分区：一个分区运行只保存该日记录；分区之间独立成功或失败，零行分区仍记为成功。回填按日串行执行，单次最多 {MAX_DAYS} 天；重复提交同一请求不会重复累计。</p>
   <div className="moo-data-inline-actions"><Button variant="outline" size="sm" onClick={()=>setEpoch(value=>value+1)}>刷新分区</Button></div>
   <h3>当前分区</h3>
   {!currentPartitions?<p role="status">正在读取分区…</p>:currentPartitions.error?<p role="alert" className="moo-data-error">{currentPartitions.error}</p>:!currentPartitions.value?.items.length?<p className="moo-data-muted" role="status">还没有分区运行。可在下方创建回填，或单独运行某一天。</p>:<ul className="moo-dc-run-list">{currentPartitions.value.items.map(item=><li key={item.key}><span className="moo-dc-run-title"><strong>{item.key}</strong><small>{item.emptyPartition?'空分区（成功）':`${dataNumber(item.rowCount??0)} 条`}</small></span><DcTag tone={tone(item.status)}>{partitionLabel(item.status)}</DcTag><span className="moo-dc-run-meta">{item.runId?`最新成功 ${item.completedAt?dataDate(item.completedAt):'—'}`:'尚无成功运行'}{item.status==='running'||item.status==='pending'?' · 有更新在进行':''}</span>{item.runId&&onOpenRun&&<Button size="sm" variant="ghost" onClick={()=>onOpenRun(item.runId!)}>查看记录</Button>}{item.status==='running'||item.status==='pending'?<Button size="sm" variant="ghost" onClick={()=>onOpenRun?.(item.latestRunId)}>查看运行</Button>:null}</li>)}</ul>}
   <h3>创建回填</h3>
   <form className="moo-data-inline-actions" onSubmit={event=>{event.preventDefault();void create();}} aria-label="创建回填">
    <label>开始日期<input type="date" name="backfill-start" value={currentForm?.startDate??''} onChange={event=>setForm({owner:service,id,startDate:event.target.value,endDate:currentForm?.endDate??'',busy:false})} disabled={Boolean(currentForm?.busy)||!canManage}/></label>
    <label>结束日期（不包含）<input type="date" name="backfill-end" value={currentForm?.endDate??''} onChange={event=>setForm({owner:service,id,startDate:currentForm?.startDate??'',endDate:event.target.value,busy:false})} disabled={Boolean(currentForm?.busy)||!canManage}/></label>
    <Button type="submit" variant="primary" disabled={Boolean(currentForm?.busy)||!canManage}>{currentForm?.busy?'正在提交…':'创建回填'}</Button>
   </form>
   <p className="moo-data-muted">最多 {MAX_DAYS} 天；结束日期不包含在范围内。{!canManage?' 创建回填需要完整数据读写权限。':''}</p>
   {currentForm?.error&&<p role="alert" className="moo-data-error">{currentForm.error}</p>}{currentForm?.notice&&<p role="status">{currentForm.notice}</p>}
   <h3>回填请求</h3>
   {!currentBackfills?<p role="status">正在读取回填…</p>:currentBackfills.error?<p role="alert" className="moo-data-error">{currentBackfills.error}</p>:!currentBackfills.value?.length?<p className="moo-data-muted" role="status">还没有回填请求。</p>:<ul className="moo-dc-run-list">{currentBackfills.value.map(item=><li key={item.id}><button type="button" className="moo-dc-run-title" onClick={()=>show(item)}><strong>{item.startDate} → {item.endDate}</strong><small>{item.id} · {dataNumber(item.plan.length)} 个分区</small></button><DcTag tone={tone(item.state)}>{backfillLabel(item.state)}</DcTag><span className="moo-dc-run-meta">成功 {dataNumber(item.counts.succeeded)} · 失败 {dataNumber(item.counts.failed)} · 待执行 {dataNumber(item.counts.queued+item.counts.running)}{item.state==='cancelled'?` · 已取消 ${dataNumber(item.counts.cancelled)}`:''}</span><time>{dataDate(item.createdAt)}</time><div className="moo-data-inline-actions"><Button size="sm" variant="ghost" onClick={()=>show(item)}>详情</Button>{(item.state==='queued'||item.state==='running')&&<Button size="sm" variant="outline" disabled={Boolean(currentAction?.busy)||!canManage} onClick={()=>void run('cancel',item)}>取消</Button>}{item.state==='failed'&&<Button size="sm" variant="outline" disabled={Boolean(currentAction?.busy)||!canManage} onClick={()=>void run('retry',item)}>重试失败分区</Button>}</div></li>)}</ul>}
   {currentAction?.error&&<p role="alert" className="moo-data-error">{currentAction.error}</p>}{currentAction?.notice&&<p role="status">{currentAction.notice}</p>}
   {currentSelected&&<div className="moo-data-contract" aria-label="回填详情"><h3>回填详情 · {backfillLabel(currentSelected.state)}</h3><dl className="moo-data-facts"><div><dt>范围</dt><dd>{currentSelected.startDate} → {currentSelected.endDate}（不包含）</dd></div><div><dt>分区</dt><dd>成功 {dataNumber(currentSelected.counts.succeeded)} · 失败 {dataNumber(currentSelected.counts.failed)} · 待执行 {dataNumber(currentSelected.counts.queued)}</dd></div><div><dt>请求</dt><dd>{currentSelected.requestId}</dd></div></dl><ul className="moo-dc-run-list">{currentSelected.summary.map(item=><li key={item.key}><span className="moo-dc-run-title"><strong>{item.key}</strong><small>第 {dataNumber(item.attempt+1)} 次尝试</small></span><DcTag tone={tone(item.status)}>{partitionLabel(item.status)}</DcTag><span className="moo-dc-run-meta">{item.rowCount!==null?`${dataNumber(item.rowCount)} 条`:''}{item.status==='succeeded'&&item.rowCount===0?'空分区（成功）':''}{item.errorCode?` · ${item.errorCode}`:''}</span>{item.runId&&onOpenRun&&<Button size="sm" variant="ghost" onClick={()=>onOpenRun(item.runId!)}>查看运行</Button>}</li>)}</ul></div>}
  </>}
 </section>;
}
