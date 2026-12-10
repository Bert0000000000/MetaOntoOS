#!/usr/bin/env node
// Drive one real platform-agent turn on the fixed instance and record the tool evidence.
// Usage: node verification/lifecycle-20261211/agent-session.mjs --prompt "..." --out evidence/agent-x.json
//        [--preset metaontoos] [--timeout 240]
// Requires the local one-click login (`auth.devLogin`) and the personal runtime to be ready.
import {mkdir,writeFile} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';

const args=process.argv.slice(2);
const option=(name,fallback)=>{const index=args.indexOf('--'+name);return index>=0?args[index+1]:fallback;};
const prompt=option('prompt');
if(!prompt)throw new Error('--prompt is required');
const preset=option('preset','metaontoos');
const timeoutSeconds=Number(option('timeout','240'));
const requireChart=args.includes('--require-chart');
const outFile=resolve(option('out','.local/lifecycle-recon/agent-turn.json'));
const ORIGIN='http://127.0.0.1:3103';

let cookie='',loginStatus=0;
for(let attempt=0;attempt<10&&!cookie;attempt++){
 const login=await fetch(ORIGIN+'/metaontoos-platform/auth/dev-login',{redirect:'manual'});
 loginStatus=login.status;
 cookie=(login.headers.getSetCookie?.()??[]).map(c=>c.split(';')[0]).filter(c=>c.startsWith('metaontoos_session=')).join('; ');
 if(!cookie)await sleep(1500);
}
if(!cookie)throw new Error('dev-login did not set a session cookie (status '+loginStatus+')');
const account=(await (await fetch(ORIGIN+'/metaontoos-platform/auth/session',{headers:{cookie,accept:'application/json'}})).json()).user.id;
const post=async(method,args)=>{
 for(let attempt=0;attempt<4;attempt++){
  try{
   const response=await fetch(ORIGIN+'/api/'+method,{method:'POST',headers:{cookie,'x-metaontoos-account-match':account,'content-type':'application/json',origin:ORIGIN,accept:'application/json',connection:'close'},body:JSON.stringify({type:'client-request',rpcId:crypto.randomUUID(),method,payload:{args}}),redirect:'error'});
   const text=await response.text();
   let value;try{value=JSON.parse(text);}catch{value={raw:text.slice(0,600)};}
   const result=value?.result;
   if(result&&result.ok===false)throw Object.assign(new Error(result.error?.message??'rpc rejected'),{code:result.error?.code,details:result.error?.details});
   return result?.value??value;
  }catch(error){if(attempt===3)throw error;await sleep(1200);}
 }
};
const created=await post('session/create',{request:{agentPreset:preset}});
const sessionId=created?.sessionId??created?.value?.sessionId;
if(!sessionId)throw new Error('session/create returned no sessionId: '+JSON.stringify(created).slice(0,400));
// The platform tools read data through the browser account binding, not the model's identity.
// A session created outside the workbench must bind its session id to the current cookie first.
const bound=await fetch(ORIGIN+'/metaontoos-platform/recognition-session',{method:'POST',headers:{cookie,'x-metaontoos-account-match':account,'content-type':'application/json',origin:ORIGIN,accept:'application/json'},body:JSON.stringify({sessionId})});
const binding={status:bound.status,body:await bound.text()};
if(bound.status!==200)throw new Error('recognition-session binding failed: '+binding.status+' '+binding.body.slice(0,300));
const startedAt=new Date().toISOString();
const accepted=await post('session/prompt',{request:{requestId:crypto.randomUUID(),sessionId,mode:'queue',content:[{type:'text',text:prompt}]}});
if(accepted?.accepted!==true)throw new Error('session/prompt was not accepted: '+JSON.stringify(accepted).slice(0,400));

const records=[];const deadline=Date.now()+timeoutSeconds*1000;let finished=false,lastCount=0;
while(Date.now()<deadline&&!finished){
 await sleep(2000);
 const page=await post('session/page',{request:{address:{kind:'session',sessionId},maxMessages:200}});
 const items=page?.records??[];
 if(items.length<lastCount){records.length=0;}
 lastCount=items.length;
 records.length=0;records.push(...items);
 const events=records.map(record=>record?.event??record).filter(Boolean);
 finished=events.some(event=>['turn/end','turn/abort','turn/error'].includes(event.type));
}
const events=records.map(record=>record?.event??record).filter(Boolean);
const text=JSON.stringify(events);
const tools=[...new Set([...text.matchAll(/"(metaontoos_[a-z_]+)"/g)].map(match=>match[1]))];
const toolEvents=events.filter(event=>/tool|step|assistant|turn/.test(event?.type??''));
const chartValues=[];
for(const event of events){
 const value=event?.data;
 const visit=(node,path)=>{if(!node||typeof node!=='object'||path.length>12)return;if(node.metaontoosChart)chartValues.push({event:event.type,chart:node.metaontoosChart});for(const [key,child] of Object.entries(node))visit(child,[...path,key]);};
 visit(value,[]);
}
const assistant=[];
for(const event of events){
 if(event.type!=='assistant/message')continue;
 const content=event.data?.message?.content??[];
 for(const block of content)if(block?.type==='text'&&block.text)assistant.push(block.text);
 if(event.data?.message?.content?.some?.(block=>block?.type==='tool-call'))assistant.push(JSON.stringify(event.data.message.content.filter(block=>block?.type==='tool-call')));
}
const failures=[];
for(const event of events){
 if(!/tool/.test(event.type??''))continue;
 const value=JSON.stringify(event.data??'');
 if(/"isError":true/.test(value)||/"(error|failure)":\{/.test(value))failures.push({type:event.type,data:event.data});
}
const evidence={origin:ORIGIN,preset,sessionId,binding,prompt,startedAt,finishedAt:new Date().toISOString(),finished,eventTypes:[...new Set(events.map(event=>event.type))],tools,toolEventCount:toolEvents.length,charts:chartValues.map(item=>({event:item.event,source:item.chart?.source,points:item.chart?.points?.length,title:item.chart?.title,chart:item.chart?.chart,firstTarget:item.chart?.points?.[0]?.target})),assistant,failureCount:failures.length,failures:failures.slice(0,5),eventCount:events.length};
await mkdir(dirname(outFile),{recursive:true});
await writeFile(outFile,JSON.stringify(evidence,null,2));
console.log(JSON.stringify({sessionId,finished,eventCount:events.length,eventTypes:evidence.eventTypes,tools,charts:evidence.charts,assistant:assistant.slice(0,4),failureCount:evidence.failureCount,failures:evidence.failures.map(failure=>failure.type)},null,2));
process.exit(finished&&(!requireChart||chartValues.length)?0:1);
