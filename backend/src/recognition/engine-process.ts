import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {DomainError} from '../ontology/domain.ts';

export interface EngineCompletion {type:'completion';id:string;stage:'concepts'|'mapping'|'refine';system:string;payload:Record<string,unknown>}
export interface EngineResult {draft:Record<string,any>;quality:Record<string,any>}
const root=fileURLToPath(new URL('../../../',import.meta.url));
const limits={input:32*1024*1024,line:4*1024*1024,total:64*1024*1024,calls:100};
/** Local compute only. Credentials never enter the engine environment or model response log. */
export async function runReverseEngine(input:unknown,complete:(request:EngineCompletion)=>Promise<unknown>,signal:AbortSignal,options:{runner?:string;python?:string}={}):Promise<EngineResult>{
 signal.throwIfAborted();
 const initial=JSON.stringify({type:'start',input})+'\n';
 if(Buffer.byteLength(initial)>limits.input)throw new DomainError('文件数据超出逆向建模容量，请缩小范围。',413,'ENGINE_INPUT_LIMIT');
 const env:NodeJS.ProcessEnv={PYTHONIOENCODING:'utf-8',PYTHONUNBUFFERED:'1',PYTHONDONTWRITEBYTECODE:'1',PYTHONPATH:resolve(root,'.local/engine-python-deps')};
 for(const key of ['PATH','Path','SystemRoot','SYSTEMROOT','WINDIR','TEMP','TMP','LANG'])if(process.env[key])env[key]=process.env[key];
 const runner=options.runner??resolve(root,'engines/reverse-ontology/runner.py');
 const child=spawn(options.python??process.env.METAONTOOS_ENGINE_PYTHON??(process.platform==='win32'?'python':'python3'),['-u',runner],{cwd:root,env,windowsHide:true,stdio:['pipe','pipe','pipe']});
 return await new Promise((resolveResult,reject)=>{
  let pending=Buffer.alloc(0),total=0,stderr=0,calls=0,stopped=false,closed=false,error:unknown,result:EngineResult|undefined;
  let chain=Promise.resolve(),completing=false;const ids=new Set<string>();
  const stop=(cause:unknown)=>{if(stopped)return;stopped=true;error=cause;child.kill();};
  const abort=()=>stop(new DomainError('本体分析已取消。',409,'ANALYSIS_CANCELLED'));
  signal.addEventListener('abort',abort,{once:true});if(signal.aborted)abort();
  child.once('error',()=>stop(new DomainError('本体引擎无法启动，请检查 Python 与引擎依赖。',503,'ENGINE_UNAVAILABLE')));
  child.stdin.on('error',()=>{if(!closed)stop(new DomainError('本体引擎输入中断。',503,'ENGINE_FAILED'));});
  child.stderr.on('data',(chunk:Buffer)=>{stderr+=chunk.length;if(stderr>65536)stop(new DomainError('本体引擎异常输出超限。',503,'ENGINE_FAILED'));});
  const consume=async(line:string)=>{
   if(stopped)return;
   const message=JSON.parse(line);
   if(result)throw new Error('output after result');
   if(message.type==='completion'){
    if(++calls>limits.calls||typeof message.id!=='string'||ids.has(message.id)||!['concepts','mapping','refine'].includes(message.stage)||typeof message.system!=='string'||message.system.length>50000||!message.payload||typeof message.payload!=='object'||Array.isArray(message.payload))throw new Error('invalid completion');
    ids.add(message.id);
    // A failed provider stage is fatal. Do not retry it against another identity/model.
    completing=true;
    let response:unknown;
    try{response=await complete(message as EngineCompletion);}finally{completing=false;}
    signal.throwIfAborted();
    const reply=JSON.stringify({type:'completion-result',id:message.id,result:response})+'\n';
    if(Buffer.byteLength(reply)>limits.line)throw new Error('model response too large');
    if(!stopped&&!closed)child.stdin.write(reply);
   }else if(message.type==='result'){
    if(!message.draft||typeof message.draft!=='object'||Array.isArray(message.draft)||!message.quality||typeof message.quality!=='object')throw new Error('invalid result');
    result={draft:message.draft,quality:message.quality};child.stdin.end();
   }else if(message.type==='error'){
    if(message.code==='model_contract')throw new DomainError('模型结果格式不符合要求，自动纠正两次后仍未通过。原文件已保留；请检查当前模型或缩小本次分析范围。',422,'ENGINE_VALIDATION');
    throw new DomainError('本体引擎校验未通过，原文件和任务已保留，请核对数据范围与业务说明。',422,'ENGINE_VALIDATION');
   }else throw new Error('invalid protocol');
  };
  child.stdout.on('data',(chunk:Buffer)=>{
   if(stopped)return;total+=chunk.length;if(total>limits.total)return stop(new Error('engine output limit'));
   pending=Buffer.concat([pending,chunk]);let newline;
   while((newline=pending.indexOf(10))>=0){
    if(newline>limits.line)return stop(new Error('engine line limit'));
    const line=pending.subarray(0,newline).toString('utf8');pending=pending.subarray(newline+1);
    chain=chain.then(()=>consume(line)).catch(stop);
   }
   if(pending.length>limits.line)stop(new Error('engine line limit'));
  });
  child.once('close',(code)=>{
   closed=true;signal.removeEventListener('abort',abort);
   // Cancellation must not depend on a provider callback honouring its signal.
   if(error)return reject(error instanceof DomainError?error:new DomainError('本体引擎运行失败，原文件与草稿已保留。',503,'ENGINE_FAILED'));
   if(code!==0||completing)return reject(new DomainError('本体引擎未完整结束，请检查运行环境后重试。',503,'ENGINE_FAILED'));
   void chain.then(()=>{
    if(error)return reject(error instanceof DomainError?error:new DomainError('本体引擎运行失败，原文件与草稿已保留。',503,'ENGINE_FAILED'));
    if(code!==0||pending.toString('utf8').trim()||!result)return reject(new DomainError('本体引擎未完整结束，请检查运行环境后重试。',503,'ENGINE_FAILED'));
    resolveResult(result);
   });
  });
  if(!stopped)child.stdin.write(initial);
 });
}
