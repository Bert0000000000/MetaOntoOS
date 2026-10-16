import {isDeepStrictEqual} from 'node:util';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {featureIds,policyId,validatePublishedConfig,transformPreset,featureScopes} from './dsh-runtime-config.mjs';
import {nativeTeamToolPackage} from './dsh-runtime-patch.mjs';
import {registerMetaOntoOSPreset} from './metaontoos-agent-preset.mjs';

const path='/metaontoos-platform/dsh-runtime';
const empty=()=>({status:'not-connected',publishedVersion:null,appliedVersion:null,checkedAt:null,appliedAt:null,scope:'new-sessions',message:'等待读取已发布配置。',flags:null,features:[]});
/** One serialized reconciler; a persisted intent is never itself an application receipt. */
export function createDshReconciler({load,adapter,now=()=>new Date().toISOString()}) {
  let state=empty(),pending,stopped=false;
  const update=patch=>{if(!stopped)state={...state,...patch};};
  async function run() {
    try {
      const published=validatePublishedConfig(await load());
      if(stopped)return;
      if(state.publishedVersion!==null&&published.version<state.publishedVersion)throw new Error('Published version moved backwards.');
      update({publishedVersion:published.version,checkedAt:now()});
      let readback=state.appliedVersion===published.version?await adapter.verify(published):null;
      if(!readback) {
        update({status:'applying',message:'正在将已发布开关应用到新会话预设。'});
        await adapter.apply(published);
        if(stopped)return;
        readback=await adapter.verify(published);
        if(!readback)throw new Error('Runtime readback does not match.');
      }
      update({status:'applied',appliedVersion:published.version,appliedAt:state.appliedVersion===published.version?state.appliedAt:now(),flags:structuredClone(published.flags),features:readback.features,message:'已读回会话预设。请新建或重新打开会话使用；运行中的会话保留原配置。'});
    } catch {
      // Never expose upstream config errors: they may contain provider credentials or paths.
      update({status:'error',checkedAt:now(),message:'实例配置读取或应用失败，尚未确认当前发布版本。系统会自动重试。'});
    }
  }
  return {
    status:()=>structuredClone(state),
    refresh(){if(stopped)return Promise.resolve();if(!pending)pending=run().finally(()=>{pending=undefined;});return pending;},
    async stop(){stopped=true;await pending;},
  };
}

export function createDshRuntimeHandler({authorize,origin,read}) {
  return async(req,res)=>{
    const finish=(status,payload)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(payload));};
    const rejection=authorize(req);if(rejection!==undefined)return finish(rejection,{message:'需要当前工作台的操作员访问授权。'});
    if(req.url!==path)return finish(404,{message:'实例状态接口不存在。'});
    if(req.method!=='GET')return finish(405,{message:'实例状态仅支持读取。'});
    if(req.headers.origin&&req.headers.origin!==origin)return finish(403,{message:'仅允许当前工作台的同源操作。'});
    return finish(200,read());
  };
}

