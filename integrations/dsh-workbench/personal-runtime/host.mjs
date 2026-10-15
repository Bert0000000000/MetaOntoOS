import {fileURLToPath} from 'node:url';
import {readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createStaticHandler} from './static.mjs';
import {auditStartupEntries} from '@deepseek-ai/dsh-app-boot';
export const name='metaontoos-personal-platform';
export const inject=['webServer','connection'];
export const packageRoot=fileURLToPath(new URL('./',import.meta.url));
/** Task3 installs scoped business/recognition hooks here. Never import the legacy host or backend private configuration. */
export async function registerPersonalFeatures(_ctx,_options) {}
export async function apply(ctx){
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
   await auditStartupEntries(ctx.root,'personal dsh',()=>{});
   const origin=`http://${ctx.webServer.host}:${ctx.webServer.port}`;
   await writeFile('/run/dsh/runtime.json',JSON.stringify({entryUrl:ctx.connection.authenticatedUrl(`${origin}/`),version:'0.2.1-alpha.2'}),{mode:0o600});
 }).catch(()=>{console.error('Personal runtime admission unavailable.');process.exit(1);});
}
