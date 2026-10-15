import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {createServer,request} from 'node:http';
import {once} from 'node:events';
import postgres from 'postgres';
import {readConfig} from '../src/config.ts';
import {createApp} from '../src/app.ts';
import {SharedRepository} from '../src/shared/repository.ts';
import {AiRepository} from '../src/ai/repository.ts';
// Actual HTTP boundaries, generated workspace only; no fixed service or auth changes.
// @ts-expect-error host is an existing JS integration
import {createAiApiHandler} from '../../integrations/dsh-workbench/src/ai-api-host.mjs';
const hash=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
function draft(character:string,steps=100,full=true){return {description:character.repeat(full?4000:1),goal:character.repeat(full?2000:1),situations:Array(full?50:1).fill(character.repeat(full?2000:1)),assumptions:Array(full?50:1).fill(character.repeat(full?2000:1)),steps:Array.from({length:steps},(_,i)=>({id:full?('step'+i).padEnd(80,'x'):'step'+i,title:character.repeat(full?200:1),instructions:character.repeat(4000)})),input:character.repeat(full?4000:1),output:character.repeat(full?4000:1),criteria:Array(full?50:1).fill(character.repeat(full?2000:1)),cases:full?Array.from({length:50},(_,i)=>({id:('case'+i).padEnd(80,'x'),title:character.repeat(200),input:character.repeat(4000),expected:character.repeat(4000)})):[],restrictions:Array(full?50:1).fill(character.repeat(full?2000:1))};}
test('AI large valid UTF8/escaped writes and cumulative collection pages cross the real Nest/DB/proxy boundary',async t=>{
 assert.equal(process.env.METAONTOOS_ACCEPTANCE_MUTATIONS,'true');
 const config={...await readConfig(),workspaceId:'test-ai-page-'+randomUUID()},foreignId='test-ai-page-'+randomUUID(),adminConfig=JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8'));
 const admin=postgres(adminConfig.databaseUrl,{max:1,onnotice:()=>{}}),shared=new SharedRepository(config),repo=new AiRepository(config),app=await createApp(config),http=createServer();let origin='';
 try{await shared.prepare();await app.listen(0,'127.0.0.1');const address=app.getHttpServer().address();assert.ok(address&&typeof address!=='string');const upstream='http://127.0.0.1:'+address.port;
  http.on('request',createAiApiHandler({config:{origin:upstream,token:config.apiToken},authorize:()=>undefined,origin:()=>origin}));http.listen(0,'127.0.0.1');await once(http,'listening');const proxyAddress=http.address();assert.ok(proxyAddress&&typeof proxyAddress!=='string');origin='http://127.0.0.1:'+proxyAddress.port;
  const api=async(path:string,method='GET',body?:unknown)=>fetch(origin+'/metaontoos-platform/ai-api'+path,{method,headers:{Origin:origin,...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:typeof body==='string'?body:JSON.stringify(body)})});
  await t.test('approved multibyte and worst escaped full contracts save and read back without hidden aggregate cap',async()=>{
   for(const [prefix,character] of [['large-chinese','中'],['large-escaped','\u0001']]){const key=prefix!+'x'.repeat(80-prefix!.length),config=draft(character!),input={key,kind:'method',name:character!.repeat(100),config},serialized=JSON.stringify(input);assert.ok(Buffer.byteLength(serialized)>2*1024*1024);assert.ok(Buffer.byteLength(serialized)<8*1024*1024);
    const response=await api('/resources','POST',serialized);assert.equal(response.status,200,'approved large config rejected by actual proxy/backend');const created=await response.json();const read=await api('/resources/'+created.id);assert.equal(read.status,200);const record=await read.json();assert.equal(hash(record.draft.steps),hash(config.steps));assert.equal(hash(record.draft.cases),hash(config.cases));assert.equal(hash(record.draft.restrictions),hash(config.restrictions));
    const published=await api('/resources/'+created.id+'/publish','POST',{revision:0});assert.equal(published.status,200);const history=await api('/resources/'+created.id+'/versions');assert.equal(history.status,200);const text=await history.text(),page=JSON.parse(text);assert.ok(Buffer.byteLength(text)<=8*1024*1024);assert.equal(page.versions.length,1);assert.equal(page.nextCursor,null);assert.equal(hash(page.versions[0].config.steps),hash(config.steps));
   }
   // Declared oversize is rejected before transferring a huge body; use an actual HTTP
   // request so early-close behavior cannot become fetch's upload ECONNRESET instead.
   const oversized=await new Promise<number>((resolve,reject)=>{const req=request(origin+'/metaontoos-platform/ai-api/resources',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json','Content-Length':8*1024*1024+1}},res=>{res.resume();res.on('end',()=>resolve(res.statusCode!));});req.on('error',reject);req.end();});assert.equal(oversized,413);
   const unrelated=await fetch(upstream+'/api/shared/commands',{method:'POST',headers:{Authorization:'Bearer '+config.apiToken,'Content-Type':'application/json'},body:' '.repeat(2*1024*1024+1)});assert.equal(unrelated.status,413,'unrelated default body limit must remain unchanged');
  });
  await t.test('all resources and immutable versions remain accessible through bounded explicit pages and global search',async()=>{
   const configSmall=draft('中',30,false),ids:string[]=[];for(let i=0;i<25;i++)ids.push((await repo.create({key:'page-'+String(i).padStart(2,'0'),kind:'method',name:i===24?'远页独有名称':'分页方法'+i,config:configSmall})).id);
   let cursor:string|null=null,totalBytes=0,seen=new Set<string>(),foreign='';do{const response=await api('/resources'+(cursor?'?cursor='+encodeURIComponent(cursor):''));assert.equal(response.status,200);const text=await response.text(),page=JSON.parse(text);assert.ok(Buffer.byteLength(text)<=8*1024*1024);assert.ok(page.resources.length<=20);assert.ok(page.resources.length>0);for(const record of page.resources){assert.equal(seen.has(record.id),false);seen.add(record.id);}totalBytes+=Buffer.byteLength(text);cursor=page.nextCursor;if(cursor)foreign=cursor;}while(cursor);assert.equal(seen.size,27);assert.ok(ids.every(id=>seen.has(id)));assert.ok(totalBytes>8*1024*1024);
   const search=await api('/resources?search='+encodeURIComponent('远页独有'));assert.equal(search.status,200);assert.equal((await search.json()).resources[0].id,ids.at(-1));
   for(const query of ['?cursor=bad','?cursor=','?cursor='+encodeURIComponent(foreign)+'&search=changed'])assert.equal((await api('/resources'+query)).status,422);
   for(const query of ['?unknown=bad','?search=one&search=two','?cursor=one&cursor=two'])assert.equal((await api('/resources'+query)).status,400);
   const otherConfig={...config,workspaceId:foreignId},otherRepo=new AiRepository(otherConfig),otherShared=new SharedRepository(otherConfig);try{await otherShared.prepare();await assert.rejects(otherRepo.list({cursor:foreign}),(e:any)=>e.status===422&&e.code==='INVALID_CURSOR');}finally{await Promise.all([otherRepo.close(),otherShared.close()]);}
   const id=ids[0]!;let revision=0;for(let i=0;i<25;i++)revision=(await repo.publish(id,{revision})).revision;
   cursor=null;const versions:number[]=[];totalBytes=0;let versionCursor='';do{const response=await api('/resources/'+id+'/versions'+(cursor?'?cursor='+encodeURIComponent(cursor):''));assert.equal(response.status,200);const text=await response.text(),page=JSON.parse(text);assert.ok(Buffer.byteLength(text)<=8*1024*1024);assert.ok(page.versions.length<=20);versions.push(...page.versions.map((v:{version:number})=>v.version));totalBytes+=Buffer.byteLength(text);cursor=page.nextCursor;if(cursor)versionCursor=cursor;}while(cursor);assert.deepEqual(versions,Array.from({length:25},(_,i)=>i+1));assert.ok(totalBytes>8*1024*1024);
   assert.equal((await api('/resources/'+ids[1]+'/versions?cursor='+encodeURIComponent(versionCursor))).status,422);assert.equal((await api('/resources/'+id+'/versions?cursor=bad')).status,422);
  });
 }finally{await Promise.all([repo.close(),shared.close(),app.close(),new Promise<void>(resolve=>http.close(()=>resolve()))]);try{await admin.begin(async tx=>{for(const id of [config.workspaceId,foreignId]){await tx`delete from metaontoos_ai.versions where workspace_id=${id}`;await tx`delete from metaontoos_ai.changes where workspace_id=${id}`;await tx`delete from metaontoos_ai.resources where workspace_id=${id}`;await tx`delete from metaontoos_shared.history where workspace_id=${id}`;await tx`delete from metaontoos_shared.workspaces where id=${id}`;}});}finally{await admin.end();}}
});
