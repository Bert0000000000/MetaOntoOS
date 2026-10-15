/** Explicit isolated acceptance only; never included in the fixed development launcher. */
import {randomUUID} from 'node:crypto';
import {inspectPolicy} from '../../../integrations/dsh-workbench/host/feature-policy/index.mjs';
export const inject=['webServer','connection','agents','agentPresets','tools','workspaceController','sessions'];
export async function apply(ctx) {
  if(process.env.METAONTOOS_DSH_RUNTIME_ACCEPTANCE!=='true'||[3103,3104].includes(ctx.webServer.port))throw new Error('dsh runtime probe requires an isolated acceptance instance.');
  // Prepare the fixture's own documents directory before cwd-less Agent probes
  // make the official first-use initializer intentionally ineligible.
  await ctx.workspaceController.initializeDefault(AbortSignal.timeout(5000));
  const handles=new Map(),prefix='/metaontoos-dsh-acceptance';
  const tool=name=>({name,description:'Isolated capability probe',parameters:{},output:{schema:{type:'boolean'},render:(_args,value)=>[{type:'text',text:String(value)}]},async execute(){return true;}});
  ctx.effect(()=>ctx.tools.register(tool('mcp__acceptance__probe')));
  ctx.effect(()=>()=>Promise.allSettled([...handles.values()].map(handle=>handle.dispose())));
  function inspect(agent){return {tools:ctx.tools.schemas(agent).map(tool=>tool.name).sort(),plan:Boolean(ctx.agentPresets.serviceFor(agent,'planMode')),preset:ctx.agentPresets.composedPreset(agent.ctx),policy:inspectPolicy(agent)};}
  ctx.effect(()=>ctx.webServer.register({kind:'prefix',path:prefix,handler:async(req,res)=>{
    const finish=(status,value)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(value));};
    const reject=ctx.connection.requestRejection(req);if(reject!==undefined)return finish(reject,{error:'admission'});
    if(req.method!=='POST'||req.url!==prefix||req.headers.origin!==`http://127.0.0.1:${ctx.webServer.port}`)return finish(403,{error:'origin/method'});
    try {
      let raw='';for await(const part of req){raw+=part;if(raw.length>4096)return finish(413,{error:'size'});}
      const input=JSON.parse(raw),label=input.label;
      if(typeof label!=='string'||!/^[a-z0-9_-]{1,50}$/.test(label))return finish(400,{error:'label'});
      if(input.action==='health')return finish(200,{team:Boolean(ctx.get('agentTeams')),teamUi:Boolean(ctx.get('clientModules')?.graph().entries.some(entry=>entry.id==='@deepseek-ai/dsh-experimental-client-ui-agent-team'))});
      if(input.action==='diagnose'){
        const presets=[];
        for(const {id,broken} of await ctx.agentPresets.list()){
          const lease=await ctx.agentPresets.acquireScope(id);
          try{presets.push({id,broken,tools:ctx.tools.schemas(lease.key).map(tool=>tool.name).sort()});}
          finally{await lease[Symbol.asyncDispose]();}
        }
        return finish(200,{presets});
      }
      if(input.action==='inspect-native'||input.action==='flush-native'){
        if(typeof input.sessionId!=='string'||!/^session-[a-z0-9-]+$/.test(input.sessionId))return finish(400,{error:'session'});
        const agent=ctx.agents.get(input.sessionId);if(!agent)return finish(404,{error:'missing'});
        if(input.action==='flush-native')return finish(200,{persisted:await ctx.sessions.flush(agent.session)});
        return finish(200,inspect(agent));
      }
      if(input.action==='new') {
        if(handles.has(label))return finish(409,{error:'duplicate'});
        const parent=input.parent?handles.get(input.parent)?.agent:undefined;
        if(input.parent&&!parent)return finish(404,{error:'parent'});
        const handle=await ctx.agents.create({sessionId:'dsh-policy-probe-'+randomUUID(),...(parent?{parentAgent:parent}:{}),meta:{...(input.preset?{agentPreset:input.preset}:{}),...(parent?{parentSession:parent.id,origin:'subagent'}:{})},setup:async agentCtx=>{if(parent)ctx.agentPresets.composeFrom(agentCtx,parent.ctx);else await ctx.agentPresets.mount(agentCtx,input.preset);}});
        handles.set(label,handle);return finish(200,inspect(handle.agent));
      }
      const agent=handles.get(label)?.agent;if(!agent)return finish(404,{error:'missing'});
      if(input.action==='inspect')return finish(200,inspect(agent));
      if(input.action==='select'){await ctx.agentPresets.select(agent,input.preset);return finish(200,inspect(agent));}
      if(input.action==='mcp') {
        const result=await ctx.tools.execute({callId:randomUUID(),name:'mcp__acceptance__probe',arguments:{},agent,signal:AbortSignal.timeout(2000)});
        return finish(200,{isError:result.isError,...result.isError?{code:result.error?.code}:{value:result.value}});
      }
      if(input.action==='dispose'){await handles.get(label).dispose();handles.delete(label);return finish(200,{ok:true});}
      return finish(400,{error:'action'});
    } catch(error){return finish(500,{error:'probe-failed',kind:error.name});}
  }}));
}
