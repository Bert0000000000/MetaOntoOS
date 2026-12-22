/** Browser account preconditions and gateway routing share the same closed registry. */
export const personalBusinessApiPrefixes=Object.freeze([
 '/metaontoos-platform/ontology-api',
 '/metaontoos-platform/shared-api',
 '/metaontoos-platform/ai-api',
 '/metaontoos-platform/data-api',
 '/metaontoos-platform/semantic-data-api',
 '/metaontoos-platform/knowledge-api',
 '/metaontoos-platform/ontology-kernel-api',
 '/metaontoos-platform/application-api',
]);
const modelNamespaces=new Set(['llm-pi-ai','llm-deepseek']);
const preferenceNamespaces=new Set(['locale','ui-theme','ui-conversation','ui-settings-general']);
const namespaces=new Set([...modelNamespaces,...preferenceNamespaces]);
const administrationNamespaces=new Set(['agent-preset-registry','ui-settings','agent-loop','shell','subagent','subagent-model-selection','web-search-deepseek','cotTranslation']);
const adminMethods=new Set(['pluginManager/listBundles','pluginManager/listPlugins','pluginManager/listVersionExemptions','pluginManager/registries','pluginManager/inspect','pluginManager/installBundle','pluginManager/removeBundle','pluginManager/setBundleEnabled','pluginManager/setVersionExemption','pluginManager/cancelInstall','pluginManager/waitForInstall','pluginInventory/list','pluginRegistryProbe/fastest',
 'pluginMarket/listIndexes','pluginMarket/setIndexes','pluginMarket/search',
 'dynamicCordisRunner/getClientCode','dynamicCordisRunner/inventory','dynamicCordisRunner/invoke','dynamicCordisRunner/reportClientGuardFailure','dynamicCordisRunner/reportRenderFailure','dynamicCordisRunner/resolveInspectQuery','dynamicCordisRunner/resolveRequestRun','dynamicCordisRunner/runHostHalf','dynamicCordisRunner/settleUserRun','dynamicCordisRunner/stopFromPanel','dynamicCordisRunner/syncInspectManifest','dynamicCordisRunner/undefineFromPanel']);
// Official plugin-page switches address profile rows by their live entry id.
// Keep the bare management ids for native callers and existing saved settings.
const configurablePlugins=new Set(['agent-loop','shell','subagent','subagent-model-selection','web-search-deepseek',
 'include:agent-loop','include:subagent','include:subagent-model-selection-settings','include:web-search-deepseek']);
