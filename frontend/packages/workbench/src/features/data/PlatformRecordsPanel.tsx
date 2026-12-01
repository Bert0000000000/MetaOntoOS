import React,{useEffect,useRef,useState} from 'react';
import type {ModelDefinition,ObjectType,OntologyKernelService,PropertyDefinition} from '../../contracts/ontology-kernel.ts';
import type {SemanticCatalog} from '../../contracts/semantic-data.ts';
import type {PlatformRecord,PlatformRecordHistory,PlatformRecordValues,PlatformRecordWriteInput,PlatformRecordWriteResult,PlatformRecordsService} from '../../contracts/platform-records.ts';
import {useWorkbenchUI} from '../../ui/WorkbenchUI';
import {workspaceActiveModel} from '../../services/semantic-model-selection.ts';

const errorText=(error:unknown)=>{const value=error as {message?:string;code?:string;status?:number};return [value.message??'平台记录请求失败。',value.status,value.code].filter(Boolean).join(' · ');};
const aborted=(error:unknown)=>(error as {name?:string})?.name==='AbortError';
const newOperationId=()=>globalThis.crypto?.randomUUID?.()??'op_'+Date.now().toString(36)+Math.random().toString(36).slice(2,10);
const formValues=(record:PlatformRecord):Record<string,string>=>Object.fromEntries(Object.entries(record.values).map(([key,value])=>[key,String(value)]));
const propertyLabel=(property:PropertyDefinition)=>property.name||property.id;

/**
 * Platform record maintenance on the semantic kernel write path. Model definitions are read from
 * the published kernel model; the form never invents fields. A delete control stays visible but
 * reports the kernel's explicit "unsupported" answer instead of hiding the gap.
 */
