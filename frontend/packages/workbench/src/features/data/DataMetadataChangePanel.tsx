import React,{useEffect,useRef,useState} from 'react';
import type {
  DataDatasetDetail, DataIntegrationService, DataMetadataChange, DataMetadataChangeStatus,
  DataMetadataLogList, DataMetadataProjectionList, DataMetadataProposalList,
  DataMetadataRebuildResult, DataQualityPolicy,
} from '../../contracts/data-integration.ts';
import {useWorkbenchUI} from '../../ui/WorkbenchUI';
import {dataDate,dataNumber} from './DataAssetViews';
import {integrationError} from './DataIntegrationViews';
import {DataSloEditor,buildSloConfig,emptySloDraft,type DataSloDraft} from './DataSloEditor';

const statusLabel:Record<DataMetadataChangeStatus,string>={draft:'草稿',submitted:'待审批',approved:'已批准',rejected:'已拒绝',applied:'已应用'};
const kindLabel:Record<string,string>={dataset:'数据集'};
const changeKindLabel:Record<string,string>={'direct-save':'直接保存','proposal-apply':'提案应用'};
const policyLabel:Record<DataQualityPolicy,string>={off:'关闭',warn:'提醒',block:'阻断'};
const shortDigest=(value:string)=>value.slice(0,12);

interface Draft {
  includeName:boolean;name:string;
  includeDescription:boolean;description:string;
  includeContract:boolean;compatPolicy:'strict'|'additive';
  includeQuality:boolean;qualityPolicy:DataQualityPolicy;
  includeSlo:boolean;sloDraft:DataSloDraft;
}
const emptyDraft=():Draft=>({
  includeName:false,name:'',includeDescription:false,description:'',
  includeContract:false,compatPolicy:'strict',includeQuality:false,qualityPolicy:'off',
  includeSlo:false,sloDraft:emptySloDraft(),
});
/** Build the closed-key declaration; a string result is a validation error shown in place. */
function buildChange(draft:Draft):DataMetadataChange|string {
  const change:DataMetadataChange={};
  if(draft.includeName){
    const name=draft.name.trim();
    if(!name||name.length>120)return '数据集名称须为一至一百二十个字符。';
    change.name=name;
  }
  if(draft.includeDescription){
    if(draft.description.length>2000)return '数据集说明不能超过 2000 个字符。';
    change.description=draft.description;
  }
  if(draft.includeContract)change.contract={compatPolicy:draft.compatPolicy};
  if(draft.includeQuality)change.qualityPolicy=draft.qualityPolicy;
  if(draft.includeSlo){
    const slo=buildSloConfig(draft.sloDraft);
    if(typeof slo==='string')return slo;
    if(!slo)return 'SLO 变更至少需要配置一项阈值。';
    change.slo=slo;
  }
  if(!Object.keys(change).length)return '请至少选择一个字段并填写新的值。';
  return change;
}

/**
 * Metadata change governance for one dataset: declarative proposals with approval, the
 * append-only version log and the rebuildable projection index. The form is fieldized; there is
 * no arbitrary JSON or SQL editor.
 */