// Installed official bundles exposed by the plugin page. Core bundles and
// technical rows remain protected; removal of official bundles stays denied.
const configurableBundles=new Set([
 '@deepseek-ai/dsh-experimental-inspector-profile',
 '@deepseek-ai/dsh-experimental-voice-input-bundle',
 '@deepseek-ai/dsh-experimental-auto-review',
 '@deepseek-ai/dsh-experimental-cot-translation-bundle',
 '@deepseek-ai/dsh-experimental-badge-skill-bundle',
 '@deepseek-ai/dsh-experimental-ralph-bundle',
 '@deepseek-ai/dsh-experimental-session-titles-bundle',
 '@deepseek-ai/dsh-experimental-terminal-bundle',
 '@deepseek-ai/dsh-experimental-session-search',
 '@deepseek-ai/dsh-experimental-plugin-market-bundle',
 '@deepseek-ai/dsh-experimental-tool-worktree',
 '@deepseek-ai/dsh-subagent-claude-code',
 '@deepseek-ai/dsh-subagent-codex',
]);
const record=value=>!!value&&typeof value==='object'&&!Array.isArray(value);
const safeJson=(value,depth=0)=>depth<=32&&(Array.isArray(value)?value.every(v=>safeJson(v,depth+1)):record(value)?Object.entries(value).every(([key,v])=>!forbidden.has(key)&&safeJson(v,depth+1)):value===null||['string','number','boolean'].includes(typeof value));
const text=value=>typeof value==='string'&&value.length>0&&value.length<=1024&&!/[\\\r\n\0]/.test(value);
const namespaceAllowed=(ns,context)=>namespaces.has(ns)||context?.administration===true&&administrationNamespaces.has(ns);
const forbidden=new Set(['__proto__','prototype','constructor']);
const presets=new Set(['standard','ptc','minimal']);
const ownPath=path=>typeof path==='string'&&!/[\\\0]/.test(path)&&!path.split('/').some(p=>p==='.'||p==='..')&&(path==='/workspace'||path.startsWith('/workspace/'));
const pickerRoots=['/','/home','/home/dsh','/workspace'];
const pickerHidden=['/home/dsh/.dsh','/home/dsh/.agents','/home/dsh/.metaontoos'];
const pickerPath=path=>typeof path==='string'&&path.startsWith('/')&&!/[\\\0]/.test(path)&&!path.split('/').some(p=>p==='.'||p==='..')&&pickerRoots.some(root=>root==='/'?path==='/':path===root||path.startsWith(root+'/'))&&!pickerHidden.some(hidden=>path===hidden||path.startsWith(hidden+'/'));
const cotTranslationPackage='@deepseek-ai/dsh-experimental-client-ui-cot-translation';
const unary=new Set([
 'settings/describe','credentials/describe','credentials/set','credentials/unset',
 'llm/listProviders','llm/listConfigurableProviders','llm/discoverModels',
 'commands/list','permissionPresets/catalog','agentPresets/list',
 'session/list','session/search','session/create','session/selectModel','session/initializeDefaultModel','session/modelCatalog',
 // 0.2.3-alpha.2 served the catalog and default model from session/*; 0.3.0-rc.4
 // moved both equivalent owner operations to the settings controller. Keep the
 // legacy ids above for the pinned runtime and allow the two rc.4 replacements.
 'models/catalog','models/initializeDefaultModel',
 'session/rename','session/fork','session/prompt','session/attachment','session/updateQueue','session/cancel','session/page','session/projections','session/canOpenWorkspacePath',
 'skills/list','fileReferences/list','fileUploads/upload','workspace/initializeDefault','workspace/create','workspace/rename','workspace/insertBefore',
 'workspace/insertSessionBefore','workspace/archiveSession','workspace/unarchiveSession','workspace/pinSession','workspace/unpinSession','$events/result',
 // Read-only boot probes of the official web shell: the browser asks for the
 // remote-connection state and the configured model providers on every page
 // load. They describe the owner's own workspace, so refusing them only
 // produced 403 noise (GitHub #92 D1).
 'remoteConnection/status','web/listProviders',
]);
// speech/follow and job/list are opened by official client plugins whenever a
// conversation mounts. They carry no caller authority and must not retire the
// shared mux connection on every session switch.
// sessionStatus/follow is the host-side reading stream behind the session-status
// panel and its reminder acknowledgement. Its unary acknowledgement mark is
// validated below. Without the stream the official client logs
// "该会话流未获准访问" on every boot (GitHub #92 D1).
// The official web shell opens remoteAccess/follow and connectorAccounts/watch
// on every boot (confirmed live on the platform's pinned 0.2.3-alpha.2 runtime
// and in DSH 0.3.0-rc.4 client sources). They are read-only projections of the
// owner's own runtime: remoteAccess/follow delivers a per-peer baseline (never
// another peer's grant), and connectorAccounts/watch delivers credential-free
// account display/status views. Refusing them broke the remote-connection and
// connector-account UI;
// loginUrl/create/cancel/decidePairing and connectorAccounts/start/cancel remain
// denied below (loginUrl returns a reusable process launch credential).
// The official Device Hub plugin also opens deviceHub/presence on boot and
// reads deviceHub/list for its own device directory. Presence only holds this
// peer's connection presence and yields hostId/recognition; list is a
// credential-free owner read. The browser self-reports its own display fields
// (reportBrowserDetails) and active recognition evidence (reportRecognition)
// through the authenticated owner peer; those narrow self-only calls are
// accepted below. Cross-device requestLogout stays denied.
export const nativeStreams=new Set(['$events','session/control','session/follow','workspace/follow','speech/follow','job/list','sessionStatus/follow','remoteAccess/follow','connectorAccounts/watch','deviceHub/presence']);
export function permitNativeStream(endpoint,payload){
 if(endpoint==='deviceHub/presence')return record(payload)&&Object.keys(payload).length===1&&Object.hasOwn(payload,'args')&&record(payload.args)&&Object.keys(payload.args).length===0;
 return nativeStreams.has(endpoint);
}
export function permitNativeRpc(endpoint,payload,context){
 const administration=context?.administration===true,args=payload?.args;
 if(administration&&endpoint==='agentPresets/read')return record(args)&&Object.keys(args).length===1&&text(args.agentPreset);
 if(administration&&endpoint==='agentPresets/select')return record(args)&&Object.keys(args).length===2&&text(args.agentId)&&text(args.agentPreset);
 if(administration&&adminMethods.has(endpoint)){
  if(!record(args)||!safeJson(args)||JSON.stringify(args).length>256*1024)return false;
  if(endpoint==='pluginManager/setBundleEnabled')return Object.keys(args).length===2&&configurableBundles.has(args.name)&&typeof args.enabled==='boolean';
  if(['pluginManager/setBundleEnabled','pluginManager/removeBundle'].includes(endpoint)&&typeof args.name==='string'&&args.name.startsWith('@deepseek-ai/'))return false;
  return true;
 }
 if(administration&&endpoint==='pluginManager/setPluginEnabled')return record(args)&&Object.keys(args).every(k=>['id','enabled'].includes(k))&&configurablePlugins.has(args.id)&&typeof args.enabled==='boolean';
 if(endpoint==='settings/update'||endpoint==='settings/replace'){
  if(!administration||!record(args)||Object.keys(args).some(k=>!['ns','patch','section','expectedRevision'].includes(k))||!administrationNamespaces.has(args.ns)||args.expectedRevision!==undefined&&(!Number.isSafeInteger(args.expectedRevision)||args.expectedRevision<0))return false;
  const value=args[endpoint==='settings/update'?'patch':'section'];
  if(!record(value)||!Object.keys(value).length||!safeJson(value))return false;
  return args.ns!=='agent-preset-registry'||Object.keys(value).every(k=>k==='selectedDefault')&&text(value.selectedDefault);
 }
 if(endpoint==='schedule/list'||endpoint==='schedule/catalog'){
  // Official reads of this account instance's tasks; no Agent activation or history.
  const args=payload?.args;
  if(!payload||typeof payload!=='object'||Array.isArray(payload)||Object.keys(payload).length!==1||!Object.hasOwn(payload,'args')||!args||typeof args!=='object'||Array.isArray(args))return false;
  if(endpoint==='schedule/catalog')return Object.keys(args).length===0;
  const request=args.request;
  return Object.keys(args).length===1&&Object.hasOwn(args,'request')&&!!request&&typeof request==='object'&&!Array.isArray(request)&&Object.keys(request).length===1&&Object.hasOwn(request,'sessionId')&&typeof request.sessionId==='string'&&request.sessionId.length>0;
 }
 if(endpoint==='sessionStatus/mark'){
  // The official shell acknowledges its own completed turns. This only updates
  // owner reading metadata; it never writes model history or caller authority.
  if(!record(args)||Object.keys(args).length!==2||!text(args.sessionId)||!record(args.action)||!safeJson(args))return false;
  const action=args.action,keys=Object.keys(action);
  if(action.type==='unread')return keys.length===1;
  return ['read','acknowledge'].includes(action.type)&&keys.length===2&&Number.isSafeInteger(action.throughTurn)&&action.throughTurn>=0;
 }
 if(endpoint==='models/catalog'||endpoint==='models/initializeDefaultModel'){
  // 0.3.0-rc.4's settings controller exposes these two no-argument owner
  // operations in place of session/modelCatalog and
  // session/initializeDefaultModel. Forward only the exact official envelope.
  return record(payload)&&Object.keys(payload).length===1&&Object.hasOwn(payload,'args')&&record(args)&&Object.keys(args).length===0;
 }
 if(endpoint==='deviceHub/list'){
  // The official web shell reads its own device directory from this
  // no-argument owner operation. Accept only the exact official envelope;
  // deviceHub writes (browser details, recognition, logout) are never listed.
  return record(payload)&&Object.keys(payload).length===1&&Object.hasOwn(payload,'args')&&record(args)&&Object.keys(args).length===0;
 }
 if(endpoint==='deviceHub/reportBrowserDetails'){
  // The official client reports only display fields for its own active login.
  // The host additionally requires an interactive, currently present peer.
  if(!record(payload)||Object.keys(payload).length!==1||!Object.hasOwn(payload,'args')||!record(args)||Object.keys(args).length!==1||!Object.hasOwn(args,'details')||!record(args.details))return false;
 const details=args.details,keys=Object.keys(details);
  if(!keys.length||keys.some(key=>!['platform','platformVersion','model','browser','desktopModeIPad'].includes(key)))return false;
  if(['platform','platformVersion','model'].some(key=>details[key]!==undefined&&(typeof details[key]!=='string'||details[key].length>256)))return false;
  if(details.desktopModeIPad!==undefined&&typeof details.desktopModeIPad!=='boolean')return false;
  if(details.browser!==undefined){
   if(!record(details.browser))return false;
   const browserKeys=Object.keys(details.browser);
   if(!browserKeys.length||browserKeys.some(key=>!['name','version'].includes(key)))return false;
   if(['name','version'].some(key=>details.browser[key]!==undefined&&(typeof details.browser[key]!=='string'||details.browser[key].length>256)))return false;
  }
  return safeJson(details)&&JSON.stringify(details).length<=8*1024;
 }
 if(endpoint==='deviceHub/reportRecognition'){
  // Only the rc4 browser-profile verifier evidence is forwarded. The host
  // validates the key against its own recognition policy for this same peer.
  if(!record(payload)||Object.keys(payload).length!==1||!Object.hasOwn(payload,'args')||!record(args)||Object.keys(args).length!==2||!Object.hasOwn(args,'source')||!Object.hasOwn(args,'evidence'))return false;
  return args.source==='browser-profile'&&typeof args.evidence==='string'&&args.evidence.length>0&&args.evidence.length<=256;
 }
 if(endpoint==='remoteConnection/pairingRequests'){
  // The official shell calls this owner-only read when the remote-connection
  // settings pane opens (confirmed live and in DSH 0.3.0-rc.4 sources). It
  // returns pending pairing codes, never their collection credentials; this
  // gateway never forwards decidePairing. Accept only the exact official
  // argument shape so no caller-supplied field reaches the native runtime.
  return administration&&record(payload)&&Object.keys(payload).length===1&&Object.hasOwn(payload,'args')&&record(args)&&Object.keys(args).length===0;
 }
 if(endpoint==='session/create'){
  const request=payload?.args?.request;
  return !!request&&typeof request==='object'&&!Array.isArray(request)&&Object.keys(request).every(key=>['workspaceId','cwd','sessionId','agentPreset'].includes(key))&&(request.cwd===undefined||ownPath(request.cwd))&&(request.agentPreset===undefined||presets.has(request.agentPreset)||administration&&text(request.agentPreset));
 }
 if(endpoint==='workspace/create'){
  const request=payload?.args?.request;return !!request&&Object.keys(request).length===1&&ownPath(request.path);
 }
 if(endpoint==='directoryPicker/list'){
  return record(args)&&Object.keys(args).every(key=>key==='path')&&(args.path===undefined||pickerPath(args.path));
 }
 if(endpoint==='directoryPicker/createDirectory'){
  if(!record(args)||Object.keys(args).some(key=>!['path','name'].includes(key)))return false;
  if(typeof args.path!=='string'||!ownPath(args.path))return false;
  return typeof args.name==='string'&&args.name.trim().length>0&&args.name.length<=255&&args.name!=='.'&&args.name!=='..'&&!/[\\/\0]/.test(args.name);
 }
 if(['$mount','cotTranslation/limits','cotTranslation/translate'].includes(endpoint)&&!administration)return false;
 if(endpoint==='$mount'){
  // Only the official cot-translation client contribution may mount a Remote.
  if(!record(args)||args.package!==cotTranslationPackage||!Array.isArray(args.descriptors)||args.descriptors.length!==2)return false;
  return args.descriptors.every(row=>record(row)&&row.service==='cotTranslation'&&row.namespace==='cotTranslation'&&['limits','translate'].includes(row.method));
 }
 if(endpoint==='cotTranslation/limits')return record(args)&&Object.keys(args).length===0;
 if(endpoint==='cotTranslation/translate'){
  if(!record(args)||Object.keys(args).some(key=>!['provider','targetLanguage','text','sessionId'].includes(key)))return false;
  if(typeof args.provider!=='string'||!args.provider||args.provider.length>32||typeof args.targetLanguage!=='string'||!args.targetLanguage||args.targetLanguage.length>32||typeof args.text!=='string'||!args.text||args.text.length>20000)return false;
  if(args.sessionId!==undefined&&(typeof args.sessionId!=='string'||!args.sessionId||args.sessionId.length>256))return false;
  return safeJson(args);
 }
 if(endpoint!=='settings/mutate')return unary.has(endpoint);
 if(!args||!namespaceAllowed(args.ns,context)||!Array.isArray(args.ops)||!args.ops.length||args.ops.length>256)return false;
 return args.ops.every(op=>{
  if(!op||!['set','unset'].includes(op.op)||!Array.isArray(op.path)||!op.path.length||op.path.some(p=>typeof p!=='string'&&typeof p!=='number'||forbidden.has(String(p))))return false;
  if(args.ns==='llm-pi-ai')return op.path.length>=2&&op.path[0]==='providers'&&typeof op.path[1]==='string'&&/^[a-z][a-z0-9-]{0,99}$/.test(op.path[1]);
  if(args.ns==='llm-deepseek')return ['apiKeyEnv','baseURL','models'].includes(op.path[0]);
  if(args.ns==='agent-preset-registry')return op.op==='set'&&op.path.length===1&&op.path[0]==='selectedDefault'&&text(op.value);
  if(Object.hasOwn(op,'value')&&!safeJson(op.value))return false;
  return true;
 });
}
export function filterNativeSettings(envelope,context){
 if(envelope?.result?.ok&&Array.isArray(envelope.result.value?.namespaces))return {...envelope,result:{...envelope.result,value:{...envelope.result.value,namespaces:envelope.result.value.namespaces.filter(view=>namespaceAllowed(view.ns,context))}}};
 return envelope;
}

