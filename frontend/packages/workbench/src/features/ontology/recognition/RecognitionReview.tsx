import React,{useEffect,useId,useRef,useState} from 'react';
import type {RefObject,SetStateAction} from 'react';
import type {RecognitionService,RecognitionTask,RecognitionSelection,SaveRecognitionDraftInput} from '../../../contracts/recognition.ts';
import type {OntologySnapshot,OntologyService} from '../../../contracts/ontology.ts';
import {useWorkbenchUI} from '../../../ui/WorkbenchUI';
import {useBusinessModal} from '../use-business-modal';
import {mergeReview,reviewIssues,validateUpload,recognitionRanges,recognitionRangeError,recognitionGeneration,restoreRecognitionLocalDraft} from './review-state';
import type {ReviewState} from './review-state';
import {RecognitionParse} from './RecognitionParse';
import {RecognitionCandidates} from './RecognitionCandidates';
import {RecognitionIndexes} from './RecognitionIndexes';
import {monitorRecognitionTask} from './analysis-monitor';

type Step=1|2|3|4;
const steps=['解析文档','AI 分析','人工确认','确认入库'];
const statuses:Record<string,string>={parsed:'文档已解析','parse-failed':'文档解析未完成',running:'AI 正在分析',ready:'AI 分析已完成',failed:'AI 分析失败',cancelled:'AI 分析已取消',interrupted:'AI 分析中断'};
const message=(e:unknown)=>e instanceof Error?e.message:'操作未完成，请重试。';
const taskStep=(task:RecognitionTask):Step=>task.workflow?.step??(task.candidates.length?3:['running','failed','cancelled','interrupted'].includes(task.status)?2:1);
const rangeKey=(ranges:RecognitionSelection[])=>JSON.stringify(ranges.map(r=>[r.fileId,r.sheet,r.headerRow,r.rowStart,r.rowEnd,r.columnStart,r.columnEnd]));
function readBuffer(key:string):unknown{try{return JSON.parse(sessionStorage.getItem(key)??'null');}catch{return;}}

