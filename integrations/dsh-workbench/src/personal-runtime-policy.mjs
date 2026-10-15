const modelNamespaces=new Set(['llm-pi-ai','llm-deepseek']);
const preferenceNamespaces=new Set(['locale','ui-theme','ui-conversation','ui-settings-general']);
const namespaces=new Set([...modelNamespaces,...preferenceNamespaces]);
const forbidden=new Set(['__proto__','prototype','constructor']);
const presets=new Set(['standard','ptc','cordis','minimal']);
const ownPath=path=>typeof path==='string'&&!/[\\\0]/.test(path)&&!path.split('/').some(p=>p==='.'||p==='..')&&(path==='/workspace'||path.startsWith('/workspace/'));
const unary=new Set([
 'settings/describe','credentials/describe','credentials/set','credentials/unset',
 'llm/listProviders','llm/listConfigurableProviders','llm/discoverModels',
 'commands/list','permissionPresets/catalog','agentPresets/list',
 'session/list','session/search','session/create','session/selectModel','session/initializeDefaultModel','session/modelCatalog',
 'session/rename','session/fork','session/prompt','session/attachment','session/updateQueue','session/cancel','session/page','session/projections','session/canOpenWorkspacePath',
 'skills/list','fileReferences/list','fileUploads/upload','workspace/initializeDefault','workspace/create','workspace/rename','workspace/insertBefore',
 'workspace/insertSessionBefore','workspace/archiveSession','workspace/unarchiveSession','workspace/pinSession','workspace/unpinSession','$events/result',
]);
export const nativeStreams=new Set(['$events','session/control','session/follow','workspace/follow']);
export function permitNativeRpc(endpoint,payload){
 if(endpoint==='schedule/list'||endpoint==='schedule/catalog'){
  // Official reads of this account instance's tasks; no Agent activation or history.
  const args=payload?.args;
  if(!payload||typeof payload!=='object'||Array.isArray(payload)||Object.keys(payload).length!==1||!Object.hasOwn(payload,'args')||!args||typeof args!=='object'||Array.isArray(args))return false;
  if(endpoint==='schedule/catalog')return Object.keys(args).length===0;
  const request=args.request;
  return Object.keys(args).length===1&&Object.hasOwn(args,'request')&&!!request&&typeof request==='object'&&!Array.isArray(request)&&Object.keys(request).length===1&&Object.hasOwn(request,'sessionId')&&typeof request.sessionId==='string'&&request.sessionId.length>0;
 }
 if(endpoint==='session/create'){
  const request=payload?.args?.request;
  return !!request&&typeof request==='object'&&!Array.isArray(request)&&Object.keys(request).every(key=>['workspaceId','cwd','sessionId','agentPreset'].includes(key))&&(request.cwd===undefined||ownPath(request.cwd))&&(request.agentPreset===undefined||presets.has(request.agentPreset));
 }
 if(endpoint==='workspace/create'){
  const request=payload?.args?.request;return !!request&&Object.keys(request).length===1&&ownPath(request.path);
 }
 if(endpoint!=='settings/mutate')return unary.has(endpoint);
 const args=payload?.args;
 if(!args||!namespaces.has(args.ns)||!Array.isArray(args.ops)||!args.ops.length||args.ops.length>256)return false;
 return args.ops.every(op=>{
  if(!op||!['set','unset'].includes(op.op)||!Array.isArray(op.path)||!op.path.length||op.path.some(p=>typeof p!=='string'&&typeof p!=='number'||forbidden.has(String(p))))return false;
  if(args.ns==='llm-pi-ai')return op.path.length>=2&&op.path[0]==='providers'&&typeof op.path[1]==='string'&&/^[a-z][a-z0-9-]{0,99}$/.test(op.path[1]);
  if(args.ns==='llm-deepseek')return ['apiKeyEnv','baseURL','models'].includes(op.path[0]);
  return true;
 });
}
export function filterNativeSettings(envelope){
 if(envelope?.result?.ok&&Array.isArray(envelope.result.value?.namespaces))return {...envelope,result:{...envelope.result,value:{...envelope.result.value,namespaces:envelope.result.value.namespaces.filter(view=>namespaces.has(view.ns))}}};
 return envelope;
}

/** Runs before the official browser loader; an equality precondition, never owner selection. */
function browserAccountBoundary(account){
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
 const accountPath=path=>path.startsWith('/api/')||['/metaontoos-platform/ontology-api','/metaontoos-platform/shared-api','/metaontoos-platform/ai-api'].some(prefix=>path===prefix||path.startsWith(prefix+'/'));
 window.fetch=async function(input,init){
  const url=new URL(typeof input==='string'||input instanceof URL?input:input.url,window.location.href);
  let options=init;
  if(url.origin===window.location.origin&&accountPath(url.pathname)){
   const headers=new Headers(init?.headers??(input instanceof Request?input.headers:undefined));headers.set('X-MetaOntoOS-Account-Match',account);options={...init,headers};
  }
  if(url.origin===window.location.origin&&url.pathname==='/metaontoos-platform/auth/logout')clearAccount();
  const response=await originalFetch(input,options);
  if(url.origin===window.location.origin&&accountPath(url.pathname)&&[401,409].includes(response.status))response.clone().json().then(value=>{if(value.code==='ACCOUNT_CHANGED'||response.status===401)leave();}).catch(()=>{});
  return response;
 };
 window.WebSocket=class extends originalSocket{constructor(url,protocols){const target=new URL(url,window.location.href);if(target.pathname==='/api/remote.mux'&&target.host===window.location.host)target.searchParams.set('accountMatch',account);super(target.href,protocols);}};
 const check=async()=>{if(leaving)return;try{const response=await originalFetch('/metaontoos-platform/auth/session',{credentials:'same-origin',cache:'no-store'});if(!response.ok)return leave();const value=await response.json();if(value.user?.id!==account)leave();}catch{}};
 window.addEventListener('focus',check);window.setInterval(check,3000);
}
export function accountBootstrapScript(accountId){
 const account=JSON.stringify(accountId).replaceAll('<','\\u003c');
 return `(${browserAccountBoundary.toString()})(${account});`;
}
