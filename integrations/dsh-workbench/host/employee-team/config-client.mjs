const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Keep in sync with the shared contract; dsh host modules cannot import TS.
const AI_RUNTIME_EMPLOYEE_LIMIT=100;
const EMPLOYEE_KEYS=['description','role','responsibilities','instructions','useCases','boundaries','inputRequirements','outputRequirements','provider','skills','allowedTools'];
const SKILL_KEYS=['id','name','description','content'];
const SUMMARY_KEYS=['id','key','name','role','description','publishedVersion','publishedAt'];
const VERSION_KEYS=['employeeId','version','name','config','publishedAt'];

const object=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const exact=(value,keys)=>object(value)&&Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));
const text=(value,max)=>(typeof value==='string'&&value.length<=max&&!value.includes('\0'))?value:null;
const metadata=value=>text(value,200)!==null&&!/[\r\n]|:\/\//.test(value);
const array=(value,max)=>Array.isArray(value)&&value.length<=max;
const iso=value=>typeof value==='string'&&Number.isFinite(Date.parse(value));
const freeze=value=>{if(value&&typeof value==='object'){for(const child of Object.values(value))freeze(child);Object.freeze(value);}return value;};

/** Strict runtime DTO parser; runtime-side duplication is intentional because dsh host modules do not compile TS. */
export function parseEmployeeConfig(input){
 if(!exact(input,EMPLOYEE_KEYS))return null;
 for(const [key,max] of Object.entries({description:2000,role:100,instructions:32768,inputRequirements:4000,outputRequirements:4000}))if(text(input[key],max)===null)return null;
 for(const key of ['responsibilities','useCases','boundaries']){const value=input[key];if(!array(value,50)||value.some(item=>text(item,1000)===null))return null;}
 const tools=input.allowedTools;if(!array(tools,100)||tools.some(item=>text(item,200)===null||!item.trim()||item!==item.trim())||new Set(tools).size!==tools.length)return null;
 const provider=input.provider;
 if(exact(provider,['mode'])){
  if(provider.mode!=='initiator-default')return null;
 }else if(exact(provider,['mode','providerId','modelId'])){
  if(provider.mode!=='named'||!metadata(provider.providerId)||!metadata(provider.modelId))return null;
 }else return null;
 const skills=input.skills;if(!array(skills,20))return null;
 const ids=new Set(),names=new Set();
 for(const skill of skills){
  if(!exact(skill,SKILL_KEYS)||typeof skill.id!=='string'||skill.id.length>64||!/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(skill.id))return null;
  if(text(skill.name,100)===null||text(skill.description,2000)===null||text(skill.content,32768)===null)return null;
  const name=skill.name.trim();
  if(ids.has(skill.id)||(name&&names.has(name)))return null;
  ids.add(skill.id);if(name)names.add(name);
 }
 try{const bytes=new TextEncoder().encode(JSON.stringify(input));if(bytes.byteLength>256*1024)return null;}catch{return null;}
 return freeze(structuredClone(input));
}

export function parseRuntimeEmployeeList(input){
 if(!exact(input,['employees'])||!array(input.employees,AI_RUNTIME_EMPLOYEE_LIMIT))return null;
 const ids=new Set(),keys=new Set(),employees=[];
 for(const item of input.employees){
  if(!exact(item,SUMMARY_KEYS)||typeof item.id!=='string'||!UUID.test(item.id))return null;
  if(typeof item.key!=='string'||!/^[A-Za-z][A-Za-z0-9_-]{0,79}$/.test(item.key))return null;
  if(text(item.name,100)===null||text(item.role,100)===null||text(item.description,2000)===null)return null;
  if(!Number.isSafeInteger(item.publishedVersion)||item.publishedVersion<1||!iso(item.publishedAt))return null;
  if(ids.has(item.id)||keys.has(item.key))return null;
  ids.add(item.id);keys.add(item.key);employees.push({...item});
 }
 return freeze({employees});
}

export function parseRuntimeEmployeeVersion(input){
 if(!exact(input,VERSION_KEYS)||typeof input.employeeId!=='string'||!UUID.test(input.employeeId))return null;
 if(!Number.isSafeInteger(input.version)||input.version<1||text(input.name,100)===null||!iso(input.publishedAt))return null;
 const config=parseEmployeeConfig(input.config);if(!config)return null;
 return freeze({employeeId:input.employeeId,version:input.version,name:input.name,config,publishedAt:input.publishedAt});
}

const failure=(code,message,status)=>Object.assign(new Error(message),{code,status});

