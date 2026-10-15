import type {ModelConfig} from './ai.ts';
/** Registration only: execution must separately enforce outbound network policy. */
export function parseModelConfig(value:unknown):ModelConfig|null{
 if(!value||typeof value!=='object'||Array.isArray(value))return null;
 const v=value as Record<string,unknown>,keys=['description','mode','protocol','modelId','endpoint','credentialRef','capabilities'];
 if(Object.keys(v).length!==keys.length||keys.some(key=>!Object.hasOwn(v,key)))return null;
 const text=(x:unknown,max:number,min=1):x is string=>typeof x==='string'&&x.length<=max&&x.trim().length>=min;
 if(!text(v.description,4000,0)||(v.mode!=='external'&&v.mode!=='internal')||(v.protocol!=='openai-completions'&&v.protocol!=='openai-responses')||!text(v.modelId,200)||!text(v.endpoint,2048)||!text(v.credentialRef,100)||!Array.isArray(v.capabilities)||!v.capabilities.includes('text')||v.capabilities.some(x=>!['text','structured','tools','vision'].includes(x))||new Set(v.capabilities).size!==v.capabilities.length)return null;
 if(/[\s\u0000-\u001f\u007f]/.test(v.endpoint))return null;
 try{const url=new URL(v.endpoint);if(!/^https?:\/\//.test(v.endpoint)||!url.hostname||url.username||url.password||v.endpoint.includes('?')||v.endpoint.includes('#')||(v.mode==='external'?url.protocol!=='https:':!['https:','http:'].includes(url.protocol)))return null;}catch{return null;}
 return {description:v.description.trim(),mode:v.mode as ModelConfig['mode'],protocol:v.protocol as ModelConfig['protocol'],modelId:v.modelId.trim(),endpoint:v.endpoint,credentialRef:v.credentialRef.trim(),capabilities:[...v.capabilities] as ModelConfig['capabilities']};
}
