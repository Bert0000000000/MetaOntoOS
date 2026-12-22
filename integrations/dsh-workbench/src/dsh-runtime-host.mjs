import {isDeepStrictEqual} from 'node:util';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {featureIds,policyId,validatePublishedConfig,transformPreset,featureScopes} from './dsh-runtime-config.mjs';
import {nativeTeamToolPackage} from './dsh-runtime-patch.mjs';
import {registerMetaOntoOSPreset} from './metaontoos-agent-preset.mjs';
import {visibleToolNames} from '../host/tool-inventory.mjs';

const path='/metaontoos-platform/dsh-runtime';
const versionPath='/metaontoos-platform/dsh-version';
const versionPackage='@deepseek-ai/dsh';
const versionRegistry='https://registry.npmjs.org/-/package/@deepseek-ai%2Fdsh/dist-tags';
const versionIntervalMinutes=360;
const versionPattern=/^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/;
const versionTags=new Set(['latest','next','alpha']);
const empty=()=>({status:'not-connected',publishedVersion:null,appliedVersion:null,checkedAt:null,appliedAt:null,scope:'new-sessions',message:'等待读取已发布配置。',flags:null,features:[]});

export function parseDshVersion(value) {
  if(typeof value!=='string')return null;
  const match=versionPattern.exec(value);
  if(!match)return null;
  return {major:Number(match[1]),minor:Number(match[2]),patch:Number(match[3]),prerelease:match[4]?match[4].split('.'):null};
}

function compareIdentifier(left,right) {
  if(left===right)return 0;
  const leftNumeric=/^\d+$/.test(left),rightNumeric=/^\d+$/.test(right);
  if(leftNumeric&&rightNumeric)return Number(left)-Number(right);
  if(leftNumeric)return -1;
  if(rightNumeric)return 1;
  return left<right?-1:1;
}

/** Official dsh versions use semver; compare prerelease identifiers without a new dependency. */
export function compareDshVersions(left,right) {
  const a=parseDshVersion(left),b=parseDshVersion(right);
  if(!a||!b)throw new Error('Invalid dsh version.');
  for(const key of ['major','minor','patch'])if(a[key]!==b[key])return a[key]-b[key];
  if(!a.prerelease&&!b.prerelease)return 0;
  if(!a.prerelease)return 1;
  if(!b.prerelease)return -1;
  for(let index=0;index<Math.max(a.prerelease.length,b.prerelease.length);index++){
    if(a.prerelease[index]===undefined)return -1;
    if(b.prerelease[index]===undefined)return 1;
    const result=compareIdentifier(a.prerelease[index],b.prerelease[index]);
    if(result)return result;
  }
  return 0;
}

export function dshVersionChannel(version) {
  if(/-alpha(?:\.|$)/i.test(version))return 'alpha';
  if(/-rc(?:\.|$)/i.test(version))return 'next';
  if(/-/.test(version))return 'next';
  return 'latest';
}

function recommendedVersion(current,tags) {
  const target=dshVersionChannel(current);
  const selected=tags[target]??tags.latest;
  if(!selected||!parseDshVersion(selected))return null;
  return {tag:Object.hasOwn(tags,target)?target:'latest',version:selected};
}

/** The installed package, not a copied release string, is the current runtime authority. */
export function readInstalledDshVersion(packageRoot) {
  const resolver=createRequire(resolve(packageRoot,'.local/package.json'));
  const packageFile=resolver.resolve(versionPackage+'/package.json');
  const value=JSON.parse(readFileSync(packageFile,'utf8'));
  if(value?.name!==versionPackage||!parseDshVersion(value.version))throw new Error('Installed dsh package version is invalid.');
  return {version:value.version,packageFile};
}

