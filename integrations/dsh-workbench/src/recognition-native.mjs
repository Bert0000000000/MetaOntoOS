import recognitionPolicy from '../../../frontend/packages/workbench/src/contracts/recognition-policy.json' with {type:'json'};
import {createHash} from 'node:crypto';
import {requestAccountApi,sessionProjection,checkAccountManagement} from './account-auth-host.mjs';
import {boundedJson,failure} from './recognition-inference.mjs';
export const validTaskId=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(value);
export function reviewLink(id,origin){if(!validTaskId(id))throw failure('INVALID_TASK');const url=new URL(origin);if(!['http:','https:'].includes(url.protocol)||url.username||url.password||url.pathname!=='/'||url.search||url.hash)throw failure('INVALID_ORIGIN');return url.origin+'/workbench#ontology-recognition='+encodeURIComponent(id);}
const own=(value,fields)=>{if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(key=>!fields.includes(key)))throw failure('INVALID_ARGUMENTS','工具不接受身份、路径或其他额外参数。',422);};
export function createBindings(ctx,config,{verify=async cookie=>{
 const deny=status=>failure(status===401?'BINDING_UNAUTHORIZED':status===403?'BINDING_FORBIDDEN':'BINDING_UNAVAILABLE',undefined,[401,403].includes(status)?status:503);
 const result=await requestAccountApi(config,'/session',{cookie,timeoutMs:3000});
 if(result.status!==200)throw deny(result.status);
 const rejection=await checkAccountManagement(config,cookie,3000);if(rejection!==undefined)throw deny(rejection);
 return sessionProjection(result.payload);
}}={}){
 const entries=new Map();let epoch=0;
 const live=agent=>agent&&ctx.agents.get(agent.id)===agent&&ctx.sessions.get(agent.id)===agent.session;
 const revoke=cookie=>{epoch++;for(const [id,value]of entries)if(!cookie||value.cookie===cookie){value.abort.abort();entries.delete(id);}};
 const validate=async cookie=>{if(config?.authMode!=='account')return {user:{id:'configured-local-operator',principalId:'configured-local-operator'},expiresAt:new Date(Date.now()+3600000).toISOString()};if(!cookie)throw failure('BINDING_REQUIRED',undefined,401);const value=await verify(cookie);if(!Number.isFinite(Date.parse(value.expiresAt))||Date.parse(value.expiresAt)<=Date.now())throw failure('BINDING_EXPIRED',undefined,401);return value;};
 return {
  revoke,
  disposeAgent(agent){for(const [id,value]of entries)if(value.agent===agent){value.abort.abort();entries.delete(id);}},
  disposeSession(session){for(const [id,value]of entries)if(value.session===session){value.abort.abort();entries.delete(id);}},
  async bind(id,cookie){const generation=epoch,agent=ctx.agents.get(id);if(!live(agent))throw failure('BINDING_NOT_READY','当前原生会话尚未准备好，请重新打开会话后重试。',409);
   // Validate first: a rejected cookie (expired/forbidden/unavailable) must never disturb the live binding.
   const verified=await validate(cookie);if(epoch!==generation||!live(agent))throw failure('BINDING_REVOKED',undefined,401);
   const previous=entries.get(id);
   // A re-login of the same account issues a new cookie. Replace the live binding only when both
   // public identity fields match; any other account keeps the strict conflict boundary.
   if(previous&&live(previous.agent)&&previous.cookie!==cookie){
    const sameAccount=previous.verified?.user?.id===verified.user.id&&previous.verified?.user?.principalId===verified.user.principalId;
    if(!sameAccount)throw failure('BINDING_CONFLICT','会话账号冲突，请先退出并重新绑定。',409);
   }
   previous?.abort.abort();const value={agent,session:agent.session,cookie,verified,abort:new AbortController()};entries.set(id,value);return {bound:true,sessionId:id,expiresAt:verified.expiresAt};},
  async require(agent){const value=agent&&entries.get(agent.id);if(!value||value.agent!==agent||value.session!==agent.session||!live(agent))throw failure('BINDING_REQUIRED','请打开当前会话并等待账号绑定，或重新绑定后重试。');let verified;try{verified=await validate(value.cookie);}catch(error){revoke(value.cookie);throw error;}if(entries.get(agent.id)!==value||value.abort.signal.aborted||!live(agent)||verified.user.id!==value.verified.user.id||verified.user.principalId!==value.verified.user.principalId){revoke(value.cookie);throw failure('BINDING_REVOKED');}value.verified=verified;return value;},
  valid(agent,value){return live(agent)&&entries.get(agent.id)===value&&!value.abort.signal.aborted;},
 };
}
export async function admittedReferences(ctx,agent,signal){
 signal?.throwIfAborted();const observation=await ctx.sessionQuery.observeSession(agent.id,{signal,projectionMode:'none'});
 try{if(observation.events.length>20000)throw failure('SESSION_HISTORY_LIMIT');const refs=new Map();for(const event of observation.events){if(event.seq<observation.inheritedEventCount||event.type!=='user/message')continue;for(const part of event.data.content??[]){if(part.type==='file'&&part.attachment){const ref=part.attachment;if(!refs.has(ref.attachmentId))refs.set(ref.attachmentId,{ref,eventSeq:event.seq});}}}return [...refs.values()];}finally{observation[Symbol.dispose]();}
}
export async function readAdmittedFiles(ctx,agent,ids,signal){
 if(!Array.isArray(ids)||!ids.length||ids.length>4||new Set(ids).size!==ids.length||ids.some(id=>typeof id!=='string'||id.length>256))throw failure('ATTACHMENT_SELECTION');const admitted=await admittedReferences(ctx,agent,signal);const selected=ids.map(id=>admitted.find(item=>item.ref.attachmentId===id));if(selected.some(value=>!value))throw failure('ATTACHMENT_NOT_ADMITTED');let total=0;
 for(const {ref}of selected){if(!Number.isSafeInteger(ref.bytes)||ref.bytes<=0||ref.bytes>8*1024*1024||typeof ref.name!=='string'||ref.name.length>240||/[\\/\x00-\x1f]/.test(ref.name)||!/[.](xlsx|csv|docx|pdf)$/i.test(ref.name))throw failure('ATTACHMENT_LIMIT');total+=ref.bytes;if(total>16*1024*1024)throw failure('ATTACHMENT_LIMIT');}
 const files=[];for(const {ref,eventSeq}of selected){const chunks=[];let size=0;for await(const chunk of ctx.attachments.readFileStream(ref,signal)){signal?.throwIfAborted();size+=chunk.length;if(size>ref.bytes)throw failure('ATTACHMENT_SIZE','Attachment size mismatch');chunks.push(chunk);}if(size!==ref.bytes)throw failure('ATTACHMENT_SIZE','Attachment size mismatch');const bytes=Buffer.concat(chunks);files.push({name:ref.name,base64:bytes.toString('base64'),source:{nativeSessionId:agent.id,eventSeq,attachmentId:ref.attachmentId,sha256:createHash('sha256').update(bytes).digest('hex')}});}return files;
}
export function registerRecognitionTools(ctx,{config,origin,bindings}){
 const schema={type:'object'},tool=(name,description,properties,required,execute)=>ctx.effect(()=>ctx.tools.register({name:'ontology_recognition_'+name,description,parameters:{type:'object',properties,required,additionalProperties:false},timeoutMs:recognitionPolicy.analysisTimeoutMs+20000,output:{schema,render:(_args,value)=>[{type:'text',text:JSON.stringify(value)}]},async execute(args,exec){own(args,Object.keys(properties));const binding=await bindings.require(exec.agent);const signal=AbortSignal.any([exec.signal,binding.abort.signal]);const request=async(path,{method='GET',body}={})=>{signal.throwIfAborted();if(!bindings.valid(exec.agent,binding))throw failure('BINDING_REVOKED');const response=await fetch(config.origin+'/api/ontology'+path,{method,headers:{Authorization:`Bearer ${config.token}`,Accept:'application/json',...(binding.cookie?{Cookie:binding.cookie}:{}),...(method==='POST'?{Origin:origin,'Content-Type':'application/json'}:{})},body:body===undefined?undefined:JSON.stringify(body),redirect:'error',signal:AbortSignal.any([signal,AbortSignal.timeout(path.endsWith('/analyze')?recognitionPolicy.analysisTimeoutMs+15000:15000)])});const payload=await boundedJson(response.body,24*1024*1024,signal);await bindings.require(exec.agent);if(!bindings.valid(exec.agent,binding))throw failure('BINDING_REVOKED');if(!response.ok)throw failure(typeof payload.code==='string'?payload.code:'BUSINESS_REJECTED',typeof payload.message==='string'?payload.message:'Business request rejected',response.status);return payload;};const value=await execute(args,{...exec,signal,request});await bindings.require(exec.agent);if(!bindings.valid(exec.agent,binding))throw failure('BINDING_REVOKED');return value;}}));
 const taskPath=id=>{if(!validTaskId(id))throw failure('INVALID_TASK');return '/recognition/tasks/'+id;};
 tool('list_attachments','List canonical admitted attachments in this exact native session.',{},[],async(_args,exec)=>({attachments:(await admittedReferences(ctx,exec.agent,exec.signal)).map(({ref,eventSeq})=>({...ref,eventSeq}))}));
 tool('create_task','Import up to 4 current-session attachments into a durable parsed recognition task. No host paths.',{attachmentIds:{type:'array',items:{type:'string'},minItems:1,maxItems:4}},['attachmentIds'],async(args,exec)=>{const files=await readAdmittedFiles(ctx,exec.agent,args.attachmentIds,exec.signal);const task=await exec.request('/recognition/tasks',{method:'POST',body:{entry:'conversation',requestId:exec.callId,files:files.map(({name,base64})=>({name,base64}))}});return {task,reviewLink:reviewLink(task.id,origin),sources:files.map((file,index)=>({...file.source,platformFileId:task.files[index]?.id}))};});
 tool('get_task','Read a durable task and its review link.',{taskId:{type:'string'}},['taskId'],async(args,exec)=>{const task=await exec.request(taskPath(args.taskId));return {task,reviewLink:reviewLink(task.id,origin)};});
 tool('read_ontology','Read the current authorized ontology draft.',{},[],async(_args,exec)=>exec.request('/model'));
 tool('prepare_task','Select sheets and original table coordinates before recognition.',{taskId:{type:'string'},revision:{type:'integer'},selections:{type:'array',items:{type:'object'}}},['taskId','revision','selections'],async(args,exec)=>exec.request(taskPath(args.taskId)+'/prepare',{method:'POST',body:{revision:args.revision,selections:args.selections}}));
 tool('analyze_task','Analyze parsed documents with the actual configured model. Returns task fields and the trusted absolute reviewLink. Copy reviewLink unchanged into the user-facing Markdown link; never rebuild its fragment. User review remains required.',{taskId:{type:'string'},revision:{type:'integer'},instructions:{type:'string',maxLength:4000}},['taskId','revision'],async(args,exec)=>{const task=await exec.request(taskPath(args.taskId)+'/analyze',{method:'POST',body:{revision:args.revision,...(args.instructions?{instructions:args.instructions}:{})}});return {...task,reviewLink:reviewLink(task.id,origin)};});
 tool('submit_candidates','Persist Agent-proposed candidates for editable review, with caller-reported provenance. result contains candidates and questions only; host labels native metadata as unattested. Prefer analyze_task for actual provider evidence. Never adopts or publishes.',{taskId:{type:'string'},revision:{type:'integer'},result:{type:'object'}},['taskId','revision','result'],async(args,exec)=>{own(args.result,['candidates','questions']);const result={...args.result,execution:{provider:'native-agent-caller-reported',model:'unattested-native-proposal',runId:exec.callId,agentId:exec.agent.id}};const task=await exec.request(taskPath(args.taskId)+'/candidates',{method:'POST',body:{revision:args.revision,result}});return {task,reviewLink:reviewLink(task.id,origin)};});
}
