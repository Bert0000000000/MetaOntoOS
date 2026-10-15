import type {RecognitionService,RecognitionTask,RecognitionAdoptionResult} from '../contracts/recognition.ts';
import {validateOntologyModel} from './ontology-service.ts';
import type {OntologyModel} from '../contracts/ontology.ts';
const record=(v:unknown):v is Record<string,any>=>Boolean(v&&typeof v==='object'&&!Array.isArray(v));
function includesDefinition(actual:unknown,expected:unknown):boolean {if(Array.isArray(expected))return Array.isArray(actual)&&expected.length===actual.length&&expected.every((v,i)=>includesDefinition(actual[i],v));if(record(expected))return record(actual)&&Object.entries(expected).filter(([,v])=>v!==undefined).every(([k,v])=>includesDefinition(actual[k],v));return actual===expected;}
function task(value:unknown):RecognitionTask {
 if(!record(value)||!/^[-\w]{1,100}$/.test(value.id)||!Number.isSafeInteger(value.revision)||value.revision<0||!Number.isSafeInteger(value.targetModelRevision)||!['upload','conversation'].includes(value.entry)||!['parsed','parse-failed','running','ready','failed','cancelled','interrupted'].includes(value.status)||!['files','selections','candidates','runs','questions'].every(k=>Array.isArray(value[k]))||typeof value.updatedAt!=='string'||typeof value.createdAt!=='string')throw Error('识别服务返回的任务无效，请重新读取。');
 for(const f of value.files)if(!record(f)||typeof f.id!=='string'||typeof f.name!=='string'||!['parsed','unsupported','parse-failed'].includes(f.status)||!['availableSheets','tables','blocks','warnings'].every(k=>Array.isArray(f[k])))throw Error('识别服务返回的文件预览无效。');
 for(const c of value.candidates)if(!record(c)||!['object','relation','semantic'].includes(c.kind)||typeof c.id!=='string'||!record(c.definition)||typeof c.definition.id!=='string'||typeof c.definition.name!=='string'||typeof c.definition.key!=='string'||!Array.isArray(c.evidence)||!Array.isArray(c.questions)||c.kind==='object'&&!Array.isArray(c.definition.properties))throw Error('识别服务返回的候选无效。');
 const strings=(v:unknown)=>Array.isArray(v)&&v.every(i=>typeof i==='string'),number=(v:unknown)=>Number.isSafeInteger(v)&&Number(v)>=0;
 if(!strings(value.questions))throw Error('识别问题无效。');
 for(const f of value.files){
  if(!strings(f.warnings)||f.blocks.some((b:any)=>!record(b)||!['id','label','text'].every(k=>typeof b[k]==='string'))||f.availableSheets.some((s:any)=>!record(s)||typeof s.sheet!=='string'||![s.firstRow,s.lastRow,s.columns].every(number)))throw Error('识别预览范围无效。');
  for(const t of f.tables)if(!record(t)||typeof t.sheet!=='string'||!['headerRow','rowCount','columnCount','sampledRows','sampleLimit'].every(k=>number(t[k]))||!Array.isArray(t.rows)||!Array.isArray(t.columns)||t.rows.some((r:any)=>!record(r)||!number(r.row)||!strings(r.values))||t.columns.some((c:any)=>!record(c)||typeof c.name!=='string'||!number(c.column)||!record(c.types)||Object.values(c.types).some(v=>!number(v))))throw Error('识别表格预览无效。');
 }
 for(const c of value.candidates){
  if(typeof c.rationale!=='string'||!strings(c.questions)||c.evidence.some((e:any)=>!record(e)||!['fileId','sha256','quote','explanation'].every(k=>typeof e[k]==='string')||!['direct','statistic','inference'].includes(e.kind)||!record(e.location)||!['table','text'].includes(e.location.kind)))throw Error('候选来源依据无效。');
  if(c.kind==='object'&&c.definition.properties.some((p:any)=>!record(p)||!['id','name','key','type','description','origin'].every(k=>typeof p[k]==='string')||typeof p.required!=='boolean'))throw Error('候选属性无效。');
 }
 return value as RecognitionTask;
}
export function createHttpRecognitionService(options:{fetch?:typeof globalThis.fetch;baseUrl?:string}={}):RecognitionService {
 const fetcher=options.fetch??globalThis.fetch,base=options.baseUrl??'/metaontoos-platform/ontology-api/recognition/tasks';
 const path=(id:string)=>{if(!/^[-\w]{1,100}$/.test(id))throw Error('识别任务标识无效。');return '/'+encodeURIComponent(id);};
 async function request(url:string,method:string,body?:unknown,signal?:AbortSignal):Promise<any>{signal?.throwIfAborted();const response=await fetcher(base+url,{method,credentials:'same-origin',cache:'no-store',signal,headers:{Accept:'application/json',...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});let value;try{value=await response.json();}catch{value=null;}signal?.throwIfAborted();if(!response.ok)throw Object.assign(Error(record(value)&&typeof value.message==='string'?value.message:`识别服务暂不可用（${response.status}），请重试。输入仍保留。`),{status:response.status,code:value?.code});return value;}
 return {
  async list(signal){const value=await request('','GET',undefined,signal);if(!Array.isArray(value))throw Error('识别任务列表无效。');return value.map(task);},
  async create(input,signal){return task(await request('','POST',input,signal));},
  async get(id,signal){const value=task(await request(path(id),'GET',undefined,signal));if(value.id!==id)throw Error('识别任务读回不一致。');return value;},
  async prepare(id,input,signal){return task(await request(path(id)+'/prepare','POST',input,signal));},
  async analyze(id,input,signal){return task(await request(path(id)+'/analyze','POST',input,signal));},
  async submitCandidates(id,input,signal){return task(await request(path(id)+'/candidates','POST',input,signal));},
  async cancel(id,revision,signal){return task(await request(path(id)+'/cancel','POST',{revision},signal));},
  async adopt(id,input,signal){const v=await request(path(id)+'/adopt','POST',input,signal),s=v?.snapshot;if(!record(v)||v.requestId!==input.requestId||v.taskId!==id||!Array.isArray(v.candidateIds)||JSON.stringify([...v.candidateIds].sort())!==JSON.stringify(input.selections.map(i=>i.candidateId).sort())||!Array.isArray(v.adopted)||v.adopted.length!==input.selections.length||!record(s)||s.schemaVersion!==1||s.source!=='database'||!Number.isSafeInteger(s.revision)||validateOntologyModel(s.model as OntologyModel).length)throw Error('采纳结果无效或不一致，请保留输入后重试核对。');
   for(const a of v.adopted){const entries=a.kind==='object'?s.model.working.objects:a.kind==='relation'?s.model.working.relations:a.kind==='semantic'?s.model.semantics.items:[],saved=entries.find((d:{id:string})=>d.id===a.id),selection=input.selections.find(i=>i.candidateId===a.candidateId);if(!v.candidateIds.includes(a.candidateId)||!saved||selection?.definition&&!includesDefinition(a.kind==='semantic'?saved.draft:saved,selection.definition))throw Error('采纳内容读回不一致。');}return v as RecognitionAdoptionResult;}
 };
}