function persistedRecord(value) {
  if(!value||typeof value!=='object'||Array.isArray(value))return null;
  const current=typeof value.current==='string'&&value.current.trim()&&value.current.length<=100?value.current:null;
  const tag=/^[a-z][a-z0-9-]{0,31}$/;
  const official=Array.isArray(value.official)&&value.official.length<=10&&value.official.every(item=>item&&typeof item.tag==='string'&&tag.test(item.tag)&&parseDshVersion(item.version))?value.official.map(item=>({tag:item.tag,version:item.version})):[];
  const recommended=value.recommended===null?null:(value.recommended&&typeof value.recommended.tag==='string'&&tag.test(value.recommended.tag)&&parseDshVersion(value.recommended.version)?{tag:value.recommended.tag,version:value.recommended.version}:null);
  const status=['unchecked','checking','current','update-available','error'].includes(value.status)?value.status:'unchecked';
  const checkedAt=value.checkedAt===null||typeof value.checkedAt==='string'&&Number.isFinite(Date.parse(value.checkedAt))?value.checkedAt:null;
  const updateAvailable=typeof value.updateAvailable==='boolean'?value.updateAvailable:false;
  const message=typeof value.message==='string'&&value.message.length<=500?value.message:'尚未检查官方版本。';
  const error=value.error===null||typeof value.error==='string'&&value.error.length<=500?value.error:null;
  const auto=value.autoCheck;
  const autoCheck=auto&&typeof auto.enabled==='boolean'&&Number.isSafeInteger(auto.intervalMinutes)&&auto.intervalMinutes>=1&&auto.intervalMinutes<=10080&&(auto.nextCheckAt===null||typeof auto.nextCheckAt==='string'&&Number.isFinite(Date.parse(auto.nextCheckAt)))?{enabled:auto.enabled,intervalMinutes:auto.intervalMinutes,nextCheckAt:auto.nextCheckAt}:null;
  const updatedAt=typeof value.updatedAt==='string'&&Number.isFinite(Date.parse(value.updatedAt))?value.updatedAt:null;
  if(!current||!autoCheck||!updatedAt)return null;
  return {current,status,checkedAt,official,recommended,updateAvailable,message,error,autoCheck,updatedAt};
}

/**
 * One bounded official-version monitor. It only reads the public npm dist-tags
 * and never mutates the installed runtime; an upgrade remains a release action.
 * Operational results and settings are persisted through the trusted host store.
 */
