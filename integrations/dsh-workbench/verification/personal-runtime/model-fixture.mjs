import {createServer} from 'node:http';
import {createHash,randomUUID} from 'node:crypto';

/** Controlled OpenAI-compatible endpoint. Secrets stay in memory; evidence has fingerprints only. */
export async function startModelFixture(owners,{onRequest=()=>{},latencyMs=400}={}) {
 const routes=owners.flatMap(owner=>(owner.channels??[owner]).map(channel=>({...channel,id:owner.id,channel:channel.route??'acceptance-primary'})));
 const requests=[],rejected=[],active=new Set(),revoked=new Set();let peak=0;
 const sha=value=>createHash('sha256').update(value).digest('hex');
 const server=createServer(async(req,res)=>{
  try {
   const parts=[];let size=0;for await(const part of req){size+=part.length;if(size>2*1024*1024)throw Error();parts.push(part);}
   const body=parts.length?JSON.parse(Buffer.concat(parts).toString()):{},key=String(req.headers.authorization??'').replace(/^Bearer /,''),owner=routes.find(value=>value.key===key);
   const textParts=message=>typeof message?.content==='string'?[message.content]:message?.content?.filter(part=>part.type==='text').map(part=>part.text)??[];
   // The native loop appends its own user-role runtime-context snapshot after the human
   // message. Ignore only that official frame; an unrelated human turn must not reuse history.
   const runtimeContext=message=>textParts(message).length===1&&/^(?:Current runtime context\. This snapshot supersedes earlier runtime-context snapshots\.|Current runtime context: none\.)/.test(textParts(message)[0]);
   const user=body.messages?.filter(message=>message.role==='user'&&!runtimeContext(message)).at(-1),texts=textParts(user);
   const markedText=texts.find(text=>text.startsWith('NATIVE_ACCEPTANCE:')),marker=markedText?.split(/\s/)[0]??null;
   if(!owner||revoked.has(key)){rejected.push({owner:owner?.id??null,channel:owner?.channel??null,model:body.model??null,marker,keySha256:sha(key),path:req.url,status:401,startedAt:Date.now(),endedAt:Date.now()});res.writeHead(401,{'Content-Type':'application/json'});res.end(JSON.stringify({error:{message:'Controlled credential rejected',type:'authentication_error'}}));return;}
   if(req.method==='GET'&&req.url==='/v1/models'){res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({object:'list',data:[{id:owner.model,object:'model',owned_by:'controlled-fixture'}]}));return;}
   if(req.method!=='POST'||req.url!=='/v1/chat/completions'){res.writeHead(404);res.end();return;}
   const id='chatcmpl-'+randomUUID();
   const entry={owner:owner.id,channel:owner.channel,model:body.model,marker,keySha256:sha(key),stream:body.stream===true,modelMatches:body.model===owner.model,startedAt:Date.now(),endedAt:null};requests.push(entry);onRequest(entry);
   res.once('finish',()=>{entry.endedAt=Date.now();});
   if(!entry.modelMatches){res.writeHead(400);res.end();return;}
   active.add(id);peak=Math.max(peak,active.size);
   res.once('close',()=>{active.delete(id);entry.endedAt??=Date.now();});
   await new Promise(resolve=>setTimeout(resolve,latencyMs));
   const choice=content=>({id,object:'chat.completion.chunk',created:Math.floor(Date.now()/1000),model:owner.model,choices:[{index:0,delta:content,finish_reason:null}]});
   if(body.stream!==true){res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({id,object:'chat.completion',created:Math.floor(Date.now()/1000),model:owner.model,choices:[{index:0,message:{role:'assistant',content:owner.answer},finish_reason:'stop'}],usage:{prompt_tokens:5,completion_tokens:5,total_tokens:10}}));return;}
   res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-cache','Connection':'keep-alive'});
   res.write('data: '+JSON.stringify(choice({role:'assistant',content:''}))+'\n\n');
   for(const content of owner.answer.match(/.{1,8}/g)??[]){res.write('data: '+JSON.stringify(choice({content}))+'\n\n');await new Promise(resolve=>setTimeout(resolve,30));}
   const done=choice({});done.choices[0].finish_reason='stop';res.write('data: '+JSON.stringify(done)+'\n\n');res.end('data: [DONE]\n\n');
  }catch{if(!res.headersSent)res.writeHead(400);res.end();}
 });
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'0.0.0.0',resolve);});
 const port=server.address().port;
 return {baseURL:`http://host.docker.internal:${port}/v1`,localURL:`http://127.0.0.1:${port}/v1`,requests,rejected,get peak(){return peak;},revoke:key=>revoked.add(key),restore:key=>revoked.delete(key),async close(){server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}};
}