export function PlatformRecordsPanel({service,kernel,catalog,identityKey}:{service:PlatformRecordsService;kernel?:OntologyKernelService;catalog:SemanticCatalog;identityKey?:string}){
 const {Button,Input}=useWorkbenchUI();
 const identity=useRef({service,kernel,catalog,identityKey,generation:0});
 if(identity.current.service!==service||identity.current.kernel!==kernel||identity.current.catalog!==catalog||identity.current.identityKey!==identityKey)identity.current={service,kernel,catalog,identityKey,generation:identity.current.generation+1};
 const owner=identity.current;
 // Marker first; a backend that declares `workspaceActive` but has no workspace model must not
 // silently fall back to another model id's per-model active pointer.
 const active=workspaceActiveModel(catalog.models);
 const modelKey=active?active.model.modelId+'@'+active.model.version:'';
 const [definition,setDefinition]=useState<{owner:typeof owner;key:string;loading?:boolean;value?:ModelDefinition;error?:string}|null>(null);
 const [type,setType]=useState<{owner:typeof owner;key:string;id:string}|null>(null);
 const [objectId,setObjectId]=useState<{owner:typeof owner;key:string;value:string}|null>(null);
 const [form,setForm]=useState<{owner:typeof owner;key:string;values:Record<string,string>}|null>(null);
 const [record,setRecord]=useState<{owner:typeof owner;key:string;loading?:boolean;value?:PlatformRecord|null;error?:string}|null>(null);
 const [history,setHistory]=useState<{owner:typeof owner;key:string;loading?:boolean;value?:PlatformRecordHistory;error?:string}|null>(null);
 const [write,setWrite]=useState<{owner:typeof owner;result?:PlatformRecordWriteResult;error?:string;code?:string;unknown?:PlatformRecordWriteInput}|null>(null);
 const [removeError,setRemoveError]=useState('');
 const [notice,setNotice]=useState('');
 const [busy,setBusy]=useState(false);

 useEffect(()=>{
  if(!active)return;
  if(!kernel){setDefinition({owner,key:modelKey,error:'本体定义读取不可用，无法按已发布本体版本生成平台记录表单。'});return;}
  const abort=new AbortController();let live=true;
  setDefinition({owner,key:modelKey,loading:true});setType(null);setObjectId(null);setForm(null);setRecord(null);setHistory(null);setWrite(null);setRemoveError('');setNotice('');
  void kernel.model(active.model.modelId,active.model.version,undefined,abort.signal).then(value=>{
   if(!live||identity.current!==owner)return;
   if(!value||value.status!=='published')setDefinition({owner,key:modelKey,error:'当前本体版本不可读或尚未发布，请重新读取。'});
   else setDefinition({owner,key:modelKey,value:value.definition});
  },error=>{if(live&&identity.current===owner&&!aborted(error))setDefinition({owner,key:modelKey,error:errorText(error)});});
  return()=>{live=false;abort.abort();};
 },[owner,modelKey,kernel]);

 const currentDefinition=definition?.owner===owner&&definition.key===modelKey?definition:null;
 const types=currentDefinition?.value?.objectTypes??[];
 const typeId=type?.owner===owner&&type.key===modelKey?type.id:(types[0]?.id??'');
 const selectedType:ObjectType|undefined=types.find(candidate=>candidate.id===typeId);
 const objectKey=modelKey+'\0'+typeId+'\0'+(objectId?.owner===owner?objectId.value:'');
 const formKey=modelKey+'\0'+typeId;
 const currentObjectId=objectId?.owner===owner?objectId.value:'';
 const currentForm=form?.owner===owner&&form.key===formKey?form.values:{};
 const currentRecord=record?.owner===owner&&record.key===objectKey?record:null;
 const currentHistory=history?.owner===owner&&history.key===objectKey?history:null;
 const currentWrite=write?.owner===owner?write:null;
 const expectedRevision=currentRecord?.value?.revision??0;
 const readOnly=Boolean(currentRecord?.value?.source);

 const chooseType=(id:string)=>{setType({owner,key:modelKey,id});setObjectId({owner,key:modelKey+'\0'+id,value:''});setForm(null);setRecord(null);setHistory(null);setWrite(null);setNotice('');};
 const changeObjectId=(value:string)=>{const key=modelKey+'\0'+typeId;setObjectId({owner,key,value});setForm(null);setRecord(null);setHistory(null);setWrite(null);setNotice('');};
 const changeField=(id:string,value:string)=>setForm(previous=>({owner,key:formKey,values:{...(previous?.owner===owner&&previous.key===formKey?previous.values:{}),[id]:value}}));

 const read=async()=>{
  if(!selectedType){setNotice('请先选择对象类型。');return;}
  if(!currentObjectId.trim()){setNotice('请输入对象 ID。');return;}
  setNotice('');setBusy(true);setHistory(null);setWrite(null);
  setRecord({owner,key:objectKey,loading:true});
  try{const value=await service.read(typeId,currentObjectId.trim());if(identity.current!==owner)return;setRecord({owner,key:objectKey,value});if(value)setForm({owner,key:formKey,values:formValues(value)});}
  catch(error){if(identity.current===owner)setRecord({owner,key:objectKey,error:errorText(error)});}
  finally{if(identity.current===owner)setBusy(false);}
 };
 const loadHistory=async()=>{
  if(!selectedType||!currentObjectId.trim()){setNotice('请先读取或输入对象 ID。');return;}
  setNotice('');setBusy(true);setHistory({owner,key:objectKey,loading:true});
  try{const value=await service.history(typeId,currentObjectId.trim());if(identity.current===owner)setHistory({owner,key:objectKey,value});}
  catch(error){if(identity.current===owner)setHistory({owner,key:objectKey,error:errorText(error)});}
  finally{if(identity.current===owner)setBusy(false);}
 };
 const buildValues=():PlatformRecordValues|string=>{
  if(!selectedType)return '请先选择对象类型。';
  const values:PlatformRecordValues={};
  for(const property of selectedType.properties){
   const raw=currentForm[property.id]??'';
   if(raw===''){if(property.required)return `请填写必填属性「${propertyLabel(property)}」。`;continue;}
   if(property.kind==='number'){const number=Number(raw);if(!Number.isFinite(number))return `属性「${propertyLabel(property)}」必须是数字。`;values[property.id]=number;}
   else if(property.kind==='boolean'){if(raw!=='true'&&raw!=='false')return `属性「${propertyLabel(property)}」必须明确选择是或否。`;values[property.id]=raw==='true';}
   else values[property.id]=raw;
  }
  return values;
 };
 const submit=async(event:React.FormEvent)=>{
  event.preventDefault();
  const built=buildValues();if(typeof built==='string'){setNotice(built);return;}
  if(!currentObjectId.trim()){setNotice('请输入对象 ID。');return;}
  setNotice('');setBusy(true);setWrite(null);
  const payload:PlatformRecordWriteInput={objectId:currentObjectId.trim(),values:built,expectedRevision,operationId:currentWrite?.unknown?.operationId??newOperationId()};
  try{
   const result=await service.write(typeId,payload);
   if(identity.current!==owner)return;
   setWrite({owner,result});setRecord({owner,key:objectKey,value:result.record});setForm({owner,key:formKey,values:formValues(result.record)});
  }catch(error){
   if(identity.current!==owner)return;
   const code=(error as {code?:string}).code;
   setWrite({owner,error:errorText(error),...(code===undefined?{}:{code}),...(code==='PLATFORM_RECORD_COMMIT_UNKNOWN'?{unknown:payload}:{})});
  }finally{if(identity.current===owner)setBusy(false);}
 };
 const remove=async()=>{
  if(!selectedType||!currentObjectId.trim()){setNotice('请先选择类型并输入对象 ID。');return;}
  setRemoveError('');setBusy(true);
  try{await service.remove(typeId,currentObjectId.trim());if(identity.current===owner)setRemoveError('删除请求被接受，但内核没有删除命令；请读回核对，本界面不会伪造删除结果。');}
  catch(error){if(identity.current===owner)setRemoveError(errorText(error));}
  finally{if(identity.current===owner)setBusy(false);}
 };

 return <section className="moo-platform-records moo-dc-panel" data-testid="platform-records" aria-label="平台记录维护">
  <header className="moo-platform-records-head"><div><h2>平台记录</h2><p>按当前本体版本创建或更新业务对象。写入只经语义内核命令路径，带并发修订核对与字段级授权；提交后以服务端读回为准。</p></div></header>
  {!active&&<p role="status">当前工作区没有生效的已发布本体，无法维护平台记录。</p>}
  {active&&currentDefinition?.loading&&<p role="status">正在读取当前本体版本定义…</p>}
  {active&&currentDefinition?.error&&<p role="alert" className="moo-semantic-error">{currentDefinition.error}</p>}
  {active&&currentDefinition?.value&&selectedType&&<>
   <div className="moo-platform-records-controls">
    <label>对象类型<select name="platform-record-type" value={typeId} onChange={event=>chooseType(event.target.value)}>{types.map(candidate=><option key={candidate.id} value={candidate.id}>{candidate.id}{candidate.name?` · ${candidate.name}`:''}</option>)}</select></label>
    <label>对象 ID<Input name="platform-record-object" aria-label="平台记录对象 ID" maxLength={128} value={currentObjectId} onChange={event=>changeObjectId(event.target.value)} placeholder="输入对象 ID 后读取或创建"/></label>
    <div className="moo-platform-record-actions"><Button size="sm" variant="outline" type="button" disabled={busy||!currentObjectId.trim()} onClick={read}>读取记录</Button><Button size="sm" variant="ghost" type="button" disabled={busy||!currentObjectId.trim()} onClick={loadHistory}>读取历史</Button></div>
   </div>
   <p className="moo-semantic-revision">活动模型 {active.model.modelId} · {active.model.version} · 提交修订 {expectedRevision}{currentRecord?.value?.source?' · 来源物化记录，只读':''}</p>
   {notice&&<p role="alert" className="moo-semantic-error">{notice}</p>}
   {currentRecord?.loading&&<p role="status">正在读取平台记录…</p>}
   {currentRecord?.error&&<p role="alert" className="moo-semantic-error">{currentRecord.error}</p>}
   {currentRecord&&!currentRecord.loading&&!currentRecord.error&&!currentRecord.value&&<p role="status">该类型下没有此对象，提交时将按修订 0 创建。</p>}
   {currentRecord?.value&&<section className="moo-platform-record-current" aria-label="当前记录"><h3>当前记录</h3><p>修订 {currentRecord.value.revision} · 模型 {currentRecord.value.model.modelId} / {currentRecord.value.model.version}</p><dl className="moo-semantic-values">{Object.entries(currentRecord.value.values).map(([key,value])=><React.Fragment key={key}><dt>{key}</dt><dd>{String(value)}</dd></React.Fragment>)}</dl>{currentRecord.value.source&&<p className="moo-platform-record-warning">该记录来自{currentRecord.value.source.kind==='file-asset'?'已保存文件':'HTTP 快照'}的物化，普通平台写入不能覆盖。</p>}</section>}
   <div className="moo-platform-record-grid">
    <form className="moo-platform-record-form" aria-label="维护平台记录" onSubmit={submit}>
     <h3>{currentRecord?.value?'更新记录':'创建记录'}</h3>
     <p className="moo-semantic-revision">更新会替换整条记录：未填写的非必填字段将从新修订中移除。</p>
     {selectedType.properties.map(property=>property.kind==='boolean'
      ?<label key={property.id} title={property.id}>{propertyLabel(property)}<small>· boolean{property.required?' · 必填':''}</small><select name={'platform-record-'+property.id} value={currentForm[property.id]??''} onChange={event=>changeField(property.id,event.target.value)}><option value="">未设置</option><option value="true">true</option><option value="false">false</option></select></label>
      :<label key={property.id} title={property.id}>{propertyLabel(property)}<small>· {property.kind}{property.required?' · 必填':''}</small><Input name={'platform-record-'+property.id} type={property.kind==='number'?'text':property.kind==='date'?'date':'text'} inputMode={property.kind==='number'?'decimal':undefined} maxLength={property.kind==='number'?64:2000} value={currentForm[property.id]??''} onChange={event=>changeField(property.id,event.target.value)}/></label>)}
     {selectedType.properties.length===0&&<p role="status">该对象类型没有声明属性。</p>}
     <div className="moo-platform-record-actions"><Button size="sm" variant="primary" type="submit" disabled={busy||readOnly}>{busy?'正在提交…':currentRecord?.value?'提交更新':'创建记录'}</Button>{currentRecord?.error||currentRecord?.value?<Button size="sm" variant="outline" type="button" disabled={busy} onClick={read}>重新读取</Button>:null}</div>
    </form>
    <aside className="moo-platform-record-result" aria-label="平台记录回执">
     {currentWrite?.error&&<><p role="alert" className="moo-semantic-error">{currentWrite.error}</p>{(currentWrite.code==='REVISION_CONFLICT'||currentWrite.code==='OPERATION_CONFLICT')&&<p>其他写入已更新该记录。请重新读取后再提交；本次没有产生新的修订。</p>}{currentWrite.unknown&&<p className="moo-platform-record-warning">结果未知：内核可能已经提交。请使用同一操作标识重试或先读回核对；不要用新操作标识重复写入。</p>}</>}
     {currentWrite?.result&&<><h3>{currentWrite.result.replayed?'操作已重放':'写入已提交'}</h3><p>操作 {currentWrite.result.operationId} · 回执修订 {currentWrite.result.receipt.revision} · 模型 {currentWrite.result.model.modelId} / {currentWrite.result.model.version}{currentWrite.result.replayed?' · 未产生第二修订':''}</p><dl className="moo-semantic-values">{Object.entries(currentWrite.result.record.values).map(([key,value])=><React.Fragment key={key}><dt>{key}</dt><dd>{String(value)}</dd></React.Fragment>)}</dl></>}
     {!currentWrite&&<p role="status">提交后在这里显示内核回执、读回值与重放状态。</p>}
    </aside>
   </div>
   <section className="moo-platform-record-history" aria-label="平台记录历史">
    <h3>历史修订</h3>
    {currentHistory?.loading&&<p role="status">正在读取历史修订…</p>}
    {currentHistory?.error&&<p role="alert" className="moo-semantic-error">{currentHistory.error}</p>}
    {currentHistory?.value&&<><p className="moo-semantic-revision">最近 {currentHistory.value.revisions.length} 个修订{currentHistory.value.truncated?'（已达到上限，可能还有更早版本）':''}</p><ol className="moo-platform-record-revisions">{currentHistory.value.revisions.map(revision=><li key={revision.revision}><strong>修订 {revision.revision}</strong><small>{revision.typeId} · 模型 {revision.model.modelId} / {revision.model.version}</small><dl className="moo-semantic-values">{Object.entries(revision.values).map(([key,value])=><React.Fragment key={key}><dt>{key}</dt><dd>{String(value)}</dd></React.Fragment>)}</dl></li>)}</ol></>}
    {!currentHistory&&<p role="status">读取历史后在这里按修订查看字段值。</p>}
   </section>
   <section className="moo-platform-record-delete" aria-label="删除平台记录">
    <h3>删除</h3>
    <p className="moo-platform-record-warning">内核暂不支持删除平台记录：语义内核命令集尚无删除语义。删除入口保留用于明确说明该边界，不会伪造删除或直接修改存储。</p>
    {removeError&&<p role="alert" className="moo-semantic-error">{removeError}</p>}
    <Button size="sm" variant="outline" type="button" disabled={busy||!currentObjectId.trim()} onClick={remove}>尝试删除（将明确拒绝）</Button>
   </section>
  </>}
 </section>;
}
