import type {RecognitionTask,RecognitionCandidate,RecognitionAdoptionInput,RecognitionSelection,RecognitionTable,RecognitionDecision} from '../../../contracts/recognition.ts';
import type {OntologyModel} from '../../../contracts/ontology.ts';
import {validRecognitionDraftRanges,validRecognitionReviewDraft,recognitionReviewSelections} from '../../../contracts/recognition-draft.ts';
export interface ReviewState {taskId:string;resultGeneration?:string;edits:Record<string,RecognitionCandidate['definition']>;selected:string[];decisions?:Record<string,RecognitionDecision>;adopted:string[];pending?:RecognitionAdoptionInput}
export interface RecognitionLocalDraft {version:2;taskId:string;revision:number;generation:string;dirty:boolean;step:1|2|3|4;instructions:string;ranges:RecognitionSelection[];review?:ReviewState}
export function recognitionGeneration(task:RecognitionTask):string{return task.runs.at(-1)?.id??'parsed';}
/** Only unsynchronized fields from the same analysis can supplement a durable draft. */
export function restoreRecognitionLocalDraft(task:RecognitionTask,value:unknown):RecognitionLocalDraft|undefined {
 if(!value||typeof value!=='object'||Array.isArray(value)||task.workflow?.status==='completed')return;
 const draft=value as RecognitionLocalDraft;
 if(draft.version===undefined&&!task.workflow?.review&&task.status==='ready'&&task.candidates.length){
  const legacy=value as ReviewState,successful=[...task.runs].reverse().find(run=>run.status==='succeeded')?.id;
  if(legacy.taskId===task.id&&successful&&legacy.resultGeneration===successful&&validRecognitionReviewDraft(legacy,task.candidates))return {version:2,taskId:task.id,revision:task.revision,generation:recognitionGeneration(task),dirty:true,step:3,instructions:task.workflow?.instructions??'',ranges:task.workflow?.ranges??recognitionRanges(task),review:structuredClone(legacy)};
 }
 if(draft.version!==2||draft.taskId!==task.id||draft.dirty!==true||!Number.isSafeInteger(draft.revision)||draft.revision>task.revision||draft.generation!==recognitionGeneration(task))return;
 if(![1,2,3].includes(draft.step)||typeof draft.instructions!=='string'||draft.instructions.length>4000||!validRecognitionDraftRanges(draft.ranges))return;
 if(draft.step>=3&&(task.status!=='ready'||!task.candidates.length))return;
 if(draft.review&&(!validRecognitionReviewDraft(draft.review,task.candidates)||draft.review.resultGeneration!==[...task.runs].reverse().find(run=>run.status==='succeeded')?.id))return;
 if(draft.step>=3&&!draft.review)return;
 return structuredClone(draft);
}
export function previewRowValues(table:Pick<RecognitionTable,'columns'>,row:RecognitionTable['rows'][number]):string[]{return table.columns.map(column=>row.values[column.column-1]??'');}
export function recognitionRanges(task:RecognitionTask):RecognitionSelection[]{
 if(task.selections.length)return task.selections.map(saved=>{
  const range=structuredClone(saved),sheet=task.files.find(file=>file.id===range.fileId)?.availableSheets.find(sheet=>sheet.sheet===range.sheet);
  return {...range,columnStart:range.columnStart??1,columnEnd:range.columnEnd??sheet?.columns};
 });
 return task.files.flatMap(file=>file.availableSheets.map(sheet=>{
  const headerRow=file.tables.find(table=>table.sheet===sheet.sheet)?.headerRow??sheet.firstRow;
  return {fileId:file.id,sheet:sheet.sheet,headerRow,rowStart:headerRow+1,rowEnd:sheet.lastRow,columnStart:1,columnEnd:sheet.columns};
 }));
}
export function recognitionRangeError(ranges:RecognitionSelection[]):string{
 for(const range of ranges){
  const prefix=`${range.sheet}：`;
  if(![range.headerRow,range.rowStart,range.rowEnd,range.columnStart,range.columnEnd].every(value=>Number.isSafeInteger(value)&&Number(value)>0))return prefix+'请填写有效的正整数行列坐标。';
  if(range.rowStart<=range.headerRow)return prefix+'数据起始行须在表头之后。';
  if(range.rowEnd<range.rowStart)return prefix+'表头之后没有有效数据行，请调整范围或上传包含数据行的文件。';
  if(range.columnStart!>range.columnEnd!)return prefix+'结束列不能早于起始列。';
 }
 return '';
}
export function safeTaskId(hash:string):string|undefined {const match=/^#ontology-recognition=([A-Za-z0-9_%~-]+)$/.exec(hash);if(!match)return;try{const id=decodeURIComponent(match[1]);return /^[A-Za-z0-9_-]{1,100}$/.test(id)?id:undefined;}catch{return;}}
export function validateUpload(files:{name:string;size:number}[]):void {if(!files.length||files.length>4)throw Error('请选择 1 至 4 个文件。');if(files.some(f=>!/[.](xlsx|csv|docx|pdf)$/i.test(f.name)))throw Error('支持 .xlsx、.csv、.docx 和可提取文字的 .pdf。');if(files.some(f=>f.size>8*1024*1024||f.size===0))throw Error('每个文件应非空且不超过 8 MiB。');if(files.reduce((sum,f)=>sum+f.size,0)>16*1024*1024)throw Error('文件合计不能超过 16 MiB。');}
export function mergeReview(previous:ReviewState|undefined,task:RecognitionTask,model?:OntologyModel):ReviewState {
 // A successful run is immutable; model/adoption revisions do not replace it.
 // Unconfirmed legacy buffers cannot override a result. Failed retries leave this ID unchanged.
 const resultGeneration=[...task.runs].reverse().find(run=>run.status==='succeeded')?.id;
 const stored=task.workflow?.review;
 const prior=resultGeneration&&previous?.taskId===task.id&&previous.resultGeneration===resultGeneration?previous:stored?.resultGeneration===resultGeneration?stored:undefined;
 const adopted=task.workflow?.adoptedCandidateIds??task.candidates.filter(c=>model&&(c.kind==='object'?model.working.objects:c.kind==='relation'?model.working.relations:model.semantics.items).some(item=>item.id===c.definition.id)).map(c=>c.id);
 return {taskId:task.id,resultGeneration,edits:Object.fromEntries(task.candidates.map(c=>[c.id,structuredClone(prior?.edits[c.id]??c.definition)])),decisions:structuredClone(prior?.decisions??{}),selected:(prior?.selected??[]).filter(id=>task.candidates.some(c=>c.id===id)&&!adopted.includes(id)),adopted,pending:task.workflow?.confirmation??(prior&&'pending'in prior?prior.pending:undefined)};
}
export function adoptionRequest(state:ReviewState,task:RecognitionTask,modelRevision:number,acknowledge:boolean,uuid:()=>string=()=>crypto.randomUUID()):RecognitionAdoptionInput {
 const body={revision:task.revision,modelRevision,...(acknowledge?{acknowledgeModelChange:true}:{}),selections:recognitionReviewSelections({...state,resultGeneration:state.resultGeneration??''})};
 if(state.pending){const {requestId,...previous}=state.pending;if(JSON.stringify(previous)===JSON.stringify(body))return structuredClone(state.pending);}
 return {requestId:uuid(),...body};
}
export function reviewIssues(state:ReviewState,task:RecognitionTask,model:OntologyModel):string[] {
 const issues:string[]=[],objects=new Set(model.working.objects.map(o=>o.id));
 const chosen=task.candidates.filter(c=>state.selected.includes(c.id)&&!state.adopted.includes(c.id));for(const c of chosen)if(c.kind==='object'&&state.decisions?.[c.id]?.mode!=='link-existing')objects.add(String(state.edits[c.id].id));
 const keys=new Set<string>();
 for(const c of chosen){const d=state.edits[c.id],decision=state.decisions?.[c.id];
  if(decision?.mode==='link-existing'){
   const target=model.working.objects.find(o=>o.id===decision.targetObjectId);
   if(c.kind!=='object'||!target){issues.push(`${d.name}：请选择当前模型中的目标对象。`);continue;}
   if(!decision.sources.length)issues.push(`${d.name}：请添加文件工作表映射。`);
   for(const source of decision.sources){
    const registered=(model.sources as any[]??[]).some(s=>s.provenance?.some((p:any)=>p.taskId===task.id&&p.fileId===source.fileId)&&s.entities?.some((e:any)=>e.id===source.sheet));
    if(!registered)issues.push(`${d.name}：请先到数据中心打开任务 ${task.id} 并登记为本体来源，然后点击“重新读取任务与模型”。`);
    const fields=task.files.find(f=>f.id===source.fileId)?.tables.find(t=>t.sheet===source.sheet)?.columns.map(c=>c.name)??[];
    if(!fields.includes(source.sourceKey)||!source.mappings.length)issues.push(`${d.name}：请选择来源标识并完成字段映射。`);
    const mapped=new Set<string>();
    for(const m of source.mappings){
     const property=target.properties.find(p=>p.id===m.targetPropertyId),proposed=c.definition.properties.find(p=>p.id===m.candidatePropertyId);
     if(!property||property.origin!=='source'||!fields.includes(m.sourceField)||mapped.has(m.targetPropertyId))issues.push(`${d.name}：映射须选择真实源字段与互不重复的来源属性。`);
     if(property&&proposed&&property.type!==proposed.type)issues.push(`${d.name}：类型差异尚未应用，请先在本体编辑器审核后重新读取。`);
     if(property&&!['string','number','boolean'].includes(property.type))issues.push(`${d.name}：暂不支持 ${property.type} 类型的文件关联转换，请先在本体编辑器审核模型差异。`);
     mapped.add(m.targetPropertyId);
    }
    if(target.properties.some(p=>p.origin==='source'&&p.required&&!mapped.has(p.id)))issues.push(`${d.name}：目标必填来源属性缺少映射。`);
   }continue;
  }
  const key=String(d.key??'');if(!String(d.name??'').trim()||!key.trim()||key!==key.trim())issues.push(`${d.name||'候选'}：请填写名称和无首尾空白的编码。`);
  const existing=c.kind==='semantic'?model.semantics.items:model.working[c.kind==='object'?'objects':'relations'];
  if(keys.has(c.kind+':'+key)||existing.some(i=>c.kind==='semantic'?(i.draft as Record<string,unknown>|undefined)?.key===key||(i.versions as {snapshot:Record<string,unknown>}[]|undefined)?.some(v=>v.snapshot.key===key):i.key===key))issues.push(`${d.name}：编码 ${key} 已存在，请修改或取消勾选。`);keys.add(c.kind+':'+key);
  if(c.kind==='relation'&&(!objects.has(String(d.from))||!objects.has(String(d.to))))issues.push(`${d.name}：关系端点需已存在或同时选中。`);
  if(c.kind==='object'){const props=(d as Extract<RecognitionCandidate,{kind:'object'}>['definition']).properties,seen=new Set();for(const p of props){if(!p.name.trim()||!p.key.trim()||seen.has(p.key))issues.push(`${d.name}：属性名称或编码为空或重复。`);seen.add(p.key);}if(d.parentId&&!objects.has(String(d.parentId)))issues.push(`${d.name}：父对象需已存在或同时选中。`);}
 }
 return [...new Set(issues)];
}