/** Account-bound broker client for the two runtime AI reads. Never accepts caller-selected identity. */
export function createEmployeeConfigClient({fetch,origin,capability,timeoutMs=8000}){
 if(typeof fetch!=='function'||typeof origin!=='string'||!/^https?:\/\//.test(origin)||typeof capability!=='string'||!capability||capability.length>2048)throw new TypeError('Employee runtime client configuration is invalid.');
 async function read(path,limit,signal){
  const timeout=AbortSignal.timeout(timeoutMs),combined=signal?AbortSignal.any([signal,timeout]):timeout;
  let response;
  try{response=await fetch(origin+path,{headers:{Authorization:`Bearer ${capability}`,Accept:'application/json'},redirect:'error',signal:combined});}
  catch(error){if(signal?.aborted)throw failure('EMPLOYEE_RUNTIME_ABORTED','员工配置读取已取消。',499);if(timeout.aborted)throw failure('EMPLOYEE_RUNTIME_TIMEOUT','员工配置读取超时。',504);throw failure('EMPLOYEE_RUNTIME_UNAVAILABLE','员工配置服务不可用。',503);}
  if(response.status!==200||!String(response.headers.get('content-type')||'').includes('application/json')){await response.body?.cancel().catch(()=>{});throw failure(response.status===401?'EMPLOYEE_RUNTIME_UNAUTHORIZED':response.status===403?'EMPLOYEE_RUNTIME_FORBIDDEN':response.status===404?'EMPLOYEE_RUNTIME_NOT_FOUND':response.status===409?'EMPLOYEE_RUNTIME_DISABLED':response.status===413?'EMPLOYEE_RUNTIME_TOO_LARGE':'EMPLOYEE_RUNTIME_FAILED','员工配置读取失败。',response.status);}
  let bytes;
  try{bytes=await response.arrayBuffer();}catch{if(signal?.aborted)throw failure('EMPLOYEE_RUNTIME_ABORTED','员工配置读取已取消。',499);throw failure('EMPLOYEE_RUNTIME_FAILED','员工配置读取失败。',502);}
  if(bytes.byteLength>limit)throw failure('EMPLOYEE_RUNTIME_TOO_LARGE','员工配置响应超出上限。',413);
  try{return JSON.parse(new TextDecoder().decode(bytes));}catch{throw failure('EMPLOYEE_RUNTIME_INVALID','员工配置响应格式无效。',502);}
 }
 return {
  async list(signal){const value=parseRuntimeEmployeeList(await read('/api/ai/employees',1024*1024,signal));if(!value)throw failure('EMPLOYEE_RUNTIME_INVALID','员工目录响应格式无效。',502);return value;},
  async version(employeeId,version,signal){if(typeof employeeId!=='string'||!UUID.test(employeeId)||!Number.isSafeInteger(version)||version<1)throw failure('EMPLOYEE_RUNTIME_INVALID_REQUEST','员工版本参数无效。',400);const value=parseRuntimeEmployeeVersion(await read(`/api/ai/employees/${employeeId}/versions/${version}`,512*1024,signal));if(!value)throw failure('EMPLOYEE_RUNTIME_INVALID','员工版本响应格式无效。',502);return value;}
 };
}

/** Account-bound append-only run ledger client used by the Team Lead adapter. */
export function createRunEventClient({fetch,origin,capability,timeoutMs=8000}){
 if(typeof fetch!=='function'||typeof origin!=='string'||!/^https?:\/\//.test(origin)||typeof capability!=='string'||!capability||capability.length>2048)throw new TypeError('Run event client configuration is invalid.');
 async function send(events,signal){
  if(!Array.isArray(events)||!events.length||events.length>50)throw failure('EMPLOYEE_RUN_EVENTS_INVALID','运行事件批次无效。',400);
  let body;try{body=JSON.stringify({events});}catch{throw failure('EMPLOYEE_RUN_EVENTS_INVALID','运行事件批次无效。',400);}
  if(new TextEncoder().encode(body).byteLength>512*1024)throw failure('EMPLOYEE_RUN_EVENTS_TOO_LARGE','运行事件批次超出上限。',413);
  const timeout=AbortSignal.timeout(timeoutMs),combined=signal?AbortSignal.any([signal,timeout]):timeout;
  let response;
  try{response=await fetch(origin+'/api/ai/runs/events',{method:'POST',headers:{Authorization:`Bearer ${capability}`,Accept:'application/json','Content-Type':'application/json'},body,redirect:'error',signal:combined});}
  catch(error){if(signal?.aborted)throw failure('EMPLOYEE_RUN_EVENTS_ABORTED','运行事件同步已取消。',499);if(timeout.aborted)throw failure('EMPLOYEE_RUN_EVENTS_TIMEOUT','运行事件同步超时。',504);throw failure('EMPLOYEE_RUN_EVENTS_UNAVAILABLE','运行台账服务不可用。',503);}
  if(response.status!==200||!String(response.headers.get('content-type')||'').includes('application/json')){await response.body?.cancel().catch(()=>{});throw failure(response.status===401?'EMPLOYEE_RUN_EVENTS_UNAUTHORIZED':response.status===403?'EMPLOYEE_RUN_EVENTS_FORBIDDEN':response.status===409?'EMPLOYEE_RUN_EVENTS_CONFLICT':response.status===413?'EMPLOYEE_RUN_EVENTS_TOO_LARGE':'EMPLOYEE_RUN_EVENTS_FAILED','运行台账同步失败。',response.status);}
  let value;try{value=await response.json();}catch{throw failure('EMPLOYEE_RUN_EVENTS_INVALID','运行台账响应格式无效。',502);}
  if(!value||typeof value!=='object'||!Number.isSafeInteger(value.accepted)||!Number.isSafeInteger(value.duplicates)||!Number.isSafeInteger(value.latestSeq))throw failure('EMPLOYEE_RUN_EVENTS_INVALID','运行台账响应格式无效。',502);
  return value;
 }
 return {send};
}