/** Runs before the official browser loader; an equality precondition, never owner selection. */
function browserAccountBoundary(account,businessApiPrefixes){
 const originalFetch=window.fetch.bind(window),originalSocket=window.WebSocket;
 const prefix='metaontoos.account.'+account+'.';
 const rawStores=[window.localStorage,window.sessionStorage];
 function clearAccount(){for(const store of rawStores){try{for(let i=store.length-1;i>=0;i--){const key=store.key(i);if(key?.startsWith(prefix))store.removeItem(key);}}catch{}}}
 function storageView(store){return new Proxy(store,{get(target,key){
  if(key==='getItem')return name=>target.getItem(prefix+name);
  if(key==='setItem')return(name,value)=>target.setItem(prefix+name,value);
  if(key==='removeItem')return name=>target.removeItem(prefix+name);
  if(key==='clear')return()=>{for(let i=target.length-1;i>=0;i--){const name=target.key(i);if(name?.startsWith(prefix))target.removeItem(name);}};
  if(key==='key')return index=>Array.from({length:target.length},(_,i)=>target.key(i)).filter(name=>name?.startsWith(prefix))[index]?.slice(prefix.length)??null;
  if(key==='length')return Array.from({length:target.length},(_,i)=>target.key(i)).filter(name=>name?.startsWith(prefix)).length;
  const value=Reflect.get(target,key,target);return typeof value==='function'?value.bind(target):value;
 }});}
 try{Object.defineProperty(window,'localStorage',{value:storageView(rawStores[0]),configurable:true});Object.defineProperty(window,'sessionStorage',{value:storageView(rawStores[1]),configurable:true});}catch{clearAccount();}
 let leaving=false;
 const leave=()=>{if(leaving)return;leaving=true;clearAccount();window.location.reload();};
 const accountPath=path=>path.startsWith('/api/')||businessApiPrefixes.some(prefix=>path===prefix||path.startsWith(prefix+'/'));
 window.fetch=async function(input,init){
  const url=new URL(typeof input==='string'||input instanceof URL?input:input.url,window.location.href);
  let options=init;
  if(url.origin===window.location.origin&&accountPath(url.pathname)){
   const headers=new Headers(init?.headers??(input instanceof Request?input.headers:undefined));headers.set('X-MetaOntoOS-Account-Match',account);options={...init,headers};
  }
  if(url.origin===window.location.origin&&url.pathname==='/metaontoos-platform/auth/logout')clearAccount();
  const response=await originalFetch(input,options);
  if(url.origin===window.location.origin&&accountPath(url.pathname)&&[401,409].includes(response.status))response.clone().json().then(value=>{if(['ACCOUNT_CHANGED','ACTIVATION_CHANGED'].includes(value.code)||response.status===401)leave();}).catch(()=>{});
  return response;
 };
 // The official upload client otherwise runs its Blob upload in a Worker realm,
 // which cannot see this boundary and therefore never sends the account header.
 globalThis.__DSH_FILE_UPLOAD__={fetch:(input,init)=>window.fetch(input,init)};
 window.WebSocket=class extends originalSocket{constructor(url,protocols){const target=new URL(url,window.location.href);if(target.pathname==='/api/remote.mux'&&target.host===window.location.host)target.searchParams.set('accountMatch',account);super(target.href,protocols);}};
 const check=async()=>{if(leaving)return;try{const response=await originalFetch('/metaontoos-platform/auth/session',{credentials:'same-origin',cache:'no-store'});if(!response.ok)return leave();const value=await response.json();if(value.user?.id!==account||!Number.isFinite(Date.parse(value.expiresAt))||Date.parse(value.expiresAt)<=Date.now())leave();}catch{}};
 window.addEventListener('focus',check);window.setInterval(check,3000);
}
export function accountBootstrapScript(accountId){
 const account=JSON.stringify(accountId).replaceAll('<','\\u003c');
 return `(${browserAccountBoundary.toString()})(${account},${JSON.stringify(personalBusinessApiPrefixes)});`;
}
