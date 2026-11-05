import React,{useEffect,useId,useRef,useState} from 'react';
import type {DataDatasetDetail,DataDatasetInput,DataFileImportResult,DataHttpField,DataIntegrationService,DataSourceList} from '../../contracts/data-integration.ts';
import {Field,useWorkbenchUI} from '../../ui/WorkbenchUI';
import {NativeSelect} from '../../ui/NativeSelect';
import {IntegrationRows,breakingContractMessage,integrationError,validPointer} from './DataIntegrationViews';
import {DataSloEditor,buildSloConfig,sloDraftFromConfig,type DataSloDraft} from './DataSloEditor';
import type {DataSourceInspection} from '../../contracts/data-integration.ts';

function fileBase64(bytes:Uint8Array){let binary='';for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));return btoa(binary);}
export function DataDatasetCreator({service,detail,onCreated,onImported,onClose}:{service:DataIntegrationService;detail?:DataDatasetDetail;onCreated:(detail:DataDatasetDetail)=>void;onImported:(result:DataFileImportResult)=>void;onClose:()=>void}) {
  const {Button,Input,Modal}=useWorkbenchUI(),formId=useId();
  const [kind,setKind]=useState<'file'|'api'>(detail?'api':'file'),[options,setOptions]=useState<{owner:DataIntegrationService;value?:DataSourceList;error?:string}|null>(null),[epoch,setEpoch]=useState(0);
  const [draft,setDraft]=useState<DataDatasetInput>(()=>detail?{name:detail.dataset.name,description:detail.dataset.description,sourceId:detail.dataset.sourceId,sourceRevision:detail.dataset.sourceRevision,mode:detail.dataset.mode,fields:detail.dataset.fields,status:detail.dataset.status,schedule:detail.dataset.schedule,qualityRules:detail.dataset.qualityRules??[],qualityPolicy:detail.dataset.qualityPolicy??'off'}:{name:'',description:'',sourceId:'',sourceRevision:0,mode:'copy',fields:[],status:'active',qualityRules:[],qualityPolicy:'off'});
  const [files,setFiles]=useState<File[]>([]),[busy,setBusy]=useState(false),[error,setError]=useState(''),[inspection,setInspection]=useState<DataSourceInspection|null>(null);
  const [sloDraft,setSloDraft]=useState<DataSloDraft>(()=>sloDraftFromConfig(detail?.dataset.slo));
  const [breaking,setBreaking]=useState<{message:string;reason:string}|null>(null);
  const [conflict,setConflict]=useState(false),[latest,setLatest]=useState<DataDatasetDetail|null>(null),[checkedRevision,setCheckedRevision]=useState<number|null>(null);
  const operation=useRef<AbortController|null>(null),fileRequest=useRef<string|null>(null),association=useRef<{signature:string;id:string}|null>(null);
  const list=options?.owner===service?options.value:undefined,source=list?.items.find(s=>s.id===draft.sourceId);
  const sourceChecked=source?.check?.revision===source?.revision&&source?.check!==null&&Boolean(source);
  useEffect(()=>{const abort=new AbortController();setOptions({owner:service});void service.sources(abort.signal).then(value=>{if(!abort.signal.aborted)setOptions({owner:service,value});},reason=>{if(!abort.signal.aborted)setOptions({owner:service,error:integrationError(reason)});});return()=>abort.abort();},[service,epoch]);
  useEffect(()=>()=>operation.current?.abort(),[service,detail?.dataset.id]);
  const change=<K extends keyof DataDatasetInput>(key:K,value:DataDatasetInput[K])=>setDraft(v=>({...v,[key]:value}));
  function selectSource(id:string){operation.current?.abort();setBusy(false);setError('');setInspection(null);setCheckedRevision(null);const selected=list?.items.find(s=>s.id===id);setDraft(v=>({...v,sourceId:id,sourceRevision:selected?.revision??0,fields:selected?.check?.fields.map(f=>({...f}))??[]}));}
  function field(index:number,key:keyof DataHttpField,value:string){setDraft(v=>({...v,fields:v.fields.map((f,i)=>i===index?{...f,[key]:value}:f)}));}
  async function inspect(){
    if(!source||busy||!list?.canManage)return;operation.current?.abort();const abort=new AbortController();operation.current=abort;setBusy(true);setError('');
    try{const value=await service.inspectSource(source.id,{revision:source.revision},abort.signal);if(!abort.signal.aborted){setInspection(value);setCheckedRevision(value.revision);setDraft(v=>({...v,sourceRevision:value.revision,fields:v.fields.length?v.fields:value.fields.map(f=>({...f}))}));setOptions({owner:service,value:{...list,items:list.items.map(s=>s.id===source.id?{...s,check:{revision:value.revision,credentialVersion:value.credentialVersion,checkedAt:value.checkedAt,fields:value.fields,sampleCount:value.sampleCount}}:s)}});}}
    catch(reason){if(!abort.signal.aborted){setCheckedRevision(null);setError(integrationError(reason));}}finally{if(!abort.signal.aborted)setBusy(false);}
  }
  async function readLatest(){
    if(busy)return;operation.current?.abort();const abort=new AbortController();operation.current=abort;setBusy(true);setError('');
    try{const [next,sources]=await Promise.all([detail?service.getDataset(detail.dataset.id,abort.signal):Promise.resolve(null),service.sources(abort.signal)]);if(!abort.signal.aborted){setLatest(next);setOptions({owner:service,value:sources});setCheckedRevision(null);const selected=sources.items.find(s=>s.id===draft.sourceId);setDraft(v=>({...v,sourceRevision:selected?.revision??v.sourceRevision}));setError('最新配置已读取，当前输入保留。请核对来源字段，再明确保存。');if(!detail)setConflict(false);}}
    catch(reason){if(!abort.signal.aborted)setError(integrationError(reason));}finally{if(!abort.signal.aborted)setBusy(false);}
  }
  async function submit(approvalReason?:string){
    if(busy||list?.canManage===false)return;
    setBreaking(null);
    if(kind==='file'){
      if(files.length<1||files.length>4){setError('请选择 1–4 个数据文件。');return;}
      if(files.some(f=>!f.size||f.size>8*1024*1024||!/\.(xlsx|csv|docx|pdf)$/i.test(f.name))||files.reduce((sum,f)=>sum+f.size,0)>16*1024*1024){setError('支持 XLSX、CSV、DOCX、PDF；单个文件不超过 8 MiB，合计不超过 16 MiB。');return;}
      operation.current?.abort();const abort=new AbortController();operation.current=abort;setBusy(true);setError('');if(!fileRequest.current)fileRequest.current=crypto.randomUUID();
      try{const encoded=[];for(const f of files){const bytes=new Uint8Array(await f.arrayBuffer());abort.signal.throwIfAborted();encoded.push({name:f.name,base64:fileBase64(bytes)});}const result=await service.importFiles({requestId:fileRequest.current,files:encoded},abort.signal);if(!abort.signal.aborted)onImported(result);}
      catch(reason){if(!abort.signal.aborted)setError(integrationError(reason)+' 当前文件选择已保留，重试沿用同一导入请求。');}finally{if(!abort.signal.aborted)setBusy(false);}return;
    }
    if(conflict&&!latest)return;
    if(draft.status==='active'&&(!source||!sourceChecked||source.revision!==draft.sourceRevision)){setError('来源尚未通过当前修订的检查，请先核对来源字段。');return;}
    if(!draft.name.trim()||draft.name.trim().length>120||draft.description.length>2000){setError('请填写 120 字以内的数据集名称，说明最多 2000 字。');return;}
    if(!draft.fields.length||draft.fields.length>50||draft.fields.some(f=>!f.name.trim()||!validPointer(f.path))||new Set(draft.fields.map(f=>f.name.trim())).size!==draft.fields.length||new Set(draft.fields.map(f=>f.path)).size!==draft.fields.length){setError('请选择 1–50 个名称和路径均不重复的字段，路径需使用 JSON Pointer。');return;}
    // An invalid threshold keeps the draft on screen instead of silently dropping the SLO.
    const slo=buildSloConfig(sloDraft);if(typeof slo==='string'){setError(slo);return;}
    operation.current?.abort();const abort=new AbortController();operation.current=abort;setBusy(true);setError('');
    try{const input={...draft,name:draft.name.trim(),fields:draft.fields.map(f=>({...f,name:f.name.trim()})),...(slo?{slo}:{})};let result:DataDatasetDetail;if(detail)result=await service.saveDataset(detail.dataset.id,{...input,...(approvalReason?{acknowledgeBreakingContract:true,contractApprovalReason:approvalReason}:{}),revision:latest?.dataset.revision??detail.dataset.revision},abort.signal);else{const signature=JSON.stringify(input);if(association.current?.signature!==signature)association.current={signature,id:crypto.randomUUID()};result=await service.createDataset({...input,requestId:association.current.id},abort.signal);}if(!abort.signal.aborted)onCreated(result);}
    catch(reason){if(abort.signal.aborted)return;const breakingMessage=breakingContractMessage(reason);if(breakingMessage){setBreaking({message:breakingMessage,reason:approvalReason??''});setError('');}else if((reason as {status?:number}).status===409){setConflict(true);setLatest(null);setError('数据集或来源配置已变化，输入已保留。请读取最新配置并重新核对来源字段。');}else setError(integrationError(reason));}finally{if(!abort.signal.aborted)setBusy(false);}
  }
  const close=()=>{operation.current?.abort();onClose();};
  return <Modal open title={detail?'编辑数据集配置':'新建数据集'} closeLabel="关闭新建数据集" description="独立导入文件或从 HTTP 来源建集，成功后回到同一份数据资产。" className="moo-data-modal moo-data-integration-modal" contentClassName="moo-data-modal-content" onClose={close} footer={<div className="moo-data-editor-actions"><Button onClick={close}>取消</Button>{conflict&&<Button disabled={busy} onClick={()=>void readLatest()}>读取最新配置</Button>}<Button type="submit" form={formId} variant="primary" disabled={busy||list?.canManage===false||kind==='api'&&(!source||conflict&&!latest)}>{busy?'正在处理…':kind==='file'?'导入文件':detail?'保存数据集':'创建数据集'}</Button></div>}>
    {!detail&&<div className="moo-data-mode-tabs" aria-label="数据集创建方式"><Button variant={kind==='file'?'primary':'outline'} aria-pressed={kind==='file'} onClick={()=>{operation.current?.abort();setBusy(false);setKind('file');setError('');}}>文件导入</Button><Button variant={kind==='api'?'primary':'outline'} aria-pressed={kind==='api'} onClick={()=>{operation.current?.abort();setBusy(false);setKind('api');setError('');}}>HTTP API</Button></div>}
    <form id={formId} className="moo-data-editor" onSubmit={e=>{e.preventDefault();void submit();}}>
      {error&&<p role="alert" className="moo-data-error">{error}</p>}
      {breaking&&<div role="alert" className="moo-data-error"><p>{breaking.message}</p><p>确认后本次保存会写入新契约版本，并把批准时间与原因记录在版本中。</p><label>批准原因<textarea name="contract-approval-reason" rows={2} maxLength={240} value={breaking.reason} onChange={e=>setBreaking(v=>v?{...v,reason:e.target.value}:v)}/></label><Button type="button" variant="outline" disabled={busy||!breaking.reason.trim()||breaking.reason!==breaking.reason.trim()} onClick={()=>void submit(breaking.reason)}>确认破坏性变更</Button></div>}
      {latest&&<div className="moo-data-latest"><strong>最新数据集：{latest.dataset.name}</strong><p>修订 {latest.dataset.revision} · 来源修订 {latest.dataset.sourceRevision}</p><p>{latest.dataset.description}</p></div>}
      {kind==='file'?<><Field label="选择数据文件" hint="1–4 个文件，单个不超过 8 MiB，合计不超过 16 MiB。"><Input name="dataset-files" type="file" multiple accept=".xlsx,.csv,.docx,.pdf" onChange={e=>{operation.current?.abort();setBusy(false);fileRequest.current=null;setFiles(Array.from(e.target.files??[]));setError('');}}/></Field>{files.length>0&&<ul className="moo-data-evidence">{files.map((f,i)=><li key={i}>{f.name} · {(f.size/1024).toFixed(1)} KiB</li>)}</ul>}<p className="moo-data-scope">文件直接保存为数据资产。重复内容复用已保存记录，并保留本次导入来源；此入口不发起本体识别。</p></>:<>
        {options?.owner===service&&options.error&&<div role="alert" className="moo-data-error"><p>{options.error}</p><Button type="button" onClick={()=>setEpoch(n=>n+1)}>重试来源列表</Button></div>}
        <Field label="数据集名称"><Input name="dataset-name" required maxLength={120} value={draft.name} onChange={e=>change('name',e.target.value)}/></Field><Field label="说明"><textarea name="dataset-description" rows={2} maxLength={2000} value={draft.description} onChange={e=>change('description',e.target.value)}/></Field>
        <Field label="HTTP 来源" hint={detail?'已创建的数据集固定来源；新来源请新建数据集。':undefined}><NativeSelect name="dataset-source" required disabled={Boolean(detail)} value={draft.sourceId} onChange={e=>selectSource(e.target.value)}><option value="">{list?'选择已登记来源':'正在读取来源…'}</option>{list?.items.map(s=><option key={s.id} value={s.id}>{s.name} · 修订 {s.revision}{s.status==='disabled'?' · 已停用':s.check?' · 已检查':' · 待检查'}</option>)}</NativeSelect></Field>
        {source&&<><p className="moo-data-muted">{source.config.method} {source.config.url} · 记录路径 {source.config.recordsPath||'根数组'}</p><Button type="button" variant="outline" disabled={busy||!list?.canManage||source.status==='disabled'} onClick={()=>void inspect()}>核对来源字段</Button><p className="moo-data-muted">{sourceChecked?`来源修订 ${source.revision} 已检查${checkedRevision===source.revision?'，本次已核对':''}。`:'当前修订尚未检查。修改来源配置后需重新检查。'}</p></>}
        <Field label="获取方式" hint={detail?'读取模式创建后固定；更换模式请新建数据集。':undefined}><NativeSelect name="dataset-mode" disabled={Boolean(detail)} value={draft.mode} onChange={e=>change('mode',e.target.value as 'copy'|'live')}><option value="copy">同步副本</option><option value="live">按需读取</option></NativeSelect></Field><p className="moo-data-muted">{draft.mode==='copy'?'显式同步成功后生成新的本地副本版本。':'每次显式查询保存有界读取快照；浏览记录不会自动请求源系统。'}</p>
        <Field label="质量策略" hint="block 会在同步创建前要求当前规则与结构有一次通过的评估；warn 只记录意图，off 不启用门禁。旧数据集默认 off。">
          <NativeSelect name="dataset-quality-policy" value={draft.qualityPolicy??'off'} onChange={e=>change('qualityPolicy',e.target.value as 'off'|'warn'|'block')}><option value="off">关闭（off）</option><option value="warn">提醒（warn，不阻断）</option><option value="block">阻断同步（block）</option></NativeSelect>
        </Field>
        <DataSloEditor draft={sloDraft} onChange={setSloDraft} disabled={busy||list?.canManage===false}/>
        <Field label="定时同步" hint="外部调度器读取到期计划并用同一请求标识调用运行；工作区不内置计时器，多实例不会重复。">
          <label className="moo-data-inline"><input type="checkbox" checked={Boolean(draft.schedule?.enabled)} onChange={event=>change('schedule',event.target.checked?{intervalMinutes:draft.schedule?.intervalMinutes??60,enabled:true}:undefined)}/> 启用计划</label>
          {draft.schedule?.enabled&&<Input aria-label="同步间隔（分钟）" type="number" min={5} max={10080} value={String(draft.schedule.intervalMinutes)} onChange={event=>change('schedule',{intervalMinutes:Number(event.target.value),enabled:true})}/>}
        </Field>
        <fieldset className="moo-data-fields"><legend>所选字段（{draft.fields.length}/50）</legend><p className="moo-data-muted">发现字段可移除；嵌套字段可手动填写，例如 /payment/amount。路径相对每条记录，~ 和 / 分别写成 ~0 和 ~1。</p>{draft.fields.map((f,i)=><div className="moo-data-field-row" key={i}><Field label={`字段 ${i+1} 名称`}><Input name={'field-name-'+i} required maxLength={120} value={f.name} onChange={e=>field(i,'name',e.target.value)}/></Field><Field label="JSON Pointer"><Input name={'field-path-'+i} value={f.path} onChange={e=>field(i,'path',e.target.value)}/></Field><Button type="button" size="sm" variant="ghost" aria-label={'移除字段 '+(i+1)} onClick={()=>change('fields',draft.fields.filter((_,n)=>n!==i))}>移除</Button></div>)}<Button type="button" variant="outline" disabled={draft.fields.length>=50} onClick={()=>change('fields',[...draft.fields,{name:'',path:''}])}>添加字段</Button></fieldset>
        {inspection&&<IntegrationRows columns={inspection.columns} rows={inspection.rows} caption="来源检查样本（尚未创建数据版本）"/>}
        {detail&&<Field label="数据集状态"><NativeSelect name="dataset-status" value={draft.status} onChange={e=>change('status',e.target.value as 'active'|'disabled')}><option value="active">启用</option><option value="disabled">停用</option></NativeSelect></Field>}
      </>}
    </form>
  </Modal>;
}
