import type {RecognitionAnalyzer} from './service.ts';
import {DomainError} from '../ontology/domain.ts';
import type {RecognitionAnalysisResult} from '../../../frontend/packages/workbench/src/contracts/recognition.ts';
import {validateRecognitionBridge,type RecognitionBridgeConfig} from './transport-config.ts';
import policy from '../../../frontend/packages/workbench/src/contracts/recognition-policy.json' with {type:'json'};
export {validateRecognitionBridge,type RecognitionBridgeConfig} from './transport-config.ts';
export function createRecognitionAnalyzer(config:RecognitionBridgeConfig,actor?:{cookie:string;accountId:string}):RecognitionAnalyzer{
 validateRecognitionBridge(config);
 if(actor&&(!/^metaontoos_session=[A-Za-z0-9_-]{1,512}$/.test(actor.cookie)||!/^[A-Za-z0-9_-]{1,128}$/.test(actor.accountId)))throw new DomainError('个人模型执行身份无效。',401,'UNAUTHORIZED');
 return async(task,snapshot,signal,instructions)=>{
  const body=JSON.stringify({task:{id:task.id,revision:task.revision,files:task.files,selections:task.selections},snapshot,...(instructions===undefined?{}:{instructions})});if(Buffer.byteLength(body)>4*1024*1024)throw new DomainError('已解析内容超出识别输入上限。',413,'PROMPT_LIMIT');
  try{
   const response=await fetch(config.origin+'/metaontoos-platform/recognition-inference',{method:'POST',headers:{Authorization:`Bearer ${config.token}`,'Content-Type':'application/json',Accept:'application/json',...(actor?{Cookie:actor.cookie,'X-MetaOntoOS-Account-Match':actor.accountId}:{})},body,redirect:'error',signal:AbortSignal.any([signal,AbortSignal.timeout(policy.analysisTimeoutMs-5000)])});
   const chunks:Uint8Array[]=[];let size=0;for await(const chunk of response.body??[]){size+=chunk.length;if(size>2*1024*1024){await response.body?.cancel().catch(()=>{});throw new Error('Inference response limit');}chunks.push(chunk);}
   if(!response.headers.get('content-type')?.includes('application/json'))throw new Error('Inference response format');
   const result=JSON.parse(Buffer.concat(chunks).toString('utf8'));
   if(!response.ok){
    if(result.code==='INFERENCE_MAX_TOKENS')throw new DomainError('模型输出达到上限，完整分析结果未生成。原件与草稿已保留，请重试或缩小单次分析范围。',503,'INFERENCE_MAX_TOKENS');
    throw new DomainError('当前模型不可用或识别未完成，请检查工作台模型配置后重试。',503,typeof result.code==='string'&&/^INFERENCE_[A-Z_]+$/.test(result.code)?result.code:'INFERENCE_UNAVAILABLE');
   }
   if(!Array.isArray(result.candidates)||!Array.isArray(result.questions)||!result.execution||!['provider','model','runId'].every(key=>typeof result.execution[key]==='string'&&result.execution[key].length>0))throw new Error('Inference result invalid');
   return result as RecognitionAnalysisResult;
  }catch(error){if(signal.aborted)throw error;if(error instanceof DomainError)throw error;throw new DomainError('模型连接暂不可用，请检查工作台模型配置后重试。',503,'INFERENCE_UNAVAILABLE');}
 };
}
