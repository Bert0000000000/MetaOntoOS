import {fileURLToPath} from 'node:url';
import {readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createStaticHandler} from './static.mjs';
import {auditStartupEntries} from '@deepseek-ai/dsh-app-boot';
import {LlmError} from '@deepseek-ai/dsh-llm';
import {credentialRef} from '@deepseek-ai/dsh-credentials';
import {getBuiltinModels} from '@earendil-works/pi-ai/providers/all';
import {createHash} from 'node:crypto';
import {registerDshRuntimeHost,readInstalledDshVersion} from './integrations/dsh-workbench/src/dsh-runtime-host.mjs';
import {registerRecognitionHost} from './integrations/dsh-workbench/src/recognition-host.mjs';
import {contextRoot} from './integrations/dsh-workbench/src/context-root.mjs';
import {installConnectionCompatibility} from './integrations/dsh-workbench/src/connection-compat.mjs';
import {failure} from './integrations/dsh-workbench/src/recognition-inference.mjs';
import {registerMetaOntoOSCharts} from './integrations/dsh-workbench/src/metaontoos-chart-host.mjs';
import {registerBrandHost} from './integrations/dsh-workbench/src/brand-host.mjs';
import {requestAccountApi,sessionProjection} from './integrations/dsh-workbench/src/account-auth-host.mjs';
import {requirePersonalModelKey} from './integrations/dsh-workbench/src/personal-runtime-key-policy.mjs';
export const name='metaontoos-personal-platform';
export const inject=['loader','webServer','connection','skills','tools','agents','sessions','sessionQuery','sessionPersistence','attachments','llm','settings','credentials','configEditor','agentPresets'];
export const packageRoot=fileURLToPath(new URL('./',import.meta.url));
/** Public dsh extension surfaces only. The broker capability is permanently bound to this account. */
export async function registerPersonalFeatures(ctx,{packageRoot,brokerOrigin,capability}) {
 const config={origin:brokerOrigin,token:capability,authMode:'account',applicationTransport:'personal-broker'},publicOrigin=process.env.METAONTOOS_PUBLIC_ORIGIN;
 ctx.on('llm/stream',async function*(options,next){
  try{await requirePersonalModelKey({options,providers:ctx.llm.listConfigurableProviders(),settings:ctx.settings.describe({redactSecrets:true}),builtinModels:getBuiltinModels,resolve:ref=>ctx.credentials.resolve(credentialRef(ref))});}
  catch(error){throw new LlmError(error.message,error.code??'PERSONAL_KEY_REQUIRED');}
  yield*next();
 });
 registerDshRuntimeHost(ctx,{packageRoot,config,publicOrigin});
 const recognition=await registerRecognitionHost(ctx,{packageRoot,config,publicOrigin,receiptRoot:'/home/dsh/.metaontoos/recognition-receipts',
  inferenceToken:createHash('sha256').update('metaontoos-personal-inference:v1\0'+capability).digest('hex'),
  inferenceAuthorize:req=>ctx.connection.requestRejection(req)===undefined,
  verifyBinding:async cookie=>{
   const result=await requestAccountApi(config,'/session',{cookie,timeoutMs:3000});
   if(result.status!==200){
    // The broker also authenticates the runtime capability. HTTP status alone
    // cannot prove the browser login expired or its account was forbidden.
    const status=result.status===401&&result.payload?.code==='PERSONAL_ACCOUNT_UNAUTHORIZED'?401:result.status===403&&result.payload?.code==='PERSONAL_ACCOUNT_FORBIDDEN'?403:503;
    throw failure(status===401?'BINDING_UNAUTHORIZED':status===403?'BINDING_FORBIDDEN':'BINDING_UNAVAILABLE',undefined,status);
   }
   return sessionProjection(result.payload);
  }
 });
 registerMetaOntoOSCharts(ctx,{config,origin:publicOrigin,bindings:recognition.bindings});
}
export async function apply(ctx){
 installConnectionCompatibility(ctx);
 registerBrandHost(ctx);
 const manifest=JSON.parse(await readFile(resolve(packageRoot,'prototype-manifest.json'),'utf8'));
 const authorize=request=>ctx.connection.requestRejection(request);
 const handler=createStaticHandler({root:resolve(packageRoot,'prototype'),expectedHashes:new Map(manifest.files.map(file=>[file.path,file.sha256])),authorize});
 ctx.effect(()=>ctx.webServer.register({kind:'prefix',path:'/metaontoos',handler}));
 ctx.effect(()=>ctx.webServer.register({kind:'exact',path:'/metaontoos-platform/config',handler:(req,res)=>{
   const rejection=authorize(req);res.writeHead(rejection??(['GET','HEAD'].includes(req.method)?200:405),{'Content-Type':'application/json','Cache-Control':'no-store'});
   res.end(rejection||req.method!=='GET'?undefined:JSON.stringify({authMode:'account',allowPreview:false,supabaseUrl:null,supabasePublishableKey:null}));
 }}));
 await registerPersonalFeatures(ctx,{packageRoot,brokerOrigin:process.env.METAONTOOS_BROKER_ORIGIN,capability:process.env.METAONTOOS_BROKER_CAPABILITY});
 // Loader.await must run after apply returns, otherwise it waits for this plugin itself.
 void ctx.get('loader').await().then(async()=>{
   await auditStartupEntries(contextRoot(ctx),'personal dsh',()=>{});
   const origin=`http://${ctx.webServer.host}:${ctx.webServer.port}`;
   await writeFile('/run/dsh/runtime.json',JSON.stringify({entryUrl:ctx.connection.authenticatedUrl(`${origin}/`),version:readInstalledDshVersion(packageRoot).version}),{mode:0o600});
 }).catch(async error=>{
   const detail=error?.stack??String(error);
   await writeFile('/run/dsh/admission-error.log',detail,{mode:0o600}).catch(()=>{});
   console.error('Personal runtime admission unavailable.',error?.message??detail);
   process.exit(1);
 });
}
