import React,{useEffect,useRef,useState} from 'react';
import type {DataDataset,DataDatasetDetail,DataDatasetInput,DataIntegrationService,DataQualityCheckResult,DataQualityPolicy,DataQualityRule,DataQualityRuleParams,DataQualityRuleType,DataQualitySeverity} from '../../contracts/data-integration.ts';
import {Field,useWorkbenchUI} from '../../ui/WorkbenchUI';
import {NativeSelect} from '../../ui/NativeSelect';
import {dataNumber} from './DataAssetViews';
import {qualityColumnLabel,qualityErrorMessage,qualityPolicyLabel,qualityRuleTypeLabel,qualityStatusLabel} from './DataIntegrationViews';

const ruleTypes:DataQualityRuleType[]=['missing','duplicate','format','range','unique','reference'];
function datasetInput(dataset:DataDataset,qualityRules:DataQualityRule[],qualityPolicy:DataQualityPolicy):DataDatasetInput {
  return {
    name:dataset.name,description:dataset.description,sourceId:dataset.sourceId,sourceRevision:dataset.sourceRevision,
    mode:dataset.mode,fields:dataset.fields,status:dataset.status,
    ...(dataset.schedule?{schedule:dataset.schedule}:{}),...(dataset.postgres?{postgres:dataset.postgres}:{}),
    ...(dataset.incremental?{incremental:dataset.incremental}:{}),qualityRules,qualityPolicy,
    // Saving quality rules must not drop an existing asset-level SLO configuration.
    ...(dataset.slo?{slo:dataset.slo}:{}),
  };
}
interface RuleDraft {
  type:DataQualityRuleType;name:string;columnIds:string[];severity:DataQualitySeverity;
  kind:'date'|'number'|'regex';pattern:string;min:string;max:string;from:string;to:string;
  datasetId:string;targetColumnIds:string[];
}
const emptyDraft=(type:DataQualityRuleType='missing'):RuleDraft=>({type,name:'',columnIds:[],severity:'error',kind:type==='format'?'date':'number',pattern:'',min:'',max:'',from:'',to:'',datasetId:'',targetColumnIds:[]});
function newRuleId():string{return 'rule_'+crypto.randomUUID().replaceAll('-','').slice(0,12);}
function buildRule(draft:RuleDraft):DataQualityRule|string {
  const name=draft.name.trim();
  if(!name||name.length>120)return '请填写一至一百二十个字符的规则名称。';
  const columnIds=[...new Set(draft.columnIds)];
  if(!columnIds.length)return '请选择至少一个规则列。';
  if((draft.type==='format'||draft.type==='range')&&columnIds.length!==1)return '格式与范围规则只能选择一个列。';
  let params:DataQualityRuleParams={};
  if(draft.type==='format'){
    if(draft.kind==='regex'){
      if(!draft.pattern||draft.pattern.length>200)return '请填写不超过 200 字符的正则表达式。';
      params={kind:'regex',pattern:draft.pattern};
    }else params={kind:draft.kind};
  }else if(draft.type==='range'){
    if(draft.kind==='number'){
      const min=draft.min.trim()===''?undefined:Number(draft.min),max=draft.max.trim()===''?undefined:Number(draft.max);
      if(min===undefined&&max===undefined)return '请填写数字范围的下界或上界。';
      if(min!==undefined&&!Number.isFinite(min)||max!==undefined&&!Number.isFinite(max))return '数字范围边界必须是有效数字。';
      if(min!==undefined&&max!==undefined&&min>max)return '数字范围下界不能大于上界。';
      params={kind:'number',...(min!==undefined?{min}:{}),...(max!==undefined?{max}:{})};
    }else{
      const from=draft.from.trim()||undefined,to=draft.to.trim()||undefined;
      if(!from&&!to)return '请填写日期范围的起点或终点。';
      if(from&&!Number.isFinite(Date.parse(from))||to&&!Number.isFinite(Date.parse(to)))return '日期范围边界必须是有效日期。';
      if(from&&to&&Date.parse(from)>Date.parse(to))return '日期范围起点不能晚于终点。';
      params={kind:'date',...(from?{from}:{}),...(to?{to}:{})};
    }
  }else if(draft.type==='reference'){
    if(!/^[a-f0-9]{64}$/.test(draft.datasetId))return '请选择引用目标数据集。';
    if(draft.targetColumnIds.length!==columnIds.length)return '目标列必须与本数据集列按顺序一一对应。';
    params={datasetId:draft.datasetId,columnIds:[...draft.targetColumnIds]};
  }
  return {id:newRuleId(),name,type:draft.type,columnIds,severity:draft.severity,enabled:true,params};
}

