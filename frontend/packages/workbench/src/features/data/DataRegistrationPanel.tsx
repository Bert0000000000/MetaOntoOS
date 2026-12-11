import React,{useEffect,useRef,useState} from 'react';
import type {DataService,RegisterParsedFilesInput,ParsedFilesRegistration} from '../../contracts/data.ts';
import type {RecognitionService,RecognitionTask,RecognitionSelection} from '../../contracts/recognition.ts';
import type {RegistrationContext,RegistrationContextService} from '../../contracts/registration-context.ts';
import {useWorkbenchUI} from '../../ui/WorkbenchUI';
import {validateUpload,recognitionRanges,recognitionRangeError} from '../ontology/recognition/review-state.ts';

type State='ready'|'busy'|'saved'|'error'|'unknown';
type Props={service:DataService;recognition:RecognitionService;context:RegistrationContextService;recoveryKey?:string;onSaved:()=>void;onClose:()=>void};
const message=(error:unknown)=>error instanceof Error?error.message:'数据服务暂不可用。';
/** Upload and conversation tasks share the same parsed-data registration command. */
export function DataRegistrationPanel({service,recognition,context,recoveryKey,onSaved,onClose}:Props){
 const {Button,Input,Modal}=useWorkbenchUI();
 const ownerRef=useRef({service,recognition,context});
 if(ownerRef.current.service!==service||ownerRef.current.recognition!==recognition||ownerRef.current.context!==context)ownerRef.current={service,recognition,context};
 const owner=ownerRef.current,abortRef=useRef<AbortController|null>(null);
 const [visibleOwner,setVisibleOwner]=useState(owner),[tasks,setTasks]=useState<RecognitionTask[]>([]),[taskId,setTaskId]=useState(''),[task,setTask]=useState<RecognitionTask|null>(null),[snapshot,setSnapshot]=useState<RegistrationContext|null>(null);
 const [files,setFiles]=useState<File[]>([]),[selected,setSelected]=useState<RegisterParsedFilesInput['files']>([]),[ranges,setRanges]=useState<RecognitionSelection[]>([]),[state,setState]=useState<State>('ready'),[error,setError]=useState('');
 const pending=useRef<RegisterParsedFilesInput|null>(null),uploadRequest=useRef<{key:string;id:string}|null>(null);
 const receiptReadback=useRef(false);
 const current=()=>ownerRef.current===owner&&!abortRef.current?.signal.aborted;
 const storageKey=recoveryKey?'metaontoos-data-registration:'+recoveryKey:null;
 function remember(input:RegisterParsedFilesInput|null){pending.current=input;if(!input)receiptReadback.current=false;if(storageKey)try{if(input)sessionStorage.setItem(storageKey,JSON.stringify(input));else sessionStorage.removeItem(storageKey);}catch{/* In-memory retry remains available. */}}
 function accept(value:RecognitionTask,model:RegistrationContext){
  setTask(value);setTaskId(value.id);setSnapshot(model);
  setSelected(value.files.filter(f=>f.status==='parsed').map(f=>({fileId:f.id,sheets:f.tables.map(t=>t.sheet),includeDocument:f.blocks.length>0})).filter(f=>f.sheets.length||f.includeDocument));
  setRanges(recognitionRanges(value));
 }
 useEffect(()=>{
  const abort=new AbortController();abortRef.current=abort;setVisibleOwner(owner);setTask(null);setSnapshot(null);setTasks([]);setFiles([]);setSelected([]);setTaskId('');setState('ready');setError('');pending.current=null;receiptReadback.current=false;uploadRequest.current=null;
  if(storageKey)try{const raw=sessionStorage.getItem(storageKey);if(raw&&raw.length<=16384){const input=JSON.parse(raw) as RegisterParsedFilesInput;if(typeof input.taskId==='string'&&typeof input.requestId==='string'){pending.current=input;setTaskId(input.taskId);setState('unknown');setError('上次登记结果未知，请重试原登记请求并读回确认。');}}}catch{/* Invalid local recovery never supplies authority. */}
  void recognition.list(abort.signal).then(value=>{if(current())setTasks(value);},reason=>{if(current())setError(message(reason));});
  return()=>{abort.abort();};
 },[service,recognition,context,recoveryKey]);
 async function run(action:()=>Promise<void>){
  if(state==='busy')return;setState('busy');setError('');
  try{await action();if(current())setState(previous=>previous==='busy'?'ready':previous);}
  catch(reason){if(!current())return;const failure=reason as {status?:number};const unknown=Boolean(pending.current)&&(receiptReadback.current||!failure.status||failure.status>=500);setState(unknown?'unknown':'error');setError((unknown?(receiptReadback.current?'登记已返回成功回执，后续读回未完成；保留原请求，请重试确认。 ':'登记结果未知；保留原请求，请重试确认。 '):'')+(failure.status===401?'登录已失效，请重新登录。':failure.status===403?'当前账号没有登记所需的本体写入和完整数据读写权限。':message(reason)));if(!unknown)remember(null);}
 }
 async function open(id:string){
 const signal=abortRef.current!.signal,[value,model]=await Promise.all([recognition.get(id.trim(),signal),context.load(undefined,signal)]);
  if(current()){accept(value,model);remember(null);}
 }
 async function upload(){
  validateUpload(files);const key=JSON.stringify(files.map(f=>[f.name,f.size,f.lastModified]));
  if(uploadRequest.current?.key!==key)uploadRequest.current={key,id:crypto.randomUUID()};
  const encoded=await Promise.all(files.map(async file=>{const bytes=new Uint8Array(await file.arrayBuffer());let text='';for(let i=0;i<bytes.length;i+=32768)text+=String.fromCharCode(...bytes.subarray(i,i+32768));return {name:file.name,base64:btoa(text)};}));
  const signal=abortRef.current!.signal,value=await recognition.create({entry:'upload',files:encoded,requestId:uploadRequest.current!.id},signal);
 const model=await context.load(undefined,signal);if(current()){accept(value,model);setFiles([]);uploadRequest.current=null;}
 }
 async function prepare(){
  const invalid=recognitionRangeError(ranges);if(invalid)throw Error(invalid);
 const signal=abortRef.current!.signal,value=await recognition.prepare(task!.id,{revision:task!.revision,selections:ranges},signal),model=await context.load(undefined,signal);
  if(current())accept(value,model);
 }
 async function register(){
  const signal=abortRef.current!.signal;
  if(!pending.current){
   const chosen=selected.filter(f=>f.sheets.length||f.includeDocument);if(!task||!snapshot||!chosen.length)throw Error('请先打开已解析任务并选择工作表。');
   // New backends expose the kernel head revision/digest separately from the PostgreSQL workspace
   // revision. Send both; an old backend omits them and keeps the legacy `modelRevision` meaning.
   const kernelHead=snapshot.modelRevision!==undefined&&snapshot.modelDigest!==undefined;
   remember({requestId:crypto.randomUUID(),taskId:task.id,taskRevision:task.revision,typeId:snapshot.modelId,modelRevision:kernelHead?snapshot.modelRevision!:snapshot.revision,...(kernelHead?{modelDigest:snapshot.modelDigest,workspaceRevision:snapshot.workspaceRevision??snapshot.revision}:{}),files:chosen});
  }
  const result:ParsedFilesRegistration=await service.register(pending.current!,signal);
  if(!current())return;
  receiptReadback.current=true;
  // A receipt alone is not a UI success. Confirm the current source metadata and canonical assets.
 const model=await context.load(undefined,signal);
  if(!current())return;
  // Compare the counter the receipt actually used: the kernel revision on the kernel-first channel,
  // the PostgreSQL workspace revision on legacy. Never compare one counter against the other.
  const kernelFirst=result.channel==='kernel-first';
  const expectedRevision=kernelFirst?result.modelRevision:result.workspaceRevision??result.modelRevision;
  const actualRevision=kernelFirst?model.modelRevision??model.revision:model.workspaceRevision??model.revision;
  if(actualRevision<expectedRevision)throw Error('本体修订读回过旧，无法确认登记结果。');
  if(kernelFirst&&result.modelDigest&&model.modelDigest&&result.modelDigest!==model.modelDigest)throw Error('模型摘要读回不一致，无法确认登记结果。');
  for(const file of result.registered){
   if(file.sourceId){const source=(model.model.sources as any[]|undefined)?.find(s=>s.id===file.sourceId);if(!source||!file.entities.every(entity=>source.entities?.some((e:any)=>e.id===entity.id&&e.assetRef?.dataSetId===file.dataSetId&&entity.fields.every(field=>e.fields?.includes(field)))))throw Error('来源登记读回不一致，无法确认结果。');}
   for(const id of file.assetIds){const detail=await service.get(id,signal);if(detail.asset.datasetId!==file.dataSetId||detail.asset.status!=='active')throw Error('数据资产读回不一致，无法确认结果。');}
  }
  if(!current())return;
  const latest=await recognition.get(result.taskId,signal);if(!current())return;
  accept(latest,model);remember(null);setState('saved');onSaved();
 }
 const active=visibleOwner===owner,viewTask=active?task:null,busy=state==='busy',uncertain=active&&state==='unknown';
 return <Modal open title="上传与登记文件来源" closeLabel="关闭文件登记" description="登记已解析文件，供现有本体选择数据源。" className="moo-data-modal moo-data-registration-modal" contentClassName="moo-data-modal-content" onClose={onClose}><section className="moo-data-registration" aria-label="上传与登记文件来源" aria-busy={busy}>
   <p>文件先保存为数据资产，再登记到本体的来源选择；无需创建本体。</p>
  <label>上传文件<input type="file" aria-label="选择数据文件" accept=".xlsx,.csv,.docx,.pdf" multiple disabled={busy||uncertain} onChange={event=>{setFiles(Array.from(event.target.files??[]));setError('');}}/></label>
  <Button disabled={busy||uncertain||!files.length} onClick={()=>{void run(upload);}}>上传并解析</Button>
  <div className="moo-data-search"><label>已解析任务 ID<Input name="registration-task-id" value={active?taskId:''} maxLength={100} disabled={busy||uncertain} onChange={event=>setTaskId(event.target.value)}/></label><Button disabled={busy||uncertain||!taskId.trim()} onClick={()=>{void run(()=>open(taskId));}}>打开任务</Button></div>
  <p className="moo-data-muted">最近 20 个任务；更早的任务可从资产来源复制任务 ID 打开。对话附件仍使用原生上传入口。</p>
  <ul>{active&&tasks.map(item=><li key={item.id}><Button variant="ghost" disabled={busy||uncertain} onClick={()=>{void run(()=>open(item.id));}}>{item.entry==='conversation'?'对话附件':'固定上传'} · {item.files.map(f=>f.name).join('、')} · {item.id}</Button></li>)}</ul>
  {viewTask&&<div><h3>{viewTask.entry==='conversation'?'对话附件':'固定上传'} · {viewTask.id}</h3>{viewTask.status==='running'&&<p role="status">正在分析，请等待或在识别审核中取消后登记。</p>}
   {viewTask.files.map(file=><fieldset key={file.id} disabled={busy||uncertain}><legend>{file.name} · {file.status==='parsed'?'已解析并保存':'尚未解析'}</legend>{file.tables.map(table=><label key={table.sheet}><input type="checkbox" checked={Boolean(selected.find(f=>f.fileId===file.id)?.sheets.includes(table.sheet))} onChange={event=>setSelected(previous=>previous.map(f=>f.fileId===file.id?{...f,sheets:event.target.checked?[...f.sheets,table.sheet]:f.sheets.filter(s=>s!==table.sheet)}:f))}/>{table.sheet} · 已保存 {table.dataRowCount??'未知'} 行 · 表头第 {table.headerRow} 行 · 字段 {table.columns.map(c=>c.name).join('、')}</label>)}{file.blocks.length>0&&<label><input type="checkbox" checked={Boolean(selected.find(f=>f.fileId===file.id)?.includeDocument)} onChange={event=>setSelected(previous=>previous.map(f=>f.fileId===file.id?{...f,includeDocument:event.target.checked}:f))}/>文本资料已入库，可用于识别，尚无表格字段映射。</label>}</fieldset>)}
   {ranges.length>0&&<details><summary>核对或调整解析范围</summary>{ranges.map((range,index)=><fieldset key={range.fileId+range.sheet} disabled={busy||uncertain}><legend>{range.sheet}</legend>{(['headerRow','rowStart','rowEnd','columnStart','columnEnd'] as const).map(key=><label key={key}>{({headerRow:'表头行',rowStart:'起始行',rowEnd:'结束行',columnStart:'起始列',columnEnd:'结束列'})[key]}<Input type="number" min={1} value={range[key]??''} onChange={event=>setRanges(previous=>previous.map((r,i)=>i===index?{...r,[key]:Number(event.target.value)}:r))}/></label>)}</fieldset>)}<Button disabled={busy||uncertain} onClick={()=>{void run(prepare);}}>重新解析并保存范围</Button><p>修改范围后须先重新解析保存，再登记。</p></details>}
   <Button disabled={busy||uncertain||viewTask.status==='running'||JSON.stringify(ranges)!==JSON.stringify(recognitionRanges(viewTask))||!selected.some(f=>f.sheets.length||f.includeDocument)} onClick={()=>{void run(register);}}>登记为本体来源</Button>
   {state==='error'&&<Button disabled={busy} onClick={()=>{void run(()=>open(viewTask.id));}}>刷新任务与本体</Button>}
  </div>}
  {uncertain&&<Button disabled={busy} onClick={()=>{void run(register);}}>重试原登记请求</Button>}
  {active&&state==='saved'&&<p role="status">已读回确认：来源已登记。刷新本体页面后可在数据源绑定中选择。</p>}
  {active&&error&&<p role="alert">{error}</p>}{busy&&<p role="status">正在读取或保存，请稍候…</p>}
 </section></Modal>;
}
