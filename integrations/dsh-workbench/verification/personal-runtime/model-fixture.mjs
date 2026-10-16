import {createServer} from 'node:http';
import {createHash,randomUUID} from 'node:crypto';

/** Controlled OpenAI-compatible endpoint. Secrets stay in memory; evidence has fingerprints only. */
export async function startModelFixture(owners,{onRequest=()=>{},latencyMs=400}={}) {
 const routes=owners.flatMap(owner=>(owner.channels??[owner]).map(channel=>({...channel,id:owner.id,channel:channel.route??'acceptance-primary'})));
 const requests=[],rejected=[],active=new Set(),revoked=new Set();let peak=0;
 let barrier=null,releaseBarrier=null;
 const armBarrier=({markers,channel,timeoutMs})=>{
  if(barrier)throw Error('Fixture barrier may only be armed once');
  const expected=Object.keys(markers);if(expected.length!==2||new Set(Object.values(markers)).size!==2||!expected.every(id=>routes.some(route=>route.id===id&&route.channel===channel))||!Number.isFinite(timeoutMs)||timeoutMs<=0)throw Error('Invalid distinct-owner barrier');
  if(!Object.values(markers).every(marker=>typeof marker==='string'&&/^NATIVE_ACCEPTANCE:\S+$/.test(marker)&&![...requests,...rejected].some(entry=>entry.marker===marker)))throw Error('Barrier requires fresh non-null exact chat markers');
  let finish;const wait=new Promise(resolve=>{finish=resolve;});
  barrier={status:'armed',owners:[],markers:{...markers},channel,armedAt:Date.now(),releasedAt:null};
  const timer=setTimeout(()=>{barrier.status='timed-out';barrier.failureCode='fixture/barrier-timeout';barrier.releasedAt=Date.now();finish(false);},timeoutMs);
  releaseBarrier=()=>{clearTimeout(timer);if(barrier.status==='armed'){barrier.status='closed';finish(false);}};
  barrier.arrive=async(entry,response)=>{
   if(entry.channel!==channel||!entry.stream||entry.marker!==markers[entry.owner])return true;
   if(barrier.status!=='armed')return barrier.status==='released';
   if(!barrier.owners.includes(entry.owner))barrier.owners.push(entry.owner);
   response.once('close',()=>{if(barrier.status==='armed'){barrier.owners=barrier.owners.filter(owner=>owner!==entry.owner);barrier.status='aborted';barrier.failureCode='fixture/barrier-participant-disconnected';barrier.releasedAt=Date.now();clearTimeout(timer);finish(false);}});
   if(expected.every(id=>barrier.owners.includes(id))){clearTimeout(timer);barrier.status='released';barrier.releasedAt=Date.now();finish(true);}
   return wait;
  };
 };
 const sha=value=>createHash('sha256').update(value).digest('hex');
 const server=createServer(async(req,res)=>{
  try {
   const parts=[];let size=0;for await(const part of req){size+=part.length;if(size>2*1024*1024)throw Error();parts.push(part);}
   const body=parts.length?JSON.parse(Buffer.concat(parts).toString()):{},key=String(req.headers.authorization??'').replace(/^Bearer /,''),owner=routes.find(value=>value.key===key);
   const textParts=message=>typeof message?.content==='string'?[message.content]:message?.content?.filter(part=>part.type==='text').map(part=>part.text)??[];
   // Native appends runtime-context, skill and time user-role frames after the human
   // input. Scan the current request suffix after the last assistant, preserving the
   // strict text-block prefix; prior turns and title generation cannot provide proof.
   const messages=body.messages??[],lastAssistant=messages.findLastIndex(message=>message.role==='assistant');
   const texts=messages.slice(lastAssistant+1).filter(message=>message.role==='user').flatMap(textParts);
   const title=texts.some(text=>text.startsWith('Generate the session title from this JSON array'));
   const markedText=title?undefined:texts.findLast(text=>text.startsWith('NATIVE_ACCEPTANCE:')),marker=markedText?.split(/\s/)[0]??null;
   if(!owner||revoked.has(key)){rejected.push({owner:owner?.id??null,channel:owner?.channel??null,model:body.model??null,marker,keySha256:sha(key),path:req.url,status:401,startedAt:Date.now(),endedAt:Date.now()});res.writeHead(401,{'Content-Type':'application/json'});res.end(JSON.stringify({error:{message:'Controlled credential rejected',type:'authentication_error'}}));return;}
   if(req.method==='GET'&&req.url==='/v1/models'){res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({object:'list',data:[{id:owner.model,object:'model',owned_by:'controlled-fixture'}]}));return;}
   if(req.method!=='POST'||req.url!=='/v1/chat/completions'){res.writeHead(404);res.end();return;}
   const id='chatcmpl-'+randomUUID();
   const entry={owner:owner.id,channel:owner.channel,model:body.model,marker,keySha256:sha(key),stream:body.stream===true,modelMatches:body.model===owner.model,startedAt:Date.now(),endedAt:null};requests.push(entry);onRequest(entry);
   res.once('finish',()=>{entry.endedAt=Date.now();});
   if(!entry.modelMatches){res.writeHead(400);res.end();return;}
   active.add(id);peak=Math.max(peak,active.size);
   res.once('close',()=>{active.delete(id);entry.endedAt??=Date.now();});
   if(barrier&&!await barrier.arrive(entry,res)){if(!res.destroyed){res.writeHead(504,{'Content-Type':'application/json'});res.end(JSON.stringify({error:{code:barrier.failureCode??'fixture/barrier-closed'}}));}return;}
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
 return {baseURL:`http://host.docker.internal:${port}/v1`,localURL:`http://127.0.0.1:${port}/v1`,requests,rejected,armBarrier,get barrier(){if(!barrier)return null;const {arrive,...evidence}=barrier;return evidence;},get peak(){return peak;},revoke:key=>revoked.add(key),restore:key=>revoked.delete(key),async close(){releaseBarrier?.();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}};
}
