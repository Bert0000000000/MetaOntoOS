import {createServer} from 'node:http';

/** Owned loopback protocol fixture. It never accepts or forwards a real provider key. */
export async function startModelProviderFixture(token){
 let mode='success',expectedSecret='',failures=0,delayMs=2000;const requests=[],held=new Set(),timers=new Set();
 const modes=new Set(['success','busy','timeout','hold','hold-busy','html','empty','redirect','echo-error','wrong-role','incomplete']);
 const json=(res,status,value)=>{if(res.destroyed||res.writableEnded)return;res.writeHead(status,{'content-type':'application/json','cache-control':'no-store'});res.end(JSON.stringify(value));};
 const body=async req=>{const parts=[];let bytes=0;for await(const part of req){bytes+=part.length;if(bytes>65536)throw Error('fixture request too large');parts.push(part);}return JSON.parse(Buffer.concat(parts).toString());};
 const clean=value=>JSON.parse(JSON.stringify(value).split(expectedSecret||'__absent_fixture_secret__').join('[fixture credential]'));
 const success=(res,path,input)=>{
  const text=mode==='empty'?'':'fixture inference OK';
  const role=mode==='wrong-role'?'user':'assistant';
  json(res,200,path.endsWith('/responses')?{id:'resp_fixture_'+requests.length,object:'response',status:'completed',model:input.model,output:[{type:'message',role,status:mode==='incomplete'?'in_progress':'completed',content:[{type:'output_text',text}]}],usage:{input_tokens:12,output_tokens:4,total_tokens:16}}:{id:'chat_fixture_'+requests.length,object:'chat.completion',model:input.model,choices:[{index:0,message:{role,content:text},finish_reason:'stop'}],usage:{prompt_tokens:12,completion_tokens:4,total_tokens:16}});
 };
 const server=createServer(async(req,res)=>{try{
  const path=new URL(req.url,'http://fixture.local').pathname;
  if(path==='/__fixture/control'){
   if(req.method!=='POST'||req.headers.authorization!=='Bearer '+token)return json(res,403,{error:'fixture control denied'});
   const command=await body(req);
   if(command.expectedSecret!==undefined){if(typeof command.expectedSecret!=='string'||!/^fixture-only-[A-Za-z0-9_-]+$/.test(command.expectedSecret))return json(res,422,{error:'only generated fixture credentials allowed'});expectedSecret=command.expectedSecret;}
   if(command.mode!==undefined){if(!modes.has(command.mode))return json(res,422,{error:'unknown fixture mode'});mode=command.mode;}
   if(command.failures!==undefined){if(!Number.isInteger(command.failures)||command.failures<0||command.failures>4)return json(res,422,{error:'invalid fixture failure budget'});failures=command.failures;}
   if(command.delayMs!==undefined){if(!Number.isInteger(command.delayMs)||command.delayMs<100||command.delayMs>5000)return json(res,422,{error:'invalid fixture delay'});delayMs=command.delayMs;}
   if(command.release){for(const entry of [...held]){held.delete(entry);if(entry.busy)json(entry.res,503,{error:{message:'fixture held rejection'}});else success(entry.res,entry.path,entry.input);}}
   if(command.reset){if(held.size)return json(res,409,{error:'release/cancel held fixture calls first'});requests.length=0;}
   return json(res,200,clean({mode,requests,held:held.size}));
  }
  if(req.method!=='POST'||!['/v1/chat/completions','/v1/responses'].includes(path))return json(res,404,{error:'unknown fixture path'});
  const input=await body(req),credentialMatched=Boolean(expectedSecret)&&req.headers.authorization==='Bearer '+expectedSecret;
  requests.push({number:requests.length+1,path,credentialMatched,body:clean(input)});
  if(!credentialMatched)return json(res,401,{error:{message:'fixture credential mismatch'}});
  if(mode==='busy'&&failures>0){failures--;return json(res,503,{error:{message:'fixture temporarily unavailable'}});}
  if(mode==='html'){res.writeHead(200,{'content-type':'text/html'});return res.end('<html>fixture is not inference JSON</html>');}
  if(mode==='redirect'){res.writeHead(307,{location:'http://127.0.0.1:1/fixture-redirect-sink'});return res.end();}
  if(mode==='echo-error')return json(res,500,{error:{message:'fixture intentionally echoes '+expectedSecret}});
  if(mode==='hold'||mode==='hold-busy'){const entry={res,path,input,busy:mode==='hold-busy'};held.add(entry);res.once('close',()=>held.delete(entry));return;}
  if(mode==='timeout'){const timer=setTimeout(()=>{timers.delete(timer);success(res,path,input);},delayMs);timers.add(timer);return;}
  return success(res,path,input);
 }catch{json(res,400,{error:'invalid bounded fixture request'});}});
 await new Promise((ok,no)=>{server.once('error',no);server.listen(0,'127.0.0.1',ok);});const address=server.address();
 return {origin:'http://127.0.0.1:'+address.port,close:async()=>{for(const timer of timers)clearTimeout(timer);timers.clear();for(const entry of held)entry.res.destroy();held.clear();await new Promise(ok=>{server.close(ok);server.closeAllConnections();});}};
}