export function createDshVersionChecker({packageRoot,fetchImpl=fetch,now=()=>new Date(),intervalMs=versionIntervalMinutes*60*1000,checkTimeoutMs=8000,currentVersion,loadPersisted,savePersisted}={}) {
  let current=typeof currentVersion==='string'&&currentVersion?currentVersion:'无法读取';
  if(currentVersion===undefined){
    try{current=readInstalledDshVersion(packageRoot).version;}catch{/* Reported as unreadable, never invented. */}
  }
  let state={current,packageName:versionPackage,registry:'npm',status:'unchecked',checkedAt:null,official:[],recommended:null,updateAvailable:false,message:'尚未检查官方版本。',error:null,autoCheck:{enabled:false,intervalMinutes:versionIntervalMinutes,nextCheckAt:null},updatedAt:null,persistence:savePersisted?'pending':'unavailable'};
  let pending=null,timer,started=false,starting=null,stopped=false,lastAttempt=null;
  const update=patch=>{if(stopped)return;state={...state,...patch,autoCheck:{...state.autoCheck,...patch.autoCheck}};};
  function schedule() {
    if(timer)clearInterval(timer);
    timer=undefined;
    if(stopped||!state.autoCheck.enabled)return;
    timer=setInterval(()=>void check(),intervalMs);
    timer.unref?.();
  }
  function nextCheckAt(at) {
    return state.autoCheck.enabled&&at?new Date(at.getTime()+intervalMs).toISOString():null;
  }
  function record(at=state.updatedAt??now().toISOString()) {
    return {current:state.current,status:state.status,checkedAt:state.checkedAt,official:structuredClone(state.official),recommended:structuredClone(state.recommended),updateAvailable:state.updateAvailable,message:state.message,error:state.error,autoCheck:structuredClone(state.autoCheck),updatedAt:at};
  }
  async function persist(value) {
    if(!savePersisted){update({persistence:'unavailable'});return false;}
    try{await savePersisted(value);update({persistence:'saved',updatedAt:value.updatedAt});return true;}
    catch{update({persistence:'failed'});return false;}
  }
  function reconciled(value) {
    const tags=Object.fromEntries(value.official.map(item=>[item.tag,item.version]));
    const recommended=value.official.length?recommendedVersion(current,tags):null;
    const updateAvailable=Boolean(recommended&&parseDshVersion(current)&&compareDshVersions(recommended.version,current)>0);
    const status=value.status==='error'?'error':value.official.length?(updateAvailable?'update-available':'current'):'unchecked';
    const message=value.status==='error'?value.message:updateAvailable?`官方 ${recommended.tag} 通道有更新版本 ${recommended.version}；当前为 ${current}。`:value.official.length?`当前 ${current} 已是同渠道最新版本。`:'尚未检查官方版本。';
    return {...value,current,recommended,updateAvailable,status,message};
  }
  async function readOfficialTags() {
    const response=await fetchImpl(versionRegistry,{headers:{Accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(checkTimeoutMs)});
    if(!response.ok)throw new Error('Official registry unavailable.');
    const value=await response.json();
    const order=['latest','next','alpha'];
    const official=Object.entries(value??{}).filter(([tag,version])=>versionTags.has(tag)&&parseDshVersion(version)).sort(([left],[right])=>order.indexOf(left)-order.indexOf(right)).map(([tag,version])=>({tag,version}));
    if(!official.length)throw new Error('Official registry response is invalid.');
    return official;
  }
  async function check() {
    if(stopped)return structuredClone(state);
    if(pending)return pending;
    update({status:'checking',error:null,message:'正在读取 npm 官方注册表…'});
    pending=(async()=>{
      const at=now();
      try{
        const official=await readOfficialTags();
        const recommended=recommendedVersion(current,Object.fromEntries(official.map(item=>[item.tag,item.version])));
        const updateAvailable=Boolean(recommended&&parseDshVersion(current)&&compareDshVersions(recommended.version,current)>0);
        lastAttempt=at;
        update({status:updateAvailable?'update-available':'current',checkedAt:at.toISOString(),official,recommended,updateAvailable,error:null,
          message:updateAvailable?`官方 ${recommended.tag} 通道有更新版本 ${recommended.version}；当前为 ${current}。`:`当前 ${current} 已是同渠道最新版本。`,
          autoCheck:{...state.autoCheck,nextCheckAt:nextCheckAt(at)}});
      }catch{
        lastAttempt=at;
        update({status:'error',checkedAt:at.toISOString(),error:'官方版本检查失败，请稍后重试；当前运行版本不受影响。',message:'未能确认官方最新版本。',autoCheck:{...state.autoCheck,nextCheckAt:nextCheckAt(at)}});
      }
      await persist(record(at.toISOString()));
      pending=null;
      return structuredClone(state);
    })();
    return pending;
  }
  async function start() {
    if(started)return structuredClone(state);
    if(starting)return starting;
    starting=(async()=>{
      let persisted=false;
      if(loadPersisted){
        try{
          const value=persistedRecord(await loadPersisted());
          if(value){update({...reconciled(value),persistence:'saved'});persisted=true;}
        }catch{update({persistence:'failed'});}
      }
      // Populate the shared record once even when periodic checks stay off.
      if(state.autoCheck.enabled||(loadPersisted&&!persisted)){const initial=setTimeout(()=>void check(),1000);initial.unref?.();}
      schedule();
      started=true;
      return structuredClone(state);
    })();
    try{return await starting;}finally{starting=null;}
  }
  return {
    async status({refresh=false}={}){if(!started)await start();if(refresh)await check();return structuredClone(state);},
    async setAutoCheck(enabled) {
      if(typeof enabled!=='boolean')throw new Error('Invalid auto-check setting.');
      if(!started)await start();
      if(!savePersisted)throw new Error('共享配置持久化不可用。');
      const at=now().toISOString(),value={...record(at),autoCheck:{...state.autoCheck,enabled,nextCheckAt:null}};
      try{await savePersisted(value);}
      catch{update({persistence:'failed'});throw new Error('自动检查设置未能保存到共享配置，请重试。');}
      lastAttempt=null;
      update({autoCheck:{...state.autoCheck,enabled,nextCheckAt:null},persistence:'saved',updatedAt:at});
      schedule();
      if(enabled)await check();
      return structuredClone(state);
    },
    start,
    stop(){stopped=true;if(timer)clearInterval(timer);timer=undefined;},
  };
}

export function createDshVersionHandler({authorize,origin,read,update,administration=true,bodyLimit=2048}) {
  return async(req,res)=>{
    const finish=(status,payload)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(payload));};
    const rejection=authorize(req);if(rejection!==undefined)return finish(rejection,{message:'需要当前工作台的操作员访问授权。'});
    let url;try{url=new URL(req.url??'','http://127.0.0.1');}catch{return finish(400,{message:'版本接口路径无效。'});}
    if(url.pathname!==versionPath)return finish(404,{message:'版本接口不存在。'});
    if(req.headers.origin&&req.headers.origin!==origin)return finish(403,{message:'仅允许当前工作台的同源访问。'});
    if(req.method==='GET'){
      if([...url.searchParams.keys()].some(key=>key!=='check')||url.searchParams.getAll('check').length>1||(url.searchParams.has('check')&&url.searchParams.get('check')!=='1'))return finish(400,{message:'版本检查参数无效。'});
      try{return finish(200,await read({refresh:url.searchParams.get('check')==='1'}));}
      catch{return finish(503,{message:'版本状态暂时不可用，请稍后重试。'});}
    }
    if(req.method!=='POST')return finish(405,{message:'版本接口仅支持读取或保存自动检查设置。'});
    if(!administration)return finish(403,{message:'仅平台管理员可以更改自动检查任务。'});
    if(String(req.headers['content-type']??'').split(';')[0].trim().toLowerCase()!=='application/json')return finish(415,{message:'请使用 JSON 提交版本设置。'});
    if(Number(req.headers['content-length'])>bodyLimit)return finish(413,{message:'版本设置超过允许大小。'});
    const chunks=[];let size=0;
    try{for await(const chunk of req){size+=chunk.length;if(size>bodyLimit)return finish(413,{message:'版本设置超过允许大小。'});chunks.push(chunk);}}
    catch{return finish(400,{message:'版本设置读取失败。'});}
    let value;try{value=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{return finish(422,{message:'版本设置格式无效。'});}
    if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(key=>key!=='autoCheck')||typeof value.autoCheck!=='boolean')return finish(422,{message:'版本设置格式无效。'});
    try{return finish(200,await update({autoCheck:value.autoCheck}));}
    catch{return finish(503,{message:'自动检查设置保存失败，请重试。'});}
  };
}

