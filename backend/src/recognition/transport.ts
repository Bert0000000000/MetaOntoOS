import type {RecognitionAnalyzer} from './service.ts';
import {createHash} from 'node:crypto';
import {runReverseEngine,type EngineCompletion} from './engine-process.ts';
import {adaptEngineResult} from './engine-adapter.ts';
import type {RecognitionExecution} from '../../../frontend/packages/workbench/src/contracts/recognition.ts';
import {DomainError} from '../ontology/domain.ts';
import type {RecognitionAnalysisResult} from '../../../frontend/packages/workbench/src/contracts/recognition.ts';
import {validateRecognitionBridge,type RecognitionBridgeConfig} from './transport-config.ts';
import policy from '../../../frontend/packages/workbench/src/contracts/recognition-policy.json' with {type:'json'};
export {validateRecognitionBridge,type RecognitionBridgeConfig} from './transport-config.ts';
export function createRecognitionAnalyzer(config:RecognitionBridgeConfig,actor?:{cookie:string;accountId:string}):RecognitionAnalyzer{
 validateRecognitionBridge(config);
 if(actor&&(!/^metaontoos_session=[A-Za-z0-9_-]{1,512}$/.test(actor.cookie)||!/^[A-Za-z0-9_-]{1,128}$/.test(actor.accountId)))throw new DomainError('个人模型执行身份无效。',401,'UNAUTHORIZED');
 const analyze:RecognitionAnalyzer=async(task,snapshot,signal,instructions,prepared)=>{
  const request=async(engineRequest?:Omit<EngineCompletion,'id'|'type'>)=>{
  const body=JSON.stringify({task:{id:task.id,revision:task.revision,files:engineRequest?[]:task.files,selections:engineRequest?[]:task.selections},snapshot:engineRequest?{revision:snapshot.revision}:snapshot,...(instructions===undefined?{}:{instructions}),...(engineRequest?{engineRequest}:{})});if(Buffer.byteLength(body)>4*1024*1024)throw new DomainError('已解析内容超出识别输入上限。',413,'PROMPT_LIMIT');
  try{
   const response=await fetch(config.origin+'/metaontoos-platform/recognition-inference',{method:'POST',headers:{Authorization:`Bearer ${config.token}`,'Content-Type':'application/json',Accept:'application/json',...(actor?{Cookie:actor.cookie,'X-MetaOntoOS-Account-Match':actor.accountId}:{})},body,redirect:'error',signal:AbortSignal.any([signal,AbortSignal.timeout(policy.analysisTimeoutMs-5000)])});
   const chunks:Uint8Array[]=[];let size=0;for await(const chunk of response.body??[]){size+=chunk.length;if(size>2*1024*1024){await response.body?.cancel().catch(()=>{});throw new Error('Inference response limit');}chunks.push(chunk);}
   if(!response.headers.get('content-type')?.includes('application/json'))throw new Error('Inference response format');
   const result=JSON.parse(Buffer.concat(chunks).toString('utf8'));
   if(!response.ok){
    if(result.code==='INFERENCE_MAX_TOKENS')throw new DomainError('模型输出达到上限，完整分析结果未生成。原件与草稿已保留，请重试或缩小单次分析范围。',503,'INFERENCE_MAX_TOKENS');
    throw new DomainError('当前模型不可用或识别未完成，请检查工作台模型配置后重试。',503,typeof result.code==='string'&&/^INFERENCE_[A-Z_]+$/.test(result.code)?result.code:'INFERENCE_UNAVAILABLE');
   }
   if(!result.execution||!['provider','model','runId'].every(key=>typeof result.execution[key]==='string'&&result.execution[key].length>0))throw new Error('Inference result invalid');
   if(engineRequest?(!result.result||typeof result.result!=='object'||Array.isArray(result.result)):(!Array.isArray(result.candidates)||!Array.isArray(result.questions)))throw new Error('Inference result invalid');
   return result;
  }catch(error){if(signal.aborted)throw error;if(error instanceof DomainError)throw error;throw new DomainError('模型连接暂不可用，请检查工作台模型配置后重试。',503,'INFERENCE_UNAVAILABLE');}
  };
  const tabular=task.files?.length>0&&task.files.every(file=>['xlsx','csv'].includes(file.format)&&file.tables.length>0);
  if(tabular){
   if(!prepared)throw new DomainError('本体引擎需要当前任务的完整解析数据。',503,'ENGINE_DATA_UNAVAILABLE');
   const executions:RecognitionExecution[]=[];
   const generated=await runReverseEngine(prepared.input,async({stage,system,payload})=>{
    let response;
    for(let attempt=0;attempt<3;attempt++){
     try{response=await request({stage,system:system+'\nReturn strict JSON only. Escape double quotes inside string values; use Chinese quotation marks in Chinese explanations. No markdown fences.'+(attempt?'\nYour preceding reply was not parseable JSON. Regenerate this stage as valid JSON; preserve the supplied source references and IDs.':''),payload});break;}
     catch(error){if(!(error instanceof DomainError)||error.code!=='INFERENCE_JSON'||signal.aborted)throw error;if(attempt===2)throw new DomainError('模型连续返回无法解析的格式，自动重试两次后仍未通过。原文件已保留。',422,'ENGINE_VALIDATION');}
    }
    const first=executions[0];if(first&&(response.execution.provider!==first.provider||response.execution.model!==first.model))throw new DomainError('分析期间模型配置发生变化，请重新发起分析。',409,'INFERENCE_MODEL_CHANGED');
    executions.push(response.execution);return response.result;
   },signal);
   if(!executions.length)throw new DomainError('本体分析缺少真实模型执行记录。',503,'INFERENCE_UNAVAILABLE');
   const last=executions.at(-1)!;
   return adaptEngineResult(task,snapshot,generated,prepared.sources,{...last,configVersion:createHash('sha256').update(JSON.stringify({engine:'metaplatform-reverse-v1',executions})).digest('hex')});
  }
  const legacy=await request() as RecognitionAnalysisResult;
  if(task.files?.some(file=>file.tables.length>0)&&task.files.some(file=>!['xlsx','csv'].includes(file.format)))legacy.questions=[...legacy.questions,'当前包含文本或混合文档，使用文档候选识别；未执行表格引擎的全量身份与连接检查。'].slice(-50);
  return legacy;
 };
 analyze.requiresEngineInput=true;
 return analyze;
}