/** Use the official profile editor and audit standing preset generations, never overwrite home YAML. */
export function createOfficialDshAdapter(ctx,{packageRoot,presetManager}) {
  const runtimeRequire=createRequire(resolve(packageRoot,'.local/package.json'));
  const moduleUrl=name=>pathToFileURL(runtimeRequire.resolve(name)).href;
  const policyModule=pathToFileURL(resolve(packageRoot,'host/feature-policy/index.mjs')).href;
  let teamTree;
  let managedPreset=presetManager;
  const managed=()=>managedPreset??=registerMetaOntoOSPreset(ctx,{packageRoot});
  const services=()=>{
    const configEditor=ctx.get('configEditor'),agentPresets=ctx.get('agentPresets'),settings=ctx.get('settings'),tools=ctx.get('tools');
    if(!configEditor||!agentPresets||!settings||!tools)throw new Error('Official configuration services are not ready.');
    return {configEditor,agentPresets,settings,tools};
  };
  const presetEntries=editor=>editor.entries().filter(entry=>!entry.disabled&&entry.options.name==='@deepseek-ai/dsh-agent-preset');
  const logEntry=editor=>editor.entries().find(entry=>entry.options.name==='@deepseek-ai/dsh-session-log-deepseek');
  const assertManagedTeamTools=()=>{
    if([...ctx.loader.entries()].some(entry=>!entry.disabled&&(entry.options.name===nativeTeamToolPackage||entry.options.name===moduleUrl(nativeTeamToolPackage))))throw new Error('Global Team tools conflict with managed per-Agent tools; use the formal launcher overlay.');
  };
  async function ensureTeams() {
    if(teamTree)return;
    const {EntryTree}=await import(moduleUrl('@deepseek-ai/cordis-plugin-loader'));
    // An owned in-memory Loader subtree gives the official browser-module registry
    // real entry identities. It stays alive when the new-session policy disables Teams.
    class RuntimeTree extends EntryTree {write(){}}
    const tree=new RuntimeTree(ctx);
    const rows=[];
    if(!ctx.get('agentTeams'))rows.push({id:'metaontoos-agent-team',name:moduleUrl('@deepseek-ai/dsh-experimental-agent-team')});
    const ui='@deepseek-ai/dsh-experimental-client-ui-agent-team';
    if(![...ctx.loader.entries()].some(entry=>entry.options.name===ui||entry.options.name===moduleUrl(ui)))rows.push({id:'metaontoos-ui-agent-team',name:moduleUrl(ui)});
    try {
      await tree.root.update(rows);await tree.await();
      if(!ctx.get('agentTeams')||[...tree.entries()].some(entry=>!entry.disabled&&entry.fiber?.state!==2))throw new Error('Official Team runtime is not active.');
    } catch(error) {
      await Promise.allSettled([...tree.entries()].map(entry=>entry.fiber?.dispose()));
      tree.root.stop();
      throw error;
    }
    ctx.effect(()=>()=>tree.root.stop(),'metaontoos.dshTeamRuntime');
    teamTree=tree;
  }
  async function logValue(s) {
    const entry=logEntry(s.configEditor);if(!entry)throw new Error('Official session log settings are unavailable.');
    const descriptor=s.settings.describe({redactSecrets:true}).find(item=>item.ns===entry.options.id);
    if(!descriptor||typeof descriptor.value?.enabled!=='boolean')throw new Error('Official session log settings have no live readback.');
    return descriptor;
  }
  return {
    presetStatus(){
      const unavailable={id:'metaontoos',managed:false,ready:false};
      try{
        const status=managedPreset?.status();
        if(status?.id!=='metaontoos')return unavailable;
        return {id:'metaontoos',managed:status.managed===true,ready:status.managed===true&&status.ready===true};
      }catch{return unavailable;}
    },
    async prepare(){await managed().refresh();},
    async apply(published) {
      const s=services();
      assertManagedTeamTools();
      if(published.flags.agentTeams)await ensureTeams();
      const ids=presetEntries(s.configEditor).map(entry=>entry.options.id);
      if(!ids.length)throw new Error('No Web agent presets are configured.');
      for(const id of ids) {
        const entry=presetEntries(s.configEditor).find(item=>item.options.id===id);
        if(!entry)throw new Error('Preset changed during reconciliation.');
        const expected=transformPreset(entry.options.config,published,policyModule);
        if(!isDeepStrictEqual(entry.options.config,expected))await s.configEditor.edit(entry,current=>transformPreset(current,published,policyModule));
      }
      // Derive after persisted rows reconcile: the native declaration inherits
      // Standard's complete raw composition and the same policy baseline.
      await managed().refresh();
      const log=await logValue(s);
      if(log.value.enabled!==published.flags.sessionLog)await s.settings.update(log.ns,{enabled:published.flags.sessionLog},log.revision);
    },
    async verify(published) {
      const s=services();
      assertManagedTeamTools();
      const entries=[...presetEntries(s.configEditor),...managed().entries()];
      if(!managed().matches()||!entries.length)return null;
      if(entries.some(entry=>!isDeepStrictEqual(entry.options.config,transformPreset(entry.options.config,published,policyModule))))return null;
      if((await logValue(s)).value.enabled!==published.flags.sessionLog)return null;
      const inventory=await s.agentPresets.compositionInventory();
      const expectedIds=entries.map(entry=>entry.options.config.id).sort(),actualIds=inventory.map(preset=>preset.id).sort();
      if(!isDeepStrictEqual(actualIds,expectedIds)||inventory.some(preset=>preset.broken||!preset.rows.some(row=>row.moduleName===policyModule&&row.enabled===true&&row.fiberState===2)))throw new Error('Preset activation failed.');
      // Catalog readback uses official leases, independently of the saved raw configuration.
      for(const preset of inventory) {
        const lease=await s.agentPresets.acquireScope(preset.id);
        try {
          const names=new Set(s.tools.schemas(lease.key).map(tool=>tool.name));
          const forbidden=[...!published.flags.plan?['exit_plan_mode']:[],...!published.flags.goal?['get_goal','create_goal','update_goal']:[],...!published.flags.subagents?['subagent','subagent_fork','workflow']:[],...!published.flags.webSearch?['web_search']:[],...!published.flags.webFetch?['web_fetch']:[],...!published.flags.shell?['bash','pwsh','terminal_open','terminal_send','terminal_read','terminal_signal','terminal_close','terminal_list']:[],...!published.flags.backgroundJobs?['job_output','job_list','job_kill','schedule_create','schedule_update','schedule_delete','schedule_list']:[]];
          if(forbidden.some(name=>names.has(name)))throw new Error('Preset tools did not consume the published mask.');
        } finally {await lease[Symbol.asyncDispose]();}
      }
      if(published.flags.agentTeams&&!ctx.get('agentTeams'))throw new Error('Team service is absent.');
      if(published.flags.agentTeams&&!ctx.get('clientModules')?.graph().entries.some(entry=>entry.id==='@deepseek-ai/dsh-experimental-client-ui-agent-team'))throw new Error('Official Team browser module is absent.');
      const {inspectPolicy}=await import(policyModule);
      if(ctx.get('agents')?.list().some(agent=>{const evidence=inspectPolicy(agent);return evidence?.version===published.version&&(evidence.teamError||evidence.visibilityError);}))throw new Error('An active Agent could not consume its current policy.');
      const mcpConfigured=s.configEditor.entries().some(entry=>entry.options.name==='@deepseek-ai/dsh-mcp-client'&&!entry.disabled);
      return {features:featureScopes(entries.map(entry=>entry.options.config),{mcpConfigured})};
    },
  };
}

