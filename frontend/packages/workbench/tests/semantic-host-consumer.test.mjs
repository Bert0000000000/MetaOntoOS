import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {createHttpSemanticDataService} from '../src/services/http-semantic-data-service.ts';
import {createSemanticApiHandler} from '../../../../integrations/dsh-workbench/src/semantic-api-host.mjs';
// Real HTTP provider/host/consumer protocol test. Engine acceptance uses the independent live harness.
async function listen(t,handler){const server=createServer(handler);server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>{server.closeAllConnections();server.close();});return `http://127.0.0.1:${server.address().port}`;}
test('the production semantic consumer reads matching projected DTOs through the actual session-bound host handler',async t=>{
 const model={modelId:'供应:模型',version:'v 1',digest:'a'.repeat(64)},object={objectId:'设备:一',typeId:'device',model,revision:2,values:{name:'授权设备'}};
 const page={items:[object],model,dataRevision:'2',authorizationRevision:'permissions-7',pagination:{page:1,pageSize:20,total:1,totalPages:1}},seen=[];
 let mismatch=false,deny=false;
 const upstream=await listen(t,(req,res)=>{seen.push({url:req.url,headers:req.headers});res.setHeader('Content-Type','application/json');if(deny){res.writeHead(403);return res.end('{"code":"FORBIDDEN","message":"当前角色不可读"}');}const path=new URL(req.url,'http://fixture').pathname;res.end(JSON.stringify(path.endsWith('/status')?{engine:'neo4j',state:'ready'}:path.endsWith('/objects')?page:mismatch?{...object,objectId:'foreign'}:object));});
 let origin;origin=await listen(t,createSemanticApiHandler({config:{origin:upstream,token:'synthetic-private-token',authMode:'account'},authorize:()=>undefined,origin:()=>origin}));
 const service=createHttpSemanticDataService({fetch:(path,options)=>fetch(origin+path,{...options,headers:{...options.headers,Cookie:'dsh=hidden; metaontoos_session=current'}})});
 assert.deepEqual(await service.status(),{engine:'neo4j',state:'ready'});assert.deepEqual(await service.objects({modelId:model.modelId,version:model.version,page:1,pageSize:20,dataRevision:'2'}),page);assert.deepEqual(await service.object(object.objectId,2),object);
 assert.equal(seen[1].url,'/api/data/semantic/objects?modelId=%E4%BE%9B%E5%BA%94%3A%E6%A8%A1%E5%9E%8B&version=v+1&page=1&pageSize=20&dataRevision=2');
 assert.ok(seen.every(r=>r.headers.authorization==='Bearer synthetic-private-token'&&r.headers.cookie==='metaontoos_session=current'));
 mismatch=true;await assert.rejects(service.object(object.objectId,2),e=>e.code==='INVALID_SEMANTIC_RESPONSE');deny=true;await assert.rejects(service.objects({modelId:model.modelId,version:model.version}),e=>e.status===403&&e.code==='FORBIDDEN');
});