export function DataQualityPanel({service,detail,onSaved}:{service:DataIntegrationService;detail:DataDatasetDetail;onSaved:(detail:DataDatasetDetail)=>void}) {
  const {Button,Input}=useWorkbenchUI(),dataset=detail.dataset,rules=dataset.qualityRules??[],policy=dataset.qualityPolicy??'off';
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const [check,setCheck]=useState<{owner:DataIntegrationService;id:string;value?:DataQualityCheckResult;error?:string}|null>(null);
  const [adding,setAdding]=useState(false),[draft,setDraft]=useState<RuleDraft>(()=>emptyDraft());
  const [targets,setTargets]=useState<{owner:DataIntegrationService;value?:DataDataset[];error?:string}|null>(null);
  const operation=useRef<AbortController|null>(null);
  const summary=dataset.qualityCheck,current=check?.owner===service&&check.id===dataset.id?check:null;
  useEffect(()=>()=>operation.current?.abort(),[service,dataset.id]);
  // A stored evaluation is loaded once per evaluation timestamp; the dataset itself only carries a summary.
  useEffect(()=>{
    if(!summary)return;
    const abort=new AbortController();
    void service.qualityCheck(dataset.id,abort.signal).then(value=>{if(!abort.signal.aborted)setCheck({owner:service,id:dataset.id,value});},reason=>{if(!abort.signal.aborted)setCheck({owner:service,id:dataset.id,error:qualityErrorMessage(reason)});});
    return()=>abort.abort();
  },[service,dataset.id,summary?.evaluatedAt]);
  useEffect(()=>{
    if(!adding||draft.type!=='reference')return;
    const abort=new AbortController();setTargets({owner:service});
    void service.datasets(abort.signal).then(value=>{if(!abort.signal.aborted)setTargets({owner:service,value:value.items});},reason=>{if(!abort.signal.aborted)setTargets({owner:service,error:qualityErrorMessage(reason)});});
    return()=>abort.abort();
  },[service,adding,draft.type]);
  const target=targets?.owner===service?targets.value?.find(item=>item.id===draft.datasetId):undefined;
  const columns=dataset.contract?.columns??[];
  const run=async(work:(signal:AbortSignal)=>Promise<void>)=>{if(busy)return;operation.current?.abort();const abort=new AbortController();operation.current=abort;setBusy(true);setError('');try{await work(abort.signal);}catch(reason){if(!abort.signal.aborted)setError(qualityErrorMessage(reason));}finally{if(!abort.signal.aborted)setBusy(false);}};
  const evaluate=()=>run(async signal=>{
    const value=await service.runQualityCheck(dataset.id,{revision:dataset.revision},signal);
    if(signal.aborted)return;setCheck({owner:service,id:dataset.id,value});
    const next=await service.getDataset(dataset.id,signal);if(!signal.aborted)onSaved(next);
  });
  const persist=(next:DataQualityRule[],nextPolicy:DataQualityPolicy=policy)=>run(async signal=>{
    const saved=await service.saveDataset(dataset.id,{...datasetInput(dataset,next,nextPolicy),revision:dataset.revision},signal);
    if(!signal.aborted){onSaved(saved);setAdding(false);}
  });
  const toggle=(rule:DataQualityRule)=>persist(rules.map(item=>item.id===rule.id?{...item,enabled:!item.enabled}:item));
  const remove=(rule:DataQualityRule)=>persist(rules.filter(item=>item.id!==rule.id));
  function add(){
    const built=buildRule(draft);if(typeof built==='string'){setError(built);return;}
    void persist([...rules,built]);
  }
  const visible=current?.value?current.value.rules.flatMap(rule=>rule.issues.map(issue=>({rule,issue}))):[];
  const storedIssues=current?.value?.rules.reduce((total,rule)=>total+rule.issues.length,0)??0;
  return <section className="moo-data-quality" aria-label="数据质量">
    <div className="moo-data-inline-actions"><h2>数据质量</h2><span className="moo-data-muted">策略：{qualityPolicyLabel(policy)}</span></div>
    {error&&<p role="alert" className="moo-data-error">{error}</p>}
    <dl className="moo-data-facts">
      <div><dt>最近评估</dt><dd>{summary?qualityStatusLabel(summary.status):'未评估'}</dd></div>
      <div><dt>问题数</dt><dd>{summary?dataNumber(summary.issueCount):'—'}{summary?.truncated?'（有截断）':''}</dd></div>
      <div><dt>规则</dt><dd>{dataNumber(rules.length)} 条 · 启用 {dataNumber(rules.filter(rule=>rule.enabled).length)} 条</dd></div>
      <div><dt>评估时间</dt><dd>{summary?new Date(summary.evaluatedAt).toLocaleString():'尚未评估'}</dd></div>
    </dl>
    {summary?.stale&&<p role="alert" className="moo-data-error">规则或结构在最近一次评估后发生变化，该结果已过期（未评估不等于通过）。请重新评估。</p>}
    {!summary&&<p className="moo-data-muted">该数据集尚未评估。未评估不等于通过；策略为阻断时同步会被拒绝。</p>}
    <div className="moo-data-inline-actions">
      <Button variant="primary" disabled={busy||!detail.canManage||!rules.some(rule=>rule.enabled)} onClick={()=>void evaluate()}>{busy?'正在处理…':summary?'重新评估':'运行质量评估'}</Button>
      {!rules.some(rule=>rule.enabled)&&<span className="moo-data-muted">需要至少一条启用的规则才能评估。</span>}
    </div>
    <h3>规则</h3>
    {!rules.length?<p className="moo-data-muted">尚未配置质量规则。可在下方新增必填、重复、格式、范围、唯一或引用完整性规则。</p>:<ul className="moo-data-evidence">{rules.map(rule=><li key={rule.id}>
      <div className="moo-data-run-title"><strong>{rule.name}</strong><span>{qualityRuleTypeLabel(rule.type)} · {rule.severity==='error'?'错误':'提醒'} · {rule.enabled?'启用':'停用'}</span></div>
      <p className="moo-data-muted">{rule.columnIds.map(id=>qualityColumnLabel(dataset,id)).join('、')}</p>
      {detail.canManage&&<div className="moo-data-inline-actions"><Button size="sm" variant="outline" disabled={busy} onClick={()=>void toggle(rule)}>{rule.enabled?'停用':'启用'}</Button><Button size="sm" variant="ghost" disabled={busy} onClick={()=>void remove(rule)}>删除</Button></div>}
    </li>)}</ul>}
    {detail.canManage&&<div className="moo-data-inline-actions"><Button variant="outline" disabled={busy} onClick={()=>{setDraft(emptyDraft());setAdding(value=>!value);setError('');}}>{adding?'取消新增':'新增规则'}</Button></div>}
    {adding&&<div className="moo-data-quality-editor">
      <div className="moo-data-form-grid">
        <Field label="规则类型"><NativeSelect name="quality-rule-type" value={draft.type} onChange={event=>setDraft(value=>({...emptyDraft(event.target.value as DataQualityRuleType),name:value.name,columnIds:value.columnIds,severity:value.severity}))}>{ruleTypes.map(type=><option key={type} value={type}>{qualityRuleTypeLabel(type)}</option>)}</NativeSelect></Field>
        <Field label="名称"><Input name="quality-rule-name" maxLength={120} value={draft.name} onChange={event=>setDraft(value=>({...value,name:event.target.value}))}/></Field>
        <Field label="严重级别"><NativeSelect name="quality-rule-severity" value={draft.severity} onChange={event=>setDraft(value=>({...value,severity:event.target.value as DataQualitySeverity}))}><option value="error">错误（不通过）</option><option value="warning">提醒（不影响通过）</option></NativeSelect></Field>
      </div>
      <fieldset className="moo-data-fields"><legend>规则列</legend>
        {columns.map(column=><label className="moo-data-inline" key={column.id}><input type="checkbox" aria-label={'规则列 '+column.name} checked={draft.columnIds.includes(column.id)} onChange={event=>setDraft(value=>({...value,columnIds:event.target.checked?(value.type==='format'||value.type==='range'?[column.id]:[...value.columnIds,column.id]):value.columnIds.filter(id=>id!==column.id),targetColumnIds:[]}))}/> {qualityColumnLabel(dataset,column.id)}</label>)}
      </fieldset>
      {draft.type==='format'&&<div className="moo-data-form-grid"><Field label="格式"><NativeSelect name="quality-format-kind" value={draft.kind==='number'?'number':draft.kind==='regex'?'regex':'date'} onChange={event=>setDraft(value=>({...value,kind:event.target.value as RuleDraft['kind']}))}><option value="date">日期</option><option value="number">数字</option><option value="regex">正则（服务端白名单）</option></NativeSelect></Field>{draft.kind==='regex'&&<Field label="正则表达式" hint="1–200 字符；拒绝可导致灾难性回溯的表达式。"><Input name="quality-format-pattern" maxLength={200} value={draft.pattern} onChange={event=>setDraft(value=>({...value,pattern:event.target.value}))}/></Field>}</div>}
      {draft.type==='range'&&<div className="moo-data-form-grid"><Field label="范围类型"><NativeSelect name="quality-range-kind" value={draft.kind==='date'?'date':'number'} onChange={event=>setDraft(value=>({...value,kind:event.target.value as RuleDraft['kind']}))}><option value="number">数字</option><option value="date">日期</option></NativeSelect></Field>{draft.kind==='number'?<><Field label="下界（含）"><Input name="quality-range-min" type="number" value={draft.min} onChange={event=>setDraft(value=>({...value,min:event.target.value}))}/></Field><Field label="上界（含）"><Input name="quality-range-max" type="number" value={draft.max} onChange={event=>setDraft(value=>({...value,max:event.target.value}))}/></Field></>:<><Field label="起点（含）"><Input name="quality-range-from" placeholder="2026-01-01" value={draft.from} onChange={event=>setDraft(value=>({...value,from:event.target.value}))}/></Field><Field label="终点（含）"><Input name="quality-range-to" placeholder="2026-12-31" value={draft.to} onChange={event=>setDraft(value=>({...value,to:event.target.value}))}/></Field></>}</div>}
      {draft.type==='reference'&&<div className="moo-data-quality-reference">
        <Field label="引用目标数据集">{targets?.owner===service&&targets.error?<span role="alert" className="moo-data-error">{targets.error}</span>:<NativeSelect name="quality-reference-dataset" value={draft.datasetId} onChange={event=>setDraft(value=>({...value,datasetId:event.target.value,targetColumnIds:[]}))}><option value="">{targets?.value?'选择数据集':'正在读取数据集…'}</option>{targets?.owner===service&&targets.value?.map(item=><option key={item.id} value={item.id}>{item.name}{item.status==='disabled'?' · 已停用':''}</option>)}</NativeSelect>}</Field>
        {target&&<fieldset className="moo-data-fields"><legend>目标列（按规则列顺序一一对应）</legend>{(target.contract?.columns??[]).map(column=><label className="moo-data-inline" key={column.id}><input type="checkbox" aria-label={'目标列 '+column.name} checked={draft.targetColumnIds.includes(column.id)} onChange={event=>setDraft(value=>({...value,targetColumnIds:event.target.checked?[...value.targetColumnIds,column.id]:value.targetColumnIds.filter(id=>id!==column.id)}))}/> {qualityColumnLabel(target,column.id)}</label>)}</fieldset>}
      </div>}
      <div className="moo-data-inline-actions"><Button variant="primary" disabled={busy} onClick={()=>void add()}>保存新规则</Button><Button variant="outline" disabled={busy} onClick={()=>{setAdding(false);setError('');}}>取消</Button></div>
    </div>}
    {current?.error&&<div role="alert" className="moo-data-error"><p>{current.error}</p><Button size="sm" variant="outline" disabled={busy} onClick={()=>void evaluate()}>重试评估</Button></div>}
    {current?.value&&<>
      <h3>问题定位（前 {Math.min(20,visible.length)} 条，共 {dataNumber(current.value.issueCount)} 个）</h3>
      {current.value.comparison&&<p className="moo-data-muted">复检差异：已解决 {dataNumber(current.value.comparison.resolved)} · 仍存在 {dataNumber(current.value.comparison.remains)} · 新增 {dataNumber(current.value.comparison.new)}{current.value.comparison.partial?'（基于截断样本）':''}</p>}
      {current.value.truncated&&<p className="moo-data-muted">问题数超过存储上限，仅保留 {dataNumber(storedIssues)} 条定位；总数与规则计数仍然完整。</p>}
      {!visible.length?<p className="moo-data-muted">最近一次评估没有定位到问题。</p>:<ul className="moo-data-evidence">{visible.slice(0,20).map(({rule,issue},index)=><li key={rule.ruleId+':'+issue.row+':'+index}>第 {dataNumber(issue.row)} 行 · {issue.columnIds.map(id=>qualityColumnLabel(dataset,id)).join('、')} · {rule.ruleId}: {issue.message}</li>)}</ul>}
    </>}
    <p className="moo-data-scope">评估读取当前可用版本的已提交全部行（受运行上限约束，最多 2000 行），只写评估结果，不修改业务数据。规则与结果保存在数据集配置中；没有独立质量运行表。</p>
  </section>;
}