export function RecognitionReview({service,ontology,snapshot,onSnapshot,onClose,background,returnFocus,sessionId,taskId,readonly=false}:{service:RecognitionService;ontology:OntologyService;snapshot:OntologySnapshot;onSnapshot:(s:OntologySnapshot)=>void;onClose:()=>void;background:RefObject<HTMLElement>;returnFocus:HTMLElement|null;sessionId:string;taskId?:string;readonly?:boolean}){
 const {Button}=useWorkbenchUI(),dialog=useRef<HTMLElement>(null),title=useId();
 const [tasks,setTasks]=useState<RecognitionTask[]>([]),[task,setTask]=useState<RecognitionTask|null>(null),[review,setReview]=useState<ReviewState>(),[step,setStep]=useState<Step>(1);
 const [error,setError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(''),[saveStatus,setSaveStatus]=useState(''),[ack,setAck]=useState(false),[instructions,setInstructions]=useState(''),[ranges,setRanges]=useState<RecognitionSelection[]>([]),[files,setFiles]=useState<File[]>([]);
 const [analysisUncertain,setAnalysisUncertain]=useState(false),[analysisRecovering,setAnalysisRecovering]=useState(false),startError=useRef('');
 const alive=useRef(true),generation=useRef(0),taskRef=useRef(task),reviewRef=useRef(review),stepRef=useRef(step),instructionsRef=useRef(instructions),rangesRef=useRef(ranges),snapshotRef=useRef(snapshot),busyRef=useRef(busy),analysisRuns=useRef(0);
 taskRef.current=task;reviewRef.current=review;stepRef.current=step;instructionsRef.current=instructions;rangesRef.current=ranges;snapshotRef.current=snapshot;busyRef.current=busy;
 const saves=useRef<Promise<unknown>>(Promise.resolve()),savedKey=useRef(''),autoSaveBlocked=useRef(false),recoveryRevision=useRef(0);
 const uploadRequest=useRef<{key:string;requestId:string}|null>(null);
 const buffer=(id:string)=>'metaontoos-ontology-edit-buffer-v1:'+encodeURIComponent(sessionId)+':recognition:'+id;
 const uploadKey=(list:File[])=>list.map(file=>[file.name,file.size,file.lastModified].join('\u0000')).join('\u0001');
 const completed=task?.workflow?.status==='completed',running=task?.status==='running'||busy==='analyze'||analysisUncertain;
 const rangeError=recognitionRangeError(ranges),issues=task&&review?reviewIssues(review,task,snapshot.model):[],changed=Boolean(task&&task.targetModelRevision!==snapshot.revision);
 const hasTableSheets=Boolean(task?.files.some(file=>file.status==='parsed'&&file.availableSheets.length));
 const selectionError=hasTableSheets&&ranges.length===0?'请至少选择一张工作表。':'';
 const stepOneError=rangeError||selectionError;
 const confirmationChanged=Boolean(task?.workflow?.confirmation&&task.workflow.confirmation.modelRevision!==snapshot.revision);
 function cacheLocal(dirty=true){
  const current=taskRef.current;if(!current||readonly)return;
  try{sessionStorage.setItem(buffer(current.id),JSON.stringify({version:2,taskId:current.id,revision:autoSaveBlocked.current?recoveryRevision.current:current.revision,generation:recognitionGeneration(current),dirty:dirty&&stepRef.current!==4&&current.workflow?.status!=='completed',step:stepRef.current,instructions:instructionsRef.current,ranges:rangesRef.current,...(reviewRef.current?.resultGeneration?{review:reviewRef.current}:{})}));}catch{}
 }
 function changeReview(value:ReviewState){reviewRef.current=value;setReview(value);cacheLocal();}
 function changeRanges(value:SetStateAction<RecognitionSelection[]>){const next=typeof value==='function'?value(rangesRef.current):value;rangesRef.current=next;setRanges(next);cacheLocal();}
 function changeInstructions(value:string){instructionsRef.current=value;setInstructions(value);cacheLocal();}
 function changeStep(value:Step){stepRef.current=value;setStep(value);setAck(false);cacheLocal();}
 function remember(t:RecognitionTask){setTasks(old=>[t,...old.filter(v=>v.id!==t.id)].slice(0,20));}
 function accept(t:RecognitionTask,restore=false){
  if(!alive.current)return;
  const recovered=restore?restoreRecognitionLocalDraft(t,readBuffer(buffer(t.id))):undefined;
  taskRef.current=t;setTask(t);
  const merged=mergeReview(recovered?.review??(restore?undefined:reviewRef.current),t,snapshotRef.current.model);reviewRef.current=merged;setReview(merged);
  const selected=recovered?.ranges??(t.workflow?.ranges?.length?t.workflow.ranges:recognitionRanges(t));
  rangesRef.current=selected;setRanges(selected);
  const prompt=recovered?.instructions??t.workflow?.instructions??'';instructionsRef.current=prompt;setInstructions(prompt);
  const phase=recovered?.step??taskStep(t);stepRef.current=phase;setStep(phase);setAck(false);remember(t);savedKey.current='';
  autoSaveBlocked.current=Boolean(recovered&&recovered.revision<t.revision);
  recoveryRevision.current=recovered?.revision??t.revision;
  setSaveStatus(recovered?'已恢复本地未同步的草稿':'草稿已保存');
  if(recovered)setNotice(autoSaveBlocked.current?'已恢复本地未同步编辑；服务端草稿也有变化，请核对后点击保存草稿。':'已恢复尚未同步的编辑，将继续保存为草稿。');
  cacheLocal(Boolean(recovered));
 }
 function draftInput(target:Step):Omit<SaveRecognitionDraftInput,'revision'>{
  const t=taskRef.current!,r=reviewRef.current;
  return {step:target,instructions:instructionsRef.current,ranges:rangesRef.current,
   ...(r?.resultGeneration&&t.candidates.length?{review:{resultGeneration:r.resultGeneration,edits:r.edits,selected:r.selected,decisions:r.decisions}}:{}),
   ...(target===4?{modelRevision:snapshotRef.current.revision,...(ack?{acknowledgeModelChange:true}:{})}:{})};
 }
 function persist(target?:Step):Promise<RecognitionTask|undefined>{
  const id=taskRef.current?.id;
  const next=saves.current.catch(()=>{}).then(async()=>{
   const current=taskRef.current;if(!id||!current||current.id!==id||!alive.current)return;
   if(readonly||current.status==='running'||current.workflow?.status==='completed'&&target===undefined)return current;
   const destination=target??stepRef.current;
   // Final confirmation has an immutable saved payload; autosave cannot replace it.
   if(destination===4&&target===undefined)return current;
   const input=draftInput(destination),key=JSON.stringify(input);
   if(target!==4&&key===savedKey.current){autoSaveBlocked.current=false;cacheLocal(false);return current;}
   cacheLocal();
   setSaveStatus('正在保存草稿…');
   const result=await service.saveDraft(id,{revision:current.revision,...input});
   if(alive.current&&taskRef.current?.id===id){
    taskRef.current=result;setTask(result);remember(result);savedKey.current=key;autoSaveBlocked.current=false;
    const synchronized=destination===4||JSON.stringify(draftInput(destination))===key;cacheLocal(!synchronized);setSaveStatus(synchronized?'草稿已保存':'正在保存新的编辑…');
   }
   return result;
  });
  saves.current=next;return next;
 }
 async function list(){try{const items=await service.list();if(alive.current)setTasks(items);}catch(e){if(alive.current)setError(message(e));}}
 async function open(id:string){
  setAnalysisUncertain(false);setAnalysisRecovering(false);
  const ticket=++generation.current;setBusy('load');busyRef.current='load';setError('');setNotice('');
  try{await persist();const value=await service.get(id);if(alive.current&&ticket===generation.current)accept(value,true);}
  catch(e){if(alive.current)setError(message(e));}
  finally{if(alive.current){setBusy('');busyRef.current='';}}
 }
 async function recoverConflict(){
  const id=taskRef.current?.id;if(!id)return;
  const [latest,model]=await Promise.all([service.get(id),ontology.load()]);
  if(taskRef.current?.id!==id)return;
  accept(latest,true);snapshotRef.current=model;onSnapshot(model);setAck(false);
  if(latest.workflow?.status!=='completed'&&latest.candidates.length){changeStep(3);const r=reviewRef.current;if(r)changeReview({...r,pending:undefined});}
  setNotice('已重新读取本体与草稿；请核对候选内容和模型变化，再进行人工确认。');
 }
 async function execute(kind:string,run:()=>Promise<void>){
  if(readonly||busyRef.current&&kind!=='cancel')return;
  busyRef.current=kind;setBusy(kind);setError('');setNotice('');
  try{await run();}
  catch(e){if(alive.current){setError(message(e));setSaveStatus('草稿保存未完成');if((e as {status?:number}).status===409)try{await recoverConflict();}catch(failure){setNotice('重新读取未完成：'+message(failure));}}}
  finally{if(alive.current&&busyRef.current===kind){busyRef.current='';setBusy('');void list();}}
 }
 function close(){if(busyRef.current&&busyRef.current!=='analyze')return;if(taskRef.current?.status==='running'||busyRef.current==='analyze'||analysisUncertain||!taskRef.current&&!files.length||readonly){onClose();return;}void execute('save',async()=>{if(!taskRef.current)await upload();await persist();onClose();});}
 useBusinessModal(dialog,background,returnFocus,close);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
 useEffect(()=>{void list();if(taskId)void open(taskId);},[service,taskId]);
 useEffect(()=>{
  if(!task||busy||readonly||task.status==='running'||completed||step===4||autoSaveBlocked.current)return;
  const timer=setTimeout(()=>{if(!autoSaveBlocked.current)void persist().catch(e=>{if(alive.current){setError('保存识别草稿未完成：'+message(e));setSaveStatus('草稿保存未完成');}});},600);
  return()=>clearTimeout(timer);
 },[review?.edits,review?.selected,review?.decisions,instructions,ranges,step,task?.id,task?.status,busy,readonly,completed]);
 useEffect(()=>{if(task){const merged=mergeReview(reviewRef.current,task,snapshot.model);reviewRef.current=merged;setReview(merged);setAck(false);}},[snapshot.revision]);
 useEffect(()=>{
  if(!task||task.status!=='running'&&!analysisUncertain)return;
  return monitorRecognitionTask(service,task.id,{
   onTask(value){
    if(!alive.current||taskRef.current?.id!==value.id)return false;
    if(value.revision<taskRef.current.revision)return true;
    if(analysisUncertain&&value.status!=='running'&&value.runs.length<=analysisRuns.current){setAnalysisUncertain(false);setError(startError.current||'尚未确认分析启动，请重试。');return false;}
    setAnalysisUncertain(false);
    if(value.revision!==taskRef.current.revision||value.status!==taskRef.current.status)accept(value);
    return value.status==='running';
   },
   onConnection:setAnalysisRecovering,
   onFatal(e){if(alive.current){setAnalysisUncertain(false);setAnalysisRecovering(false);setError(message(e));}}
  });
 },[task?.id,task?.status,analysisUncertain,service]);
 async function upload(){
  validateUpload(files);
  const key=uploadKey(files);
  if(!uploadRequest.current||uploadRequest.current.key!==key)uploadRequest.current={key,requestId:crypto.randomUUID()};
  const request=uploadRequest.current;
  const encoded=await Promise.all(files.map(async file=>{const data=new Uint8Array(await file.arrayBuffer());let text='';for(let i=0;i<data.length;i+=32768)text+=String.fromCharCode(...data.subarray(i,i+32768));return {name:file.name,base64:btoa(text)};}));
  const created=await service.create({entry:'upload',files:encoded,requestId:request.requestId});
  accept(created,true);uploadRequest.current=null;setFiles([]);
 }
 async function applyRanges(){
  if(rangeError)throw Error(rangeError);await persist(1);const current=taskRef.current!;
  accept(await service.prepare(current.id,{revision:current.revision,selections:rangesRef.current}));
 }
 async function reparse(){
  await persist(1);const current=taskRef.current!;
  accept(await service.prepare(current.id,{revision:current.revision,selections:[]}));
 }
 async function removeFile(fileId:string){
  await persist(1);const current=taskRef.current!;
  accept(await service.removeFile(current.id,fileId,current.revision));
 }
 async function goTo(target:Step){
  if(!task)return;
  if(target===4&&reviewRef.current?.selected.some(id=>reviewRef.current?.decisions?.[id]?.mode==='link-existing')){
   await saves.current.catch(()=>{});
   const current=taskRef.current!,[latest,model]=await Promise.all([service.get(current.id),ontology.load()]);
   if(!alive.current||taskRef.current?.id!==current.id)return;
   if(latest.revision!==current.revision||model.revision!==snapshotRef.current.revision){
    snapshotRef.current=model;onSnapshot(model);accept(latest);changeStep(3);
    throw Error('任务或模型已变化，已重新读取；请核对关联目标和字段后重新确认。');
   }
  }
  if(target===2&&stepRef.current===1){
   const current=taskRef.current!,hasTables=current.files.some(file=>file.status==='parsed'&&file.availableSheets.length);
   if(hasTables&&!rangesRef.current.length)throw Error('请至少选择一张工作表。');
   if(rangesRef.current.length&&(!current.selections.length||rangeKey(recognitionRanges(current))!==rangeKey(rangesRef.current)))await applyRanges();
  }
  if(target!==4&&reviewRef.current?.pending)changeReview({...reviewRef.current,pending:undefined});
  const saved=await persist(target);if(!saved)return;changeStep(target);
  if(target===4)changeReview(mergeReview(undefined,saved,snapshotRef.current.model));
 }
 async function newTask(){
  setAnalysisUncertain(false);setAnalysisRecovering(false);
  await persist();generation.current++;taskRef.current=null;setTask(null);reviewRef.current=undefined;setReview(undefined);rangesRef.current=[];setRanges([]);instructionsRef.current='';setInstructions('');changeStep(1);setFiles([]);savedKey.current='';autoSaveBlocked.current=false;setSaveStatus('');
 }
 async function analyze(){
  analysisRuns.current=taskRef.current!.runs.length;await goTo(2);
  const current=taskRef.current!,id=current.id;changeStep(2);
  try{
   const value=await service.analyze(id,{revision:current.revision,...(instructionsRef.current.trim()?{instructions:instructionsRef.current}:{})});
   if(taskRef.current?.id===id&&value.revision>=taskRef.current.revision)accept(value);
  }catch(e){
   const status=(e as {status?:number}).status;if(status&&status<500)throw e;
   if(alive.current&&taskRef.current?.id===id){startError.current=message(e);setAnalysisUncertain(true);setAnalysisRecovering(true);}
  }
 }
 async function commit(){
  const current=taskRef.current!,r=reviewRef.current!;
  if(!current.workflow?.confirmation)throw Error('请先完成人工确认。');
  const input=current.workflow.confirmation;changeReview({...r,pending:input});
  const result=await service.adopt(current.id,input);
  snapshotRef.current=result.snapshot;onSnapshot(result.snapshot);
  accept(await service.get(current.id),true);
  setNotice('已确认 '+result.candidateIds.length+' 项，其中关联已有对象 '+result.adopted.filter(a=>a.mode==='link-existing').length+' 项；变更保留为未发布草稿。');
  document.dispatchEvent(new CustomEvent('metaontoos-ontology-frontend-changed'));
 }
 function linkedSummary(candidateId:string){
  const decision=review?.decisions?.[candidateId];if(decision?.mode!=='link-existing')return '';
  const target=snapshot.model.working.objects.find(o=>o.id===decision.targetObjectId);
  return decision.sources.flatMap(source=>source.mappings.map(mapping=>{const property=target?.properties.find(p=>p.id===mapping.targetPropertyId);return source.sheet+' / '+mapping.sourceField+' → '+(property?property.name+' ('+property.key+')':mapping.targetPropertyId);})).join('；');
 }
 const selectable=review?.selected??[];
 const chosen=task?.candidates.filter(c=>selectable.includes(c.id))??[];
 const canStep=(value:Step)=>value===step||!completed&&(value===1||value===2&&Boolean(task?.files.every(f=>f.status==='parsed'))&&(!hasTableSheets||ranges.length>0)||value===3&&Boolean(task?.candidates.length&&task.status==='ready')||value===4&&Boolean(task?.workflow?.confirmation));

 return <section ref={dialog} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby={title} className="moo-object-fullscreen moo-recognition" data-testid="ontology-recognition">
  <header className="moo-flow-header"><div><p className="moo-object-eyebrow">本体中心 · 文件辅助建模</p><h1 id={title}>上传文档识别</h1><p>解析文档、AI 分析、人工确认后入库；未完成的进度保存为识别草稿。</p></div><Button aria-label="关闭识别审核" disabled={Boolean(busy)&&busy!=='analyze'} onClick={close}>×</Button></header>
  <nav aria-label="文档识别步骤" className="moo-recognition-steps"><ol>{steps.map((label,index)=>{const value=(index+1) as Step;return <li key={label}><Button aria-label={'第'+value+'步：'+label} aria-current={step===value?'step':undefined} disabled={Boolean(busy)||!canStep(value)} onClick={()=>{if(value!==step)void execute('save',()=>goTo(value));}}><span className="moo-recognition-step-number">{completed?'✓':value}</span><span>{label}</span></Button></li>;})}</ol></nav>
  <div className="moo-flow-body moo-recognition-body">
   <aside className="moo-recognition-tasks"><h2>识别草稿</h2>{task&&<Button disabled={Boolean(busy)} onClick={()=>{void execute('save',newTask);}}>新建识别</Button>}<p className="moo-object-muted">未完成的任务可从上次步骤继续。</p>{tasks.length===0&&<p className="moo-object-muted">暂无识别草稿</p>}{tasks.map(item=><Button key={item.id} disabled={Boolean(busy)} onClick={()=>{void open(item.id);}} aria-pressed={task?.id===item.id}><span>{item.files.map(file=>file.name).join('、')}<small>{item.workflow?.status==='completed'?'已入库':'草稿 · 第'+taskStep(item)+'步 '+steps[taskStep(item)-1]}</small></span></Button>)}</aside>
   <main className="moo-recognition-main">
    {error&&<p role="alert" className="moo-object-error">{error}</p>}{notice&&<p role="status" className="moo-object-notice">{notice}</p>}
    {task&&<header className="moo-object-section-heading"><div><h2>{task.files.map(file=>file.name).join('、')}</h2><p role="status"><span className="moo-object-tag">{completed?'已入库':'识别草稿'}</span> {statuses[task.status]}</p></div><Button disabled={Boolean(busy)} onClick={()=>{void execute('refresh',async()=>{await persist();const id=taskRef.current!.id;const [value,model]=await Promise.all([service.get(id),ontology.load()]);snapshotRef.current=model;onSnapshot(model);accept(value);});}}>重新读取任务与模型</Button></header>}
    {step===1&&<section aria-label="第一步解析文档">
     {!task?<section className="moo-object-card">
      <h2>上传并解析</h2>
      <p>选择文件后先保存原件并解析；解析完成后可勾选工作表、调整表头与有效范围。</p>
      <label className="moo-object-field"><span>上传文件</span><input aria-label="选择识别文件" type="file" accept=".xlsx,.csv,.docx,.pdf" multiple disabled={readonly||Boolean(busy)} onChange={e=>{const next=Array.from(e.target.files??[]);setFiles(next);try{validateUpload(next);setError('');}catch(e){setError(message(e));}}}/></label>
      {files.length>0&&<p className="moo-object-muted">已选择 {files.length} 个文件，合计 {(files.reduce((sum,file)=>sum+file.size,0)/1024).toFixed(1)} KiB。</p>}
      {files.map((file,index)=><div className="moo-object-section-heading" key={file.name+'\0'+file.size+'\0'+file.lastModified+'\0'+index}><p>{file.name} · {(file.size/1024).toFixed(1)} KiB</p><Button disabled={readonly||Boolean(busy)} onClick={()=>setFiles(old=>old.filter((_,position)=>position!==index))}>移除</Button></div>)}
      <details className="moo-object-muted"><summary>格式与限制</summary><p>支持 XLSX、CSV、DOCX 和文字 PDF；每个文件最多 8 MiB，最多 4 个，合计 16 MiB。表格最多 64 个工作表/文件、每表 1 万行、256 列、25 万单元格；正文最多 20 万字符、100 页。CSV 需 UTF-8；扫描版 PDF 不支持 OCR；DOCX 内表格按段落读取。</p></details>
      <Button variant="primary" disabled={readonly||Boolean(busy)||!files.length} onClick={()=>{void execute('upload',upload);}}>{busy==='upload'?'正在解析文档，请稍候…':'上传并解析'}</Button>
     </section>:
      <RecognitionParse task={task} ranges={ranges} setRanges={changeRanges} disabled={readonly||Boolean(busy)||running} selectionError={selectionError} onApply={()=>{void execute('prepare',applyRanges);}} onReparse={()=>{void execute('prepare',reparse);}} onRemove={fileId=>{void execute('remove',()=>removeFile(fileId));}}/>}
    </section>}
    {analysisRecovering&&<p role="status" className="moo-object-notice">连接暂时中断，正在自动恢复分析进度。文档与任务已保存，无需重复分析。</p>}{step===2&&task&&<section className="moo-object-card" aria-label="第二步AI分析"><h2>AI 分析文档与本体</h2><p>分析文档中的业务对象、自身属性、对象关系和关联语义，并为候选保留来源依据。</p><p>已解析 {task.files.length} 个文件；仅选定的文档内容会交给当前配置的模型。</p><label className="moo-object-field"><span>识别要求</span><textarea aria-label="识别要求" rows={5} value={instructions} disabled={readonly||Boolean(busy)||running} onChange={e=>changeInstructions(e.target.value)} placeholder="补充业务范围、关注的对象或属性，AI 将给出待人工确认的建议。"/></label>
     {task.error&&<p role="alert" className="moo-object-error">{task.error.message} 文档与草稿已保留，可以重试。</p>}
     {task.candidates.length>0&&<p className="moo-object-notice">已有 AI 分析结果。重新分析将替换本任务未入库的候选和人工修改。</p>}
     <div className="moo-object-actions"><Button variant="primary" disabled={readonly||Boolean(busy)||running} onClick={()=>{void execute('analyze',analyze);}}>{running?'正在 AI 分析…':task.status==='failed'||task.status==='interrupted'||task.status==='cancelled'?'重试 AI 分析':task.candidates.length?'重新进行 AI 分析':'开始 AI 分析'}</Button>{running&&<Button disabled={readonly||busy==='cancel'} onClick={()=>{void execute('cancel',async()=>{const current=await service.get(task.id);accept(await service.cancel(task.id,current.revision));});}}>取消识别</Button>}</div>
    </section>}
    {step===3&&task&&review&&<section aria-label="第三步人工确认"><h2>人工确认</h2><p>核对候选的对象、属性、关系和来源，编辑后勾选本次准备入库的内容。</p>{task.questions.map((q,index)=><p key={index} className="moo-object-notice">待确认：{q}</p>)}
     <RecognitionCandidates task={task} review={review} model={snapshot.model} onChange={changeReview} onConfirm={()=>{void execute('confirm',()=>goTo(4));}} confirmBlocked={readonly||Boolean(busy)||issues.length>0||changed&&!ack} disabled={readonly||Boolean(busy)}/>
     <section className="moo-object-card">{changed&&<div className="moo-object-notice"><h3>当前模型已变化</h3><p>当前有 {snapshot.model.working.objects.length} 个对象、{snapshot.model.working.relations.length} 个关系。请核对编码与关系端点后确认。</p><label className="moo-object-checkbox"><input type="checkbox" aria-label="已核对模型变化" checked={ack} onChange={e=>setAck(e.target.checked)}/>我已核对当前模型变化</label></div>}{issues.length>0&&<ul role="alert" className="moo-object-error">{issues.map(issue=><li key={issue}>{issue}</li>)}</ul>}<p>本次选中 {selectable.length} 项。下一步核对入库汇总。</p></section>
    </section>}
    {step===4&&task&&review&&<section className="moo-object-card" aria-label="第四步确认入库"><h2>{completed?'入库完成':'确认入库'}</h2>
     {completed?<><p role="status">已完成审核 {task.workflow!.adoptedCandidateIds.length} 项。</p><p>当前定义为未发布草稿，可继续在本体中心维护，并按已有发布流程核对。</p><ul>{task.candidates.filter(c=>task.workflow!.adoptedCandidateIds.includes(c.id)).map(c=><li key={c.id} data-candidate-id={c.id}>{String(review.edits[c.id]?.name??c.definition.name)} <span className="moo-object-tag">已采纳</span></li>)}</ul><RecognitionIndexes task={task} model={snapshot.model} service={service} disabled={readonly||Boolean(busy)} onTask={value=>accept(value)}/>{task.candidates.some(c=>!task.workflow!.adoptedCandidateIds.includes(c.id))&&<Button disabled={readonly||Boolean(busy)} onClick={()=>{void execute('save',()=>goTo(3));}}>继续处理其余候选</Button>}</>:
      <><p>人工确认已完成。请核对本次准备写入的本体定义，点击“确认入库”后提交。</p><div className="moo-recognition-summary"><span>{chosen.filter(c=>c.kind==='object'&&review.decisions?.[c.id]?.mode!=='link-existing').length} 个新建对象</span><span>{chosen.filter(c=>review.decisions?.[c.id]?.mode==='link-existing').length} 个关联已有对象</span><span>{chosen.filter(c=>c.kind==='relation').length} 个关系</span><span>{chosen.filter(c=>c.kind==='semantic').length} 项语义</span></div><ul>{chosen.map(c=><li key={c.id} data-candidate-id={c.id}><strong>{String(review.edits[c.id]?.name??c.definition.name)}</strong> · {String(review.edits[c.id]?.key??c.definition.key)}{review.decisions?.[c.id]?.mode==='link-existing'&&<span> · 关联目标 {snapshot.model.working.objects.find(o=>o.id===(review.decisions![c.id] as any).targetObjectId)?.name} · {linkedSummary(c.id)}</span>}{c.kind==='object'&&review.decisions?.[c.id]?.mode!=='link-existing'&&<span> · {(review.edits[c.id].properties as unknown[])?.length??0} 个自身属性</span>}</li>)}</ul><p className="moo-object-muted">确认后写入本体草稿，正式发布沿用本体中心的发布流程。其余候选可稍后继续处理。</p>{confirmationChanged&&<p role="alert" className="moo-object-error">本体已变化，请返回人工确认并核对最新模型。</p>}<Button disabled={readonly||Boolean(busy)} onClick={()=>{void execute('save',()=>goTo(3));}}>返回人工确认</Button></>}
    </section>}
   </main>
  </div>
  <footer className="moo-flow-footer"><p role="status">{completed?'入库已完成':task?saveStatus||'识别草稿已保存':'解析后将保存为识别草稿'}</p><div className="moo-object-actions">{task&&!completed&&step!==4&&<Button disabled={readonly||Boolean(busy)||running} onClick={()=>{void execute('save',async()=>{await persist();});}}>保存草稿</Button>}<Button disabled={Boolean(busy)&&busy!=='analyze'} onClick={close}>{completed?'关闭':'保存草稿并关闭'}</Button>
   {step===1&&task&&<Button variant="primary" disabled={readonly||Boolean(busy)||task.files.some(f=>f.status!=='parsed')||Boolean(stepOneError)} onClick={()=>{void execute('save',()=>goTo(2));}}>下一步：AI 分析</Button>}
   {step===2&&task?.status==='ready'&&task.candidates.length>0&&<Button variant="primary" disabled={readonly||Boolean(busy)} onClick={()=>{void execute('save',()=>goTo(3));}}>下一步：人工确认</Button>}
   {step===3&&task&&review&&<Button variant="primary" disabled={readonly||Boolean(busy)||!selectable.length||issues.length>0||changed&&!ack} onClick={()=>{void execute('confirm',()=>goTo(4));}}>确认审核，下一步</Button>}
   {step===4&&!completed&&<Button variant="primary" disabled={readonly||Boolean(busy)||!task?.workflow?.confirmation||confirmationChanged} onClick={()=>{void execute('adopt',commit);}}>确认入库 ({selectable.length})</Button>}
  </div></footer>
 </section>;
}
