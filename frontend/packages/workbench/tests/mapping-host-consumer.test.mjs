import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {createHttpDataMappingService} from '../src/services/http-data-mapping-service.ts';
import {createSemanticApiHandler} from '../../../../integrations/dsh-workbench/src/semantic-api-host.mjs';
import {context,run,plan,mappingId,outcome} from './mapping-fixture.mjs';
async function listen(t,handler){const server=createServer(handler);server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>{server.closeAllConnections();server.close();});return'http://127.0.0.1:'+server.address().port;}
test('production mapping consumer traverses the session-bound host with exact persisted plan and materialization receipt',async t=>{
 const seen=[];let hostOrigin;
 const upstream=await listen(t,async(req,res)=>{let body='';for await(const chunk of req)body+=chunk;seen.push({url:req.url,headers:req.headers,body:body?JSON.parse(body):undefined});res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify(req.url.endsWith('/context')?context:req.url.endsWith('/apply')?outcome:run));});
 hostOrigin=await listen(t,createSemanticApiHandler({config:{authMode:'account',origin:upstream,token:'host-private'},authorize:()=>undefined,origin:()=>hostOrigin}));
 const service=createHttpDataMappingService({fetch:(url,options)=>fetch(hostOrigin+url,{...options,headers:{...options.headers,Origin:hostOrigin,Cookie:'metaontoos_session=current'}})});
 assert.deepEqual(await service.context(),context);assert.deepEqual(await service.check({requestId:mappingId,plan}),run);assert.deepEqual(await service.apply(mappingId,{revision:0}),outcome);
 assert.deepEqual(seen.map(r=>r.url),['/api/data/semantic/mapping/context','/api/data/semantic/mapping/checks','/api/data/semantic/mapping/runs/'+mappingId+'/apply']);assert.deepEqual(seen[1].body,{requestId:mappingId,plan});assert.deepEqual(seen[2].body,{revision:0});assert.ok(seen.every(r=>r.headers.authorization==='Bearer host-private'&&r.headers.cookie==='metaontoos_session=current'));
 assert.equal((await service.run(mappingId)).status,'committed','lagging PG read cannot reopen a confirmed operation');
});