export function DataMetadataChangePanel({service,detail,onSaved}:{service:DataIntegrationService;detail:DataDatasetDetail;onSaved:(detail:DataDatasetDetail)=>void}){
  const {Button}=useWorkbenchUI(),dataset=detail.dataset;
  const proposalsApi=service.metadataProposals,createApi=service.createMetadataProposal,approveApi=service.approveMetadataProposal;
  const rejectApi=service.rejectMetadataProposal,applyApi=service.applyMetadataProposal,logApi=service.metadataChangesLog;
  const projectionApi=service.metadataChangesProjection,rebuildApi=service.rebuildMetadataChanges;
  const [epoch,setEpoch]=useState(0),[draft,setDraft]=useState<Draft>(emptyDraft);
  const [state,setState]=useState<{owner:DataIntegrationService;id:string;epoch:number;value?:{proposals:DataMetadataProposalList;log:DataMetadataLogList;projection:DataMetadataProjectionList};error?:string}|null>(null);
  const [action,setAction]=useState<{kind:'create'|'approve'|'reject'|'apply';id?:string;busy:boolean;error?:string}|null>(null);
  const [rejecting,setRejecting]=useState<{id:string;reason:string;error?:string}|null>(null);
  const [rebuild,setRebuild]=useState<{busy:boolean;dryRun?:DataMetadataRebuildResult;result?:DataMetadataRebuildResult;error?:string}|null>(null);
  const operation=useRef<AbortController|null>(null);
  const current=state?.owner===service&&state.id===dataset.id&&state.epoch===epoch?state:null;
  const busy=action?.busy??false;
  useEffect(()=>()=>operation.current?.abort(),[service,dataset.id]);
  useEffect(()=>{
    if(!proposalsApi||!logApi||!projectionApi)return;
    const abort=new AbortController();
    const query={targetKind:'dataset' as const,targetId:dataset.id,limit:50};
    void Promise.all([proposalsApi(query,abort.signal),logApi(query,abort.signal),projectionApi({targetKind:'dataset',targetId:dataset.id},abort.signal)])
      .then(([proposals,log,projection])=>{if(!abort.signal.aborted)setState({owner:service,id:dataset.id,epoch,value:{proposals,log,projection}});},
        reason=>{if(!abort.signal.aborted)setState({owner:service,id:dataset.id,epoch,error:integrationError(reason)});});
    return()=>abort.abort();
  },[service,dataset.id,epoch,proposalsApi,logApi,projectionApi]);
  if(!proposalsApi||!createApi||!approveApi||!rejectApi||!applyApi||!logApi||!projectionApi||!rebuildApi)
    return <section className="moo-data-metadata-changes" aria-label="元数据变更"><h2>元数据变更</h2><p className="moo-data-muted">当前数据服务未提供元数据变更接口。</p></section>;
  // Rebinding after the guard keeps the closure bodies free of optional-call checks.
  const create=createApi,approve=approveApi,reject=rejectApi,applyProposal=applyApi,rebuildIndexApi=rebuildApi;
  const proposals=current?.value?.proposals.items??[],log=current?.value?.log.items??[],projection=current?.value?.projection;
  async function createProposal(status:'draft'|'submitted'){
    if(busy||!detail.canManage)return;
    const change=buildChange(draft);
    if(typeof change==='string'){setAction({kind:'create',busy:false,error:change});return;}
    operation.current?.abort();const abort=new AbortController();operation.current=abort;setAction({kind:'create',busy:true});
    try{
      await create({targetKind:'dataset',targetId:dataset.id,baseRevision:dataset.revision,change,status},abort.signal);
      if(abort.signal.aborted)return;
      setAction({kind:'create',busy:false});setDraft(emptyDraft());setEpoch(value=>value+1);
    }catch(reason){if(!abort.signal.aborted)setAction({kind:'create',busy:false,error:integrationError(reason)});}
  }
  async function decide(verb:'approve'|'reject',id:string,reason?:string){
    if(busy||!detail.canManage)return;
    operation.current?.abort();const abort=new AbortController();operation.current=abort;setAction({kind:verb,id,busy:true});
    try{
      if(verb==='approve')await approve(id,abort.signal);
      else await reject(id,{reason:reason??''},abort.signal);
      if(abort.signal.aborted)return;
      setAction({kind:verb,id,busy:false});setRejecting(null);setEpoch(value=>value+1);
    }catch(reasonError){if(!abort.signal.aborted)setAction({kind:verb,id,busy:false,error:integrationError(reasonError)});}
  }
  async function apply(id:string){
    if(busy||!detail.canManage)return;
    operation.current?.abort();const abort=new AbortController();operation.current=abort;setAction({kind:'apply',id,busy:true});
    try{
      await applyProposal(id,{},abort.signal);
      if(abort.signal.aborted)return;
      const next=await service.getDataset(dataset.id,abort.signal);
      if(abort.signal.aborted)return;
      setAction({kind:'apply',id,busy:false});onSaved(next);setEpoch(value=>value+1);
    }catch(reason){if(!abort.signal.aborted)setAction({kind:'apply',id,busy:false,error:integrationError(reason)});}
  }
  async function rebuildIndex(){
    if(!detail.canManage||rebuild?.busy)return;
    operation.current?.abort();const abort=new AbortController();operation.current=abort;setRebuild({busy:true});
    try{
      const dryRun=await rebuildIndexApi({dryRun:true},abort.signal);
      if(abort.signal.aborted)return;
      setRebuild({busy:true,dryRun});
      const result=await rebuildIndexApi({dryRun:false},abort.signal);
      if(abort.signal.aborted)return;
      setRebuild({busy:false,dryRun,result});setEpoch(value=>value+1);
    }catch(reason){if(!abort.signal.aborted)setRebuild({busy:false,error:integrationError(reason)});}
  }
  return <section className="moo-data-metadata-changes" aria-label="元数据变更">
    <div className="moo-data-inline-actions"><h2>元数据变更</h2><span className="moo-data-muted">{dataNumber(proposals.length)} 个提案 · {dataNumber(log.length)} 条版本记录</span></div>
    {current?.error&&<p role="alert" className="moo-data-error">{current.error}</p>}
    {action?.error&&<p role="alert" className="moo-data-error">{action.error}</p>}
    {!detail.canManage&&<p className="moo-data-muted">提案、审批与重建需要完整数据读写权限；这里仅显示已有版本记录。</p>}

    <div className="moo-data-metadata-grid">
      <section aria-label="元数据变更提案">
        <h3>变更提案</h3>
        {!proposals.length?<p className="moo-data-muted">尚无提案。提案只允许修改名称、说明、契约策略、质量策略与 SLO，不写业务行。</p>:<ul className="moo-data-evidence">{proposals.map(item=><li key={item.id}>
          <div className="moo-data-run-title"><strong>版本基线 r{dataNumber(item.baseRevision)} · {statusLabel[item.status]}</strong><span>{kindLabel[item.targetKind]}</span></div>
          <p className="moo-data-muted">提交人 {item.proposedBy} · {dataDate(item.proposedAt)}{item.reviewedBy?` · 审批人 ${item.reviewedBy} · ${dataDate(item.reviewedAt!)}`:''}</p>
          {item.rejectionReason&&<p role="alert" className="moo-data-error">拒绝原因：{item.rejectionReason}</p>}
          {item.appliedRevision!==null&&<p className="moo-data-muted">已应用为数据集修订 {dataNumber(item.appliedRevision)}</p>}
          <p className="moo-data-muted">声明摘要 {shortDigest(item.digest)}</p>
          {detail.canManage&&<div className="moo-data-inline-actions">
            {(item.status==='draft'||item.status==='submitted')&&<Button size="sm" variant="outline" disabled={busy} onClick={()=>void decide('approve',item.id)}>批准</Button>}
            {item.status==='approved'&&<Button size="sm" variant="primary" disabled={busy} onClick={()=>void apply(item.id)}>{busy&&action?.id===item.id&&action.kind==='apply'?'正在应用…':'应用'}</Button>}
            {item.status!=='rejected'&&item.status!=='applied'&&<Button size="sm" variant="ghost" disabled={busy} onClick={()=>setRejecting({id:item.id,reason:''})}>拒绝</Button>}
          </div>}
          {rejecting?.id===item.id&&<div className="moo-data-inline-actions">
            <label>拒绝原因<input name={'metadata-reject-'+item.id} value={rejecting.reason} maxLength={500} onChange={event=>setRejecting({id:item.id,reason:event.target.value,error:rejecting.error})}/></label>
            <Button size="sm" variant="outline" disabled={busy} onClick={()=>{if(!rejecting.reason.trim()){setRejecting({...rejecting,error:'请填写拒绝原因。'});return;}void decide('reject',item.id,rejecting.reason.trim());}}>确认拒绝</Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={()=>setRejecting(null)}>取消</Button>
            {rejecting.error&&<span role="alert" className="moo-data-error">{rejecting.error}</span>}
          </div>}
        </li>)}</ul>}
        {detail.canManage&&<form className="moo-data-metadata-form" onSubmit={event=>{event.preventDefault();void createProposal('submitted');}}>
          <h4>创建提案</h4>
          <p className="moo-data-muted">提案基于当前数据集修订 r{dataNumber(dataset.revision)}；修订变化后应用会明确冲突。</p>
          <label className="moo-data-inline"><input type="checkbox" name="metadata-include-name" checked={draft.includeName} onChange={event=>setDraft({...draft,includeName:event.target.checked})}/> 名称</label>
          {draft.includeName&&<label>新的名称<input name="metadata-name" value={draft.name} maxLength={120} onChange={event=>setDraft({...draft,name:event.target.value})}/></label>}
          <label className="moo-data-inline"><input type="checkbox" name="metadata-include-description" checked={draft.includeDescription} onChange={event=>setDraft({...draft,includeDescription:event.target.checked})}/> 说明</label>
          {draft.includeDescription&&<label>新的说明<textarea name="metadata-description" value={draft.description} maxLength={2000} rows={3} onChange={event=>setDraft({...draft,description:event.target.value})}/></label>}
          <label className="moo-data-inline"><input type="checkbox" name="metadata-include-contract" checked={draft.includeContract} onChange={event=>setDraft({...draft,includeContract:event.target.checked})}/> 契约兼容策略</label>
          {draft.includeContract&&<label>策略<select name="metadata-contract-policy" value={draft.compatPolicy} onChange={event=>setDraft({...draft,compatPolicy:event.target.value as 'strict'|'additive'})}><option value="strict">严格（strict）</option><option value="additive">增量（additive）</option></select></label>}
          <label className="moo-data-inline"><input type="checkbox" name="metadata-include-quality" checked={draft.includeQuality} onChange={event=>setDraft({...draft,includeQuality:event.target.checked})}/> 质量策略</label>
          {draft.includeQuality&&<label>策略<select name="metadata-quality-policy" value={draft.qualityPolicy} onChange={event=>setDraft({...draft,qualityPolicy:event.target.value as DataQualityPolicy})}><option value="off">关闭（off）</option><option value="warn">提醒（warn）</option><option value="block">阻断（block）</option></select></label>}
          <label className="moo-data-inline"><input type="checkbox" name="metadata-include-slo" checked={draft.includeSlo} onChange={event=>setDraft({...draft,includeSlo:event.target.checked})}/> 资产级 SLO</label>
          {draft.includeSlo&&<DataSloEditor draft={draft.sloDraft} onChange={sloDraft=>setDraft({...draft,sloDraft})}/>}
          <div className="moo-data-inline-actions">
            <Button type="button" variant="outline" disabled={busy} onClick={()=>void createProposal('draft')}>保存草稿</Button>
            <Button type="submit" variant="primary" disabled={busy}>{busy?'正在提交…':'提交审批'}</Button>
          </div>
        </form>}
      </section>

      <section aria-label="变更日志与投影">
        <h3>变更日志</h3>
        {!log.length?<p className="moo-data-muted">尚无版本记录。直接保存中元数据字段变化，或提案应用后，会在这里追加一版。</p>:<ul className="moo-data-evidence">{log.map(item=><li key={item.id}>
          <div className="moo-data-run-title"><strong>v{dataNumber(item.version)} · {changeKindLabel[item.changeKind]}</strong><span>{dataDate(item.at)}</span></div>
          <p className="moo-data-muted">操作者 {item.actorId}{item.proposalId?' · 提案 '+item.proposalId.slice(0,8):''}</p>
          <p className="moo-data-muted">摘要 {shortDigest(item.beforeDigest)} → {shortDigest(item.afterDigest)}</p>
        </li>)}</ul>}
        <h3>投影索引</h3>
        <dl className="moo-data-facts">
          <div><dt>重建范围</dt><dd>{dataNumber(projection?.total??0)} 个目标</dd></div>
          <div><dt>当前版本</dt><dd>{projection?.items[0]?`v${projection.items[0].version}`:'尚无投影'}</dd></div>
        </dl>
        <p className="moo-data-muted">投影只为最新版本建索引，历史保留在日志中；重建只读取日志，不修改日志。</p>
        {rebuild?.error&&<p role="alert" className="moo-data-error">{rebuild.error}</p>}
        {rebuild?.dryRun&&<ul className="moo-data-evidence">
          <li>校验目标 {dataNumber(rebuild.dryRun.targets)} 个 · 摘要 {shortDigest(rebuild.dryRun.checksum)} · {rebuild.dryRun.consistent?'与当前索引一致':'与当前索引不一致'}</li>
          {rebuild.result&&<li>已重建 {dataNumber(rebuild.result.rebuilt)} 个目标 · 摘要 {shortDigest(rebuild.result.checksum)}</li>}
        </ul>}
        {detail.canManage&&<div className="moo-data-inline-actions"><Button variant="outline" disabled={rebuild?.busy} onClick={()=>void rebuildIndex()}>{rebuild?.busy?'正在重建…':'校验并重建投影'}</Button></div>}
      </section>
    </div>
    <p className="moo-data-scope">元数据变更走提案与审批；直接保存仍可用，但元数据字段变化会在同一事务追加日志与事件。日志不可改写，投影可从日志全量重建。</p>
  </section>;
}
