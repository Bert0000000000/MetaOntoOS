/** Controller-approved disposable loopback fault transport; upstream remains verified G0. */
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createHash,randomBytes} from 'node:crypto';
import {privateRoot} from './environment.mjs';
import {loadEnvironment,restartBackend} from './verify.mjs';
import {faultTransportOverride,experimentConfig,validateEffectiveUi} from './safety.mjs';
import {inspectRuntime} from '../ontology-g0/runtime.mjs';
import {Neo4jClient} from '../../backend/src/ontology-kernel/neo4j/client.ts';
const saved=await loadEnvironment(),config=saved.ui,creds=saved.credentials,runtime=inspectRuntime('neo4j');
const file=resolve(privateRoot,'ui-config.private.json'),original=await readFile(file),originalHash=createHash('sha256').update(original).digest('hex'),attempt=new Date().toISOString().replace(/[:.]/g,'-');
const operationId='unknown_'+randomBytes(5).toString('hex'),objectId=operationId,checks=[],sockets=new Set(),targetTransactions=new Set();let cookie,armed=false,dropped=0,confirmedBookmark=false,changed=false;
const proxy=createServer(async(req,res)=>{
 try{
  const path=req.url??'';if(!/^\/db\/neo4j\/query\/v2(?:\/tx(?:\/[A-Za-z0-9_-]+(?:\/commit)?)?)?$/.test(path)){res.writeHead(404).end();return;}
  const chunks=[];let size=0;for await(const chunk of req){size+=chunk.length;if(size>4*1024*1024)throw Error('Proxy request too large');chunks.push(chunk);}const bytes=Buffer.concat(chunks),payload=bytes.length?JSON.parse(bytes.toString()):undefined;
  const tx=/\/tx\/([^/]+)(?:\/commit)?$/.exec(path)?.[1];if(armed&&tx&&payload?.parameters?.operationId===operationId)targetTransactions.add(tx);
  const upstream=await fetch(runtime.metadata.origin+path,{method:req.method,headers:{authorization:String(req.headers.authorization??''),'content-type':'application/json',accept:'application/json'},body:['GET','HEAD'].includes(req.method??'GET')?undefined:bytes.length?bytes:undefined,redirect:'error',signal:AbortSignal.timeout(30000)}),response=Buffer.from(await upstream.arrayBuffer());
  if(armed&&dropped===0&&tx&&targetTransactions.has(tx)&&path.endsWith('/commit')){
   const body=JSON.parse(response.toString());assert.ok(upstream.ok&&body.bookmarks?.length&&!body.errors?.length,'Drop only after actual upstream commit proof');confirmedBookmark=true;dropped++;req.socket.destroy();return;
  }
  res.writeHead(upstream.status,{'content-type':'application/json'});res.end(response);
 }catch{if(!res.destroyed){res.writeHead(502,{'content-type':'application/json'});res.end(JSON.stringify({errors:[{message:'Acceptance transport unavailable'}]}));}}
});proxy.on('connection',socket=>{sockets.add(socket);socket.on('close',()=>sockets.delete(socket));});
const call=async(path,body)=>{const response=await fetch('http://127.0.0.1:56654'+path,{method:body===undefined?'GET':'POST',headers:{authorization:'Bearer '+config.apiToken,origin:'http://127.0.0.1:56653',cookie:cookie??'','content-type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});return {status:response.status,body:await response.json(),cookie:response.headers.get('set-cookie')?.split(';')[0]};};
const good=async(...args)=>{const r=await call(...args);assert.equal(r.status,200,JSON.stringify(r.body));return r;};
try{
 cookie=(await good('/api/auth/login',{email:creds.adminEmail,password:creds.password})).cookie;const model=(await good('/api/data/semantic/catalog')).body.models.find(m=>m.model.modelId==='acceptance_supply').model;
 await new Promise(ok=>proxy.listen(0,'127.0.0.1',ok));const port=proxy.address().port;
 const permit=faultTransportOverride(proxy),transient=experimentConfig(saved,permit);validateEffectiveUi(saved,transient,permit);await writeFile(file,JSON.stringify(transient,null,2));changed=true;await restartBackend(permit);
 assert.equal((await good('/api/data/semantic/status')).body.state,'ready'); // Initialize constraints before arming.
 armed=true;const command={operationId,kind:'putObject',expectedRevision:0,payload:{objectId,model,typeId:'product',values:{name:'真实提交回执丢失验收',price:7}}};
 const result=await good('/api/ontology/kernel/commands',command);assert.deepEqual(result.body,{state:'unknown',operationId,reconciliationRequired:true});assert.equal(dropped,1);assert.equal(confirmedBookmark,true);
 checks.push({name:'actual committed bookmark withheld once yields HTTP unknown',status:'pass',proxyPort:port,upstreamCommitConfirmed:true,response:result.body});
 armed=false;await writeFile(file,original);changed=false;await restartBackend();
 assert.equal(createHash('sha256').update(await readFile(file)).digest('hex'),originalHash);
 const marker=(await good('/api/ontology/kernel/operations/'+operationId)).body,record=(await good('/api/data/semantic/objects/'+objectId)).body;assert.equal(marker.result.state,'committed');assert.equal(record.revision,1);
 assert.equal((await good('/api/ontology/kernel/commands',command)).body.state,'committed');assert.equal((await good('/api/data/semantic/objects/'+objectId)).body.revision,1);
 const graph=new Neo4jClient({origin:runtime.metadata.origin,...runtime.credentials}),actual=await graph.transaction(tx=>tx.query('MATCH (o:OntoKernelObjectRevision {namespace:$namespace,workspaceId:$workspaceId,objectId:$objectId}) WITH count(o) AS revisions MATCH (m:OntoKernelOperation {namespace:$namespace,workspaceId:$workspaceId,operationId:$operationId}) RETURN revisions,count(m) AS markers',{namespace:config.ontologyKernel.namespace,workspaceId:config.workspaceId,objectId,operationId}));assert.deepEqual(actual,[{revisions:1,markers:1}]);
 checks.push({name:'restored configuration, operation readback and same-id replay prove one commit',status:'pass',originalConfigSha256:originalHash,configurationRestored:true,independentGraph:actual,operationId});console.log('PASS actual HTTP unknown outcome and nonduplicating readback');
}catch(error){checks.push({status:'fail',error:error.message});process.exitCode=1;}
finally{try{if(changed){await writeFile(file,original);await restartBackend();}}finally{for(const socket of sockets)socket.destroy();await new Promise(ok=>proxy.close(ok));await writeFile(resolve(privateRoot,'unknown-'+attempt+'.json'),JSON.stringify({startedAt:attempt,checks,dropped,confirmedBookmark,restoredConfigSha256:createHash('sha256').update(await readFile(file)).digest('hex')},null,2),{flag:'wx'});}}
