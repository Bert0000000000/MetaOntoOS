import React,{useEffect,useRef,useState} from 'react';
import type {DataDatasetDetail,DataIntegrationRun,DataIntegrationService,DataPostgresSource} from '../../contracts/data-integration.ts';
import type {DataRowPage} from '../../contracts/data.ts';
import {useWorkbenchUI} from '../../ui/WorkbenchUI';
import {NativeSelect} from '../../ui/NativeSelect';
import {DataDatasetCreator} from './DataDatasetCreator';
import {DataPostgresDatasetCreator} from './DataPostgresDatasetCreator';
import {DataQualityPanel} from './DataQualityPanel';
import {DataSloPanel} from './DataSloPanel';
import {DataMetadataChangePanel} from './DataMetadataChangePanel';
import {DataPartitionPanel} from './DataPartitionPanel';
import {IntegrationRows,activeRun,contractChangeText,contractSummary,integrationError,integrationRunStatus} from './DataIntegrationViews';
import {dataDate,dataNumber} from './DataAssetViews';

export function DataDatasetPanel({service,datasetId,onBack,onChanged}:{service:DataIntegrationService;datasetId:string;onBack:()=>void;onChanged:()=>void}) {
  const {Button}=useWorkbenchUI();
  const [epoch,setEpoch]=useState(0),[state,setState]=useState<{owner:DataIntegrationService;id:string;epoch:number;value?:DataDatasetDetail;error?:string}|null>(null);
  const [selection,setSelection]=useState<{owner:DataIntegrationService;datasetId:string;id:string}|null>(null),[page,setPage]=useState(1),[pageSize,setPageSize]=useState(20),[rowsEpoch,setRowsEpoch]=useState(0);
  const [rowState,setRowState]=useState<{owner:DataIntegrationService;key:string;value?:DataRowPage;error?:string}|null>(null),[action,setAction]=useState<{owner:DataIntegrationService;id:string;busy:boolean;error?:string;retry?:boolean}|null>(null),[editing,setEditing]=useState(false);
  const operation=useRef<AbortController|null>(null),requestId=useRef<{signature:string;id:string}|null>(null);
  const current=state?.owner===service&&state.id===datasetId&&state.epoch===epoch?state:null,detail=current?.value,dataset=detail?.dataset;
  const active=detail?.runs.find(r=>activeRun(r.status));
  const available=dataset?.mode==='copy'?dataset.currentRunId:dataset?.lastQueryRunId;
  const chosen=selection?.owner===service&&selection.datasetId===datasetId?selection.id:available;
  const successful=detail?.runs.filter(r=>r.status==='succeeded')??[],selectedRun=successful.find(r=>r.id===chosen);
  // The server returns the newest 20 attempts; the current successful reference may be older.
  const runId=selectedRun?.id??(chosen&&chosen===available?chosen:undefined);
  const actionState=action?.owner===service&&action.id===datasetId?action:null;
  // The newest run (descending) records the freshest sync comparison; saves update the dataset one.
  const latestContractCheck=detail?.runs.find(r=>r.contract)?.contract??dataset?.contractCheck;
  const rowKey=[datasetId,runId,page,pageSize,rowsEpoch].join(':'),currentRows=rowState?.owner===service&&rowState.key===rowKey?rowState:null;
  const kind=dataset?.mode==='copy'?'sync':'query',isCopy=dataset?.mode==='copy',isPostgres=detail?.source.connector?.type==='postgresql';
  const sourceCurrent=detail&&detail.source.status==='active'&&detail.source.revision===dataset?.sourceRevision&&detail.source.check?.revision===dataset?.sourceRevision;
  useEffect(()=>{
    const abort=new AbortController();setState({owner:service,id:datasetId,epoch});
    void service.getDataset(datasetId,abort.signal).then(value=>{if(!abort.signal.aborted)setState({owner:service,id:datasetId,epoch,value});},reason=>{if(!abort.signal.aborted)setState({owner:service,id:datasetId,epoch,error:integrationError(reason)});});
    return()=>abort.abort();
  },[service,datasetId,epoch]);
  useEffect(()=>{setEditing(false);setSelection(null);setPage(1);setAction(null);requestId.current=null;return()=>operation.current?.abort();},[service,datasetId]);
  useEffect(()=>{
    if(!active)return;const abort=new AbortController();let timer:ReturnType<typeof setTimeout>;
    async function poll(){try{const value=await service.getRun(active!.id,abort.signal);if(abort.signal.aborted)return;if(activeRun(value.status)){setState(v=>v?.owner===service&&v.id===datasetId&&v.value?{...v,value:{...v.value,runs:v.value.runs.map(r=>r.id===value.id?value:r)}}:v);timer=setTimeout(poll,1500);}else{const next=await service.getDataset(datasetId,abort.signal);if(!abort.signal.aborted){setState({owner:service,id:datasetId,epoch,value:next});onChanged();}}}catch(reason){if(!abort.signal.aborted)setAction({owner:service,id:datasetId,busy:false,error:integrationError(reason)+' 运行状态尚未确认，请刷新运行。'});}}
    timer=setTimeout(()=>void poll(),1200);return()=>{clearTimeout(timer);abort.abort();};
  },[service,datasetId,epoch,active?.id]);
  useEffect(()=>{
    if(!runId||dataset?.status!=='active')return;
    const abort=new AbortController();setRowState({owner:service,key:rowKey});
    void service.rows(datasetId,{runId,page,pageSize},abort.signal).then(value=>{if(!abort.signal.aborted)setRowState({owner:service,key:rowKey,value});},reason=>{if(!abort.signal.aborted)setRowState({owner:service,key:rowKey,error:integrationError(reason)});});
    return()=>abort.abort();
  },[service,datasetId,rowKey,runId,dataset?.status]);
  async function start(){
    if(!dataset||actionState?.busy||active||!sourceCurrent||dataset.status!=='active'||isCopy&&!detail?.canManage)return;
    operation.current?.abort();const abort=new AbortController();operation.current=abort;setAction({owner:service,id:datasetId,busy:true});
    const signature=datasetId+':'+dataset.revision+':'+kind;if(requestId.current?.signature!==signature)requestId.current={signature,id:crypto.randomUUID()};
    try{const value=await service.startRun(datasetId,{requestId:requestId.current.id,revision:dataset.revision,kind},abort.signal);if(abort.signal.aborted)return;requestId.current=null;setState(v=>v?.owner===service&&v.id===datasetId&&v.value?{...v,value:{...v.value,runs:[value,...v.value.runs.filter(r=>r.id!==value.id)]}}:v);setAction({owner:service,id:datasetId,busy:false});setSelection(null);setPage(1);onChanged();if(!activeRun(value.status))setEpoch(e=>e+1);}
    catch(reason){if(!abort.signal.aborted)setAction({owner:service,id:datasetId,busy:false,error:integrationError(reason)+' 结果未确认，重试会核对同一次请求。',retry:true});}
  }
  async function manage(run:DataIntegrationRun,verb:'cancel'|'resume'){
    if(actionState?.busy)return;operation.current?.abort();const abort=new AbortController();operation.current=abort;setAction({owner:service,id:datasetId,busy:true});
    try{await (verb==='cancel'?service.cancelRun(run.id,{revision:run.revision},abort.signal):service.resumeRun(run.id,{revision:run.revision},abort.signal));if(!abort.signal.aborted){setAction({owner:service,id:datasetId,busy:false});setEpoch(e=>e+1);onChanged();}}
    catch(reason){if(!abort.signal.aborted)setAction({owner:service,id:datasetId,busy:false,error:integrationError(reason)+' 请刷新运行后核对最新状态。'});}
  }
  const close=()=>{operation.current?.abort();onBack();};
  return <section className="moo-data-workspace moo-data-dataset-workspace" data-metaontoos-scroll><header className="moo-data-heading"><div><Button variant="ghost" size="sm" onClick={close}>返回资产目录</Button><h1>{dataset?.name??'数据集'}</h1><p>获取与运行 · {isCopy?'同步副本':'按需读取'}</p></div><div className="moo-data-inline-actions"><Button variant="outline" onClick={()=>{setEpoch(v=>v+1);setRowsEpoch(v=>v+1);}}>刷新运行</Button>{detail&&<Button variant="outline" disabled={!detail.canManage||actionState?.busy} onClick={()=>setEditing(true)}>编辑数据集</Button>}</div></header>
    {!current&&<p role="status">正在读取数据集…</p>}{current&&!detail&&!current.error&&<p role="status">正在读取数据集…</p>}{current?.error&&<p role="alert" className="moo-data-error">{current.error}</p>}
    {detail&&dataset&&<><p className="moo-data-description">{dataset.description||'尚未填写数据集说明。'}</p><dl className="moo-data-facts"><div><dt>{isPostgres?'数据库来源':'HTTP 来源'}</dt><dd>{detail.source.name}</dd></div><div><dt>配置修订</dt><dd>数据集 {dataset.revision} · 来源 {dataset.sourceRevision}</dd></div><div><dt>获取方式</dt><dd>{isCopy?'显式同步 · 本地副本版本':'显式查询 · 有界查询快照'}</dd></div><div><dt>状态</dt><dd>{dataset.status==='active'?'启用':'已停用'}</dd></div></dl>
      <section className="moo-data-contract" aria-label="数据契约">
        <h2>数据契约</h2>
        {dataset.contract?<>
          <dl className="moo-data-facts">
            <div><dt>契约版本</dt><dd>v{dataset.contract.version}</dd></div>
            <div><dt>兼容策略</dt><dd>{dataset.contract.compatPolicy==='strict'?'严格（strict）':'增量（additive）'}</dd></div>
            <div><dt>最新比较</dt><dd>{contractSummary(latestContractCheck)}</dd></div>
            <div><dt>历史版本</dt><dd>{dataNumber(detail.contractHistory?.length??0)} 个</dd></div>
          </dl>
          {latestContractCheck&&latestContractCheck.changes.length>0&&<ul className="moo-data-evidence">{latestContractCheck.changes.map((change,index)=><li key={change.kind+':'+(change.column??'')+':'+index}>{contractChangeText(change)}</li>)}</ul>}
          {dataset.contract.approvedAt&&<p className="moo-data-muted">最近一次破坏性变更批准：{dataDate(dataset.contract.approvedAt)}{dataset.contract.approvalReason?' · '+dataset.contract.approvalReason:''}</p>}
          <p className="moo-data-muted">strict 与 additive 都不阻断新增可空列；strict 额外记录提醒，additive 由策略自动纳入。删除列、类型变化、可空收窄、主键变化与列改名需要显式批准。</p>
        </>:<p className="moo-data-muted">尚未建立契约。保存数据集时会从当前结构生成版本 1；旧数据集在建立契约前维持原有行为。</p>}
      </section>
      <DataQualityPanel service={service} detail={detail} onSaved={value=>{setState({owner:service,id:datasetId,epoch,value});onChanged();}}/>
      <DataSloPanel service={service} detail={detail} onSaved={value=>{setState({owner:service,id:datasetId,epoch,value});onChanged();}}/>
      <DataMetadataChangePanel service={service} detail={detail} onSaved={value=>{setState({owner:service,id:datasetId,epoch,value});onChanged();}}/>
      <DataPartitionPanel service={service} dataset={dataset} canManage={detail.canManage} onOpenRun={runId=>{setSelection({owner:service,datasetId,id:runId});setPage(1);}}/>
      <p className="moo-data-scope">{isCopy?'只有完整成功的同步会更新当前副本；失败、取消和中断保留上一可用版本。':'本次查询只覆盖接口配置和运行边界，不表示源系统全量数据；查询快照不计为同步副本。'} 单次最多 20 页／2000 条／60 秒；源未提供一致性令牌时，不保证跨页事务快照。</p>
      {!sourceCurrent&&<p role="alert" className="moo-data-error">来源已停用、修订变化或检查失效。请在数据源中重新检查，再编辑数据集核对来源修订。</p>}
      <div className="moo-data-inline-actions"><Button variant="primary" disabled={actionState?.busy||Boolean(active)||dataset.status!=='active'||!sourceCurrent||isCopy&&!detail.canManage} onClick={()=>void start()}>{actionState?.busy?'正在提交…':isCopy?'同步来源':'查询来源'}</Button>{actionState?.retry&&<Button variant="outline" disabled={actionState.busy} onClick={()=>void start()}>{isCopy?'重试本次同步':'重试本次查询'}</Button>}{active&&<span role="status">{integrationRunStatus(active.status)} · {dataNumber(active.pageCount??0)} 页／{dataNumber(active.rowCount??0)} 条</span>}</div>
      {isCopy&&!detail.canManage&&<p className="moo-data-muted">同步副本需要完整数据读写权限。</p>}{actionState?.error&&<p role="alert" className="moo-data-error">{actionState.error}</p>}
      <div className="moo-data-run-layout"><section className="moo-data-run-history"><h2>运行记录</h2>{!detail.runs.length?<p className="moo-data-muted">尚无运行。{isCopy?'点击同步来源生成首个副本。':'点击查询来源取得本次快照。'}</p>:<ul className="moo-data-evidence">{detail.runs.map(r=><li key={r.id}><div className="moo-data-run-title"><strong>{r.kind==='sync'?'同步':'查询'} · {integrationRunStatus(r.status)}</strong><span>尝试 {r.attempt}/3</span></div><p>{dataDate(r.startedAt)}{r.finishedAt?' → '+dataDate(r.finishedAt):''}</p><p>{dataNumber(r.pageCount??0)} 页 · {dataNumber(r.rowCount??0)} 条 · {r.complete?'配置范围已完整读取':'尚未形成完整结果'}</p><p className="moo-data-muted">批次 {r.batchId??'—'} · 耗时 {dataNumber(r.durationMs??0)} ms · 来源修订 {r.sourceRevision??'—'} · 数据集修订 {r.datasetRevision??'—'}{r.partitionKey?` · 分区 ${r.partitionKey}`:''} · 来源快照 {r.sourceSnapshot?`${(r.sourceSnapshot.digest??'').slice(0,12)}…`:'旧记录无来源快照'}</p>{r.contract&&<p className="moo-data-muted">契约比较：{contractSummary(r.contract)}</p>}{r.error&&<p role="alert" className="moo-data-error">{r.error.message}（{r.error.code}）</p>}<div className="moo-data-inline-actions">{activeRun(r.status)&&<Button size="sm" variant="outline" disabled={actionState?.busy||r.kind==='sync'&&!detail.canManage} onClick={()=>void manage(r,'cancel')}>取消运行</Button>}{r.canResume&&<Button size="sm" variant="outline" disabled={actionState?.busy||r.kind==='sync'&&!detail.canManage} onClick={()=>void manage(r,'resume')}>从检查点恢复</Button>}{r.status==='succeeded'&&<Button size="sm" variant="ghost" aria-pressed={runId===r.id} onClick={()=>{setSelection({owner:service,datasetId,id:r.id});setPage(1);}}>查看此版本</Button>}</div></li>)}</ul>}</section>
      <section className="moo-data-run-records"><h2>{isCopy?'副本版本与记录':'查询快照与记录'}</h2>
        {dataset.status==='disabled'?<div className="moo-data-empty"><h3>数据集已停用</h3><p>重新启用后可读取已有版本。</p></div>:!runId?<div className="moo-data-empty"><h3>{isCopy?'尚未同步':'尚未查询'}</h3><p>{isCopy?'完成首次同步后显示可用副本。':'执行一次查询后显示本次有界查询快照。'}运行中的部分记录不会显示为空表或成功版本。</p></div>:<>
          <div className="moo-data-record-toolbar"><label>已完成版本<NativeSelect name="integration-run-version" value={runId} onChange={e=>{setSelection({owner:service,datasetId,id:e.target.value});setPage(1);}}>{!selectedRun&&<option value={runId}>当前可用{isCopy?'副本':'查询快照'}</option>}{successful.map(r=><option key={r.id} value={r.id}>{dataDate(r.startedAt)} · {r.kind==='sync'?'副本':'快照'} · {r.rowCount} 条</option>)}</NativeSelect></label><label>每页记录<NativeSelect name="integration-page-size" value={pageSize} onChange={e=>{setPageSize(Number(e.target.value));setPage(1);}}>{[1,5,10,20,50,100].map(n=><option key={n} value={n}>{n} 条</option>)}</NativeSelect></label></div>
          <p className="moo-data-muted">此处仅分页读取所选成功运行的已保存记录，不会隐式请求来源。</p>{!currentRows?.value&&!currentRows?.error&&<p role="status">正在读取第 {page} 页…</p>}{currentRows?.error&&<div role="alert" className="moo-data-error"><p>{currentRows.error}</p><Button onClick={()=>setRowsEpoch(n=>n+1)}>重试记录页</Button></div>}{currentRows?.value&&<><IntegrationRows columns={currentRows.value.columns} rows={currentRows.value.rows} caption={dataset.name+' · '+(isCopy?'副本记录':'查询快照')}/><nav className="moo-data-pager" aria-label="运行记录分页"><span>第 {page} / {currentRows.value.pagination.totalPages} 页 · {dataNumber(currentRows.value.pagination.total)} 条</span><div><Button size="sm" variant="outline" disabled={page<=1} onClick={()=>setPage(p=>p-1)}>上一页</Button><Button size="sm" variant="outline" disabled={page>=currentRows.value.pagination.totalPages} onClick={()=>setPage(p=>p+1)}>下一页</Button></div></nav></>}
        </>}
      </section></div>
      {editing&&(isPostgres?<DataPostgresDatasetCreator key={dataset.id} service={service} source={detail.source as DataPostgresSource} detail={detail} canManage={detail.canManage} onCreated={value=>{setState({owner:service,id:datasetId,epoch,value});setEditing(false);setSelection(null);setPage(1);requestId.current=null;onChanged();}} onClose={()=>setEditing(false)}/>:<DataDatasetCreator key={dataset.id} service={service} detail={detail} onCreated={value=>{setState({owner:service,id:datasetId,epoch,value});setEditing(false);setSelection(null);setPage(1);requestId.current=null;onChanged();}} onImported={()=>{}} onClose={()=>setEditing(false)}/>)}
    </>}
  </section>;
}