/** Trusted host adapter: the shared service owns durability; the browser never calls it directly. */
export function createDshVersionStore(config,{fetchImpl=fetch,timeoutMs=5000,origin}={}) {
  if(!config)return undefined;
  async function request(method,value) {
    const response=await fetchImpl(config.origin+'/api/internal/dsh/version',{method,headers:{Authorization:`Bearer ${config.token}`,Accept:'application/json',...(origin?{Origin:origin}:{}),...(value===undefined?{}:{'Content-Type':'application/json'})},body:value===undefined?undefined:JSON.stringify(value),redirect:'error',signal:AbortSignal.timeout(timeoutMs)});
    if(!response.ok||!response.headers.get('content-type')?.includes('application/json'))throw new Error('Version persistence is unavailable.');
    const raw=await response.text();if(Buffer.byteLength(raw)>64*1024)throw new Error('Version persistence response is invalid.');
    return JSON.parse(raw);
  }
  return {
    load:()=>request('GET'),
    async save(value){await request('POST',value);},
  };
}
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
    if(!ctx.get('agentTeams'))rows.push({id:'metaontoos-agent-team',name:moduleUrl('@deepseek-ai/dsh-agent-team')});
    const ui='@deepseek-ai/dsh-client-ui-agent-team';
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
          const names=new Set(visibleToolNames(s.tools,lease.key));
          const forbidden=[...!published.flags.plan?['exit_plan_mode']:[],...!published.flags.goal?['get_goal','create_goal','update_goal']:[],...!published.flags.subagents?['subagent','subagent_fork','workflow']:[],...!published.flags.webSearch?['web_search']:[],...!published.flags.webFetch?['web_fetch']:[],...!published.flags.shell?['bash','pwsh','terminal_open','terminal_send','terminal_read','terminal_signal','terminal_close','terminal_list']:[],...!published.flags.backgroundJobs?['job_output','job_list','job_kill','schedule_create','schedule_update','schedule_delete','schedule_list']:[]];
          if(forbidden.some(name=>names.has(name)))throw new Error('Preset tools did not consume the published mask.');
        } finally {await lease[Symbol.asyncDispose]();}
      }
      if(published.flags.agentTeams&&!ctx.get('agentTeams'))throw new Error('Team service is absent.');
      if(published.flags.agentTeams&&!ctx.get('clientModules')?.graph().entries.some(entry=>entry.id==='@deepseek-ai/dsh-client-ui-agent-team'))throw new Error('Official Team browser module is absent.');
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
  const store=createDshVersionStore(config,{origin:publicOrigin??`http://127.0.0.1:${ctx.webServer.port}`});
  const version=createDshVersionChecker({packageRoot,loadPersisted:store?.load,savePersisted:store?.save});
  void version.start();
  const versionHandler=createDshVersionHandler({
    authorize:req=>ctx.connection.requestRejection(req),
    origin:publicOrigin??`http://127.0.0.1:${ctx.webServer.port}`,
    read:options=>version.status(options),
    update:input=>version.setAutoCheck(input.autoCheck),
    administration:process.env.METAONTOOS_DSH_ADMINISTRATION!=='0',
  });
  ctx.effect(()=>ctx.webServer.register({kind:'exact',path:versionPath,handler:versionHandler}));
  ctx.effect(()=>ctx.webServer.register({kind:'prefix',path,handler}));
  ctx.effect(()=>()=>version.stop(),'metaontoos.dshVersionChecker');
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
