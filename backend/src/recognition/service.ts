import type {EngineInput,EngineSource} from './engine-input.ts';
import {createHash} from 'node:crypto';
import {DomainError,assertRevision} from '../ontology/domain.ts';
import type {OntologySnapshot} from '../../../frontend/packages/workbench/src/contracts/ontology.ts';
import type {RecognitionTask,RecognitionAnalysisResult,RecognitionService,CreateRecognitionInput,AnalyzeRecognitionInput,PrepareRecognitionInput,SubmitRecognitionInput,RecognitionAdoptionInput,SaveRecognitionDraftInput,BuildRecognitionIndexInput,SuggestRecognitionIndexInput} from '../../../frontend/packages/workbench/src/contracts/recognition.ts';
import {RecognitionRepository} from './repository.ts';
import {parseRecognitionFiles} from './parser.ts';
import {keys,text,validateRecognitionResult} from './domain.ts';
import policy from '../../../frontend/packages/workbench/src/contracts/recognition-policy.json' with {type:'json'};
/** Receives only authorized bounded parsed content; originals and caller actor fields are absent. */
export type RecognitionAnalyzer=((task:RecognitionTask,snapshot:OntologySnapshot,signal:AbortSignal,instructions?:string,prepared?:{input:EngineInput;sources:EngineSource[]})=>Promise<RecognitionAnalysisResult>)&{requiresEngineInput?:boolean};
export class RecognitionServiceImpl implements RecognitionService {
  constructor(private readonly repo:RecognitionRepository,private readonly analyzer?:RecognitionAnalyzer,private readonly active=new Map<string,AbortController>()){}
  list(){return this.repo.list();}
  get(id:string){return this.repo.get(id);}
  saveDraft(id:string,input:SaveRecognitionDraftInput){return this.repo.saveDraft(id,input);}
  async create(input:CreateRecognitionInput){
    keys(input,['entry','files','requestId']);if(!['upload','conversation'].includes(input.entry))throw new DomainError('识别入口无效。');
    if(input.requestId!==undefined)text(input.requestId,100);
    const fingerprint=input.requestId?createHash('sha256').update(JSON.stringify({entry:input.entry,files:input.files.map(file=>({name:file.name,base64:file.base64}))})).digest('hex'):undefined;
    if(input.requestId){const existing=await this.repo.findCreateRequest(input.requestId,fingerprint!);if(existing)return existing;}
    const parsed=await parseRecognitionFiles(input.files,{persistRows:true});return this.repo.create(input.entry,parsed.files,parsed.originals,input.requestId,fingerprint);
  }
  removeFile(id:string,fileId:string,revision:number){return this.repo.removeFile(id,fileId,revision);}
  buildIndex(id:string,input:BuildRecognitionIndexInput){
    keys(input,['revision','relationId','fromBindingId','toBindingId','fromField','toField','normalize']);
    for(const key of ['relationId','fromBindingId','toBindingId','fromField','toField'] as const)text(input[key],200);
    if(input.normalize!==undefined&&!['trim','trim-casefold'].includes(input.normalize))throw new DomainError('键值归一化方式无效。');
    return this.repo.buildIndex(id,input);
  }
  suggestIndex(id:string,input:SuggestRecognitionIndexInput){
    keys(input,['revision','relationId','fromBindingId','toBindingId']);text(input.relationId,200);
    if(input.fromBindingId!==undefined)text(input.fromBindingId,200);if(input.toBindingId!==undefined)text(input.toBindingId,200);
    return this.repo.suggestIndexFields(id,input);
  }
  async prepare(id:string,input:PrepareRecognitionInput){
    keys(input,['revision','selections']);if(!Array.isArray(input.selections)||input.selections.length>policy.sheets*4)throw new DomainError('范围选择格式无效。');
    const task=await this.repo.get(id);assertRevision(task.revision,input.revision);
    const seen=new Set();for(const selection of input.selections){
      keys(selection,['fileId','sheet','headerRow','rowStart','rowEnd','columnStart','columnEnd']);text(selection.fileId,100);text(selection.sheet,200);
      const file=task.files.find(file=>file.id===selection.fileId);if(!file||!['xlsx','csv'].includes(file.format))throw new DomainError('范围选择不属于表格原件。');
      const key=selection.fileId+':'+selection.sheet;if(seen.has(key))throw new DomainError('工作表范围重复。');seen.add(key);
    }
    const originals=await this.repo.originals(id),files=[];
    for(const original of originals){
      const selections=input.selections.filter(selection=>selection.fileId===original.fileId).map(({fileId,...selection})=>selection);
      const parsed=await parseRecognitionFiles([{name:original.name,base64:original.bytes.toString('base64')}],{selections,persistRows:true});files.push({...parsed.files[0],id:original.fileId});
    }
    return this.repo.prepare(id,input.revision,files,structuredClone(input.selections));
  }
  private async launch(id:string,input:AnalyzeRecognitionInput){
    keys(input,['revision','instructions']);if(input.instructions!==undefined)text(input.instructions,4000);
    if(!this.analyzer)throw new DomainError('文件已解析；请在服务端配置本体识别 Agent、模型与推理连接后重试。',503,'INFERENCE_UNAVAILABLE');
    const {task,snapshot,runId}=await this.repo.begin(id,input.revision),controller=new AbortController();this.active.set(id,controller);
    const finished=this.finish(id,task,snapshot,runId,controller,input.instructions);
    // The start response and browser lifecycle do not own the model run.
    // Settlement still uses the initiating actor's authorization and revision checks.
    void finished.catch(()=>{});
    return {task,finished};
  }
  async start(id:string,input:AnalyzeRecognitionInput):Promise<RecognitionTask>{return (await this.launch(id,input)).task;}
  async analyze(id:string,input:AnalyzeRecognitionInput):Promise<RecognitionTask>{return (await this.launch(id,input)).finished;}
  private async finish(id:string,task:RecognitionTask,snapshot:OntologySnapshot,runId:string,controller:AbortController,instructions?:string):Promise<RecognitionTask>{
    let timeout:ReturnType<typeof setTimeout>|undefined;
    let abortListener:(()=>void)|undefined;
    try{
      const deadline=new Promise<never>((_resolve,reject)=>{timeout=setTimeout(()=>{reject(new DomainError('分析超时，原件已保留，请重试。',504,'INFERENCE_TIMEOUT'));controller.abort();},policy.analysisTimeoutMs);});
      const cancelled=new Promise<never>((_resolve,reject)=>{abortListener=()=>reject(new DomainError('分析已取消。',409,'ANALYSIS_CANCELLED'));controller.signal.addEventListener('abort',abortListener,{once:true});});
      const analysis=async()=>{
        const tabular=task.files.length>0&&task.files.every(f=>['xlsx','csv'].includes(f.format)&&f.tables.length>0);
        const prepared=this.analyzer!.requiresEngineInput&&tabular?await this.repo.engineInput(id,task.revision,instructions??task.workflow?.instructions??''):undefined;
        controller.signal.throwIfAborted();
        return this.analyzer!(structuredClone(task),structuredClone(snapshot),controller.signal,instructions,prepared);
      };
      const result=await Promise.race([analysis(),deadline,cancelled]);
      const validated=validateRecognitionResult(task,result,snapshot.model);return await this.repo.settle(id,runId,validated,undefined,snapshot.model);
    }catch(error){
      // Never persist provider exception bodies, credentials, model raw output or stack traces.
      const known=error instanceof DomainError&&['INFERENCE_UNAVAILABLE','INFERENCE_TIMEOUT','INFERENCE_MAX_TOKENS','INVALID_EVIDENCE','CANDIDATE_CONFLICT','VALIDATION','ENGINE_UNAVAILABLE','ENGINE_FAILED','ENGINE_VALIDATION','ENGINE_INPUT_LIMIT','ENGINE_DATA_UNAVAILABLE','ENGINE_DATA_INCOMPLETE','ENGINE_HEADERS','ENGINE_CONTEXT_LIMIT','ENGINE_CELL_LIMIT','ENGINE_EXISTING_TYPES_LIMIT','INFERENCE_MODEL_CHANGED','ENGINE_RESULT_INVALID','ENGINE_UNMAPPED_CLASS'].includes(error.code);
      const code=known?(error as DomainError).code:'INFERENCE_FAILED',message=known?(error as DomainError).message:'分析失败，原件与解析预览已保留，请重试或检查服务端模型配置。';
      return await this.repo.settle(id,runId,undefined,{code,message},snapshot.model);
    }finally{if(timeout)clearTimeout(timeout);if(abortListener)controller.signal.removeEventListener('abort',abortListener);if(this.active.get(id)===controller)this.active.delete(id);}
  }
  submitCandidates(id:string,input:SubmitRecognitionInput){keys(input,['revision','result']);return this.repo.submitCandidates(id,input.revision,input.result);}
  async cancel(id:string,revision:number){const task=await this.repo.cancel(id,revision);this.active.get(id)?.abort();return task;}
  adopt(id:string,input:RecognitionAdoptionInput){return this.repo.adopt(id,input);}
  close(){for(const controller of this.active.values())controller.abort();this.active.clear();}
}