export function registerDshRuntimeHost(ctx,{packageRoot,config,intervalMs=5000,publicOrigin}) {
  const adapter=createOfficialDshAdapter(ctx,{packageRoot});
  const controller=createDshReconciler({load:async()=>{
    if(!config)throw new Error('The trusted platform service is unavailable.');
    const response=await fetch(config.origin+'/api/internal/dsh/config',{headers:{Authorization:`Bearer ${config.token}`,Accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(5000)});
    if(!response.ok||!response.headers.get('content-type')?.includes('application/json'))throw new Error('Published configuration is unavailable.');
    const raw=await response.text();if(Buffer.byteLength(raw)>4096)throw new Error('Published configuration is invalid.');return JSON.parse(raw);
  },adapter});
  const handler=createDshRuntimeHandler({authorize:req=>ctx.connection.requestRejection(req),origin:publicOrigin??`http://127.0.0.1:${ctx.webServer.port}`,read:()=>({...controller.status(),metaontoosPreset:adapter.presetStatus()})});
  ctx.effect(()=>ctx.webServer.register({kind:'prefix',path,handler}));
  ctx.effect(()=>{
    // Starting outside Host activation avoids waiting for our own Loader fiber.
    // Bootstrap visibility from the existing Standard revision even when the
    // published service is temporarily unavailable. Policy refresh stays live.
    const refresh=()=>adapter.prepare().catch(()=>{}).then(()=>controller.refresh());
    const first=setTimeout(()=>void refresh(),0);
    const timer=setInterval(()=>void refresh(),intervalMs);timer.unref?.();
    return async()=>{clearTimeout(first);clearInterval(timer);await controller.stop();};
  },'metaontoos.dshRuntimeReconciler');
  return controller;
}
