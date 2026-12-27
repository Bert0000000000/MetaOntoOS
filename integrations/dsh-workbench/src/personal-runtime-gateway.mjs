import http from 'node:http';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {timingSafeEqual,createHash} from 'node:crypto';
import {Transform} from 'node:stream';
import {createWebsiteHandler,acceptsHtml} from './website-host.mjs';
import {createAccountAuthHandler,workbenchReturnCookieHeader,workbenchReturnCleanup,withWorkbenchReturn} from './account-auth-host.mjs';
import {createOntologyApiHandler,sessionCookieHeader} from './ontology-api-host.mjs';
import {createSharedApiHandler} from './shared-api-host.mjs';
import {createAiApiHandler} from './ai-api-host.mjs';
import {createDataApiHandler} from './data-api-host.mjs';
import {createSemanticApiHandler} from './semantic-api-host.mjs';
import {createKnowledgeApiHandler} from './knowledge-api-host.mjs';
import {createApplicationApiHandler,applicationApiPrefix} from './application-api-host.mjs';
import {permitNativeRpc,permitNativeStream,filterNativeSettings,accountBootstrapScript,personalBusinessApiPrefixes} from './personal-runtime-policy.mjs';
import {boundFeatureForBundle,boundFeatureForPlugin,overlayBundleEnvelope,overlayPluginEnvelope,boundChangeEnvelope} from './dsh-native-sync.mjs';
import recognitionPolicy from '../../../frontend/packages/workbench/src/contracts/recognition-policy.json' with {type:'json'};
import {applySecurityHeaders,securityResponseHeaders} from './security-headers.mjs';
import {panelForWorkbenchPath,aiAreaForWorkbenchPath,canonicalWorkbenchEntryTarget} from './workbench-deep-link.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
const {WebSocket,WebSocketServer}=createRequire(resolve(root,'.local/package.json'))('ws');
const fail=(status,code='PERSONAL_RUNTIME_UNAVAILABLE')=>Object.assign(new Error('Personal runtime request rejected.'),{status,code});
// A browser navigation under /workbench without a file extension is a client
// route (GitHub #92 A09): the SPA owns it, every asset keeps its own 404.
const workbenchRoute=path=>path!=='/workbench/'&&path.startsWith('/workbench/')&&!path.slice(path.lastIndexOf('/')+1).includes('.');
const sessionExpiredLocation='/login?reason=session-expired';
// A status code alone is not an instruction. Every rejection tells the operator
// what happened and what they can still do; internal codes stay in the response
// body and never become the user-facing sentence (GitHub #92 D4).
const personalFailureMessage=(status,code)=>{
 if(code==='ACCOUNT_CHANGED')return '账号已切换，请重新加载个人工作台。';
 if(status===401)return '登录状态已过期，请重新登录后继续。';
 if(status===403)return '当前账号没有执行此操作的权限；如确需该能力，请联系管理员调整授权。';
 if(status===405)return '这个操作没有在此工作台开放；请在数据中心完成，或联系管理员开启对应能力。';
 if(status===404)return '此工作台还没有提供该功能，请从左侧导航进入已开放的功能。';
 if([400,413,415,422].includes(status))return '请求内容不完整或格式不正确，请检查后重试；当前输入仍保留。';
 return '个人运行环境暂时不可用，稍后重试即可；当前输入仍保留。';
};
const json=(res,status,value)=>{if(res.destroyed||res.writableEnded)return;res.writeHead(status,securityResponseHeaders({'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}));res.end(JSON.stringify(value));};
async function body(req,limit){if(Number(req.headers['content-length'])>limit)throw fail(413);const chunks=[];let bytes=0;for await(const chunk of req){bytes+=chunk.length;if(bytes>limit)throw fail(413);chunks.push(chunk);}return Buffer.concat(chunks);}
const sha=value=>createHash('sha256').update(value).digest();
export const personalInferenceToken=capability=>createHash('sha256').update('metaontoos-personal-inference:v1\0'+capability).digest('hex');

/** One account-bound route for native HTTP, RPC, streamed uploads and mux upgrades. */
export async function createPersonalGateway({config,origin,workspaceId,websiteRoot,pool,broker,recheckMs=2500,inferenceToken,update}){
 const canonical=new URL(origin),channels=new Map(),mutating=new Set();let closed=false,rechecking=false;
 let flagsCache;
 const wss=new WebSocketServer({noServer:true,maxPayload:32*1024*1024});
 const track=(cookie,owner,abort)=>{let values=channels.get(cookie);if(!values){values=new Set();channels.set(cookie,values);}const item={accountId:owner.accountId,owner,abort};values.add(item);return()=>{values.delete(item);if(!values.size&&channels.get(cookie)===values)channels.delete(cookie);};};
 const drop=cookie=>{const values=channels.get(cookie);channels.delete(cookie);for(const item of values??[])item.abort();};
 const revokeOwner=accountId=>{for(const [cookie,values]of channels)if([...values].some(v=>v.accountId===accountId))drop(cookie);};
 const revokeActivation=owner=>{for(const [cookie,values]of channels){for(const item of [...values])if(item.accountId===owner.accountId&&item.owner.capability===owner.capability){values.delete(item);item.abort();}if(!values.size&&channels.get(cookie)===values)channels.delete(cookie);}};
 function requestTarget(req){
  const raw=req.url;
  if(typeof raw!=='string'||!raw.startsWith('/')||raw.startsWith('//')||/[\\\u0000-\u0020\u007f#]/.test(raw))throw fail(400,'INVALID_REQUEST_TARGET');
  const path=raw.split('?')[0];let decoded;
  try{decoded=decodeURIComponent(path);}catch{throw fail(400,'INVALID_REQUEST_TARGET');}
  if(/%2f|%5c/i.test(path)||decoded.startsWith('//')||/[\\\u0000-\u001f\u007f]/.test(decoded)||decoded.split('/').some(part=>part==='.'||part==='..'))throw fail(400,'INVALID_REQUEST_TARGET');
  const target=new URL(raw,canonical.origin);
  if(target.origin!==canonical.origin||target.pathname!==path)throw fail(400,'INVALID_REQUEST_TARGET');
  return target;
 }
 function trust(req){
  const hosts=new Set([canonical.host,`localhost:${canonical.port}`]);
  if(!hosts.has(req.headers.host))throw fail(403,'UNTRUSTED_ORIGIN');
  if(req.headers['sec-fetch-site']==='cross-site')throw fail(403,'UNTRUSTED_ORIGIN');
  if(req.headers.origin&&req.headers.origin!==canonical.protocol+'//'+req.headers.host)throw fail(403,'UNTRUSTED_ORIGIN');
  if(req.headers.origin)req.headers.origin=origin;
  if(Object.keys(req.headers).some(k=>/^(?:x-(?:user|workspace|operator|principal|tenant|role)(?:-|$)|x-forwarded-|forwarded$)/i.test(k)))throw fail(400,'CALLER_IDENTITY_FORBIDDEN');
 }
 const website=await createWebsiteHandler({root:websiteRoot,authorize:()=>undefined});
 const auth=createAccountAuthHandler({config,authorize:()=>undefined,origin,authenticatedUrl:()=>origin+'/workbench',personalRuntime:true});
 const ontology=createOntologyApiHandler({config,authorize:()=>undefined,origin});
 const shared=createSharedApiHandler({config,authorize:()=>undefined,origin});
 const ai=createAiApiHandler({config,authorize:()=>undefined,origin});
 const data=createDataApiHandler({config,authorize:()=>undefined,origin});
 const semantic=createSemanticApiHandler({config,authorize:()=>undefined,origin});
 const knowledge=createKnowledgeApiHandler({config,authorize:()=>undefined,origin});
 const application=createApplicationApiHandler({config,authorize:()=>undefined,origin});
 const businessHandlers=new Map([
  ['/metaontoos-platform/ontology-api',ontology],
  ['/metaontoos-platform/shared-api',shared],
  ['/metaontoos-platform/ai-api',ai],
  ['/metaontoos-platform/data-api',data],
  ['/metaontoos-platform/semantic-data-api',semantic],
  ['/metaontoos-platform/knowledge-api',knowledge],
  ['/metaontoos-platform/ontology-kernel-api',semantic],
  [applicationApiPrefix,application],
 ]);
 if(businessHandlers.size!==personalBusinessApiPrefixes.length||personalBusinessApiPrefixes.some(prefix=>!businessHandlers.has(prefix)))throw new Error('Personal business route registry and browser account boundary must match.');
 const redirect=(res,location,cookies=[])=>{res.writeHead(303,securityResponseHeaders({'Location':location,'Cache-Control':'no-store','Referrer-Policy':'no-referrer',...(cookies.length?{'Set-Cookie':cookies}:{})}));res.end();};
 const rememberWorkbenchEntry=(req,res,value)=>{
  const target=canonicalWorkbenchEntryTarget(value);
  const cookie=target?workbenchReturnCookieHeader(origin,target):null;
  if(!cookie)return;
  const existing=res.getHeader('Set-Cookie'),previous=Array.isArray(existing)?existing:existing===undefined?[]:[String(existing)];
  res.setHeader('Set-Cookie',[...previous,cookie]);
 };
 async function binding(req,matchRequired=false){
  const cookie=sessionCookieHeader(req);if(!cookie||mutating.has(cookie))throw fail(401,'UNAUTHORIZED');
  const binding=await broker.resolve(cookie);
  if(mutating.has(cookie))throw fail(401,'UNAUTHORIZED');
  if(matchRequired&&req.headers['x-metaontoos-account-match']!==binding.owner.accountId)throw fail(409,'ACCOUNT_CHANGED');
  return {...binding,cookie};
 }
 async function fresh(binding,{verify=true}={}){
  const current=verify?await broker.resolve(binding.cookie):broker.current(binding.cookie);
  if(mutating.has(binding.cookie)||current.owner.accountId!==binding.owner.accountId)throw fail(409,'ACCOUNT_CHANGED');
  if(current.owner.capability!==binding.owner.capability){
   await pool.stop?.(binding.owner);revokeActivation(binding.owner);throw fail(409,'ACTIVATION_CHANGED');
  }
  return current;
 }
 async function brokerJson(current,path,{method='GET',body,timeoutMs=4000,maxBytes=256*1024}={}){
  // config.origin is the backend API, not the private per-activation broker.
  // Its host transport credential must never be forwarded to native plugins.
  const response=await fetch(config.origin+path,{method,headers:{Authorization:`Bearer ${config.token}`,Cookie:current.cookie,Origin:origin,Accept:'application/json',...(body===undefined?{}:{'Content-Type':'application/json'})},body,redirect:'error',signal:AbortSignal.timeout(timeoutMs)});
  const text=await response.text();
  if(Buffer.byteLength(text)>maxBytes)throw fail(502);
  let value;try{value=JSON.parse(text);}catch{throw fail(502);}
  return {status:response.status,value};
 }
 async function publishedFlags(current){
  if(flagsCache&&Date.now()-flagsCache.at<2000)return flagsCache.flags;
  const result=await brokerJson(current,'/api/internal/dsh/config');
  if(result.status!==200||!result.value?.flags||typeof result.value.flags!=='object')throw fail(503);
  flagsCache={at:Date.now(),flags:result.value.flags};
  return flagsCache.flags;
 }
 async function proxy(req,res,runtime,binding,{bytes,filterSettings=false,privateAuthorization,timeoutMs=120000,jsonTransform}={}){
  // The caller already resolved this binding for the current request. Native
  // stream traffic uses the local grant/capability check between periodic
  // backend rechecks, so a burst of session RPCs cannot create a lock convoy.
  await fresh(binding,{verify:false});
  const target=requestTarget(req),selected=new URL(runtime.origin),destination=new URL(selected.origin);
  destination.pathname=target.pathname==='/workbench'?'/':target.pathname;destination.search=target.search;
  if(destination.origin!==selected.origin)throw fail(400,'INVALID_REQUEST_TARGET');
  const headers={Host:runtime.authority,Cookie:runtime.cookie+'; '+binding.cookie,'Accept-Encoding':'identity'};
  if(privateAuthorization)headers.Authorization=privateAuthorization;
  for(const name of ['accept','content-type','range','if-none-match','if-modified-since','user-agent'])if(req.headers[name])headers[name]=req.headers[name];
  if(req.headers.origin)headers.Origin=origin;
  if(bytes!==undefined)headers['Content-Length']=String(bytes.length);
  // A loopback origin may be reassigned to a new container activation. Shared
  // keepalive sockets carry the previous activation's lifetime, not its owner.
  const upstream=http.request(destination,{method:req.method,headers,agent:false});
  const clean=track(binding.cookie,binding.owner,()=>{upstream.destroy();if(!res.writableEnded)res.destroy();});
  const abort=()=>upstream.destroy();req.once('aborted',abort);res.once('close',abort);res.once('finish',clean);res.once('close',clean);
  upstream.setTimeout(timeoutMs,()=>upstream.destroy());
  upstream.once('error',()=>{pool.invalidate?.(binding.owner);clean();req.off('aborted',abort);if(!res.headersSent)json(res,503,{code:'PERSONAL_RUNTIME_UNAVAILABLE',message:'个人运行环境暂时不可用，稍后重试即可；当前输入仍保留。'});else res.destroy();});
  upstream.once('response',async response=>{
   try{
    const outgoing=securityResponseHeaders({...response.headers,'cache-control':'no-store','referrer-policy':'no-referrer'});
    for(const name of ['set-cookie','connection','transfer-encoding','content-length','server'])delete outgoing[name];
    if(outgoing.location){const target=new URL(outgoing.location,origin);if(target.searchParams.has('token')||target.origin!==origin)throw fail(502);outgoing.location=target.pathname+target.search+target.hash;}
    if(jsonTransform){
     const chunks=[];let size=0;for await(const part of response){size+=part.length;if(size>2*1024*1024)throw fail(502);chunks.push(part);}
     const result=await jsonTransform(JSON.parse(Buffer.concat(chunks).toString('utf8')));
     clean();await fresh(binding,{verify:false});
     if(!res.destroyed){res.writeHead(response.statusCode??502,outgoing);res.end(JSON.stringify(result));}
    }else if(String(response.headers['content-type']).includes('text/html')||filterSettings){
     const chunks=[];let size=0;for await(const part of response){size+=part.length;if(size>8*1024*1024)throw fail(502);chunks.push(part);}let result=Buffer.concat(chunks).toString('utf8');
     clean();await fresh(binding,{verify:false});
     if(filterSettings)result=JSON.stringify(filterNativeSettings(JSON.parse(result),binding.owner));
     else{const script='<base href="/"><script>'+accountBootstrapScript(binding.owner.accountId)+'</script>';result=result.includes('<head>')?result.replace('<head>','<head>'+script):script+result;}
     if(!res.destroyed){res.writeHead(response.statusCode??502,outgoing);res.end(result);}
    }else{await fresh(binding,{verify:false});res.writeHead(response.statusCode??502,outgoing);response.pipe(res);}
   }catch(error){response.destroy();if(!res.headersSent)json(res,error.status??502,{code:error.code??'PERSONAL_RUNTIME_UNAVAILABLE',message:'个人运行环境响应无效。'});else res.destroy();}
   finally{req.off('aborted',abort);}
  });
  if(bytes!==undefined)upstream.end(bytes);
  else if(['GET','HEAD'].includes(req.method))upstream.end();
  else{let size=0;const limiter=new Transform({transform(chunk,encoding,done){size+=chunk.length;done(size>24*1024*1024?fail(413):null,chunk);}});limiter.once('error',()=>{upstream.destroy();json(res,413,{code:'UPLOAD_LIMIT',message:'附件超过大小限制。'});});req.pipe(limiter).pipe(upstream);}
 }
 async function handler(req,res){
  applySecurityHeaders(res);
  let url,path;
  try{
   if(closed)throw fail(503);trust(req);
   url=requestTarget(req);path=url.pathname;
   if(url.searchParams.has('token'))throw fail(400,'NATIVE_TOKEN_FORBIDDEN');
   if(path==='/website/ai-settings'||path==='/website/ai-settings/')return redirect(res,'/workbench');
   if(['/', '/login', '/login/'].includes(path)||path==='/website'||path.startsWith('/website/'))return website(req,res);
   if(path==='/metaontoos-platform/config'){
    if(!['GET','HEAD'].includes(req.method))throw fail(405);return json(res,200,{authMode:'account',allowPreview:false,supabaseUrl:null,supabasePublishableKey:null,personalRuntime:true});
   }
   if(path==='/metaontoos-platform/brand'){
    if(!['GET','HEAD'].includes(req.method))throw fail(405);
    const current=await binding(req);
    const result=await brokerJson(current,'/api/internal/dsh/brand',{maxBytes:2*1024*1024});
    if(result.status!==200)throw fail(result.status===503?503:502,result.value?.code??'BRAND_UNAVAILABLE');
    return json(res,200,result.value);
   }
   if(path==='/metaontoos-platform/auth/enter'){
    if(req.method!=='POST'||req.headers.origin!==origin||String(req.headers['content-type']).split(';')[0]!=='application/x-www-form-urlencoded'||(await body(req,1)).length)throw fail(403);
    await binding(req);
    return redirect(res,withWorkbenchReturn(origin+'/workbench',req,origin).slice(origin.length),workbenchReturnCleanup(req,origin));
   }
   if(path.startsWith('/metaontoos-platform/auth/')){
    // A browser navigation to /logout must also suspend this session's channels,
    // otherwise the page would keep streaming with a cookie it just revoked.
    const action=path.split('/').at(-1),mutation=['login','logout','initialize'].includes(action)&&(req.method==='POST'||action==='logout'&&req.method==='GET');const cookie=sessionCookieHeader(req);
    if(mutation&&cookie){mutating.add(cookie);drop(cookie);await broker.suspend(cookie);}
    try{return await auth(req,res);}finally{if(mutation&&cookie){mutating.delete(cookie);broker.resume(cookie);}}
   }
   if(path==='/metaontoos-platform/dsh-update'){
    const current=await binding(req);
    if(current.identity?.capabilities?.dshAdmin!==true)throw fail(403,'ADMIN_REQUIRED');
    if(!update)throw fail(503,'UPDATE_UNAVAILABLE');
    if(req.method==='GET'){
     if([...url.searchParams.keys()].some(key=>key!=='version')||url.searchParams.getAll('version').length!==1)throw fail(400,'INVALID_VERSION');
     try{return json(res,200,await update.status(url.searchParams.get('version')));}
     catch(error){return json(res,error.status??503,{code:error.code??'UPDATE_STATUS_FAILED',message:error.message??'更新状态不可用。'});}
    }
    if(req.method!=='POST')throw fail(405);
    const bytes=await body(req,1024);let input;try{input=JSON.parse(bytes.toString('utf8'));}catch{throw fail(422,'INVALID_UPDATE');}
    if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(key=>key!=='version')||typeof input.version!=='string')throw fail(422,'INVALID_UPDATE');
    try{
     const result=await update.apply(current.owner,input.version);
     revokeOwner(current.owner.accountId);
     return json(res,200,result);
    }catch(error){return json(res,error.status??503,{code:error.code??'UPDATE_FAILED',message:error.message??'运行时更新失败，已尝试保留当前环境。'});}
   }
   for(const [prefix,handler]of businessHandlers)if(path===prefix||path.startsWith(prefix+'/')){
    const current=await binding(req,true);
    // This equality precondition is consumed only after the broker validates it.
    // Domain handlers still reject every caller-supplied identity/authority header.
    delete req.headers['x-metaontoos-account-match'];
    // Preserve each business handler's body/response limits and backend authorization.
    // Logout/suspension aborts its original request before an incomplete body can dispatch.
    const clean=track(current.cookie,current.owner,()=>{req.destroy();if(!res.writableEnded)res.destroy();});
    res.once('finish',clean);res.once('close',clean);
    try{return await handler(req,res);}finally{clean();res.off('finish',clean);res.off('close',clean);}
   }
   if(path.startsWith('/metaontoos-platform/personal-ai-api'))return json(res,410,{message:'请打开个人配置中的官方模型页面。'});
   if(path==='/metaontoos-platform/recognition-inference'){
    const supplied=String(req.headers.authorization||'').replace(/^Bearer /,'');if(!inferenceToken||!timingSafeEqual(sha(supplied),sha(inferenceToken)))throw fail(401);
    const current=await binding(req,true),runtime=await pool.ensure(current.owner);const bytes=await body(req,4*1024*1024);
    return await proxy(req,res,runtime,current,{bytes,privateAuthorization:'Bearer '+personalInferenceToken(current.owner.capability),timeoutMs:recognitionPolicy.analysisTimeoutMs+15000});
   }
   if(path==='/metaontoos-platform/dsh-runtime'||path==='/metaontoos-platform/dsh-version'){
    // The runtime status host is installed by the official dsh host, not by the
    // business API bridge. Forward it to the owner's runtime instead of treating
    // it as an unknown platform prefix (#92 UI-03).
    // The official settings page fetches this endpoint with the session cookie
    // and no account-match header. The cookie has already been resolved by the
    // broker; requiring a second browser-supplied identity header here made the
    // panel fail with ACCOUNT_CHANGED (#92 UI-03). If a caller does send one, it
    // must still match the cookie's account; otherwise reject rather than silently
    // ignoring a forged identity claim.
    const suppliedAccount=req.headers['x-metaontoos-account-match'];
    const current=await binding(req,false);
    if(suppliedAccount&&suppliedAccount!==current.owner.accountId)throw fail(409,'ACCOUNT_CHANGED');
    const runtime=await pool.ensure(current.owner);
    await fresh(current,{verify:false});
    return await proxy(req,res,runtime,current,{});
   }
   // A path under a platform prefix that nothing above claimed is a missing route, not an identity
   // problem: answer 404 so a mistyped or retired prefix is not reported as a caller-identity defect.
   if((path==='/metaontoos-platform'||path.startsWith('/metaontoos-platform/'))&&!['/metaontoos-platform/personal-runtime','/metaontoos-platform/recognition-session'].includes(path))return json(res,404,{code:'NOT_FOUND',message:'平台接口路径不存在。'});
   if(path==='/website-api'||path.startsWith('/website-api/'))return json(res,404,{code:'NOT_FOUND',message:'接口路径不存在。'});
   if(req.headers.authorization)throw fail(400,'CALLER_IDENTITY_FORBIDDEN');
   // A browser navigation under /workbench that names a client route is answered
   // with the workbench shell, so deep links and refreshes no longer end in a bare
   // container 404. Asset requests (with a file extension) and /api/* keep their
   // own routing and status.
   if(['GET','HEAD'].includes(req.method)&&workbenchRoute(path)&&acceptsHtml(req.headers.accept)){
    try{await binding(req,false);}catch(error){
     if(error.status===401)return redirect(res,sessionExpiredLocation);
     throw error;
    }
    const target=new URL('/workbench',origin);const panel=panelForWorkbenchPath(path);
    if(panel)target.searchParams.set('panel',panel);
    const area=aiAreaForWorkbenchPath(path);if(area)target.searchParams.set('area',area);
    for(const [key,value] of url.searchParams)if(key!=='panel'&&key!=='area')target.searchParams.append(key,value);
    return redirect(res,target.pathname+target.search);
   }
   let current;
   try{current=await binding(req,path.startsWith('/api/'));}
   catch(error){
    if(error.status===401&&['/workbench','/workbench/'].includes(path)&&['GET','HEAD'].includes(req.method)&&acceptsHtml(req.headers.accept)){
     rememberWorkbenchEntry(req,res,'/workbench'+url.search);
     return redirect(res,sessionExpiredLocation);
    }
    throw error;
   }
   if(path==='/workbench/'&&['GET','HEAD'].includes(req.method))return redirect(res,'/workbench'+url.search);
   if(path==='/metaontoos-platform/personal-runtime'){await pool.ensure(current.owner);await fresh(current,{verify:false});return json(res,200,{status:'ready',accountId:current.owner.accountId});}
   let bytes,filterSettings=false,listBundles=false,listPlugins=false;
   if(path==='/api/experimental-inspector/bootstrap'&&['GET','HEAD'].includes(req.method)){
    // The official inspector's client half probes a plain GET here on every page
    // load. The personal profile disables that plugin, so the probe is answered
    // explicitly instead of a 405 that reads like a broken deployment (#92 D2).
    return json(res,404,{code:'EXPERIMENTAL_ROUTE_UNAVAILABLE',message:'调试检查器未在此工作台启用，忽略此请求即可。'});
   }
   if(path.startsWith('/api/')){
    if(path==='/api/session/uploadFileBinary'){
     if(req.method!=='POST'||String(req.headers['content-type']).split(';')[0]!=='application/octet-stream')throw fail(415);
      // The official image upload client adds `mediaType` to the same raw-byte
      // route used for generic attachments. Forward only those documented
      // parameters; the native upload handler validates and stages the bytes.
      if([...url.searchParams.keys()].some(k=>!['sessionId','name','mediaType'].includes(k))||!url.searchParams.get('sessionId'))throw fail(400);
    }else{
     if(req.method!=='POST'||url.search||String(req.headers['content-type']).split(';')[0]!=='application/json')throw fail(405);
     bytes=await body(req,32*1024*1024);let envelope;try{envelope=JSON.parse(bytes.toString('utf8'));}catch{throw fail(422);}
     await fresh(current,{verify:false});
     const endpoint=path.slice('/api/'.length);
     if(envelope?.type!=='client-request'||typeof envelope.rpcId!=='string'||envelope.method!==endpoint||!permitNativeRpc(endpoint,envelope.payload,current.owner))throw fail(403,'NATIVE_METHOD_FORBIDDEN');
     if(['settings/mutate','settings/update','settings/replace','credentials/set','credentials/unset'].includes(endpoint)&&bytes.length>256*1024)throw fail(413);
     // The official browser starts at the container home. Workspace selection
     // belongs under /workspace, so the first empty listing starts there.
     if(endpoint==='directoryPicker/list'&&envelope.payload?.args?.path===undefined){
      envelope.payload.args.path='/workspace';bytes=Buffer.from(JSON.stringify(envelope));
     }
     const boundFeature=endpoint==='pluginManager/setBundleEnabled'?boundFeatureForBundle(envelope.payload?.args?.name):undefined;
     if(boundFeature){
      const principalId=current.identity?.user?.principalId;
      if(!current.owner.administration||!principalId)throw fail(403,'NATIVE_METHOD_FORBIDDEN');
      const enabled=envelope.payload.args.enabled;
      const result=await brokerJson(current,'/api/internal/dsh/feature',{method:'POST',body:JSON.stringify({principalId,feature:boundFeature,enabled})});
      console.error('metaontoos-native-sync',JSON.stringify({name:envelope.payload.args.name,feature:boundFeature,enabled,principalId,status:result.status,body:result.value}));
      if(result.status!==200)throw fail([400,401,403,409,413,415,422].includes(result.status)?result.status:502,result.value?.code??'NATIVE_METHOD_FORBIDDEN');
      flagsCache=undefined;
      return json(res,200,boundChangeEnvelope(envelope.rpcId,envelope.payload.args.name,enabled));
     }
     const boundPlugin=endpoint==='pluginManager/setPluginEnabled'?boundFeatureForPlugin(envelope.payload?.args?.id):undefined;
     if(boundPlugin){
      const principalId=current.identity?.user?.principalId;
      if(!current.owner.administration||!principalId)throw fail(403,'NATIVE_METHOD_FORBIDDEN');
      const enabled=envelope.payload.args.enabled;
      const result=await brokerJson(current,'/api/internal/dsh/feature',{method:'POST',body:JSON.stringify({principalId,feature:boundPlugin,enabled})});
      console.error('metaontoos-native-sync',JSON.stringify({id:envelope.payload.args.id,feature:boundPlugin,enabled,principalId,status:result.status,body:result.value}));
      if(result.status!==200)throw fail([400,401,403,409,413,415,422].includes(result.status)?result.status:502,result.value?.code??'NATIVE_METHOD_FORBIDDEN');
      flagsCache=undefined;
      return json(res,200,boundChangeEnvelope(envelope.rpcId,envelope.payload.args.id,enabled));
     }
     filterSettings=endpoint==='settings/describe';
     listBundles=endpoint==='pluginManager/listBundles';
     listPlugins=endpoint==='pluginManager/listPlugins';
      if(['pluginManager/setBundleEnabled','pluginManager/setPluginEnabled'].includes(endpoint))console.error('metaontoos-native-write-forward',JSON.stringify({endpoint,name:envelope.payload?.args?.name,id:envelope.payload?.args?.id,enabled:envelope.payload?.args?.enabled}));
    }
   }else if(!['GET','HEAD'].includes(req.method)&&!['/metaontoos-platform/recognition-session'].includes(path))throw fail(405);
   const runtime=await pool.ensure(current.owner);
   return await proxy(req,res,runtime,current,{bytes,filterSettings,jsonTransform:listBundles||listPlugins?async envelope=>{
    try{const flags=await publishedFlags(current);return listBundles?overlayBundleEnvelope(envelope,flags):overlayPluginEnvelope(envelope,flags);}catch{return envelope;}
   }:undefined});
  }catch(error){
   if(error.status===503&&['/workbench','/workbench/'].includes(path)&&['GET','HEAD'].includes(req.method)&&acceptsHtml(req.headers.accept)){
    res.writeHead(503,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Retry-After':'5'});
    if(req.method==='HEAD'){res.end();return;}
    res.end('<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="refresh" content="5"><title>个人工作台正在恢复</title><style>body{margin:0;display:grid;min-height:100vh;place-items:center;background:#0b0f14;color:#e6edf5;font:16px/1.6 system-ui,sans-serif}main{max-width:36rem;padding:2rem;text-align:center}h1{font-size:1.35rem}p{color:#9fb0c3}button{padding:.65rem 1.1rem;border:0;border-radius:.5rem;background:#e6edf5;color:#0b0f14;font:inherit;cursor:pointer}</style><main><h1>个人工作台正在恢复</h1><p>运行环境还没有准备好。页面将在 5 秒后自动重试；也可以点击按钮立即刷新。</p><button onclick="location.reload()">立即刷新</button></main></html>');
    return;
   }
   const statusFor=[400,401,403,404,405,409,413,415,422,502].includes(error.status)?error.status:503;
   json(res,statusFor,{code:error.code??'PERSONAL_RUNTIME_UNAVAILABLE',message:error.code==='ACCOUNT_CHANGED'?'账号已切换，请重新加载个人工作台。':statusFor===401?'登录状态已过期，请重新登录后继续。':personalFailureMessage(statusFor,error.code)});
  }
 }
 async function upgrade(req,socket,head){
  let native;
  try{
   if(closed)throw fail(503);trust(req);const url=requestTarget(req);
   if(url.pathname!=='/api/remote.mux'||[...url.searchParams.keys()].some(k=>k!=='accountMatch'))throw fail(404);
   const current=await binding(req);if(url.searchParams.get('accountMatch')!==current.owner.accountId)throw fail(409,'ACCOUNT_CHANGED');
   const runtime=await pool.ensure(current.owner);await fresh(current,{verify:false});if(socket.destroyed)return;
   native=new WebSocket(new URL('/api/remote.mux',runtime.origin).href.replace(/^http/,'ws'),{headers:{Host:runtime.authority,Origin:origin,Cookie:runtime.cookie+'; '+current.cookie},maxPayload:32*1024*1024});
   let client;const pending=[];const stop=()=>{native.terminate();client?.terminate();if(!client)socket.destroy();};const clean=track(current.cookie,current.owner,stop);
   let deliveries=Promise.resolve();native.on('message',(data,binary)=>{deliveries=deliveries.then(async()=>{try{await fresh(current,{verify:false});if(client?.readyState===WebSocket.OPEN)client.send(data,{binary});else if(pending.length<128)pending.push([data,binary]);else stop();}catch{clean();stop();}});});
   native.once('error',()=>{pool.invalidate?.(current.owner);clean();stop();});native.once('close',()=>{clean();client?.close();});socket.once('close',()=>{if(!client){clean();native.terminate();}});
   native.once('open',async()=>{try{await fresh(current,{verify:false});if(socket.destroyed)return;wss.handleUpgrade(req,socket,head,ws=>{
    client=ws;for(const [data,binary]of pending)ws.send(data,{binary});pending.length=0;const streams=new Set(),rejected=new Set();
    let messages=Promise.resolve();ws.on('message',(data,binary)=>{messages=messages.then(async()=>{
     try{await fresh(current,{verify:false});
      if(binary)throw fail(403);const frame=JSON.parse(data.toString());if(!frame||typeof frame.streamId!=='string'||frame.streamId.length>256)throw fail(403);
      if(frame.type==='open'){
       // A plugin's unsupported logical stream must not take the shared mux
       // (and every other session/event stream) down with it. Return its own
       // error frame so the official client can retire only that stream.
       if(streams.size>=512||streams.has(frame.streamId)||!permitNativeStream(frame.endpoint,frame.payload)){
        if(rejected.size>=512)throw fail(403);
        rejected.add(frame.streamId);
        ws.send(JSON.stringify({type:'error',streamId:frame.streamId,error:{code:'NATIVE_STREAM_FORBIDDEN',message:'该会话流未获准访问。',details:{}}}));return;
       }
       streams.add(frame.streamId);
      }
      else if(!['end','cancel'].includes(frame.type))throw fail(403);
      else if(rejected.delete(frame.streamId))return;
      else if(!streams.has(frame.streamId))throw fail(403);
      native.send(data,{binary:false});if(['end','cancel'].includes(frame.type))streams.delete(frame.streamId);
     }catch{ws.close(1008,'Personal runtime policy');native.close();}
    });});
    ws.once('close',()=>{clean();native.close();});ws.once('error',stop);
   });}catch{clean();stop();}});
  }catch(error){native?.terminate();socket.end(`HTTP/1.1 ${error.status??503} Rejected\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);}
 }
 const recheck=async()=>{if(rechecking||closed)return;rechecking=true;try{await Promise.all([...channels].map(async([cookie,values])=>{try{for(const value of [...values])await fresh({cookie,owner:value.owner});}catch(error){if(error.code!=='ACTIVATION_CHANGED')drop(cookie);if([401,403].includes(error.status))await broker.revoke(cookie);}}));}finally{rechecking=false;}};
 const timer=recheckMs>0?setInterval(()=>void recheck(),recheckMs):null;timer?.unref?.();
 return {handler,upgrade,revokeOwner,async close(){closed=true;clearInterval(timer);for(const cookie of [...channels.keys()])drop(cookie);for(const socket of wss.clients)socket.terminate();await pool.close();},recheck};
}
