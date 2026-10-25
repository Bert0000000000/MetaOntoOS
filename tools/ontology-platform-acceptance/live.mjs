import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createRequire} from 'node:module';
import {request as httpsRequest} from 'node:https';
import {createHash} from 'node:crypto';
import {root,privateRoot,guardAuthOrigin} from './environment.mjs';
import {loadEnvironment,restartBackend,source} from './verify.mjs';
import {inspectRuntime,sourceManifest} from '../ontology-g0/runtime.mjs';
import {Neo4jClient} from '../../backend/src/ontology-kernel/neo4j/client.ts';
import {canonicalDigest} from '../../backend/src/ontology-kernel/validation.ts';
import {dismissNativeSetup} from '../../integrations/dsh-workbench/scripts/browser-support.mjs';

export async function live(){
 const saved=await loadEnvironment(),config=saved.ui,credentials=saved.credentials;guardAuthOrigin(config.auth.url);
 const attempt=new Date().toISOString().replace(/[:.]/g,'-'),out=resolve(privateRoot,'live-'+attempt);await mkdir(out,{recursive:true});
 const report={startedAt:new Date().toISOString(),databaseName:saved.plan.databaseName,workspaceId:config.workspaceId,checks:[],consoleErrors:[],pageErrors:[],screenshots:[],limitations:[]};
 const forbiddenSecrets=[config.apiToken,config.vaultKey,config.databaseUrl,config.auth.anonKey,config.auth.serviceRoleKey,credentials.password,credentials.bootstrapToken,config.ontologyKernel.password];
 const clean=value=>forbiddenSecrets.reduce((text,secret)=>text.replaceAll(secret,'[redacted]'),String(value));
 const api='http://127.0.0.1:56654',web='http://127.0.0.1:56653';let adminCookie,readerCookie,deniedCookie,browser;
 const call=async(path,body,cookie=adminCookie,extra={})=>{const response=await fetch(api+path,{method:body===undefined?'GET':'POST',headers:{authorization:'Bearer '+config.apiToken,origin:web,...cookie?{cookie}:{},'content-type':'application/json',...extra},body:body===undefined?undefined:JSON.stringify(body)});return {status:response.status,body:await response.json(),cookie:response.headers.get('set-cookie')?.split(';')[0]};};
 const good=async(...args)=>{const result=await call(...args);assert.equal(result.status,200,JSON.stringify(result.body));return result;};
 const check=async(name,fn)=>{const started=Date.now();try{const detail=await fn();report.checks.push({name,status:'pass',ms:Date.now()-started,...detail===undefined?{}:{detail}});console.log('PASS '+name);}catch(error){report.checks.push({name,status:'fail',error:clean(error.message)});throw error;}};
 const command=async(operationId,kind,payload,expectedRevision=0,cookie=adminCookie)=>good('/api/ontology/kernel/commands',{operationId,kind,payload,expectedRevision},cookie);
 const committed=result=>assert.equal(result.body.state,'committed',JSON.stringify(result.body));
 let shared;
 const sharedCommand=async(action,payload)=>{shared=(await good('/api/shared/commands',{revision:shared.revision,action,payload})).body.state;};
 const grant=(resourceId,actions,hiddenFields=[],recordScope='all')=>({resourceId,actions,effect:'allow',recordScope,hiddenFields});
 const role=async(id,grants)=>{await sharedCommand('role-save',{id,name:id,grants});await sharedCommand('role-publish',{id});};
 const login=async(email)=>{const result=await good('/api/auth/login',{email,password:credentials.password},null);assert.ok(result.cookie);return result.cookie;};
 const account=async(principalId,email,roleIds)=>{await sharedCommand('member-save',{id:principalId,name:principalId,kind:'human',email,roleIds,delegateId:''});const accounts=(await good('/api/auth/accounts')).body.accounts;if(!accounts.some(a=>a.email===email))await good('/api/auth/accounts',{principalId,email,password:credentials.password});};
 const model={modelId:'acceptance_supply',version:'1',objectTypes:[{id:'product',properties:[{id:'name',kind:'string',required:true},{id:'price',kind:'number',required:true}]},{id:'supplier',properties:[{id:'name',kind:'string',required:true}]}],relationTypes:[{id:'supply',roles:[{id:'product',objectTypeIds:['product'],min:1,max:1},{id:'supplier',objectTypeIds:['supplier'],min:1,max:1}]}]};
 const ref={modelId:model.modelId,version:model.version,digest:canonicalDigest(model)},product={objectId:'g2_product',model:ref,typeId:'product',values:{name:'真实账号验收产品',price:128.5}},relation={relationId:'g2_supply',model:ref,typeId:'supply',authority:{kind:'platform'},participants:[{roleId:'product',objectId:'g2_product'},{roleId:'supplier',objectId:'g2_supplier'}]};
 try{
  await check('real GoTrue initializes or logs in only the generated administrator',async()=>{
   const status=(await good('/api/auth/config',undefined,null)).body;
   if(status.bootstrapRequired){const response=await good('/api/auth/initialize',{email:credentials.adminEmail,password:credentials.password,bootstrapToken:credentials.bootstrapToken},null);adminCookie=response.cookie;}else adminCookie=await login(credentials.adminEmail);
   const session=(await good('/api/auth/session')).body;assert.equal(session.user.email,credentials.adminEmail);report.adminAccountId=session.user.id;
   const ca=await readFile(config.auth.caFile);
   const provider=await new Promise((accept,reject)=>{const req=httpsRequest(new URL('/auth/v1/admin/users/'+encodeURIComponent(session.user.id),config.auth.url),{ca,headers:{apikey:config.auth.serviceRoleKey,Authorization:'Bearer '+config.auth.serviceRoleKey}},res=>{const chunks=[];res.on('data',c=>chunks.push(c));res.on('end',()=>accept({status:res.statusCode,body:JSON.parse(Buffer.concat(chunks).toString())}));});req.on('error',reject);req.end();});
   assert.equal(provider.status,200);assert.equal(provider.body.email,credentials.adminEmail);return {providerUserMatchesPlatformAccount:true};
  });
  await check('anonymous access and caller-supplied identities are rejected',async()=>{
   assert.equal((await call('/api/data/semantic/status',undefined,null)).status,401);
   for(const header of ['x-principal-id','x-workspace-id','x-metaontoos-principal','x-metaontoos-workspace','x-metaontoos-role'])assert.ok([400,403,422].includes((await call('/api/data/semantic/status',undefined,adminCookie,{[header]:'forged'})).status),header);
   assert.ok([400,422].includes((await call('/api/ontology/kernel/commands',{operationId:'forged',kind:'saveModel',expectedRevision:0,payload:model,workspaceId:'other'})).status));
  });
  await check('administrator publishes model and creates durable objects and relation over HTTP',async()=>{
   assert.deepEqual((await good('/api/data/semantic/status')).body,{engine:'neo4j',state:'ready'});
   committed(await command('g2-model','saveModel',model));committed(await command('g2-publish','publishModel',{modelId:model.modelId,version:model.version},1));
   committed(await command('g2-product','putObject',product));committed(await command('g2-supplier','putObject',{objectId:'g2_supplier',model:ref,typeId:'supplier',values:{name:'真实验收供应商'}}));committed(await command('g2-relation','putRelation',relation));
   committed(await command('g2-product-update','putObject',{...product,values:{...product.values,price:158.5}},1));
   assert.equal((await good('/api/data/semantic/objects/g2_product')).body.revision,2);assert.equal((await good('/api/data/semantic/objects/g2_product?revision=1')).body.values.price,128.5);
   const historical=(await good('/api/data/semantic/relations/g2_supply?revision=1')).body;assert.equal(historical.participants.find(p=>p.roleId==='product').objectRevision,1);
   const catalog=(await good('/api/data/semantic/catalog')).body;assert.ok(catalog.models.some(m=>m.model.modelId===model.modelId));return {catalog,objectRevision:2,relationRevision:1};
  });
  await check('three generated real accounts enforce published field permissions and deny missing grants',async()=>{
   shared=(await good('/api/shared/state')).body.state;
   await role('g2-reader',[grant('ontology',['read']),grant('data',['read'],['price'])]);
   await role('g2-none',[grant('ontology',['read'])]);
   await account('g2-reader',credentials.readerEmail,['g2-reader']);await account('g2-denied',credentials.deniedEmail,['g2-none']);
   readerCookie=await login(credentials.readerEmail);deniedCookie=await login(credentials.deniedEmail);
   const current=(await good('/api/data/semantic/objects/g2_product',undefined,readerCookie)).body,history=(await good('/api/data/semantic/objects/g2_product?revision=1',undefined,readerCookie)).body;
   assert.deepEqual(current.values,{name:product.values.name});assert.deepEqual(history.values,{name:product.values.name});
   assert.equal((await call('/api/data/semantic/objects/g2_product',undefined,deniedCookie)).status,403);
   const denied=await call('/api/ontology/kernel/commands',{operationId:'g2-reader-write',kind:'putObject',payload:product,expectedRevision:2},readerCookie);assert.ok(denied.status===403||denied.body.state==='rejected');return {current,history};
  });
  await check('draft permissions do not grant access; publish and maintenance permissions stay separate; own scope fails closed',async()=>{
   await sharedCommand('role-save',{id:'g2-none',name:'g2-none',grants:[grant('ontology',['read']),grant('data',['read'])]});
   assert.equal((await call('/api/data/semantic/catalog',undefined,deniedCookie)).status,403);
   await role('g2-none',[grant('ontology',['read','publish']),grant('data',['read'])]);
   const write=await call('/api/ontology/kernel/commands',{operationId:'g2-no-write',kind:'putObject',payload:product,expectedRevision:2},deniedCookie);assert.ok(write.status===403||write.body.state==='rejected');
   await role('g2-none',[grant('ontology',['read','write']),grant('data',['read','write','manage'])]);
   const publish=await call('/api/ontology/kernel/commands',{operationId:'g2-no-publish',kind:'publishModel',payload:{modelId:model.modelId,version:model.version},expectedRevision:2},deniedCookie);assert.ok(publish.status===403||publish.body.state==='rejected');
   await role('g2-none',[grant('ontology',['read']),grant('data',['read'],[],'own')]);assert.equal((await call('/api/data/semantic/catalog',undefined,deniedCookie)).status,403);
   await role('g2-none',[grant('ontology',['read'])]);
  });
  await check('current permission revocation protects history and logout invalidates the persisted session',async()=>{
   await role('g2-reader',[grant('ontology',['read'])]);assert.equal((await call('/api/data/semantic/objects/g2_product?revision=1',undefined,readerCookie)).status,403);assert.equal((await call('/api/data/semantic/relations/g2_supply?revision=1',undefined,readerCookie)).status,403);
   await role('g2-reader',[grant('ontology',['read']),grant('data',['read'],['price'])]);await good('/api/auth/logout',{},readerCookie);assert.equal((await call('/api/data/semantic/catalog',undefined,readerCookie)).status,401);readerCookie=await login(credentials.readerEmail);
  });
  await check('independent Neo4j readback confirms exact namespace, workspace, versions and idempotency',async()=>{
   const runtime=inspectRuntime('neo4j');const client=new Neo4jClient({origin:runtime.metadata.origin,...runtime.credentials});
   const data=await client.transaction(tx=>tx.query('MATCH (n:OntoKernelObjectRevision {namespace:$namespace,workspaceId:$workspaceId,objectId:$objectId}) RETURN n.revision AS revision,n.valuesJson AS valuesJson ORDER BY revision',{namespace:config.ontologyKernel.namespace,workspaceId:config.workspaceId,objectId:'g2_product'}));
   assert.equal(data.length,2);committed(await command('g2-product','putObject',product));assert.equal((await good('/api/data/semantic/objects/g2_product')).body.revision,2);
   assert.ok([400,422].includes((await call('/api/data/semantic/objects/g2_product?workspaceId=other')).status));assert.deepEqual(JSON.parse(data[0].valuesJson),product.values);return {revisionCount:data.length,revisions:data.map(row=>row.revision)};
  });
  await check('owned backend restart preserves real account session and exact graph data',async()=>{const before=(await good('/api/data/semantic/objects/g2_product')).body,restart=await restartBackend();assert.deepEqual((await good('/api/data/semantic/objects/g2_product')).body,before);assert.equal((await good('/api/auth/session')).body.user.email,credentials.adminEmail);return restart;});
  const {chromium}=createRequire('C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/package.json')('playwright');browser=await chromium.launch({headless:true});const context=await browser.newContext({viewport:{width:1440,height:1000},locale:'zh-CN'}),page=await context.newPage();
  const client=await readFile(resolve(root,'integrations/dsh-workbench/.local/ontology-platform-live/plugin/client.js'));report.clientSha256=createHash('sha256').update(client).digest('hex');report.servedClientMatches=false;
  page.on('response',async response=>{if(new URL(response.url()).pathname==='/plugins/'){const bytes=await response.body().catch(()=>Buffer.alloc(0));report.servedClientMatches ||= bytes.includes(client);report.pluginsResponseStatus=response.status();}});
  page.on('pageerror',error=>report.pageErrors.push(clean(error.message)));page.on('console',message=>{if(message.type()==='error')report.consoleErrors.push(clean(message.text()));});
  await check('official workbench login displays Neo4j data, object details and history',async()=>{
   await page.goto(web+'/login');await page.getByLabel('工作邮箱',{exact:true}).fill(credentials.adminEmail);await page.getByLabel('密码',{exact:true}).fill(credentials.password);await page.getByRole('button',{name:'登录并进入工作台',exact:true}).click();
   await page.waitForURL(url=>url.pathname==='/workbench');await dismissNativeSetup(page,3000);await page.getByText('新会话',{exact:true}).first().click();await page.getByText('会话账号绑定',{exact:true}).waitFor({state:'hidden'});await page.getByTestId('metaontoos-center-DATA').click();await page.getByRole('button',{name:'本体数据',exact:true}).click();await page.getByTestId('semantic-data-explorer').waitFor();await page.getByText('Neo4j · 权威存储 · 已就绪',{exact:true}).waitFor();
   const explorer=page.getByTestId('semantic-data-explorer');await explorer.getByRole('button',{name:'g2_product',exact:true}).click();await explorer.getByText('158.5',{exact:true}).waitFor();
   await explorer.getByLabel('历史修订',{exact:true}).fill('1');await explorer.getByRole('button',{name:'读取修订',exact:true}).click();await explorer.getByText('128.5',{exact:true}).waitFor();
   await page.screenshot({path:resolve(out,'desktop.png'),fullPage:true});report.screenshots.push('desktop.png');
   await page.setViewportSize({width:390,height:844});await explorer.getByText('128.5',{exact:true}).scrollIntoViewIfNeeded();await page.screenshot({path:resolve(out,'phone.png'),fullPage:true});report.screenshots.push('phone.png');
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth),false,'Phone document must not horizontally overflow');
   await page.setViewportSize({width:1440,height:1000});await explorer.getByRole('button',{name:'关闭详情',exact:true}).click();await explorer.getByRole('button',{name:'关系',exact:true}).click();await explorer.getByRole('button',{name:'g2_supply',exact:true}).click();await explorer.getByText('参与者 · 平台权威关系',{exact:true}).waitFor();await explorer.getByRole('button',{name:'g2_product · 修订 1',exact:true}).click();await explorer.getByText('128.5',{exact:true}).waitFor();
   assert.equal(report.servedClientMatches,true,'Browser must execute exact built client');
  });
  report.limitations.push('Lease ordering is recorded separately by lease.mjs; unknown-outcome checks are a separate experiment. Native dsh session binding may show BINDING_CONFLICT in this new isolated profile; semantic HTTP/UI checks do not assert native conversation readiness.');
 }catch(error){report.error=clean(error.message);throw error;}
 finally{if(browser)await browser.close();report.endedAt=new Date().toISOString();report.source=await source();await writeFile(resolve(out,'receipt.json'),JSON.stringify(report,null,2));console.log('Receipt: '+resolve(out,'receipt.json'));}
 return report;
}
await live();
