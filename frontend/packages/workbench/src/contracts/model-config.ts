import type {ModelConfig,ModelConstraints,ModelRegistrationConfig,ModelExecutionPolicy} from './ai.ts';
export function hasModelExecution(config:ModelConfig):config is ModelRegistrationConfig&ModelConstraints&ModelExecutionPolicy{return hasModelConstraints(config)&&config.timeoutMs!==undefined;}
export function defaultModelExecution():ModelExecutionPolicy{return {timeoutMs:30000,retries:0,allowBackup:false,backup:null};}
export function hasModelConstraints(config:ModelConfig):config is ModelRegistrationConfig&ModelConstraints{return config.contextLimit!==undefined;}
/** Editable platform budgets, not measured provider capacity. Never apply to historical payloads. */
export function defaultModelConstraints():ModelConstraints{return {contextLimit:8192,maxOutputTokens:1024,parameters:{},taskTypes:['conversation']};}
export function modelParameterIssue(config:ModelConfig):string|null{
 // Editors call this while the URL is incomplete. The parser separately rejects invalid URLs on save.
 let hostname:string;try{hostname=new URL(config.endpoint).hostname.toLowerCase().replace(/\.$/,'');}catch{return null;}
 if(hasModelConstraints(config)&&config.parameters.temperature!==undefined&&config.protocol==='openai-completions'&&hostname==='api.deepseek.com')return 'DeepSeek 默认思考模式下 temperature 不生效。当前未提供思考模式切换，请清空 Temperature 后再发布。';
 return null;
}
/** Registration only: execution must separately enforce outbound network policy. */
export function parseModelConfig(value:unknown,previous?:ModelConfig):ModelConfig|null{
 if(!value||typeof value!=='object'||Array.isArray(value))return null;
 const v=value as Record<string,unknown>,keys=['description','mode','protocol','modelId','endpoint','credentialRef','capabilities'],extensions=['contextLimit','maxOutputTokens','parameters','taskTypes'];
 const exact=(fields:string[])=>Object.keys(v).length===fields.length&&fields.every(key=>Object.hasOwn(v,key));
 const legacy=exact(keys),constraintsOnly=exact([...keys,...extensions]),execution=exact([...keys,...extensions,'timeoutMs','retries','allowBackup','backup']);
 if(!legacy&&!constraintsOnly&&!execution)return null;
 let policy:Partial<ModelExecutionPolicy>={};
 if(execution){
  if(!Number.isSafeInteger(v.timeoutMs)||Number(v.timeoutMs)<100||Number(v.timeoutMs)>300000||!Number.isSafeInteger(v.retries)||Number(v.retries)<0||Number(v.retries)>3||typeof v.allowBackup!=='boolean')return null;
  const b=v.backup;
  if(b!==null){if(!b||typeof b!=='object'||Array.isArray(b))return null;const backup=b as Record<string,unknown>;if(Object.keys(b).sort().join(',')!=='resourceId,version'||typeof backup.resourceId!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(backup.resourceId)||!Number.isSafeInteger(backup.version)||Number(backup.version)<1)return null;}
  if(v.allowBackup&&b===null)return null;
  policy={timeoutMs:v.timeoutMs as number,retries:v.retries as number,allowBackup:v.allowBackup,backup:b===null?null:{...(b as ModelExecutionPolicy['backup'])!}};
 }else if(previous&&hasModelExecution(previous))policy={timeoutMs:previous.timeoutMs,retries:previous.retries,allowBackup:previous.allowBackup,backup:previous.backup?{...previous.backup}:null};
 const text=(x:unknown,max:number,min=1):x is string=>typeof x==='string'&&x.length<=max&&x.trim().length>=min;
 if(!text(v.description,4000,0)||(v.mode!=='external'&&v.mode!=='internal')||(v.protocol!=='openai-completions'&&v.protocol!=='openai-responses')||!text(v.modelId,200)||!text(v.endpoint,2048)||!text(v.credentialRef,100)||!Array.isArray(v.capabilities)||!v.capabilities.includes('text')||v.capabilities.some(x=>!['text','structured','tools','vision'].includes(x))||new Set(v.capabilities).size!==v.capabilities.length)return null;
 if(/[\s\u0000-\u001f\u007f]/.test(v.endpoint))return null;
 try{const url=new URL(v.endpoint);if(!/^https?:\/\//i.test(v.endpoint)||!url.hostname||url.username||url.password||v.endpoint.includes('?')||v.endpoint.includes('#')||(v.mode==='external'?url.protocol!=='https:':!['https:','http:'].includes(url.protocol)))return null;}catch{return null;}
 const registration:ModelRegistrationConfig={description:v.description.trim(),mode:v.mode,protocol:v.protocol,modelId:v.modelId.trim(),endpoint:v.endpoint,credentialRef:v.credentialRef.trim(),capabilities:[...v.capabilities] as ModelConfig['capabilities']};
 if(legacy){if(previous&&hasModelConstraints(previous))return {...registration,contextLimit:previous.contextLimit,maxOutputTokens:previous.maxOutputTokens,parameters:{...previous.parameters},taskTypes:[...previous.taskTypes],...policy};return registration;}
 if(!Number.isSafeInteger(v.contextLimit)||Number(v.contextLimit)<256||Number(v.contextLimit)>2000000||!Number.isSafeInteger(v.maxOutputTokens)||Number(v.maxOutputTokens)<1||Number(v.maxOutputTokens)>Number(v.contextLimit)||!v.parameters||typeof v.parameters!=='object'||Array.isArray(v.parameters))return null;
 const parameters=v.parameters as Record<string,unknown>;
 if(Object.keys(parameters).some(key=>key!=='temperature')||(Object.hasOwn(parameters,'temperature')&&(typeof parameters.temperature!=='number'||!Number.isFinite(parameters.temperature)||parameters.temperature<0||parameters.temperature>2)))return null;
 if(!Array.isArray(v.taskTypes)||!v.taskTypes.length||v.taskTypes.some(task=>typeof task!=='string'||!['conversation','analysis','extraction','generation'].includes(task))||new Set(v.taskTypes).size!==v.taskTypes.length)return null;
 return {...registration,contextLimit:v.contextLimit as number,maxOutputTokens:v.maxOutputTokens as number,parameters:parameters.temperature===undefined?{}:{temperature:parameters.temperature as number},taskTypes:[...v.taskTypes] as ModelConstraints['taskTypes'],...policy};
}
