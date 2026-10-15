import {createServer} from 'node:http';
import {createHash,randomUUID} from 'node:crypto';
const sha=value=>createHash('sha256').update(value).digest('hex');
const loader='ontology_recognition_load_skill';
const textOf=value=>typeof value==='string'?value:Array.isArray(value)?value.filter(part=>part.type==='text').map(part=>part.text).join(''):'';

/** A controlled provider, with real HTTP/SSE and a strictly owner-bound two-request tool exchange. */
export async function startRecognitionModelFixture(owners,{onRequest=()=>{},latencyMs=5}={}){
 const routes=owners.flatMap(owner=>owner.channels.map(channel=>({...channel,owner:owner.id}))),requests=[],auxiliary=[],rejected=[],revoked=new Set(),pending=new Map();
 const server=createServer(async(req,res)=>{
  let record;
  const reject=(status,code)=>{const entry={...record,status,code,stage:'rejected',endedAt:Date.now()};rejected.push(entry);onRequest(entry);res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify({error:{message:code,type:status===401?'authentication_error':'invalid_request_error'}}));};
  try{
   const chunks=[];let bytes=0;for await(const chunk of req){bytes+=chunk.length;if(bytes>4*1024*1024)throw Error('BODY_LIMIT');chunks.push(chunk);}
   const body=chunks.length?JSON.parse(Buffer.concat(chunks).toString()):{},key=String(req.headers.authorization??'').replace(/^Bearer /,''),route=routes.find(value=>value.key===key);
   const users=body.messages?.filter(message=>message.role==='user')??[],markers=[...new Set(users.flatMap(message=>[...textOf(message.content).matchAll(/PERSONAL_RECOGNITION:[A-Za-z0-9_-]+/g)].map(match=>match[0])))],marker=markers.length===1?markers[0]:null;
   const names=body.tools?.map(tool=>tool.type==='function'?tool.function?.name:undefined)??[];
   const isTitle=names.length===0&&body.messages?.length===2&&textOf(body.messages[0].content).startsWith('Create a concise title for an AI coding-assistant session from the supplied human messages.')&&textOf(users[0]?.content).startsWith('Generate the session title from this JSON array of human messages:\n');
   record={owner:route?.owner??null,channel:route?.route??null,model:body.model??null,marker,keySha256:sha(key),path:req.url,stream:body.stream===true,toolNames:names,messageRoles:body.messages?.map(message=>message.role)??[],startedAt:Date.now()};
   if(!route||revoked.has(key))return reject(401,'CONTROLLED_CREDENTIAL_REJECTED');
   if(req.method!=='POST'||req.url!=='/v1/chat/completions')return reject(404,'CONTROLLED_PATH_REJECTED');
   if(body.model!==route.model)return reject(400,'CONTROLLED_MODEL_MISMATCH');
   if(body.stream!==true||!marker||!isTitle&&(names.length!==1||names[0]!==loader))return reject(422,'CONTROLLED_RECOGNITION_SCOPE_REQUIRED');
   const toolResult=body.messages?.findLast(message=>message.role==='tool');let callId,answer,version;
   if(isTitle){answer='Controlled title '+route.owner+' '+route.route;}
   else if(toolResult){
    const previous=pending.get(toolResult.tool_call_id),assistant=body.messages.findLast(message=>message.role==='assistant'),call=assistant?.tool_calls?.find(value=>value.id===toolResult.tool_call_id);
    if(!previous||previous.owner!==route.owner||previous.channel!==route.route||previous.model!==route.model||previous.marker!==marker||call?.function?.name!==loader||call.function.arguments!=='{}')return reject(422,'CONTROLLED_TOOL_OWNER_MISMATCH');
    let value;try{value=JSON.parse(textOf(toolResult.content));}catch{return reject(422,'CONTROLLED_SKILL_RESULT_REQUIRED');}
    if(typeof value.content!=='string'||!value.content||value.version!==sha(value.content))return reject(422,'CONTROLLED_SKILL_RESULT_REQUIRED');
    answer=route.answer;version=value.version;
   }else{
    if(body.messages?.some(message=>message.tool_calls?.length))return reject(422,'CONTROLLED_SKILL_RESULT_REQUIRED');
    callId='call_'+randomUUID().replaceAll('-','');pending.set(callId,{owner:route.owner,channel:route.route,model:route.model,marker});
   }
   const entry={...record,stage:isTitle?'auxiliary-title':toolResult?'answer':'load-skill',toolNames:names,...toolResult?{skillVersion:version,answerSha256:sha(answer)}:isTitle?{answerSha256:sha(answer)}:{callId},endedAt:null};(isTitle?auxiliary:requests).push(entry);onRequest(entry);
   res.once('finish',()=>{entry.endedAt=Date.now();});res.once('close',()=>{entry.endedAt??=Date.now();});
   await new Promise(resolve=>setTimeout(resolve,latencyMs));
   if(res.destroyed)return;
   const id='chatcmpl-'+randomUUID(),chunk=(delta,finish=null)=>({id,object:'chat.completion.chunk',created:Math.floor(Date.now()/1000),model:route.model,choices:[{index:0,delta,finish_reason:finish}]});
   res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-cache','Connection':'keep-alive'});
   const emit=(delta,finish)=>res.write('data: '+JSON.stringify(chunk(delta,finish))+'\n\n');
   emit({role:'assistant',content:''});
   if(toolResult||isTitle){for(const content of answer.match(/[\s\S]{1,12}/g)??[])emit({content});emit({},'stop');}
   else{emit({tool_calls:[{index:0,id:callId,type:'function',function:{name:loader,arguments:'{'}}]});emit({tool_calls:[{index:0,function:{arguments:'}'}}]});emit({},'tool_calls');}
   res.end('data: [DONE]\n\n');
  }catch{if(!res.headersSent)reject(400,'CONTROLLED_REQUEST_INVALID');else res.end();}
 });
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'0.0.0.0',resolve);});const port=server.address().port;
 return {baseURL:`http://host.docker.internal:${port}/v1`,localURL:`http://127.0.0.1:${port}/v1`,requests,auxiliary,rejected,revoke:key=>revoked.add(key),restore:key=>revoked.delete(key),async close(){server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}};
}
