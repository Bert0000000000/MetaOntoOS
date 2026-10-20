/** Deterministic native tool invocation; installed only by the owned C3 harness. */
import {randomUUID} from 'node:crypto';
export const inject=['webServer','connection','agents','agentPresets','tools','sessions'];
export async function apply(ctx){
 if(process.env.METAONTOOS_APPLICATION_ACCEPTANCE!=='true'||[3103,3104].includes(ctx.webServer.port))throw Error('Owned application acceptance only');
 const handles=new Map(),path='/metaontoos-application-acceptance';
 ctx.effect(()=>()=>Promise.allSettled([...handles.values()].map(h=>h.dispose())));
 ctx.effect(()=>ctx.webServer.register({kind:'exact',path,handler:async(req,res)=>{
  const send=(status,value)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(value));};
  const rejection=ctx.connection.requestRejection(req);if(rejection!==undefined)return send(rejection,{error:'admission'});
  if(req.method!=='POST'||req.url!==path||req.headers.origin!==`http://127.0.0.1:${ctx.webServer.port}`)return send(403,{error:'origin/method'});
  try{
   let text='';for await(const chunk of req){text+=chunk;if(Buffer.byteLength(text)>20000)return send(413,{error:'size'});}const input=JSON.parse(text);
   if(input.action==='create'&&Object.keys(input).length===1){
    const handle=await ctx.agents.create({sessionId:'application-probe-'+randomUUID(),meta:{agentPreset:'metaontoos'},setup:async agentCtx=>{await ctx.agentPresets.mount(agentCtx,'metaontoos');}});handles.set(handle.agent.id,handle);
    return send(200,{sessionId:handle.agent.id,tools:ctx.tools.schemas(handle.agent).map(t=>t.name)});
   }
   const agent=handles.get(input.sessionId)?.agent;if(!agent)return send(404,{error:'session'});
   if(input.action==='invoke'&&Object.keys(input).every(k=>['action','sessionId','tool','arguments'].includes(k))&&['metaontoos_object_query','metaontoos_propose_action','metaontoos_get_proposal'].includes(input.tool)){
    const result=await ctx.tools.execute({callId:randomUUID(),name:input.tool,arguments:input.arguments,agent,signal:AbortSignal.timeout(30000)});
    return send(200,{isError:result.isError,...result.isError?{error:result.error}:{value:result.value}});
   }
   return send(400,{error:'action'});
  }catch(error){send(500,{error:'native-tool-probe-failed',code:typeof error.code==='string'?error.code:undefined});}
 }}));
}
